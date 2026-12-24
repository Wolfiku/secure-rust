use crate::{ApiError, ApiResult, language::say};
use rusqlite::{Connection, Transaction, TransactionBehavior};
use std::{
    path::Path,
    sync::{Arc, Mutex, PoisonError},
    time::Duration,
};

pub use rusqlite::Transaction as Tx;

const MIGRATIONS: &[&str] = &[include_str!("schema.sql")];

#[derive(Clone)]
pub struct Db(Arc<Mutex<Connection>>);

impl Db {
    pub fn open(path: &Path) -> Result<Self, String> {
        let mut connection = connect(path).map_err(|error| error.to_string())?;
        migrate(&mut connection, path)?;
        Ok(Self(Arc::new(Mutex::new(connection))))
    }

    /// Runs `work` in one immediate transaction. An error rolls everything back.
    pub fn write<T>(&self, work: impl FnOnce(&Transaction) -> ApiResult<T>) -> ApiResult<T> {
        let mut connection = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let tx = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let out = work(&tx)?;
        tx.commit()?;
        Ok(out)
    }

    /// Same as `write` for async handlers.
    pub async fn run<T: Send + 'static>(
        &self,
        work: impl FnOnce(&Transaction) -> ApiResult<T> + Send + 'static,
    ) -> ApiResult<T> {
        let db = self.clone();
        tokio::task::spawn_blocking(move || db.write(work))
            .await
            .map_err(|_| ApiError::internal())?
    }

    /// Consistent copy while the program keeps running. Must not happen inside a transaction.
    pub fn snapshot(&self, target: &Path) -> rusqlite::Result<()> {
        let connection = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        vacuum_into(&connection, target)
    }
}

pub fn connect(path: &Path) -> rusqlite::Result<Connection> {
    let connection = Connection::open(path)?;
    connection.busy_timeout(Duration::from_secs(10))?;
    connection.pragma_update(None, "journal_mode", "WAL")?;
    connection.pragma_update(None, "synchronous", "FULL")?;
    connection.pragma_update(None, "foreign_keys", true)?;
    connection.pragma_update(None, "secure_delete", true)?;
    connection.pragma_update(None, "trusted_schema", false)?;
    connection.set_prepared_statement_cache_capacity(64);
    Ok(connection)
}

pub fn vacuum_into(connection: &Connection, target: &Path) -> rusqlite::Result<()> {
    connection.execute("VACUUM INTO ?1", [target.to_string_lossy()])?;
    Ok(())
}

pub fn schema_version(connection: &Connection) -> rusqlite::Result<usize> {
    connection
        .pragma_query_value(None, "user_version", |row| row.get::<_, i64>(0))
        .map(|version| version as usize)
}

pub const CURRENT_VERSION: usize = MIGRATIONS.len();

fn migrate(connection: &mut Connection, path: &Path) -> Result<(), String> {
    let text = |error: rusqlite::Error| error.to_string();
    let version = schema_version(connection).map_err(text)?;
    if version > CURRENT_VERSION {
        return Err(say!(
            "Die Datenbank stammt aus einer neueren Version dieses Programms.",
            "The database is from a newer version of this program.",
            "数据库来自此程序的更新版本。",
            "La base de datos es de una versión más nueva de este programa."
        ));
    }
    if version == CURRENT_VERSION {
        return Ok(());
    }
    if version > 0 {
        let copy = path.with_file_name(format!("vor-migration-{version}.db"));
        // A copy from an interrupted attempt is older than the current data.
        let _ = std::fs::remove_file(&copy);
        vacuum_into(connection, &copy).map_err(text)?;
    }
    let tx = connection.transaction().map_err(text)?;
    for sql in &MIGRATIONS[version..] {
        tx.execute_batch(sql).map_err(text)?;
    }
    tx.pragma_update(None, "user_version", CURRENT_VERSION as i64)
        .map_err(text)?;
    tx.commit().map_err(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_failed_step_leaves_nothing_behind() {
        let dir = tempfile::tempdir().unwrap();
        let db = Db::open(&dir.path().join("data.db")).unwrap();
        let result: ApiResult<()> = db.write(|tx| {
            tx.execute("INSERT INTO settings VALUES ('a', 'b')", [])?;
            Err(ApiError::internal())
        });
        assert!(result.is_err());
        let count: i64 = db
            .write(|tx| Ok(tx.query_row("SELECT count(*) FROM settings", [], |r| r.get(0))?))
            .unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn refuses_a_database_from_the_future() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("data.db");
        drop(Db::open(&path).unwrap());
        connect(&path)
            .unwrap()
            .pragma_update(None, "user_version", 999)
            .unwrap();
        assert!(Db::open(&path).is_err());
    }
}
