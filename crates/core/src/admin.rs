//! Management for administrators. They see names, times, counts and rounded sizes, nothing else.

use crate::{
    Admin, ApiError, ApiResult, AppState, accounts, backup, events, session,
    settings::{self, Settings},
    state::SHARED_MODULE,
    updates,
    util::{HOUR, Id, encode, now, random, sha256},
};
use axum::{
    Json, Router,
    extract::{Path, State},
    http::StatusCode,
    routing::{delete, get, post},
};
use rusqlite::{Connection, params};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::sync::atomic::Ordering;

const INVITE_LIFETIME: i64 = 48 * HOUR;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/admin/users", get(users))
        .route("/admin/users/{id}", delete(remove))
        .route("/admin/users/{id}/blocked", post(set_blocked))
        .route("/admin/users/{id}/admin", post(promote))
        .route("/admin/users/{id}/modules", post(set_modules))
        .route("/admin/invites", get(invites).post(invite))
        .route("/admin/invites/{id}", delete(withdraw))
        .route("/admin/settings", get(read_settings).post(write_settings))
        .route("/admin/status", get(status))
        .route("/admin/backup", post(start_backup))
}

async fn users(State(state): State<AppState>, Admin(admin): Admin) -> ApiResult<Json<Value>> {
    let inner = state.clone();
    state
        .db
        .run(move |tx| {
            let rows: Vec<(Id, String, bool, bool, i64)> = tx
                .prepare(
                    "SELECT id, name, role = 'admin', blocked, last_active FROM users
                     ORDER BY created_at",
                )?
                .query_map([], |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                    ))
                })?
                .collect::<Result<_, _>>()?;
            let list = rows
                .into_iter()
                .map(|(id, name, is_admin, blocked, last_active)| {
                    let size: i64 = accounts::usage_by_module(tx, Some(id))?
                        .iter()
                        .map(|(_, size)| size)
                        .sum();
                    Ok(json!({
                        "id": id,
                        "name": name,
                        "admin": is_admin,
                        "blocked": blocked,
                        "lastActive": last_active,
                        "self": id == admin.id,
                        "size": size,
                        "counts": counts(tx, Some(id))?,
                        "denied": denied(&inner, tx, id)?,
                    }))
                })
                .collect::<ApiResult<Vec<_>>>()?;
            Ok(Json(json!(list)))
        })
        .await
}

fn denied(state: &AppState, tx: &Connection, user: Id) -> ApiResult<Vec<String>> {
    let list: Vec<String> = tx
        .prepare_cached("SELECT module FROM denied_modules WHERE user_id = ?1")?
        .query_map([user], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    Ok(list
        .into_iter()
        .filter(|module| state.app.modules.iter().any(|known| known.id == module))
        .collect())
}

fn counts(tx: &Connection, user: Option<Id>) -> ApiResult<Map<String, Value>> {
    let rows: Vec<(String, i64)> = tx
        .prepare_cached(
            "SELECT module, count(*) FROM objects
             WHERE kind = 'content' AND state = 'ready' AND (?1 IS NULL OR user_id = ?1)
               AND module <> 'share' GROUP BY module
             UNION ALL
             SELECT 'share', count(*) FROM shares
             WHERE state = 'ready' AND (?1 IS NULL OR user_id = ?1)",
        )?
        .query_map([user], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;
    Ok(rows
        .into_iter()
        .filter(|(module, _)| module != SHARED_MODULE)
        .map(|(module, count)| (module, json!(count)))
        .collect())
}

fn name_of(tx: &Connection, user: Id) -> ApiResult<String> {
    Ok(
        tx.query_row("SELECT name FROM users WHERE id = ?1", [user], |row| {
            row.get(0)
        })?,
    )
}

#[derive(Deserialize)]
struct Blocked {
    blocked: bool,
}

async fn set_blocked(
    State(state): State<AppState>,
    _: Admin,
    Path(id): Path<Id>,
    Json(body): Json<Blocked>,
) -> ApiResult<StatusCode> {
    state
        .db
        .run(move |tx| {
            let name = name_of(tx, id)?;
            if body.blocked {
                accounts::protect_last_admin(tx, id)?;
                session::end_others(tx, id, None)?;
            }
            tx.execute(
                "UPDATE users SET blocked = ?2 WHERE id = ?1",
                params![id, body.blocked],
            )?;
            let kind = if body.blocked {
                "user_blocked"
            } else {
                "user_unblocked"
            };
            events::record(tx, kind, Some(&name), None)?;
            Ok(StatusCode::NO_CONTENT)
        })
        .await
}

async fn promote(
    State(state): State<AppState>,
    _: Admin,
    Path(id): Path<Id>,
) -> ApiResult<StatusCode> {
    state
        .db
        .run(move |tx| {
            let name = name_of(tx, id)?;
            tx.execute("UPDATE users SET role = 'admin' WHERE id = ?1", [id])?;
            events::record(tx, "user_promoted", Some(&name), None)?;
            Ok(StatusCode::NO_CONTENT)
        })
        .await
}

#[derive(Deserialize)]
struct Denied {
    denied: Vec<String>,
}

async fn set_modules(
    State(state): State<AppState>,
    _: Admin,
    Path(id): Path<Id>,
    Json(body): Json<Denied>,
) -> ApiResult<StatusCode> {
    if !body
        .denied
        .iter()
        .all(|module| state.app.modules.iter().any(|known| known.id == module))
    {
        return Err(ApiError::bad_request("unknown_module"));
    }
    state
        .db
        .run(move |tx| {
            name_of(tx, id)?;
            tx.execute("DELETE FROM denied_modules WHERE user_id = ?1", [id])?;
            for module in &body.denied {
                tx.execute(
                    "INSERT OR IGNORE INTO denied_modules VALUES (?1, ?2)",
                    params![id, module],
                )?;
            }
            Ok(StatusCode::NO_CONTENT)
        })
        .await
}

async fn remove(
    State(state): State<AppState>,
    Admin(admin): Admin,
    Path(id): Path<Id>,
) -> ApiResult<StatusCode> {
    if id == admin.id {
        // The own account is deleted under "Konto", with the password.
        return Err(ApiError::conflict("own_account"));
    }
    state
        .db
        .run(move |tx| {
            let name = name_of(tx, id)?;
            accounts::protect_last_admin(tx, id)?;
            accounts::remove_user(tx, id)?;
            events::record(tx, "user_removed", Some(&name), None)?;
            Ok(StatusCode::NO_CONTENT)
        })
        .await
}

#[derive(Deserialize)]
struct Invite {
    name: String,
}

async fn invite(
    State(state): State<AppState>,
    _: Admin,
    Json(body): Json<Invite>,
) -> ApiResult<Json<Value>> {
    let name = body.name.trim().to_lowercase();
    if !accounts::valid_name(&name) {
        return Err(ApiError::bad_request("invalid_name"));
    }
    let token = encode(&random::<24>());
    let url = format!("{}/einladung#{token}", state.config.public_url());
    state
        .db
        .run(move |tx| {
            if settings::load(tx)?.registration == settings::Registration::Closed {
                return Err(ApiError::conflict("registration_closed"));
            }
            let taken: bool = tx.query_row(
                "SELECT EXISTS (SELECT 1 FROM users WHERE name = ?1)",
                [&name],
                |row| row.get(0),
            )?;
            if taken {
                return Err(ApiError::conflict("name_taken"));
            }
            let expires_at = now() + INVITE_LIFETIME;
            tx.execute("DELETE FROM invites WHERE name = ?1", [&name])?;
            tx.execute(
                "INSERT INTO invites VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    sha256(token.as_bytes()),
                    Id::random(),
                    name,
                    now(),
                    expires_at
                ],
            )?;
            events::record(tx, "invite_created", Some(&name), None)?;
            Ok(Json(
                json!({ "url": url, "name": name, "expiresAt": expires_at }),
            ))
        })
        .await
}

async fn invites(State(state): State<AppState>, _: Admin) -> ApiResult<Json<Value>> {
    state
        .db
        .run(move |tx| {
            let list: Vec<Value> = tx
                .prepare(
                    "SELECT id, name, expires_at FROM invites WHERE expires_at > ?1
                     ORDER BY created_at DESC",
                )?
                .query_map([now()], |row| {
                    Ok(json!({
                        "id": row.get::<_, Id>(0)?,
                        "name": row.get::<_, String>(1)?,
                        "expiresAt": row.get::<_, i64>(2)?,
                    }))
                })?
                .collect::<Result<_, _>>()?;
            Ok(Json(json!(list)))
        })
        .await
}

async fn withdraw(
    State(state): State<AppState>,
    _: Admin,
    Path(id): Path<Id>,
) -> ApiResult<StatusCode> {
    state
        .db
        .run(
            move |tx| match tx.execute("DELETE FROM invites WHERE id = ?1", [id])? {
                0 => Err(ApiError::not_found()),
                _ => Ok(StatusCode::NO_CONTENT),
            },
        )
        .await
}

async fn read_settings(State(state): State<AppState>, _: Admin) -> ApiResult<Json<Settings>> {
    state.db.run(move |tx| Ok(Json(settings::load(tx)?))).await
}

async fn write_settings(
    State(state): State<AppState>,
    _: Admin,
    Json(body): Json<Settings>,
) -> ApiResult<StatusCode> {
    let known: Vec<&str> = state.app.modules.iter().map(|module| module.id).collect();
    if !body.valid(&known) {
        return Err(ApiError::bad_request("invalid_settings"));
    }
    state
        .db
        .run(move |tx| {
            if body.registration == settings::Registration::Closed {
                tx.execute("DELETE FROM invites", [])?;
            }
            if !body.update_check {
                updates::forget(tx)?;
            }
            settings::store(tx, &body)?;
            Ok(StatusCode::NO_CONTENT)
        })
        .await
}

async fn status(State(state): State<AppState>, _: Admin) -> ApiResult<Json<Value>> {
    let inner = state.clone();
    state
        .db
        .run(move |tx| {
            let database = std::fs::metadata(inner.config.database())?.len();
            let last = settings::get(tx, "last_backup")?.and_then(|text| {
                let (at, size) = text.split_once(' ')?;
                Some(json!({ "at": at.parse::<i64>().ok()?, "size": size.parse::<i64>().ok()? }))
            });
            let dir = backup::directory(&inner, tx)?;
            let sizes: Map<String, Value> = accounts::usage_by_module(tx, None)?
                .into_iter()
                .filter(|(module, _)| module != SHARED_MODULE)
                .map(|(module, size)| (module, json!(size)))
                .collect();
            Ok(Json(json!({
                "version": inner.app.version,
                "startedAt": inner.started_at,
                "database": database,
                "free": inner.blobs.free_space()?,
                "sizes": sizes,
                "counts": counts(tx, None)?,
                "updates": updates::status(&inner.app, tx)?,
                "backup": {
                    "last": last,
                    "running": inner.backup_running.load(Ordering::SeqCst),
                    "dir": dir.to_string_lossy(),
                    "sameDisk": dir.starts_with(&inner.config.data),
                    "command": format!("sudo {} backup --dir ", inner.app.short),
                },
                "lastCleanup": settings::get(tx, "last_cleanup")?
                    .and_then(|text| serde_json::from_str::<Value>(&text).ok()),
                "events": events::latest(tx, 20)?,
            })))
        })
        .await
}

async fn start_backup(State(state): State<AppState>, _: Admin) -> ApiResult<Json<Value>> {
    let inner = state.clone();
    let report = tokio::task::spawn_blocking(move || backup::run(&inner))
        .await
        .map_err(|_| ApiError::internal())?
        .map_err(|error| {
            tracing::error!(%error, "backup failed");
            ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "backup_failed")
        })?;
    Ok(Json(json!({ "size": report.size })))
}
