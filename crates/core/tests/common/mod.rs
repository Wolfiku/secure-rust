#![allow(dead_code)]

use axum::{
    Router,
    body::Body,
    extract::ConnectInfo,
    http::{Method, Request, StatusCode, header},
};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use sr_core::{AppSpec, AppState, Asset, Module, config::Config, util::encode, web};
use std::net::SocketAddr;
use tempfile::TempDir;
use tower::ServiceExt;

const PORT: u16 = 8499;

const fn module(id: &'static str) -> Module {
    Module {
        id,
        routes: None,
        tick: None,
    }
}

pub const SPEC: AppSpec = AppSpec {
    name: "Test",
    short: "srx",
    port: PORT,
    version: "0.0.0",
    modules: &[module("notes"), module("files")],
    assets: |name| {
        (name == "index.html").then(|| Asset {
            data: b"<!doctype html>".as_slice().into(),
            mime: "text/html; charset=utf-8".into(),
        })
    },
    installer: "",
    repository: "",
};

pub struct Server {
    pub dir: TempDir,
    pub state: AppState,
    router: Router,
}

pub struct Answer {
    pub status: StatusCode,
    pub cookie: Option<String>,
    pub headers: axum::http::HeaderMap,
    pub bytes: Vec<u8>,
}

impl Answer {
    pub fn json(&self) -> Value {
        serde_json::from_slice(&self.bytes).unwrap_or(Value::Null)
    }

    pub fn error(&self) -> String {
        self.json()["error"].as_str().unwrap_or_default().to_owned()
    }
}

impl Server {
    pub fn new() -> Self {
        Self::with(SPEC)
    }

    pub fn with(spec: AppSpec) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let config = Config::new(dir.path(), PORT, "");
        config.save().unwrap();
        Self::reopen(spec, dir)
    }

    pub fn reopen(spec: AppSpec, dir: TempDir) -> Self {
        let config = Config::load(dir.path()).unwrap();
        let state = AppState::open(spec, config).unwrap();
        Self {
            router: web::router(state.clone()),
            state,
            dir,
        }
    }

    /// Lets go of the database and keeps the folder.
    pub fn closed(self) -> TempDir {
        self.dir
    }

    pub async fn send(&self, request: Request<Body>) -> Answer {
        let response = self.router.clone().oneshot(request).await.unwrap();
        let cookie = response.headers().get(header::SET_COOKIE).map(|value| {
            value
                .to_str()
                .unwrap()
                .split(';')
                .next()
                .unwrap()
                .to_owned()
        });
        Answer {
            status: response.status(),
            headers: response.headers().clone(),
            cookie,
            bytes: response
                .into_body()
                .collect()
                .await
                .unwrap()
                .to_bytes()
                .to_vec(),
        }
    }

    pub fn request(&self, method: Method, path: &str, cookie: &str, body: Body) -> Request<Body> {
        Request::builder()
            .method(method)
            .uri(path)
            .header(header::HOST, format!("localhost:{PORT}"))
            .header(header::ORIGIN, format!("http://localhost:{PORT}"))
            .header(header::CONTENT_TYPE, "application/json")
            .header(header::COOKIE, cookie)
            .extension(ConnectInfo(SocketAddr::from(([198, 51, 100, 7], 4000))))
            .body(body)
            .unwrap()
    }

    pub async fn get(&self, path: &str, cookie: &str) -> Answer {
        self.send(self.request(Method::GET, path, cookie, Body::empty()))
            .await
    }

    pub async fn post(&self, path: &str, cookie: &str, body: Value) -> Answer {
        self.send(self.request(Method::POST, path, cookie, Body::from(body.to_string())))
            .await
    }

    pub async fn delete(&self, path: &str, cookie: &str) -> Answer {
        self.send(self.request(Method::DELETE, path, cookie, Body::empty()))
            .await
    }

    pub async fn put(&self, path: &str, cookie: &str, body: Vec<u8>) -> Answer {
        self.send(self.request(Method::PUT, path, cookie, Body::from(body)))
            .await
    }

    /// First account, created with the setup code. Returns the session cookie.
    pub async fn admin(&self) -> String {
        let code = self.state.db.write(sr_core_setup_code).unwrap();
        let mut body = registration("mara", 1);
        body["setupCode"] = json!(code);
        let answer = self.post("/api/register", "", body).await;
        assert_eq!(answer.status, StatusCode::OK, "{}", answer.error());
        answer.cookie.unwrap()
    }

    pub async fn invite(&self, admin: &str, name: &str) -> String {
        let answer = self
            .post("/api/admin/invites", admin, json!({ "name": name }))
            .await;
        assert_eq!(answer.status, StatusCode::OK, "{}", answer.error());
        let url = answer.json()["url"].as_str().unwrap().to_owned();
        url.split_once('#').unwrap().1.to_owned()
    }

    pub async fn user(&self, admin: &str, name: &str, seed: u8) -> String {
        let mut body = registration(name, seed);
        body["invite"] = json!(self.invite(admin, name).await);
        let answer = self.post("/api/register", "", body).await;
        assert_eq!(answer.status, StatusCode::OK, "{}", answer.error());
        answer.cookie.unwrap()
    }

    pub async fn create(&self, cookie: &str, id: &str, module: &str, chunks: i64) -> Answer {
        self.post(
            "/api/objects/batch",
            cookie,
            json!([{ "op": "create", "id": id, "module": module, "kind": "content",
                     "meta": meta(1), "chunks": chunks }]),
        )
        .await
    }
}

fn sr_core_setup_code(tx: &sr_core::db::Tx) -> sr_core::ApiResult<String> {
    sr_core::accounts::create_setup_code(tx)
}

/// The server only checks lengths, so tests get by without real encryption.
pub fn registration(name: &str, seed: u8) -> Value {
    json!({
        "id": hex(seed),
        "name": name,
        "salt": encode(&[seed; 16]),
        "kdf": { "m": 65536, "t": 3, "p": 1 },
        "auth": auth(seed),
        "wrappedKey": encode(&[seed; 61]),
        "recoveryAuth": recovery(seed),
        "recoveryKey": encode(&[seed; 61]),
        "device": "Firefox auf Linux",
    })
}

pub fn hex(seed: u8) -> String {
    format!("{seed:02x}").repeat(16)
}

pub fn auth(seed: u8) -> String {
    encode(&[seed; 32])
}

pub fn recovery(seed: u8) -> String {
    encode(&[seed ^ 0xff; 32])
}

pub fn meta(fill: u8) -> String {
    encode(&[fill; 1 + 61 + 1024 + 16])
}
