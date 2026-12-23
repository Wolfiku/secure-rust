//! The two primitives WebCrypto does not offer: Argon2id and a SHA-256 that takes its input in
//! pieces, needed to fingerprint files larger than memory.

use argon2::{Algorithm, Argon2, Params, Version};
use sha2::{Digest, Sha256};
use wasm_bindgen::prelude::*;

const OUTPUT_LEN: usize = 32;

/// Errors carry no detail on purpose, the caller only sees that the parameters were unusable.
pub fn derive(password: &[u8], salt: &[u8], m: u32, t: u32, p: u32) -> Option<Vec<u8>> {
    let params = Params::new(m, t, p, Some(OUTPUT_LEN)).ok()?;
    let mut out = vec![0u8; OUTPUT_LEN];
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(password, salt, &mut out)
        .ok()?;
    Some(out)
}

#[wasm_bindgen]
pub fn argon2id(password: &[u8], salt: &[u8], m: u32, t: u32, p: u32) -> Result<Vec<u8>, JsError> {
    derive(password, salt, m, t, p).ok_or_else(|| JsError::new("key derivation failed"))
}

#[wasm_bindgen]
#[derive(Default)]
pub struct FileHash(Sha256);

#[wasm_bindgen]
impl FileHash {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn update(&mut self, data: &[u8]) {
        self.0.update(data);
    }

    pub fn finish(self) -> Vec<u8> {
        self.0.finalize().to_vec()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hex(bytes: &[u8]) -> String {
        bytes.iter().map(|byte| format!("{byte:02x}")).collect()
    }

    /// Published value from the test suite of the Argon2 reference implementation.
    #[test]
    fn matches_the_reference_implementation() {
        let out = derive(b"password", b"somesalt", 65536, 2, 1).unwrap();
        assert_eq!(
            hex(&out),
            "09316115d5cf24ed5a15a31a3ba326e5cf32edc24702987c02b6566f61913cf7"
        );
    }

    #[test]
    fn rejects_impossible_parameters() {
        assert!(derive(b"password", b"somesalt", 0, 0, 0).is_none());
    }

    #[test]
    fn hashes_in_pieces() {
        let mut hash = FileHash::new();
        hash.update(b"a");
        hash.update(b"bc");
        assert_eq!(
            hex(&hash.finish()),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }
}
