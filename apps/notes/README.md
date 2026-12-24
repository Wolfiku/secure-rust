# Secure Rust Notes

Private notes on your own server. Titles and text are encrypted in the browser, and the server only stores what it cannot read itself.

**Beta.** Nobody independent has reviewed the encryption yet. Do not rely on it alone, and keep copies of important notes.

## What it can do

- Write and read notes in Markdown. They save themselves
- Search, including the text of your notes. The search runs in your browser
- Pin notes
- Export all notes as Markdown files, and import such files
- Several users, invited with a link. Everyone sees only their own notes
- If you change a note on two devices at the same time, both versions are kept

## Requirements

- Debian or Ubuntu with systemd, x86_64 or aarch64
- `curl` and `openssl`
- An address with HTTPS if you want to reach it from other devices, for example with Caddy. Without HTTPS the browser does not encrypt. Only on the same machine does `http://localhost:8421` work as well

## Install

```sh
curl -fsSL https://wolfikuproduction.de/srt/notes/install.sh | sudo sh
```

The installer first asks for the language: German, English, Chinese or Spanish. It applies to the whole app, its commands and the installer. To change it later, run the installer again and choose “Change language”.

The script first checks your system and shows what it is going to do. It changes nothing until you confirm. At the end you get a setup code for creating the first account in the browser. It is valid for 30 minutes, and `sudo srn code` gives you a new one.

Entry for Caddy:

```
notes.example {
    reverse_proxy 127.0.0.1:8421
}
```

## Commands

| Command                             | Effect                                                              |
| ----------------------------------- | ------------------------------------------------------------------- |
| `sudo srn status`                   | Is everything running?                                              |
| `sudo srn update`                   | Backs up, updates and returns to the old version if something fails |
| `sudo srn backup`                   | Back up now                                                         |
| `sudo srn backup --dir /mnt/backup` | Use this folder for backups from now on                             |
| `sudo srn restore FILE`             | Restore a backup                                                    |
| `sudo srn code`                     | New setup code, as long as there is no account                      |
| `sudo srn uninstall`                | Remove. The data stays unless you decide otherwise                  |

## Backup

Every night at 3 a.m. a backup is written to `/var/lib/srn/backup`. That does not help if the disk fails, so set up a folder on another drive. The backups are encrypted and may be kept on storage you do not trust. Always copy the whole folder, because several backups share the files under `blobs`.

If you have changed your recovery key or your password, the old ones still open the backups from before.

## Forgotten password

During setup you receive a recovery key. It is the only way back if you lose the password. **Without the password and without this key, your notes are lost.** Not even the person who runs the server can change that.

## What it protects against

- Someone steals the database or a backup: titles and text stay unreadable.
- The person who runs the server sees user names, times, numbers of items and rounded sizes, nothing else.
- A device is left unattended: after a few minutes without input, the keys disappear from memory.

## What it does not protect against

- Whoever fully controls the server can deliver modified program code and get hold of your password that way. This is true of every web app that encrypts in the browser.
- Malware and malicious extensions in your browser can read along.
- A weak password can be guessed by someone who has the database.
- The server can deliver old versions again or hold notes back.
- A note that is open in the browser can be read from memory until the app is locked.

## Development

```sh
npm ci
node scripts/build-wasm.mjs
npx vite build apps/notes
cargo run -p srn -- init --data .dev/notes
cargo run -p srn -- code --data .dev/notes
cargo run -p srn -- serve --data .dev/notes
```

Then open `http://localhost:8421`. Without a chosen language the app is in German; set `SR_LANG=en` for English. The licences of all libraries are available in the running program under `/licenses.txt`.
