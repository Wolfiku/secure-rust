# Contributing

Bug reports and suggestions are welcome, in English or German. There are templates for bugs and ideas under “Issues”. For vulnerabilities, see [SECURITY.md](SECURITY.md).

## Before a larger change

Open an issue first and describe what you have in mind. Changes to the encryption or the data format always need to be agreed on, because existing data must stay readable. The [security model](docs/en/SECURITY-MODEL.md) is binding.

## Rules

- Shared code belongs in `crates/core` or `packages/`. Copy nothing between the apps.
- No home-made cryptography.
- The texts of the interface are in the code in German, using the informal “du”. The translations are in `packages/text/src`, those of the commands right next to them in the Rust code, and those of the installer in `installer/texts.txt`. A test reports missing ones. If you do not speak one of the languages, say so in the pull request. Identifiers and comments in the code are in English.
- Keys, passwords and plain text must never end up in logs, error messages or addresses.
- Every fixed bug comes with a test.

## Checks

```sh
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
npx tsc --noEmit
npx eslint .
npx prettier --check .
npx vitest run
```

The browser tests need the built apps and programs:

```sh
npx vite build apps/notes
npx vite build apps/gallery
npx vite build apps/share
npx vite build apps/files
npx vite build apps/tools
cargo build --workspace
PLAYWRIGHT_BROWSERS_PATH="$PWD/.tools/browsers" npx playwright install
npx playwright test -c tests/e2e
```

The installers have [instructions of their own](installer/test/README.md). Run them only in throwaway systems.

By contributing, you agree that your contribution is licensed under the [MIT licence](LICENSE).
