# Installer

Alle fünf Programme bekommen einen Installer mit gleichem Ablauf. Es gibt eine Vorlage, daraus werden fünf Skripte erzeugt.

| Programm | Kürzel | Port | Datenordner | Befehl |
|---|---|---|---|---|
| Notes | `srn` | 8421 | `/var/lib/srn` | `curl -fsSL https://wolfikuproduction.de/srt/notes/install.sh \| sudo sh` |
| Gallery | `srg` | 8422 | `/var/lib/srg` | `curl -fsSL https://wolfikuproduction.de/srt/gallery/install.sh \| sudo sh` |
| Share | `srs` | 8423 | `/var/lib/srs` | `curl -fsSL https://wolfikuproduction.de/srt/share/install.sh \| sudo sh` |
| Files | `srf` | 8424 | `/var/lib/srf` | `curl -fsSL https://wolfikuproduction.de/srt/files/install.sh \| sudo sh` |
| Tools | `srt` | 8420 | `/var/lib/srt` | `curl -fsSL https://wolfikuproduction.de/srt/install.sh \| sudo sh` |

Aus dem Kürzel ergeben sich Programm (`/usr/local/bin/<kürzel>`), Dienst (`<kürzel>.service`) und Systembenutzer.

## Vorlage

Die Screens `designs/tools/Inst*.html` zeigen Ablauf und Texte. Für die einzelnen Apps gilt derselbe Ablauf mit anderem Namen und ohne den Schritt „Welche Apps“, also 1/3 bis 3/3. Die Banner liegen fertig in `assets/banner/`, die ersten 17 Spalten in Rostrot (256-Farben-Wert 166), der Rest hell.

## Anforderungen

- POSIX `sh`, geprüft mit `shellcheck`. Läuft mit `dash`.
- Den ganzen Ablauf in eine Funktion packen und erst in der letzten Zeile aufrufen. Bricht der Download ab, passiert dann nichts.
- Eingaben von `/dev/tty` lesen, weil die Standardeingabe das Skript selbst ist. Ohne Terminal nur mit `--yes` weiterarbeiten, sonst mit einer klaren Meldung enden.
- Farben nur in einem Terminal und wenn `NO_COLOR` nicht gesetzt ist. Bei schmalem Terminal unter 45 Spalten kein Banner. Status immer als Wort (`ok`, `belegt`, `Fehler`), nie nur als Farbe.
- Bis zur Bestätigung nichts verändern. Danach bei jedem Fehler alles in diesem Lauf Angelegte zurücknehmen, aber nie vorhandene Daten.
- Betriebssystem, Architektur, systemd, freier Speicher, Port und frühere Installation prüfen. Zielsysteme: aktuelle Debian- und Ubuntu-Versionen auf x86_64 und aarch64.
- Programme und Prüfsummen kommen aus den Releases auf GitHub, nicht von der Website.
- **Signatur:** `SHA256SUMS` mit Ed25519 signieren, der öffentliche Schlüssel steht im Skript. Prüfen, ob `openssl` auf allen Zielsystemen dafür reicht, sonst eine andere Lösung wählen und begründen. Eine Prüfsumme allein reicht nicht, weil sie von derselben Stelle kommt wie die Datei. Lässt sich die Signatur nicht prüfen, wird abgebrochen.
- Der private Schlüssel gehört nicht ins Repository. `scripts/release.sh` erwartet ihn als Datei außerhalb und erklärt, wie der Nutzer ihn anlegt.
- Einrichtungscode am Ende groß anzeigen, dazu den Eintrag für Caddy. Nur `curl` voraussetzen.
- Optionen: `--domain`, `--port`, `--data`, `--yes`, `--lang`, `--dry-run`, `--uninstall`, `--help`, bei Tools zusätzlich `--apps`.

## Sprachen

Die gewählte Sprache gilt für alles: Installer, Oberfläche samt Empfangsseite von Share, Befehle und Meldungen des Servers. Deutsch, Englisch, Chinesisch (vereinfacht) und Spanisch. Alle Texte des Installers stehen in `installer/texts.txt`, der Generator baut nur, wenn jeder Text in jeder Sprache da ist und dieselben Platzhalter hat.

- Mit Rückfragen kommt die Sprache als Erstes, vorgeschlagen wird die des Systems.
- Ohne Rückfragen gilt `--lang de|en|zh|es`, sonst die Sprache des Systems, sonst Englisch.
- Die Wahl steht danach als `SR_LANG` in `/etc/default/<kürzel>`. `update` und `uninstall` benutzen sie weiter, ohne zu fragen. `--lang` hat Vorrang.
- Der Dienst liest `SR_LANG` beim Start aus dieser Datei.
- Ändern: Installer noch einmal starten und „Sprache ändern“ wählen, oder mit `--yes --lang en`. Beides startet den Dienst neu, auch wenn schon die neueste Version installiert ist.
- Chinesische Zeichen brauchen ein Terminal mit passender Schrift. Über SSH ist das üblich, die reine Textkonsole direkt am Server zeigt sie nicht an.

## Erneut ausführen

Vorhandene Installation erkennen und aktualisieren, reparieren oder entfernen anbieten, bei Tools auch Apps ändern. Aktualisieren heißt: Sicherung, Download, Signatur, Dienst anhalten, Datei austauschen, starten, Antwort abwarten. Antwortet der Dienst nicht, zurück zur alten Fassung samt Datenbank aus der Sicherung.

`<kürzel> update` nutzt denselben Weg.

## Entfernen

Daten bleiben ohne ausdrückliche Wahl erhalten. Vollständiges Löschen nur, wenn der Nutzer `löschen` eintippt, auf Englisch und Chinesisch `delete`, auf Spanisch `borrar`. In den Entwürfen wird diese Eingabe nicht geprüft, im echten Skript schon. `--yes --uninstall` löscht nie Daten.

## systemd-Einheit

Mindestens `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp`, `PrivateDevices`, `ReadWritePaths` nur für den Datenordner, `CapabilityBoundingSet=` leer, `SystemCallFilter=@system-service`, `Restart=on-failure`. Mit `systemd-analyze security` prüfen.

## Tests

In Wegwerf-Umgebungen mit laufendem systemd, gegen einen lokalen Webserver statt der echten Adressen (Basisadresse per Umgebungsvariable überschreibbar):

1. Neuinstallation, mit Rückfragen und mit `--yes`
2. Port belegt
3. Falsche Signatur: nichts darf zurückbleiben
4. Abbruch mit Strg+C an jeder Stelle
5. Update mit Daten, danach Inhalte noch lesbar
6. Fehlgeschlagenes Update kehrt zurück
7. Entfernen mit und ohne Daten
8. Alle fünf Programme nebeneinander auf einem System

## Ergebnis für die Website

`dist/website/srt/` mit `install.sh`, `notes/install.sh`, `gallery/install.sh`, `share/install.sh` und `files/install.sh`. Der Nutzer legt sie neben die fertige Download-Seite. Die Seite selbst ist nicht Teil dieses Auftrags.
