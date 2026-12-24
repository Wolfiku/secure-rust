use rust_embed::Embed;
use sr_core::{AppSpec, Asset, cli};
use std::process::ExitCode;

#[derive(Embed)]
#[folder = "dist"]
struct Web;

fn main() -> ExitCode {
    cli::main(AppSpec {
        name: "Notes",
        short: "srn",
        port: 8421,
        version: env!("CARGO_PKG_VERSION"),
        modules: &[sr_mod_notes::MODULE],
        assets: |name| Web::get(name).map(|file| Asset::new(name, file.data)),
        installer: include_str!(concat!(env!("OUT_DIR"), "/install.sh")),
        repository: env!("SR_REPOSITORY"),
    })
}
