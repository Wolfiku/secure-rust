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
