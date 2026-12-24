# Secure Rust Share

Texte und Dateien verschicken, die nach dem Öffnen verschwinden. Der Inhalt wird im Browser verschlüsselt, und der Schlüssel steckt nur im Link, hinter dem `#`. Diesen Teil bekommt der Server nie.

**Beta.** Niemand Unabhängiges hat die Verschlüsselung bisher geprüft. Verlass dich nicht allein darauf.

## Was es kann

- Einen Text oder mehrere Dateien hinter einen Link legen, zusammen bis 500 MB. Die Grenze lässt sich in der Verwaltung ändern
- Der Link öffnet sich einmal, 5-mal oder beliebig oft und verfällt nach spätestens 1 Stunde bis 30 Tagen
- Zusätzlich ein Passwort. Ein falsches verbraucht den Link nicht
- Wer den Link bekommt, braucht kein Konto
- QR-Code für das Handy und eine Vorschau, die nicht als Öffnung zählt
- „Meine Links“ zeigt, wie oft geöffnet wurde. Dort löschst du Links auch vorzeitig
- Mehrere Benutzer, eingeladen über einen Link. Jeder sieht nur seine eigenen Links

Ist ein Link verbraucht, bleiben Dateien noch bis zu einer Stunde auf dem Server, damit ein laufender Download fertig wird. Schließt der Empfänger die Seite über „Schließen“, sind sie sofort weg. Texte verschwinden gleich nach dem Öffnen.

## Voraussetzungen

- Debian oder Ubuntu mit systemd, x86_64 oder aarch64
- `curl` und `openssl`
- Für den Zugriff von anderen Geräten eine Adresse mit HTTPS, zum Beispiel über Caddy. Ohne HTTPS verschlüsselt der Browser nicht, und niemand sonst kann deine Links öffnen. Nur auf demselben Rechner geht es auch unter `http://localhost:8423`

## Installieren

```sh
curl -fsSL https://wolfikuproduction.de/srt/share/install.sh | sudo sh
```

Der Installer fragt am Anfang nach der Sprache: Deutsch, Englisch, Chinesisch oder Spanisch. Sie gilt für die ganze App, ihre Befehle und den Installer. Zum Ändern den Installer noch einmal starten und „Sprache ändern“ wählen.

Das Skript prüft zuerst dein System und zeigt, was es vorhat. Bis zu deiner Bestätigung ändert es nichts. Am Ende steht ein Einrichtungscode, mit dem du im Browser das erste Konto anlegst. Er gilt 30 Minuten, einen neuen gibt es mit `sudo srs code`.

Eintrag für Caddy:

```
share.example {
    reverse_proxy 127.0.0.1:8423
}
```

## Befehle

| Befehl                                 | Wirkung                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------- |
| `sudo srs status`                      | Läuft alles?                                                              |
| `sudo srs update`                      | Sichert, aktualisiert und kehrt bei einem Fehler zur alten Fassung zurück |
| `sudo srs backup`                      | Jetzt sichern                                                             |
| `sudo srs backup --dir /mnt/sicherung` | Künftig in diesen Ordner sichern                                          |
| `sudo srs restore DATEI`               | Sicherung zurückspielen                                                   |
| `sudo srs code`                        | Neuer Einrichtungscode, solange es kein Konto gibt                        |
| `sudo srs uninstall`                   | Entfernen. Die Daten bleiben, außer du entscheidest dich anders           |

## Sicherung

Jede Nacht um 3 Uhr entsteht eine Sicherung in `/var/lib/srs/backup`. Darin stehen Konten und die verschlüsselten Namen deiner Links. **Die geteilten Inhalte werden absichtlich nicht gesichert**, sonst gäbe es sie nach dem Löschen noch. Nach dem Zurückspielen einer Sicherung sind deshalb alle Links ungültig.

Die Sicherungen dürfen auf fremdem Speicher liegen. Kopiere immer den ganzen Ordner.

## Passwort vergessen

Bei der Einrichtung bekommst du einen Wiederherstellungsschlüssel. Er ist der einzige Weg zurück, wenn das Passwort fehlt. Ohne beides kommst du nicht mehr an deine Liste. Links, die du schon verschickt hast, funktionieren weiter, bis sie verbraucht sind oder verfallen.

## Wovor es schützt

- Jemand stiehlt die Datenbank oder eine Sicherung: Inhalte, Dateinamen und die Namen deiner Links bleiben unlesbar.
- Wer den Server verwaltet, sieht Benutzernamen, Zeitpunkte, Anzahl der Öffnungen und ungefähre Größen, sonst nichts. Auch nicht, ob ein Link ein Passwort hat.
- Jemand liest eine alte Nachricht mit einem verbrauchten Link: Der Inhalt ist gelöscht.

## Wovor es nicht schützt

- **Wer den ganzen Link hat, kann ihn öffnen.** Liest jemand die Nachricht mit, in der du ihn verschickst, hilft nur ein Passwort auf einem anderen Weg.
- Wer den Inhalt geöffnet hat, kann ihn kopieren oder abfotografieren.
- Manche Nachrichtendienste rufen Links für eine Vorschau auf. Das verbraucht den Link nicht, denn geöffnet wird erst mit dem Knopf.
- Wer den Server vollständig kontrolliert, kann veränderten Programmcode ausliefern und so an Schlüssel kommen. Das gilt für jede Web-App, die im Browser verschlüsselt.
- Schadsoftware und bösartige Erweiterungen in deinem Browser lesen mit.

## Entwickeln

```sh
npm ci
node scripts/build-wasm.mjs
npx vite build apps/share
cargo run -p srs -- init --data .dev/share
cargo run -p srs -- code --data .dev/share
cargo run -p srs -- serve --data .dev/share
```

Danach `http://localhost:8423` öffnen. Die Lizenzen aller verwendeten Bibliotheken liegen im laufenden Programm unter `/licenses.txt`.
