# Was die Entwürfe nicht zeigen

Die Entwürfe zeigen den Normalfall. Alles hier gehört zur ersten Fassung, außer dem letzten Abschnitt.

## In den Entwürfen falsch oder veraltet

- **Einrichtungscode:** Das Feld auf „Konto anlegen“ gibt es nur im Entwurf von Tools. Alle fünf Apps brauchen es, siehe `designs/tools/Einrichtung.html`. Wer über eine Einladung kommt, sieht dieselbe Seite ohne Code, mit festem Benutzernamen und ohne den Satz zum ersten Konto.
- **„Auf 0.1.1 aktualisieren“ in Verwaltung, Apps:** Der Dienst darf sich nicht selbst austauschen, und in Tools haben alle Apps dieselbe Version. Stattdessen einmal anzeigen, dass eine neue Version da ist, und den Befehl `sudo srt update` zum Kopieren anbieten. Die Suche nach Updates ist abschaltbar und von Haus aus aus, weil sie eine Verbindung nach außen aufbaut.
- **Anmelden und Konto anlegen** sind im Entwurf Links. Im echten Programm sind es Formulare, die mit Enter abschicken und mit Passwortmanagern funktionieren.
- **Kurze Codes** in Einladungen und Share-Links sind Platzhalter, siehe `SICHERHEIT.md`.
- **Tools** zeigt je App nur die Hauptansicht. Dort gehören alle Ansichten der einzelnen Apps hinein, aus denselben Paketen. In einem schmalen Fenster gilt deren Handyfassung, also nach Breite des Fensters umbrechen (Container Queries), nicht nach Breite des Bildschirms.
- **Suche in Tools** findet nur Titel und Namen, so steht es auch darunter. In Notes selbst durchsucht sie auch den Text.
- **Teilen aus Gallery** fehlt im Entwurf und soll wie bei Notes und Files funktionieren.
- **„Nach 5 Minuten“** auf der Sperrseite richtet sich nach der Einstellung. Wurde von Hand gesperrt, steht dort etwas anderes.

## Nach dem Ausprobieren geändert

Hier gilt nicht der Entwurf, sondern das:

- **„Lesbar / Auf dem Server“** gibt es nirgends mehr, auch die Bilder `Notiz-Server`, `BildServer`, `DateienServer` und `DateiServer` nicht.
- **Notes:** Geschrieben wird rechts neben der Liste, an derselben Stelle, an der man liest. Eine neue Notiz steht sofort in der Liste. Keine Leiste zum Formatieren, Markdown bleibt.
- **Gallery:** Favoriten sind ein eigener Punkt neben Bildern und Alben. Die Bildgröße richtet sich nach der Breite.
- **Files:** „Neuer Ordner“ öffnet ein kleines Menü am Knopf. Dateien und Ordner lassen sich auf Ordner ziehen, auch mehrere ausgewählte.

## Fehlende Zustände

Für jede Ansicht, die es betrifft:

- leer beim ersten Start, mit dem nächsten sinnvollen Schritt
- wird geladen und entschlüsselt
- nichts gefunden
- keine Verbindung, mit klarer Aussage, was gespeichert ist und was nicht
- falsches Passwort, Pause nach zu vielen Versuchen mit Restzeit
- Speichergrenze erreicht, Datei zu groß, Server voll
- Inhalt beschädigt oder nicht zu entschlüsseln: nur dieses Objekt melden, der Rest bleibt nutzbar
- Sitzung beendet, Konto gesperrt, App für diesen Benutzer entzogen
- Rückfrage vor endgültigem Löschen, sonst „Rückgängig“ statt Rückfrage

## Bedienung

- **Notes:** Speichern nach kurzer Pause und beim Verlassen. Der Text „Verschlüsselt gespeichert“ erscheint erst nach der Antwort des Servers. Wurde eine Notiz auf zwei Geräten geändert, beide Fassungen behalten und zur Wahl stellen, nie still überschreiben.
- **Gallery:** Raster erst beim Scrollen laden und Vorschaubilder außerhalb der Ansicht wieder freigeben. Mit 5.000 Bildern testen. Drehung aus den Bilddaten beachten. HEIC kann nicht jeder Browser lesen: Original trotzdem sichern, ehrlich melden, dass die Vorschau fehlt. „Standort entfernt“ nur anzeigen, wenn es wirklich geschehen ist.
- **Files:** Download großer Dateien darf nicht den Arbeitsspeicher füllen. Verfahren je Browser prüfen, auch Safari auf dem iPhone. Gleiche Namen beim Hochladen: als neue Version speichern oder umbenennen anbieten. Ordner per Ziehen hochladen, wo der Browser es kann.
- **Share:** Eigenen Link vor dem Verschicken über „Vorschau ansehen“ prüfen, ohne eine Öffnung zu verbrauchen.
- **Uploads:** Beim Schließen des Fensters warnen, solange etwas läuft.
- **Tastatur und Vorlesen:** Alles ohne Maus bedienbar, sichtbarer Fokus, Dialoge halten den Fokus und schließen mit Escape, Fortschritt und Meldungen werden vorgelesen. WCAG 2.2 AA als Ziel.
- **Bewegung:** `prefers-reduced-motion` beachten.
- **Installierbar:** Manifest und Icons aus `assets/logos/`. Der Service Worker speichert nur die Programmdateien, nie Inhalte.

## Verwaltung

- Der letzte Administrator kann sich weder löschen noch sperren.
- „Benutzer entfernen“ nennt, wie viel gelöscht wird, und verlangt eine Bestätigung.
- Der Sicherungsordner liegt anfangs auf derselben Platte. Darauf hinweisen und einen anderen Ordner empfehlen. Alte Sicherungen nach einstellbarer Anzahl löschen.
- Wiederherstellen einer Sicherung testen, nicht nur das Anlegen.
- Zurückgesetzte Wiederherstellungsschlüssel öffnen ältere Sicherungen weiterhin. In der Dokumentation erwähnen.

## Später, nicht in der ersten Fassung

Englische Oberfläche (Texte aber von Anfang an in eigenen Dateien halten), dunkles Farbschema, Anmeldung mit Passkey, Docker-Image, Teilen zwischen Benutzern, Volltextsuche über alle Apps, Import aus anderen Diensten.
