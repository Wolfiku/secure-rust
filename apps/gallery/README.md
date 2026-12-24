# Secure Rust Gallery

Deine Bilder auf dem eigenen Server. Bilder, Titel, Alben und Vorschaubilder werden im Browser verschlüsselt, der Server speichert nur, was er selbst nicht lesen kann.

**Beta.** Niemand Unabhängiges hat die Verschlüsselung bisher geprüft. Verlass dich nicht allein darauf und behalte Kopien wichtiger Bilder.

## Was es kann

- JPEG, PNG, WebP, GIF, AVIF und HEIC hochladen, bis 100 MB pro Bild. Schon vorhandene Bilder erkennt es
- Standortdaten entfernt es vor dem Verschlüsseln, wenn du nichts anderes wählst
- Bilder nach Monaten, Favoriten, Alben und Suche. Die Suche läuft in deinem Browser
- Zuschneiden, drehen, Helligkeit und Kontrast. Das Original bleibt immer erhalten
- Export aller Bilder als ZIP-Datei mit Alben und Bearbeitungen, Import solcher Dateien
- Mehrere Benutzer, eingeladen über einen Link. Jeder sieht nur seine eigenen Bilder

HEIC kann nicht jeder Browser anzeigen. Solche Bilder werden trotzdem gespeichert, die Vorschau lässt sich später in Safari erzeugen.

## Voraussetzungen

- Debian oder Ubuntu mit systemd, x86_64 oder aarch64
- `curl` und `openssl`
- Für den Zugriff von anderen Geräten eine Adresse mit HTTPS, zum Beispiel über Caddy. Ohne HTTPS verschlüsselt der Browser nicht. Nur auf demselben Rechner geht es auch unter `http://localhost:8422`

## Installieren

```sh
curl -fsSL https://wolfikuproduction.de/srt/gallery/install.sh | sudo sh
```

Der Installer fragt am Anfang nach der Sprache: Deutsch, Englisch, Chinesisch oder Spanisch. Sie gilt für die ganze App, ihre Befehle und den Installer. Zum Ändern den Installer noch einmal starten und „Sprache ändern“ wählen.

Das Skript prüft zuerst dein System und zeigt, was es vorhat. Bis zu deiner Bestätigung ändert es nichts. Am Ende steht ein Einrichtungscode, mit dem du im Browser das erste Konto anlegst. Er gilt 30 Minuten, einen neuen gibt es mit `sudo srg code`.

Eintrag für Caddy:

```
gallery.example {
    reverse_proxy 127.0.0.1:8422
}
```

## Befehle

| Befehl                                 | Wirkung                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------- |
| `sudo srg status`                      | Läuft alles?                                                              |
| `sudo srg update`                      | Sichert, aktualisiert und kehrt bei einem Fehler zur alten Fassung zurück |
| `sudo srg backup`                      | Jetzt sichern                                                             |
| `sudo srg backup --dir /mnt/sicherung` | Künftig in diesen Ordner sichern                                          |
| `sudo srg restore DATEI`               | Sicherung zurückspielen                                                   |
| `sudo srg code`                        | Neuer Einrichtungscode, solange es kein Konto gibt                        |
| `sudo srg uninstall`                   | Entfernen. Die Daten bleiben, außer du entscheidest dich anders           |

## Sicherung

Jede Nacht um 3 Uhr entsteht eine Sicherung in `/var/lib/srg/backup`. Das hilft nicht, wenn die Festplatte ausfällt. Richte deshalb einen Ordner auf einem anderen Laufwerk ein. Die Sicherungen sind verschlüsselt und dürfen auf fremdem Speicher liegen. Kopiere immer den ganzen Ordner, denn mehrere Sicherungen teilen sich die Dateien unter `blobs`.

Hast du deinen Wiederherstellungsschlüssel oder dein Passwort geändert, öffnen die alten weiterhin die Sicherungen von davor.

## Passwort vergessen

Bei der Einrichtung bekommst du einen Wiederherstellungsschlüssel. Er ist der einzige Weg zurück, wenn das Passwort fehlt. **Ohne Passwort und ohne diesen Schlüssel sind deine Bilder verloren.** Auch wer den Server verwaltet, kann daran nichts ändern.

## Wovor es schützt

- Jemand stiehlt die Datenbank oder eine Sicherung: Bilder, Titel und Alben bleiben unlesbar.
- Wer den Server verwaltet, sieht Benutzernamen, Zeitpunkte, Anzahl und gerundete Größen, sonst nichts.
- Ein Gerät bleibt offen liegen: Nach einigen Minuten ohne Eingabe verschwinden die Schlüssel aus dem Speicher.

## Wovor es nicht schützt

- Wer den Server vollständig kontrolliert, kann veränderten Programmcode ausliefern und so an dein Passwort kommen. Das gilt für jede Web-App, die im Browser verschlüsselt.
- Schadsoftware und bösartige Erweiterungen in deinem Browser lesen mit.
- Ein schwaches Passwort lässt sich erraten, wenn jemand die Datenbank hat.
- Der Server kann alte Stände wieder ausliefern oder Bilder zurückhalten.
- Im Browser geöffnete Bilder sind im Arbeitsspeicher lesbar, bis die App gesperrt wird.

## Entwickeln

```sh
npm ci
node scripts/build-wasm.mjs
npx vite build apps/gallery
cargo run -p srg -- init --data .dev/gallery
cargo run -p srg -- code --data .dev/gallery
cargo run -p srg -- serve --data .dev/gallery
```

Danach `http://localhost:8422` öffnen. Die Lizenzen aller verwendeten Bibliotheken liegen im laufenden Programm unter `/licenses.txt`.
