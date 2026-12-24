# Installer tests

The tests install, update and remove real programs. They therefore only run in a Linux system that is thrown away afterwards. `boxes.py` only starts if the file `/etc/sr-test` exists there.

Every test gets a fresh container with systemd, its own network and its own web server. The real addresses are never contacted, and a throwaway key is used for signing. The file system of the container is compared before and after.

## Set up once, on Windows with WSL2

```powershell
wsl --install -d Debian --name sr-test --location .dev\wsl\sr-test --no-launch
```

In that system, create `/etc/wsl.conf` with the following content so that it sees no Windows drives, and restart it with `wsl --terminate sr-test`:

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

Then create the file `/etc/sr-test` with the word `throwaway` there and run `prepare.sh` as root. The script downloads Debian 12 and 13 and Ubuntu 24.04 and 26.04 from the official sources.

## Run

1. Build all five interfaces with Vite, then run `node installer/test/build.mjs`. This creates two versions of all programs in `.dev/installer`.
2. Copy `keys`, `programs`, `website` and `versions` from there to `/srv/installer` in `sr-test`, and `boxes.py` to `/root`.
3. Run `wsl -d sr-test -u root -- python3 /root/boxes.py`, optionally with part of a test name, for example `removal` or `"debian13 update"`.
4. Check the contents with a real browser. The ports 8420 to 8424 must be free on this machine, otherwise another server answers:

```powershell
$env:SR_BOX='wsl -d sr-test -u root -- python3 /root/boxes.py serve'
```

```powershell
npx playwright test -c tests/installer
```

## Clean up

`wsl --unregister sr-test` deletes the test system with all its containers.
