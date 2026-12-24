# Veröffentlichen

Diese Schritte macht der Nutzer. Kein Skript lädt etwas hoch.

## Einmal am Anfang

1. Schlüssel für die Signatur anlegen, außerhalb des Repositorys:

   ```sh
   scripts/release.sh --new-key /pfad/ausserhalb/release.key
   ```

   Unter Windows ohne `sh`: `node scripts/release.mjs --new-key D:\schluessel\release.key`

   Das schreibt auch den öffentlichen Teil nach `release/release.pub`. Diese Datei gehört ins Repository, der private Schlüssel nie. Bewahre ihn an zwei Orten auf. Geht er verloren, nehmen vorhandene Installationen keine Updates mehr an.

2. Repository auf GitHub anlegen und seinen Namen als `besitzer/name` in `release/repository` eintragen.

Fehlt eine der beiden Dateien, bricht der Installer ab, statt etwas ungeprüft zu laden.

3. Beim ersten Mal in `README.md` den Absatz „Status“ entfernen.

## Für jede Version

1. Version in `Cargo.toml` unter `[workspace.package]` erhöhen, `CHANGELOG.md` auf Englisch ergänzen und committen.
2. `scripts/release.sh --key /pfad/ausserhalb/release.key`
3. Auf GitHub eine Veröffentlichung mit dem Tag `v<Version>` anlegen und alle Dateien aus `dist/release/` anhängen, auch `SHA256SUMS` und `SHA256SUMS.sig`.
4. Den Inhalt von `dist/website/` auf die Website legen.

Alle Programme stehen in derselben Veröffentlichung und tragen dieselbe Version.
