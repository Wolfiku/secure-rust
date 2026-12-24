//! Takes over the installation of a single app. All programs share one format and derive the same
//! keys, so accounts and contents only have to be copied. Works for exactly one installation:
//! every account has a key of its own, and two of them cannot be merged without the passwords.

use crate::{
    AppSpec, AppState,
    backup::{blocks_of, copy_checked, put_in_place, text},
    blobs::{self, Blobs},
    config::Config,
    db, settings,
    state::SHARED_MODULE,
    util::Id,
};
use rusqlite::Connection;
use std::{
    fs,
    path::{Path, PathBuf},
};

pub struct Adopted {
    pub users: i64,
    /// Where the empty database went that was here before.
    pub aside: Option<PathBuf>,
}

fn count_users(db: &Connection) -> rusqlite::Result<i64> {
    db.query_row("SELECT count(*) FROM users", [], |row| row.get(0))
}

/// Copies everything from `source`, which stays as it is and may keep running. The own service must
/// not be running.
pub fn adopt(app: AppSpec, data: &Path, source: &Path) -> Result<Adopted, String> {
    if source.canonicalize().map_err(text)? == data.canonicalize().map_err(text)? {
        return Err("Das ist der eigene Datenordner.".into());
    }
    let disabled = {
        let state = AppState::open(app, Config::load(data)?)?;
        let (users, settings) = state
            .db
            .write(|tx| Ok((count_users(tx)?, settings::load(tx)?)))
            .map_err(|_| "Die Datenbank ist nicht lesbar.")?;
        if users > 0 {
            return Err(
                "Hier gibt es schon ein Konto. Übernehmen lässt sich eine Installation nur, bevor das erste Konto angelegt ist."
                    .into(),
            );
        }
        settings.disabled_modules
    };

    let database = source.join("data.db");
    let foreign = || format!("{} ist kein Datenordner von Secure Rust.", source.display());
    if !database.is_file() || !source.join("config.toml").is_file() {
        return Err(foreign());
    }
    // Files of objects deleted from now on stay until everything is copied.
    let blobs = Blobs::open(source).map_err(text)?;
    let _lock = blobs.lock().map_err(text)?;
    let theirs = db::connect(&database).map_err(text)?;
    if db::schema_version(&theirs).map_err(text)? > db::CURRENT_VERSION {
        return Err(
            "Diese Installation ist neuer als dieses Programm. Aktualisiere es zuerst.".into(),
        );
    }
    let users = count_users(&theirs).map_err(|_| foreign())?;
    if users == 0 {
        return Err(format!("In {} gibt es kein Konto.", source.display()));
    }

    let staging = data.join(format!("adopt-{}", Id::random()));
    let prepared = (|| {
        fs::create_dir_all(staging.join("blobs")).map_err(text)?;
        let target = staging.join("data.db");
        db::vacuum_into(&theirs, &target).map_err(text)?;
        let copy = Connection::open(&target).map_err(text)?;
        prepare(app, &copy, disabled)?;
        for block in blocks_of(&copy)? {
            let to = blobs::path_in(&staging.join("blobs"), block.owner, block.n);
            copy_checked(&blobs.path(block.owner, block.n), &to, &block)?;
        }
        copy.close().map_err(|(_, error)| text(error))
    })();
    if let Err(error) = prepared {
        let _ = fs::remove_dir_all(&staging);
        return Err(error);
    }
    let aside = put_in_place(data, &staging, "vor-uebernahme")?;
    Ok(Adopted { users, aside })
}

fn prepare(app: AppSpec, copy: &Connection, mut disabled: Vec<String>) -> Result<(), String> {
    let used: Vec<String> = copy
        .prepare(
            "SELECT DISTINCT module FROM objects WHERE state <> 'deleted'
             UNION SELECT 'share' FROM shares",
        )
        .and_then(|mut statement| statement.query_map([], |row| row.get(0))?.collect())
        .map_err(text)?;
    if let Some(module) = used
        .iter()
        .find(|id| *id != SHARED_MODULE && !app.modules.iter().any(|module| module.id == *id))
    {
        return Err(format!("{} kann mit {module} nichts anfangen.", app.name));
    }
    // Folders and times of the other installation mean nothing here, and its cookies have
    // another name.
    copy.execute_batch(
        "PRAGMA secure_delete = ON;
         DELETE FROM sessions;
         DELETE FROM invites;
         DELETE FROM setup_code;
         DELETE FROM throttle;
         DELETE FROM share_downloads;
         DELETE FROM blob_trash;
         DELETE FROM settings WHERE key NOT IN ('admin', 'server_secret');",
    )
    .map_err(text)?;
    disabled.retain(|module| !used.contains(module));
    let unreadable = |_| "Die Einstellungen sind nicht lesbar.".to_owned();
    let mut settings = settings::load(copy).map_err(unreadable)?;
    settings.disabled_modules = disabled;
    settings::store(copy, &settings).map_err(unreadable)
}
