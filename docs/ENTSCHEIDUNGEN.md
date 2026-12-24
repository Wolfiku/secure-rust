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
| 2026-12-23 | Gallery: Jeder neue Versuch eines Bildes bekommt eine neue ID und einen neuen Schlüssel, fortgesetzt wird auf der Ebene ganzer Bilder | Kein Block entsteht zweimal mit derselben Nonce, und ein Bild ist schnell noch einmal gesendet |
| 2026-12-23 | Gallery: Begonnene Uploads laufen nach dem Sperren weiter, mit einem Schlüssel nur für diese Dateien in einem eigenen Worker | Sperren bricht nichts ab, der Hauptschlüssel ist trotzdem weg. Noch nicht begonnene Bilder warten bis zum Entsperren, die Seite weist darauf hin |
| 2026-12-23 | Gallery: Vorschaubilder sind eigene Objekte, verwaiste verschwinden nach 48 Stunden | Sie lassen sich neu erzeugen, ohne das Original anzufassen |
| 2026-12-23 | Gallery: Doppelte Bilder erkennt der Browser an der SHA-256-Prüfsumme in den verschlüsselten Angaben | Der Server erfährt nicht, dass zwei Bilder gleich sind |
| 2026-12-23 | Gallery: Bearbeitungen werden als Werte gespeichert, der Export legt sie in `gallery.json` dazu | Das Original bleibt unverändert, ein Import stellt alles wieder her |
| 2026-12-23 | Gallery: Alben umbenennen und löschen, Bilder aus einem Album nehmen, Original laden | In den Entwürfen fehlt der Weg dorthin, ohne ihn wären Fehler nicht zu beheben |
| 2026-12-23 | Share: Der Browser des Empfängers wählt das Download-Token, dasselbe Token kostet keine zweite Öffnung | Geht die Antwort unterwegs verloren, wäre ein einmaliger Link sonst verbraucht, ohne dass jemand den Inhalt sah |
| 2026-12-23 | Share: Nach der letzten Öffnung bleiben Dateien bis zu einer Stunde für dieses Token, nie über das Verfallsdatum hinaus. „Schließen“ löscht sofort | Große Downloads brauchen Zeit, länger als angekündigt darf trotzdem nichts bleiben |
| 2026-12-23 | Share: Der Eintrag in der eigenen Liste hat eine andere ID als der Link und entsteht vor ihm | Der Server kann beide nicht über die ID verbinden, und kein Link entsteht, den niemand mehr kennt |
| 2026-12-23 | Share: IDs stehen im Link als Base64url | 22 statt 32 Zeichen, bei gleichen 128 Bit |
| 2026-12-23 | Share: 5 falsche Passwörter je Adresse, 50 je Link insgesamt, dann eine Pause | Viele Adressen dürfen das Raten nicht beschleunigen, einzelne Vertipper sollen niemanden aussperren |
| 2026-12-23 | Share: Die Vorschau fragt nach dem Passwort des Links und zählt nicht als Öffnung | Sie zeigt genau das, was der Empfänger sieht, und prüft das Passwort gleich mit |
| 2026-12-23 | Share: Die Empfangsseite startet ohne Anmeldung und ohne den Rest des Programms, der Schlüssel verschwindet sofort aus der Adresszeile | Weniger Code neben dem Schlüssel, und er bleibt nicht im Verlauf |
| 2026-12-23 | Share: Sicherung und Speichergrenze bleiben in der Verwaltung, obwohl die Entwürfe sie dort nicht zeigen | Konten und Namen der Links sind sonst nach einem Ausfall weg |
| 2026-12-23 | Größen unter 1 MB in ganzen KB, ab 10 MB ohne Nachkommastelle | So stehen sie in den meisten Entwürfen |
| 2026-12-23 | Antwortet ein Proxy mit 502 bis 504, zeigt der Service Worker die App statt der Fehlerseite | Hinter Caddy sähe man sonst nie den Hinweis auf die fehlende Verbindung |
| 2026-12-23 | Einstellungen der Verwaltung werden nacheinander gespeichert | Sie gehen als Ganzes zum Server, gleichzeitig gesendet könnte ein älterer Stand gewinnen |
| 2026-12-23 | Files: Eine neue Datei und ihr Eintrag im Ordner entstehen in einer Transaktion, noch vor dem ersten Block. Als aktuell gilt die neueste vollständige Version | Ein Upload kann nach dem Sperren enden, ohne dass jemand den Ordner noch einmal schreiben muss, und ein halber Upload verdeckt nie den alten Inhalt |
| 2026-12-23 | Files: Fortsetzen auch nach dem Schließen des Fensters, wenn dieselbe Datei noch einmal gewählt wird. Die SHA-256-Prüfsumme muss stimmen | Der Browser darf eine Datei nach dem Neuladen nicht von selbst wieder lesen |
| 2026-12-23 | Files: Einträge haben eine feste ID, die über alle Versionen gleich bleibt | Links, Auswahl und Papierkorb zeigen nach einer neuen Version weiter auf dieselbe Datei |
| 2026-12-23 | Files: Mehrere Wurzel- oder Papierkorbobjekte gelten zusammen als eines | Zwei neue Geräte können beide gleichzeitig das erste anlegen |
| 2026-12-23 | Files: Dateien und Ordner ohne lesbares Verzeichnis erscheinen unter „Wiedergefunden“ | Ein beschädigter Ordner darf seinen Inhalt nicht mitreißen |
| 2026-12-23 | Files: Groß- und Kleinschreibung unterscheidet keine Namen. Beim Verschieben auf einen belegten Namen kommt eine Zahl dazu, beim Hochladen fragt ein Dialog | Sonst überschreiben sich Dateien, wenn ein Export unter Windows oder macOS entpackt wird |
| 2026-12-23 | Files: Papierkorb und alte Versionen räumt der Browser auf, gerechnet nach der Uhr des Servers | Der Server weiß nicht, was im Papierkorb liegt, und eine falsch gestellte Uhr am Gerät darf nichts zu früh löschen |
| 2026-12-23 | Files: Ab 50 MB reicht der Service Worker den Download stückweise an den Browser weiter und speichert nichts. Safari bekommt weiter ein Blob | So bleibt der Arbeitsspeicher frei. In Safari ist dieser Weg nicht zuverlässig |
| 2026-12-23 | Files: HTML und SVG erscheinen nur als Text | Inhalte aus Dateien dürfen in der App nie ausgeführt werden |
| 2026-12-23 | Files: Vorschau bis 100 MB bei Bildern, 200 MB bei PDF, 300 MB bei Ton und Film, bei Text die ersten 500 KB | Die Vorschau braucht den ganzen Inhalt im Arbeitsspeicher |
| 2026-12-23 | Files: „Umbenennen“ in der Auswahl, Abbrechen und Wiederholen je Datei in der Liste der Uploads | In den Entwürfen fehlt der Weg, einen Ordner umzubenennen oder einen Upload zu stoppen |
| 2026-12-23 | Tools entsteht vor den gesammelten Installertests, sie laufen am Ende für alle fünf Programme | Der Nutzer wollte ohne Neustart mit dem nächsten Programm weitermachen, und der Installer von Tools braucht dieselben Tests |
| 2026-12-23 | Der Export von Files enthält weder Papierkorb noch frühere Versionen | Er soll ohne die App lesbar sein, als gewöhnliche Ordner und Dateien |
| 2026-12-23 | `srt adopt` kopiert und lässt die alte Installation unverändert, auch wenn sie weiterläuft. Es geht nur, solange Tools kein Konto hat | Schlägt etwas fehl, ist nichts verloren, und zwei Installationen mit verschiedenen Schlüsseln lassen sich nicht vermischen |
| 2026-12-23 | `srt adopt` übernimmt weder Sitzungen und Einladungen noch den Sicherungsordner und schaltet Apps mit Inhalten ein | Cookies heißen anders, der Ordner ist für den neuen Dienst nicht freigegeben, und nichts Übernommenes soll unsichtbar sein |
| 2026-12-23 | Tools: Zuletzt Benutztes steht als eigenes verschlüsseltes Objekt auf dem Server, nur mit IDs | So ist die Liste auf allen Geräten gleich, ohne Titel doppelt zu speichern |
| 2026-12-23 | Tools: Neue Bilder erscheinen nur unter „Neue Bilder“, unter „Zuletzt benutzt“ erst nach dem Öffnen | Ein großer Upload würde sonst alles andere aus der Liste verdrängen |
| 2026-12-23 | Tools: Beide offenen Apps stehen in der Adresse, zum Beispiel `/notes/notiz/ID?neben=files` | Zurück, Neuladen und Entsperren führen wieder zur selben Ansicht |
| 2026-12-23 | Tools: Die Ansichten zeigen dieselben Leisten wie in den einzelnen Apps, auch wo die Entwürfe sie weglassen | Suche, „Auf dem Server“, Papierkorb und Alben gehören zu den Funktionen, die Tools vollständig haben muss |
| 2026-12-23 | Mindestens eine App muss eingeschaltet bleiben | Sonst könnte niemand mehr etwas mit dem Programm anfangen |
| 2026-12-23 | Die Suche nach neuen Versionen liest nur die Prüfsummenliste und installiert nichts | Signatur und Installation bleiben allein beim Installer mit Rootrechten |
| 2026-12-23 | Tools: Beim Import wählt man „Automatisch“ oder eine App. Einzelne Dateien gehen nach ihrer Art, Archive nach ihren Ordnern | Ein ZIP ohne diese Ordner könnte aus jeder App stammen, geraten wird nicht |
| 2026-12-23 | Liegen im Datenordner schon Daten, fragt der Installer von Tools nicht nach Apps | Die bisherige Auswahl gilt weiter und soll nicht unbemerkt überschrieben werden |
| 2026-12-24 | Installertests in einem eigenen WSL-System ohne Zugriff auf Windows, darin je Test ein Container mit eigenem Netz | Kein Installer kann etwas vom Nutzer berühren, und jeder Test beginnt mit einem unveränderten System |
| 2026-12-24 | `useradd` und `userdel` laufen im Installer ohne Unterbrechung durch Strg+C | Mittendrin beendet lassen sie Sperrdateien in `/etc` zurück |
| 2026-12-24 | Ein Repository `secure-rust` für alle fünf Programme, Lizenz bleibt MIT | Sie teilen sich Kern, Version und Veröffentlichung, und jeder soll sie frei selbst betreiben können |
| 2026-12-24 | „Lesbar / Auf dem Server“, Formatierungsleiste und Bildgröße entfernt, Schreiben neben der Liste, Favoriten als eigener Punkt, Ziehen in Ordner | Wunsch des Nutzers nach dem Ausprobieren, Einzelheiten in `VERBESSERUNGEN.md` |
| 2026-12-24 | Website und Installer liegen unter `wolfikuproduction.de/srt` statt `/tools` | Wunsch des Nutzers |
| 2026-12-24 | Installer, Oberfläche und Befehle auf Deutsch, Englisch, Chinesisch und Spanisch | Wunsch des Nutzers nach zwei weiteren viel gesprochenen Sprachen. Hindi hat etwas mehr Sprecher als Spanisch, viele Terminals stellen die Schrift aber falsch dar |
| 2026-12-24 | Ohne Rückfragen und ohne erkennbare Sprache spricht der Installer Englisch | Server haben oft keine Sprache eingestellt |
| 2026-12-24 | Die Sprache gilt für die ganze Installation und steht nur als `SR_LANG` in `/etc/default/<kürzel>` | Wunsch des Nutzers: Wer im Installer eine Sprache wählt, bekommt die App in dieser Sprache. Eine einzige Stelle kann sich nicht widersprechen |
| 2026-12-24 | Der deutsche Text im Quelltext ist der Schlüssel der Übersetzungen, Adressen bleiben deutsch | Der Code bleibt lesbar, ein Test findet jede Lücke, und Links gelten nach einer Änderung der Sprache weiter |
| 2026-12-24 | Texte auf GitHub sind Englisch, die internen Dateien in `docs/` bleiben Deutsch. Sicherheitsmodell und Datenformat gibt es zusätzlich in `docs/en/`, verbindlich ist die deutsche Fassung | Wunsch des Nutzers, und wer die Verschlüsselung prüft, muss beides lesen können. Bilder der README: `npx playwright test -c tests/readme` |
