//! Command line of all programs. What a person reads here is in the
//! language that was chosen in the installer.

use crate::{
    AppSpec, AppState, accounts, adopt, backup,
    config::{Config, valid_domain},
    language::{Language, choose, language, say},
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
    if let Some(chosen) = setting(app, "SR_LANG").and_then(|code| Language::from_code(&code)) {
        choose(chosen);
    }
    let matches = command(app).get_matches();
    match run(app, &matches) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!(
                "{}",
                say!(
                    "Fehler: {message}",
                    "Error: {message}",
                    "错误：{message}",
                    "Error: {message}"
                )
            );
            ExitCode::FAILURE
        }
    }
}

fn command(app: AppSpec) -> Command {
    let sub = |name: &'static str, about: String| Command::new(name).about(about);
    let (folder, archive) = match language() {
        Language::De => ("ORDNER", "DATEI"),
        Language::En => ("FOLDER", "FILE"),
        Language::Zh => ("文件夹", "文件"),
        Language::Es => ("CARPETA", "ARCHIVO"),
    };
    let command = Command::new(app.short)
        .about(format!("Secure Rust {}", app.name))
        .version(app.version)
        .subcommand_required(true)
        .arg_required_else_help(true)
        .disable_help_subcommand(true)
        .arg(
            Arg::new("data")
                .long("data")
                .value_name(folder)
                .help(say!(
                    "Datenordner, sonst der aus der Installation",
                    "Data folder, otherwise the one of the installation",
                    "数据文件夹，默认使用安装时设置的文件夹",
                    "Carpeta de datos, si no la de la instalación"
                ))
                .value_parser(value_parser!(PathBuf))
                .global(true),
        )
        .subcommand(sub(
            "serve",
            say!(
                "Dienst starten",
                "Start the service",
                "启动服务",
                "Iniciar el servicio"
            ),
        ))
        .subcommand(sub(
            "status",
            say!(
                "Läuft alles?",
                "Is everything running?",
                "查看运行状态",
                "¿Funciona todo?"
            ),
        ))
        .subcommand(sub(
            "code",
            say!(
                "Neuen Einrichtungscode anzeigen",
                "Show a new setup code",
                "显示新的设置代码",
                "Mostrar un nuevo código de configuración"
            ),
        ))
        .subcommand(
            sub(
                "backup",
                say!(
                    "Jetzt sichern",
                    "Back up now",
                    "立即备份",
                    "Hacer una copia ahora"
                ),
            )
            .arg(
                Arg::new("dir")
                    .long("dir")
                    .value_name(folder)
                    .help(say!(
                        "Ab jetzt in diesen Ordner sichern",
                        "Back up to this folder from now on",
                        "今后备份到此文件夹",
                        "Guardar las copias en esta carpeta a partir de ahora"
                    ))
                    .value_parser(value_parser!(PathBuf)),
            ),
        )
        .subcommand(
            sub(
                "restore",
                say!(
                    "Sicherung zurückspielen",
                    "Restore a backup",
                    "恢复备份",
                    "Restaurar una copia de seguridad"
                ),
            )
            .arg(
                Arg::new("file")
                    .value_name(archive)
                    .required(true)
                    .value_parser(value_parser!(PathBuf)),
            ),
        )
        .subcommand(sub(
            "update",
            say!("Aktualisieren", "Update", "更新", "Actualizar"),
        ))
        .subcommand(sub(
            "uninstall",
            say!("Entfernen", "Remove", "移除", "Desinstalar"),
        ))
        .subcommand(
            sub(
                "init",
                say!(
                    "Datenordner anlegen, wird vom Installer benutzt",
                    "Create the data folder, used by the installer",
                    "创建数据文件夹，由安装程序使用",
                    "Crear la carpeta de datos, lo usa el instalador"
                ),
            )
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
            sub(
                "backup-dir",
                say!(
                    "Merkt sich den Sicherungsordner",
                    "Remembers the backup folder",
                    "记录备份文件夹",
                    "Recuerda la carpeta de copias"
                ),
            )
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
        .subcommand(
            sub(
                "apps",
                say!(
                    "Eingeschaltete Apps, wird vom Installer benutzt",
                    "Enabled apps, used by the installer",
                    "已启用的应用，由安装程序使用",
                    "Apps activadas, lo usa el instalador"
                ),
            )
            .hide(true),
        )
        .subcommand(
            sub(
                "adopt",
                say!(
                    "Daten einer einzelnen App übernehmen",
                    "Take over the data of a single app",
                    "接管单个应用的数据",
                    "Incorporar los datos de una app individual"
                ),
            )
            .arg(
                Arg::new("source")
                    .value_name(folder)
                    .help(say!(
                        "Ihr Datenordner, zum Beispiel /var/lib/srn",
                        "Its data folder, for example /var/lib/srn",
                        "该应用的数据文件夹，例如 /var/lib/srn",
                        "Su carpeta de datos, por ejemplo /var/lib/srn"
                    ))
                    .required(true)
                    .value_parser(value_parser!(PathBuf)),
            ),
        )
}

fn run(app: AppSpec, matches: &ArgMatches) -> Outcome {
    let data = data_dir(app, matches);
    let Some((name, args)) = matches.subcommand() else {
        return Err(say!(
            "Kein Befehl angegeben",
            "No command given",
            "未指定命令",
            "No se ha indicado ningún comando"
        ));
    };
    match name {
        "serve" => serve(app, &data),
        "init" => init(app, &data, args),
        "restore" => {
            let file: &PathBuf = args.get_one("file").ok_or_else(|| {
                say!(
                    "Datei fehlt",
                    "File missing",
                    "缺少文件",
                    "Falta el archivo"
                )
            })?;
            restore(app, &data, file)
        }
        "adopt" => {
            let source: &PathBuf = args.get_one("source").ok_or_else(|| {
                say!(
                    "Ordner fehlt",
                    "Folder missing",
                    "缺少文件夹",
                    "Falta la carpeta"
                )
            })?;
            take_over(app, &data, source)
        }
        "update" => system::installer(app, "--update"),
        "uninstall" => system::installer(app, "--uninstall"),
        "backup" if args.contains_id("dir") => {
            let dir: &PathBuf = args.get_one("dir").ok_or_else(|| {
                say!(
                    "Ordner fehlt",
                    "Folder missing",
                    "缺少文件夹",
                    "Falta la carpeta"
                )
            })?;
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
                    let dir: &PathBuf = args.get_one("dir").ok_or_else(|| {
                        say!(
                            "Ordner fehlt",
                            "Folder missing",
                            "缺少文件夹",
                            "Falta la carpeta"
                        )
                    })?;
                    state
                        .db
                        .write(|tx| backup::set_directory(tx, dir))
                        .map_err(|_| {
                            say!(
                                "Der Ordner ließ sich nicht speichern.",
                                "The folder could not be saved.",
                                "无法保存文件夹。",
                                "No se ha podido guardar la carpeta."
                            )
                        })
                }
                _ => Err(say!(
                    "Unbekannter Befehl",
                    "Unknown command",
                    "未知命令",
                    "Comando desconocido"
                )),
            }
        }
    }
}

/// Order: option, environment, what the installer wrote down, default.
fn data_dir(app: AppSpec, matches: &ArgMatches) -> PathBuf {
    if let Some(dir) = matches.get_one::<PathBuf>("data") {
        return dir.clone();
    }
    setting(app, "SR_DATA")
        .unwrap_or_else(|| format!("/var/lib/{}", app.short))
        .into()
}

/// From the environment or from what the installer wrote down.
fn setting(app: AppSpec, name: &str) -> Option<String> {
    if let Ok(value) = std::env::var(name) {
        return Some(value);
    }
    let text = std::fs::read_to_string(format!("/etc/default/{}", app.short)).ok()?;
    text.lines()
        .find_map(|line| line.strip_prefix(name)?.strip_prefix('='))
        .map(str::to_owned)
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
            return Err(say!(
                "Die Adresse ist ungültig. Erwartet wird ein Name wie notes.example.",
                "The address is invalid. A name like notes.example is expected.",
                "地址无效。应为类似 notes.example 的名称。",
                "La dirección no es válida. Se espera un nombre como notes.example."
            ));
        }
        config.domain = domain.to_lowercase();
    }
    config.save()?;
    let state = AppState::open(app, config)?;
    if let Some(apps) = args.get_many::<String>("apps") {
        let wanted: Vec<&str> = apps.map(String::as_str).collect();
        let known: Vec<&str> = app.modules.iter().map(|module| module.id).collect();
        if wanted.is_empty() || wanted.iter().any(|name| !known.contains(name)) {
            let known = known.join(", ");
            return Err(say!(
                "Unbekannte App. Möglich sind: {known}",
                "Unknown app. Possible are: {known}",
                "未知应用。可选：{known}",
                "App desconocida. Posibles: {known}"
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
            .map_err(|_| {
                say!(
                    "Die Auswahl ließ sich nicht speichern.",
                    "The selection could not be saved.",
                    "无法保存选择。",
                    "No se ha podido guardar la selección."
                )
            })?;
    }
    Ok(())
}

fn apps(state: &AppState) -> Outcome {
    let disabled = state
        .db
        .write(|tx| Ok(settings::load(tx)?.disabled_modules))
        .map_err(|_| {
            say!(
                "Die Auswahl ist nicht lesbar.",
                "The selection cannot be read.",
                "无法读取选择。",
                "No se puede leer la selección."
            )
        })?;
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
        .map_err(|_| {
            say!(
                "Der Code ließ sich nicht speichern.",
                "The code could not be saved.",
                "无法保存代码。",
                "No se ha podido guardar el código."
            )
        })?;
    let Some(code) = code else {
        return Err(say!(
            "Es gibt schon ein Konto. Weitere Benutzer lädst du im Browser unter Verwaltung ein.",
            "There is an account already. You invite more users in the browser under Admin.",
            "已有账户。请在浏览器的“管理”中邀请其他用户。",
            "Ya hay una cuenta. Invita a más usuarios en el navegador, en Gestión."
        ));
    };
    println!("{code}");
    Ok(())
}

fn run_backup(state: &AppState) -> Outcome {
    let report = backup::run(state)?;
    let (file, size) = (report.file.display(), size(report.size));
    println!(
        "{}",
        say!(
            "Gesichert: {file}, {size}",
            "Backed up: {file}, {size}",
            "已备份：{file}，{size}",
            "Copia guardada: {file}, {size}"
        )
    );
    Ok(())
}

fn restore(app: AppSpec, data: &Path, file: &Path) -> Outcome {
    let file = file
        .canonicalize()
        .map_err(|error| unreadable(file, &error))?;
    let _stopped = system::stop_service(app)?;
    std::fs::create_dir_all(data).map_err(|error| error.to_string())?;
    let owner = system::owner(data)?;
    let aside = backup::restore(data, &file)?;
    // Runs migrations now instead of at the next start.
    drop(open(app, data)?);
    system::give_to(data, owner)?;
    let file = file.display();
    println!(
        "{}",
        say!(
            "Zurückgespielt: {file}",
            "Restored: {file}",
            "已恢复：{file}",
            "Restaurada: {file}"
        )
    );
    if let Some(aside) = aside {
        let aside = aside.display();
        println!(
            "{}",
            say!(
                "Der vorherige Stand liegt in {aside}",
                "The previous state is in {aside}",
                "之前的状态保存在 {aside}",
                "El estado anterior está en {aside}"
            )
        );
    }
    println!(
        "{}",
        say!(
            "Alle Geräte müssen sich neu anmelden.",
            "All devices have to sign in again.",
            "所有设备都需要重新登录。",
            "Hay que volver a iniciar sesión en todos los dispositivos."
        )
    );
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
        1 => say!("1 Konto", "1 account", "1 个账户", "1 cuenta"),
        n => say!("{n} Konten", "{n} accounts", "{n} 个账户", "{n} cuentas"),
    };
    let (source, name) = (source.display(), app.name);
    println!(
        "{}",
        say!(
            "Übernommen: {accounts} aus {source}",
            "Taken over: {accounts} from {source}",
            "已接管：{source} 中的 {accounts}",
            "Incorporado: {accounts} de {source}"
        )
    );
    println!(
        "{}",
        say!(
            "Alle melden sich hier neu an, mit ihrem bisherigen Passwort.",
            "Everyone signs in here again, with the same password as before.",
            "所有人都需要在这里用原来的密码重新登录。",
            "Todos inician sesión aquí de nuevo, con su contraseña de siempre."
        )
    );
    println!(
        "{}",
        say!(
            "Dort ist alles unverändert. Sieh erst in {name} nach, ob nichts fehlt, und entferne dann das alte Programm. Was dort jetzt noch dazukommt, fehlt hier.",
            "Everything there is unchanged. First check in {name} that nothing is missing, then remove the old program. Whatever is added there from now on is missing here.",
            "原来的数据没有改变。请先在 {name} 中确认没有遗漏，然后移除旧程序。之后在旧程序中新增的内容不会出现在这里。",
            "Allí no ha cambiado nada. Comprueba primero en {name} que no falta nada y desinstala después el programa antiguo. Lo que se añada allí a partir de ahora faltará aquí."
        )
    );
    if let Some(aside) = adopted.aside {
        let aside = aside.display();
        println!(
            "{}",
            say!(
                "Der leere Stand von vorher liegt in {aside}",
                "The empty state from before is in {aside}",
                "之前的空白状态保存在 {aside}",
                "El estado vacío de antes está en {aside}"
            )
        );
    }
    Ok(())
}

fn status(state: &AppState) -> Outcome {
    // Chinese characters are two columns wide.
    let line = |label: String, value: String| {
        let wide = label
            .chars()
            .filter(|c| !c.is_ascii() && *c > '\u{2e80}')
            .count();
        let gap = 20usize.saturating_sub(label.chars().count() + wide);
        println!("{label}{:gap$}{value}", "");
    };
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
        .map_err(|_| {
            say!(
                "Die Datenbank ist nicht lesbar.",
                "The database cannot be read.",
                "无法读取数据库。",
                "No se puede leer la base de datos."
            )
        })?;
    let free = state
        .blobs
        .free_space()
        .map_err(|error| error.to_string())?;
    line(
        say!("Version", "Version", "版本", "Versión"),
        state.app.version.into(),
    );
    line(
        say!("Dienst", "Service", "服务", "Servicio"),
        if running {
            say!("läuft", "running", "正在运行", "en marcha")
        } else {
            silent()
        },
    );
    if let Some(since) = system::running_since(state.app) {
        line(
            say!("Läuft seit", "Running since", "启动时间", "En marcha desde"),
            since,
        );
    }
    line(say!("Port", "Port", "端口", "Puerto"), port.to_string());
    line(
        say!("Daten", "Data", "数据", "Datos"),
        format!("{}, {}", state.config.data.display(), size(used)),
    );
    line(
        say!("Freier Speicher", "Free space", "可用空间", "Espacio libre"),
        size(free as i64),
    );
    line(
        say!(
            "Letzte Sicherung",
            "Last backup",
            "上次备份",
            "Última copia"
        ),
        last.and_then(|text| text.split_once(' ').map(|(at, _)| at.to_owned()))
            .and_then(|at| at.parse::<i64>().ok())
            .map_or_else(
                || say!("noch keine", "none yet", "尚无", "ninguna todavía"),
                ago,
            ),
    );
    let address = say!("Adresse", "Address", "地址", "Dirección");
    if state.config.domain.is_empty() {
        let url = state.config.public_url();
        line(
            address,
            say!(
                "{url}, nur auf diesem Rechner",
                "{url}, only on this computer",
                "{url}，仅限本机",
                "{url}, solo en este equipo"
            ),
        );
    } else {
        let url = state.config.public_url();
        let outside = system::answers(&format!("{url}/api/info"), None);
        let answer = if outside {
            say!("antwortet", "answers", "有响应", "responde")
        } else {
            silent()
        };
        line(address, format!("{url}, {answer}"));
    }
    if setup {
        let short = state.app.short;
        println!(
            "\n{}",
            say!(
                "Noch kein Konto. Einrichtungscode: sudo {short} code",
                "No account yet. Setup code: sudo {short} code",
                "还没有账户。获取设置代码：sudo {short} code",
                "Todavía no hay cuenta. Código de configuración: sudo {short} code"
            )
        );
    }
    if running {
        Ok(())
    } else {
        Err(say!(
            "Der Dienst antwortet nicht.",
            "The service does not answer.",
            "服务没有响应。",
            "El servicio no responde."
        ))
    }
}

fn silent() -> String {
    say!(
        "antwortet nicht",
        "does not answer",
        "没有响应",
        "no responde"
    )
}

fn unreadable(path: &Path, error: &std::io::Error) -> String {
    let path = path.display();
    say!(
        "{path} ist nicht lesbar: {error}",
        "{path} cannot be read: {error}",
        "无法读取 {path}：{error}",
        "No se puede leer {path}: {error}"
    )
}

fn size(bytes: i64) -> String {
    let (value, unit) = match bytes {
        i64::MIN..1_000_000 => (bytes as f64 / 1e3, "KB"),
        1_000_000..1_000_000_000 => (bytes as f64 / 1e6, "MB"),
        _ => (bytes as f64 / 1e9, "GB"),
    };
    let text = format!("{value:.1} {unit}");
    match language() {
        Language::De | Language::Es => text.replace('.', ","),
        Language::En | Language::Zh => text,
    }
}

fn ago(at: i64) -> String {
    let minutes = (now() - at) / 60_000;
    match minutes {
        i64::MIN..1 => say!("gerade eben", "just now", "刚刚", "ahora mismo"),
        1 => say!("vor 1 Minute", "1 minute ago", "1 分钟前", "hace 1 minuto"),
        2..60 => say!(
            "vor {minutes} Minuten",
            "{minutes} minutes ago",
            "{minutes} 分钟前",
            "hace {minutes} minutos"
        ),
        60..120 => say!("vor 1 Stunde", "1 hour ago", "1 小时前", "hace 1 hora"),
        120..2880 => {
            let hours = minutes / 60;
            say!(
                "vor {hours} Stunden",
                "{hours} hours ago",
                "{hours} 小时前",
                "hace {hours} horas"
            )
        }
        _ => {
            let days = minutes / 1440;
            say!(
                "vor {days} Tagen",
                "{days} days ago",
                "{days} 天前",
                "hace {days} días"
            )
        }
    }
}

#[cfg(unix)]
mod system {
    use super::{AppSpec, AppState, Outcome};
    use crate::language::say;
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
            Err(say!(
                "Dafür sind Rootrechte nötig, also mit sudo.",
                "This needs root rights, so use sudo.",
                "需要 root 权限，请使用 sudo。",
                "Se necesitan permisos de root, es decir, sudo."
            ))
        }
    }

    pub fn owner(path: &Path) -> Result<Owner, String> {
        let meta = std::fs::metadata(path).map_err(|error| super::unreadable(path, &error))?;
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
                eprintln!(
                    "{}",
                    say!(
                        "Der Dienst {unit} startet nicht. Mehr dazu: journalctl -u {unit}",
                        "The service {unit} does not start. More about it: journalctl -u {unit}",
                        "服务 {unit} 无法启动。详情：journalctl -u {unit}",
                        "El servicio {unit} no arranca. Más información: journalctl -u {unit}"
                    )
                );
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
            Err(say!(
                "{unit} lässt sich nicht anhalten.",
                "{unit} cannot be stopped.",
                "无法停止 {unit}。",
                "No se puede detener {unit}."
            ))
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
        let text = dir.to_str().ok_or_else(|| {
            say!(
                "Der Pfad enthält ungültige Zeichen.",
                "The path contains invalid characters.",
                "路径包含无效字符。",
                "La ruta contiene caracteres no válidos."
            )
        })?;
        let plain = |c: char| c.is_alphanumeric() || "/._-".contains(c);
        if !dir.is_absolute() || !text.chars().all(plain) || text.contains("..") {
            return Err(say!(
                "Bitte einen vollständigen Pfad ohne Leer- und Sonderzeichen angeben.",
                "Please give a full path without spaces and special characters.",
                "请提供不含空格和特殊字符的完整路径。",
                "Indica una ruta completa sin espacios ni caracteres especiales."
            ));
        }
        if ["/home", "/root", "/run/user", "/tmp", "/var/tmp"]
            .iter()
            .any(|blocked| dir.starts_with(blocked))
        {
            return Err(say!(
                "Auf diesen Ordner hat der Dienst zum Schutz keinen Zugriff. Nimm zum Beispiel /mnt oder /srv.",
                "For protection the service has no access to this folder. Use /mnt or /srv, for example.",
                "出于安全考虑，服务无权访问此文件夹。请使用例如 /mnt 或 /srv。",
                "Por seguridad, el servicio no tiene acceso a esta carpeta. Usa por ejemplo /mnt o /srv."
            ));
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
                return Err(say!(
                    "Die Sicherung in diesen Ordner ist fehlgeschlagen.",
                    "The backup to this folder failed.",
                    "备份到此文件夹失败。",
                    "La copia en esta carpeta ha fallado."
                ));
            }
        }
        if systemctl(&["daemon-reload"]) && systemctl(&["try-restart", &unit]) {
            Ok(())
        } else {
            Err(say!(
                "{unit} lässt sich nicht neu starten.",
                "{unit} cannot be restarted.",
                "无法重新启动 {unit}。",
                "No se puede reiniciar {unit}."
            ))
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
        Err(crate::language::say!(
            "Das geht nur unter Linux.",
            "This works only on Linux.",
            "仅适用于 Linux。",
            "Esto solo funciona en Linux."
        ))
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
