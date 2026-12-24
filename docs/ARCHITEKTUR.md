# Architektur

## Grundgedanke

Ein Repository, ein gemeinsamer Kern, fünf Programme. Jede App ist ein Modul. Das einzelne Programm startet den Kern mit einem Modul, Tools startet denselben Kern mit allen vier. So entsteht Tools am Ende durch Zusammensetzen und nicht durch Neubau.

```
crates/
  core/            Konten, Sitzungen, Einladungen, Verwaltung, Objektspeicher, Sicherung, CLI, Konfiguration
  mod-notes/       mod-gallery/  mod-share/  mod-files/
  kdf-wasm/        Argon2id für den Browser
  installer-gen/   erzeugt die fünf Installer aus einer Vorlage
apps/
  notes/  gallery/  share/  files/  tools/     je ein Programm: Rust-Startpunkt und Weboberfläche
packages/
  crypto/          gesamte Verschlüsselung im Browser, läuft in einem Worker
  ui/              Bausteine und Gestaltung
  text/            Übersetzungen, Datum und Zahlen in der gewählten Sprache
  client/          API-Aufrufe, Anmeldung, Sperren, Hochladewarteschlange
  view-notes/  view-gallery/  view-share/  view-files/   Ansichten, von App und Tools gemeinsam genutzt
installer/         Vorlage und Tests
tests/e2e/         Browsertests
designs/ screenshots/ assets/ docs/                      Vorlagen, bleiben unverändert
```

## Technik

- **Server:** Rust, stable. axum und tokio, SQLite im WAL-Modus. Ergebnis ist je App eine einzige, statisch gelinkte Datei für Linux auf x86_64 und aarch64, die Weboberfläche ist eingebettet.
- **Oberfläche:** TypeScript im strikten Modus, Preact, Vite. Preact passt, weil die Entwürfe schon mit Zustand und Neuzeichnen arbeiten. Kein CSS-Framework, sondern CSS-Dateien auf Basis von `assets/tokens.css`.
- **Verschlüsselung im Browser:** WebCrypto für alles außer Argon2id. Argon2id kommt aus der Rust-Crate `argon2`, als WebAssembly gebaut.
- **Tests:** `cargo test`, Vitest, Playwright. `cargo clippy -D warnings`, `cargo fmt`, `cargo deny` und `cargo audit` ohne Befund.

## Objektspeicher im Kern

Der Server kennt keine Notizen, Bilder oder Ordner. Er kennt nur Objekte. Notes, Gallery und Files brauchen deshalb kaum eigenen Servercode.

`objects`: `id` (zufällig, 128 Bit), `user_id`, `module`, `kind` (`content` oder `aux`), `rev`, `created_at`, `updated_at`, `size` (gerundet), `meta` (verschlüsselt, klein), `chunks` (Anzahl)

- `kind` gibt es nur, damit die Verwaltung Notizen, Bilder und Dateien zählen kann. Vorschaubilder, Verzeichnisse und alte Versionen sind `aux`.
- Kleine Inhalte liegen in `meta`, große als Blöcke zu 4 MiB im Dateisystem: `blobs/<erste zwei Zeichen>/<id>/<n>`.
- Schreiben nur mit der erwarteten `rev`. Stimmt sie nicht, antwortet der Server mit 409 und die Oberfläche löst den Konflikt.
- Hochladen: Objekt anlegen, Blöcke einzeln senden, abschließen. Vorhandene Blöcke lassen sich abfragen, damit unterbrochene Uploads weitergehen. Nicht abgeschlossene Objekte nach 48 Stunden löschen.
- Speichergrenze beim Anlegen und bei jedem Block prüfen, nicht erst am Ende.
- `GET /objects?module=…&since=…` liefert Änderungen für den Abgleich zwischen Geräten.

So nutzen die Apps den Speicher:

- **Notes:** ein Objekt pro Notiz, Titel und Text in `meta`.
- **Gallery:** Objekt mit Originalblöcken, dazu ein kleines und ein mittleres Vorschaubild als `aux`. Bearbeitungen als Werte speichern, nicht als neues Original. Alben sind eigene kleine Objekte mit Verweisen, ein Bild kann in mehreren liegen.
- **Files:** Dateien als Blöcke, der Verzeichnisbaum in verschlüsselten Verzeichnisobjekten, eines pro Ordner. Umbenennen und Verschieben ändert nur diese Objekte. Beim Verschieben sind zwei Ordner betroffen, also beide in einer Transaktion mit `rev`-Prüfung schreiben. Vier Arten von Objekten, unterschieden durch `type` in `meta`: `root` und `folder` mit den Einträgen eines Ordners, `trash` mit den gelöschten Einträgen samt Herkunft und Zeitpunkt, `file` mit den Blöcken einer Version. Ein Eintrag nennt Name und Versionen, neueste zuerst. Die Typen stehen in `packages/view-files/src/model.ts`.
- **Share:** braucht eigene Tabellen und Endpunkte, siehe `SICHERHEIT.md`.

## Datenordner und Übergang zu Tools

`/var/lib/<kürzel>/` enthält `config.toml`, `data.db`, `blobs/`, `backup/`. Aufbau und Datenformat sind in allen fünf Programmen gleich. Dadurch kann Tools den Ordner einer einzelnen App übernehmen: `sudo srt adopt /var/lib/srn`. Das geht für genau eine vorhandene Installation, weil jedes Konto seinen eigenen Schlüssel hat. Inhalte aus weiteren Installationen kommen über Export und Import im Browser dazu. Diesen Weg von Anfang an mitdenken und mit einem Test absichern.

Jedes Datenformat trägt eine Versionsnummer. Änderungen an der Datenbank laufen als Migration, davor legt das Programm eine Sicherung an.

## Kommandozeile

`serve`, `status`, `code`, `backup`, `restore <datei>`, `update`, `uninstall`, bei Tools zusätzlich `adopt <ordner>`.

`status` nennt Version, Laufzeit, Port, Speicher, letzte Sicherung und ob die Adresse von außen antwortet.

## Sprachen

Eine Installation hat eine Sprache: Deutsch, Englisch, Chinesisch (vereinfacht) oder Spanisch. Der Installer schreibt sie als `SR_LANG` in `/etc/default/<kürzel>`, der Server liest sie beim Start. Er trägt sie in `<html lang>` und ins Manifest ein, und die Oberfläche lädt danach ihre Texte.

- Im Quelltext der Oberfläche steht der deutsche Text: `t('Neue Notiz')`. Er ist zugleich der Schlüssel in `packages/text/src/{en,zh,es}.ts`. `packages/text/test` prüft, dass keine Übersetzung fehlt oder übrig ist.
- Im Server stehen alle vier Fassungen nebeneinander: `say!("de", "en", "zh", "es")`.
- Adressen wie `/notiz/` bleiben in jeder Sprache gleich, damit Lesezeichen eine Änderung überstehen.

## Entscheidungen, die schon gefallen sind

- systemd statt Docker. Docker kann später als weiteres Angebot dazukommen.
- Kein eingebauter Reverse Proxy. Der Dienst lauscht auf 127.0.0.1, HTTPS macht der Proxy des Nutzers.
- Lizenz: MIT, wie bei anderen Projekten von Wolfikuproduction. Der Nutzer kann das noch ändern.
