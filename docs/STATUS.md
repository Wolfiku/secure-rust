# Status

Nach jedem Schritt aktualisieren. Neue Sitzungen beginnen hier.

- [x] 0 Kern
- [x] 1 Notes
- [x] 2 Gallery
- [x] 3 Share
- [x] 4 Files
- [x] 5 Tools

Alle fünf Programme bestehen die Abnahme auf x86_64. Was sich hier nicht prüfen ließ, steht unter „Offen oder nicht geprüft“.

**Als Nächstes:** Repository auf GitHub anlegen und veröffentlichen, das macht der Nutzer. Schritte in `docs/VEROEFFENTLICHEN.md`.

## Abnahme Notes

| Punkt | Stand | Nachweis |
|---|---|---|
| Funktionen und Zustände | erfüllt | `tests/e2e/notes.spec.ts`, 16 Abläufe |
| Vergleich bei 1280 und 390, kein Querscrollen bei 320 | erfüllt | `tests/e2e/notes-tour.spec.ts`, Bilder mit `scripts/compare-shots.mjs notes` in `.dev/shots/notes/` |
| Formatierung, Linter, Tests | erfüllt | „Letzter Lauf“ |
| Kein Klartext in Datenbank, Blöcken, Sicherung, Logs | erfüllt | Test „nothing readable on the server“ |
| Zwei Benutzer getrennt | erfüllt | `crates/core/tests` |
| CSP, keine fremden Anfragen | erfüllt | Rundgang bricht bei jeder Konsolenmeldung und fremden Adresse ab |
| Tastatur, Barrierefreiheit | erfüllt, siehe unten | Test „with the keyboard alone“, axe auf jeder Seite ohne Befund |
| Sicherung auf leerem System | erfüllt | Test „backup opens on an empty system“ |
| Installer | erfüllt | „Installertests“ |
| README | erfüllt | `apps/notes/README.md` |

## Abnahme Gallery

| Punkt | Stand | Nachweis |
|---|---|---|
| Funktionen und Zustände | erfüllt | `tests/e2e/gallery.spec.ts`, 12 Abläufe |
| Vergleich bei 1280 und 390, kein Querscrollen bei 320 | erfüllt | `tests/e2e/gallery-tour.spec.ts`, Bilder mit `scripts/compare-shots.mjs gallery` |
| Formatierung, Linter, Tests | erfüllt | „Letzter Lauf“ |
| Kein Klartext in Datenbank, Blöcken, Sicherung, Logs | erfüllt | Test „nothing readable on the server“, auch für Standortdaten |
| Zwei Benutzer getrennt | erfüllt | `crates/core/tests` |
| CSP, keine fremden Anfragen | erfüllt | Rundgang |
| Tastatur, Barrierefreiheit | erfüllt | Test „with the keyboard alone“, axe auf jeder Seite |
| Sicherung auf leerem System | erfüllt | Test „backup opens on an empty system“ |
| Installer | erfüllt | „Installertests“ |
| README | erfüllt | `apps/gallery/README.md` |

## Abnahme Share

| Punkt | Stand | Nachweis |
|---|---|---|
| Funktionen und Zustände | erfüllt | `tests/e2e/share.spec.ts`, 9 Abläufe, `tests/e2e/share-access.spec.ts`, 2 Abläufe |
| Vergleich bei 1280 und 390, kein Querscrollen bei 320 | erfüllt | `tests/e2e/share-tour.spec.ts`, Bilder mit `scripts/compare-shots.mjs share` |
| Formatierung, Linter, Tests | erfüllt | „Letzter Lauf“ |
| Kein Klartext in Datenbank, Blöcken, Logs, Schlüssel nie beim Server | erfüllt | Test „a text opens once, the key never reaches the server“ |
| Inhalte nicht in der Sicherung | erfüllt | `crates/mod-share/tests`, „contents_stay_out_of_backups“ |
| Zwei Benutzer getrennt | erfüllt | `crates/mod-share/tests`, „nobody_manages_foreign_links“ |
| Nur eine von 16 gleichzeitigen Öffnungen gelingt | erfüllt | `crates/mod-share/tests` |
| CSP, keine fremden Anfragen | erfüllt | Rundgang, auch auf der Empfangsseite |
| Tastatur, Barrierefreiheit | erfüllt | Test „sending and receiving with the keyboard alone“, axe auf jeder Seite |
| Sicherung auf leerem System | erfüllt | Test „a backup brings back the list, but no contents“ |
| Installer | erfüllt | „Installertests“ |
| README | erfüllt | `apps/share/README.md` |

## Abnahme Files

| Punkt | Stand | Nachweis |
|---|---|---|
| Funktionen und Zustände | erfüllt | `tests/e2e/files.spec.ts`, 19 Abläufe |
| Vergleich bei 1280 und 390, kein Querscrollen bei 320 | erfüllt | `tests/e2e/files-tour.spec.ts`, Bilder mit `scripts/compare-shots.mjs files` |
| Formatierung, Linter, Tests | erfüllt | „Letzter Lauf“ |
| Kein Klartext in Datenbank, Blöcken, Sicherung, Logs | erfüllt | Test „nothing readable on the server“ |
| Zwei Benutzer getrennt | erfüllt | `crates/core/tests` |
| CSP, keine fremden Anfragen | erfüllt | Rundgang, dazu Test „nothing in a file is ever executed“ |
| Tastatur, Barrierefreiheit | erfüllt | Test „with the keyboard alone“, axe auf jeder Seite |
| Sicherung auf leerem System | erfüllt | Test „backup opens on an empty system“ |
| Installer | erfüllt | „Installertests“ |
| README | erfüllt | `apps/files/README.md` |

## Abnahme Tools

| Punkt | Stand | Nachweis |
|---|---|---|
| Funktionen und Zustände | erfüllt | `tests/e2e/tools.spec.ts`, 8 Abläufe |
| Alle Ansichten aus denselben Paketen | erfüllt | `apps/tools/src` bindet `packages/view-*` ein |
| `srt adopt` übernimmt eine Notes-Installation | erfüllt | `crates/core/tests/adopt.rs`, mit Anmeldung und Inhalten im Browser: `tests/installer/contents.spec.ts` |
| Nebeneinander, Sperren sperrt alles | erfüllt | `tests/e2e/tools.spec.ts` |
| Freigabe je Benutzer wirkt auf dem Server | erfüllt | Test „apps can be taken away from one person and from everybody“ |
| Vergleich bei 1280 und 390, kein Querscrollen bei 320 | erfüllt | `tests/e2e/tools-tour.spec.ts`, Bilder mit `scripts/compare-shots.mjs tools` |
| Formatierung, Linter, Tests | erfüllt | „Letzter Lauf“ |
| CSP, keine fremden Anfragen, Barrierefreiheit | erfüllt | Rundgang |
| Sicherung auf leerem System | erfüllt | `tests/e2e/tools-backup.spec.ts` |
| Installer | erfüllt | „Installertests“ |
| README | erfüllt | `apps/tools/README.md` |

## Sprachen

Die im Installer gewählte Sprache gilt für Installer, Oberfläche, Befehle und Servermeldungen: Deutsch, Englisch, Chinesisch, Spanisch.

| Punkt | Nachweis |
|---|---|
| Keine Übersetzung fehlt, Platzhalter stimmen | `packages/text/test`, `crates/installer-gen`, beim Server prüft der Compiler |
| Jede Seite jeder App bei 1280, 390 und 320 Pixeln, ohne Querscrollen, mit axe | Rundgänge mit `$env:SR_LANG='en'`, `zh` und `es` in Chromium. Bilder in `.dev/shots/<sprache>/` |
| Sprache später ändern: Konto, Inhalte, Links, Export und Offline-Seite bleiben brauchbar | `tests/e2e/language.spec.ts` in allen drei Browsern |
| Installer, Dienst und Befehle sprechen dieselbe Sprache, auch nach Änderung und Update | `languages`, `language_changed_later`, `language_without_questions` in `boxes.py` |

## Installertests

Am 2026-12-24 mit `installer/test/boxes.py` in Wegwerf-Containern mit systemd: Debian 12 und 13, Ubuntu 24.04 und 26.04, alle x86_64. 37 Abläufe, 37 bestanden. Danach `tests/installer/contents.spec.ts` im Browser: bestanden. Anleitung in `installer/test/README.md`.

| Test aus `INSTALLER.md` | Ablauf | Systeme |
|---|---|---|
| 1 Neuinstallation | `install_with_questions`, mit `--yes` in `all_five_side_by_side` | alle vier |
| 2 Port belegt | `port_in_use` | Debian 13, Ubuntu 26.04 |
| 3 Falsche Signatur | `wrong_signature`, danach ist das Dateisystem unverändert | alle vier |
| 4 Strg+C an jeder Stelle | `cancel_at_the_questions`, `cancel_while_installing` mit 24 Zeitpunkten, auch mit geschlossenem Terminal | Debian 13, die zweite auch Ubuntu 26.04 |
| 5 Update mit Daten | `update_and_repair`, Inhalte im Browser mit `tests/installer/contents.spec.ts` | Debian 13, Ubuntu 24.04. Browser: Debian 13 |
| 6 Fehlgeschlagenes Update | `failed_update_returns`, `interrupted_update_returns` | Debian 13, die erste auch Ubuntu 26.04 |
| 7 Entfernen | `removal` | alle vier |
| 8 Alle fünf nebeneinander | `all_five_side_by_side` | alle vier |

Dazu App-Auswahl von Tools, `--dry-run`, falsche Angaben, abgeschnittenes Skript, anderer Daten- und Sicherungsordner und `restore`. `systemd-analyze security` bewertet den Dienst mit 1,2 („OK“).

Die meisten Abläufe laufen mit Notes. Alle fünf Skripte entstehen aus derselben Vorlage, jedes Programm wurde installiert, aktualisiert, gesichert und entfernt.

Dabei gefunden und behoben:

- Strg+C beim Anlegen des Benutzers ließ Sperrdateien in `/etc` liegen
- Wurde das Terminal während der Installation geschlossen, unterblieb selten das Aufräumen, weil das zweite Signal das erste überholte. Einzeln nachgestellt: vorher 604 von 29.986 Versuchen, danach keiner
- Startete eine neue Version gar nicht, blieb `<kürzel>.old` in `/usr/local/bin` übrig

## Letzter Lauf

Am 2026-12-23 und 2026-12-24 auf Windows 11:

- `cargo test --workspace`: 69 bestanden. `cargo clippy -D warnings`, `cargo fmt --check`, `cargo deny check`, `cargo audit`, `npm audit`: ohne Befund
- `npx tsc --noEmit`, `npx eslint`, `npx prettier --check`: ohne Befund. `npx vitest run`: 108 bestanden
- Playwright, alle fünf Apps, auf Deutsch nach dem Einbau der Sprachen: Chromium 80 bestanden, Firefox 77 bestanden und 2 gescheitert, WebKit 75 bestanden und 3 gescheitert. 6 ausgelassen: der Ladetest und Abläufe, die ein Browser nicht kann
- Die 5 gescheiterten liefen gleichzeitig mit den Containertests auf einem überlasteten Rechner und brachen an Zeitgrenzen ab. Danach je dreimal in Firefox und WebKit wiederholt: 30 von 30 bestanden. Der ganze Lauf wurde nicht wiederholt
- Beim Ausprobieren gefunden und behoben: In Gallery wechselten die Bilder bei manchen Fensterhöhen ständig die Größe, weil der Scrollbalken kam und ging. Test „the pictures hold still in every size of the window“
- In WebKit gefunden und behoben: Eine Taste gleich nach dem Öffnen einer Seite ging manchmal verloren. 50 Wiederholungen bestanden
- Früher einmal in WebKit: In Share begann ein Download nicht („files arrive unchanged“). Seitdem nicht mehr aufgetreten, die Ursache ist nicht gefunden
- Dabei gefunden und behoben: Ein gerade hochgeladenes Bild konnte bis zu 30 Sekunden in der Liste fehlen, weil sich das Abrufen an eine schon laufende Anfrage hängte. Test in `packages/client/test/objects.test.ts`
- `scripts/release.mjs` mit einem Wegwerfschlüssel: Programme für x86_64 und aarch64 gebaut und signiert, ohne Pfade dieses Rechners
- `shellcheck` für alle fünf Installer: ohne Befund

## Offen oder nicht geprüft

- aarch64 wird gebaut, aber nicht ausgeführt. Dafür gibt es hier kein Gerät.
- Dauer von Argon2id auf einem älteren Handy und das Verhalten in Safari auf dem iPhone. Geprüft ist nur WebKit unter Windows.
- WebKit im Test überspringt Links mit der Tabulatortaste, wie Safari ohne die passende Einstellung. Links bekommen dort den Fokus im Test direkt.
- Gallery mit 5.000 Bildern: Der erste Lauf blieb nach 5 Minuten stehen, weil sich die App wie vorgesehen sperrte. Der Test stellt die Sperrzeit jetzt auf 60 Minuten. Mit 500 Bildern bestanden.
- Alle Apps auf einem echten Handy. Geprüft sind 390 und 320 Pixel Breite im Browser.
- Die Übersetzungen stammen von Claude. Chinesisch und Spanisch hat noch niemand gelesen, der die Sprache als Muttersprache spricht.
- Die ausführlichen Abläufe laufen auf Deutsch, in den anderen Sprachen laufen die Rundgänge in Chromium.
- HEIC-Vorschau in echtem Safari.
- Files: große Downloads in Safari und auf dem iPhone. Dort läuft der ganze Inhalt durch den Arbeitsspeicher.
- Files: Tonvorschau in WebKit. Die Testfassung unter Windows spielt keinen Ton ab.
- QR-Code: Aufbau im Browser geprüft, nicht mit einer Handykamera gelesen.

## Braucht den Nutzer

- Vor der ersten Veröffentlichung: Signaturschlüssel, Repository auf GitHub, Installer auf die Website. Schritte in `docs/VEROEFFENTLICHEN.md`

## Arbeiten auf diesem Rechner

- Node liegt in `.tools/node`: `$env:PATH="$PWD\.tools\node;$env:PATH"`
- Browsertests: je App `npx vite build apps/<app> --config apps/<app>/vite.config.ts` und `cargo build -p srn -p srg -p srs -p srf -p srt`, dann `npx playwright test -c tests/e2e --project=chromium` (ebenso `firefox`, `webkit`). Die Browser liegen in `.tools/browsers`
- Ladetest für Gallery, nur auf Wunsch: `$env:SR_PHOTOS=5000` und `gallery-load` in Chromium
- Der Debug-Server liest die Oberfläche aus `apps/<app>/dist`, ein neuer Vite-Build reicht also
