use crate::language::say;
use serde::{Deserialize, Serialize};
use std::{
    net::IpAddr,
    path::{Path, PathBuf},
};

/// `config.toml` in the data folder. Holds what the installer asks for, everything an
/// administrator changes in the browser is in the database.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    pub port: u16,
    /// Host name behind the reverse proxy. Empty when used on this machine only.
    #[serde(default)]
    pub domain: String,
    /// Peers whose `X-Forwarded-For` is believed.
    #[serde(default = "loopback")]
    pub trusted_proxies: Vec<IpAddr>,
    #[serde(skip)]
    pub data: PathBuf,
}

fn loopback() -> Vec<IpAddr> {
    vec![
        IpAddr::from([127, 0, 0, 1]),
        IpAddr::from([0, 0, 0, 0, 0, 0, 0, 1]),
    ]
}

impl Config {
    pub fn new(data: &Path, port: u16, domain: &str) -> Self {
        Self {
            port,
            domain: domain.into(),
            trusted_proxies: loopback(),
            data: data.into(),
        }
    }

    pub fn load(data: &Path) -> Result<Self, String> {
        let path = data.join("config.toml");
        let file = path.display();
        let text = std::fs::read_to_string(&path).map_err(|error| {
            say!(
                "{file} ist nicht lesbar: {error}",
                "{file} cannot be read: {error}",
                "无法读取 {file}：{error}",
                "No se puede leer {file}: {error}"
            )
        })?;
        let mut config: Self = toml::from_str(&text).map_err(|error| {
            say!(
                "{file} ist fehlerhaft: {error}",
                "{file} is faulty: {error}",
                "{file} 有错误：{error}",
                "{file} tiene errores: {error}"
            )
        })?;
        config.data = data.into();
        if !config.domain.is_empty() && !valid_domain(&config.domain) {
            return Err(say!(
                "Ungültige Adresse in {file}",
                "Invalid address in {file}",
                "{file} 中的地址无效",
                "Dirección no válida en {file}"
            ));
        }
        Ok(config)
    }

    pub fn save(&self) -> Result<(), String> {
        let text = toml::to_string(self).map_err(|error| error.to_string())?;
        std::fs::write(self.data.join("config.toml"), text).map_err(|error| error.to_string())
    }

    pub fn database(&self) -> PathBuf {
        self.data.join("data.db")
    }

    pub fn default_backup_dir(&self) -> PathBuf {
        self.data.join("backup")
    }

    pub fn public_url(&self) -> String {
        if self.domain.is_empty() {
            format!("http://localhost:{}", self.port)
        } else {
            format!("https://{}", self.domain)
        }
    }

    pub fn allows_origin(&self, origin: &str) -> bool {
        origin == self.public_url()
            || (self.domain.is_empty() && origin == format!("http://127.0.0.1:{}", self.port))
    }

    /// Without this check a foreign website could reach a local installation by pointing its own
    /// name at 127.0.0.1.
    pub fn allows_host(&self, host: &str) -> bool {
        let local = [
            format!("localhost:{}", self.port),
            format!("127.0.0.1:{}", self.port),
        ];
        local.iter().any(|name| name == host)
            || (!self.domain.is_empty() && host.eq_ignore_ascii_case(&self.domain))
    }
}

pub fn valid_domain(domain: &str) -> bool {
    let (host, port) = match domain.split_once(':') {
        Some((host, port)) => (host, Some(port)),
        None => (domain, None),
    };
    host.len() <= 253
        && port.is_none_or(|port| port.parse::<u16>().is_ok_and(|port| port > 0))
        && host.split('.').all(|label| {
            !label.is_empty()
                && label.len() <= 63
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-')
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn domains() {
        for good in [
            "notes.example",
            "a-b.example.org",
            "localhost",
            "x.example:8443",
        ] {
            assert!(valid_domain(good), "{good}");
        }
        for bad in [
            "",
            "https://x.example",
            "x/y",
            "x example",
            "-a.b",
            "a..b",
            "a:0",
            "a:b",
        ] {
            assert!(!valid_domain(bad), "{bad}");
        }
    }

    #[test]
    fn hosts_and_origins() {
        let public = Config::new(Path::new("."), 8421, "notes.example");
        assert!(public.allows_origin("https://notes.example"));
        assert!(!public.allows_origin("http://notes.example"));
        assert!(!public.allows_origin("https://evil.example"));
        assert!(!public.allows_origin("null"));
        assert!(!public.allows_origin("http://localhost:8421"));
        assert!(public.allows_host("notes.example"));
        assert!(!public.allows_host("evil.example"));
        let local = Config::new(Path::new("."), 8421, "");
        assert!(local.allows_origin("http://localhost:8421"));
        assert!(!local.allows_origin("http://localhost:8422"));
        assert!(!local.allows_host("evil.example:8421"));
    }
}
