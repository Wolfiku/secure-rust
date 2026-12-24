//! Command line of all programs. Everything a person reads here is German, like the interface.

use crate::{
    AppSpec, AppState, accounts, adopt, backup,
    config::{Config, valid_domain},
    settings,
    state::SHARED_MODULE,
    util::now,
    web,
};
use clap::{Arg, ArgMatches, Command, value_parser};
use std::{
    path::{Path, PathBuf},
    process::ExitCode,
};

type Outcome = Result<(), String>;

pub fn main(app: AppSpec) -> ExitCode {
    let matches = command(app).get_matches();
    match run(app, &matches) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("Fehler: {message}");
            ExitCode::FAILURE
        }
    }
}

fn command(app: AppSpec) -> Command {
    let sub = |name: &'static str, about: &'static str| Command::new(name).about(about);
    let command = Command::new(app.short)
        .about(format!("Secure Rust {}", app.name))
        .version(app.version)
        .subcommand_required(true)
        .arg_required_else_help(true)
        .disable_help_subcommand(true)
        .arg(
            Arg::new("data")
                .long("data")
                .value_name("ORDNER")
                .help("Datenordner, sonst der aus der Installation")
                .value_parser(value_parser!(PathBuf))
                .global(true),
        )
        .subcommand(sub("serve", "Dienst starten"))
        .subcommand(sub("status", "Läuft alles?"))
        .subcommand(sub("code", "Neuen Einrichtungscode anzeigen"))
        .subcommand(
            sub("backup", "Jetzt sichern").arg(
                Arg::new("dir")
                    .long("dir")
                    .value_name("ORDNER")
                    .help("Ab jetzt in diesen Ordner sichern")
                    .value_parser(value_parser!(PathBuf)),
            ),
        )
        .subcommand(
            sub("restore", "Sicherung zurückspielen").arg(
                Arg::new("file")
                    .value_name("DATEI")
                    .required(true)
                    .value_parser(value_parser!(PathBuf)),
            ),
        )
        .subcommand(sub("update", "Aktualisieren"))
        .subcommand(sub("uninstall", "Entfernen"))
        .subcommand(
            sub("init", "Datenordner anlegen, wird vom Installer benutzt")
                .hide(true)
                .arg(
                    Arg::new("port")
                        .long("port")
                        .value_parser(value_parser!(u16).range(1..)),
                )
                .arg(Arg::new("domain").long("domain").default_value(""))
                .arg(Arg::new("apps").long("apps").value_delimiter(',')),
        )
        .subcommand(
            sub("backup-dir", "Merkt sich den Sicherungsordner")
                .hide(true)
                .arg(
                    Arg::new("dir")
                        .required(true)
                        .value_parser(value_parser!(PathBuf)),
                ),
        );
    if app.modules.len() < 2 {
        return command;
    }
    command
        .subcommand(sub("apps", "Eingeschaltete Apps, wird vom Installer benutzt").hide(true))
        .subcommand(
            sub("adopt", "Daten einer einzelnen App übernehmen").arg(
                Arg::new("source")
                    .value_name("ORDNER")
                    .help("Ihr Datenordner, zum Beispiel /var/lib/srn")
                    .required(true)
                    .value_parser(value_parser!(PathBuf)),
            ),
        )
}

fn run(app: AppSpec, matches: &ArgMatches) -> Outcome {
    let data = data_dir(app, matches);
    let Some((name, args)) = matches.subcommand() else {
        return Err("Kein Befehl angegeben".into());
    };
    match name {
        "serve" => serve(app, &data),
        "init" => init(app, &data, args),
        "restore" => {
            let file: &PathBuf = args.get_one("file").ok_or("Datei fehlt")?;
            restore(app, &data, file)
        }
        "adopt" => {
            let source: &PathBuf = args.get_one("source").ok_or("Ordner fehlt")?;
            take_over(app, &data, source)
        }
        "update" => system::installer(app, "--update"),
        "uninstall" => system::installer(app, "--uninstall"),
        "backup" if args.contains_id("dir") => {
            let dir: &PathBuf = args.get_one("dir").ok_or("Ordner fehlt")?;
            system::allow_backup_dir(app, &data, dir)
        }
        _ => {
            // As root these commands would leave files behind that the service cannot change.
            if system::continue_as_owner(&data)? {
                return Ok(());
            }
            let state = open(app, &data)?;
            match name {
                "status" => status(&state),
                "code" => code(&state),
                "apps" => apps(&state),
                "backup" => run_backup(&state),
                "backup-dir" => {
                    let dir: &PathBuf = args.get_one("dir").ok_or("Ordner fehlt")?;
                    state
                        .db
                        .write(|tx| backup::set_directory(tx, dir))
                        .map_err(|_| "Der Ordner ließ sich nicht speichern.".into())
                }
                _ => Err("Unbekannter Befehl".into()),
            }
        }
    }
}

/// Order: option, environment, what the installer wrote down, default.
fn data_dir(app: AppSpec, matches: &ArgMatches) -> PathBuf {
    if let Some(dir) = matches.get_one::<PathBuf>("data") {
        return dir.clone();
    }
    if let Some(dir) = std::env::var_os("SR_DATA") {
        return dir.into();
    }
    std::fs::read_to_string(format!("/etc/default/{}", app.short))
        .ok()
        .and_then(|text| {
            text.lines()
                .find_map(|line| line.strip_prefix("SR_DATA=").map(PathBuf::from))
        })
        .unwrap_or_else(|| format!("/var/lib/{}", app.short).into())
}

fn open(app: AppSpec, data: &Path) -> Result<AppState, String> {
    AppState::open(app, Config::load(data)?)
}

fn serve(app: AppSpec, data: &Path) -> Outcome {
    tracing_subscriber::fmt()
        .with_target(false)
        .with_ansi(false)
        .with_max_level(tracing::Level::INFO)
        .init();
    let state = open(app, data)?;
    tokio::runtime::Runtime::new()
        .map_err(|error| error.to_string())?
        .block_on(web::serve(state))
}

fn init(app: AppSpec, data: &Path, args: &ArgMatches) -> Outcome {
    std::fs::create_dir_all(data).map_err(|error| error.to_string())?;
    let existing = data.join("config.toml").exists();
    let mut config = if existing {
        Config::load(data)?
    } else {
        Config::new(data, app.port, "")
    };
    if let Some(port) = args.get_one::<u16>("port") {
        config.port = *port;
    }
    if let Some(domain) = args.get_one::<String>("domain")
        && (!existing || !domain.is_empty())
    {
        if !domain.is_empty() && !valid_domain(domain) {
            return Err(
                "Die Adresse ist ungültig. Erwartet wird ein Name wie notes.example.".into(),
            );
        }
        config.domain = domain.to_lowercase();
    }
    config.save()?;
    let state = AppState::open(app, config)?;
    if let Some(apps) = args.get_many::<String>("apps") {
        let wanted: Vec<&str> = apps.map(String::as_str).collect();
        let known: Vec<&str> = app.modules.iter().map(|module| module.id).collect();
        if wanted.is_empty() || wanted.iter().any(|name| !known.contains(name)) {
            return Err(format!(
                "Unbekannte App. Möglich sind: {}",
                known.join(", ")
            ));
        }
        state
            .db
            .write(|tx| {
                let mut current = settings::load(tx)?;
                current.disabled_modules = known
                    .iter()
                    .filter(|name| !wanted.contains(name))
                    .map(|name| name.to_string())
                    .collect();
                settings::store(tx, &current)
            })
            .map_err(|_| "Die Auswahl ließ sich nicht speichern.")?;
    }
    Ok(())
}

fn apps(state: &AppState) -> Outcome {
    let disabled = state
        .db
        .write(|tx| Ok(settings::load(tx)?.disabled_modules))
        .map_err(|_| "Die Auswahl ist nicht lesbar.")?;
    let active: Vec<&str> = state
        .app
        .modules
        .iter()
        .map(|module| module.id)
        .filter(|id| !disabled.iter().any(|other| other == id))
        .collect();
    println!("{}", active.join(","));
    Ok(())
}

fn code(state: &AppState) -> Outcome {
    let code = state
        .db
        .write(|tx| {
            Ok(if accounts::setup_needed(tx)? {
                Some(accounts::create_setup_code(tx)?)
            } else {
                None
            })
        })
        .map_err(|_| "Der Code ließ sich nicht speichern.")?;
    let Some(code) = code else {
        return Err(
            "Es gibt schon ein Konto. Weitere Benutzer lädst du im Browser unter Verwaltung ein."
                .into(),
        );
    };
    println!("{code}");
    Ok(())
}

fn run_backup(state: &AppState) -> Outcome {
    let report = backup::run(state)?;
    println!(
        "Gesichert: {}, {}",
        report.file.display(),
        size(report.size)
    );
    Ok(())
}

fn restore(app: AppSpec, data: &Path, file: &Path) -> Outcome {
    let file = file
        .canonicalize()
        .map_err(|error| format!("{} ist nicht lesbar: {error}", file.display()))?;
    let _stopped = system::stop_service(app)?;
    std::fs::create_dir_all(data).map_err(|error| error.to_string())?;
    let owner = system::owner(data)?;
    let aside = backup::restore(data, &file)?;
    // Runs migrations now instead of at the next start.
    drop(open(app, data)?);
    system::give_to(data, owner)?;
    println!("Zurückgespielt: {}", file.display());
    if let Some(aside) = aside {
        println!("Der vorherige Stand liegt in {}", aside.display());
    }
    println!("Alle Geräte müssen sich neu anmelden.");
    Ok(())
}

fn take_over(app: AppSpec, data: &Path, source: &Path) -> Outcome {
    let theirs = system::owner(source)?;
    let _stopped = system::stop_service(app)?;
    let owner = system::owner(data)?;
    let result = adopt::adopt(app, data, source);
    // Whoever opens a database may leave files next to it that its service could not use.
    system::give_to(source, theirs)?;
    let adopted = result.and_then(|adopted| {
        // Runs migrations now instead of at the next start.
        open(app, data).map(|_| adopted)
    });
    system::give_to(data, owner)?;
    let adopted = adopted?;
    let accounts = match adopted.users {
        1 => "1 Konto".into(),
        n => format!("{n} Konten"),
    };
    println!("Übernommen: {accounts} aus {}", source.display());
    println!("Alle melden sich hier neu an, mit ihrem bisherigen Passwort.");
    println!(
        "Dort ist alles unverändert. Sieh erst in {} nach, ob nichts fehlt, und entferne dann das alte Programm. Was dort jetzt noch dazukommt, fehlt hier.",
        app.name
    );
    if let Some(aside) = adopted.aside {
        println!("Der leere Stand von vorher liegt in {}", aside.display());
    }
    Ok(())
}

fn status(state: &AppState) -> Outcome {
    let line = |label: &str, value: String| println!("{label:<18}{value}");
    let port = state.config.port;
    let running = system::answers(&format!("http://127.0.0.1:{port}/api/info"), Some(state));
    let (used, last, setup) = state
        .db
        .write(|tx| {
            let used: i64 = accounts::usage_by_module(tx, None)?
                .iter()
                .filter(|(module, _)| module != SHARED_MODULE)
                .map(|(_, size)| size)
                .sum();
            Ok((
                used,
                settings::get(tx, "last_backup")?,
                accounts::setup_needed(tx)?,
            ))
        })
        .map_err(|_| "Die Datenbank ist nicht lesbar.")?;
    let free = state
        .blobs
        .free_space()
        .map_err(|error| error.to_string())?;
    line("Version", state.app.version.into());
    line(
        "Dienst",
        if running { "läuft" } else { "antwortet nicht" }.into(),
    );
    if let Some(since) = system::running_since(state.app) {
        line("Läuft seit", since);
    }
    line("Port", port.to_string());
    line(
        "Daten",
        format!("{}, {}", state.config.data.display(), size(used)),
    );
    line("Freier Speicher", size(free as i64));
    line(
        "Letzte Sicherung",
        last.and_then(|text| text.split_once(' ').map(|(at, _)| at.to_owned()))
            .and_then(|at| at.parse::<i64>().ok())
            .map_or("noch keine".into(), ago),
    );
    if state.config.domain.is_empty() {
        line(
            "Adresse",
            format!("{}, nur auf diesem Rechner", state.config.public_url()),
        );
    } else {
        let url = state.config.public_url();
        let outside = system::answers(&format!("{url}/api/info"), None);
        line(
            "Adresse",
            format!(
                "{url}, {}",
                if outside {
                    "antwortet"
                } else {
                    "antwortet nicht"
                }
            ),
        );
    }
    if setup {
        println!(
            "\nNoch kein Konto. Einrichtungscode: sudo {} code",
            state.app.short
        );
    }
    if running {
        Ok(())
    } else {
        Err("Der Dienst antwortet nicht.".into())
    }
}

fn size(bytes: i64) -> String {
    let (value, unit) = match bytes {
        i64::MIN..1_000_000 => (bytes as f64 / 1e3, "KB"),
        1_000_000..1_000_000_000 => (bytes as f64 / 1e6, "MB"),
        _ => (bytes as f64 / 1e9, "GB"),
    };
    format!("{value:.1} {unit}").replace('.', ",")
}

fn ago(at: i64) -> String {
    let minutes = (now() - at) / 60_000;
    match minutes {
        i64::MIN..1 => "gerade eben".into(),
        1 => "vor 1 Minute".into(),
        2..60 => format!("vor {minutes} Minuten"),
        60..120 => "vor 1 Stunde".into(),
        120..2880 => format!("vor {} Stunden", minutes / 60),
        _ => format!("vor {} Tagen", minutes / 1440),
    }
}

#[cfg(unix)]
mod system {
    use super::{AppSpec, AppState, Outcome};
    use std::{
        io::Write,
        os::unix::{
            fs::{MetadataExt, chown, lchown},
            process::CommandExt,
        },
        path::Path,
        process::{Command, Stdio},
    };

    pub type Owner = (u32, u32);

    fn is_root() -> bool {
        std::fs::metadata("/proc/self").is_ok_and(|meta| meta.uid() == 0)
    }

    fn need_root() -> Outcome {
        if is_root() {
            Ok(())
        } else {
            Err("Dafür sind Rootrechte nötig, also mit sudo.".into())
        }
    }

    pub fn owner(path: &Path) -> Result<Owner, String> {
        let meta = std::fs::metadata(path)
            .map_err(|error| format!("{} ist nicht lesbar: {error}", path.display()))?;
        Ok((meta.uid(), meta.gid()))
    }

    /// Returns true if the command already ran in a child process with fewer rights.
    pub fn continue_as_owner(data: &Path) -> Result<bool, String> {
        let (uid, gid) = owner(data)?;
        if !is_root() || uid == 0 {
            return Ok(false);
        }
        let program = std::env::current_exe().map_err(|error| error.to_string())?;
        let status = Command::new(program)
            .args(std::env::args_os().skip(1))
            .env("SR_DATA", data)
            .current_dir("/")
            .uid(uid)
            .gid(gid)
            .status()
            .map_err(|error| error.to_string())?;
        if status.success() {
            Ok(true)
        } else {
            // The child has already said why.
            std::process::exit(status.code().unwrap_or(1))
        }
    }

    pub fn give_to(path: &Path, (uid, gid): Owner) -> Outcome {
        fn walk(path: &Path, uid: u32, gid: u32) -> std::io::Result<()> {
            lchown(path, Some(uid), Some(gid))?;
            if std::fs::symlink_metadata(path)?.is_dir() {
                for entry in std::fs::read_dir(path)? {
                    walk(&entry?.path(), uid, gid)?;
                }
            }
            Ok(())
        }
        walk(path, uid, gid).map_err(|error| error.to_string())
    }

    fn systemctl(args: &[&str]) -> bool {
        Command::new("systemctl")
            .args(args)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .is_ok_and(|status| status.success())
    }

    /// Starts the service again when dropped, also after an error.
    pub struct Stopped(Option<String>);

    impl Drop for Stopped {
        fn drop(&mut self) {
            if let Some(unit) = &self.0
                && !systemctl(&["start", unit])
            {
                eprintln!("Der Dienst {unit} startet nicht. Mehr dazu: journalctl -u {unit}");
            }
        }
    }

    pub fn stop_service(app: AppSpec) -> Result<Stopped, String> {
        let unit = format!("{}.service", app.short);
        if !systemctl(&["is-active", "--quiet", &unit]) {
            return Ok(Stopped(None));
        }
        need_root()?;
        if systemctl(&["stop", &unit]) {
            Ok(Stopped(Some(unit)))
        } else {
            Err(format!("{unit} lässt sich nicht anhalten."))
        }
    }

    pub fn running_since(app: AppSpec) -> Option<String> {
        let out = Command::new("systemctl")
            .args(["show", "--value", "-p", "ActiveEnterTimestamp"])
            .arg(format!("{}.service", app.short))
            .output()
            .ok()?;
        let text = String::from_utf8(out.stdout).ok()?.trim().to_owned();
        (!text.is_empty()).then_some(text)
    }

    /// Uses curl, which the installer requires anyway, instead of linking a TLS client.
    pub fn answers(url: &str, local: Option<&AppState>) -> bool {
        let mut command = Command::new("curl");
        command.args(["-fsS", "--max-time", "5", "-o", "/dev/null"]);
        if let Some(state) = local {
            command.args(["-H", &format!("Host: localhost:{}", state.config.port)]);
        }
        command
            .arg(url)
            .stderr(Stdio::null())
            .status()
            .is_ok_and(|status| status.success())
    }

    /// The script is embedded, so it was covered by the signature of this program.
    pub fn installer(app: AppSpec, option: &str) -> Outcome {
        need_root()?;
        let dir = std::env::temp_dir().join(format!("{}-{}", app.short, crate::util::Id::random()));
        std::fs::create_dir(&dir).map_err(|error| error.to_string())?;
        let script = dir.join("install.sh");
        let result = std::fs::File::create_new(&script)
            .and_then(|mut file| file.write_all(app.installer.as_bytes()))
            .and_then(|()| Command::new("sh").arg(&script).arg(option).status());
        let _ = std::fs::remove_dir_all(&dir);
        match result {
            Ok(status) if status.success() => Ok(()),
            Ok(status) => std::process::exit(status.code().unwrap_or(1)),
            Err(error) => Err(error.to_string()),
        }
    }

    /// systemd only lets the service write to its data folder. This adds one more.
    pub fn allow_backup_dir(app: AppSpec, data: &Path, dir: &Path) -> Outcome {
        need_root()?;
        let text = dir.to_str().ok_or("Der Pfad enthält ungültige Zeichen.")?;
        let plain = |c: char| c.is_alphanumeric() || "/._-".contains(c);
        if !dir.is_absolute() || !text.chars().all(plain) || text.contains("..") {
            return Err(
                "Bitte einen vollständigen Pfad ohne Leer- und Sonderzeichen angeben.".into(),
            );
        }
        if ["/home", "/root", "/run/user", "/tmp", "/var/tmp"]
            .iter()
            .any(|blocked| dir.starts_with(blocked))
        {
            return Err("Auf diesen Ordner hat der Dienst zum Schutz keinen Zugriff. Nimm zum Beispiel /mnt oder /srv.".into());
        }
        let (uid, gid) = owner(data)?;
        std::fs::create_dir_all(dir).map_err(|error| error.to_string())?;
        chown(dir, Some(uid), Some(gid)).map_err(|error| error.to_string())?;
        let unit = format!("{}.service", app.short);
        let folder = format!("/etc/systemd/system/{unit}.d");
        std::fs::create_dir_all(&folder)
            .and_then(|()| {
                // The minus keeps the service starting while an external disk is missing.
                let content = format!("[Service]\nReadWritePaths=-{text}\n");
                std::fs::write(format!("{folder}/backup.conf"), content)
            })
            .map_err(|error| error.to_string())?;
        let program = std::env::current_exe().map_err(|error| error.to_string())?;
        for args in [vec!["backup-dir", text], vec!["backup"]] {
            let status = Command::new(&program)
                .args(&args)
                .env("SR_DATA", data)
                .current_dir("/")
                .uid(uid)
                .gid(gid)
                .status()
                .map_err(|error| error.to_string())?;
            if !status.success() {
                return Err("Die Sicherung in diesen Ordner ist fehlgeschlagen.".into());
            }
        }
        if systemctl(&["daemon-reload"]) && systemctl(&["try-restart", &unit]) {
            Ok(())
        } else {
            Err(format!("{unit} lässt sich nicht neu starten."))
        }
    }
}

/// Development on Windows only needs the parts that do not touch the system.
#[cfg(not(unix))]
mod system {
    use super::{AppSpec, AppState, Outcome};
    use std::path::Path;

    pub type Owner = (u32, u32);

    pub struct Stopped;

    fn unsupported() -> Outcome {
        Err("Das geht nur unter Linux.".into())
    }

    pub fn owner(_: &Path) -> Result<Owner, String> {
        Ok((0, 0))
    }

    pub fn continue_as_owner(_: &Path) -> Result<bool, String> {
        Ok(false)
    }

    pub fn give_to(_: &Path, _: Owner) -> Outcome {
        Ok(())
    }

    pub fn stop_service(_: AppSpec) -> Result<Stopped, String> {
        Ok(Stopped)
    }

    pub fn running_since(_: AppSpec) -> Option<String> {
        None
    }

    pub fn answers(_: &str, _: Option<&AppState>) -> bool {
        false
    }

    pub fn installer(_: AppSpec, _: &str) -> Outcome {
        unsupported()
    }

    pub fn allow_backup_dir(_: AppSpec, _: &Path, _: &Path) -> Outcome {
        unsupported()
    }
}
