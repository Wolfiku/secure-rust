use crate::{ApiResult, util::now};
use rusqlite::{Connection, params};
use serde::Serialize;

const KEEP: i64 = 200;

/// Shown to administrators. `subject` is a user name at most, never anything about content.
#[derive(Serialize)]
pub struct Event {
    at: i64,
    kind: String,
    subject: Option<String>,
    amount: Option<i64>,
}

pub fn record(
    tx: &Connection,
    kind: &str,
    subject: Option<&str>,
    amount: Option<i64>,
) -> ApiResult<()> {
    tx.execute(
        "INSERT INTO events (at, kind, subject, amount) VALUES (?1, ?2, ?3, ?4)",
        params![now(), kind, subject, amount],
    )?;
    tx.execute(
        "DELETE FROM events WHERE id <= (SELECT max(id) FROM events) - ?1",
        [KEEP],
    )?;
    Ok(())
}

pub fn latest(tx: &Connection, limit: i64) -> ApiResult<Vec<Event>> {
    let mut statement =
        tx.prepare("SELECT at, kind, subject, amount FROM events ORDER BY id DESC LIMIT ?1")?;
    let events = statement
        .query_map([limit], |row| {
            Ok(Event {
                at: row.get(0)?,
                kind: row.get(1)?,
                subject: row.get(2)?,
                amount: row.get(3)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    Ok(events)
}
