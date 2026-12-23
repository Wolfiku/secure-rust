use crate::{
    ApiError, ApiResult,
    util::{DAY, MINUTE, sha256},
};
use axum::http::StatusCode;
use rusqlite::{Connection, OptionalExtension, params};

const FIRST_PAUSE: i64 = 15 * MINUTE;
const LONGEST_PAUSE: i64 = 4 * 60 * MINUTE;

/// Counts failures per account and address together. Counting per account alone would let
/// strangers lock somebody out.
pub struct Throttle(Vec<u8>);

pub enum Outcome {
    Counted,
    /// Length of the pause in milliseconds.
    Paused(i64),
}

impl Throttle {
    pub fn new(scope: &str, subject: &str, address: &str) -> Self {
        // Hashed, so that the table is no list of who logs in from where.
        Self(sha256(format!("{scope}\0{subject}\0{address}").as_bytes()).to_vec())
    }

    pub fn check(&self, tx: &Connection, now: i64) -> ApiResult<()> {
        let until: Option<i64> = tx
            .query_row(
                "SELECT until FROM throttle WHERE key = ?1",
                [&self.0],
                |row| row.get(0),
            )
            .optional()?;
        match until {
            Some(until) if until > now => {
                Err(ApiError::new(StatusCode::TOO_MANY_REQUESTS, "paused")
                    .with("retryAfter", (until - now + 999) / 1000))
            }
            _ => Ok(()),
        }
    }

    pub fn failed(&self, tx: &Connection, now: i64, allowed: i64) -> ApiResult<Outcome> {
        let row: Option<(i64, i64)> = tx
            .query_row(
                "SELECT fails, pauses FROM throttle WHERE key = ?1 AND updated_at > ?2",
                params![self.0, now - DAY],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        let (fails, pauses) = row.unwrap_or((0, 0));
        let paused = fails + 1 >= allowed;
        let length = (FIRST_PAUSE << pauses.min(8)).min(LONGEST_PAUSE);
        let (fails, pauses, until) = if paused {
            (0, pauses + 1, now + length)
        } else {
            (fails + 1, pauses, 0)
        };
        tx.execute(
            "INSERT OR REPLACE INTO throttle VALUES (?1, ?2, ?3, ?4, ?5)",
            params![self.0, fails, pauses, until, now],
        )?;
        Ok(if paused {
            Outcome::Paused(length)
        } else {
            Outcome::Counted
        })
    }

    pub fn succeeded(&self, tx: &Connection) -> ApiResult<()> {
        tx.execute("DELETE FROM throttle WHERE key = ?1", [&self.0])?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Db;

    #[test]
    fn pauses_grow_and_only_hit_one_address() {
        let dir = tempfile::tempdir().unwrap();
        let db = Db::open(&dir.path().join("data.db")).unwrap();
        db.write(|tx| {
            let here = Throttle::new("login", "mara", "192.0.2.1");
            let elsewhere = Throttle::new("login", "mara", "192.0.2.2");
            let mut now = 1_000_000;
            let mut last = 0;
            for _ in 0..3 {
                for _ in 0..4 {
                    assert!(matches!(here.failed(tx, now, 5)?, Outcome::Counted));
                    here.check(tx, now)?;
                }
                let Outcome::Paused(length) = here.failed(tx, now, 5)? else {
                    panic!("fifth failure has to pause")
                };
                assert!(length > last);
                last = length;
                assert!(here.check(tx, now + length - 1).is_err());
                elsewhere.check(tx, now)?;
                now += length;
                here.check(tx, now)?;
            }
            here.succeeded(tx)?;
            assert!(matches!(here.failed(tx, now, 5)?, Outcome::Counted));
            Ok(())
        })
        .unwrap();
    }
}
