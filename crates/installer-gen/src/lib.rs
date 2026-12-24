//! One template, one installer per program. Build scripts embed the result for `update` and
//! `uninstall`, the release writes the same text for the website.

use std::{env, fs, path::Path, path::PathBuf};

const TEMPLATE: &str = include_str!("../../../installer/template.sh");
const TEXTS: &str = include_str!("../../../installer/texts.txt");
const LANGUAGES: [&str; 4] = ["de", "en", "zh", "es"];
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
        path: "srt/notes",
        apps: "",
    },
    Program {
        id: "gallery",
        name: "Gallery",
        short: "srg",
        port: 8422,
        path: "srt/gallery",
        apps: "",
    },
    Program {
        id: "share",
        name: "Share",
        short: "srs",
        port: 8423,
        path: "srt/share",
        apps: "",
    },
    Program {
        id: "files",
        name: "Files",
        short: "srf",
        port: 8424,
        path: "srt/files",
        apps: "",
    },
    Program {
        id: "tools",
        name: "Tools",
        short: "srt",
        port: 8420,
        path: "srt",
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

/// The texts by name, in the order of `LANGUAGES`.
fn parse_texts(source: &str) -> Result<Vec<(&str, Vec<&str>)>, String> {
    let mut texts: Vec<(&str, Vec<&str>)> = Vec::new();
    for line in source.lines().map(str::trim_end) {
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some(entry) = line.strip_prefix("  ") else {
            if texts.iter().any(|(name, _)| *name == line) {
                return Err(format!("texts.txt: {line} exists twice"));
            }
            texts.push((line, Vec::new()));
            continue;
        };
        let (name, values) = texts.last_mut().ok_or("texts.txt: text without a name")?;
        let expected = LANGUAGES.get(values.len()).copied().unwrap_or("nothing");
        let text = entry
            .strip_prefix(expected)
            .and_then(|rest| rest.strip_prefix(' '))
            .ok_or_else(|| format!("texts.txt: {name} needs {expected} here: {entry}"))?;
        values.push(text);
    }
    for (name, values) in &texts {
        if values.len() != LANGUAGES.len() {
            return Err(format!("texts.txt: {name} is missing in a language"));
        }
        for text in values {
            // The texts are formats for printf, anything else after % would print nonsense.
            if text.matches("%s").count() != values[0].matches("%s").count()
                || text.matches('%').count() != text.matches("%s").count()
                || text.starts_with('-')
                || text.replace("\\n", "").contains('\\')
            {
                return Err(format!("texts.txt: {name} has a wrong placeholder: {text}"));
            }
        }
    }
    Ok(texts)
}

fn text_function() -> Result<String, String> {
    let mut lines = vec![
        "find_text() {".to_owned(),
        "    case \"$LANG_CODE $1\" in".into(),
    ];
    for (name, values) in parse_texts(TEXTS)? {
        for (language, text) in LANGUAGES.iter().zip(values) {
            let text = text.replace('\'', r"'\''");
            lines.push(format!("        '{language} {name}') FORMAT='{text}' ;;"));
        }
    }
    lines.extend(["    esac".into(), "}".into()]);
    Ok(lines.join("\n"))
}

pub fn render(program: &Program, version: &str, release: &Release) -> Result<String, String> {
    let file = root().join(format!("assets/banner/{}.txt", program.id));
    let art = fs::read_to_string(&file).map_err(|error| format!("{}: {error}", file.display()))?;
    let (lines, width) = banner(&art);
    let texts = text_function()?;
    let script = [
        ("@TEXTS@", texts.as_str()),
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
        root().join("installer").display()
    );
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
    fn every_text_exists_with_all_its_values() {
        let texts = parse_texts(TEXTS).unwrap();
        // Every `$(t name "value")`. Names put together at run time are not covered.
        let mut used = 0;
        for call in TEMPLATE.split("$(t ").skip(1) {
            let name: String = call
                .chars()
                .take_while(|c| c.is_ascii_lowercase() || *c == '_')
                .collect();
            let (_, values) = texts
                .iter()
                .find(|(known, _)| *known == name)
                .unwrap_or_else(|| panic!("unknown text {name}"));
            let plain = call[name.len()..].starts_with(')') || call[name.len()..].starts_with(" |");
            assert_eq!(plain, !values[0].contains("%s"), "values of {name}");
            used += 1;
        }
        assert!(used > 150);
        // German stays in texts.txt.
        let left: Vec<&str> = TEMPLATE
            .lines()
            .filter(|line| line.contains(['ä', 'ö', 'ü', 'ß']))
            .collect();
        assert_eq!(left, Vec::<&str>::new());
    }

    #[test]
    fn incomplete_texts_are_refused() {
        assert!(parse_texts("a\n  de x\n  en x\n  zh x\n  es x\n").is_ok());
        for wrong in [
            "a\n  de x\n  en x\n  zh x\n",
            "a\n  de x\n  zh x\n  en x\n  es x\n",
            "a\n  de %s\n  en x\n  zh %s\n  es %s\n",
            "a\n  de 5%\n  en x\n  zh x\n  es x\n",
            "  de x\n",
        ] {
            assert!(parse_texts(wrong).is_err(), "{wrong}");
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
