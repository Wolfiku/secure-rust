# Gestaltung

Ansehen: `designs/index.html` im Browser öffnen, kein Server nötig. Die Entwürfe sind klickbar. Bilder aller Screens liegen in `screenshots/`, die Liste in `SCREENS.md`.

- **Farben und Maße:** `assets/tokens.css`. Rost nur für Hauptaktion, Auswahl und Zeichen, nicht als Dekoration. Radius 4 Pixel.
- **Schriften:** Schibsted Grotesk für alles, JetBrains Mono für Schlüssel, Codes, Links und Verschlüsseltes. Dateien samt Lizenzen in `designs/fonts/`, mit ausliefern, nichts von Google laden.
- **Zeichen:** Jede App hat eine eigene Silhouette mit demselben Schlüsselloch, `assets/logos/`. Auf dunklem Grund in `--rust-light`.
- **Icons:** einfache Linien als eingebettetes SVG wie in den Entwürfen, 24er-Raster.
- **Wiederkehrendes Motiv:** der Umschalter „Lesbar / Auf dem Server“. Er zeigt die echten gespeicherten Daten, keine nachgestellten.
- **Umbruch bei 760 Pixeln:** Navigation wandert nach unten, Tabellen werden zu Karten, Aktionsleisten ersetzen die Navigation. Bedienflächen mindestens 44 Pixel, Eingabefelder mindestens 16 Pixel Schrift.
- **Texte:** aus den Entwürfen übernehmen. Neue Texte kurz und sachlich, Du-Anrede. Fehlermeldungen sagen, was passiert ist und was man tun kann.
- **Beispieldaten** (mara, jonas, nele, lena, Zahlen, Notizen) nur für Tests verwenden, nie ausliefern.
- **Gallery-Bilder** in `designs/*/img/` sind erzeugte Beispielbilder und dürfen in Tests verwendet werden.
