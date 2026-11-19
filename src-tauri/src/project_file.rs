//! EddyCraft v1 binary project: EDDY magic, format version, MessagePack bytes,
//! and a SHA-256 integrity checksum. Legacy plain JSON is never accepted.
use sha2::{Digest, Sha256};
use std::path::Path;

const MAGIC: &[u8; 4] = b"EDDY";
const VERSION: u8 = 1;
const HEADER: usize = 4 + 1 + 4 + 32;
const MAX_PAYLOAD: usize = 32 * 1024 * 1024;

pub(crate) fn validate_extension(path: &Path) -> Result<(), String> {
    if !path.extension().and_then(|s| s.to_str())
        .is_some_and(|s| s.eq_ignore_ascii_case("eddy")) {
        return Err("EddyCraft projects must have the .eddy extension.".into());
    }
    Ok(())
}

fn validate_schema(doc: &serde_json::Value) -> Result<(), String> {
    if doc.get("schemaVersion").and_then(serde_json::Value::as_u64) != Some(2) {
        return Err("Unsupported EddyCraft project schema".into());
    }
    Ok(())
}

pub(crate) fn encode(contents: &str) -> Result<Vec<u8>, String> {
    let doc: serde_json::Value = serde_json::from_str(contents)
        .map_err(|e| format!("Invalid project data: {e}"))?;
    validate_schema(&doc)?;
    let payload = rmp_serde::to_vec_named(&doc)
        .map_err(|e| format!("Could not serialize EddyCraft project: {e}"))?;
    if payload.len() > MAX_PAYLOAD || payload.len() > u32::MAX as usize {
        return Err("EddyCraft project is too large".into());
    }
    let mut bytes = Vec::with_capacity(HEADER + payload.len());
    bytes.extend_from_slice(MAGIC);
    bytes.push(VERSION);
    bytes.extend_from_slice(&(payload.len() as u32).to_le_bytes());
    bytes.extend_from_slice(&Sha256::digest(&payload));
    bytes.extend_from_slice(&payload);
    Ok(bytes)
}

pub(crate) fn decode(bytes: &[u8]) -> Result<String, String> {
    if bytes.len() < HEADER || &bytes[..4] != MAGIC {
        return Err("Not an EddyCraft binary project (.eddy)".into());
    }
    if bytes[4] != VERSION {
        return Err("Unsupported EddyCraft project file version".into());
    }
    let size = u32::from_le_bytes(bytes[5..9].try_into().unwrap()) as usize;
    if size > MAX_PAYLOAD || bytes.len().checked_sub(HEADER) != Some(size) {
        return Err("Invalid or truncated EddyCraft project".into());
    }
    let payload = &bytes[HEADER..];
    if Sha256::digest(payload).as_slice() != &bytes[9..HEADER] {
        return Err("EddyCraft project checksum mismatch".into());
    }
    let doc: serde_json::Value = rmp_serde::from_slice(payload)
        .map_err(|e| format!("Invalid EddyCraft project payload: {e}"))?;
    validate_schema(&doc)?;
    serde_json::to_string(&doc).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> &'static str {
        r#"{"schemaVersion":2,"name":"Chess Robot","pins":[1,2,3],"notes":"ação"}"#
    }

    #[test]
    fn binary_round_trip_preserves_document_and_unicode() {
        let encoded = encode(sample()).unwrap();
        assert!(encoded.starts_with(b"EDDY\x01"));
        let actual: serde_json::Value = serde_json::from_str(&decode(&encoded).unwrap()).unwrap();
        let expected: serde_json::Value = serde_json::from_str(sample()).unwrap();
        assert_eq!(actual, expected);
    }

    #[test]
    fn rejects_plaintext_tampering_and_truncation() {
        assert!(decode(sample().as_bytes()).is_err());
        let mut encoded = encode(sample()).unwrap();
        encoded[HEADER] ^= 0x01;
        assert!(decode(&encoded).unwrap_err().contains("checksum"));
        assert!(decode(&encode(sample()).unwrap()[..HEADER]).is_err());
    }

    #[test]
    fn rejects_other_schema_and_versions() {
        assert!(encode(r#"{"schemaVersion":1}"#).is_err());
        let mut encoded = encode(sample()).unwrap();
        encoded[4] = 2;
        assert!(decode(&encoded).unwrap_err().contains("version"));
    }

    #[test]
    fn refuses_old_extension() {
        assert!(validate_extension(Path::new("A.eddy")).is_ok());
        assert!(validate_extension(Path::new("A.EDDY")).is_ok());
        assert!(validate_extension(Path::new("A.protobo")).is_err());
        assert!(validate_extension(Path::new("A.json")).is_err());
    }
}
