# Security model

English translation of [SICHERHEIT.md](../SICHERHEIT.md). If the two differ, the German version applies.

Binding for all apps.

## What it protects against

| Case                                      | Protection                                                                          |
| ----------------------------------------- | ----------------------------------------------------------------------------------- |
| Someone steals database, files or backups | Contents, titles, names, folders, albums and thumbnails stay unreadable             |
| The administrator is curious              | They see user names, times, numbers of items and rounded sizes, nothing else        |
| Someone guesses passwords                 | Argon2id and throttling of failed attempts                                          |
| A device is left unattended               | Automatic locking removes the keys from memory                                      |

## What it does not protect against

The README has to say this honestly, not only this document:

- Whoever fully controls the server can deliver modified program code the next time the app loads and get hold of passwords that way. This is true of every web app that encrypts.
- Malware or malicious extensions in the user's browser.
- Weak passwords if the database is stolen.
- The server can deliver old versions again or hold objects back.

## Keys

```
password + salt --Argon2id--> root key --HKDF--> login key     (goes to the server)
                                       --HKDF--> wrapping key  (stays in the browser)

account key: 256 random bits, generated once during setup
  wrapped with the wrapping key
  wrapped with a key derived from the recovery key

account key --HKDF "secure-rust/v1/notes"--> app key (likewise gallery, share, files, tools)
the app key wraps a random key of its own for every object
```

- **Argon2id:** starts at 64 MiB, 3 passes, parallelism 1. The values are stored per account so that they can be raised later. To be measured on an older phone. The client rejects values below this minimum, so that a manipulated server cannot lower them.
- **Salt:** 16 random bytes per account. If someone asks for an unknown user name, the server returns a salt that never changes, derived from a server secret. This way it does not reveal who has an account.
- **Login key:** the server only stores its SHA-256 hash and compares in constant time. The password itself never leaves the browser.
- **Changing the password:** the account key is wrapped again, contents stay untouched. All other sessions end.
- **Recovery key:** 8 groups of 4 characters from the alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, so 160 bits. Spaces, hyphens and upper or lower case do not matter when entering it. HKDF derives a separate login proof and a separate wrapping key from it. After use, a new one is issued.
- **The same HKDF labels in the single apps and in Tools.** Otherwise Tools could not take over an existing installation.

## Contents

- **AES-256-GCM through WebCrypto.** Every stored version gets a new random key. A key never encrypts two different versions, so no nonce repeats.
- **Blocks:** 4 MiB, with a nonce made of the block number and a marker for the last block. Swapped, missing and truncated blocks must be noticed when reading.
- **Additional data (AAD):** format version, user ID, app, object ID, purpose and block number. The server therefore cannot deliver an object under another ID. When Tools takes over an installation, user and object IDs must stay the same.
- **Rounded sizes:** the last block is padded to 4 KiB, 256 KiB or 4 MiB. The true length is stored encrypted in `meta`.
- **Trash in Files:** only the browser knows the deadline. It deletes expired items after unlocking. The server learns nothing about the trash.
- **Recently used items, favourites, settings:** encrypted objects as well, no log on the server.

## Share

- Link: `https://<address>/s/<id>#<secret>`. The ID has at least 96 random bits, the secret 128 bits. The part after `#` never reaches the server.
- HKDF derives a content key and an opening proof from the secret. The server only stores the hash of the proof.
- A third, separate key derived from the secret opens only the header: the kind of content, whether a password is needed, and its salt. The recipient page can therefore show both before opening, without the server learning about it. The exact bytes are in [FORMAT.md](FORMAT.md).
- **With a password**, Argon2id(password) also goes into both derivations. A wrong password results in a wrong proof and does not use up the link. Failed attempts are limited per link.
- **Opening is a POST after clicking “Open now”.** Merely loading the page must not use up anything, otherwise previews in messengers would delete one-time links.
- Checking and counting happen in one transaction. Two simultaneous openings of a one-time link must not both succeed.
- After opening there is a short-lived download token, so that an interrupted download can continue. The content is deleted after that, or after one hour at the latest.
- So that “Copy” works in “My links”, the secret is stored encrypted in the sender's account.
- Recipient pages: `Referrer-Policy: no-referrer`, not cached, closed to search engines. The part after `#` is removed from the address bar after it has been read.
- “Expired”, “opened” and “never existed” give the same answer.

## Browser

- Keys live only in a worker, as non-exportable `CryptoKey` where possible. No localStorage and no IndexedDB for keys. After reloading, the app is locked and asks for the password.
- Locking applies to all open tabs. Running uploads may finish with their own object keys while the interface is locked.
- CSP without inline scripts and inline styles: `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob:; media-src blob:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`. For PDF previews, only the bare minimum is added, with a reason.
- Markdown without raw HTML and without pictures from other servers, links only with `https`, `http` and `mailto`.
- **Never run foreign files in the app's own origin.** HTML and SVG are only shown as text or downloaded. An open `blob:` address with HTML would otherwise have access to the app. Previews only for pictures, text, Markdown, PDF, audio and video.
- Clipboard: a note that copied keys stay there.

## Server

- The session is a cookie with `HttpOnly`, `Secure`, `SameSite=Strict`, stored in the database only as a hash. Writing requests check `Origin`.
- Every query filters by `user_id`. There are separate tests for this with two users, for every endpoint.
- Failed attempts are throttled by account and address together, with growing pauses. Locking the account alone would let strangers lock someone out. `X-Forwarded-For` is only trusted from the configured proxy.
- **Setup code:** usable once, valid for 30 minutes, stored only as a hash, 10 attempts at most. The first account cannot be created without it.
- **Invitation:** at least 128 random bits, usable once, 48 hours, bound to the user name.
- Logs without request bodies, without cookies, without complete share IDs.
- The service runs as a user of its own with a restricted systemd unit.
- Backups contain database and blocks in a matching state. They use `VACUUM INTO` or the backup API of SQLite first and never copy the running file. Share contents are not backed up.

## Evidence

- Fixed test vectors for every derivation and every format, checked in Rust and TypeScript.
- A browser test creates contents with a conspicuous word in every app and then searches the database, blocks, backup and logs for it. It must not appear anywhere.
- Tests for modified, swapped and truncated blocks.
- Before recommending the software to others, someone independent should review the encryption. The README says so, and until then the software is called a beta.
