//! Second implementation of the data format, written from docs/FORMAT.md and not from the
//! TypeScript code. `cargo run -p format-vectors` writes the file, `cargo test` compares.
//! Every key and password in here is a published test value.

use aes_gcm::{Aes256Gcm, KeyInit, aead::Aead, aead::Payload};
use argon2::{Algorithm, Argon2, Params, Version};
use hkdf::Hkdf;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

const BLOCK: usize = 4 * 1024 * 1024;

fn argon(password: &str, salt: &[u8]) -> [u8; 32] {
    let mut out = [0; 32];
    Argon2::new(
        Algorithm::Argon2id,
        Version::V0x13,
        Params::new(65536, 3, 1, Some(32)).unwrap(),
    )
    .hash_password_into(password.as_bytes(), salt, &mut out)
    .unwrap();
    out
}

fn hkdf(ikm: &[u8], salt: &[u8], info: &str) -> [u8; 32] {
    let mut out = [0; 32];
    Hkdf::<Sha256>::new(Some(salt), ikm)
        .expand(info.as_bytes(), &mut out)
        .unwrap();
    out
}

fn aad(user: &[u8; 16], object: &[u8; 16], app: &str, purpose: &str, block: u32) -> Vec<u8> {
    let mut out = b"secure-rust/v1\0".to_vec();
    out.extend(user);
    out.extend(object);
    out.extend(block.to_be_bytes());
    out.push(app.len() as u8);
    out.extend(app.as_bytes());
    out.push(purpose.len() as u8);
    out.extend(purpose.as_bytes());
    out
}

fn gcm(key: &[u8; 32], nonce: &[u8; 12], data: &[u8], aad: &[u8]) -> Vec<u8> {
    Aes256Gcm::new(key.into())
        .encrypt(nonce.into(), Payload { msg: data, aad })
        .unwrap()
}

fn envelope(key: &[u8; 32], nonce: &[u8; 12], data: &[u8], aad: &[u8]) -> Vec<u8> {
    let mut out = vec![1];
    out.extend(nonce);
    out.extend(gcm(key, nonce, data, aad));
    out
}

fn block_nonce(index: u32, last: bool) -> [u8; 12] {
    let mut out = [0; 12];
    out[7..11].copy_from_slice(&index.to_be_bytes());
    out[11] = last as u8;
    out
}

fn pad(data: &[u8], size: usize) -> Vec<u8> {
    let mut out = (data.len() as u32).to_be_bytes().to_vec();
    out.extend(data);
    assert!(out.len() <= size);
    out.resize(size, 0);
    out
}

fn recovery_text(secret: &[u8; 20]) -> String {
    let alphabet = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let bits: Vec<u8> = secret
        .iter()
        .flat_map(|byte| (0..8).rev().map(move |shift| (byte >> shift) & 1))
        .collect();
    let chars: Vec<u8> = bits
        .chunks(5)
        .map(|five| alphabet[five.iter().fold(0, |acc, bit| acc * 2 + *bit as usize)])
        .collect();
    chars
        .chunks(4)
        .map(|group| String::from_utf8(group.to_vec()).unwrap())
        .collect::<Vec<_>>()
        .join(" ")
}

fn sequence<const N: usize>(start: u8) -> [u8; N] {
    std::array::from_fn(|i| start.wrapping_add(i as u8))
}

fn digest(data: &[u8]) -> String {
    hex::encode(Sha256::digest(data))
}

/// Deterministic filler that both sides can produce, the byte at position i is i * 31 + i / 251.
fn filler(length: usize) -> Vec<u8> {
    (0..length)
        .map(|i| ((i * 31 + i / 251) % 256) as u8)
        .collect()
}

fn build() -> Value {
    let user: [u8; 16] = sequence(0x10);
    let object: [u8; 16] = sequence(0x40);
    let zero = [0u8; 16];
    let salt: [u8; 16] = sequence(0xa0);
    let nonce: [u8; 12] = sequence(0x70);
    let account_key: [u8; 32] = sequence(0xc0);
    let recovery: [u8; 20] = sequence(0x05);

    // The composed form of the text. The TypeScript side also feeds in the decomposed form.
    let password = "Prüfwort für Testvektoren";
    let root = argon(password, &salt);
    let wrap = hkdf(&root, b"", "secure-rust/v1/wrap");
    let recovery_wrap = hkdf(&recovery, b"", "secure-rust/v1/recovery-wrap");

    let app_keys: serde_json::Map<String, Value> = ["notes", "gallery", "share", "files", "tools"]
        .iter()
        .map(|app| {
            let key = hkdf(&account_key, b"", &format!("secure-rust/v1/{app}"));
            // App keys are not exportable in the browser, so each one is checked by a sealed value.
            let sealed = envelope(
                &key,
                &nonce,
                b"probe",
                &aad(&user, &object, app, "meta-key", 0),
            );
            (app.to_string(), json!(hex::encode(sealed)))
        })
        .collect();

    let meta_key: [u8; 32] = sequence(0x21);
    let notes_key = hkdf(&account_key, b"", "secure-rust/v1/notes");
    let meta_text = r#"{"v":1,"title":"Grüße","text":"Zeile"}"#;
    let mut meta = vec![1];
    meta.extend(envelope(
        &notes_key,
        &nonce,
        &meta_key,
        &aad(&user, &object, "notes", "meta-key", 0),
    ));
    meta.extend(gcm(
        &meta_key,
        &block_nonce(0, true),
        &pad(meta_text.as_bytes(), 1024),
        &aad(&user, &object, "notes", "meta", 0),
    ));

    let block_key: [u8; 32] = sequence(0x33);
    let content = filler(BLOCK + 5000);
    let mut tail = content[BLOCK..].to_vec();
    tail.resize(256 * 1024, 0);
    let blocks = [
        gcm(
            &block_key,
            &block_nonce(0, false),
            &content[..BLOCK],
            &aad(&user, &object, "files", "block", 0),
        ),
        gcm(
            &block_key,
            &block_nonce(1, true),
            &tail,
            &aad(&user, &object, "files", "block", 1),
        ),
    ];
    let empty_block = gcm(
        &block_key,
        &block_nonce(0, true),
        &[0; 4096],
        &aad(&user, &object, "files", "block", 0),
    );

    let share_id: [u8; 16] = sequence(0x90);
    let secret: [u8; 16] = sequence(0xe0);
    let header_text = r#"{"v":1,"kind":"text"}"#;
    let header = envelope(
        &hkdf(&secret, &share_id, "secure-rust/v1/share/header"),
        &nonce,
        &pad(header_text.as_bytes(), 1024),
        &aad(&zero, &share_id, "share", "share-header", 0),
    );
    let manifest_text = r#"{"v":1,"text":"Nur einmal lesen"}"#;
    let manifest = |base: &[u8]| {
        envelope(
            &hkdf(base, &share_id, "secure-rust/v1/share/content"),
            &nonce,
            &pad(manifest_text.as_bytes(), 1024),
            &aad(&zero, &share_id, "share", "share-manifest", 0),
        )
    };
    let link_password = "Linkwort";
    let with_password = [&secret[..], &argon(link_password, &salt)[..]].concat();
    let proof = |base: &[u8]| hex::encode(hkdf(base, &share_id, "secure-rust/v1/share/open"));

    json!({
        "comment": "Written by crates/format-vectors. Test values only.",
        "userId": hex::encode(user),
        "objectId": hex::encode(object),
        "nonce": hex::encode(nonce),
        "accountKey": hex::encode(account_key),
        "password": {
            "text": password,
            "salt": hex::encode(salt),
            "m": 65536, "t": 3, "p": 1,
            "auth": hex::encode(hkdf(&root, b"", "secure-rust/v1/auth")),
            "wrapped": hex::encode(envelope(&wrap, &nonce, &account_key, &aad(&user, &zero, "account", "password-wrap", 0))),
        },
        "recovery": {
            "secret": hex::encode(recovery),
            "text": recovery_text(&recovery),
            "auth": hex::encode(hkdf(&recovery, b"", "secure-rust/v1/recovery-auth")),
            "wrapped": hex::encode(envelope(&recovery_wrap, &nonce, &account_key, &aad(&user, &zero, "account", "recovery-wrap", 0))),
        },
        "appProbes": app_keys,
        "meta": { "app": "notes", "key": hex::encode(meta_key), "json": meta_text, "blob": hex::encode(meta) },
        "blocks": {
            "app": "files",
            "key": hex::encode(block_key),
            "length": content.len(),
            "plainSha256": digest(&content),
            "sha256": [digest(&blocks[0]), digest(&blocks[1])],
            "emptySha256": digest(&empty_block),
        },
        "share": {
            "id": hex::encode(share_id),
            "secret": hex::encode(secret),
            "headerJson": header_text,
            "header": hex::encode(header),
            "manifestJson": manifest_text,
            "manifest": hex::encode(manifest(&secret)),
            "proof": proof(&secret),
            "linkPassword": { "text": link_password, "salt": hex::encode(salt), "manifest": hex::encode(manifest(&with_password)), "proof": proof(&with_password) },
        },
    })
}

fn path() -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/vectors/v1.json")
}

fn main() {
    let text = serde_json::to_string_pretty(&build()).unwrap() + "\n";
    std::fs::write(path(), text).unwrap();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stored_vectors_match() {
        let stored: Value =
            serde_json::from_str(&std::fs::read_to_string(path()).unwrap()).unwrap();
        assert_eq!(stored, build());
    }

    /// RFC 5869, test case 1, so that an error in the shared HKDF call would show up here.
    #[test]
    fn hkdf_matches_the_rfc() {
        let mut out = [0u8; 42];
        Hkdf::<Sha256>::new(Some(&sequence::<13>(0)), &[0x0b; 22])
            .expand(&sequence::<10>(0xf0), &mut out)
            .unwrap();
        assert_eq!(
            hex::encode(out),
            "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865"
        );
    }
}
