# Secure Rust Files

Deine Dateien auf dem eigenen Server. Inhalte, Namen und Ordner werden im Browser verschlüsselt, der Server speichert nur, was er selbst nicht lesen kann.

**Beta.** Niemand Unabhängiges hat die Verschlüsselung bisher geprüft. Verlass dich nicht allein darauf und behalte Kopien wichtiger Dateien.

## Was es kann

- Dateien und ganze Ordner hochladen, auch durch Hineinziehen. Nach einer Unterbrechung geht es an derselben Stelle weiter, auch wenn das Fenster zu war
- Ordner anlegen, umbenennen, verschieben (auch durch Ziehen) und durchsuchen. Die Suche läuft in deinem Browser
- Vorschau für Bilder, PDF, Text, Markdown, Audio und Video
- Papierkorb, aus dem nach 30 Tagen endgültig gelöscht wird
- Frühere Versionen einer Datei, 30 Tage lang oder so lange, wie es die Verwaltung einstellt
- Export aller Ordner und Dateien als ZIP-Datei, Import solcher Dateien
- Mehrere Benutzer, eingeladen über einen Link. Jeder sieht nur seine eigenen Dateien

Große Dateien schreibt der Browser beim Herunterladen Stück für Stück auf die Festplatte. Safari kann das nicht zuverlässig und hält sie währenddessen selbst vor. Dort brauchen sehr große Dateien entsprechend viel Platz.

Papierkorb und frühere Versionen räumt dein Browser auf, denn der Server weiß nichts von ihnen. Beides geschieht also erst, wenn du Files das nächste Mal öffnest.

## Voraussetzungen

- Debian oder Ubuntu mit systemd, x86_64 oder aarch64
- `curl` und `openssl`
- Für den Zugriff von anderen Geräten eine Adresse mit HTTPS, zum Beispiel über Caddy. Ohne HTTPS verschlüsselt der Browser nicht. Nur auf demselben Rechner geht es auch unter `http://localhost:8424`

## Installieren

```sh
curl -fsSL https://wolfikuproduction.de/srt/files/install.sh | sudo sh
```

Der Installer fragt am Anfang nach der Sprache: Deutsch, Englisch, Chinesisch oder Spanisch. Sie gilt für die ganze App, ihre Befehle und den Installer. Zum Ändern den Installer noch einmal starten und „Sprache ändern“ wählen.

Das Skript prüft zuerst dein System und zeigt, was es vorhat. Bis zu deiner Bestätigung ändert es nichts. Am Ende steht ein Einrichtungscode, mit dem du im Browser das erste Konto anlegst. Er gilt 30 Minuten, einen neuen gibt es mit `sudo srf code`.

Eintrag für Caddy:

```
files.example {
    reverse_proxy 127.0.0.1:8424
}
```

## Befehle

| Befehl                                 | Wirkung                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------- |
| `sudo srf status`                      | Läuft alles?                                                              |
| `sudo srf update`                      | Sichert, aktualisiert und kehrt bei einem Fehler zur alten Fassung zurück |
| `sudo srf backup`                      | Jetzt sichern                                                             |
| `sudo srf backup --dir /mnt/sicherung` | Künftig in diesen Ordner sichern                                          |
| `sudo srf restore DATEI`               | Sicherung zurückspielen                                                   |
| `sudo srf code`                        | Neuer Einrichtungscode, solange es kein Konto gibt                        |
| `sudo srf uninstall`                   | Entfernen. Die Daten bleiben, außer du entscheidest dich anders           |

## Sicherung

Jede Nacht um 3 Uhr entsteht eine Sicherung in `/var/lib/srf/backup`. Das hilft nicht, wenn die Festplatte ausfällt. Richte deshalb einen Ordner auf einem anderen Laufwerk ein. Die Sicherungen sind verschlüsselt und dürfen auf fremdem Speicher liegen. Kopiere immer den ganzen Ordner, denn mehrere Sicherungen teilen sich die Dateien unter `blobs`.

Hast du deinen Wiederherstellungsschlüssel oder dein Passwort geändert, öffnen die alten weiterhin die Sicherungen von davor.

## Passwort vergessen

Bei der Einrichtung bekommst du einen Wiederherstellungsschlüssel. Er ist der einzige Weg zurück, wenn das Passwort fehlt. **Ohne Passwort und ohne diesen Schlüssel sind deine Dateien verloren.** Auch wer den Server verwaltet, kann daran nichts ändern.

## Wovor es schützt

- Jemand stiehlt die Datenbank oder eine Sicherung: Inhalte, Namen und Ordner bleiben unlesbar.
- Wer den Server verwaltet, sieht Benutzernamen, Zeitpunkte, Anzahl und gerundete Größen, sonst nichts.
- Ein Gerät bleibt offen liegen: Nach einigen Minuten ohne Eingabe verschwinden die Schlüssel aus dem Speicher.

## Wovor es nicht schützt

- Wer den Server vollständig kontrolliert, kann veränderten Programmcode ausliefern und so an dein Passwort kommen. Das gilt für jede Web-App, die im Browser verschlüsselt.
- Schadsoftware und bösartige Erweiterungen in deinem Browser lesen mit.
- Ein schwaches Passwort lässt sich erraten, wenn jemand die Datenbank hat.
- Der Server kann alte Stände wieder ausliefern oder Dateien zurückhalten.
- Im Browser geöffnete Dateien sind im Arbeitsspeicher lesbar, bis die App gesperrt wird.

## Entwickeln

```sh
npm ci
node scripts/build-wasm.mjs
npx vite build apps/files
cargo run -p srf -- init --data .dev/files
cargo run -p srf -- code --data .dev/files
cargo run -p srf -- serve --data .dev/files
```

Danach `http://localhost:8424` öffnen. Die Lizenzen aller verwendeten Bibliotheken liegen im laufenden Programm unter `/licenses.txt`.
