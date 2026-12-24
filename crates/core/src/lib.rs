//! Shared server of all Secure Rust programs. A program is this core plus a list of modules and
//! the embedded web interface.

pub mod accounts;
pub mod admin;
pub mod adopt;
pub mod backup;
pub mod blobs;
pub mod cli;
pub mod config;
pub mod db;
pub mod error;
pub mod events;
pub mod housekeeping;
pub mod language;
pub mod objects;
pub mod session;
pub mod settings;
pub mod state;
pub mod throttle;
pub mod updates;
pub mod util;
pub mod web;

pub use error::{ApiError, ApiResult};
pub use session::{Admin, User};
pub use state::{AppSpec, AppState, Asset, Module};
