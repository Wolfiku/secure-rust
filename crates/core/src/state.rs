use crate::{ApiError, ApiResult, blobs::Blobs, config::Config, db::Db, util::Id};
use axum::Router;
use rusqlite::Connection;
use std::{
    borrow::Cow,
    sync::{Arc, atomic::AtomicBool},
};

/// One app as far as the server is concerned.
#[derive(Clone, Copy)]
pub struct Module {
    pub id: &'static str,
    /// Endpoints beyond the object store, only Share has any.
    pub routes: Option<fn() -> Router<AppState>>,
    /// Regular clean-up, called once a minute.
    pub tick: Option<fn(&AppState) -> ApiResult<()>>,
}

/// Holds settings and recently used items, belongs to no single app and is always available.
pub const SHARED_MODULE: &str = "tools";

pub struct Asset {
    pub data: Cow<'static, [u8]>,
    pub mime: String,
}

impl Asset {
    pub fn new(name: &str, data: Cow<'static, [u8]>) -> Self {
        let mime = match name.rsplit('.').next().unwrap_or_default() {
            "html" => "text/html; charset=utf-8",
            "js" | "mjs" => "text/javascript; charset=utf-8",
            "css" => "text/css; charset=utf-8",
            "txt" => "text/plain; charset=utf-8",
            "wasm" => "application/wasm",
            "woff2" => "font/woff2",
            "svg" => "image/svg+xml",
            "png" => "image/png",
            "webmanifest" => "application/manifest+json",
            _ => "application/octet-stream",
        };
        Self {
            data,
            mime: mime.into(),
        }
    }
}

/// Everything that distinguishes the five programs.
#[derive(Clone, Copy)]
pub struct AppSpec {
    pub name: &'static str,
    pub short: &'static str,
    pub port: u16,
    pub version: &'static str,
    pub modules: &'static [Module],
    pub assets: fn(&str) -> Option<Asset>,
    pub installer: &'static str,
    /// `owner/name` of the releases, empty in builds without one.
    pub repository: &'static str,
}

impl AppSpec {
    pub fn cookie(&self) -> String {
        format!("{}_session", self.short)
    }
}

pub struct Inner {
    pub app: AppSpec,
    pub config: Config,
    pub db: Db,
    pub blobs: Blobs,
    pub started_at: i64,
    pub backup_running: AtomicBool,
}

#[derive(Clone)]
pub struct AppState(Arc<Inner>);

impl std::ops::Deref for AppState {
    type Target = Inner;
    fn deref(&self) -> &Inner {
        &self.0
    }
}

impl AppState {
    pub fn open(app: AppSpec, config: Config) -> Result<Self, String> {
        let db = Db::open(&config.database())?;
        let blobs = Blobs::open(&config.data).map_err(|error| error.to_string())?;
        Ok(Self(Arc::new(Inner {
            app,
            config,
            db,
            blobs,
            started_at: crate::util::now(),
            backup_running: AtomicBool::new(false),
        })))
    }

    /// Whether this user may use this app right now. Enforced on every single access, the
    /// interface only hides what is refused here anyway.
    pub fn check_module(&self, tx: &Connection, user: Id, module: &str) -> ApiResult<()> {
        if module == SHARED_MODULE {
            return Ok(());
        }
        if self.modules_for(tx, user)?.contains(&module) {
            Ok(())
        } else {
            Err(ApiError::forbidden("module_unavailable"))
        }
    }

    pub fn modules_for(&self, tx: &Connection, user: Id) -> ApiResult<Vec<&'static str>> {
        let disabled = crate::settings::load(tx)?.disabled_modules;
        let mut statement =
            tx.prepare_cached("SELECT module FROM denied_modules WHERE user_id = ?1")?;
        let denied: Vec<String> = statement
            .query_map([user], |row| row.get(0))?
            .collect::<Result<_, _>>()?;
        Ok(self
            .app
            .modules
            .iter()
            .map(|module| module.id)
            .filter(|id| !disabled.iter().any(|m| m == id) && !denied.iter().any(|m| m == id))
            .collect())
    }
}
