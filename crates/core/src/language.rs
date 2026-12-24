//! The language chosen in the installer. It applies to the commands and to the web interface.

use std::sync::OnceLock;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Language {
    De,
    En,
    Zh,
    Es,
}

static CHOSEN: OnceLock<Language> = OnceLock::new();

impl Language {
    pub fn from_code(code: &str) -> Option<Self> {
        match code {
            "de" => Some(Self::De),
            "en" => Some(Self::En),
            "zh" => Some(Self::Zh),
            "es" => Some(Self::Es),
            _ => None,
        }
    }

    pub fn code(self) -> &'static str {
        match self {
            Self::De => "de",
            Self::En => "en",
            Self::Zh => "zh",
            Self::Es => "es",
        }
    }
}

/// Only the first call counts, a running program does not change its language.
pub fn choose(language: Language) {
    let _ = CHOSEN.set(language);
}

pub fn language() -> Language {
    CHOSEN.get().copied().unwrap_or(Language::De)
}

/// The same text in German, English, Chinese and Spanish. The compiler checks that none is missing
/// and that all of them use existing values.
macro_rules! say {
    ($de:literal, $en:literal, $zh:literal, $es:literal $(,)?) => {
        match $crate::language::language() {
            $crate::language::Language::De => format!($de),
            $crate::language::Language::En => format!($en),
            $crate::language::Language::Zh => format!($zh),
            $crate::language::Language::Es => format!($es),
        }
    };
}
pub(crate) use say;

/// Files of the web interface are built in German. The page itself chooses its texts by this mark.
pub fn mark(name: &str, content: &[u8], language: Language) -> Option<Vec<u8>> {
    let code = language.code();
    let (from, to) = match name {
        "index.html" => (r#"<html lang="de""#, format!(r#"<html lang="{code}""#)),
        "manifest.webmanifest" => (r#""lang":"de""#, format!(r#""lang":"{code}""#)),
        // Browsers keep the page for times without a connection and have to fetch it again.
        "sw.js" => ("`program-", format!("`program-{code}-")),
        _ => return None,
    };
    let text = std::str::from_utf8(content).ok()?;
    Some(text.replacen(from, &to, 1).into_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes() {
        for code in ["de", "en", "zh", "es"] {
            assert_eq!(Language::from_code(code).map(Language::code), Some(code));
        }
        assert_eq!(Language::from_code("fr"), None);
        assert_eq!(Language::from_code(""), None);
    }

    #[test]
    fn marks_the_page() {
        let page = br#"<html lang="de"><p lang="de">"#;
        assert_eq!(
            mark("index.html", page, Language::Zh).unwrap(),
            br#"<html lang="zh"><p lang="de">"#
        );
        assert_eq!(
            mark("manifest.webmanifest", br#"{"lang":"de"}"#, Language::En).unwrap(),
            br#"{"lang":"en"}"#
        );
        let worker = include_bytes!("../../../packages/shell/src/sw.js");
        assert_ne!(
            mark("sw.js", worker, Language::En),
            mark("sw.js", worker, Language::Es)
        );
        assert_eq!(mark("assets/a.js", page, Language::En), None);
    }
}
