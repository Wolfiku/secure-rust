//! Object store. The server cannot tell a note from a folder, it only keeps encrypted objects.

use crate::{
    ApiError, ApiResult, AppState, User,
    blobs::{self, FULL_BLOCK},
    settings,
    util::{Blob, DAY, HOUR, Id, now},
};
use axum::{
    Json, Router,
    body::Bytes,
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
    routing::{get, post, put},
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::Deserialize;
use serde_json::{Value, json};

/// Largest meta of the format: version, wrapped key, 4 MiB and tag.
const META_MAX: usize = 1 + 61 + 4 * 1024 * 1024 + 16;
const META_SIZES: [usize; 7] = [1, 4, 16, 64, 256, 1024, 4096];
const MAX_CHUNKS: i64 = 1_000_000;
const PAGE_BYTES: usize = 2 * 1024 * 1024;
const OPEN_LIFETIME: i64 = 48 * HOUR;
const TOMBSTONE_LIFETIME: i64 = 30 * DAY;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/objects", get(list))
        .route("/objects/batch", post(batch))
        // A batch may carry several folders in base64.
        .layer(DefaultBodyLimit::max(4 * META_MAX))
        .route("/objects/{id}", get(read))
        .route("/objects/{id}/finish", post(finish))
        .route("/objects/{id}/chunks", get(present))
        .route(
            "/objects/{id}/chunks/{n}",
            put(write_chunk)
                .layer(DefaultBodyLimit::max(FULL_BLOCK))
                .get(read_chunk),
        )
}

pub fn check_meta(meta: &Blob) -> ApiResult<()> {
    let valid = META_SIZES
        .iter()
        .any(|kib| meta.0.len() == 1 + 61 + kib * 1024 + 16);
    valid
        .then_some(())
        .ok_or(ApiError::bad_request("invalid_meta"))
}

/// Refuses when `extra` more bytes would exceed the limit of this user over all apps.
pub fn check_quota(tx: &Connection, user: Id, extra: i64) -> ApiResult<()> {
    let Some(quota) = settings::load(tx)?.quota else {
        return Ok(());
    };
    let used: i64 = tx
        .prepare_cached(
            "SELECT (SELECT ifnull(sum(size), 0) FROM objects WHERE user_id = ?1)
                  + (SELECT ifnull(sum(size), 0) FROM shares WHERE user_id = ?1)",
        )?
        .query_row([user], |row| row.get(0))?;
    if used + extra > quota {
        return Err(
            ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "quota_exceeded")
                .with("used", used)
                .with("quota", quota),
        );
    }
    Ok(())
}

fn next_seq(tx: &Connection) -> ApiResult<i64> {
    Ok(tx
        .prepare_cached("UPDATE sequence SET value = value + 1 RETURNING value")?
        .query_row([], |row| row.get(0))?)
}

struct Row {
    module: String,
    state: String,
    rev: i64,
    chunks: i64,
}

/// Every access goes through here, foreign objects look exactly like missing ones.
fn find(state: &AppState, tx: &Connection, user: Id, id: Id) -> ApiResult<Row> {
    let row = tx
        .prepare_cached(
            "SELECT module, state, rev, chunks FROM objects
             WHERE id = ?1 AND user_id = ?2 AND state <> 'deleted'",
        )?
        .query_row(params![id, user], |row| {
            Ok(Row {
                module: row.get(0)?,
                state: row.get(1)?,
                rev: row.get(2)?,
                chunks: row.get(3)?,
            })
        })
        .optional()?
        .ok_or_else(ApiError::not_found)?;
    state.check_module(tx, user, &row.module)?;
    Ok(row)
}

#[derive(Deserialize)]
struct ListQuery {
    module: String,
    #[serde(default)]
    since: i64,
}

async fn list(
    State(state): State<AppState>,
    user: User,
    Query(query): Query<ListQuery>,
) -> ApiResult<Json<Value>> {
    let inner = state.clone();
    state
        .db
        .run(move |tx| {
            inner.check_module(tx, user.id, &query.module)?;
            let mut statement = tx.prepare_cached(
                "SELECT id, kind, state, rev, seq, created_at, updated_at, meta, chunks, size
                 FROM objects WHERE user_id = ?1 AND module = ?2 AND seq > ?3 ORDER BY seq",
            )?;
            let mut rows = statement.query(params![user.id, query.module, query.since])?;
            let mut items = Vec::new();
            let mut cursor = query.since;
            let mut bytes = 0;
            let mut more = false;
            while let Some(row) = rows.next()? {
                if bytes >= PAGE_BYTES {
                    more = true;
                    break;
                }
                let status: String = row.get(2)?;
                cursor = row.get(4)?;
                // A first sync has nothing to forget.
                if status == "deleted" && query.since == 0 {
                    continue;
                }
                let meta: Option<Blob> = row.get(7)?;
                bytes += 256 + meta.as_ref().map_or(0, |meta| meta.0.len());
                items.push(json!({
                    "id": row.get::<_, Id>(0)?,
                    "kind": row.get::<_, String>(1)?,
                    "state": status,
                    "rev": row.get::<_, i64>(3)?,
                    "createdAt": row.get::<_, i64>(5)?,
                    "updatedAt": row.get::<_, i64>(6)?,
                    "meta": meta,
                    "chunks": row.get::<_, i64>(8)?,
                    "size": row.get::<_, i64>(9)?,
                }));
            }
            Ok(Json(
                json!({ "items": items, "cursor": cursor, "more": more }),
            ))
        })
        .await
}

async fn read(
    State(state): State<AppState>,
    user: User,
    Path(id): Path<Id>,
) -> ApiResult<Json<Value>> {
    let inner = state.clone();
    state
        .db
        .run(move |tx| {
            find(&inner, tx, user.id, id)?;
            Ok(Json(tx.query_row(
                "SELECT kind, state, rev, created_at, updated_at, meta, chunks, size
                 FROM objects WHERE id = ?1",
                [id],
                |row| {
                    Ok(json!({
                        "id": id,
                        "kind": row.get::<_, String>(0)?,
                        "state": row.get::<_, String>(1)?,
                        "rev": row.get::<_, i64>(2)?,
                        "createdAt": row.get::<_, i64>(3)?,
                        "updatedAt": row.get::<_, i64>(4)?,
                        "meta": row.get::<_, Blob>(5)?,
                        "chunks": row.get::<_, i64>(6)?,
                        "size": row.get::<_, i64>(7)?,
                    }))
                },
            )?))
        })
        .await
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "lowercase")]
enum Operation {
    Create {
        id: Id,
        module: String,
        kind: Kind,
        meta: Blob,
        #[serde(default)]
        chunks: i64,
    },
    Update {
        id: Id,
        rev: i64,
        meta: Blob,
        /// A file turns into an old version of itself and back.
        kind: Option<Kind>,
    },
    Delete {
        id: Id,
        /// Left out when the content does not matter any more, for example in the trash.
        rev: Option<i64>,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Content,
    Aux,
}

impl Kind {
    fn name(&self) -> &'static str {
        match self {
            Kind::Content => "content",
            Kind::Aux => "aux",
        }
    }
}

/// All operations succeed together or none does. Moving a file touches two folders, and a crash
/// in between must not lose it.
async fn batch(
    State(state): State<AppState>,
    user: User,
    Json(operations): Json<Vec<Operation>>,
) -> ApiResult<Json<Value>> {
    if operations.is_empty() || operations.len() > 1000 {
        return Err(ApiError::bad_request("invalid_batch"));
    }
    let inner = state.clone();
    state
        .db
        .run(move |tx| {
            let results = operations
                .into_iter()
                .map(|operation| apply(&inner, tx, user.id, operation))
                .collect::<ApiResult<Vec<_>>>()?;
            Ok(Json(json!(results)))
        })
        .await
}

fn stale(id: Id, rev: i64) -> ApiError {
    ApiError::conflict("stale")
        .with("id", id.to_string())
        .with("rev", rev)
}

fn apply(state: &AppState, tx: &Connection, user: Id, operation: Operation) -> ApiResult<Value> {
    let now = now();
    match operation {
        Operation::Create {
            id,
            module,
            kind,
            meta,
            chunks,
        } => {
            state.check_module(tx, user, &module)?;
            check_meta(&meta)?;
            if !(0..=MAX_CHUNKS).contains(&chunks) {
                return Err(ApiError::bad_request("invalid_chunks"));
            }
            let size = meta.0.len() as i64;
            // Everything but the last block has a known size, so hopeless uploads stop here.
            check_quota(tx, user, size + (chunks - 1).max(0) * FULL_BLOCK as i64)?;
            state.blobs.has_room(meta.0.len())?;
            let inserted = tx.execute(
                "INSERT OR IGNORE INTO objects
                 VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, ?7, ?7, ?8, ?9, ?10)",
                params![
                    id,
                    user,
                    module,
                    kind.name(),
                    if chunks == 0 { "ready" } else { "open" },
                    next_seq(tx)?,
                    now,
                    meta,
                    chunks,
                    size,
                ],
            )?;
            if inserted == 0 {
                return Err(ApiError::conflict("exists").with("id", id.to_string()));
            }
            Ok(json!({ "id": id, "rev": 1, "updatedAt": now, "size": size }))
        }
        Operation::Update {
            id,
            rev,
            meta,
            kind,
        } => {
            check_meta(&meta)?;
            let row = find(state, tx, user, id)?;
            if row.rev != rev {
                return Err(stale(id, row.rev));
            }
            let (old, size): (i64, i64) = tx.query_row(
                "SELECT length(meta), size FROM objects WHERE id = ?1",
                [id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )?;
            let new = meta.0.len() as i64;
            if new > old {
                check_quota(tx, user, new - old)?;
                state.blobs.has_room(meta.0.len())?;
            }
            let size = size - old + new;
            tx.execute(
                "UPDATE objects SET meta = ?2, rev = ?3, seq = ?4, updated_at = ?5, size = ?6,
                 kind = ifnull(?7, kind) WHERE id = ?1",
                params![
                    id,
                    meta,
                    rev + 1,
                    next_seq(tx)?,
                    now,
                    size,
                    kind.as_ref().map(Kind::name)
                ],
            )?;
            Ok(json!({ "id": id, "rev": rev + 1, "updatedAt": now, "size": size }))
        }
        Operation::Delete { id, rev } => {
            let row = find(state, tx, user, id)?;
            if rev.is_some_and(|rev| rev != row.rev) {
                return Err(stale(id, row.rev));
            }
            discard(tx, id, now)?;
            Ok(json!({ "id": id, "rev": row.rev + 1, "updatedAt": now }))
        }
    }
}

fn discard(tx: &Connection, id: Id, now: i64) -> ApiResult<()> {
    blobs::discard(tx, id)?;
    tx.execute(
        "UPDATE objects SET state = 'deleted', meta = NULL, chunks = 0, size = 0, rev = rev + 1,
         seq = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, next_seq(tx)?, now],
    )?;
    Ok(())
}

async fn present(
    State(state): State<AppState>,
    user: User,
    Path(id): Path<Id>,
) -> ApiResult<Json<Vec<i64>>> {
    let inner = state.clone();
    state
        .db
        .run(move |tx| {
            find(&inner, tx, user.id, id)?;
            Ok(Json(blobs::present(tx, id)?))
        })
        .await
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
            let row = find(&inner, tx, user.id, id)?;
            if row.state != "open" {
                return Err(ApiError::conflict("finished"));
            }
            blobs::check_block(row.chunks, n, size)?;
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
            // The object may have been deleted while the block was written.
            let row = tx
                .query_row(
                    "SELECT state FROM objects WHERE id = ?1 AND user_id = ?2",
                    params![id, user.id],
                    |row| row.get::<_, String>(0),
                )
                .optional()?;
            if row.as_deref() != Some("open") {
                tx.execute("INSERT OR IGNORE INTO blob_trash VALUES (?1)", [id])?;
                return Ok(Err(ApiError::not_found()));
            }
            check_quota(tx, user.id, size as i64)?;
            inner.check_module(tx, user.id, &find(&inner, tx, user.id, id)?.module)?;
            if blobs::record(tx, id, n, size, &hash)? {
                tx.execute(
                    "UPDATE objects SET size = size + ?2 WHERE id = ?1",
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
            let row = find(&inner, tx, user.id, id)?;
            let now = now();
            if row.state == "ready" {
                return Ok(Json(json!({ "id": id, "rev": row.rev })));
            }
            if blobs::present(tx, id)?.len() as i64 != row.chunks {
                return Err(ApiError::conflict("incomplete"));
            }
            tx.execute(
                "UPDATE objects SET state = 'ready', seq = ?2, updated_at = ?3 WHERE id = ?1",
                params![id, next_seq(tx)?, now],
            )?;
            Ok(Json(json!({ "id": id, "rev": row.rev, "updatedAt": now })))
        })
        .await
}

async fn read_chunk(
    State(state): State<AppState>,
    user: User,
    Path((id, n)): Path<(Id, i64)>,
) -> ApiResult<Response> {
    let inner = state.clone();
    let hash = state
        .db
        .run(move |tx| {
            find(&inner, tx, user.id, id)?;
            chunk_hash(tx, id, n)
        })
        .await?;
    send_chunk(&state, id, n, hash).await
}

pub fn chunk_hash(tx: &Connection, owner: Id, n: i64) -> ApiResult<[u8; 32]> {
    Ok(tx.query_row(
        "SELECT sha256 FROM chunks WHERE owner_id = ?1 AND n = ?2",
        params![owner, n],
        |row| row.get(0),
    )?)
}

pub async fn send_chunk(
    state: &AppState,
    owner: Id,
    n: i64,
    hash: [u8; 32],
) -> ApiResult<Response> {
    let path = state.blobs.path(owner, n);
    let data = tokio::fs::read(path).await?;
    if crate::util::sha256(&data) != hash {
        tracing::error!("a stored block does not match its checksum");
        return Err(ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "damaged"));
    }
    Ok(([(header::CONTENT_TYPE, "application/octet-stream")], data).into_response())
}

/// Abandoned uploads and old traces of deleted objects.
pub fn clean(tx: &Connection, now: i64) -> ApiResult<()> {
    let abandoned: Vec<Id> = tx
        .prepare("SELECT id FROM objects WHERE state = 'open' AND created_at < ?1")?
        .query_map([now - OPEN_LIFETIME], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    for id in abandoned {
        discard(tx, id, now)?;
    }
    tx.execute(
        "DELETE FROM objects WHERE state = 'deleted' AND updated_at < ?1",
        [now - TOMBSTONE_LIFETIME],
    )?;
    Ok(())
}
