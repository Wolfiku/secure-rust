# Data format, version 1

English translation of [FORMAT.md](../FORMAT.md). If the two differ, the German version applies.

Adds the exact bytes to the [security model](SECURITY-MODEL.md). Checked by `tests/vectors/v1.json`, which an independent Rust program generates and which TypeScript and Rust both recalculate. A change here needs a new version number and a migration.

Numbers are unsigned and big-endian. `||` means concatenation. User and object IDs are 16 random bytes, written as 32 lower-case hex characters. Other bytes in JSON and addresses are base64url without padding.

## Derivations

HKDF is always HKDF-SHA-256 with 32 bytes of output. Unless stated otherwise, the salt is empty.

| Value                 | Calculation                                                                                                 |
| --------------------- | ----------------------------------------------------------------------------------------------------------- |
| Root key              | Argon2id v1.3 (password in NFKC as UTF-8, salt 16 bytes, 32 bytes of output)                                |
| Login key             | HKDF(root key, info `secure-rust/v1/auth`)                                                                  |
| Wrapping key          | HKDF(root key, info `secure-rust/v1/wrap`)                                                                  |
| Recovery login proof  | HKDF(20 bytes, info `secure-rust/v1/recovery-auth`)                                                         |
| Recovery wrapping key | HKDF(20 bytes, info `secure-rust/v1/recovery-wrap`)                                                         |
| App key               | HKDF(account key, info `secure-rust/v1/<app>`), where app is `notes`, `gallery`, `share`, `files` or `tools` |

The recovery key is 20 bytes, 5 bits per character, most significant bit first.

`tools` encrypts what belongs to no single app: settings and recently used items.

## Additional data (AAD)

`"secure-rust/v1" || 0x00 || user ID (16) || object ID (16) || block number (u32) || length(app) (u8) || app || length(purpose) (u8) || purpose`

Fixed lengths come first, and the two texts carry their length. Two different inputs therefore never result in the same bytes.

## Envelope

For keys and small values whose wrapping key is used more than once:

`0x01 || nonce (12 random bytes) || AES-256-GCM(data)`

| Purpose                          | Key                   | app       | Object ID     |
| -------------------------------- | --------------------- | --------- | ------------- |
| `password-wrap`                  | Wrapping key          | `account` | 16 zero bytes |
| `recovery-wrap`                  | Recovery wrapping key | `account` | 16 zero bytes |
| `meta-key`                       | App key               | App       | Object        |
| `share-header`, `share-manifest` | see Share             | `share`   | Share ID      |

## Object: meta

`0x01 || envelope(meta key, purpose meta-key) (61 bytes) || AES-256-GCM(meta key, nonce(0, last), padded content, purpose meta)`

The `meta` key is new every time something is saved. Padded content: `length (u32) || JSON as UTF-8 || zero bytes`, 1, 4, 16, 64 or 256 KiB, 1 or 4 MiB in total. When reading, the padding bytes must be zero.

## Object: blocks

The block key is a random key of its own and is stored in the encrypted `meta` as `key` at the top level. The worker takes it out when decrypting, and the interface never receives it. `meta` can therefore change without encrypting the blocks again.

- Block `n` contains 4 MiB of plain text. The last one is padded with zero bytes to 4 KiB, 256 KiB or 4 MiB. The true length is in `meta`. Empty content is one padded block.
- Nonce: `7 zero bytes || n (u32) || marker (u8)`. The marker is 1 for the last block, otherwise 0.
- AAD with the purpose `block` and block number `n`.
- An upload only continues if the SHA-256 checksum of the whole file matches the one in `meta`. Otherwise a new object with a new key begins.

## Share

The share ID and the secret are 16 random bytes each. The user ID in the AAD is zero, because the recipient does not know it. The salt of every HKDF here is the share ID.

| Value         | Calculation                                                                      |
| ------------- | -------------------------------------------------------------------------------- |
| Preview key   | HKDF(secret, info `secure-rust/v1/share/header`)                                 |
| Base          | Secret, with a password: `secret \|\| Argon2id(password, salt from the header)`  |
| Content key   | HKDF(base, info `secure-rust/v1/share/content`)                                  |
| Opening proof | HKDF(base, info `secure-rust/v1/share/open`)                                     |

- **Header:** envelope with the preview key, padded to 1 KiB. Contains the kind of content, whether a password is needed, its salt and the Argon2id values. Readable before opening, but only with the link.
- **Manifest:** envelope with the content key, padded like `meta`. Contains the text, or the names, sizes and positions of the files and their block key.
- **Files:** all in a row in one stream of blocks as above, app `share`, purpose `block`. The server only sees the rounded total size, not the number of files.
