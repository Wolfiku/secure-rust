# Status

Nach jedem Schritt aktualisieren. Neue Sitzungen beginnen hier.

- [ ] 0 Kern: fertig bis auf die Installertests
- [ ] 1 Notes: Programm und Oberfläche fertig, Abnahme wartet auf die Installertests
- [ ] 2 Gallery: Programm und Oberfläche fertig, Abnahme wartet auf die Installertests
- [ ] 3 Share: Programm und Oberfläche fertig, Abnahme wartet auf die Installertests
- [ ] 4 Files
- [ ] 5 Tools

**Als Nächstes:** Files.

**Verschoben:** Die Installertests für Notes, Gallery, Share und Files laufen gesammelt, bevor Tools beginnt. So hat es der Nutzer am 2026-12-23 entschieden. Bis dahin ist keine App abgenommen. Die Vorlage liegt in `installer/template.sh`, der Generator in `crates/installer-gen`.

**Vor Tools:** WSL2 einrichten, Testskript nach `installer/` schreiben, die acht Tests aus `INSTALLER.md` für jede App in Wegwerf-Containern mit systemd ausführen.

## Abnahme Notes

| Punkt | Stand | Nachweis |
|---|---|---|
| Funktionen und Zustände | erfüllt | `tests/e2e/notes.spec.ts`, 15 Abläufe |
| Vergleich bei 1280 und 390, kein Querscrollen bei 320 | erfüllt | `tests/e2e/notes-tour.spec.ts`, Bilder mit `scripts/compare-shots.mjs notes` in `.dev/shots/notes/` |
| Formatierung, Linter, Tests | erfüllt | „Letzter Lauf“ |
| Kein Klartext in Datenbank, Blöcken, Sicherung, Logs | erfüllt | Test „nothing readable on the server“ |
| Zwei Benutzer getrennt | erfüllt | `crates/core/tests` |
| CSP, keine fremden Anfragen | erfüllt | Rundgang bricht bei jeder Konsolenmeldung und fremden Adresse ab |
| Tastatur, Barrierefreiheit | erfüllt, siehe unten | Test „with the keyboard alone“, axe auf jeder Seite ohne Befund |
| Sicherung auf leerem System | erfüllt | Test „backup opens on an empty system“ |
| Installer | **offen** | braucht WSL2 |
| README | erfüllt | `apps/notes/README.md` |

## Abnahme Gallery

| Punkt | Stand | Nachweis |
|---|---|---|
| Funktionen und Zustände | erfüllt | `tests/e2e/gallery.spec.ts`, 10 Abläufe |
| Vergleich bei 1280 und 390, kein Querscrollen bei 320 | erfüllt | `tests/e2e/gallery-tour.spec.ts`, Bilder mit `scripts/compare-shots.mjs gallery` |
| Formatierung, Linter, Tests | erfüllt | „Letzter Lauf“ |
| Kein Klartext in Datenbank, Blöcken, Sicherung, Logs | erfüllt | Test „nothing readable on the server“, auch für Standortdaten |
| Zwei Benutzer getrennt | erfüllt | `crates/core/tests` |
| CSP, keine fremden Anfragen | erfüllt | Rundgang |
| Tastatur, Barrierefreiheit | erfüllt | Test „with the keyboard alone“, axe auf jeder Seite |
| Sicherung auf leerem System | erfüllt | Test „backup opens on an empty system“ |
| Installer | **offen** | braucht WSL2 |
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
| Installer | **offen** | braucht WSL2 |
| README | erfüllt | `apps/share/README.md` |

## Letzter Lauf

Am 2026-12-23 auf Windows 11:

- `cargo test --workspace`: 57 bestanden. `cargo clippy -D warnings`, `cargo fmt --check`, `cargo deny check`, `cargo audit`, `npm audit`: ohne Befund
- `npx tsc --noEmit`, `npx eslint .`, `npx prettier --check .`: ohne Befund. `npx vitest run`: 70 bestanden
- Playwright für Notes, Gallery und Share in Chromium, Firefox und WebKit: 125 bestanden, 3 ausgelassen (Ladetest), 1 gescheitert. Der eine lag am Zwischenserver im Test. Nach der Korrektur lief Gallery in WebKit durch, der Ablauf mit Export und Import 40-mal hintereinander
- `scripts/release.mjs` mit einem Wegwerfschlüssel: Programme für x86_64 und aarch64 gebaut und signiert, ohne Pfade dieses Rechners. Danach kamen noch zwei Korrekturen in `installer/template.sh` dazu, vor dem Containertest also neu bauen
- `installer/template.sh`: `shellcheck` und `dash -n` ohne Befund, nicht ausgeführt

## Offen oder nicht geprüft

- Installer: kein einziger der acht Tests ist gelaufen. Das Testskript dafür ist noch nicht geschrieben, es kommt nach `installer/`.
- Ob `openssl` auf allen Zielsystemen vorhanden ist und Ed25519 prüft, zeigt sich erst in den Containern.
- `update`, `uninstall`, `status` und `backup --dir` brauchen Linux mit systemd und sind noch nie gelaufen.
- aarch64 wird gebaut, aber nicht ausgeführt. Dafür gibt es hier kein Gerät.
- Dauer von Argon2id auf einem älteren Handy und das Verhalten in Safari auf dem iPhone. Geprüft ist nur WebKit unter Windows.
- WebKit im Test überspringt Links mit der Tabulatortaste, wie Safari ohne die passende Einstellung. Links bekommen dort den Fokus im Test direkt.
- Gallery mit 5.000 Bildern: Der erste Lauf blieb nach 5 Minuten stehen, weil sich die App wie vorgesehen sperrte. Der Test stellt die Sperrzeit jetzt auf 60 Minuten. Mit 500 Bildern bestanden.
- HEIC-Vorschau in echtem Safari.
- QR-Code: Aufbau im Browser geprüft, nicht mit einer Handykamera gelesen.

## Braucht den Nutzer

- WSL2 einrichten: `wsl --install -d Debian` in einer PowerShell mit Administratorrechten, danach neu starten
- Vor der ersten Veröffentlichung: Signaturschlüssel, Repository auf GitHub, Installer auf die Website. Schritte in `docs/VEROEFFENTLICHEN.md`

## Arbeiten auf diesem Rechner

- Node liegt in `.tools/node`: `$env:PATH="$PWD\.tools\node;$env:PATH"`
- Browsertests: je App `npx vite build apps/<app> --config apps/<app>/vite.config.ts` und `cargo build -p srn -p srg -p srs`, dann `npx playwright test -c tests/e2e --project=chromium` (ebenso `firefox`, `webkit`). Die Browser liegen in `.tools/browsers`
- Ladetest für Gallery, nur auf Wunsch: `$env:SR_PHOTOS=5000` und `gallery-load` in Chromium
- Der Debug-Server liest die Oberfläche aus `apps/<app>/dist`, ein neuer Vite-Build reicht also
