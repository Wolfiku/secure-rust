# Secure Rust Gallery

Your pictures on your own server. Pictures, titles, albums and thumbnails are encrypted in the browser, and the server only stores what it cannot read itself.

**Beta.** Nobody independent has reviewed the encryption yet. Do not rely on it alone, and keep copies of important pictures.

## What it can do

- Upload JPEG, PNG, WebP, GIF, AVIF and HEIC, up to 100 MB per picture. Pictures you already have are recognised
- Location data is removed before encryption unless you choose otherwise
- Browse by month, favourites and albums, or search. The search runs in your browser
- Crop, rotate, adjust brightness and contrast. The original is always kept
- Export all pictures as a ZIP file with albums and edits, and import such files
- Several users, invited with a link. Everyone sees only their own pictures

Not every browser can display HEIC. Such pictures are stored anyway, and you can create their thumbnails later in Safari.

## Requirements

- Debian or Ubuntu with systemd, x86_64 or aarch64
- `curl` and `openssl`
- An address with HTTPS if you want to reach it from other devices, for example with Caddy. Without HTTPS the browser does not encrypt. Only on the same machine does `http://localhost:8422` work as well

## Install

```sh
curl -fsSL https://wolfikuproduction.de/srt/gallery/install.sh | sudo sh
```

The installer first asks for the language: German, English, Chinese or Spanish. It applies to the whole app, its commands and the installer. To change it later, run the installer again and choose “Change language”.

The script first checks your system and shows what it is going to do. It changes nothing until you confirm. At the end you get a setup code for creating the first account in the browser. It is valid for 30 minutes, and `sudo srg code` gives you a new one.

Entry for Caddy:

```
gallery.example {
    reverse_proxy 127.0.0.1:8422
}
```

## Commands

| Command                             | Effect                                                              |
| ----------------------------------- | ------------------------------------------------------------------- |
| `sudo srg status`                   | Is everything running?                                              |
| `sudo srg update`                   | Backs up, updates and returns to the old version if something fails |
| `sudo srg backup`                   | Back up now                                                         |
| `sudo srg backup --dir /mnt/backup` | Use this folder for backups from now on                             |
| `sudo srg restore FILE`             | Restore a backup                                                    |
| `sudo srg code`                     | New setup code, as long as there is no account                      |
| `sudo srg uninstall`                | Remove. The data stays unless you decide otherwise                  |

## Backup

Every night at 3 a.m. a backup is written to `/var/lib/srg/backup`. That does not help if the disk fails, so set up a folder on another drive. The backups are encrypted and may be kept on storage you do not trust. Always copy the whole folder, because several backups share the files under `blobs`.

If you have changed your recovery key or your password, the old ones still open the backups from before.

## Forgotten password

During setup you receive a recovery key. It is the only way back if you lose the password. **Without the password and without this key, your pictures are lost.** Not even the person who runs the server can change that.

## What it protects against

- Someone steals the database or a backup: pictures, titles and albums stay unreadable.
- The person who runs the server sees user names, times, numbers of items and rounded sizes, nothing else.
- A device is left unattended: after a few minutes without input, the keys disappear from memory.

## What it does not protect against

- Whoever fully controls the server can deliver modified program code and get hold of your password that way. This is true of every web app that encrypts in the browser.
- Malware and malicious extensions in your browser can read along.
- A weak password can be guessed by someone who has the database.
- The server can deliver old versions again or hold pictures back.
- Pictures that are open in the browser can be read from memory until the app is locked.

## Development

```sh
npm ci
node scripts/build-wasm.mjs
npx vite build apps/gallery
cargo run -p srg -- init --data .dev/gallery
cargo run -p srg -- code --data .dev/gallery
cargo run -p srg -- serve --data .dev/gallery
```

Then open `http://localhost:8422`. Without a chosen language the app is in German; set `SR_LANG=en` for English. The licences of all libraries are available in the running program under `/licenses.txt`.
