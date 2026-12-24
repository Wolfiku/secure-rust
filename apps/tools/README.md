# Secure Rust Tools

Notes, Gallery, Share und Files in einem Programm: ein Login, ein Schlüssel, eine Verwaltung, eine Sicherung. Inhalte und Namen werden im Browser verschlüsselt, der Server speichert nur, was er selbst nicht lesen kann.

**Beta.** Niemand Unabhängiges hat die Verschlüsselung bisher geprüft. Verlass dich nicht allein darauf und behalte Kopien wichtiger Inhalte.

## Was es kann

- Alle Funktionen der vier Apps: [Notes](../notes/README.md), [Gallery](../gallery/README.md), [Share](../share/README.md) und [Files](../files/README.md)
- Übersicht mit den zuletzt benutzten Inhalten, laufenden Uploads, aktiven Links und deinem Speicher
- Suche über die Titel in allen Apps. Sie läuft in deinem Browser
- Zwei Apps nebeneinander, auf dem Handy mit einem Umschalter
- Notizen, Bilder und Dateien direkt teilen. Geteilt wird immer eine Kopie
- Die Verwaltung legt fest, wer welche App benutzen darf, und kann Apps ganz ausschalten. Die Inhalte bleiben dabei erhalten
- Export aller Apps in einer ZIP-Datei, Import solcher Dateien und der Exporte aus den einzelnen Apps
- Mehrere Benutzer, eingeladen über einen Link. Jeder sieht nur seine eigenen Inhalte

## Voraussetzungen

- Debian oder Ubuntu mit systemd, x86_64 oder aarch64
- `curl` und `openssl`
- Für den Zugriff von anderen Geräten eine Adresse mit HTTPS, zum Beispiel über Caddy. Ohne HTTPS verschlüsselt der Browser nicht. Nur auf demselben Rechner geht es auch unter `http://localhost:8420`

## Installieren

```sh
curl -fsSL https://wolfikuproduction.de/srt/install.sh | sudo sh
```

Der Installer fragt am Anfang nach der Sprache: Deutsch, Englisch, Chinesisch oder Spanisch. Sie gilt für die ganze App, ihre Befehle und den Installer. Zum Ändern den Installer noch einmal starten und „Sprache ändern“ wählen.

Das Skript prüft zuerst dein System, fragt nach den Apps und zeigt, was es vorhat. Bis zu deiner Bestätigung ändert es nichts. Am Ende steht ein Einrichtungscode, mit dem du im Browser das erste Konto anlegst. Er gilt 30 Minuten, einen neuen gibt es mit `sudo srt code`.

Eintrag für Caddy:

```
tools.example {
    reverse_proxy 127.0.0.1:8420
}
```

## Befehle

| Befehl                                 | Wirkung                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------- |
| `sudo srt status`                      | Läuft alles?                                                              |
| `sudo srt update`                      | Sichert, aktualisiert und kehrt bei einem Fehler zur alten Fassung zurück |
| `sudo srt backup`                      | Jetzt sichern                                                             |
| `sudo srt backup --dir /mnt/sicherung` | Künftig in diesen Ordner sichern                                          |
| `sudo srt restore DATEI`               | Sicherung zurückspielen                                                   |
| `sudo srt code`                        | Neuer Einrichtungscode, solange es kein Konto gibt                        |
| `sudo srt uninstall`                   | Entfernen. Die Daten bleiben, außer du entscheidest dich anders           |

## Eine einzelne App übernehmen

Du benutzt schon Notes, Gallery, Share oder Files? Tools kann genau eine dieser Installationen übernehmen, solange es in Tools noch kein Konto gibt:

```sh
sudo srt adopt /var/lib/srn
```

Alle Konten und Inhalte sind danach auch in Tools. Jeder meldet sich dort mit seinem bisherigen Passwort neu an. Die alte Installation bleibt unverändert. Sieh erst nach, ob alles da ist, und entferne sie dann mit `sudo srn uninstall`. Was du dort inzwischen noch änderst, kommt nicht mehr mit.

Weitere Installationen lassen sich nicht dazunehmen, weil jedes Konto seinen eigenen Schlüssel hat. Exportiere ihre Inhalte im Browser und importiere sie in Tools unter „Konto“.

## Neue Versionen

Die Verwaltung kann unter „Apps“ einschalten, dass der Server einmal am Tag bei GitHub nach neuen Versionen fragt. Das ist die einzige Verbindung, die er von sich aus aufbaut, und sie ist zu Beginn aus. Installiert wird nie von selbst, sondern mit `sudo srt update`.

## Sicherung

Jede Nacht um 3 Uhr entsteht eine Sicherung in `/var/lib/srt/backup`. Das hilft nicht, wenn die Festplatte ausfällt. Richte deshalb einen Ordner auf einem anderen Laufwerk ein. Inhalte aus Share sind nicht dabei, nur die Liste der Links. Die Sicherungen sind verschlüsselt und dürfen auf fremdem Speicher liegen. Kopiere immer den ganzen Ordner, denn mehrere Sicherungen teilen sich die Dateien unter `blobs`.

Hast du deinen Wiederherstellungsschlüssel oder dein Passwort geändert, öffnen die alten weiterhin die Sicherungen von davor.

## Passwort vergessen

Bei der Einrichtung bekommst du einen Wiederherstellungsschlüssel. Er ist der einzige Weg zurück, wenn das Passwort fehlt. **Ohne Passwort und ohne diesen Schlüssel sind deine Inhalte verloren.** Auch wer den Server verwaltet, kann daran nichts ändern.

## Wovor es schützt

- Jemand stiehlt die Datenbank oder eine Sicherung: Inhalte und Namen bleiben unlesbar.
- Wer den Server verwaltet, sieht Benutzernamen, Zeitpunkte, Anzahl und gerundete Größen, sonst nichts.
- Ein Gerät bleibt offen liegen: Nach einigen Minuten ohne Eingabe verschwinden die Schlüssel aus dem Speicher.

## Wovor es nicht schützt

- Wer den Server vollständig kontrolliert, kann veränderten Programmcode ausliefern und so an dein Passwort kommen. Das gilt für jede Web-App, die im Browser verschlüsselt.
- Schadsoftware und bösartige Erweiterungen in deinem Browser lesen mit.
- Ein schwaches Passwort lässt sich erraten, wenn jemand die Datenbank hat.
- Der Server kann alte Stände wieder ausliefern oder Inhalte zurückhalten.
- Geöffnete Inhalte sind im Arbeitsspeicher lesbar, bis die App gesperrt wird.

## Entwickeln

```sh
npm ci
node scripts/build-wasm.mjs
npx vite build apps/tools
cargo run -p srt -- init --data .dev/tools
cargo run -p srt -- code --data .dev/tools
cargo run -p srt -- serve --data .dev/tools
```

Danach `http://localhost:8420` öffnen. Die Lizenzen aller verwendeten Bibliotheken liegen im laufenden Programm unter `/licenses.txt`.
