use crate::{ApiResult, util::random};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

const GB: i64 = 1_000_000_000;
const MB: i64 = 1_000_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Registration {
    Invite,
    Open,
    Closed,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Schedule {
    Daily,
    Weekly,
    Off,
}

/// What an administrator can change in the browser.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Settings {
    pub registration: Registration,
    /// Failed logins before the first pause.
    pub login_attempts: i64,
    /// Bytes per user, `None` is unlimited.
    pub quota: Option<i64>,
    pub backup_schedule: Schedule,
    pub backup_keep: usize,
    pub disabled_modules: Vec<String>,
    pub share_max_size: i64,
    pub share_max_days: i64,
    pub share_require_limit: bool,
    /// How long the browser keeps earlier versions of a file, 0 for not at all.
    pub file_version_days: i64,
    /// Whether the server may ask for new versions. The only connection it opens by itself.
    pub update_check: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            registration: Registration::Invite,
            login_attempts: 5,
            quota: Some(20 * GB),
            backup_schedule: Schedule::Daily,
            backup_keep: 7,
            disabled_modules: Vec::new(),
            share_max_size: 500 * MB,
            share_max_days: 30,
            share_require_limit: false,
            file_version_days: 30,
            update_check: false,
        }
    }
}

impl Settings {
    pub fn valid(&self, known_modules: &[&str]) -> bool {
        (3..=20).contains(&self.login_attempts)
            && self
                .quota
                .is_none_or(|quota| (10 * MB..=100_000 * GB).contains(&quota))
            && (1..=365).contains(&self.backup_keep)
            && (MB..=10 * GB).contains(&self.share_max_size)
            && (1..=365).contains(&self.share_max_days)
            && (0..=3650).contains(&self.file_version_days)
            && self
                .disabled_modules
                .iter()
                .all(|module| known_modules.contains(&module.as_str()))
            && self.disabled_modules.len() < known_modules.len()
    }
}

pub fn get(tx: &Connection, key: &str) -> ApiResult<Option<String>> {
    Ok(tx
        .prepare_cached("SELECT value FROM settings WHERE key = ?1")?
        .query_row([key], |row| row.get(0))
        .optional()?)
}

pub fn set(tx: &Connection, key: &str, value: &str) -> ApiResult<()> {
    tx.execute(
        "INSERT INTO settings VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2",
        params![key, value],
    )?;
    Ok(())
}

pub fn load(tx: &Connection) -> ApiResult<Settings> {
    Ok(get(tx, "admin")?
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default())
}

pub fn store(tx: &Connection, settings: &Settings) -> ApiResult<()> {
    let text = serde_json::to_string(settings).map_err(|_| crate::ApiError::internal())?;
    set(tx, "admin", &text)
}

/// Used to answer questions about unknown user names with a stable, made-up salt.
pub fn server_secret(tx: &Connection) -> ApiResult<Vec<u8>> {
    if let Some(secret) = get(tx, "server_secret")?.and_then(|text| hex::decode(text).ok()) {
        return Ok(secret);
    }
    let secret = random::<32>();
    set(tx, "server_secret", &hex::encode(secret))?;
    Ok(secret.to_vec())
}
