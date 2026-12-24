//! One template, one installer per program. Build scripts embed the result for `update` and
//! `uninstall`, the release writes the same text for the website.

use std::{env, fs, path::Path, path::PathBuf};

const TEMPLATE: &str = include_str!("../../../installer/template.sh");
/// The logo at the left of every banner.
const LOGO_COLUMNS: usize = 17;

pub struct Program {
    pub id: &'static str,
    pub name: &'static str,
    pub short: &'static str,
    pub port: u16,
    /// Folder on the website.
    pub path: &'static str,
    /// Apps to choose from, separated by spaces.
    pub apps: &'static str,
}

pub const PROGRAMS: &[Program] = &[
    Program {
        id: "notes",
        name: "Notes",
        short: "srn",
        port: 8421,
        path: "tools/notes",
        apps: "",
    },
    Program {
        id: "gallery",
        name: "Gallery",
        short: "srg",
        port: 8422,
        path: "tools/gallery",
        apps: "",
    },
    Program {
        id: "share",
        name: "Share",
        short: "srs",
        port: 8423,
        path: "tools/share",
        apps: "",
    },
    Program {
        id: "files",
        name: "Files",
        short: "srf",
        port: 8424,
        path: "tools/files",
        apps: "",
    },
    Program {
        id: "tools",
        name: "Tools",
        short: "srt",
        port: 8420,
        path: "tools",
        apps: "notes gallery share files",
    },
];

/// Where releases come from and the key they are signed with.
#[derive(Default)]
pub struct Release {
    pub repository: String,
    pub public_key: String,
}

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

impl Release {
    /// Reads `release/`. Without a key the installer refuses to install anything, so a forgotten
    /// step cannot lead to unchecked downloads. Tests bring their own key.
    pub fn load() -> Result<Self, String> {
        let folder =
            env::var_os("SR_RELEASE_DIR").map_or_else(|| root().join("release"), Into::into);
        let read = |name: &str| fs::read_to_string(folder.join(name)).unwrap_or_default();
        let release = Self {
            repository: read("repository").trim().to_owned(),
            public_key: read("release.pub").replace('\r', "").trim().to_owned(),
        };
        let repository = &release.repository;
        let plain = |c: char| c.is_ascii_alphanumeric() || "/._-".contains(c);
        if !repository.is_empty()
            && (repository.split('/').count() != 2 || !repository.chars().all(plain))
        {
            return Err("release/repository must contain owner/name".into());
        }
        let key = &release.public_key;
        if !key.is_empty()
            && (!key.starts_with("-----BEGIN PUBLIC KEY-----\n")
                || !key.ends_with("\n-----END PUBLIC KEY-----")
                || key.contains(['\'', '\\']))
        {
            return Err("release/release.pub is not a public key in PEM format".into());
        }
        Ok(release)
    }

    pub fn complete(&self) -> bool {
        !self.repository.is_empty() && !self.public_key.is_empty()
    }
}

/// Every line is split once here, because a shell cannot cut text by columns.
fn banner(text: &str) -> (String, usize) {
    let mut width = 0;
    let lines: Vec<String> = text
        .lines()
        .map(|line| {
            width = width.max(line.chars().count());
            let logo: String = line.chars().take(LOGO_COLUMNS).collect();
            let rest: String = line.chars().skip(LOGO_COLUMNS).collect();
            format!("    printf '%s%s%s%s%s\\n' \"$RUST\" '{logo}' \"$LIGHT\" '{rest}' \"$RESET\"")
        })
        .collect();
    (lines.join("\n"), width)
}

pub fn render(program: &Program, version: &str, release: &Release) -> Result<String, String> {
    let file = root().join(format!("assets/banner/{}.txt", program.id));
    let art = fs::read_to_string(&file).map_err(|error| format!("{}: {error}", file.display()))?;
    let (lines, width) = banner(&art);
    let script = [
        ("@NAME@", program.name),
        ("@SHORT@", program.short),
        ("@VERSION@", version),
        ("@PORT@", &program.port.to_string()),
        ("@PATH@", program.path),
        ("@REPOSITORY@", &release.repository),
        ("@KEY@", &release.public_key),
        ("@APPS@", program.apps),
        ("@BANNER_WIDTH@", &width.max(45).to_string()),
        ("@BANNER@", &lines),
        ("@EXAMPLE@", &format!("{}.example", program.id)),
    ]
    .iter()
    .fold(TEMPLATE.replace('\r', ""), |text, (mark, value)| {
        text.replace(mark, value)
    });
    Ok(script)
}

/// For the build scripts of the programs.
pub fn embed(id: &str) {
    println!("cargo:rerun-if-env-changed=SR_RELEASE_DIR");
    println!(
        "cargo:rerun-if-changed={}",
        root().join("release").display()
    );
    println!(
        "cargo:rerun-if-changed={}",
        root().join("assets/banner").display()
    );
    let write = || -> Result<(), String> {
        let program = find(id)?;
        let version = env::var("CARGO_PKG_VERSION").map_err(|error| error.to_string())?;
        let target = env::var("OUT_DIR").map_err(|error| error.to_string())?;
        let release = Release::load()?;
        println!("cargo:rustc-env=SR_REPOSITORY={}", release.repository);
        let script = render(program, &version, &release)?;
        fs::write(Path::new(&target).join("install.sh"), script).map_err(|error| error.to_string())
    };
    if let Err(message) = write() {
        println!("cargo:error={message}");
    }
}

pub fn find(id: &str) -> Result<&'static Program, String> {
    PROGRAMS
        .iter()
        .find(|program| program.id == id)
        .ok_or_else(|| format!("unknown program {id}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_mark_is_filled() {
        let release = Release {
            repository: "owner/name".into(),
            public_key: "-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----".into(),
        };
        for program in PROGRAMS {
            let script = render(program, "1.2.3", &release).unwrap();
            let left: Vec<&str> = script
                .split('@')
                .filter(|part| part.len() > 2 && part.chars().all(|c| c.is_ascii_uppercase()))
                .collect();
            assert_eq!(left, Vec::<&str>::new());
            assert!(script.is_ascii() || script.contains("prüfen"));
            assert!(script.ends_with("\nmain \"$@\"\n"));
            assert!(!script.contains('\r'));
        }
    }

    #[test]
    fn banner_is_split_after_the_logo() {
        let (lines, width) = banner("█████████████████  AB\n█");
        assert_eq!(width, 21);
        assert!(lines.contains("'█████████████████' \"$LIGHT\" '  AB'"));
        assert!(lines.ends_with("'█' \"$LIGHT\" '' \"$RESET\""));
    }
}
