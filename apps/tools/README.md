# Secure Rust Tools

Notes, Gallery, Share and Files in one program: one login, one key, one admin area, one backup. Contents and names are encrypted in the browser, and the server only stores what it cannot read itself.

**Beta.** Nobody independent has reviewed the encryption yet. Do not rely on it alone, and keep copies of important contents.

## What it can do

- Everything the four apps can do: [Notes](../notes/README.md), [Gallery](../gallery/README.md), [Share](../share/README.md) and [Files](../files/README.md)
- An overview with recently used items, running uploads, active links and your storage
- Search the titles in all apps. The search runs in your browser
- Two apps side by side, with a switch on phones
- Share notes, pictures and files directly. What you share is always a copy
- The admin decides who may use which app and can turn apps off completely. Their contents are kept
- Export all apps in one ZIP file, and import such files as well as exports from the single apps
- Several users, invited with a link. Everyone sees only their own contents

## Requirements

- Debian or Ubuntu with systemd, x86_64 or aarch64
- `curl` and `openssl`
- An address with HTTPS if you want to reach it from other devices, for example with Caddy. Without HTTPS the browser does not encrypt. Only on the same machine does `http://localhost:8420` work as well

## Install

```sh
curl -fsSL https://wolfikuproduction.de/srt/install.sh | sudo sh
```

The installer first asks for the language: German, English, Chinese or Spanish. It applies to the whole app, its commands and the installer. To change it later, run the installer again and choose “Change language”.

The script first checks your system, asks which apps you want and shows what it is going to do. It changes nothing until you confirm. At the end you get a setup code for creating the first account in the browser. It is valid for 30 minutes, and `sudo srt code` gives you a new one.

Entry for Caddy:

```
tools.example {
    reverse_proxy 127.0.0.1:8420
}
```

## Commands

| Command                             | Effect                                                              |
| ----------------------------------- | ------------------------------------------------------------------- |
| `sudo srt status`                   | Is everything running?                                              |
| `sudo srt update`                   | Backs up, updates and returns to the old version if something fails |
| `sudo srt backup`                   | Back up now                                                         |
| `sudo srt backup --dir /mnt/backup` | Use this folder for backups from now on                             |
| `sudo srt restore FILE`             | Restore a backup                                                    |
| `sudo srt code`                     | New setup code, as long as there is no account                      |
| `sudo srt uninstall`                | Remove. The data stays unless you decide otherwise                  |

## Taking over a single app

Do you already use Notes, Gallery, Share or Files? Tools can take over exactly one of these installations, as long as there is no account in Tools yet:

```sh
sudo srt adopt /var/lib/srn
```

All accounts and contents are then in Tools as well. Everyone signs in there again with the same password as before. The old installation stays unchanged. Check first that everything is there, then remove it with `sudo srn uninstall`. Whatever you still change in the old installation after that does not come along.

You cannot add further installations this way, because every account has its own key. Export their contents in the browser and import them in Tools under “Account”.

## New versions

Under “Admin”, “Apps”, you can let the server ask GitHub for new versions once a day. This is the only connection it opens on its own, and it is off by default. Nothing is ever installed automatically, only with `sudo srt update`.

## Backup

Every night at 3 a.m. a backup is written to `/var/lib/srt/backup`. That does not help if the disk fails, so set up a folder on another drive. Contents from Share are not included, only the list of links. The backups are encrypted and may be kept on storage you do not trust. Always copy the whole folder, because several backups share the files under `blobs`.

If you have changed your recovery key or your password, the old ones still open the backups from before.

## Forgotten password

During setup you receive a recovery key. It is the only way back if you lose the password. **Without the password and without this key, your contents are lost.** Not even the person who runs the server can change that.

## What it protects against

- Someone steals the database or a backup: contents and names stay unreadable.
- The person who runs the server sees user names, times, numbers of items and rounded sizes, nothing else.
- A device is left unattended: after a few minutes without input, the keys disappear from memory.

## What it does not protect against

- Whoever fully controls the server can deliver modified program code and get hold of your password that way. This is true of every web app that encrypts in the browser.
- Malware and malicious extensions in your browser can read along.
- A weak password can be guessed by someone who has the database.
- The server can deliver old versions again or hold contents back.
- Open contents can be read from memory until the app is locked.

## Development

```sh
npm ci
node scripts/build-wasm.mjs
npx vite build apps/tools
cargo run -p srt -- init --data .dev/tools
cargo run -p srt -- code --data .dev/tools
cargo run -p srt -- serve --data .dev/tools
```

Then open `http://localhost:8420`. Without a chosen language the app is in German; set `SR_LANG=en` for English. The licences of all libraries are available in the running program under `/licenses.txt`.
