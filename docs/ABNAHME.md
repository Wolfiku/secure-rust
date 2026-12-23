# Abnahme

Gilt für jede App. Ergebnis in `STATUS.md` eintragen, mit Befehl und Ausgabe in Kurzform.

- [ ] Alle Funktionen aus `PROJEKT.md` sind da, dazu alle Zustände aus `VERBESSERUNGEN.md`, die diese App betreffen
- [ ] Jeder Screen aus `SCREENS.md` bei 1280 und 390 Pixeln mit dem Bild verglichen, zusätzlich bei 320 Pixeln ohne seitliches Scrollen
- [ ] Formatierung, Linter, Rust-, TypeScript- und Browsertests laufen fehlerfrei. Browsertests in Chromium, Firefox und WebKit
- [ ] Nachweise aus `SICHERHEIT.md` erfüllt, vor allem: kein Klartext in Datenbank, Blöcken, Sicherung und Logs
- [ ] Zwei Benutzer können an keinem Endpunkt auf Daten des anderen zugreifen
- [ ] CSP ohne Ausnahmen für Inline-Code, keine Anfrage an fremde Server (im Browsertest geprüft)
- [ ] Mit Tastatur allein bedienbar, automatische Prüfung auf Barrierefreiheit ohne schwere Befunde
- [ ] Sicherung angelegt, auf leerem System zurückgespielt, Inhalte lesbar
- [ ] Installer besteht alle Tests aus `INSTALLER.md`
- [ ] README der App: Zweck, Installation, Update, Sicherung, Grenzen des Schutzes

Zusätzlich für Tools:

- [ ] Alle Ansichten der vier Apps sind enthalten und stammen aus denselben Paketen
- [ ] `srt adopt` übernimmt eine Notes-Installation, Anmeldung und Inhalte funktionieren weiter
- [ ] Zwei Apps nebeneinander, Sperren sperrt alles
- [ ] Freigabe je Benutzer wirkt auf dem Server, nicht nur in der Oberfläche
