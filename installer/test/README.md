# Installertests

Die Tests installieren, aktualisieren und entfernen echte Programme. Sie laufen deshalb nur in einem Linux-System, das danach weggeworfen wird. `boxes.py` startet nur, wenn dort die Datei `/etc/sr-test` liegt.

Jeder Test bekommt einen frischen Container mit systemd, eigenem Netz und eigenem Webserver. Die echten Adressen werden nie angesprochen, signiert wird mit einem Wegwerfschlüssel. Vorher und nachher wird das Dateisystem des Containers verglichen.

## Einmal einrichten, unter Windows mit WSL2

```powershell
wsl --install -d Debian --name sr-test --location .dev\wsl\sr-test --no-launch
```

In diesem System `/etc/wsl.conf` mit folgendem Inhalt anlegen, damit es keine Laufwerke von Windows sieht, und es mit `wsl --terminate sr-test` neu starten:

```ini
[boot]
systemd=true
[automount]
enabled=false
mountFsTab=false
[interop]
enabled=false
appendWindowsPath=false
```

Danach dort die Datei `/etc/sr-test` mit dem Wort `throwaway` anlegen und `prepare.sh` als root ausführen. Das Skript lädt Debian 12 und 13 sowie Ubuntu 24.04 und 26.04 aus den offiziellen Quellen.

## Ausführen

1. Alle fünf Oberflächen mit Vite bauen, dann `node installer/test/build.mjs`. Das ergibt zwei Versionen aller Programme in `.dev/installer`.
2. `keys`, `programs`, `website` und `versions` von dort nach `/srv/installer` in `sr-test` kopieren, dazu `boxes.py` nach `/root`.
3. `wsl -d sr-test -u root -- python3 /root/boxes.py`, auf Wunsch mit einem Teil des Namens, zum Beispiel `removal` oder `"debian13 update"`
4. Inhalte mit einem echten Browser prüfen. Die Ports 8420 bis 8424 müssen dafür auf diesem Rechner frei sein, sonst antwortet ein anderer Server:

```powershell
$env:SR_BOX='wsl -d sr-test -u root -- python3 /root/boxes.py serve'
```

```powershell
npx playwright test -c tests/installer
```

## Aufräumen

`wsl --unregister sr-test` löscht das Testsystem samt allen Containern.
