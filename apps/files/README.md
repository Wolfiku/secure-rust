# Secure Rust Files

Your files on your own server. Contents, names and folders are encrypted in the browser, and the server only stores what it cannot read itself.

**Beta.** Nobody independent has reviewed the encryption yet. Do not rely on it alone, and keep copies of important files.

## What it can do

- Upload files and whole folders, also by dragging them in. After an interruption, uploads continue where they stopped, even if the window was closed
- Create, rename, move (also by dragging) and search folders. The search runs in your browser
- Preview pictures, PDF, text, Markdown, audio and video
- A trash that deletes for good after 30 days
- Earlier versions of a file, kept for 30 days or as long as the admin decides
- Export all folders and files as a ZIP file, and import such files
- Several users, invited with a link. Everyone sees only their own files

When you download a large file, the browser writes it to disk piece by piece. Safari cannot do this reliably and holds the file itself in the meantime, so very large files need a matching amount of space there.

Your browser cleans up the trash and earlier versions, because the server knows nothing about them. This only happens the next time you open Files.

## Requirements

- Debian or Ubuntu with systemd, x86_64 or aarch64
- `curl` and `openssl`
- An address with HTTPS if you want to reach it from other devices, for example with Caddy. Without HTTPS the browser does not encrypt. Only on the same machine does `http://localhost:8424` work as well

## Install

```sh
curl -fsSL https://wolfikuproduction.de/srt/files/install.sh | sudo sh
```

The installer first asks for the language: German, English, Chinese or Spanish. It applies to the whole app, its commands and the installer. To change it later, run the installer again and choose “Change language”.

The script first checks your system and shows what it is going to do. It changes nothing until you confirm. At the end you get a setup code for creating the first account in the browser. It is valid for 30 minutes, and `sudo srf code` gives you a new one.

Entry for Caddy:

```
files.example {
    reverse_proxy 127.0.0.1:8424
}
```

## Commands

| Command                             | Effect                                                              |
| ----------------------------------- | ------------------------------------------------------------------- |
| `sudo srf status`                   | Is everything running?                                              |
| `sudo srf update`                   | Backs up, updates and returns to the old version if something fails |
| `sudo srf backup`                   | Back up now                                                         |
| `sudo srf backup --dir /mnt/backup` | Use this folder for backups from now on                             |
| `sudo srf restore FILE`             | Restore a backup                                                    |
| `sudo srf code`                     | New setup code, as long as there is no account                      |
| `sudo srf uninstall`                | Remove. The data stays unless you decide otherwise                  |

## Backup

Every night at 3 a.m. a backup is written to `/var/lib/srf/backup`. That does not help if the disk fails, so set up a folder on another drive. The backups are encrypted and may be kept on storage you do not trust. Always copy the whole folder, because several backups share the files under `blobs`.

If you have changed your recovery key or your password, the old ones still open the backups from before.

## Forgotten password

During setup you receive a recovery key. It is the only way back if you lose the password. **Without the password and without this key, your files are lost.** Not even the person who runs the server can change that.

## What it protects against

- Someone steals the database or a backup: contents, names and folders stay unreadable.
- The person who runs the server sees user names, times, numbers of items and rounded sizes, nothing else.
- A device is left unattended: after a few minutes without input, the keys disappear from memory.

## What it does not protect against

- Whoever fully controls the server can deliver modified program code and get hold of your password that way. This is true of every web app that encrypts in the browser.
- Malware and malicious extensions in your browser can read along.
- A weak password can be guessed by someone who has the database.
- The server can deliver old versions again or hold files back.
- Files that are open in the browser can be read from memory until the app is locked.

## Development

```sh
npm ci
node scripts/build-wasm.mjs
npx vite build apps/files
cargo run -p srf -- init --data .dev/files
cargo run -p srf -- code --data .dev/files
cargo run -p srf -- serve --data .dev/files
```

Then open `http://localhost:8424`. Without a chosen language the app is in German; set `SR_LANG=en` for English. The licences of all libraries are available in the running program under `/licenses.txt`.
