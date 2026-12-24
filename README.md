# Secure Rust

Notes, pictures, links and files on your own server. The browser encrypts everything before it leaves. The server only stores what it cannot read itself.

![Overview of Secure Rust Tools](docs/bilder/tools.png)

**Beta.** Nobody independent has reviewed the encryption yet. Do not rely on it alone, and keep copies of important contents.

**Status:** version 0.1.0 has not been released yet. The install commands only work after that.

## The five programs

| Program                           | What for                                 | Port |
| --------------------------------- | ---------------------------------------- | ---- |
| [Notes](apps/notes/README.md)     | Notes in Markdown                        | 8421 |
| [Gallery](apps/gallery/README.md) | Pictures and albums                      | 8422 |
| [Share](apps/share/README.md)     | Send text and files as links that expire | 8423 |
| [Files](apps/files/README.md)     | Files and folders                        | 8424 |
| [Tools](apps/tools/README.md)     | All four in one program, with one login  | 8420 |

If you only need one app, take the single program. Otherwise take Tools. It can take over an existing single installation later.

|                                 |                                     |
| ------------------------------- | ----------------------------------- |
| ![Notes](docs/bilder/notes.png) | ![Gallery](docs/bilder/gallery.jpg) |
| ![Share](docs/bilder/share.png) | ![Files](docs/bilder/files.png)     |

## Install

You need Debian or Ubuntu with systemd on x86_64 or aarch64, plus `curl` and `openssl`. To reach it from other devices, the server needs an address with HTTPS.

```sh
curl -fsSL https://wolfikuproduction.de/srt/install.sh | sudo sh
```

The installer first asks for the language: German, English, Chinese or Spanish. It applies to the whole app, its commands and the installer. To change it later, run the installer again and choose “Change language”.

The script first shows what it is going to do and changes nothing until you confirm. The programs are signed, and nothing is installed without a valid signature. The commands for the single apps are in their READMEs.

The installers are tested on Debian 12 and 13 and on Ubuntu 24.04 and 26.04, all x86_64. Programs for aarch64 are built but not tested there yet.

## What it protects against, and what it does not

Whoever steals the database or a backup cannot read contents or names. The person who runs the server sees user names, times, numbers of items and rounded sizes.

But whoever fully controls the server can deliver modified program code and get hold of your password that way. This is true of every web app that encrypts in the browser. Without your password and your recovery key your contents are lost. Nobody can reset them.

The details are in the [security model](docs/en/SECURITY-MODEL.md) and the [data format](docs/en/FORMAT.md). Found a vulnerability? Please do not report it in public, but as described in [SECURITY.md](SECURITY.md).

## Development

You need Rust 1.95 or newer with the target `wasm32-unknown-unknown` and Node 22.13 or newer, plus `wasm-bindgen` in exactly the version from `Cargo.lock`: `cargo install wasm-bindgen-cli --version 0.2.130 --locked`.

```sh
npm ci
node scripts/build-wasm.mjs
npx vite build apps/tools
cargo run -p srt -- init --data .dev/tools
cargo run -p srt -- code --data .dev/tools
cargo run -p srt -- serve --data .dev/tools
```

Then open `http://localhost:8420`. Without a chosen language the app is in German; set `SR_LANG=en` for English.

[CONTRIBUTING.md](CONTRIBUTING.md) explains how you can help. The internal notes in `docs/` are in German, among them the [architecture](docs/ARCHITEKTUR.md) and the [state of the tests](docs/STATUS.md).

## Licence

[MIT](LICENSE). The licences of the libraries are available in the running program under `/licenses.txt`.
