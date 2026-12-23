use crate::{
    ApiError, ApiResult, AppState,
    config::Config,
    util::{DAY, Id, MINUTE, encode, now, random, sha256},
};
use axum::{
    extract::{ConnectInfo, FromRequestParts},
    http::{HeaderMap, HeaderValue, header, request::Parts},
};
use rusqlite::{Connection, OptionalExtension, params};
use std::net::{IpAddr, SocketAddr};

const IDLE_LIMIT: i64 = 30 * DAY;

/// Signed-in user behind a request.
#[derive(Clone, Debug)]
pub struct User {
    pub id: Id,
    pub name: String,
    pub admin: bool,
    pub session: Id,
}

/// Like `User`, but only for administrators.
pub struct Admin(pub User);

/// Address of the client, read from the proxy header if the peer is a configured proxy.
pub struct ClientAddress(pub String);

pub fn create(tx: &Connection, user: Id, device: &str) -> ApiResult<String> {
    let token = encode(&random::<32>());
    let device: String = device
        .chars()
        .filter(|c| !c.is_control())
        .take(60)
        .collect();
    tx.execute(
        "INSERT INTO sessions VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
        params![sha256(token.as_bytes()), Id::random(), user, device, now()],
    )?;
    tx.execute(
        "UPDATE users SET last_active = ?2 WHERE id = ?1",
        params![user, now()],
    )?;
    Ok(token)
}

pub fn end_others(tx: &Connection, user: Id, keep: Option<Id>) -> ApiResult<()> {
    tx.execute(
        "DELETE FROM sessions WHERE user_id = ?1 AND id IS NOT ?2",
        params![user, keep],
    )?;
    Ok(())
}

pub fn remove_expired(tx: &Connection, now: i64) -> ApiResult<()> {
    tx.execute(
        "DELETE FROM sessions WHERE last_seen < ?1",
        [now - IDLE_LIMIT],
    )?;
    Ok(())
}

pub fn set_cookie(state: &AppState, token: &str) -> HeaderMap {
    cookie_header(&format!(
        "{}={token}; Path=/; Max-Age={}; HttpOnly; Secure; SameSite=Strict",
        state.app.cookie(),
        IDLE_LIMIT / 1000,
    ))
}

pub fn clear_cookie(state: &AppState) -> HeaderMap {
    cookie_header(&format!(
        "{}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict",
        state.app.cookie(),
    ))
}

fn cookie_header(value: &str) -> HeaderMap {
    let mut headers = HeaderMap::new();
    if let Ok(value) = HeaderValue::from_str(value) {
        headers.insert(header::SET_COOKIE, value);
    }
    headers
}

fn token(headers: &HeaderMap, name: &str) -> Option<String> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(';'))
        .filter_map(|pair| pair.trim().split_once('='))
        .find(|(key, _)| *key == name)
        .map(|(_, value)| value.to_owned())
}

fn find(tx: &Connection, token: &str) -> ApiResult<User> {
    let now = now();
    let row = tx
        .prepare_cached(
            "SELECT u.id, u.name, u.role = 'admin', s.id, u.blocked, s.last_seen
             FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?1",
        )?
        .query_row([sha256(token.as_bytes())], |row| {
            Ok((
                User {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    admin: row.get(2)?,
                    session: row.get(3)?,
                },
                row.get::<_, bool>(4)?,
                row.get::<_, i64>(5)?,
            ))
        })
        .optional()?;
    let Some((user, blocked, last_seen)) = row else {
        return Err(ApiError::unauthorized("signed_out"));
    };
    if blocked {
        return Err(ApiError::forbidden("blocked"));
    }
    if last_seen < now - IDLE_LIMIT {
        return Err(ApiError::unauthorized("signed_out"));
    }
    if last_seen < now - MINUTE {
        tx.execute(
            "UPDATE sessions SET last_seen = ?2 WHERE id = ?1",
            params![user.session, now],
        )?;
        tx.execute(
            "UPDATE users SET last_active = ?2 WHERE id = ?1",
            params![user.id, now],
        )?;
    }
    Ok(user)
}

impl FromRequestParts<AppState> for User {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> ApiResult<Self> {
        let token = token(&parts.headers, &state.app.cookie())
            .ok_or_else(|| ApiError::unauthorized("signed_out"))?;
        state.db.run(move |tx| find(tx, &token)).await
    }
}

impl FromRequestParts<AppState> for Admin {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> ApiResult<Self> {
        let user = User::from_request_parts(parts, state).await?;
        if user.admin {
            Ok(Self(user))
        } else {
            Err(ApiError::forbidden("not_admin"))
        }
    }
}

impl FromRequestParts<AppState> for ClientAddress {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> ApiResult<Self> {
        let peer = parts
            .extensions
            .get::<ConnectInfo<SocketAddr>>()
            .map(|info| info.0.ip());
        Ok(Self(client_address(peer, &parts.headers, &state.config)))
    }
}

fn client_address(peer: Option<IpAddr>, headers: &HeaderMap, config: &Config) -> String {
    let Some(peer) = peer else {
        return "unknown".into();
    };
    if !config.trusted_proxies.contains(&peer) {
        return group(peer);
    }
    // Read from the right, entries further left were supplied by the client.
    let forwarded = headers
        .get_all("x-forwarded-for")
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(','))
        .filter_map(|entry| entry.trim().parse::<IpAddr>().ok())
        .collect::<Vec<_>>();
    forwarded
        .into_iter()
        .rev()
        .find(|address| !config.trusted_proxies.contains(address))
        .map_or_else(|| group(peer), group)
}

/// One connection usually owns a whole IPv6 /64, single addresses would make the brake useless.
fn group(address: IpAddr) -> String {
    match address {
        IpAddr::V6(v6) if v6.to_ipv4_mapped().is_none() => {
            let s = v6.segments();
            format!("{:x}:{:x}:{:x}:{:x}::/64", s[0], s[1], s[2], s[3])
        }
        other => other.to_canonical().to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn address(peer: &str, forwarded: Option<&str>) -> String {
        let mut headers = HeaderMap::new();
        if let Some(value) = forwarded {
            headers.insert("x-forwarded-for", value.parse().unwrap());
        }
        let config = Config::new(Path::new("."), 1, "");
        client_address(Some(peer.parse().unwrap()), &headers, &config)
    }

    #[test]
    fn only_the_proxy_may_name_the_client() {
        assert_eq!(address("198.51.100.7", Some("192.0.2.1")), "198.51.100.7");
        assert_eq!(address("127.0.0.1", Some("192.0.2.1")), "192.0.2.1");
        assert_eq!(
            address("127.0.0.1", Some("10.9.9.9, 192.0.2.1")),
            "192.0.2.1"
        );
        assert_eq!(address("127.0.0.1", Some("nonsense")), "127.0.0.1");
        assert_eq!(address("127.0.0.1", None), "127.0.0.1");
    }

    #[test]
    fn ipv6_is_grouped_by_network() {
        assert_eq!(
            address("127.0.0.1", Some("2001:db8:1:2:3:4:5:6")),
            address("127.0.0.1", Some("2001:db8:1:2:ffff::1")),
        );
    }
}
