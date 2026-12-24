# Sicherheit

## Schwachstelle melden

Bitte melde Schwachstellen nicht in einem öffentlichen Issue. Nutze auf GitHub im Reiter „Security“ den Punkt „Report a vulnerability“ oder schreib an kontakt@wolfiku.de.

Hilfreich sind:

- Programm und Version, die Ausgabe von `sudo srt status` oder dem Kürzel der App
- Schritte, mit denen sich das Problem zeigen lässt
- was jemand damit erreichen könnte

Schick keine echten Passwörter, Wiederherstellungsschlüssel oder Inhalte mit.

## Welche Versionen

Sicherheitskorrekturen gibt es nur für die neueste Version.

## Bekannte Grenzen

Secure Rust ist eine Beta, die Verschlüsselung hat noch niemand Unabhängiges geprüft. Wovor sie schützen soll und wovor nicht, steht in [docs/SICHERHEIT.md](docs/SICHERHEIT.md). Dass ein vollständig übernommener Server veränderten Programmcode ausliefern kann, ist bekannt und keine Schwachstelle in diesem Sinn.
