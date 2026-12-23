# Datenformat, Version 1

Ergänzt `SICHERHEIT.md` um die genauen Bytes. Geprüft durch `tests/vectors/v1.json`, das ein eigenständiges Rust-Programm erzeugt und TypeScript und Rust beide nachrechnen. Eine Änderung hier braucht eine neue Versionsnummer und eine Migration.

Zahlen sind vorzeichenlos und big-endian. `||` heißt aneinanderhängen. Benutzer- und Objekt-IDs sind 16 Byte Zufall, geschrieben als 32 kleine Hex-Zeichen. Sonstige Bytes in JSON und Adressen sind base64url ohne Auffüllzeichen.

## Ableitungen

HKDF ist überall HKDF-SHA-256 mit 32 Byte Ausgabe. Ohne Angabe ist das Salz leer.

| Wert | Berechnung |
|---|---|
| Stammschlüssel | Argon2id v1.3 (Passwort in NFKC als UTF-8, Salz 16 Byte, 32 Byte Ausgabe) |
| Anmeldeschlüssel | HKDF(Stammschlüssel, info `secure-rust/v1/auth`) |
| Hüllschlüssel | HKDF(Stammschlüssel, info `secure-rust/v1/wrap`) |
| Anmeldenachweis der Wiederherstellung | HKDF(20 Byte, info `secure-rust/v1/recovery-auth`) |
| Hüllschlüssel der Wiederherstellung | HKDF(20 Byte, info `secure-rust/v1/recovery-wrap`) |
| App-Schlüssel | HKDF(Kontoschlüssel, info `secure-rust/v1/<app>`), app ist `notes`, `gallery`, `share`, `files` oder `tools` |

Der Wiederherstellungsschlüssel sind 20 Byte, je 5 Bit ein Zeichen, höchstwertiges Bit zuerst.

`tools` verschlüsselt, was zu keiner einzelnen App gehört: Einstellungen, zuletzt Benutztes.

## Zusatzdaten (AAD)

`"secure-rust/v1" || 0x00 || Benutzer-ID (16) || Objekt-ID (16) || Blocknummer (u32) || Länge(app) (u8) || app || Länge(Zweck) (u8) || Zweck`

Feste Längen stehen vorn, die beiden Texte tragen ihre Länge. Zwei verschiedene Angaben ergeben deshalb nie dieselben Bytes.

## Hülle

Für Schlüssel und kleine Werte, deren Hüllschlüssel mehrfach benutzt wird:

`0x01 || Nonce (12 Byte Zufall) || AES-256-GCM(Daten)`

| Zweck | Schlüssel | app | Objekt-ID |
|---|---|---|---|
| `password-wrap` | Hüllschlüssel | `account` | 16 Nullbytes |
| `recovery-wrap` | Hüllschlüssel der Wiederherstellung | `account` | 16 Nullbytes |
| `meta-key` | App-Schlüssel | App | Objekt |
| `share-header`, `share-manifest` | siehe Share | `share` | Share-ID |

## Objekt: meta

`0x01 || Hülle(meta-Schlüssel, Zweck meta-key) (61 Byte) || AES-256-GCM(meta-Schlüssel, Nonce(0, letzter), aufgefüllter Inhalt, Zweck meta)`

Der `meta`-Schlüssel ist bei jedem Speichern neu. Aufgefüllter Inhalt: `Länge (u32) || JSON als UTF-8 || Nullbytes`, zusammen 1, 4, 16, 64 oder 256 KiB, 1 oder 4 MiB. Beim Lesen müssen die Auffüllbytes null sein.

## Objekt: Blöcke

Der Blockschlüssel ist ein eigener Zufallsschlüssel und steht im verschlüsselten `meta` als `key` auf oberster Ebene. Der Worker nimmt ihn beim Entschlüsseln heraus, die Oberfläche bekommt ihn nie. So lässt sich `meta` ändern, ohne die Blöcke neu zu verschlüsseln.

- Block `n` enthält 4 MiB Klartext. Der letzte ist mit Nullbytes auf 4 KiB, 256 KiB oder 4 MiB aufgefüllt. Die wahre Länge steht in `meta`. Leerer Inhalt ist ein aufgefüllter Block.
- Nonce: `7 Nullbytes || n (u32) || Kennzeichen (u8)`, das Kennzeichen ist beim letzten Block 1, sonst 0.
- AAD mit Zweck `block` und Blocknummer `n`.
- Fortsetzen nur, wenn die SHA-256-Prüfsumme der ganzen Datei zu der in `meta` passt. Sonst beginnt ein neues Objekt mit neuem Schlüssel.

## Share

Share-ID und Geheimnis sind je 16 Byte Zufall. Die Benutzer-ID in der AAD ist null, weil der Empfänger sie nicht kennt. Das Salz jeder HKDF hier ist die Share-ID.

| Wert | Berechnung |
|---|---|
| Vorschauschlüssel | HKDF(Geheimnis, info `secure-rust/v1/share/header`) |
| Grundlage | Geheimnis, mit Passwort: `Geheimnis || Argon2id(Passwort, Salz aus dem Kopf)` |
| Inhaltsschlüssel | HKDF(Grundlage, info `secure-rust/v1/share/content`) |
| Öffnungsnachweis | HKDF(Grundlage, info `secure-rust/v1/share/open`) |

- **Kopf:** Hülle mit dem Vorschauschlüssel, aufgefüllt auf 1 KiB. Enthält Art, ob ein Passwort nötig ist, dessen Salz und Argon2id-Werte. Vor dem Öffnen lesbar, aber nur mit Link.
- **Verzeichnis:** Hülle mit dem Inhaltsschlüssel, aufgefüllt wie `meta`. Enthält den Text oder Namen, Größen und Lage der Dateien und deren Blockschlüssel.
- **Dateien:** alle hintereinander in einem Strom aus Blöcken wie oben, app `share`, Zweck `block`. Der Server sieht nur die gerundete Gesamtgröße, nicht die Anzahl.
