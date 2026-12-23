# Status

Nach jedem Schritt aktualisieren. Neue Sitzungen beginnen hier.

- [ ] 0 Kern: fertig bis auf die Installertests
- [ ] 1 Notes: Programm und Oberfläche fertig, Abnahme wartet auf die Installertests
- [ ] 2 Gallery
- [ ] 3 Share
- [ ] 4 Files
- [ ] 5 Tools

**Gerade in Arbeit:** Gallery.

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

## Letzter Lauf

Am 2026-12-23 auf Windows 11:

- `cargo test --workspace`: 47 bestanden. `cargo clippy -D warnings`, `cargo fmt --check`, `cargo deny check`, `cargo audit`, `npm audit`: ohne Befund
- `npx tsc --noEmit`, `npx eslint .`, `npx prettier --check .`: ohne Befund. `npx vitest run`: 37 bestanden
- Playwright: Chromium 16 von 16, Firefox 16 von 16, WebKit 15 bestanden und 1 ausgelassen
- `scripts/release.mjs` mit einem Wegwerfschlüssel: Programme für x86_64 und aarch64 gebaut und signiert, ohne Pfade dieses Rechners. Danach kamen noch zwei Korrekturen in `installer/template.sh` dazu, vor dem Containertest also neu bauen
- `installer/template.sh`: `shellcheck` und `dash -n` ohne Befund, nicht ausgeführt

## Offen oder nicht geprüft

- Installer: kein einziger der acht Tests ist gelaufen. Das Testskript dafür ist noch nicht geschrieben, es kommt nach `installer/`.
- Ob `openssl` auf allen Zielsystemen vorhanden ist und Ed25519 prüft, zeigt sich erst in den Containern.
- `update`, `uninstall`, `status` und `backup --dir` brauchen Linux mit systemd und sind noch nie gelaufen.
- aarch64 wird gebaut, aber nicht ausgeführt. Dafür gibt es hier kein Gerät.
- Dauer von Argon2id auf einem älteren Handy und das Verhalten in Safari auf dem iPhone. Geprüft ist nur WebKit unter Windows.
- WebKit im Test überspringt Links mit der Tabulatortaste, wie Safari ohne die passende Einstellung. Links bekommen dort den Fokus im Test direkt.
- Service Worker in WebKit: Der Testbrowser lehnt sie mit Testzertifikat ab, der Start ohne Verbindung ist nur in Chromium und Firefox geprüft.

## Braucht den Nutzer

- WSL2 einrichten: `wsl --install -d Debian` in einer PowerShell mit Administratorrechten, danach neu starten
- Vor der ersten Veröffentlichung: Signaturschlüssel, Repository auf GitHub, Installer auf die Website. Schritte in `docs/VEROEFFENTLICHEN.md`

## Arbeiten auf diesem Rechner

- Node liegt in `.tools/node`: `$env:PATH="$PWD\.tools\node;$env:PATH"`
- Browsertests: `npx vite build apps/notes`, `cargo build -p srn`, dann `npx playwright test -c tests/e2e --project=chromium` (ebenso `firefox`, `webkit`). Die Browser liegen in `.tools/browsers`
- Der Debug-Server liest die Oberfläche aus `apps/notes/dist`, ein neuer Vite-Build reicht also
