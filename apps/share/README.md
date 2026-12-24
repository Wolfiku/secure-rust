# Secure Rust Share

Send text and files that disappear after they are opened. The content is encrypted in the browser, and the key exists only in the link, after the `#`. The server never receives that part.

**Beta.** Nobody independent has reviewed the encryption yet. Do not rely on it alone.

## What it can do

- Put a text or several files behind a link, up to 500 MB in total. You can change the limit under “Admin”
- A link opens once, 5 times or any number of times, and expires after 1 hour to 30 days at the latest
- Add a password if you like. A wrong one does not use up the link
- Whoever receives the link needs no account
- A QR code for phones, and a preview that does not count as opening
- “My links” shows how often a link was opened. You can also delete links early there
- Several users, invited with a link. Everyone sees only their own links

Once a link is used up, files stay on the server for up to one more hour so that a running download can finish. If the recipient leaves the page with “Close”, they are gone immediately. Text disappears right after it is opened.

## Requirements

- Debian or Ubuntu with systemd, x86_64 or aarch64
- `curl` and `openssl`
- An address with HTTPS if you want to reach it from other devices, for example with Caddy. Without HTTPS the browser does not encrypt, and nobody else can open your links. Only on the same machine does `http://localhost:8423` work as well

## Install

```sh
curl -fsSL https://wolfikuproduction.de/srt/share/install.sh | sudo sh
```

The installer first asks for the language: German, English, Chinese or Spanish. It applies to the whole app, its commands and the installer. To change it later, run the installer again and choose “Change language”.

The script first checks your system and shows what it is going to do. It changes nothing until you confirm. At the end you get a setup code for creating the first account in the browser. It is valid for 30 minutes, and `sudo srs code` gives you a new one.

Entry for Caddy:

```
share.example {
    reverse_proxy 127.0.0.1:8423
}
```

## Commands

| Command                             | Effect                                                              |
| ----------------------------------- | ------------------------------------------------------------------- |
| `sudo srs status`                   | Is everything running?                                              |
| `sudo srs update`                   | Backs up, updates and returns to the old version if something fails |
| `sudo srs backup`                   | Back up now                                                         |
| `sudo srs backup --dir /mnt/backup` | Use this folder for backups from now on                             |
| `sudo srs restore FILE`             | Restore a backup                                                    |
| `sudo srs code`                     | New setup code, as long as there is no account                      |
| `sudo srs uninstall`                | Remove. The data stays unless you decide otherwise                  |

## Backup

Every night at 3 a.m. a backup is written to `/var/lib/srs/backup`. It contains the accounts and the encrypted names of your links. **Shared contents are left out on purpose**, otherwise they would still exist after being deleted. After restoring a backup, all links are therefore invalid.

The backups may be kept on storage you do not trust. Always copy the whole folder.

## Forgotten password

During setup you receive a recovery key. It is the only way back if you lose the password. Without both, you can no longer reach your list. Links you have already sent keep working until they are used up or expire.

## What it protects against

- Someone steals the database or a backup: contents, file names and the names of your links stay unreadable.
- The person who runs the server sees user names, times, how often links were opened and approximate sizes, nothing else. Not even whether a link has a password.
- Someone reads an old message with a used-up link: the content has been deleted.

## What it does not protect against

- **Whoever has the whole link can open it.** If someone reads the message you send it in, only a password sent another way helps.
- Whoever has opened the content can copy it or take a photo of it.
- Some messengers fetch links to show a preview. This does not use up the link, because it is only opened with the button.
- Whoever fully controls the server can deliver modified program code and get hold of keys that way. This is true of every web app that encrypts in the browser.
- Malware and malicious extensions in your browser can read along.

## Development

```sh
npm ci
node scripts/build-wasm.mjs
npx vite build apps/share
cargo run -p srs -- init --data .dev/share
cargo run -p srs -- code --data .dev/share
cargo run -p srs -- serve --data .dev/share
```

Then open `http://localhost:8423`. Without a chosen language the app is in German; set `SR_LANG=en` for English. The licences of all libraries are available in the running program under `/licenses.txt`.
