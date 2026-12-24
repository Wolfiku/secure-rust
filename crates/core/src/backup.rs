//! Backups: one database snapshot per run, `<time>.srbackup`, next to a shared pool of blocks.
//! Blocks never change, so each one is copied only once.

use crate::{
    AppState, blobs, db, events,
    language::say,
    settings,
    util::{Id, now, sha256},
};
use rusqlite::{Connection, OpenFlags, params};
use std::{
    collections::HashSet,
    fs, io,
    path::{Path, PathBuf},
    sync::atomic::Ordering,
};

pub const EXTENSION: &str = "srbackup";
const DIR_KEY: &str = "backup_dir";

pub struct Report {
    pub file: PathBuf,
    pub size: i64,
}

pub(crate) fn text(error: impl std::fmt::Display) -> String {
    error.to_string()
}

pub fn directory(state: &AppState, tx: &Connection) -> crate::ApiResult<PathBuf> {
    Ok(
        settings::get(tx, DIR_KEY)?
            .map_or_else(|| state.config.default_backup_dir(), PathBuf::from),
    )
}

pub fn set_directory(tx: &Connection, dir: &Path) -> crate::ApiResult<()> {
    settings::set(tx, DIR_KEY, &dir.to_string_lossy())
}

/// Runs one backup and records the result as an event.
pub fn run(state: &AppState) -> Result<Report, String> {
    if state.backup_running.swap(true, Ordering::SeqCst) {
        return Err(say!(
            "Es läuft schon eine Sicherung.",
            "A backup is already running.",
            "备份已在进行中。",
            "Ya hay una copia en curso."
        ));
    }
    let result = create(state);
    state.backup_running.store(false, Ordering::SeqCst);
    let recorded = state.db.write(|tx| match &result {
        Ok(report) => {
            settings::set(tx, "last_backup", &format!("{} {}", now(), report.size))?;
            events::record(tx, "backup_done", None, Some(report.size))
        }
        Err(_) => events::record(tx, "backup_failed", None, None),
    });
    if recorded.is_err() {
        tracing::error!("could not record the result of the backup");
    }
    result
}

fn create(state: &AppState) -> Result<Report, String> {
    let (dir, keep) = state
        .db
        .write(|tx| Ok((directory(state, tx)?, settings::load(tx)?.backup_keep)))
        .map_err(|_| {
            say!(
                "Die Einstellungen sind nicht lesbar.",
                "The settings cannot be read.",
                "无法读取设置。",
                "No se pueden leer los ajustes."
            )
        })?;
    fs::create_dir_all(&dir).map_err(text)?;
    // Files of deleted objects stay until the lock is gone, so the snapshot stays complete.
    let _lock = state.blobs.lock().map_err(text)?;

    let stamp = jiff::ZonedDateTime::now()
        .strftime("%Y-%m-%d_%H-%M-%S")
        .to_string();
    let target = dir.join(format!("{stamp}.{EXTENSION}"));
    let temporary = dir.join(format!("{stamp}.{}.tmp", Id::random()));
    let result = snapshot(state, &temporary, &dir).and_then(|size| {
        fs::rename(&temporary, &target).map_err(text)?;
        Ok(size)
    });
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    let size = result?;
    prune(&dir, keep)?;
    Ok(Report { file: target, size })
}

fn snapshot(state: &AppState, target: &Path, dir: &Path) -> Result<i64, String> {
    state.db.snapshot(target).map_err(text)?;
    let copy = Connection::open(target).map_err(text)?;
    copy.pragma_update(None, "secure_delete", true)
        .map_err(text)?;
    copy.execute_batch(
        "PRAGMA foreign_keys = ON;
         CREATE TABLE backup_info (created_at INTEGER NOT NULL, app TEXT NOT NULL,
           version TEXT NOT NULL, config TEXT NOT NULL) STRICT;
         DELETE FROM chunks WHERE owner_id IN (SELECT id FROM shares);
         UPDATE shares SET state = 'closed', closed_reason = 'withdrawn', header = NULL,
           manifest = NULL, proof_hash = NULL, chunks = 0, size = 0 WHERE state <> 'closed';
         DELETE FROM share_downloads;
         DELETE FROM sessions;
         DELETE FROM invites;
         DELETE FROM setup_code;
         DELETE FROM throttle;
         DELETE FROM blob_trash;",
    )
    .map_err(text)?;
    let config = toml::to_string(&state.config).map_err(text)?;
    copy.execute(
        "INSERT INTO backup_info VALUES (?1, ?2, ?3, ?4)",
        params![now(), state.app.short, state.app.version, config],
    )
    .map_err(text)?;
    copy.execute_batch("PRAGMA journal_mode = DELETE; VACUUM;")
        .map_err(text)?;

    let pool = dir.join("blobs");
    let mut blocks = 0;
    for block in blocks_of(&copy)? {
        blocks += block.size;
        let to = blobs::path_in(&pool, block.owner, block.n);
        if fs::metadata(&to).is_ok_and(|meta| meta.len() == block.size as u64) {
            continue;
        }
        copy_checked(&state.blobs.path(block.owner, block.n), &to, &block)?;
    }
    copy.close().map_err(|(_, error)| text(error))?;
    let file = fs::File::options().write(true).open(target).map_err(text)?;
    file.sync_all().map_err(text)?;
    Ok(file.metadata().map_err(text)?.len() as i64 + blocks)
}

pub(crate) struct Block {
    pub owner: Id,
    pub n: i64,
    size: i64,
    hash: [u8; 32],
}

pub(crate) fn blocks_of(db: &Connection) -> Result<Vec<Block>, String> {
    db.prepare("SELECT owner_id, n, size, sha256 FROM chunks")
        .map_err(text)?
        .query_map([], |row| {
            Ok(Block {
                owner: row.get(0)?,
                n: row.get(1)?,
                size: row.get(2)?,
                hash: row.get(3)?,
            })
        })
        .map_err(text)?
        .collect::<Result<_, _>>()
        .map_err(text)
}

pub(crate) fn copy_checked(from: &Path, to: &Path, block: &Block) -> Result<(), String> {
    let data = fs::read(from).map_err(|error| {
        say!(
            "Ein Block fehlt: {error}",
            "A block is missing: {error}",
            "缺少数据块：{error}",
            "Falta un bloque: {error}"
        )
    })?;
    if sha256(&data) != block.hash {
        return Err(say!(
            "Ein Block ist beschädigt.",
            "A block is damaged.",
            "数据块已损坏。",
            "Un bloque está dañado."
        ));
    }
    let folder = to.parent().ok_or_else(|| {
        say!(
            "Ungültiger Pfad",
            "Invalid path",
            "路径无效",
            "Ruta no válida"
        )
    })?;
    fs::create_dir_all(folder).map_err(text)?;
    let temporary = to.with_extension("tmp");
    fs::write(&temporary, &data)
        .and_then(|()| fs::File::options().write(true).open(&temporary)?.sync_all())
        .and_then(|()| fs::rename(&temporary, to))
        .map_err(text)
}

pub fn list(dir: &Path) -> io::Result<Vec<PathBuf>> {
    let mut files: Vec<PathBuf> = match fs::read_dir(dir) {
        Ok(entries) => entries
            .filter_map(|entry| entry.ok().map(|entry| entry.path()))
            .filter(|path| path.extension().is_some_and(|ext| ext == EXTENSION))
            .collect(),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Vec::new(),
        Err(error) => return Err(error),
    };
    files.sort();
    Ok(files)
}

/// Removes the oldest snapshots and every block no remaining snapshot refers to.
fn prune(dir: &Path, keep: usize) -> Result<(), String> {
    let mut files = list(dir).map_err(text)?;
    while files.len() > keep.max(1) {
        fs::remove_file(files.remove(0)).map_err(text)?;
    }
    let mut used = HashSet::new();
    for file in &files {
        // An unreadable snapshot may still need its blocks, so nothing is deleted then.
        let Ok(db) = open_backup(file) else {
            return Ok(());
        };
        used.extend(blocks_of(&db)?.into_iter().map(|block| block.owner));
    }
    let pool = dir.join("blobs");
    let Ok(groups) = fs::read_dir(&pool) else {
        return Ok(());
    };
    for group in groups.filter_map(Result::ok) {
        for folder in fs::read_dir(group.path())
            .map_err(text)?
            .filter_map(Result::ok)
        {
            let id = folder.file_name().to_str().and_then(Id::parse);
            if id.is_some_and(|id| !used.contains(&id)) {
                fs::remove_dir_all(folder.path()).map_err(text)?;
            }
        }
    }
    Ok(())
}

fn open_backup(file: &Path) -> Result<Connection, String> {
    let db = Connection::open_with_flags(file, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(text)?;
    db.query_row("SELECT created_at FROM backup_info", [], |row| {
        row.get::<_, i64>(0)
    })
    .map_err(|_| {
        let file = file.display();
        say!(
            "{file} ist keine Sicherung dieses Programms.",
            "{file} is not a backup of this program.",
            "{file} 不是此程序的备份。",
            "{file} no es una copia de este programa."
        )
    })?;
    Ok(db)
}

/// Puts a backup in place of the current data. The service must not be running. Existing data is
/// moved aside, never deleted. Returns the folder it was moved to.
pub fn restore(data: &Path, file: &Path) -> Result<Option<PathBuf>, String> {
    let backup = open_backup(file)?;
    let intact: String = backup
        .query_row("PRAGMA integrity_check", [], |row| row.get(0))
        .map_err(text)?;
    if intact != "ok" {
        return Err(say!(
            "Die Sicherung ist beschädigt.",
            "The backup is damaged.",
            "备份已损坏。",
            "La copia está dañada."
        ));
    }
    if db::schema_version(&backup).map_err(text)? > db::CURRENT_VERSION {
        return Err(say!(
            "Die Sicherung stammt aus einer neueren Version dieses Programms.",
            "The backup is from a newer version of this program.",
            "该备份来自此程序的更新版本。",
            "La copia es de una versión más nueva de este programa."
        ));
    }
    let pool = file
        .parent()
        .ok_or_else(|| {
            say!(
                "Ungültiger Pfad",
                "Invalid path",
                "路径无效",
                "Ruta no válida"
            )
        })?
        .join("blobs");
    let config: String = backup
        .query_row("SELECT config FROM backup_info", [], |row| row.get(0))
        .map_err(text)?;

    // Everything is prepared next to the data first, a missing block then changes nothing.
    let staging = data.join(format!("restore-{}", Id::random()));
    let prepared = (|| {
        fs::create_dir_all(staging.join("blobs")).map_err(text)?;
        for block in blocks_of(&backup)? {
            let to = blobs::path_in(&staging.join("blobs"), block.owner, block.n);
            copy_checked(&blobs::path_in(&pool, block.owner, block.n), &to, &block)?;
        }
        let database = staging.join("data.db");
        fs::copy(file, &database).map_err(text)?;
        let db = Connection::open(&database).map_err(text)?;
        db.execute_batch("DROP TABLE backup_info;").map_err(text)?;
        // The old folder may not exist on this machine.
        db.execute("DELETE FROM settings WHERE key = ?1", [DIR_KEY])
            .map_err(text)?;
        db.close().map_err(|(_, error)| text(error))
    })();
    if let Err(error) = prepared {
        let _ = fs::remove_dir_all(&staging);
        return Err(error);
    }

    let aside = put_in_place(data, &staging, "vor-wiederherstellung")?;
    let config_file = data.join("config.toml");
    if !config_file.exists() {
        fs::write(config_file, config).map_err(text)?;
    }
    Ok(aside)
}

/// Exchanges database and blocks for the ones in `staging`. The old ones are moved to a new folder.
pub(crate) fn put_in_place(
    data: &Path,
    staging: &Path,
    label: &str,
) -> Result<Option<PathBuf>, String> {
    let stamp = jiff::ZonedDateTime::now().strftime("%Y-%m-%d_%H-%M-%S");
    let aside = data.join(format!("{label}-{stamp}"));
    let mut moved = false;
    for name in ["data.db", "data.db-wal", "data.db-shm", "blobs"] {
        let from = data.join(name);
        if from.exists() {
            fs::create_dir_all(&aside).map_err(text)?;
            fs::rename(&from, aside.join(name)).map_err(text)?;
            moved = true;
        }
    }
    for name in ["data.db", "blobs"] {
        fs::rename(staging.join(name), data.join(name)).map_err(text)?;
    }
    fs::remove_dir_all(staging).map_err(text)?;
    Ok(moved.then_some(aside))
}
