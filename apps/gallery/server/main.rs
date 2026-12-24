use rust_embed::Embed;
use sr_core::{AppSpec, Asset, cli};
use std::process::ExitCode;

#[derive(Embed)]
#[folder = "dist"]
struct Web;

fn main() -> ExitCode {
    cli::main(AppSpec {
        name: "Gallery",
        short: "srg",
        port: 8422,
        version: env!("CARGO_PKG_VERSION"),
        modules: &[sr_mod_gallery::MODULE],
        assets: |name| Web::get(name).map(|file| Asset::new(name, file.data)),
        installer: include_str!(concat!(env!("OUT_DIR"), "/install.sh")),
        repository: env!("SR_REPOSITORY"),
    })
}
