//! `sr-installer-gen ORDNER` writes all installers for the website.

use sr_installer_gen::{PROGRAMS, Release, render};
use std::{env, fs, path::PathBuf, process::ExitCode};

fn run() -> Result<(), String> {
    let mut args = env::args_os().skip(1);
    let target = PathBuf::from(args.next().ok_or("usage: sr-installer-gen FOLDER")?);
    let release = Release::load()?;
    if !release.complete() {
        return Err(
            "release/repository or release/release.pub is missing, see docs/VEROEFFENTLICHEN.md"
                .into(),
        );
    }
    for program in PROGRAMS {
        let folder = target.join(program.path);
        let script = render(program, env!("CARGO_PKG_VERSION"), &release)?;
        fs::create_dir_all(&folder)
            .and_then(|()| fs::write(folder.join("install.sh"), script))
            .map_err(|error| format!("{}: {error}", folder.display()))?;
        println!("{}", folder.join("install.sh").display());
    }
    Ok(())
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("{message}");
            ExitCode::FAILURE
        }
    }
}
