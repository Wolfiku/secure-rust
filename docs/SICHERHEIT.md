# Sicherheitsmodell

Verbindlich für alle Apps. Änderungen hier nur mit Zustimmung des Nutzers.

## Wovor es schützt

| Fall | Schutz |
|---|---|
| Jemand stiehlt Datenbank, Dateien oder Sicherungen | Inhalte, Titel, Namen, Ordner, Alben und Vorschaubilder bleiben unlesbar |
| Der Administrator ist neugierig | Er sieht Benutzernamen, Zeitpunkte, Anzahl und gerundete Größen, sonst nichts |
| Jemand errät Passwörter | Argon2id und Bremse bei Fehlversuchen |
| Ein Gerät bleibt offen liegen | Automatisches Sperren löscht die Schlüssel aus dem Speicher |

## Wovor es nicht schützt

Das muss ehrlich in der README stehen, nicht nur hier:

- Wer den Server vollständig kontrolliert, kann beim nächsten Laden veränderten Programmcode ausliefern und so an Passwörter kommen. Das gilt für jede verschlüsselnde Web-App.
- Schadsoftware oder bösartige Erweiterungen im Browser des Nutzers.
- Schwache Passwörter bei gestohlener Datenbank.
- Der Server kann alte Stände wieder ausliefern oder Objekte zurückhalten.

## Schlüssel

```
Passwort + Salz --Argon2id--> Stammschlüssel --HKDF--> Anmeldeschlüssel  (geht an den Server)
                                             --HKDF--> Hüllschlüssel     (bleibt im Browser)

Kontoschlüssel: 256 Bit Zufall, einmal bei der Einrichtung erzeugt
  verpackt mit dem Hüllschlüssel
  verpackt mit einem Schlüssel aus dem Wiederherstellungsschlüssel

Kontoschlüssel --HKDF "secure-rust/v1/notes"--> App-Schlüssel (ebenso gallery, share, files, tools)
App-Schlüssel verpackt je Objekt einen eigenen Zufallsschlüssel
```

- **Argon2id:** Start mit 64 MiB, 3 Durchläufen, Parallelität 1. Die Werte stehen je Konto in der Datenbank, damit sie später steigen können. Auf einem älteren Handy messen. Der Client weist Werte unter diesem Minimum ab, damit ein manipulierter Server sie nicht senken kann.
- **Salz:** 16 Byte Zufall je Konto. Fragt jemand nach einem unbekannten Benutzernamen, liefert der Server ein gleichbleibendes, aus einem Servergeheimnis abgeleitetes Salz. So verrät er nicht, wer ein Konto hat.
- **Anmeldeschlüssel:** Der Server speichert nur dessen SHA-256-Hash und vergleicht in konstanter Zeit. Das Passwort selbst verlässt den Browser nie.
- **Passwort ändern:** Kontoschlüssel neu verpacken, Inhalte bleiben unberührt. Alle anderen Sitzungen beenden.
- **Wiederherstellungsschlüssel:** 8 Gruppen mit je 4 Zeichen, Alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, also 160 Bit. Eingabe ohne Rücksicht auf Leerzeichen, Bindestriche und Groß- oder Kleinschreibung. Aus ihm werden per HKDF ein eigener Anmeldenachweis und ein eigener Hüllschlüssel abgeleitet. Nach der Nutzung einen neuen ausgeben.
- **Gleiche HKDF-Bezeichner in Einzelapps und Tools.** Sonst kann Tools keine vorhandene Installation übernehmen.

## Inhalte

- **AES-256-GCM über WebCrypto.** Jede gespeicherte Fassung bekommt einen neuen Zufallsschlüssel. Ein Schlüssel verschlüsselt nie zwei verschiedene Fassungen, damit sich keine Nonce wiederholt.
- **Blöcke:** 4 MiB, Nonce aus Blocknummer und Kennzeichen für den letzten Block. Vertauschen, Weglassen und Abschneiden müssen beim Lesen auffallen.
- **Zusatzdaten (AAD):** Formatversion, Benutzer-ID, App, Objekt-ID, Zweck und Blocknummer. Damit kann der Server kein Objekt unter anderer Kennung ausliefern. Beim Übernehmen durch Tools müssen Benutzer- und Objekt-IDs gleich bleiben.
- **Größe runden:** letzten Block auf 4 KiB, 256 KiB oder 4 MiB auffüllen, die wahre Länge steht verschlüsselt in `meta`.
- **Papierkorb in Files:** Die Frist kennt nur der Browser. Er löscht Abgelaufenes nach dem Entsperren. Der Server erfährt nichts vom Papierkorb.
- **Zuletzt benutzt, Favoriten, Einstellungen:** ebenfalls verschlüsselte Objekte, kein Serverprotokoll.

## Share

- Link: `https://<adresse>/s/<id>#<geheimnis>`. Die ID hat mindestens 96 Bit Zufall, das Geheimnis 128 Bit. Der Teil nach `#` erreicht den Server nicht.
- Aus dem Geheimnis werden per HKDF ein Inhaltsschlüssel und ein Öffnungsnachweis abgeleitet. Der Server speichert nur den Hash des Nachweises.
- Ein dritter, eigener Schlüssel aus dem Geheimnis öffnet nur den Kopf: Art des Inhalts, ob ein Passwort nötig ist und dessen Salz. So kann die Empfangsseite beides vor dem Öffnen zeigen, ohne dass der Server es erfährt. Genaue Bytes in `FORMAT.md`. (Ergänzt am 23.12.2026 mit Zustimmung des Nutzers.)
- **Mit Passwort** fließt zusätzlich Argon2id(Passwort) in beide Ableitungen ein. Ein falsches Passwort ergibt einen falschen Nachweis und verbraucht den Link nicht. Fehlversuche je Link begrenzen.
- **Öffnen ist ein POST nach dem Klick auf „Jetzt öffnen“.** Ein bloßer Aufruf der Seite darf nichts verbrauchen, sonst löschen Vorschauen in Messengern Einmal-Links.
- Prüfen und Zählen in einer Transaktion. Zwei gleichzeitige Öffnungen eines Einmal-Links dürfen nicht beide gelingen.
- Nach dem Öffnen gibt es ein kurzlebiges Ladetoken, damit ein abgebrochener Download fortgesetzt werden kann. Danach oder nach spätestens einer Stunde wird gelöscht.
- Damit „Kopieren“ in „Meine Links“ funktioniert, liegt das Geheimnis verschlüsselt im Konto des Absenders.
- Empfangsseiten: `Referrer-Policy: no-referrer`, nicht im Cache, für Suchmaschinen gesperrt. Den Teil nach `#` nach dem Lesen aus der Adresszeile entfernen.
- „Abgelaufen“, „geöffnet“ und „gab es nie“ liefern dieselbe Antwort.

## Browser

- Schlüssel leben nur in einem Worker, als nicht exportierbare `CryptoKey`, wo das geht. Kein localStorage, kein IndexedDB für Schlüssel. Nach dem Neuladen ist die App gesperrt und fragt nach dem Passwort.
- Sperren gilt in allen offenen Tabs. Laufende Uploads dürfen mit ihren eigenen Objektschlüsseln zu Ende laufen, während die Oberfläche gesperrt ist.
- CSP ohne Inline-Skripte und Inline-Styles: `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob:; media-src blob:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`. Für PDF-Vorschauen nur das Nötigste ergänzen und begründen.
- Markdown ohne rohes HTML, ohne Bilder von fremden Servern, Links nur mit `https`, `http` und `mailto`.
- **Fremde Dateien nie im eigenen Ursprung ausführen.** HTML und SVG nur als Text zeigen oder herunterladen. Eine geöffnete `blob:`-Adresse mit HTML hätte sonst Zugriff auf die App. Vorschau nur für Bilder, Text, Markdown, PDF, Audio und Video.
- Zwischenablage: Hinweis, dass kopierte Schlüssel dort liegen bleiben.

## Server

- Sitzung als Cookie mit `HttpOnly`, `Secure`, `SameSite=Strict`, in der Datenbank nur als Hash. Schreibende Anfragen prüfen `Origin`.
- Jede Abfrage nach `user_id` filtern. Dafür gibt es eigene Tests mit zwei Benutzern, für jeden Endpunkt.
- Fehlversuche nach Konto und Adresse zusammen bremsen, mit wachsender Pause. Eine reine Kontosperre würde es Fremden erlauben, jemanden auszusperren. `X-Forwarded-For` nur vom eingestellten Proxy glauben.
- **Einrichtungscode:** einmalig, 30 Minuten gültig, nur als Hash gespeichert, höchstens 10 Versuche. Ohne ihn lässt sich das erste Konto nicht anlegen.
- **Einladung:** mindestens 128 Bit Zufall, einmalig, 48 Stunden, an den Benutzernamen gebunden. Die kurzen Beispiele in den Entwürfen sind nur Platzhalter.
- Logs ohne Anfragekörper, ohne Cookies, ohne vollständige Share-IDs.
- Der Dienst läuft als eigener Benutzer mit eingeschränkter systemd-Einheit, siehe `INSTALLER.md`.
- Sicherungen enthalten Datenbank und Blöcke in einem zusammenpassenden Stand. Vorher `VACUUM INTO` oder die Backup-API von SQLite nutzen, nie die laufende Datei kopieren. Share-Inhalte werden nicht gesichert.

## Nachweise

- Feste Testvektoren für jede Ableitung und jedes Format, in Rust und TypeScript geprüft.
- Ein Browsertest legt in jeder App Inhalte mit einem auffälligen Kennwort an und durchsucht danach Datenbank, Blöcke, Sicherung und Logs. Es darf nirgends auftauchen.
- Tests für veränderte, vertauschte und abgeschnittene Blöcke.
- Vor einer Empfehlung an andere sollte jemand Unabhängiges die Verschlüsselung prüfen. In der README so vermerken und die Software bis dahin als Beta bezeichnen.
