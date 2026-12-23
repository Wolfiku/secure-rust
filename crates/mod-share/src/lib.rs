//! Links that open without an account. The server knows how often and how long a link works, but
//! neither what is behind it nor whether it has a password.

use axum::{
    Json, Router,
    body::Bytes,
    extract::{DefaultBodyLimit, Path, State},
    http::{HeaderMap, StatusCode},
    response::Response,
    routing::{get, post, put},
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::Deserialize;
use serde_json::{Value, json};
use sr_core::{
    Admin, ApiError, ApiResult, AppState, Module, User,
    blobs::{self, FULL_BLOCK},
    events,
    objects::{check_quota, chunk_hash, send_chunk},
    session::ClientAddress,
    settings,
    throttle::Throttle,
    util::{Blob, DAY, HOUR, Id, MINUTE, now, same, sha256},
};

pub const MODULE: Module = Module {
    id: "share",
    routes: Some(routes),
    tick: Some(tick),
};

const ENVELOPE: usize = 1 + 12 + 16;
const HEADER_SIZE: usize = ENVELOPE + 1024;
const MANIFEST_KIB: [usize; 7] = [1, 4, 16, 64, 256, 1024, 4096];
const MAX_OPENS: i64 = 1000;
/// How long an opened link may still be downloaded.
const DOWNLOAD_LIFETIME: i64 = HOUR;
const OPEN_LIFETIME: i64 = 48 * HOUR;
/// Wrong passwords from one address, and from everywhere together.
const TRIES_HERE: i64 = 5;
const TRIES_ANYWHERE: i64 = 50;
const TOKEN_HEADER: &str = "x-share-token";

fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/shares",
            get(list)
                .post(create)
                .layer(DefaultBodyLimit::max(6 * 1024 * 1024)),
        )
        .route("/shares/clear", post(clear))
        .route("/admin/shares/clean", post(clean_now))
        .route("/shares/{id}", get(content).delete(withdraw))
        .route("/shares/{id}/finish", post(finish))
        .route(
            "/shares/{id}/chunks/{n}",
            put(write_chunk)
                .layer(DefaultBodyLimit::max(FULL_BLOCK))
                .get(read_own_chunk),
        )
        .route("/public/shares/{id}", get(look))
        .route("/public/shares/{id}/open", post(open))
        .route("/public/shares/{id}/done", post(done))
        .route("/public/shares/{id}/chunks/{n}", get(read_chunk))
}

struct Share {
    user: Id,
    state: String,
    chunks: i64,
    max_opens: Option<i64>,
    opens: i64,
    expires_at: i64,
}

fn load(tx: &Connection, id: Id) -> ApiResult<Share> {
    tx.prepare_cached(
        "SELECT user_id, state, chunks, max_opens, opens, expires_at FROM shares WHERE id = ?1",
    )?
    .query_row([id], |row| {
        Ok(Share {
            user: row.get(0)?,
            state: row.get(1)?,
            chunks: row.get(2)?,
            max_opens: row.get(3)?,
            opens: row.get(4)?,
            expires_at: row.get(5)?,
        })
    })
    .optional()?
    .ok_or_else(ApiError::not_found)
}

/// Every access of a sender goes through here, foreign links look exactly like missing ones.
fn own(state: &AppState, tx: &Connection, user: Id, id: Id) -> ApiResult<Share> {
    let share = load(tx, id)?;
    if share.user != user {
        return Err(ApiError::not_found());
    }
    state.check_module(tx, user, MODULE.id)?;
    Ok(share)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct New {
    id: Id,
    header: Blob,
    manifest: Blob,
    /// The proof itself only arrives here when somebody opens the link.
    proof_hash: Blob,
    chunks: i64,
    max_opens: Option<i64>,
    lifetime: i64,
}

fn check_new(new: &New, limits: &settings::Settings) -> ApiResult<()> {
    let manifest_fits = MANIFEST_KIB
        .iter()
        .any(|kib| new.manifest.0.len() == ENVELOPE + kib * 1024);
    if new.header.0.len() != HEADER_SIZE || !manifest_fits || new.proof_hash.0.len() != 32 {
        return Err(ApiError::bad_request("invalid_share"));
    }
    let opens_fit = match new.max_opens {
        Some(opens) => (1..=MAX_OPENS).contains(&opens),
        None => !limits.share_require_limit,
    };
    if !opens_fit || !(MINUTE..=limits.share_max_days * DAY).contains(&new.lifetime) {
        return Err(ApiError::bad_request("share_limits"));
    }
    if new.chunks < 0 {
        return Err(ApiError::bad_request("invalid_chunks"));
    }
    // Everything but the last block is full, padding must not count against the sender.
    let least = (new.chunks - 1).max(0).saturating_mul(4 * 1024 * 1024);
    if least >= limits.share_max_size {
        return Err(ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "too_large"));
    }
    Ok(())
}

async fn create(
    State(state): State<AppState>,
    user: User,
    Json(new): Json<New>,
) -> ApiResult<Json<Value>> {
    let inner = state.clone();
    state
        .db
        .run(move |tx| {
            inner.check_module(tx, user.id, MODULE.id)?;
            check_new(&new, &settings::load(tx)?)?;
            let size = (new.header.0.len() + new.manifest.0.len()) as i64;
            check_quota(
                tx,
                user.id,
                size + (new.chunks - 1).max(0) * FULL_BLOCK as i64,
            )?;
            inner.blobs.has_room(size as usize)?;
            let now = now();
            let inserted = tx.execute(
                "INSERT OR IGNORE INTO shares
                 VALUES (?1, ?2, ?3, NULL, ?4, ?5, ?6, ?7, ?8, ?9, 0, ?10, ?11)",
                params![
                    new.id,
                    user.id,
                    if new.chunks == 0 { "ready" } else { "open" },
                    new.header,
                    new.manifest,
                    new.proof_hash,
                    new.chunks,
                    size,
                    new.max_opens,
                    now,
                    now + new.lifetime,
                ],
            )?;
            if inserted == 0 {
                return Err(ApiError::conflict("exists"));
            }
            Ok(Json(
                json!({ "id": new.id, "expiresAt": now + new.lifetime }),
            ))
        })
        .await
}

async fn list(State(state): State<AppState>, user: User) -> ApiResult<Json<Value>> {
    let inner = state.clone();
    state
        .db
        .run(move |tx| {
            inner.check_module(tx, user.id, MODULE.id)?;
            let now = now();
            let shares = tx
                .prepare_cached(
                    "SELECT id, state, closed_reason, opens, max_opens, created_at, expires_at
                     FROM shares WHERE user_id = ?1 ORDER BY created_at DESC",
                )?
                .query_map([user.id], |row| {
                    let status: String = row.get(1)?;
                    let expires_at: i64 = row.get(6)?;
                    // The clean-up runs once a minute, nobody should see the time in between.
                    let expired = status == "ready" && expires_at <= now;
                    let reason: Option<String> = row.get(2)?;
                    Ok(json!({
                        "id": row.get::<_, Id>(0)?,
                        "state": if expired { "closed" } else { &status },
                        "reason": if expired { Some("expired".into()) } else { reason },
                        "opens": row.get::<_, i64>(3)?,
                        "maxOpens": row.get::<_, Option<i64>>(4)?,
                        "createdAt": row.get::<_, i64>(5)?,
                        "expiresAt": expires_at,
                    }))
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(Json(json!(shares)))
        })
        .await
}

/// For the sender's own preview, does not count as opening.
async fn content(
    State(state): State<AppState>,
    user: User,
    Path(id): Path<Id>,
) -> ApiResult<Json<Value>> {
    let inner = state.clone();
    state
        .db
        .run(move |tx| {
            let share = own(&inner, tx, user.id, id)?;
            if share.state != "ready" || share.expires_at <= now() {
                return Err(ApiError::not_found());
            }
            let (header, manifest) = envelopes(tx, id)?;
            Ok(Json(json!({
                "header": header,
                "manifest": manifest,
                "opens": share.opens,
                "maxOpens": share.max_opens,
                "expiresAt": share.expires_at,
            })))
        })
        .await
}

fn envelopes(tx: &Connection, id: Id) -> ApiResult<(Blob, Blob)> {
    Ok(tx.query_row(
        "SELECT header, manifest FROM shares WHERE id = ?1 AND header IS NOT NULL",
        [id],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?)
}

async fn write_chunk(
    State(state): State<AppState>,
    user: User,
    Path((id, n)): Path<(Id, i64)>,
    body: Bytes,
) -> ApiResult<StatusCode> {
    let inner = state.clone();
    let size = body.len();
    let known = state
        .db
        .run(move |tx| {
            let share = own(&inner, tx, user.id, id)?;
            if share.state != "open" {
                return Err(ApiError::conflict("finished"));
            }
            blobs::check_block(share.chunks, n, size)?;
            check_quota(tx, user.id, size as i64)?;
            blobs::exists(tx, id, n)
        })
        .await?;
    if known {
        return Ok(StatusCode::NO_CONTENT);
    }
    let inner = state.clone();
    let hash = tokio::task::spawn_blocking(move || inner.blobs.write(id, n, &body))
        .await
        .map_err(|_| ApiError::internal())??;
    let inner = state.clone();
    state
        .db
        .run(move |tx| {
            // The link may have been withdrawn while the block was written.
            let open = own(&inner, tx, user.id, id).is_ok_and(|share| share.state == "open");
            if !open {
                tx.execute("INSERT OR IGNORE INTO blob_trash VALUES (?1)", [id])?;
                return Ok(Err(ApiError::not_found()));
            }
            check_quota(tx, user.id, size as i64)?;
            if blobs::record(tx, id, n, size, &hash)? {
                tx.execute(
                    "UPDATE shares SET size = size + ?2 WHERE id = ?1",
                    params![id, size as i64],
                )?;
            }
            Ok(Ok(StatusCode::NO_CONTENT))
        })
        .await?
}

async fn finish(
    State(state): State<AppState>,
    user: User,
    Path(id): Path<Id>,
) -> ApiResult<Json<Value>> {
    let inner = state.clone();
    state
        .db
        .run(move |tx| {
            let share = own(&inner, tx, user.id, id)?;
            match share.state.as_str() {
                "ready" => return Ok(Json(json!({ "id": id, "expiresAt": share.expires_at }))),
                "open" => {}
                _ => return Err(ApiError::not_found()),
            }
            if blobs::present(tx, id)?.len() as i64 != share.chunks {
                return Err(ApiError::conflict("incomplete"));
            }
            // The promised time starts when the link works, not when the upload began.
            let expires_at: i64 = tx.query_row(
                "UPDATE shares SET state = 'ready', expires_at = ?2 + expires_at - created_at,
                 created_at = ?2 WHERE id = ?1 RETURNING expires_at",
                params![id, now()],
                |row| row.get(0),
            )?;
            Ok(Json(json!({ "id": id, "expiresAt": expires_at })))
        })
        .await
}

async fn read_own_chunk(
    State(state): State<AppState>,
    user: User,
    Path((id, n)): Path<(Id, i64)>,
) -> ApiResult<Response> {
    let inner = state.clone();
    let hash = state
        .db
        .run(move |tx| {
            own(&inner, tx, user.id, id)?;
            chunk_hash(tx, id, n)
        })
        .await?;
    send_chunk(&state, id, n, hash).await
}

/// Takes effect at once, even for somebody who is downloading right now.
async fn withdraw(
    State(state): State<AppState>,
    user: User,
    Path(id): Path<Id>,
) -> ApiResult<StatusCode> {
    let inner = state.clone();
    state
        .db
        .run(move |tx| {
            let share = own(&inner, tx, user.id, id)?;
            match share.state.as_str() {
                "open" => forget(tx, id)?,
                "ready" => close(tx, id, "withdrawn")?,
                _ => {
                    forget_downloads(tx, id)?;
                    empty(tx, id)?;
                }
            }
            Ok(StatusCode::NO_CONTENT)
        })
        .await
}

async fn clear(State(state): State<AppState>, user: User) -> ApiResult<StatusCode> {
    let inner = state.clone();
    state
        .db
        .run(move |tx| {
            inner.check_module(tx, user.id, MODULE.id)?;
            // Links that are still being downloaded stay until that is over.
            tx.execute(
                "DELETE FROM shares WHERE user_id = ?1 AND state = 'closed' AND header IS NULL",
                [user.id],
            )?;
            Ok(StatusCode::NO_CONTENT)
        })
        .await
}

/// A link somebody may open right now. Used up, expired, withdrawn and never existing links all
/// give the same answer.
fn available(state: &AppState, tx: &Connection, id: Id) -> ApiResult<Share> {
    let share = load(tx, id)?;
    if share.state != "ready" || share.expires_at <= now() || !sender_active(state, tx, &share)? {
        return Err(ApiError::not_found());
    }
    Ok(share)
}

fn sender_active(state: &AppState, tx: &Connection, share: &Share) -> ApiResult<bool> {
    let blocked: bool = tx.query_row(
        "SELECT blocked FROM users WHERE id = ?1",
        [share.user],
        |row| row.get(0),
    )?;
    Ok(!blocked && state.modules_for(tx, share.user)?.contains(&MODULE.id))
}

/// What the page shows before the button is pressed. Previews of messengers get this far and
/// must not use up anything.
async fn look(State(state): State<AppState>, Path(id): Path<Id>) -> ApiResult<Json<Value>> {
    let inner = state.clone();
    state
        .db
        .run(move |tx| {
            let share = available(&inner, tx, id)?;
            let (header, _) = envelopes(tx, id)?;
            Ok(Json(json!({
                "header": header,
                "opens": share.opens,
                "maxOpens": share.max_opens,
                "expiresAt": share.expires_at,
            })))
        })
        .await
}

#[derive(Deserialize)]
struct Open {
    proof: Blob,
    /// Chosen by the browser, so that it can repeat a request whose answer got lost.
    token: Blob,
}

async fn open(
    State(state): State<AppState>,
    Path(id): Path<Id>,
    ClientAddress(address): ClientAddress,
    Json(body): Json<Open>,
) -> ApiResult<Json<Value>> {
    if body.proof.0.len() != 32 || body.token.0.len() != 32 {
        return Err(ApiError::bad_request("invalid_share"));
    }
    let inner = state.clone();
    state
        .db
        .run(move |tx| {
            let token = sha256(&body.token.0);
            let again = download_allowed(&inner, tx, id, &token)?;
            let share = if again {
                load(tx, id)?
            } else {
                available(&inner, tx, id)?
            };
            let now = now();
            let subject = id.to_string();
            let here = Throttle::new("share", &subject, &address);
            let anywhere = Throttle::new("share", &subject, "");
            here.check(tx, now)?;
            anywhere.check(tx, now)?;
            let expected: Blob =
                tx.query_row("SELECT proof_hash FROM shares WHERE id = ?1", [id], |row| {
                    row.get(0)
                })?;
            if !same(&sha256(&body.proof.0), &expected.0) {
                here.failed(tx, now, TRIES_HERE)?;
                anywhere.failed(tx, now, TRIES_ANYWHERE)?;
                // As a value, because an error would take back the counting.
                return Ok(Err(ApiError::forbidden("wrong_share_password")));
            }
            here.succeeded(tx)?;
            let (_, manifest) = envelopes(tx, id)?;
            let mut opens = share.opens;
            if !again {
                opens += 1;
                let used_up = share.max_opens.is_some_and(|most| opens >= most);
                tx.execute(
                    "UPDATE shares SET opens = ?2,
                     state = iif(?3, 'closed', state), closed_reason = iif(?3, 'opened', NULL)
                     WHERE id = ?1",
                    params![id, opens, used_up],
                )?;
                tx.execute(
                    "INSERT INTO share_downloads VALUES (?1, ?2, ?3)",
                    params![token, id, (now + DOWNLOAD_LIFETIME).min(share.expires_at)],
                )?;
            }
            Ok(Ok(Json(json!({
                "manifest": manifest,
                "opens": opens,
                "maxOpens": share.max_opens,
                "expiresAt": share.expires_at,
            }))))
        })
        .await?
}

fn download_allowed(
    state: &AppState,
    tx: &Connection,
    id: Id,
    token: &[u8; 32],
) -> ApiResult<bool> {
    let found = tx
        .prepare_cached(
            "SELECT 1 FROM share_downloads
             WHERE token_hash = ?1 AND share_id = ?2 AND expires_at > ?3",
        )?
        .query_row(params![token, id, now()], |_| Ok(()))
        .optional()?
        .is_some();
    Ok(found && sender_active(state, tx, &load(tx, id)?)?)
}

fn token_from(headers: &HeaderMap) -> ApiResult<[u8; 32]> {
    let text = headers
        .get(TOKEN_HEADER)
        .and_then(|value| value.to_str().ok())
        .ok_or_else(ApiError::not_found)?;
    let token: Blob = serde_json::from_value(json!(text)).map_err(|_| ApiError::not_found())?;
    Ok(sha256(&token.0))
}

async fn read_chunk(
    State(state): State<AppState>,
    Path((id, n)): Path<(Id, i64)>,
    headers: HeaderMap,
) -> ApiResult<Response> {
    let token = token_from(&headers)?;
    let inner = state.clone();
    let hash = state
        .db
        .run(move |tx| {
            if !download_allowed(&inner, tx, id, &token)? {
                return Err(ApiError::not_found());
            }
            chunk_hash(tx, id, n)
        })
        .await?;
    send_chunk(&state, id, n, hash).await
}

/// The recipient has everything. A used up link does not have to wait for the hour to pass.
async fn done(
    State(state): State<AppState>,
    Path(id): Path<Id>,
    headers: HeaderMap,
) -> ApiResult<Json<Value>> {
    let token = token_from(&headers)?;
    state
        .db
        .run(move |tx| {
            tx.execute(
                "DELETE FROM share_downloads WHERE token_hash = ?1 AND share_id = ?2",
                params![token, id],
            )?;
            Ok(Json(json!({ "deleted": settle(tx, id)? })))
        })
        .await
}

fn forget_downloads(tx: &Connection, id: Id) -> ApiResult<()> {
    tx.execute("DELETE FROM share_downloads WHERE share_id = ?1", [id])?;
    Ok(())
}

fn close(tx: &Connection, id: Id, reason: &str) -> ApiResult<()> {
    tx.execute(
        "UPDATE shares SET state = 'closed', closed_reason = ?2 WHERE id = ?1",
        params![id, reason],
    )?;
    forget_downloads(tx, id)?;
    empty(tx, id)
}

/// Removes the content, only the row for the sender's list stays.
fn empty(tx: &Connection, id: Id) -> ApiResult<()> {
    blobs::discard(tx, id)?;
    tx.execute(
        "UPDATE shares SET header = NULL, manifest = NULL, proof_hash = NULL, size = 0
         WHERE id = ?1",
        [id],
    )?;
    Ok(())
}

/// Empties a closed link nobody is downloading any more. Tells whether the content is gone.
fn settle(tx: &Connection, id: Id) -> ApiResult<bool> {
    let finished = tx
        .query_row(
            "SELECT state = 'closed' AND NOT EXISTS
               (SELECT 1 FROM share_downloads WHERE share_id = shares.id)
             FROM shares WHERE id = ?1",
            [id],
            |row| row.get(0),
        )
        .optional()?
        .unwrap_or(true);
    if finished {
        empty(tx, id)?;
    }
    Ok(finished)
}

fn ids(tx: &Connection, sql: &str, values: impl rusqlite::Params) -> ApiResult<Vec<Id>> {
    Ok(tx
        .prepare_cached(sql)?
        .query_map(values, |row| row.get(0))?
        .collect::<Result<_, _>>()?)
}

/// Removes everything whose time is over and returns how many contents that were.
fn clean(tx: &Connection, now: i64) -> ApiResult<i64> {
    let mut removed = 0;
    tx.execute("DELETE FROM share_downloads WHERE expires_at <= ?1", [now])?;
    let expired = "SELECT id FROM shares WHERE state = 'ready' AND expires_at <= ?1";
    for id in ids(tx, expired, [now])? {
        close(tx, id, "expired")?;
        removed += 1;
    }
    let used_up = "SELECT id FROM shares WHERE state = 'closed' AND header IS NOT NULL";
    for id in ids(tx, used_up, [])? {
        removed += i64::from(settle(tx, id)?);
    }
    let abandoned = "SELECT id FROM shares WHERE state = 'open' AND created_at < ?1";
    for id in ids(tx, abandoned, [now - OPEN_LIFETIME])? {
        forget(tx, id)?;
        removed += 1;
    }
    settings::set(
        tx,
        "last_cleanup",
        &json!({ "at": now, "removed": removed }).to_string(),
    )?;
    if removed > 0 {
        events::record(tx, "shares_cleaned", None, Some(removed))?;
    }
    Ok(removed)
}

/// An upload that never became a link leaves nothing behind, not even in the list.
fn forget(tx: &Connection, id: Id) -> ApiResult<()> {
    blobs::discard(tx, id)?;
    // A block may have been written without having been recorded.
    tx.execute("INSERT OR IGNORE INTO blob_trash VALUES (?1)", [id])?;
    tx.execute("DELETE FROM shares WHERE id = ?1", [id])?;
    Ok(())
}

async fn clean_now(State(state): State<AppState>, _: Admin) -> ApiResult<Json<Value>> {
    let removed = state.db.run(move |tx| clean(tx, now())).await?;
    let inner = state.clone();
    state.db.run(move |tx| inner.blobs.empty_trash(tx)).await?;
    Ok(Json(json!({ "removed": removed })))
}

fn tick(state: &AppState) -> ApiResult<()> {
    state.db.write(|tx| clean(tx, now()).map(|_| ()))
}
