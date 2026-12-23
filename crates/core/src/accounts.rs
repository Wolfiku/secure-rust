//! Sign-up, login, recovery and everything a user can do with their own account. The server only
//! ever sees derived login keys and wrapped account keys.

use crate::{
    ApiError, ApiResult, AppState, User, blobs, events,
    session::{self, ClientAddress},
    settings::{self, Registration},
    state::SHARED_MODULE,
    throttle::{Outcome, Throttle},
    util::{Blob, Id, MINUTE, now, random, same, sha256},
};
use axum::{
    Json, Router,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    routing::{delete, get, post},
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

const SETUP_LIFETIME: i64 = 30 * MINUTE;
const SETUP_ATTEMPTS: i64 = 10;
/// Wrapped keys have one fixed length: version, nonce, 32 bytes and tag.
const WRAPPED_LEN: usize = 1 + 12 + 32 + 16;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/info", get(info))
        .route("/prelogin", post(prelogin))
        .route("/login", post(login))
        .route("/logout", post(logout))
        .route("/session", get(current))
        .route("/register", post(register))
        .route("/invite", post(invite_info))
        .route("/recover/start", post(recover_start))
        .route("/recover/finish", post(recover_finish))
        .route("/account/password", post(change_password))
        .route("/account/recovery", post(change_recovery))
        .route("/account/sessions", get(sessions))
        .route("/account/sessions/{id}", delete(end_session))
        .route("/account/usage", get(usage))
        .route("/account/delete", post(delete_account))
}

#[derive(Clone, Copy, Serialize, Deserialize)]
struct Kdf {
    m: i64,
    t: i64,
    p: i64,
}

const DEFAULT_KDF: Kdf = Kdf {
    m: 65536,
    t: 3,
    p: 1,
};

impl Kdf {
    fn valid(&self) -> bool {
        (65536..=1_048_576).contains(&self.m)
            && (3..=20).contains(&self.t)
            && (1..=4).contains(&self.p)
    }
}

/// Everything that is replaced when the password changes.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PasswordKeys {
    salt: Blob,
    kdf: Kdf,
    auth: Blob,
    wrapped_key: Blob,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RecoveryKeys {
    recovery_auth: Blob,
    recovery_key: Blob,
}

impl PasswordKeys {
    fn check(&self) -> ApiResult<()> {
        let valid = self.salt.0.len() == 16
            && self.auth.0.len() == 32
            && self.wrapped_key.0.len() == WRAPPED_LEN
            && self.kdf.valid();
        valid
            .then_some(())
            .ok_or(ApiError::bad_request("invalid_keys"))
    }

    fn store(&self, tx: &Connection, user: Id) -> ApiResult<()> {
        tx.execute(
            "UPDATE users SET salt = ?2, kdf_m = ?3, kdf_t = ?4, kdf_p = ?5, auth_hash = ?6,
             wrapped_key = ?7 WHERE id = ?1",
            params![
                user,
                self.salt,
                self.kdf.m,
                self.kdf.t,
                self.kdf.p,
                sha256(&self.auth.0),
                self.wrapped_key
            ],
        )?;
        Ok(())
    }
}

impl RecoveryKeys {
    fn check(&self) -> ApiResult<()> {
        let valid = self.recovery_auth.0.len() == 32 && self.recovery_key.0.len() == WRAPPED_LEN;
        valid
            .then_some(())
            .ok_or(ApiError::bad_request("invalid_keys"))
    }

    fn store(&self, tx: &Connection, user: Id) -> ApiResult<()> {
        tx.execute(
            "UPDATE users SET recovery_hash = ?2, recovery_key = ?3 WHERE id = ?1",
            params![user, sha256(&self.recovery_auth.0), self.recovery_key],
        )?;
        Ok(())
    }
}

pub fn valid_name(name: &str) -> bool {
    (2..=32).contains(&name.len())
        && name
            .bytes()
            .all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'.' | b'_' | b'-'))
        && name.as_bytes()[0].is_ascii_alphanumeric()
}

fn normalize(name: &str) -> String {
    name.trim().to_lowercase()
}

pub fn setup_needed(tx: &Connection) -> ApiResult<bool> {
    Ok(
        !tx.query_row("SELECT EXISTS (SELECT 1 FROM users)", [], |row| {
            row.get::<_, bool>(0)
        })?,
    )
}

/// Creates a new setup code and forgets the previous one.
pub fn create_setup_code(tx: &Connection) -> ApiResult<String> {
    const ALPHABET: &[u8; 32] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code: String = random::<8>()
        .iter()
        .map(|byte| ALPHABET[(byte % 32) as usize] as char)
        .collect();
    tx.execute(
        "INSERT OR REPLACE INTO setup_code VALUES (1, ?1, ?2, 0)",
        params![sha256(code.as_bytes()), now() + SETUP_LIFETIME],
    )?;
    Ok(format!("{}-{}", &code[..4], &code[4..]))
}

/// Keeps the counted attempt although the request fails, therefore the nested result.
fn use_setup_code(tx: &Connection, code: &str) -> ApiResult<ApiResult<()>> {
    let code: String = code
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_uppercase())
        .collect();
    let row: Option<(Vec<u8>, i64, i64)> = tx
        .query_row(
            "SELECT code_hash, expires_at, attempts FROM setup_code",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()?;
    let Some((hash, expires_at, attempts)) = row else {
        return Ok(Err(ApiError::forbidden("setup_code_expired")));
    };
    if expires_at < now() || attempts >= SETUP_ATTEMPTS {
        return Ok(Err(ApiError::forbidden("setup_code_expired")));
    }
    if !same(&hash, &sha256(code.as_bytes())) {
        tx.execute("UPDATE setup_code SET attempts = attempts + 1", [])?;
        return Ok(Err(ApiError::forbidden("setup_code_wrong")));
    }
    tx.execute("DELETE FROM setup_code", [])?;
    Ok(Ok(()))
}

async fn info(State(state): State<AppState>) -> ApiResult<Json<Value>> {
    let app = state.app;
    let version = app.version;
    state
        .db
        .run(move |tx| {
            Ok(Json(json!({
                "app": app.short,
                "version": version,
                "setupNeeded": setup_needed(tx)?,
                "registration": settings::load(tx)?.registration,
            })))
        })
        .await
}

#[derive(Deserialize)]
struct NameOnly {
    name: String,
}

async fn prelogin(
    State(state): State<AppState>,
    Json(body): Json<NameOnly>,
) -> ApiResult<Json<Value>> {
    let name = normalize(&body.name);
    state
        .db
        .run(move |tx| {
            let secret = settings::server_secret(tx)?;
            let made_up = sha256(&[&secret, b"salt".as_slice(), name.as_bytes()].concat());
            let row = tx
                .query_row(
                    "SELECT salt, kdf_m, kdf_t, kdf_p FROM users WHERE name = ?1",
                    [&name],
                    |row| {
                        let kdf = Kdf {
                            m: row.get(1)?,
                            t: row.get(2)?,
                            p: row.get(3)?,
                        };
                        Ok((row.get::<_, Blob>(0)?, kdf))
                    },
                )
                .optional()?;
            let (salt, kdf) = row.unwrap_or((Blob(made_up[..16].to_vec()), DEFAULT_KDF));
            Ok(Json(json!({ "salt": salt, "kdf": kdf })))
        })
        .await
}

/// Counts the failure and reports a pause to the administrators.
fn login_failed(
    tx: &Connection,
    throttle: &Throttle,
    name: &str,
    code: &'static str,
) -> ApiResult<ApiError> {
    let allowed = settings::load(tx)?.login_attempts;
    match throttle.failed(tx, now(), allowed)? {
        Outcome::Counted => Ok(ApiError::unauthorized(code)),
        Outcome::Paused(length) => {
            // Unknown names are left out, people sometimes type their password there.
            let known: bool = tx.query_row(
                "SELECT EXISTS (SELECT 1 FROM users WHERE name = ?1)",
                [name],
                |row| row.get(0),
            )?;
            events::record(
                tx,
                "login_paused",
                known.then_some(name),
                Some(length / MINUTE),
            )?;
            Ok(ApiError::new(StatusCode::TOO_MANY_REQUESTS, "paused")
                .with("retryAfter", length / 1000))
        }
    }
}

#[derive(Deserialize)]
struct Login {
    name: String,
    auth: Blob,
    #[serde(default)]
    device: String,
}

async fn login(
    State(state): State<AppState>,
    ClientAddress(address): ClientAddress,
    Json(body): Json<Login>,
) -> ApiResult<(HeaderMap, Json<Value>)> {
    let name = normalize(&body.name);
    let inner = state.clone();
    let (token, answer) = state
        .db
        .run(move |tx| {
            let throttle = Throttle::new("login", &name, &address);
            throttle.check(tx, now())?;
            let row: Option<(Id, Vec<u8>, bool)> = tx
                .query_row(
                    "SELECT id, auth_hash, blocked FROM users WHERE name = ?1",
                    [&name],
                    |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
                )
                .optional()?;
            let given = sha256(&body.auth.0);
            let expected = row.as_ref().map_or([0; 32].as_slice(), |row| &row.1);
            let matches = same(&given, expected);
            let Some((id, _, blocked)) = row.filter(|_| matches) else {
                return Ok(Err(login_failed(tx, &throttle, &name, "wrong_login")?));
            };
            throttle.succeeded(tx)?;
            if blocked {
                return Ok(Err(ApiError::forbidden("blocked")));
            }
            let token = session::create(tx, id, &body.device)?;
            Ok(Ok((token, describe(&inner, tx, id)?)))
        })
        .await??;
    Ok((session::set_cookie(&state, &token), Json(answer)))
}

/// What the browser needs to unlock and to build its navigation.
fn describe(state: &AppState, tx: &Connection, user: Id) -> ApiResult<Value> {
    let modules = state.modules_for(tx, user)?;
    let settings = settings::load(tx)?;
    Ok(tx.query_row(
        "SELECT name, role, salt, kdf_m, kdf_t, kdf_p, wrapped_key FROM users WHERE id = ?1",
        [user],
        |row| {
            Ok(json!({
                "id": user,
                "name": row.get::<_, String>(0)?,
                "admin": row.get::<_, String>(1)? == "admin",
                "salt": row.get::<_, Blob>(2)?,
                "kdf": { "m": row.get::<_, i64>(3)?, "t": row.get::<_, i64>(4)?, "p": row.get::<_, i64>(5)? },
                "wrappedKey": row.get::<_, Blob>(6)?,
                "modules": modules,
                "quota": settings.quota,
                "share": {
                    "maxSize": settings.share_max_size,
                    "maxDays": settings.share_max_days,
                    "requireLimit": settings.share_require_limit,
                },
                "files": { "versionDays": settings.file_version_days },
            }))
        },
    )?)
}

async fn current(State(state): State<AppState>, user: User) -> ApiResult<Json<Value>> {
    let inner = state.clone();
    state
        .db
        .run(move |tx| Ok(Json(describe(&inner, tx, user.id)?)))
        .await
}

async fn logout(State(state): State<AppState>, user: User) -> ApiResult<(HeaderMap, StatusCode)> {
    state
        .db
        .run(move |tx| {
            tx.execute("DELETE FROM sessions WHERE id = ?1", [user.session])?;
            Ok(())
        })
        .await?;
    Ok((session::clear_cookie(&state), StatusCode::NO_CONTENT))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Register {
    id: Id,
    name: String,
    setup_code: Option<String>,
    invite: Option<String>,
    #[serde(flatten)]
    password: PasswordKeys,
    #[serde(flatten)]
    recovery: RecoveryKeys,
    #[serde(default)]
    device: String,
}

fn invited_name(tx: &Connection, token: &str) -> ApiResult<String> {
    if settings::load(tx)?.registration == Registration::Closed {
        return Err(ApiError::forbidden("invite_invalid"));
    }
    tx.query_row(
        "SELECT name FROM invites WHERE token_hash = ?1 AND expires_at > ?2",
        params![sha256(token.as_bytes()), now()],
        |row| row.get(0),
    )
    .optional()?
    .ok_or(ApiError::forbidden("invite_invalid"))
}

async fn register(
    State(state): State<AppState>,
    Json(body): Json<Register>,
) -> ApiResult<(HeaderMap, Json<Value>)> {
    body.password.check()?;
    body.recovery.check()?;
    let name = normalize(&body.name);
    if !valid_name(&name) {
        return Err(ApiError::bad_request("invalid_name"));
    }
    let inner = state.clone();
    let (token, answer) = state
        .db
        .run(move |tx| {
            let first = setup_needed(tx)?;
            if first {
                if let Err(error) = use_setup_code(tx, body.setup_code.as_deref().unwrap_or(""))? {
                    return Ok(Err(error));
                }
            } else if let Some(invite) = &body.invite {
                if invited_name(tx, invite)? != name {
                    return Err(ApiError::forbidden("invite_invalid"));
                }
            } else if settings::load(tx)?.registration != Registration::Open {
                return Err(ApiError::forbidden("registration_closed"));
            }
            let taken: bool = tx.query_row(
                "SELECT EXISTS (SELECT 1 FROM users WHERE name = ?1 OR id = ?2)
                 OR (?3 AND EXISTS (SELECT 1 FROM invites WHERE name = ?1 AND expires_at > ?4))",
                params![name, body.id, body.invite.is_none(), now()],
                |row| row.get(0),
            )?;
            if taken {
                return Err(ApiError::conflict("name_taken"));
            }
            tx.execute(
                "INSERT INTO users VALUES (?1, ?2, ?3, 0, x'', 0, 0, 0, x'', x'', x'', x'', ?4, ?4)",
                params![body.id, name, if first { "admin" } else { "user" }, now()],
            )?;
            body.password.store(tx, body.id)?;
            body.recovery.store(tx, body.id)?;
            tx.execute("DELETE FROM invites WHERE name = ?1", [&name])?;
            events::record(tx, "account_created", Some(&name), None)?;
            let token = session::create(tx, body.id, &body.device)?;
            Ok(Ok((token, describe(&inner, tx, body.id)?)))
        })
        .await??;
    Ok((session::set_cookie(&state, &token), Json(answer)))
}

#[derive(Deserialize)]
struct InviteToken {
    token: String,
}

async fn invite_info(
    State(state): State<AppState>,
    Json(body): Json<InviteToken>,
) -> ApiResult<Json<Value>> {
    state
        .db
        .run(move |tx| Ok(Json(json!({ "name": invited_name(tx, &body.token)? }))))
        .await
}

/// Checks the proof from the recovery key, with the same brake as the login.
fn check_recovery(
    tx: &Connection,
    name: &str,
    auth: &Blob,
    address: &str,
) -> ApiResult<ApiResult<Id>> {
    let throttle = Throttle::new("recover", name, address);
    throttle.check(tx, now())?;
    let row: Option<(Id, Vec<u8>, bool)> = tx
        .query_row(
            "SELECT id, recovery_hash, blocked FROM users WHERE name = ?1",
            [name],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()?;
    let expected = row.as_ref().map_or([0; 32].as_slice(), |row| &row.1);
    let matches = same(&sha256(&auth.0), expected);
    let Some((id, _, blocked)) = row.filter(|_| matches) else {
        return Ok(Err(login_failed(tx, &throttle, name, "wrong_recovery")?));
    };
    throttle.succeeded(tx)?;
    if blocked {
        return Ok(Err(ApiError::forbidden("blocked")));
    }
    Ok(Ok(id))
}

#[derive(Deserialize)]
struct RecoverStart {
    name: String,
    auth: Blob,
}

async fn recover_start(
    State(state): State<AppState>,
    ClientAddress(address): ClientAddress,
    Json(body): Json<RecoverStart>,
) -> ApiResult<Json<Value>> {
    let name = normalize(&body.name);
    state
        .db
        .run(move |tx| {
            let id = match check_recovery(tx, &name, &body.auth, &address)? {
                Ok(id) => id,
                Err(error) => return Ok(Err(error)),
            };
            let key: Blob = tx.query_row(
                "SELECT recovery_key FROM users WHERE id = ?1",
                [id],
                |row| row.get(0),
            )?;
            Ok(Ok(Json(json!({ "id": id, "recoveryKey": key }))))
        })
        .await?
}

#[derive(Deserialize)]
struct RecoverFinish {
    name: String,
    proof: Blob,
    #[serde(flatten)]
    password: PasswordKeys,
    #[serde(flatten)]
    recovery: RecoveryKeys,
    #[serde(default)]
    device: String,
}

async fn recover_finish(
    State(state): State<AppState>,
    ClientAddress(address): ClientAddress,
    Json(body): Json<RecoverFinish>,
) -> ApiResult<(HeaderMap, Json<Value>)> {
    body.password.check()?;
    body.recovery.check()?;
    let name = normalize(&body.name);
    let inner = state.clone();
    let (token, answer) = state
        .db
        .run(move |tx| {
            let id = match check_recovery(tx, &name, &body.proof, &address)? {
                Ok(id) => id,
                Err(error) => return Ok(Err(error)),
            };
            body.password.store(tx, id)?;
            body.recovery.store(tx, id)?;
            session::end_others(tx, id, None)?;
            events::record(tx, "account_recovered", Some(&name), None)?;
            let token = session::create(tx, id, &body.device)?;
            Ok(Ok((token, describe(&inner, tx, id)?)))
        })
        .await??;
    Ok((session::set_cookie(&state, &token), Json(answer)))
}

/// Confirms the password of a signed-in user before a change that cannot be undone.
fn confirm(tx: &Connection, user: &User, auth: &Blob, address: &str) -> ApiResult<ApiResult<()>> {
    let throttle = Throttle::new("confirm", &user.name, address);
    throttle.check(tx, now())?;
    let hash: Vec<u8> = tx.query_row(
        "SELECT auth_hash FROM users WHERE id = ?1",
        [user.id],
        |row| row.get(0),
    )?;
    if !same(&hash, &sha256(&auth.0)) {
        return Ok(Err(login_failed(
            tx,
            &throttle,
            &user.name,
            "wrong_password",
        )?));
    }
    throttle.succeeded(tx)?;
    Ok(Ok(()))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChangePassword {
    current_auth: Blob,
    #[serde(flatten)]
    password: PasswordKeys,
}

async fn change_password(
    State(state): State<AppState>,
    ClientAddress(address): ClientAddress,
    user: User,
    Json(body): Json<ChangePassword>,
) -> ApiResult<StatusCode> {
    body.password.check()?;
    state
        .db
        .run(move |tx| {
            if let Err(error) = confirm(tx, &user, &body.current_auth, &address)? {
                return Ok(Err(error));
            }
            body.password.store(tx, user.id)?;
            session::end_others(tx, user.id, Some(user.session))?;
            Ok(Ok(StatusCode::NO_CONTENT))
        })
        .await?
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChangeRecovery {
    current_auth: Blob,
    #[serde(flatten)]
    recovery: RecoveryKeys,
}

async fn change_recovery(
    State(state): State<AppState>,
    ClientAddress(address): ClientAddress,
    user: User,
    Json(body): Json<ChangeRecovery>,
) -> ApiResult<StatusCode> {
    body.recovery.check()?;
    state
        .db
        .run(move |tx| {
            if let Err(error) = confirm(tx, &user, &body.current_auth, &address)? {
                return Ok(Err(error));
            }
            body.recovery.store(tx, user.id)?;
            Ok(Ok(StatusCode::NO_CONTENT))
        })
        .await?
}

async fn sessions(State(state): State<AppState>, user: User) -> ApiResult<Json<Value>> {
    state
        .db
        .run(move |tx| {
            let list: Vec<Value> = tx
                .prepare(
                    "SELECT id, device, last_seen FROM sessions WHERE user_id = ?1
                     ORDER BY id = ?2 DESC, last_seen DESC",
                )?
                .query_map(params![user.id, user.session], |row| {
                    let id: Id = row.get(0)?;
                    Ok(json!({
                        "id": id,
                        "device": row.get::<_, String>(1)?,
                        "lastSeen": row.get::<_, i64>(2)?,
                        "current": id == user.session,
                    }))
                })?
                .collect::<Result<_, _>>()?;
            Ok(Json(json!(list)))
        })
        .await
}

async fn end_session(
    State(state): State<AppState>,
    user: User,
    Path(id): Path<Id>,
) -> ApiResult<StatusCode> {
    state
        .db
        .run(move |tx| {
            let count = tx.execute(
                "DELETE FROM sessions WHERE id = ?1 AND user_id = ?2",
                params![id, user.id],
            )?;
            (count == 1)
                .then_some(StatusCode::NO_CONTENT)
                .ok_or_else(ApiError::not_found)
        })
        .await
}

pub fn usage_by_module(tx: &Connection, user: Option<Id>) -> ApiResult<Vec<(String, i64)>> {
    let rows = tx
        .prepare_cached(
            "SELECT module, sum(size) FROM (
               SELECT module, size FROM objects WHERE ?1 IS NULL OR user_id = ?1
               UNION ALL
               SELECT 'share', size FROM shares WHERE ?1 IS NULL OR user_id = ?1
             ) GROUP BY module",
        )?
        .query_map([user], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;
    Ok(rows)
}

async fn usage(State(state): State<AppState>, user: User) -> ApiResult<Json<Value>> {
    state
        .db
        .run(move |tx| {
            let modules = usage_by_module(tx, Some(user.id))?;
            let total: i64 = modules.iter().map(|(_, size)| size).sum();
            let by_module: serde_json::Map<String, Value> = modules
                .into_iter()
                .filter(|(module, _)| module != SHARED_MODULE)
                .map(|(module, size)| (module, json!(size)))
                .collect();
            Ok(Json(json!({
                "total": total,
                "quota": settings::load(tx)?.quota,
                "modules": by_module,
            })))
        })
        .await
}

/// Refuses to leave the server without anyone who can manage it.
pub fn protect_last_admin(tx: &Connection, user: Id) -> ApiResult<()> {
    let last: bool = tx.query_row(
        "SELECT EXISTS (SELECT 1 FROM users WHERE id = ?1 AND role = 'admin' AND NOT blocked)
         AND NOT EXISTS (SELECT 1 FROM users WHERE id <> ?1 AND role = 'admin' AND NOT blocked)",
        [user],
        |row| row.get(0),
    )?;
    if last {
        Err(ApiError::conflict("last_admin"))
    } else {
        Ok(())
    }
}

pub fn remove_user(tx: &Connection, user: Id) -> ApiResult<()> {
    let owners: Vec<Id> = tx
        .prepare(
            "SELECT id FROM objects WHERE user_id = ?1 AND chunks > 0
             UNION SELECT id FROM shares WHERE user_id = ?1 AND chunks > 0",
        )?
        .query_map([user], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    for owner in owners {
        blobs::discard(tx, owner)?;
    }
    if tx.execute("DELETE FROM users WHERE id = ?1", [user])? == 0 {
        return Err(ApiError::not_found());
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeleteAccount {
    current_auth: Blob,
}

async fn delete_account(
    State(state): State<AppState>,
    ClientAddress(address): ClientAddress,
    user: User,
    Json(body): Json<DeleteAccount>,
) -> ApiResult<(HeaderMap, StatusCode)> {
    state
        .db
        .run(move |tx| {
            if let Err(error) = confirm(tx, &user, &body.current_auth, &address)? {
                return Ok(Err(error));
            }
            protect_last_admin(tx, user.id)?;
            remove_user(tx, user.id)?;
            events::record(tx, "account_deleted", Some(&user.name), None)?;
            Ok(Ok(()))
        })
        .await??;
    Ok((session::clear_cookie(&state), StatusCode::NO_CONTENT))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names() {
        for good in ["mara", "a1", "tom.k", "x_y-z"] {
            assert!(valid_name(good), "{good}");
        }
        for bad in ["", "a", "Mara", ".a", "a b", "jörg", "a/b", &"a".repeat(33)] {
            assert!(!valid_name(bad), "{bad}");
        }
    }
}
