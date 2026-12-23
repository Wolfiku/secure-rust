mod common;

use axum::{
    body::Body,
    http::{Method, StatusCode, header},
};
use common::{Server, auth, hex, meta, recovery, registration};
use serde_json::{Value, json};
use sr_core::util::encode;

#[tokio::test]
async fn first_account_needs_the_setup_code() {
    let server = Server::new();
    let mut body = registration("mara", 1);
    assert_eq!(
        server.post("/api/register", "", body.clone()).await.error(),
        "setup_code_expired"
    );
    let code = server
        .state
        .db
        .write(|tx| sr_core::accounts::create_setup_code(tx))
        .unwrap();
    body["setupCode"] = json!("AAAA-AAAA");
    assert_eq!(
        server.post("/api/register", "", body.clone()).await.error(),
        "setup_code_wrong"
    );
    // Typed in lower case and without the dash.
    body["setupCode"] = json!(code.to_lowercase().replace('-', ""));
    let answer = server.post("/api/register", "", body.clone()).await;
    assert_eq!(answer.status, StatusCode::OK);
    assert_eq!(answer.json()["admin"], true);

    // The code is gone and the server no longer accepts strangers.
    body["name"] = json!("eve");
    body["id"] = json!(hex(9));
    assert_eq!(
        server.post("/api/register", "", body).await.error(),
        "registration_closed"
    );
}

#[tokio::test]
async fn setup_code_survives_ten_guesses_only() {
    let server = Server::new();
    let code = server
        .state
        .db
        .write(|tx| sr_core::accounts::create_setup_code(tx))
        .unwrap();
    let mut body = registration("mara", 1);
    body["setupCode"] = json!("AAAA-AAAA");
    for _ in 0..10 {
        assert_eq!(
            server.post("/api/register", "", body.clone()).await.error(),
            "setup_code_wrong"
        );
    }
    body["setupCode"] = json!(code);
    assert_eq!(
        server.post("/api/register", "", body).await.error(),
        "setup_code_expired"
    );
}

#[tokio::test]
async fn expired_setup_code_is_refused() {
    let server = Server::new();
    let code = server
        .state
        .db
        .write(|tx| {
            let code = sr_core::accounts::create_setup_code(tx)?;
            tx.execute("UPDATE setup_code SET expires_at = 1", [])?;
            Ok(code)
        })
        .unwrap();
    let mut body = registration("mara", 1);
    body["setupCode"] = json!(code);
    assert_eq!(
        server.post("/api/register", "", body).await.error(),
        "setup_code_expired"
    );
}

#[tokio::test]
async fn login_logout_and_pause() {
    let server = Server::new();
    server.admin().await;
    let login = |seed: u8| json!({ "name": " Mara ", "auth": auth(seed) });
    let answer = server.post("/api/login", "", login(1)).await;
    assert_eq!(answer.status, StatusCode::OK);
    let set_cookie = answer.headers[header::SET_COOKIE].to_str().unwrap();
    for part in ["HttpOnly", "Secure", "SameSite=Strict", "Path=/"] {
        assert!(set_cookie.contains(part), "{part}");
    }
    let cookie = answer.cookie.unwrap();
    assert_eq!(
        server.get("/api/session", &cookie).await.json()["name"],
        "mara"
    );
    assert_eq!(
        server.post("/api/logout", &cookie, json!({})).await.status,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        server.get("/api/session", &cookie).await.status,
        StatusCode::UNAUTHORIZED
    );

    for _ in 0..4 {
        assert_eq!(
            server.post("/api/login", "", login(2)).await.error(),
            "wrong_login"
        );
    }
    let paused = server.post("/api/login", "", login(2)).await;
    assert_eq!(paused.status, StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(paused.json()["retryAfter"], 900);
    // Even the right password has to wait now.
    assert_eq!(
        server.post("/api/login", "", login(1)).await.error(),
        "paused"
    );
}

#[tokio::test]
async fn unknown_names_look_like_known_ones() {
    let server = Server::new();
    server.admin().await;
    let ask = async |name: &str| {
        server
            .post("/api/prelogin", "", json!({ "name": name }))
            .await
            .json()
    };
    let known = ask("mara").await;
    let unknown = ask("eve").await;
    assert_eq!(unknown, ask("eve").await);
    assert_ne!(unknown["salt"], ask("bob").await["salt"]);
    assert_eq!(known["kdf"], unknown["kdf"]);
    assert_eq!(
        known["salt"].as_str().unwrap().len(),
        unknown["salt"].as_str().unwrap().len()
    );
    let wrong = |name: &str| json!({ "name": name, "auth": auth(77) });
    let a = server.post("/api/login", "", wrong("mara")).await;
    let b = server.post("/api/login", "", wrong("eve")).await;
    assert_eq!((a.status, a.bytes), (b.status, b.bytes));
}

#[tokio::test]
async fn invites_are_bound_and_work_once() {
    let server = Server::new();
    let admin = server.admin().await;
    let token = server.invite(&admin, "tom").await;
    let info = server
        .post("/api/invite", "", json!({ "token": token }))
        .await;
    assert_eq!(info.json()["name"], "tom");

    let mut body = registration("eve", 2);
    body["invite"] = json!(token);
    assert_eq!(
        server.post("/api/register", "", body.clone()).await.error(),
        "invite_invalid"
    );
    body["name"] = json!("tom");
    let answer = server.post("/api/register", "", body.clone()).await;
    assert_eq!(answer.json()["admin"], false);
    body["id"] = json!(hex(3));
    assert_eq!(
        server.post("/api/register", "", body).await.error(),
        "invite_invalid"
    );
}

#[tokio::test]
async fn weak_keys_are_refused() {
    let server = Server::new();
    let mut body = registration("mara", 1);
    body["kdf"]["m"] = json!(1024);
    assert_eq!(
        server.post("/api/register", "", body).await.error(),
        "invalid_keys"
    );
}

fn new_password(seed: u8) -> Value {
    json!({
        "salt": encode(&[seed; 16]),
        "kdf": { "m": 65536, "t": 3, "p": 1 },
        "auth": auth(seed),
        "wrappedKey": encode(&[seed; 61]),
    })
}

#[tokio::test]
async fn changing_the_password_ends_other_sessions() {
    let server = Server::new();
    let first = server.admin().await;
    let second = server
        .post("/api/login", "", json!({ "name": "mara", "auth": auth(1) }))
        .await
        .cookie
        .unwrap();
    let mut body = new_password(5);
    body["currentAuth"] = json!(auth(4));
    assert_eq!(
        server
            .post("/api/account/password", &first, body.clone())
            .await
            .error(),
        "wrong_password"
    );
    body["currentAuth"] = json!(auth(1));
    assert_eq!(
        server
            .post("/api/account/password", &first, body)
            .await
            .status,
        StatusCode::NO_CONTENT
    );
    assert_eq!(server.get("/api/session", &first).await.status, 200);
    assert_eq!(server.get("/api/session", &second).await.status, 401);
    let old = json!({ "name": "mara", "auth": auth(1) });
    assert_eq!(server.post("/api/login", "", old).await.status, 401);
}

#[tokio::test]
async fn recovery_replaces_password_and_key() {
    let server = Server::new();
    let cookie = server.admin().await;
    let start = |seed: u8| json!({ "name": "mara", "auth": recovery(seed) });
    assert_eq!(
        server
            .post("/api/recover/start", "", start(2))
            .await
            .error(),
        "wrong_recovery"
    );
    let answer = server.post("/api/recover/start", "", start(1)).await.json();
    assert_eq!(answer["id"], hex(1));

    let mut body = new_password(6);
    body["name"] = json!("mara");
    body["proof"] = json!(recovery(1));
    body["recoveryAuth"] = json!(recovery(6));
    body["recoveryKey"] = json!(encode(&[6; 61]));
    let done = server.post("/api/recover/finish", "", body.clone()).await;
    assert_eq!(done.status, StatusCode::OK);
    assert_eq!(server.get("/api/session", &cookie).await.status, 401);
    // The used key is worthless now.
    assert_eq!(
        server.post("/api/recover/finish", "", body).await.status,
        401
    );
    let login = json!({ "name": "mara", "auth": auth(6) });
    assert_eq!(server.post("/api/login", "", login).await.status, 200);
}

#[tokio::test]
async fn blocked_users_are_out_at_once() {
    let server = Server::new();
    let admin = server.admin().await;
    let tom = server.user(&admin, "tom", 2).await;
    let block = |on: bool| json!({ "blocked": on });
    let path = format!("/api/admin/users/{}/blocked", hex(2));
    assert_eq!(server.post(&path, &admin, block(true)).await.status, 204);
    assert_eq!(server.get("/api/session", &tom).await.status, 401);
    let login = json!({ "name": "tom", "auth": auth(2) });
    assert_eq!(
        server.post("/api/login", "", login.clone()).await.error(),
        "blocked"
    );
    server.post(&path, &admin, block(false)).await;
    assert_eq!(server.post("/api/login", "", login).await.status, 200);
}

#[tokio::test]
async fn the_last_admin_stays() {
    let server = Server::new();
    let admin = server.admin().await;
    let own = format!("/api/admin/users/{}", hex(1));
    assert_eq!(server.delete(&own, &admin).await.error(), "own_account");
    assert_eq!(
        server
            .post(
                &format!("{own}/blocked"),
                &admin,
                json!({ "blocked": true })
            )
            .await
            .error(),
        "last_admin"
    );
    let delete = json!({ "currentAuth": auth(1) });
    assert_eq!(
        server
            .post("/api/account/delete", &admin, delete.clone())
            .await
            .error(),
        "last_admin"
    );

    let tom = server.user(&admin, "tom", 2).await;
    let promote = format!("/api/admin/users/{}/admin", hex(2));
    assert_eq!(server.post(&promote, &admin, json!({})).await.status, 204);
    assert_eq!(
        server
            .post("/api/account/delete", &admin, delete)
            .await
            .status,
        204
    );
    assert_eq!(server.get("/api/admin/users", &tom).await.status, 200);
}

#[tokio::test]
async fn management_is_closed_to_everyone_else() {
    let server = Server::new();
    let admin = server.admin().await;
    let tom = server.user(&admin, "tom", 2).await;
    let user = format!("/api/admin/users/{}", hex(1));
    let requests = [
        (Method::GET, "/api/admin/users".to_owned(), json!(null)),
        (Method::DELETE, user.clone(), json!(null)),
        (
            Method::POST,
            format!("{user}/blocked"),
            json!({ "blocked": true }),
        ),
        (Method::POST, format!("{user}/admin"), json!({})),
        (
            Method::POST,
            format!("{user}/modules"),
            json!({ "denied": [] }),
        ),
        (Method::GET, "/api/admin/invites".into(), json!(null)),
        (
            Method::POST,
            "/api/admin/invites".into(),
            json!({ "name": "eve" }),
        ),
        (
            Method::DELETE,
            format!("/api/admin/invites/{}", hex(7)),
            json!(null),
        ),
        (Method::GET, "/api/admin/settings".into(), json!(null)),
        (Method::POST, "/api/admin/settings".into(), json!({})),
        (Method::GET, "/api/admin/status".into(), json!(null)),
        (Method::POST, "/api/admin/backup".into(), json!({})),
    ];
    for (method, path, body) in requests {
        for (cookie, status) in [(tom.as_str(), 403), ("", 401), ("srx_session=x", 401)] {
            let request =
                server.request(method.clone(), &path, cookie, Body::from(body.to_string()));
            assert_eq!(server.send(request).await.status, status, "{method} {path}");
        }
    }
}

#[tokio::test]
async fn sessions_of_others_are_invisible() {
    let server = Server::new();
    let admin = server.admin().await;
    let tom = server.user(&admin, "tom", 2).await;
    let list = server.get("/api/account/sessions", &admin).await.json();
    assert_eq!(list.as_array().unwrap().len(), 1);
    let path = format!("/api/account/sessions/{}", list[0]["id"].as_str().unwrap());
    assert_eq!(server.delete(&path, &tom).await.status, 404);
    assert_eq!(server.get("/api/session", &admin).await.status, 200);
}

#[tokio::test]
async fn foreign_origins_and_hosts_are_refused() {
    let server = Server::new();
    let admin = server.admin().await;
    for origin in [
        None,
        Some("https://evil.example"),
        Some("null"),
        Some("http://localhost:1"),
    ] {
        let mut request = server.request(Method::POST, "/api/logout", &admin, Body::from("{}"));
        request.headers_mut().remove(header::ORIGIN);
        if let Some(origin) = origin {
            request
                .headers_mut()
                .insert(header::ORIGIN, origin.parse().unwrap());
        }
        assert_eq!(server.send(request).await.error(), "wrong_origin");
    }
    let mut request = server.request(Method::GET, "/api/session", &admin, Body::empty());
    request
        .headers_mut()
        .insert(header::HOST, "evil.example".parse().unwrap());
    assert_eq!(server.send(request).await.status, 421);
    assert_eq!(server.get("/api/session", &admin).await.status, 200);
}

#[tokio::test]
async fn every_page_has_the_strict_headers() {
    let server = Server::new();
    for path in ["/", "/konto", "/api/info", "/missing.js"] {
        let answer = server.get(path, "").await;
        let csp = answer.headers["content-security-policy"].to_str().unwrap();
        assert!(csp.starts_with("default-src 'none'"));
        assert!(!csp.contains("unsafe-inline"));
        assert_eq!(answer.headers["referrer-policy"], "no-referrer");
        assert_eq!(answer.headers["x-content-type-options"], "nosniff");
        assert_eq!(answer.headers["cache-control"], "no-store");
    }
    assert_eq!(server.get("/konto", "").await.status, 200);
    assert_eq!(server.get("/missing.js", "").await.status, 404);
}

#[tokio::test]
async fn withdrawn_apps_are_refused_by_the_server() {
    let server = Server::new();
    let admin = server.admin().await;
    let tom = server.user(&admin, "tom", 2).await;
    assert_eq!(server.create(&tom, &hex(50), "notes", 0).await.status, 200);
    let path = format!("/api/admin/users/{}/modules", hex(2));
    let denied = |list: Value| json!({ "denied": list });
    server.post(&path, &admin, denied(json!(["notes"]))).await;

    assert_eq!(
        server.get("/api/objects?module=notes", &tom).await.error(),
        "module_unavailable"
    );
    let object = format!("/api/objects/{}", hex(50));
    assert_eq!(
        server.get(&object, &tom).await.error(),
        "module_unavailable"
    );
    let update = json!([{ "op": "update", "id": hex(50), "rev": 1, "meta": meta(2) }]);
    assert_eq!(
        server
            .post("/api/objects/batch", &tom, update)
            .await
            .error(),
        "module_unavailable"
    );
    assert_eq!(
        server.create(&tom, &hex(51), "notes", 0).await.error(),
        "module_unavailable"
    );
    assert_eq!(server.create(&tom, &hex(52), "files", 0).await.status, 200);
    assert_eq!(
        server.create(&admin, &hex(53), "notes", 0).await.status,
        200
    );

    // Content is still there once the app is back.
    server.post(&path, &admin, denied(json!([]))).await;
    assert_eq!(server.get(&object, &tom).await.status, 200);
}
