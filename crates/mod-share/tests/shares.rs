#[path = "../../core/tests/common/mod.rs"]
mod common;

use axum::{
    body::Body,
    http::{HeaderValue, Method},
};
use common::{Answer, SPEC, Server, hex};
use serde_json::{Value, json};
use sr_core::{
    AppSpec, backup, housekeeping,
    util::{encode, sha256},
};

const SMALL: usize = 4 * 1024 + 16;
const DAY: i64 = 86_400_000;

const SHARE: AppSpec = AppSpec {
    modules: &[sr_mod_share::MODULE],
    ..SPEC
};

/// Differs from what the accounts of the tests sign in with.
const PROOF: u8 = 0x40;

fn proof(seed: u8) -> String {
    encode(&[PROOF + seed; 32])
}

fn new_share(id: &str, chunks: i64, max_opens: Option<i64>) -> Value {
    json!({
        "id": id,
        "header": encode(&vec![7; 29 + 1024]),
        "manifest": encode(&vec![8; 29 + 1024]),
        "proofHash": encode(&sha256(&[PROOF + 1; 32])),
        "chunks": chunks,
        "maxOpens": max_opens,
        "lifetime": DAY,
    })
}

async fn share(server: &Server, user: &str, chunks: i64, max_opens: Option<i64>) -> String {
    let id = hex(60);
    let answer = server
        .post("/api/shares", user, new_share(&id, chunks, max_opens))
        .await;
    assert_eq!(answer.status, 200, "{}", answer.error());
    if chunks > 0 {
        let put = server
            .put(&format!("/api/shares/{id}/chunks/0"), user, vec![5; SMALL])
            .await;
        assert_eq!(put.status, 204);
        let done = server
            .post(&format!("/api/shares/{id}/finish"), user, json!({}))
            .await;
        assert_eq!(done.status, 200);
    }
    id
}

async fn open(server: &Server, id: &str, seed: u8, token: u8) -> Answer {
    let body = json!({ "proof": proof(seed), "token": encode(&[token; 32]) });
    server
        .post(&format!("/api/public/shares/{id}/open"), "", body)
        .await
}

async fn download(server: &Server, id: &str, token: u8) -> Answer {
    let path = format!("/api/public/shares/{id}/chunks/0");
    let mut request = server.request(Method::GET, &path, "", Body::empty());
    let value = HeaderValue::from_str(&encode(&[token; 32])).unwrap();
    request.headers_mut().insert("x-share-token", value);
    server.send(request).await
}

async fn done(server: &Server, id: &str, token: u8) -> Answer {
    let path = format!("/api/public/shares/{id}/done");
    let mut request = server.request(Method::POST, &path, "", Body::empty());
    let value = HeaderValue::from_str(&encode(&[token; 32])).unwrap();
    request.headers_mut().insert("x-share-token", value);
    server.send(request).await
}

async fn look(server: &Server, id: &str) -> Answer {
    server.get(&format!("/api/public/shares/{id}"), "").await
}

async fn listed(server: &Server, user: &str) -> Value {
    server.get("/api/shares", user).await.json()[0].clone()
}

fn blob_files(server: &Server) -> usize {
    fn count(path: &std::path::Path) -> usize {
        std::fs::read_dir(path).map_or(0, |entries| {
            entries
                .flatten()
                .map(|entry| {
                    if entry.path().is_dir() {
                        count(&entry.path())
                    } else {
                        1
                    }
                })
                .sum()
        })
    }
    count(&server.dir.path().join("blobs"))
}

#[tokio::test]
async fn a_single_opening_downloads_and_disappears() {
    let server = Server::with(SHARE);
    let user = server.admin().await;
    let id = share(&server, &user, 1, Some(1)).await;

    // Previews of messengers load the page as often as they like.
    for _ in 0..3 {
        let seen = look(&server, &id).await.json();
        assert_eq!((&seen["opens"], &seen["maxOpens"]), (&json!(0), &json!(1)));
        assert_eq!(seen["manifest"], Value::Null);
    }
    assert_eq!(download(&server, &id, 1).await.status, 404);

    let opened = open(&server, &id, 1, 1).await;
    assert_eq!(opened.status, 200, "{}", opened.error());
    assert_eq!(opened.json()["opens"], 1);
    assert_eq!(look(&server, &id).await.status, 404);
    assert_eq!(open(&server, &id, 1, 2).await.status, 404);

    // The answer got lost: the same browser may ask again, without a second opening.
    let again = open(&server, &id, 1, 1).await;
    assert_eq!(again.json()["opens"], 1);
    for _ in 0..2 {
        assert_eq!(download(&server, &id, 1).await.bytes, vec![5; SMALL]);
    }
    assert_eq!(download(&server, &id, 2).await.status, 404);

    assert_eq!(done(&server, &id, 1).await.json()["deleted"], true);
    assert_eq!(download(&server, &id, 1).await.status, 404);
    assert_eq!(open(&server, &id, 1, 1).await.status, 404);
    housekeeping::tick(&server.state).unwrap();
    assert_eq!(blob_files(&server), 0);
    let row = listed(&server, &user).await;
    assert_eq!(
        (&row["state"], &row["reason"], &row["opens"]),
        (&json!("closed"), &json!("opened"), &json!(1))
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn only_one_of_many_simultaneous_openings_succeeds() {
    let server = std::sync::Arc::new(Server::with(SHARE));
    let user = server.admin().await;
    let id = share(&server, &user, 1, Some(1)).await;
    let tasks: Vec<_> = (0..16)
        .map(|token| {
            let (server, id) = (server.clone(), id.clone());
            tokio::spawn(async move { open(&server, &id, 1, token).await.status.as_u16() })
        })
        .collect();
    let mut results = Vec::new();
    for task in tasks {
        results.push(task.await.unwrap());
    }
    results.sort_unstable();
    let mut expected = vec![404; 16];
    expected[0] = 200;
    assert_eq!(results, expected);
}

#[tokio::test]
async fn a_wrong_password_uses_nothing_up_and_is_slowed_down() {
    let server = Server::with(SHARE);
    let user = server.admin().await;
    let id = share(&server, &user, 0, Some(1)).await;
    for _ in 0..5 {
        let answer = open(&server, &id, 9, 1).await;
        assert_eq!(answer.error(), "wrong_share_password");
    }
    assert_eq!(open(&server, &id, 1, 1).await.error(), "paused");
    assert_eq!(look(&server, &id).await.json()["opens"], 0);
    server
        .state
        .db
        .write(|tx| Ok(tx.execute("UPDATE throttle SET until = 0", [])?))
        .unwrap();
    assert_eq!(open(&server, &id, 1, 1).await.status, 200);
}

#[tokio::test]
async fn guessing_from_many_addresses_is_slowed_down_too() {
    let server = Server::with(SHARE);
    let user = server.admin().await;
    let id = share(&server, &user, 0, None).await;
    let try_from =
        async |address: u8, seed: u8| {
            let body = json!({ "proof": proof(seed), "token": encode(&[1; 32]) }).to_string();
            let path = format!("/api/public/shares/{id}/open");
            let mut request = server.request(Method::POST, &path, "", Body::from(body));
            request.extensions_mut().insert(axum::extract::ConnectInfo(
                std::net::SocketAddr::from(([198, 51, 100, address], 4000)),
            ));
            server.send(request).await.error()
        };
    for n in 0..50 {
        assert_eq!(try_from(n, 9).await, "wrong_share_password");
    }
    assert_eq!(try_from(200, 1).await, "paused");
}

#[tokio::test]
async fn used_up_expired_withdrawn_and_unknown_links_look_the_same() {
    let server = Server::with(SHARE);
    let user = server.admin().await;
    let unknown = look(&server, &hex(99)).await;
    let same = async |id: &str| {
        let answer = look(&server, id).await;
        assert_eq!(
            (answer.status, &answer.bytes),
            (unknown.status, &unknown.bytes)
        );
        let answer = open(&server, id, 1, 9).await;
        assert_eq!(
            (answer.status, &answer.bytes),
            (unknown.status, &unknown.bytes)
        );
    };
    same(&hex(99)).await;

    let id = share(&server, &user, 1, Some(1)).await;
    open(&server, &id, 1, 1).await;
    same(&id).await;
    server.delete(&format!("/api/shares/{id}"), &user).await;
    // Withdrawing also ends a running download.
    assert_eq!(download(&server, &id, 1).await.status, 404);
    server.post("/api/shares/clear", &user, json!({})).await;
    assert_eq!(server.get("/api/shares", &user).await.json(), json!([]));

    let id = share(&server, &user, 1, None).await;
    server
        .state
        .db
        .write(|tx| Ok(tx.execute("UPDATE shares SET expires_at = 5", [])?))
        .unwrap();
    same(&id).await;
    assert_eq!(listed(&server, &user).await["reason"], "expired");
    housekeeping::tick(&server.state).unwrap();
    same(&id).await;
    assert_eq!(listed(&server, &user).await["reason"], "expired");
    assert_eq!(blob_files(&server), 0);
    let status = server.get("/api/admin/status", &user).await.json();
    assert_eq!(status["lastCleanup"]["removed"], 1);
    server.post("/api/shares/clear", &user, json!({})).await;

    let id = share(&server, &user, 1, None).await;
    let withdrawn = server.delete(&format!("/api/shares/{id}"), &user).await;
    assert_eq!(withdrawn.status, 204);
    same(&id).await;
    assert_eq!(listed(&server, &user).await["reason"], "withdrawn");
    server.post("/api/shares/clear", &user, json!({})).await;

    // Not finished yet.
    let id = hex(61);
    server
        .post("/api/shares", &user, new_share(&id, 1, None))
        .await;
    same(&id).await;
}

#[tokio::test]
async fn links_of_blocked_senders_do_not_open() {
    let server = Server::with(SHARE);
    let admin = server.admin().await;
    let tom = server.user(&admin, "tom", 2).await;
    let id = share(&server, &tom, 1, None).await;
    assert_eq!(open(&server, &id, 1, 1).await.status, 200);

    let blocked = format!("/api/admin/users/{}/blocked", hex(2));
    server
        .post(&blocked, &admin, json!({ "blocked": true }))
        .await;
    assert_eq!(look(&server, &id).await.status, 404);
    assert_eq!(open(&server, &id, 1, 2).await.status, 404);
    assert_eq!(download(&server, &id, 1).await.status, 404);
    server
        .post(&blocked, &admin, json!({ "blocked": false }))
        .await;
    assert_eq!(download(&server, &id, 1).await.status, 200);

    let modules = format!("/api/admin/users/{}/modules", hex(2));
    server
        .post(&modules, &admin, json!({ "denied": ["share"] }))
        .await;
    assert_eq!(look(&server, &id).await.status, 404);
    assert_eq!(download(&server, &id, 1).await.status, 404);

    // Removing the account takes the links with it.
    server
        .delete(&format!("/api/admin/users/{}", hex(2)), &admin)
        .await;
    housekeeping::tick(&server.state).unwrap();
    assert_eq!(blob_files(&server), 0);
}

#[tokio::test]
async fn nobody_manages_foreign_links() {
    let server = Server::with(SHARE);
    let admin = server.admin().await;
    let tom = server.user(&admin, "tom", 2).await;
    let id = share(&server, &admin, 1, None).await;
    let link = format!("/api/shares/{id}");
    for cookie in [tom.as_str(), ""] {
        let expected = if cookie.is_empty() { 401 } else { 404 };
        let requests = [
            (Method::GET, link.clone(), Body::empty()),
            (Method::DELETE, link.clone(), Body::empty()),
            (Method::POST, format!("{link}/finish"), Body::empty()),
            (Method::GET, format!("{link}/chunks/0"), Body::empty()),
            (
                Method::PUT,
                format!("{link}/chunks/0"),
                Body::from(vec![1; SMALL]),
            ),
        ];
        for (method, path, body) in requests {
            let request = server.request(method.clone(), &path, cookie, body);
            assert_eq!(
                server.send(request).await.status,
                expected,
                "{method} {path}"
            );
        }
    }
    assert_eq!(server.get("/api/shares", &tom).await.json(), json!([]));
    server.post("/api/shares/clear", &tom, json!({})).await;
    assert_eq!(
        server
            .post("/api/admin/shares/clean", &tom, json!({}))
            .await
            .status,
        403
    );
    // Neither does a second link under the same address.
    let taken = server
        .post("/api/shares", &tom, new_share(&id, 1, None))
        .await;
    assert_eq!(taken.error(), "exists");
    assert_eq!(
        server.get(&format!("{link}/chunks/0"), &admin).await.bytes,
        vec![5; SMALL]
    );
}

#[tokio::test]
async fn the_limits_of_the_server_hold() {
    let server = Server::with(SHARE);
    let user = server.admin().await;
    let mut settings = server.get("/api/admin/settings", &user).await.json();
    settings["shareMaxSize"] = json!(5_000_000);
    settings["shareMaxDays"] = json!(7);
    settings["shareRequireLimit"] = json!(true);
    let stored = server.post("/api/admin/settings", &user, settings).await;
    assert_eq!(stored.status, 204);

    let send = async |change: &dyn Fn(&mut Value)| {
        let mut body = new_share(&hex(60), 1, Some(1));
        change(&mut body);
        server.post("/api/shares", &user, body).await.error()
    };
    assert_eq!(
        send(&|body| body["maxOpens"] = Value::Null).await,
        "share_limits"
    );
    assert_eq!(
        send(&|body| body["maxOpens"] = json!(0)).await,
        "share_limits"
    );
    assert_eq!(
        send(&|body| body["lifetime"] = json!(8 * DAY)).await,
        "share_limits"
    );
    assert_eq!(
        send(&|body| body["lifetime"] = json!(-1)).await,
        "share_limits"
    );
    assert_eq!(send(&|body| body["chunks"] = json!(4)).await, "too_large");
    assert_eq!(
        send(&|body| body["chunks"] = json!(-1)).await,
        "invalid_chunks"
    );
    assert_eq!(
        send(&|body| body["chunks"] = json!(i64::MAX)).await,
        "too_large"
    );
    assert_eq!(
        send(&|body| body["header"] = json!(encode(&[7; 100]))).await,
        "invalid_share"
    );
    assert_eq!(send(&|body| body["chunks"] = json!(2)).await, "");
}

#[tokio::test]
async fn contents_stay_out_of_backups() {
    let server = Server::with(SHARE);
    let user = server.admin().await;
    let id = share(&server, &user, 1, None).await;
    backup::run(&server.state).unwrap();
    let folder = server.dir.path().join("backup");
    let mut found = Vec::new();
    let mut open_folders = vec![folder];
    while let Some(folder) = open_folders.pop() {
        for entry in std::fs::read_dir(folder).unwrap().flatten() {
            if entry.path().is_dir() {
                open_folders.push(entry.path());
            } else {
                found.push(entry.path());
            }
        }
    }
    assert!(!found.is_empty());
    for file in found {
        assert!(!file.to_string_lossy().contains(&id));
        let bytes = std::fs::read(&file).unwrap();
        for fill in [5, 7, 8] {
            assert!(!bytes.windows(64).any(|part| part == [fill; 64]));
        }
        let proof_hash = sha256(&[PROOF + 1; 32]);
        assert!(!bytes.windows(32).any(|part| part == proof_hash));
    }
}

#[tokio::test]
async fn abandoned_uploads_leave_nothing() {
    let server = Server::with(SHARE);
    let user = server.admin().await;
    for id in [hex(60), hex(61)] {
        server
            .post("/api/shares", &user, new_share(&id, 1, None))
            .await;
        let chunk = format!("/api/shares/{id}/chunks/0");
        server.put(&chunk, &user, vec![5; SMALL]).await;
    }
    server
        .delete(&format!("/api/shares/{}", hex(60)), &user)
        .await;
    server
        .state
        .db
        .write(|tx| Ok(tx.execute("UPDATE shares SET created_at = 1", [])?))
        .unwrap();
    housekeeping::tick(&server.state).unwrap();
    assert_eq!(server.get("/api/shares", &user).await.json(), json!([]));
    assert_eq!(blob_files(&server), 0);
    let usage = server.get("/api/account/usage", &user).await.json();
    assert_eq!(usage["total"], 0);
}
