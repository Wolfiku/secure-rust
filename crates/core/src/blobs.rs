use crate::{
    ApiError, ApiResult,
    util::{Id, sha256},
};
use axum::http::StatusCode;
use rusqlite::{Connection, OptionalExtension, params};
use std::{
    fs::{self, File},
    io::{self, Write},
    path::{Path, PathBuf},
};

const TAG: usize = 16;
pub const FULL_BLOCK: usize = 4 * 1024 * 1024 + TAG;
const LAST_BLOCK: [usize; 3] = [4 * 1024 + TAG, 256 * 1024 + TAG, FULL_BLOCK];

/// Kept free so that the database can still be written when uploads have filled the disk.
const RESERVE: u64 = 256 * 1024 * 1024;

/// Encrypted blocks in the file system, `blobs/<first two characters>/<id>/<n>`.
pub struct Blobs {
    root: PathBuf,
    lock: PathBuf,
}

impl Blobs {
    pub fn open(data: &Path) -> io::Result<Self> {
        let root = data.join("blobs");
        fs::create_dir_all(&root)?;
        Ok(Self {
            root,
            lock: data.join("backup.lock"),
        })
    }

    pub fn path(&self, owner: Id, n: i64) -> PathBuf {
        path_in(&self.root, owner, n)
    }

    pub fn free_space(&self) -> io::Result<u64> {
        fs4::available_space(&self.root)
    }

    pub fn has_room(&self, bytes: usize) -> ApiResult<()> {
        if self.free_space()? < RESERVE + bytes as u64 {
            return Err(ApiError::new(
                StatusCode::INSUFFICIENT_STORAGE,
                "server_full",
            ));
        }
        Ok(())
    }

    /// Returns the hash of the block. The file appears completely or not at all.
    pub fn write(&self, owner: Id, n: i64, data: &[u8]) -> ApiResult<[u8; 32]> {
        self.has_room(data.len())?;
        let path = self.path(owner, n);
        let folder = path.parent().ok_or_else(ApiError::internal)?;
        fs::create_dir_all(folder)?;
        let temporary = folder.join(format!("{n}.{}.tmp", Id::random()));
        let result = (|| {
            let mut file = File::create_new(&temporary)?;
            file.write_all(data)?;
            file.sync_all()?;
            fs::rename(&temporary, &path)
        })();
        if result.is_err() {
            let _ = fs::remove_file(&temporary);
        }
        result?;
        Ok(sha256(data))
    }

    /// Deletes the files of removed objects, unless a backup is copying right now.
    pub fn empty_trash(&self, tx: &Connection) -> ApiResult<()> {
        let Some(_guard) = self.try_lock()? else {
            return Ok(());
        };
        let owners: Vec<Id> = tx
            .prepare("SELECT owner_id FROM blob_trash LIMIT 1000")?
            .query_map([], |row| row.get(0))?
            .collect::<Result<_, _>>()?;
        for owner in owners {
            let folder = self.path(owner, 0);
            match fs::remove_dir_all(folder.parent().ok_or_else(ApiError::internal)?) {
                Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error.into()),
                _ => {}
            }
            tx.execute("DELETE FROM blob_trash WHERE owner_id = ?1", [owner])?;
        }
        Ok(())
    }

    /// Held for a whole backup. A file lock, because `backup` on the command line is another
    /// process than the service.
    pub fn lock(&self) -> io::Result<File> {
        let file = File::create(&self.lock)?;
        file.lock()?;
        Ok(file)
    }

    fn try_lock(&self) -> io::Result<Option<File>> {
        let file = File::create(&self.lock)?;
        match file.try_lock() {
            Ok(()) => Ok(Some(file)),
            Err(fs::TryLockError::WouldBlock) => Ok(None),
            Err(fs::TryLockError::Error(error)) => Err(error),
        }
    }
}

pub fn path_in(root: &Path, owner: Id, n: i64) -> PathBuf {
    let name = owner.to_string();
    root.join(&name[..2]).join(name).join(n.to_string())
}

/// Sizes other than the ones from the format would tell more about the content than intended.
pub fn check_block(count: i64, n: i64, size: usize) -> ApiResult<()> {
    let valid = if !(0..count).contains(&n) {
        false
    } else if n == count - 1 {
        LAST_BLOCK.contains(&size)
    } else {
        size == FULL_BLOCK
    };
    if valid {
        Ok(())
    } else {
        Err(ApiError::bad_request("invalid_block"))
    }
}

/// Returns false if the block had already arrived. A stored block is never replaced, a second
/// version under the same nonce would weaken the encryption.
pub fn record(tx: &Connection, owner: Id, n: i64, size: usize, hash: &[u8; 32]) -> ApiResult<bool> {
    Ok(tx.execute(
        "INSERT OR IGNORE INTO chunks VALUES (?1, ?2, ?3, ?4)",
        params![owner, n, size as i64, hash],
    )? == 1)
}

pub fn exists(tx: &Connection, owner: Id, n: i64) -> ApiResult<bool> {
    Ok(tx
        .query_row(
            "SELECT 1 FROM chunks WHERE owner_id = ?1 AND n = ?2",
            params![owner, n],
            |_| Ok(()),
        )
        .optional()?
        .is_some())
}

pub fn present(tx: &Connection, owner: Id) -> ApiResult<Vec<i64>> {
    Ok(tx
        .prepare_cached("SELECT n FROM chunks WHERE owner_id = ?1 ORDER BY n")?
        .query_map([owner], |row| row.get(0))?
        .collect::<Result<_, _>>()?)
}

pub fn discard(tx: &Connection, owner: Id) -> ApiResult<()> {
    if tx.execute("DELETE FROM chunks WHERE owner_id = ?1", [owner])? > 0 {
        tx.execute("INSERT OR IGNORE INTO blob_trash VALUES (?1)", [owner])?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_sizes_of_the_format_are_accepted() {
        assert!(check_block(1, 0, 4 * 1024 + 16).is_ok());
        assert!(check_block(2, 0, FULL_BLOCK).is_ok());
        assert!(check_block(2, 1, 256 * 1024 + 16).is_ok());
        assert!(check_block(2, 0, 4 * 1024 + 16).is_err());
        assert!(check_block(1, 0, 4 * 1024 + 17).is_err());
        assert!(check_block(1, 1, FULL_BLOCK).is_err());
        assert!(check_block(1, -1, FULL_BLOCK).is_err());
        assert!(check_block(0, 0, FULL_BLOCK).is_err());
    }
}
