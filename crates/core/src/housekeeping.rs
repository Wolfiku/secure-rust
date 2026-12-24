use crate::{
    ApiResult, AppState, backup, objects, session,
    settings::{self, Schedule},
    updates,
    util::{DAY, now},
};
use jiff::{ToSpan, Unit, ZonedDateTime, civil::Weekday};
use std::{sync::atomic::Ordering, time::Duration};

const BACKUP_HOUR: i8 = 3;

pub fn start(state: AppState) {
    tokio::spawn(async move {
        let mut timer = tokio::time::interval(Duration::from_secs(60));
        timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            timer.tick().await;
            let state = state.clone();
            let done = tokio::task::spawn_blocking(move || {
                if let Err(error) = tick(&state) {
                    tracing::error!(code = error.code, "housekeeping failed");
                }
            });
            if done.await.is_err() {
                tracing::error!("housekeeping crashed");
            }
        }
    });
}

pub fn tick(state: &AppState) -> ApiResult<()> {
    let now = now();
    state.db.write(|tx| {
        session::remove_expired(tx, now)?;
        objects::clean(tx, now)?;
        tx.execute("DELETE FROM invites WHERE expires_at < ?1", [now])?;
        tx.execute("DELETE FROM throttle WHERE updated_at < ?1", [now - DAY])?;
        Ok(())
    })?;
    for module in state.app.modules {
        if let Some(tick) = module.tick {
            tick(state)?;
        }
    }
    state.db.write(|tx| state.blobs.empty_trash(tx))?;

    let due = state.db.write(|tx| {
        let last_attempt = settings::get(tx, "backup_attempt")?
            .and_then(|text| text.parse().ok())
            .unwrap_or(state.started_at);
        let due = is_due(
            &ZonedDateTime::now(),
            last_attempt,
            settings::load(tx)?.backup_schedule,
        );
        if due {
            // Recorded before the attempt, a failing backup must not repeat every minute.
            settings::set(tx, "backup_attempt", &now.to_string())?;
        }
        Ok(due)
    })?;
    if due && !state.backup_running.load(Ordering::SeqCst) {
        let state = state.clone();
        std::thread::spawn(move || {
            if let Err(error) = backup::run(&state) {
                tracing::error!(%error, "scheduled backup failed");
            }
        });
    }
    updates::tick(state)
}

/// Due once the most recent scheduled moment lies after the last attempt, so a server that was
/// switched off at night catches up.
fn is_due(now: &ZonedDateTime, last_attempt: i64, schedule: Schedule) -> bool {
    let moment = (|| {
        let mut moment = now
            .with()
            .hour(BACKUP_HOUR)
            .minute(0)
            .second(0)
            .subsec_nanosecond(0)
            .build()
            .ok()?;
        if moment > *now {
            moment = moment.checked_sub(1.day()).ok()?;
        }
        match schedule {
            Schedule::Off => return None,
            Schedule::Daily => {}
            Schedule::Weekly => {
                while moment.weekday() != Weekday::Sunday {
                    moment = moment.checked_sub(1.day()).ok()?;
                }
            }
        }
        moment.round(Unit::Second).ok()
    })();
    moment.is_some_and(|moment| moment.timestamp().as_millisecond() > last_attempt)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(text: &str) -> ZonedDateTime {
        text.parse().unwrap()
    }

    fn ms(text: &str) -> i64 {
        at(text).timestamp().as_millisecond()
    }

    #[test]
    fn daily_backups_run_once_after_three() {
        let last = ms("2026-12-22T03:00:10[Europe/Berlin]");
        assert!(!is_due(
            &at("2026-12-23T02:59[Europe/Berlin]"),
            last,
            Schedule::Daily
        ));
        assert!(is_due(
            &at("2026-12-23T03:00[Europe/Berlin]"),
            last,
            Schedule::Daily
        ));
        assert!(is_due(
            &at("2026-12-23T11:00[Europe/Berlin]"),
            last,
            Schedule::Daily
        ));
        let done = ms("2026-12-23T03:00:10[Europe/Berlin]");
        assert!(!is_due(
            &at("2026-12-23T11:00[Europe/Berlin]"),
            done,
            Schedule::Daily
        ));
    }

    #[test]
    fn weekly_backups_run_on_sunday() {
        let last = ms("2026-12-20T03:00:10[Europe/Berlin]");
        assert!(!is_due(
            &at("2026-12-26T12:00[Europe/Berlin]"),
            last,
            Schedule::Weekly
        ));
        assert!(is_due(
            &at("2026-12-27T03:01[Europe/Berlin]"),
            last,
            Schedule::Weekly
        ));
        assert!(!is_due(
            &at("2027-05-27T03:01[Europe/Berlin]"),
            last,
            Schedule::Off
        ));
    }
}
