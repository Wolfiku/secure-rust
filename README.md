# Secure Rust

Notizen, Bilder, Links und Dateien auf dem eigenen Server. Der Browser verschlüsselt alles, bevor es ihn verlässt. Der Server speichert nur, was er selbst nicht lesen kann.

![Übersicht von Secure Rust Tools](docs/bilder/tools.png)

**Beta.** Niemand Unabhängiges hat die Verschlüsselung bisher geprüft. Verlass dich nicht allein darauf und behalte Kopien wichtiger Inhalte.

**Stand:** Version 0.1.0 ist noch nicht veröffentlicht. Die Befehle zum Installieren funktionieren erst danach.

## Die fünf Programme

| Programm                          | Wofür                                                  | Port |
| --------------------------------- | ------------------------------------------------------ | ---- |
| [Notes](apps/notes/README.md)     | Notizen in Markdown                                    | 8421 |
| [Gallery](apps/gallery/README.md) | Bilder und Alben                                       | 8422 |
| [Share](apps/share/README.md)     | Texte und Dateien über Links verschicken, die ablaufen | 8423 |
| [Files](apps/files/README.md)     | Dateien und Ordner                                     | 8424 |
| [Tools](apps/tools/README.md)     | Alle vier in einem Programm, mit einem Login           | 8420 |

Brauchst du nur eine App, nimm das einzelne Programm. Sonst nimm Tools. Eine vorhandene Einzelinstallation kann Tools später übernehmen.

|                                 |                                     |
| ------------------------------- | ----------------------------------- |
| ![Notes](docs/bilder/notes.png) | ![Gallery](docs/bilder/gallery.jpg) |
| ![Share](docs/bilder/share.png) | ![Files](docs/bilder/files.png)     |

## Installieren

Du brauchst Debian oder Ubuntu mit systemd auf x86_64 oder aarch64, dazu `curl` und `openssl`. Für den Zugriff von anderen Geräten braucht der Server eine Adresse mit HTTPS.

```sh
curl -fsSL https://wolfikuproduction.de/srt/install.sh | sudo sh
```

Der Installer fragt am Anfang nach der Sprache: Deutsch, Englisch, Chinesisch oder Spanisch. Sie gilt für die ganze App, ihre Befehle und den Installer. Später änderst du sie, indem du den Installer noch einmal startest und „Sprache ändern“ wählst.

Das Skript zeigt zuerst, was es vorhat. Bis zu deiner Bestätigung ändert es nichts. Die Programme sind signiert, ohne gültige Signatur wird nichts installiert. Die Befehle für die einzelnen Apps stehen in ihren READMEs.

Getestet sind die Installer auf Debian 12 und 13 sowie Ubuntu 24.04 und 26.04, jeweils x86_64. Für aarch64 werden Programme gebaut, dort aber noch nicht getestet.

## Wovor es schützt und wovor nicht

Wer die Datenbank oder eine Sicherung stiehlt, kann Inhalte und Namen nicht lesen. Wer den Server verwaltet, sieht Benutzernamen, Zeitpunkte, Anzahl und gerundete Größen.

Wer den Server vollständig kontrolliert, kann aber veränderten Programmcode ausliefern und so an dein Passwort kommen. Das gilt für jede Web-App, die im Browser verschlüsselt. Ohne Passwort und Wiederherstellungsschlüssel sind deine Inhalte verloren, zurücksetzen kann sie niemand.

Einzelheiten stehen in [docs/SICHERHEIT.md](docs/SICHERHEIT.md) und [docs/FORMAT.md](docs/FORMAT.md). Eine Schwachstelle gefunden? Bitte nicht öffentlich melden, sondern wie in [SECURITY.md](SECURITY.md) beschrieben.

## Entwickeln

Nötig sind Rust ab 1.95 mit dem Ziel `wasm32-unknown-unknown` und Node ab 22.13, dazu `wasm-bindgen` in genau der Version aus `Cargo.lock`: `cargo install wasm-bindgen-cli --version 0.2.130 --locked`.

```sh
npm ci
node scripts/build-wasm.mjs
npx vite build apps/tools
cargo run -p srt -- init --data .dev/tools
cargo run -p srt -- code --data .dev/tools
cargo run -p srt -- serve --data .dev/tools
```

Danach `http://localhost:8420` öffnen. Der Aufbau steht in [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md), der Stand der Tests in [docs/STATUS.md](docs/STATUS.md). Wie du mithelfen kannst, steht in [CONTRIBUTING.md](CONTRIBUTING.md).

## Lizenz

[MIT](LICENSE). Die Lizenzen der verwendeten Bibliotheken liegen im laufenden Programm unter `/licenses.txt`.
