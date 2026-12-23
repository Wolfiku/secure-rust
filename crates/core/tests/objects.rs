mod common;

use axum::{body::Body, http::Method};
use common::{Server, hex, meta};
use serde_json::{Value, json};
use sr_core::{backup, housekeeping, settings};

const SMALL: usize = 4 * 1024 + 16;
const FULL: usize = 4 * 1024 * 1024 + 16;

fn operation(value: Value) -> Value {
    json!([value])
}

#[tokio::test]
async fn write_read_and_sync() {
    let server = Server::new();
    let user = server.admin().await;
    assert_eq!(server.create(&user, &hex(50), "notes", 0).await.status, 200);
    assert_eq!(
        server.create(&user, &hex(50), "notes", 0).await.error(),
        "exists"
    );
    let list = server.get("/api/objects?module=notes", &user).await.json();
    assert_eq!(list["items"][0]["meta"], meta(1));
    let cursor = list["cursor"].as_i64().unwrap();

    let update = |rev: i64, fill: u8| {
        operation(json!({ "op": "update", "id": hex(50), "rev": rev, "meta": meta(fill) }))
    };
    let answer = server.post("/api/objects/batch", &user, update(1, 2)).await;
    assert_eq!(answer.json()[0]["rev"], 2);
    // The second device still has revision 1.
    let stale = server.post("/api/objects/batch", &user, update(1, 3)).await;
    assert_eq!(
        (stale.status.as_u16(), stale.error()),
        (409, "stale".into())
    );
    assert_eq!(stale.json()["rev"], 2);

    let since = format!("/api/objects?module=notes&since={cursor}");
    let changes = server.get(&since, &user).await.json();
    assert_eq!(changes["items"][0]["meta"], meta(2));

    let delete = operation(json!({ "op": "delete", "id": hex(50), "rev": 2 }));
    server.post("/api/objects/batch", &user, delete).await;
    let changes = server.get(&since, &user).await.json();
    assert_eq!(changes["items"][0]["state"], "deleted");
    assert_eq!(changes["items"][0]["meta"], Value::Null);
    let fresh = server.get("/api/objects?module=notes", &user).await.json();
    assert_eq!(fresh["items"], json!([]));
}

#[tokio::test]
async fn a_batch_is_all_or_nothing() {
    let server = Server::new();
    let user = server.admin().await;
    for seed in [50, 51] {
        server.create(&user, &hex(seed), "files", 0).await;
    }
    let batch = json!([
        { "op": "update", "id": hex(50), "rev": 1, "meta": meta(9) },
        { "op": "update", "id": hex(51), "rev": 7, "meta": meta(9) },
    ]);
    assert_eq!(
        server
            .post("/api/objects/batch", &user, batch)
            .await
            .error(),
        "stale"
    );
    let first = server
        .get(&format!("/api/objects/{}", hex(50)), &user)
        .await
        .json();
    assert_eq!(
        (&first["rev"], &first["meta"]),
        (&json!(1), &json!(meta(1)))
    );
}

#[tokio::test]
async fn an_old_version_no_longer_counts_as_a_file() {
    let server = Server::new();
    let user = server.admin().await;
    server.create(&user, &hex(50), "files", 0).await;
    let update = |rev: i64, extra: Value| {
        let mut change = json!({ "op": "update", "id": hex(50), "rev": rev, "meta": meta(2) });
        change
            .as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        operation(change)
    };
    for (rev, extra, kind) in [
        (1, json!({ "kind": "aux" }), "aux"),
        (2, json!({}), "aux"),
        (3, json!({ "kind": "content" }), "content"),
    ] {
        let answer = server
            .post("/api/objects/batch", &user, update(rev, extra))
            .await;
        assert_eq!(answer.status, 200);
        let list = server.get("/api/objects?module=files", &user).await.json();
        assert_eq!(list["items"][0]["kind"], kind);
        assert_eq!(list["items"][0]["size"], answer.json()[0]["size"]);
    }
    let users = server.get("/api/admin/users", &user).await.json();
    assert_eq!(users[0]["counts"]["files"], 1);
    let wrong = server
        .post(
            "/api/objects/batch",
            &user,
            update(4, json!({ "kind": "folder" })),
        )
        .await;
    assert!(wrong.status.is_client_error());
}

#[tokio::test]
async fn uploads_resume_and_blocks_never_change() {
    let server = Server::new();
    let user = server.admin().await;
    server.create(&user, &hex(50), "files", 2).await;
    let chunk = |n: i64| format!("/api/objects/{}/chunks/{n}", hex(50));
    let finish = format!("/api/objects/{}/finish", hex(50));

    assert_eq!(
        server.put(&chunk(0), &user, vec![1; SMALL]).await.error(),
        "invalid_block"
    );
    assert_eq!(
        server.put(&chunk(2), &user, vec![1; SMALL]).await.status,
        400
    );
    assert_eq!(
        server.put(&chunk(1), &user, vec![1; SMALL]).await.status,
        204
    );
    assert_eq!(
        server.post(&finish, &user, json!({})).await.error(),
        "incomplete"
    );
    let present = server
        .get(&format!("/api/objects/{}/chunks", hex(50)), &user)
        .await;
    assert_eq!(present.json(), json!([1]));

    // A repeated block is accepted, but the stored one stays.
    assert_eq!(
        server.put(&chunk(1), &user, vec![9; SMALL]).await.status,
        204
    );
    assert_eq!(server.get(&chunk(1), &user).await.bytes, vec![1; SMALL]);

    assert_eq!(
        server.put(&chunk(0), &user, vec![2; FULL]).await.status,
        204
    );
    assert_eq!(server.post(&finish, &user, json!({})).await.status, 200);
    assert_eq!(
        server.put(&chunk(0), &user, vec![3; FULL]).await.error(),
        "finished"
    );
    assert_eq!(server.get(&chunk(0), &user).await.bytes.len(), FULL);
}

#[tokio::test]
async fn nobody_reaches_foreign_objects() {
    let server = Server::new();
    let owner = server.admin().await;
    let other = server.user(&owner, "tom", 2).await;
    let id = hex(50);
    server.create(&owner, &id, "files", 1).await;
    let object = format!("/api/objects/{id}");
    let chunk = format!("{object}/chunks/0");
    server.put(&chunk, &owner, vec![1; SMALL]).await;

    let batch = "/api/objects/batch".to_owned();
    let requests = [
        (Method::GET, object.clone(), Body::empty()),
        (Method::GET, format!("{object}/chunks"), Body::empty()),
        (Method::GET, chunk.clone(), Body::empty()),
        (Method::PUT, chunk.clone(), Body::from(vec![2; SMALL])),
        (Method::POST, format!("{object}/finish"), Body::empty()),
        (
            Method::POST,
            batch.clone(),
            Body::from(
                json!([{ "op": "update", "id": id, "rev": 1, "meta": meta(2) }]).to_string(),
            ),
        ),
        (
            Method::POST,
            batch,
            Body::from(json!([{ "op": "delete", "id": id }]).to_string()),
        ),
    ];
    for (method, path, body) in requests {
        let request = server.request(method.clone(), &path, &other, body);
        assert_eq!(server.send(request).await.status, 404, "{method} {path}");
    }
    let list = server.get("/api/objects?module=files", &other).await.json();
    assert_eq!(list["items"], json!([]));
    let usage = server.get("/api/account/usage", &other).await.json();
    assert_eq!(usage["total"], 0);
    // Reusing a foreign id does not reveal or change anything either.
    assert_eq!(
        server.create(&other, &id, "files", 0).await.error(),
        "exists"
    );
    assert_eq!(server.get(&chunk, &owner).await.bytes, vec![1; SMALL]);

    for path in [&object, &chunk] {
        assert_eq!(server.get(path, "").await.status, 401);
    }
}

#[tokio::test]
async fn the_limit_holds_for_every_block() {
    let server = Server::new();
    let user = server.admin().await;
    server
        .state
        .db
        .write(|tx| {
            let settings = settings::Settings {
                quota: Some(10_000_000),
                ..Default::default()
            };
            settings::store(tx, &settings)
        })
        .unwrap();
    // Three full blocks cannot fit and are refused before the first byte.
    assert_eq!(
        server.create(&user, &hex(50), "files", 4).await.error(),
        "quota_exceeded"
    );
    server.create(&user, &hex(51), "files", 3).await;
    let chunk = |n: i64| format!("/api/objects/{}/chunks/{n}", hex(51));
    for n in [0, 1] {
        assert_eq!(
            server.put(&chunk(n), &user, vec![0; FULL]).await.status,
            204
        );
    }
    let answer = server.put(&chunk(2), &user, vec![0; FULL]).await;
    assert_eq!(
        (answer.status.as_u16(), answer.error()),
        (413, "quota_exceeded".into())
    );
}

#[tokio::test]
async fn sizes_outside_the_format_are_refused() {
    let server = Server::new();
    let user = server.admin().await;
    let create = json!([{ "op": "create", "id": hex(50), "module": "notes", "kind": "content", "meta": "AAAA" }]);
    assert_eq!(
        server
            .post("/api/objects/batch", &user, create)
            .await
            .error(),
        "invalid_meta"
    );
}

#[tokio::test]
async fn deleted_and_abandoned_files_disappear_from_disk() {
    let server = Server::new();
    let user = server.admin().await;
    for seed in [50, 51] {
        server.create(&user, &hex(seed), "files", 1).await;
        let chunk = format!("/api/objects/{}/chunks/0", hex(seed));
        server.put(&chunk, &user, vec![1; SMALL]).await;
    }
    let delete = operation(json!({ "op": "delete", "id": hex(50) }));
    server.post("/api/objects/batch", &user, delete).await;
    let folder = |seed: u8| {
        let id = hex(seed);
        server.dir.path().join("blobs").join(&id[..2]).join(id)
    };
    assert!(folder(50).exists());

    // A running backup keeps the files.
    let lock = server.state.blobs.lock().unwrap();
    housekeeping::tick(&server.state).unwrap();
    assert!(folder(50).exists());
    drop(lock);
    housekeeping::tick(&server.state).unwrap();
    assert!(!folder(50).exists());

    // Not finished, but still young.
    assert!(folder(51).exists());
    server
        .state
        .db
        .write(|tx| Ok(tx.execute("UPDATE objects SET created_at = 1 WHERE state = 'open'", [])?))
        .unwrap();
    housekeeping::tick(&server.state).unwrap();
    assert!(!folder(51).exists());
}

#[tokio::test]
async fn removing_a_user_removes_everything() {
    let server = Server::new();
    let admin = server.admin().await;
    let tom = server.user(&admin, "tom", 2).await;
    server.create(&tom, &hex(50), "files", 1).await;
    server
        .put(
            &format!("/api/objects/{}/chunks/0", hex(50)),
            &tom,
            vec![1; SMALL],
        )
        .await;
    let path = format!("/api/admin/users/{}", hex(2));
    assert_eq!(server.delete(&path, &admin).await.status, 204);
    housekeeping::tick(&server.state).unwrap();
    let left: i64 = server
        .state
        .db
        .write(|tx| {
            Ok(tx.query_row(
                "SELECT (SELECT count(*) FROM objects) + (SELECT count(*) FROM chunks)
                 + (SELECT count(*) FROM blob_trash)",
                [],
                |row| row.get(0),
            )?)
        })
        .unwrap();
    assert_eq!(left, 0);
    let id = hex(50);
    assert!(
        !server
            .dir
            .path()
            .join("blobs")
            .join(&id[..2])
            .join(&id)
            .exists()
    );
}

#[tokio::test]
async fn backup_and_restore_on_an_empty_system() {
    let server = Server::new();
    let user = server.admin().await;
    server.create(&user, &hex(50), "notes", 0).await;
    server.create(&user, &hex(51), "files", 1).await;
    let chunk = format!("/api/objects/{}/chunks/0", hex(51));
    server.put(&chunk, &user, vec![7; SMALL]).await;
    server
        .post(
            &format!("/api/objects/{}/finish", hex(51)),
            &user,
            json!({}),
        )
        .await;
    let report = backup::run(&server.state).unwrap();

    let empty = tempfile::tempdir().unwrap();
    assert!(
        backup::restore(empty.path(), &report.file)
            .unwrap()
            .is_none()
    );
    assert!(empty.path().join("config.toml").exists());
    let config = sr_core::config::Config::load(empty.path()).unwrap();
    let state = sr_core::AppState::open(common::SPEC, config).unwrap();
    let (users, sessions): (i64, i64) = state
        .db
        .write(|tx| {
            Ok(tx.query_row(
                "SELECT (SELECT count(*) FROM users), (SELECT count(*) FROM sessions)",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )?)
        })
        .unwrap();
    assert_eq!((users, sessions), (1, 0));
    let id = hex(51);
    let block = empty
        .path()
        .join("blobs")
        .join(&id[..2])
        .join(&id)
        .join("0");
    assert_eq!(std::fs::read(block).unwrap(), vec![7; SMALL]);

    // Restoring over existing data keeps the previous state.
    drop(state);
    let aside = backup::restore(empty.path(), &report.file)
        .unwrap()
        .unwrap();
    assert!(aside.join("data.db").exists());
    assert!(aside.join("blobs").exists());
}

#[tokio::test]
async fn damaged_backups_change_nothing() {
    let server = Server::new();
    let user = server.admin().await;
    server.create(&user, &hex(51), "files", 1).await;
    let chunk = format!("/api/objects/{}/chunks/0", hex(51));
    server.put(&chunk, &user, vec![7; SMALL]).await;
    let report = backup::run(&server.state).unwrap();
    let id = hex(51);
    let pool = report.file.parent().unwrap().join("blobs");
    std::fs::write(pool.join(&id[..2]).join(&id).join("0"), vec![8; SMALL]).unwrap();

    let empty = tempfile::tempdir().unwrap();
    assert!(backup::restore(empty.path(), &report.file).is_err());
    assert_eq!(std::fs::read_dir(empty.path()).unwrap().count(), 0);
}

#[tokio::test]
async fn old_backups_and_their_blocks_are_removed() {
    let server = Server::new();
    let user = server.admin().await;
    server
        .state
        .db
        .write(|tx| {
            let settings = settings::Settings {
                backup_keep: 1,
                ..Default::default()
            };
            settings::store(tx, &settings)
        })
        .unwrap();
    server.create(&user, &hex(51), "files", 1).await;
    let chunk = format!("/api/objects/{}/chunks/0", hex(51));
    server.put(&chunk, &user, vec![7; SMALL]).await;
    let first = backup::run(&server.state).unwrap();
    let id = hex(51);
    let copy = first
        .file
        .parent()
        .unwrap()
        .join("blobs")
        .join(&id[..2])
        .join(&id);
    assert!(copy.exists());
    let delete = operation(json!({ "op": "delete", "id": id }));
    server.post("/api/objects/batch", &user, delete).await;
    // File names have a resolution of one second.
    std::fs::rename(
        &first.file,
        first.file.with_file_name("2000-01-01_00-00-00.srbackup"),
    )
    .unwrap();
    let second = backup::run(&server.state).unwrap();
    assert_eq!(
        backup::list(second.file.parent().unwrap()).unwrap(),
        vec![second.file]
    );
    assert!(!copy.exists());
}
