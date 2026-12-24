# Mithelfen

Fehlerberichte und Vorschläge sind willkommen. Für Fehler und Ideen gibt es Vorlagen unter „Issues“, für Schwachstellen gilt [SECURITY.md](SECURITY.md).

## Vor einer größeren Änderung

Öffne zuerst ein Issue und beschreib, was du vorhast. Änderungen an der Verschlüsselung oder am Datenformat brauchen immer eine Absprache, denn vorhandene Daten müssen lesbar bleiben. [docs/SICHERHEIT.md](docs/SICHERHEIT.md) ist dabei verbindlich.

## Regeln

- Gemeinsames gehört in `crates/core` oder `packages/`, nichts zwischen den Apps kopieren.
- Keine selbst erfundene Kryptografie.
- Texte der Oberfläche stehen auf Deutsch mit Du-Anrede im Code. Die Übersetzungen liegen in `packages/text/src`, die der Befehle direkt daneben im Rust-Code, die des Installers in `installer/texts.txt`. Ein Test meldet, wenn eine fehlt. Bezeichner und Kommentare im Code auf Englisch.
- Schlüssel, Passwörter und Klartext dürfen nie in Logs, Fehlermeldungen oder Adressen landen.
- Zu jedem behobenen Fehler gehört ein Test.

## Prüfen

```sh
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
npx tsc --noEmit
npx eslint .
npx prettier --check .
npx vitest run
```

Wie die Browsertests laufen, steht am Ende von [docs/STATUS.md](docs/STATUS.md). Für die Installer gibt es eine eigene [Anleitung](installer/test/README.md). Sie gehören nur in Wegwerf-Systeme.

Mit deinem Beitrag stimmst du zu, dass er unter der [MIT-Lizenz](LICENSE) steht.
