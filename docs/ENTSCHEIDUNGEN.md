# Entscheidungen

| Datum | Entscheidung | Warum |
|---|---|---|
| 2026-12-23 | Eigene Schlüssel für `meta` und Blöcke, `meta` auf feste Größen aufgefüllt (vom Nutzer bestätigt) | Titel ändern ohne das Original neu zu verschlüsseln, Länge kleiner Inhalte bleibt verborgen |
| 2026-12-23 | Share bekommt einen verschlüsselten Kopf mit eigenem Vorschauschlüssel (vom Nutzer bestätigt) | Empfangsseite zeigt Art und Passwortfeld vor dem Öffnen, ohne dass der Server beides erfährt |
| 2026-12-23 | Sicherung: Datenbankstand je Sicherung, Blöcke in einem gemeinsamen Vorrat (vom Nutzer bestätigt) | Blöcke ändern sich nie, volle Kopien würden den Platz vervielfachen |
| 2026-12-23 | Fortsetzen eines Uploads nur bei gleicher SHA-256-Prüfsumme der ganzen Datei | Sonst könnte dieselbe Nonce zwei verschiedene Inhalte verschlüsseln |
| 2026-12-23 | Benutzer- und Objekt-IDs erzeugt der Browser, der Server lehnt doppelte ab | Sie stehen in der AAD und müssen vor dem Verschlüsseln feststehen |
| 2026-12-23 | Andere Sicherungsordner werden mit `sudo <kürzel> backup --dir <ordner>` freigeschaltet | systemd lässt den Dienst nur in den Datenordner schreiben, die Weboberfläche kann das nicht ändern |
| 2026-12-23 | „Importieren“ im Konto für eigene Exporte | Ohne Import kommt der Inhalt weiterer Installationen nicht zu Tools |
| 2026-12-23 | „Zur Verwaltung machen“ in der Benutzerliste | Sonst gibt es nie einen zweiten Administrator |
| 2026-12-23 | Cookie-Name enthält das Kürzel der App | Cookies gelten auf localhost für alle Ports, fünf Apps würden sich gegenseitig abmelden |
| 2026-12-23 | PDF-Vorschau mit pdf.js | Zeichnet auf eine Leinwand, die CSP braucht keine Ausnahme |
| 2026-12-23 | Gesperrtes Konto oder entzogene Share-App: Links öffnen nicht mehr | Eine Sperre soll vollständig wirken |
| 2026-12-23 | Bei belegtem Port schlägt der Installer Ports ab 8430 vor | 8421 bis 8424 gehören den anderen Apps der Reihe |
| 2026-12-23 | Rust-Prüfung der Testvektoren in `crates/format-vectors`, nicht im Server | Der Server entschlüsselt nie, er soll den Code dafür gar nicht enthalten |
| 2026-12-23 | Paket `packages/shell` für Zugang, Konto, Verwaltung und Rahmen | Diese Seiten sind in allen fünf Apps gleich und gehören nicht in eine einzelne Ansicht |
| 2026-12-23 | JSX übersetzt Vite selbst, ohne `@preact/preset-vite` | Das Paket zog sechs Abhängigkeiten mit bekannten Schwachstellen nach |
| 2026-12-23 | Kein `panic=abort` im Server | Ein Fehler in einer Anfrage darf nicht den ganzen Dienst beenden |
| 2026-12-23 | Knopf zum Anheften in der Formatleiste | Die Entwürfe zeigen angeheftete Notizen, aber keinen Weg dorthin |
| 2026-12-23 | Ungesichertes wird beim Sperren verschlüsselt im Speicher gehalten und nach dem Entsperren gesendet | Weder Klartext nach dem Sperren noch verlorene Eingaben |
| 2026-12-23 | Installer schreibt fortlaufend, ohne den Bildschirm zu löschen und ohne Prozentbalken | Der Verlauf bleibt lesbar, auch für Vorleseprogramme und in Protokollen |
| 2026-12-23 | Installer nimmt nie eine Version an, die älter ist als er selbst oder als die installierte | Alte Veröffentlichungen behalten eine gültige Signatur und ließen sich sonst als neu ausgeben |
| 2026-12-23 | Rückkehr nach fehlgeschlagenem Update über eine Kopie der Datenbank bei angehaltenem Dienst, zusätzlich zur Sicherung | Sie entspricht genau dem letzten Stand, die Sicherung entsteht schon vorher |
| 2026-12-23 | Nach dem Entfernen gehören behaltene Daten root | Die Nummer des gelöschten Benutzers könnte später jemand anderem gehören |
| 2026-12-23 | Installer verlangt `openssl` | Prüft Ed25519 ab Version 3. `ca-certificates` bringt es unter Debian und Ubuntu mit, ohne das `curl` kein HTTPS kann |
| 2026-12-23 | Installertests aller Apps gesammelt vor Tools, die nächste App beginnt schon vorher (vom Nutzer entschieden) | WSL2 braucht einen Neustart, der gerade andere Arbeiten unterbrechen würde |
