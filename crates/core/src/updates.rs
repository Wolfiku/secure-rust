//! Asks once a day whether there is a newer version, only where the administration has switched that
//! on. Installing it stays with the installer, which also checks the signature.

use crate::{
    ApiResult, AppSpec, AppState, settings,
    util::{DAY, HOUR, now},
};
use rusqlite::Connection;
use serde_json::{Value, json};
use std::process::{Command, Stdio};

/// Time and version of the last answer.
const FOUND: &str = "update_found";
const ATTEMPT: &str = "update_attempt";

type Version = [u32; 3];

/// Where releases are, the same place the installer uses. Builds without one cannot look.
fn address(app: &AppSpec) -> Option<(String, bool)> {
    if let Ok(other) = std::env::var("SR_BASE_URL")
        && !other.is_empty()
    {
        return Some((other, false));
    }
    let repository = app.repository;
    (!repository.is_empty()).then(|| {
        let url = format!("https://github.com/{repository}/releases/latest/download");
        (url, true)
    })
}

fn parse(text: &str) -> Option<Version> {
    let mut parts = text.split('.').map(|part| part.parse().ok());
    let version = [parts.next()??, parts.next()??, parts.next()??];
    parts.next().is_none().then_some(version)
}

/// The list of checksums names every file as `<program>-<version>-<processor>`.
fn offered(list: &str, short: &str) -> Option<String> {
    list.lines()
        .filter_map(|line| line.split_whitespace().nth(1))
        .filter_map(|file| {
            let version = file.strip_prefix(short)?.strip_prefix('-')?;
            version.split('-').next()
        })
        .find(|version| parse(version).is_some())
        .map(str::to_owned)
}

fn fetch(url: &str, secure: bool) -> Option<String> {
    let mut command = Command::new("curl");
    command.args(["-fsSL", "--max-time", "15", "--max-filesize", "100000"]);
    if secure {
        command.args(["--proto", "=https"]);
    }
    let output = command
        .arg(format!("{url}/SHA256SUMS"))
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    output.status.success().then_some(())?;
    String::from_utf8(output.stdout).ok()
}

fn last(tx: &Connection) -> ApiResult<Option<(i64, String)>> {
    Ok(settings::get(tx, FOUND)?.and_then(|text| {
        let (at, version) = text.split_once(' ')?;
        Some((at.parse().ok()?, version.to_owned()))
    }))
}

pub fn tick(state: &AppState) -> ApiResult<()> {
    let Some((url, secure)) = address(&state.app) else {
        return Ok(());
    };
    let due = state.db.write(|tx| {
        if !settings::load(tx)?.update_check {
            return Ok(false);
        }
        let attempt: i64 = settings::get(tx, ATTEMPT)?
            .and_then(|text| text.parse().ok())
            .unwrap_or(0);
        let answered = last(tx)?.is_some_and(|(at, _)| at >= attempt);
        let due = now() - attempt >= if answered { DAY } else { HOUR };
        if due {
            settings::set(tx, ATTEMPT, &now().to_string())?;
        }
        Ok(due)
    })?;
    if !due {
        return Ok(());
    }
    let Some(version) = fetch(&url, secure).and_then(|list| offered(&list, state.app.short)) else {
        tracing::warn!("could not find out about new versions");
        return Ok(());
    };
    state.db.write(|tx| {
        // Switched off in the meantime.
        if !settings::load(tx)?.update_check {
            return Ok(());
        }
        settings::set(tx, FOUND, &format!("{} {version}", now()))
    })
}

pub fn forget(tx: &Connection) -> ApiResult<()> {
    tx.execute(
        "DELETE FROM settings WHERE key IN (?1, ?2)",
        [FOUND, ATTEMPT],
    )?;
    Ok(())
}

/// For the administration, null where this program cannot look.
pub fn status(app: &AppSpec, tx: &Connection) -> ApiResult<Value> {
    if address(app).is_none() {
        return Ok(Value::Null);
    }
    let last = last(tx)?;
    let newer = last
        .as_ref()
        .filter(|(_, version)| parse(version) > parse(app.version));
    Ok(json!({
        "command": format!("sudo {} update", app.short),
        "checkedAt": last.as_ref().map(|(at, _)| at),
        "latest": newer.map(|(_, version)| version),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_are_compared_as_numbers() {
        assert!(parse("0.10.0") > parse("0.9.3"));
        assert!(parse("1.0.0") > parse("0.99.99"));
        for bad in ["", "1", "1.2", "1.2.3.4", "1.2.x", "a.b.c", "1.2.-3"] {
            assert_eq!(parse(bad), None, "{bad}");
        }
    }

    #[test]
    fn only_the_own_program_counts() {
        let list = "00  srn-0.3.0-x86_64\n11  srt-0.2.1-aarch64\n22  srt-0.2.1-x86_64\n";
        assert_eq!(offered(list, "srt").as_deref(), Some("0.2.1"));
        assert_eq!(offered(list, "srn").as_deref(), Some("0.3.0"));
        assert_eq!(offered(list, "srg"), None);
        assert_eq!(offered("<html>srt-<b>x</b>", "srt"), None);
    }
}
