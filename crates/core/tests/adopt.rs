mod common;

use axum::http::StatusCode;
use common::{SPEC, Server, auth, hex, meta};
use serde_json::{Value, json};
use sr_core::{
    AppSpec, Module,
    adopt::{Adopted, adopt},
    settings,
};
use std::path::Path;

const SMALL: usize = 4 * 1024 + 16;

const NOTES: AppSpec = AppSpec {
    short: "sr1",
    modules: &[Module {
        id: "notes",
        routes: None,
        tick: None,
    }],
    ..SPEC
};

async fn upload(server: &Server, user: &str, id: &str, module: &str) {
    assert_eq!(server.create(user, id, module, 1).await.status, 200);
    let chunk = format!("/api/objects/{id}/chunks/0");
    server.put(&chunk, user, vec![7; SMALL]).await;
    let finish = format!("/api/objects/{id}/finish");
    let answer = server.post(&finish, user, json!({})).await;
    assert!(answer.status.is_success(), "{}", answer.error());
}

fn take(target: &Server, source: &Path) -> Result<Adopted, String> {
    adopt(SPEC, target.dir.path(), source)
}

async fn login(server: &Server, name: &str, seed: u8) -> common::Answer {
    let body = json!({ "name": name, "auth": auth(seed) });
    server.post("/api/login", "", body).await
}

#[tokio::test]
async fn accounts_and_contents_move_while_the_old_program_runs() {
    let old = Server::with(NOTES);
    let admin = old.admin().await;
    let tom = old.user(&admin, "tom", 2).await;
    upload(&old, &admin, &hex(50), "notes").await;
    old.create(&tom, &hex(51), "notes", 0).await;
    old.state
        .db
        .write(|tx| {
            let mut own = settings::load(tx)?;
            own.quota = Some(1_000_000_000);
            settings::store(tx, &own)?;
            settings::set(tx, "backup_dir", "/mnt/old")
        })
        .unwrap();

    let new = Server::new();
    // Chosen in the installer. Notes has contents now, so it has to come back.
    new.state
        .db
        .write(|tx| {
            let mut own = settings::load(tx)?;
            own.disabled_modules = vec!["notes".into()];
            settings::store(tx, &own)
        })
        .unwrap();
    let new = new.closed();
    let adopted = adopt(SPEC, new.path(), old.dir.path()).unwrap();
    assert_eq!(adopted.users, 2);
    assert!(adopted.aside.unwrap().join("data.db").exists());
    let new = Server::reopen(SPEC, new);

    // The old cookie is worth nothing here, the password is.
    let stale = admin.replacen("sr1_session", "srx_session", 1);
    assert_eq!(
        new.get("/api/session", &stale).await.status,
        StatusCode::UNAUTHORIZED
    );
    let answer = login(&new, "mara", 1).await;
    assert_eq!(answer.status, StatusCode::OK, "{}", answer.error());
    let user = answer.cookie.unwrap();
    let list = new.get("/api/objects?module=notes", &user).await.json();
    assert!(list.to_string().contains(&hex(50)), "{list}");
    assert!(!list.to_string().contains(&hex(51)));
    let block = new
        .get(&format!("/api/objects/{}/chunks/0", hex(50)), &user)
        .await;
    assert_eq!(block.bytes, vec![7; SMALL]);
    assert_eq!(login(&new, "tom", 2).await.status, StatusCode::OK);

    let own = new.get("/api/admin/settings", &user).await.json();
    assert_eq!(own["quota"], 1_000_000_000);
    assert_eq!(own["disabledModules"], json!([]));
    let status = new.get("/api/admin/status", &user).await.json();
    assert!(!status["backup"]["dir"].as_str().unwrap().contains("old"));

    // Everything new goes on as if it had always been here.
    upload(&new, &user, &hex(52), "files").await;
    let update = json!([{ "op": "update", "id": hex(50), "rev": 1, "meta": meta(2) }]);
    let answer = new.post("/api/objects/batch", &user, update).await;
    assert_eq!(answer.status, StatusCode::OK, "{}", answer.error());

    // The old program has not noticed anything.
    let before = old.get("/api/objects?module=notes", &admin).await.json();
    assert!(before.to_string().contains(&hex(50)));
    let block = old
        .get(&format!("/api/objects/{}/chunks/0", hex(50)), &admin)
        .await;
    assert_eq!(block.bytes, vec![7; SMALL]);
}

#[tokio::test]
async fn only_an_empty_program_adopts() {
    let old = Server::with(NOTES);
    old.admin().await;
    let new = Server::new();
    new.admin().await;
    let error = take(&new, old.dir.path()).err().unwrap();
    assert!(error.contains("schon ein Konto"), "{error}");
}

#[tokio::test]
async fn refused_sources_change_nothing() {
    let new = Server::new();
    let entries = |server: &Server| std::fs::read_dir(server.dir.path()).unwrap().count();
    let before = entries(&new);

    let empty = tempfile::tempdir().unwrap();
    assert!(take(&new, empty.path()).is_err());
    assert_eq!(std::fs::read_dir(empty.path()).unwrap().count(), 0);
    assert!(take(&new, &empty.path().join("missing")).is_err());
    assert!(take(&new, new.dir.path()).is_err());
    let unused = Server::with(NOTES);
    assert!(take(&new, unused.dir.path()).is_err());

    let damaged = Server::with(NOTES);
    let user = damaged.admin().await;
    upload(&damaged, &user, &hex(50), "notes").await;
    let id = hex(50);
    let block = damaged.dir.path().join("blobs").join(&id[..2]).join(&id);
    std::fs::write(block.join("0"), vec![8; SMALL]).unwrap();
    assert!(take(&new, damaged.dir.path()).is_err());

    assert_eq!(entries(&new), before);
    assert_eq!(new.get("/api/info", "").await.status, StatusCode::OK);
}

#[tokio::test]
async fn contents_of_unknown_apps_are_not_lost_silently() {
    let old = Server::new();
    let user = old.admin().await;
    old.create(&user, &hex(50), "files", 0).await;
    let new = Server::with(NOTES);
    let error = adopt(NOTES, new.dir.path(), old.dir.path()).err().unwrap();
    assert!(error.contains("files"), "{error}");
}

#[tokio::test]
async fn switched_off_apps_are_refused_for_everyone() {
    let server = Server::new();
    let admin = server.admin().await;
    server.create(&admin, &hex(50), "notes", 0).await;
    let path = "/api/admin/settings";
    let mut own = server.get(path, &admin).await.json();
    let turn = |own: &mut Value, list: Value| {
        own["disabledModules"] = list;
        own.clone()
    };
    let body = turn(&mut own, json!(["notes", "files"]));
    assert_eq!(
        server.post(path, &admin, body).await.error(),
        "invalid_settings"
    );
    let body = turn(&mut own, json!(["notes"]));
    assert!(server.post(path, &admin, body).await.status.is_success());
    assert_eq!(
        server
            .get("/api/objects?module=notes", &admin)
            .await
            .error(),
        "module_unavailable"
    );
    let session = server.get("/api/session", &admin).await.json();
    assert_eq!(session["modules"], json!(["files"]));
    let body = turn(&mut own, json!([]));
    server.post(path, &admin, body).await;
    let object = format!("/api/objects/{}", hex(50));
    assert_eq!(server.get(&object, &admin).await.status, 200);
}
