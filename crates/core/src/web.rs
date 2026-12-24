use crate::{
    ApiError, AppState, accounts, admin, housekeeping,
    language::{language, mark, say},
    objects,
};
use axum::{
    Router,
    extract::{Request, State},
    http::{HeaderValue, Method, StatusCode, Uri, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
};
use std::net::SocketAddr;

const CSP: &str = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; \
    img-src 'self' blob:; media-src blob:; font-src 'self'; connect-src 'self'; \
    worker-src 'self'; manifest-src 'self'; form-action 'self'; frame-ancestors 'none'; \
    base-uri 'none'";

pub fn router(state: AppState) -> Router {
    let mut api = Router::new()
        .merge(accounts::routes())
        .merge(objects::routes())
        .merge(admin::routes());
    for module in state.app.modules {
        if let Some(routes) = module.routes {
            api = api.merge(routes());
        }
    }
    let api = api
        .fallback(async || ApiError::not_found())
        .layer(middleware::from_fn_with_state(state.clone(), guard));
    Router::new()
        .nest("/api", api)
        .fallback(asset)
        .layer(middleware::from_fn_with_state(state.clone(), headers))
        .with_state(state)
}

pub async fn serve(state: AppState) -> Result<(), String> {
    let address = SocketAddr::from(([127, 0, 0, 1], state.config.port));
    let listener = tokio::net::TcpListener::bind(address)
        .await
        .map_err(|error| {
            let port = state.config.port;
            say!(
                "Port {port} lässt sich nicht öffnen: {error}",
                "Port {port} cannot be opened: {error}",
                "无法打开端口 {port}：{error}",
                "No se puede abrir el puerto {port}: {error}"
            )
        })?;
    tracing::info!(version = state.app.version, %address, "ready");
    housekeeping::start(state.clone());
    let service = router(state).into_make_service_with_connect_info::<SocketAddr>();
    axum::serve(listener, service)
        .with_graceful_shutdown(stop_signal())
        .await
        .map_err(|error| error.to_string())
}

async fn stop_signal() {
    let interrupt = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        if let Ok(mut terminate) = signal(SignalKind::terminate()) {
            tokio::select! {
                () = interrupt => {}
                _ = terminate.recv() => {}
            }
            return;
        }
    }
    interrupt.await;
}

/// Writing requests have to come from our own pages.
async fn guard(State(state): State<AppState>, request: Request, next: Next) -> Response {
    if !matches!(*request.method(), Method::GET | Method::HEAD) {
        let allowed = request
            .headers()
            .get(header::ORIGIN)
            .and_then(|origin| origin.to_str().ok())
            .is_some_and(|origin| state.config.allows_origin(origin));
        if !allowed {
            return ApiError::forbidden("wrong_origin").into_response();
        }
    }
    next.run(request).await
}

async fn headers(State(state): State<AppState>, request: Request, next: Next) -> Response {
    let host = request
        .headers()
        .get(header::HOST)
        .and_then(|host| host.to_str().ok())
        .or_else(|| {
            request
                .uri()
                .authority()
                .map(|authority| authority.as_str())
        });
    if !host.is_some_and(|host| state.config.allows_host(host)) {
        return ApiError::new(StatusCode::MISDIRECTED_REQUEST, "wrong_host").into_response();
    }
    let path = request.uri().path();
    let immutable = path.starts_with("/assets/");
    let mut response = next.run(request).await;
    let immutable = immutable && response.status().is_success();
    let headers = response.headers_mut();
    let mut set = |name: &'static str, value: &'static str| {
        headers.insert(name, HeaderValue::from_static(value));
    };
    set("content-security-policy", CSP);
    set("x-content-type-options", "nosniff");
    set("referrer-policy", "no-referrer");
    set("x-frame-options", "DENY");
    set("x-robots-tag", "noindex, nofollow, noarchive");
    set("cross-origin-opener-policy", "same-origin");
    set("cross-origin-resource-policy", "same-origin");
    set(
        "permissions-policy",
        "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    );
    set(
        "cache-control",
        if immutable {
            "public, max-age=31536000, immutable"
        } else {
            "no-store"
        },
    );
    if !state.config.domain.is_empty() {
        set("strict-transport-security", "max-age=31536000");
    }
    response
}

/// Files of the web interface. Unknown paths without a file name belong to the client router.
async fn asset(State(state): State<AppState>, method: Method, uri: Uri) -> Response {
    if !matches!(method, Method::GET | Method::HEAD) {
        return ApiError::new(StatusCode::METHOD_NOT_ALLOWED, "method").into_response();
    }
    let path = uri.path().trim_start_matches('/');
    let is_file = path
        .rsplit('/')
        .next()
        .is_some_and(|name| name.contains('.'));
    let name = if is_file { path } else { "index.html" };
    match (state.app.assets)(name) {
        Some(asset) => {
            let data = mark(name, &asset.data, language()).map_or(asset.data, Into::into);
            ([(header::CONTENT_TYPE, asset.mime)], data).into_response()
        }
        None => ApiError::not_found().into_response(),
    }
}
