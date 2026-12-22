//! Módulo de seguridad en backend para HADRON CRM (T-04).
//!
//! Responsabilidades:
//! 1. **Sanitizador de fugas sensibles para PDF comercial**: remueve teléfonos, WhatsApp,
//!    correos electrónicos, códigos internos (`RAIZ-xxxx`, `COD-xxxx`), notas privadas,
//!    datos de propietario/comisión/llaves y enlaces personales sin ocultar campos en pantalla.
//! 2. **Cifrado autenticado portable (`HENC1`) para respaldos `.ZIP` con contraseña opcional**:
//!    PBKDF2-HMAC-SHA256 (100.000 iteraciones) + RFC 8439 ChaCha20 + HMAC-SHA256 (Encrypt-then-MAC).
//! 3. **Base arquitectónica de protección por clave en backend**: derivación y verificación
//!    de contraseña maestra (`vault_key_salt_hex` + `vault_key_check_hash`) lista para
//!    proteger futuros secretos o bases cifradas sin dependencias externas.

use regex::Regex;
use sha2::{Digest, Sha256};
use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

pub const ENCRYPTED_BACKUP_PAYLOAD_NAME: &str = "payload.hadron.enc";
pub const ENCRYPTED_BACKUP_MANIFEST_NAME: &str = "HADRON_ENCRYPTED_MANIFEST.json";
pub const ENCRYPTED_PASSWORD_REQUIRED_ERR: &str = "ENCRYPTED_BACKUP_PASSWORD_REQUIRED";

const ENVELOPE_MAGIC: &[u8; 5] = b"HENC1";
const DEFAULT_PBKDF2_ITERS: u32 = 100_000;
const SALT_LEN: usize = 16;
const NONCE_LEN: usize = 12;
const TAG_LEN: usize = 32;

#[derive(Debug, Clone)]
pub struct SanitizeReport {
    pub cleaned: String,
    pub redacted_count: usize,
}

/// Sanitiza texto comercial para el PDF compartido (colegas/clientes), eliminando
/// teléfonos, WhatsApp, emails, códigos internos, datos privados del propietario y
/// notas internas sin afectar direcciones, precios ni superficies.
pub fn sanitize_commercial_field(raw: &str) -> SanitizeReport {
    if raw.trim().is_empty() {
        return SanitizeReport {
            cleaned: String::new(),
            redacted_count: 0,
        };
    }

    let mut redacted = 0usize;
    let normalized = raw.replace("\r\n", "\n");

    // 1. Filtrar líneas completas que sean notas privadas, propietario, llaves, comisión o DNI/CUIT
    let private_line_re = Regex::new(
        r"(?i)^\s*(?:[\-\*•]\s*)?(?:nota(?:s)?\s+(?:interna|privada)s?|observaci[oó]n(?:es)?\s+(?:interna|privada)s?|privado|interno|propietario|due[ñn]o|llaves|clave\s+alarma|comisi[oó]n|honorarios\s+internos|precio\s+m[ií]nimo|tasaci[oó]n\s+interna|dni|cuit|cuil)\s*[:\-]"
    ).ok();

    let mut kept_lines: Vec<String> = Vec::new();
    for line in normalized.lines() {
        if private_line_re
            .as_ref()
            .map(|re| re.is_match(line))
            .unwrap_or(false)
        {
            redacted += 1;
            continue;
        }
        kept_lines.push(line.to_string());
    }
    let mut text = kept_lines.join("\n");

    // 2. Patrones en línea a remover de forma segura
    let patterns: [&str; 8] = [
        // Notas privadas entre corchetes o paréntesis: [PRIVADO: ...] / (interno: ...)
        r"(?i)\[\s*(?:privado|interno|nota\s+interna|propietario|llaves|comisi[oó]n)[^\]]*\]",
        r"(?i)\(\s*(?:privado|interno|nota\s+interna|propietario|llaves|comisi[oó]n)[^\)]*\)",
        // Códigos internos de inmobiliaria / CRM
        r"(?i)\b(?:RAIZ|COD|HADRON)[-\s]?\d{3,6}\b",
        // Correos electrónicos
        r"(?i)\b[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}\b",
        // Enlaces de WhatsApp / Telegram / redes personales
        r"(?i)(?:https?://)?(?:www\.)?(?:wa\.me|api\.whatsapp\.com|t\.me|instagram\.com|facebook\.com|fb\.me)/[^\s,;]+",
        // Teléfonos con prefijo explícito (Tel / Cel / WhatsApp / Wsp)
        r"(?i)\b(?:tel(?:[eé]fono)?|cel(?:ular)?|whatsapp|wsp|contacto\s+directo)\s*[:\.]?\s*\+?\d[\d\s\-\(\)\.]{6,18}\d",
        // Teléfonos argentinos e internacionales (ej. +54 9 341 555-1234, 0341-421-1234, (0341) 155-123456, 341 512 3456, 15-5123-4567)
        r"(?:\+54\s*9?\s*|\b0?\d{2,4}[\s\-]+\(?15\)?[\s\-]*|\(\d{2,4}\)\s*|\b15[\s\-]+)\d{3,4}[\s\-]*\d{3,4}\b",
        // Teléfonos celulares de 10 dígitos corridos o con separadores (ej. 3415123456 o 341-512-3456)
        r"\b(?:11|2\d{2,3}|3\d{2,3})[\s\-]?\d{3,4}[\s\-]?\d{4}\b",
    ];

    for pat in patterns {
        if let Ok(re) = Regex::new(pat) {
            let count = re.find_iter(&text).count();
            if count > 0 {
                redacted += count;
                text = re.replace_all(&text, "").to_string();
            }
        }
    }

    // 3. Limpiar espacios residuales y líneas vacías múltiples
    let mut out_lines: Vec<String> = Vec::new();
    let mut empty_run = 0usize;
    for line in text.lines() {
        let mut l = line.to_string();
        while l.contains("  ") {
            l = l.replace("  ", " ");
        }
        let trimmed = l.trim().trim_matches(|c| c == '|' || c == '·').trim();
        if trimmed.is_empty() {
            empty_run += 1;
            if empty_run <= 1 && !out_lines.is_empty() {
                out_lines.push(String::new());
            }
        } else {
            empty_run = 0;
            out_lines.push(trimmed.to_string());
        }
    }
    while out_lines.last().map(|l| l.is_empty()).unwrap_or(false) {
        out_lines.pop();
    }

    SanitizeReport {
        cleaned: out_lines.join("\n"),
        redacted_count: redacted,
    }
}

// ============================================================================
// CRIPTOGRAFÍA AUTENTICADA PORTABLE (PBKDF2-HMAC-SHA256 + ChaCha20 + HMAC-SHA256)
// ============================================================================

fn hmac_sha256(key: &[u8], data: &[u8]) -> [u8; 32] {
    let mut k_block = [0u8; 64];
    if key.len() > 64 {
        let hashed = Sha256::digest(key);
        k_block[..32].copy_from_slice(&hashed);
    } else {
        k_block[..key.len()].copy_from_slice(key);
    }
    let mut ipad = [0x36u8; 64];
    let mut opad = [0x5cu8; 64];
    for i in 0..64 {
        ipad[i] ^= k_block[i];
        opad[i] ^= k_block[i];
    }
    let mut inner = Sha256::new();
    inner.update(ipad);
    inner.update(data);
    let inner_digest = inner.finalize();

    let mut outer = Sha256::new();
    outer.update(opad);
    outer.update(inner_digest);
    let out = outer.finalize();
    let mut res = [0u8; 32];
    res.copy_from_slice(&out);
    res
}

fn pbkdf2_hmac_sha256_64(password: &[u8], salt: &[u8], iterations: u32) -> [u8; 64] {
    let iters = iterations.max(1);
    let mut out = [0u8; 64];
    for block_idx in 1u32..=2u32 {
        let mut msg = Vec::with_capacity(salt.len() + 4);
        msg.extend_from_slice(salt);
        msg.extend_from_slice(&block_idx.to_be_bytes());
        let mut u = hmac_sha256(password, &msg);
        let mut t = u;
        for _ in 1..iters {
            u = hmac_sha256(password, &u);
            for j in 0..32 {
                t[j] ^= u[j];
            }
        }
        let start = ((block_idx - 1) as usize) * 32;
        out[start..start + 32].copy_from_slice(&t);
    }
    out
}

#[inline]
fn quarter_round(s: &mut [u32; 16], a: usize, b: usize, c: usize, d: usize) {
    s[a] = s[a].wrapping_add(s[b]);
    s[d] ^= s[a];
    s[d] = s[d].rotate_left(16);
    s[c] = s[c].wrapping_add(s[d]);
    s[b] ^= s[c];
    s[b] = s[b].rotate_left(12);
    s[a] = s[a].wrapping_add(s[b]);
    s[d] ^= s[a];
    s[d] = s[d].rotate_left(8);
    s[c] = s[c].wrapping_add(s[d]);
    s[b] ^= s[c];
    s[b] = s[b].rotate_left(7);
}

fn chacha20_block(key: &[u8; 32], counter: u32, nonce: &[u8; 12]) -> [u8; 64] {
    let mut state = [0u32; 16];
    state[0] = 0x6170_7865;
    state[1] = 0x3320_646e;
    state[2] = 0x7962_2d32;
    state[3] = 0x6b20_6574;
    for i in 0..8 {
        let off = i * 4;
        state[4 + i] = u32::from_le_bytes([key[off], key[off + 1], key[off + 2], key[off + 3]]);
    }
    state[12] = counter;
    state[13] = u32::from_le_bytes([nonce[0], nonce[1], nonce[2], nonce[3]]);
    state[14] = u32::from_le_bytes([nonce[4], nonce[5], nonce[6], nonce[7]]);
    state[15] = u32::from_le_bytes([nonce[8], nonce[9], nonce[10], nonce[11]]);

    let mut working = state;
    for _ in 0..10 {
        quarter_round(&mut working, 0, 4, 8, 12);
        quarter_round(&mut working, 1, 5, 9, 13);
        quarter_round(&mut working, 2, 6, 10, 14);
        quarter_round(&mut working, 3, 7, 11, 15);
        quarter_round(&mut working, 0, 5, 10, 15);
        quarter_round(&mut working, 1, 6, 11, 12);
        quarter_round(&mut working, 2, 7, 8, 13);
        quarter_round(&mut working, 3, 4, 9, 14);
    }
    let mut out = [0u8; 64];
    for i in 0..16 {
        let w = working[i].wrapping_add(state[i]).to_le_bytes();
        out[i * 4..i * 4 + 4].copy_from_slice(&w);
    }
    out
}

fn chacha20_xor(key: &[u8; 32], nonce: &[u8; 12], initial_counter: u32, input: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(input.len());
    let mut counter = initial_counter;
    for chunk in input.chunks(64) {
        let ks = chacha20_block(key, counter, nonce);
        counter = counter.wrapping_add(1);
        for (i, b) in chunk.iter().enumerate() {
            out.push(b ^ ks[i]);
        }
    }
    out
}

fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn generate_random_bytes<const N: usize>() -> [u8; N] {
    let mut hasher = Sha256::new();
    // Entropía del sistema operativo vía RandomState (BCryptGenRandom / getrandom / arc4random)
    for round in 0u64..6 {
        let rs = RandomState::new();
        let mut h = rs.build_hasher();
        h.write_u64(round);
        hasher.update(h.finish().to_le_bytes());
    }
    if let Ok(dur) = SystemTime::now().duration_since(UNIX_EPOCH) {
        hasher.update(dur.as_nanos().to_le_bytes());
    }
    hasher.update(Instant::now().elapsed().as_nanos().to_le_bytes());
    hasher.update(std::process::id().to_le_bytes());

    #[cfg(unix)]
    {
        use std::io::Read;
        if let Ok(mut f) = std::fs::File::open("/dev/urandom") {
            let mut os_buf = [0u8; 32];
            if f.read_exact(&mut os_buf).is_ok() {
                hasher.update(os_buf);
            }
        }
    }

    let seed = hasher.finalize();
    let mut out = [0u8; N];
    let mut filled = 0usize;
    let mut ctr = 0u32;
    while filled < N {
        let mut h = Sha256::new();
        h.update(seed);
        h.update(ctr.to_le_bytes());
        let block = h.finalize();
        let take = (N - filled).min(32);
        out[filled..filled + take].copy_from_slice(&block[..take]);
        filled += take;
        ctr = ctr.wrapping_add(1);
    }
    out
}

fn bytes_to_hex(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write as _;
        let _ = write!(s, "{b:02x}");
    }
    s
}

fn hex_to_bytes(hex: &str) -> Option<Vec<u8>> {
    let clean = hex.trim();
    if clean.len() % 2 != 0 {
        return None;
    }
    let mut out = Vec::with_capacity(clean.len() / 2);
    for i in (0..clean.len()).step_by(2) {
        let b = u8::from_str_radix(&clean[i..i + 2], 16).ok()?;
        out.push(b);
    }
    Some(out)
}

/// Cifra y autentica bytes arbitrarios con una contraseña (formato binario `HENC1`).
pub fn seal_bytes_with_password(plaintext: &[u8], password: &str) -> Result<Vec<u8>, String> {
    let pass = password.trim();
    if pass.len() < 4 {
        return Err("La contraseña debe tener al menos 4 caracteres.".to_string());
    }
    let salt: [u8; SALT_LEN] = generate_random_bytes();
    let nonce: [u8; NONCE_LEN] = generate_random_bytes();
    let derived = pbkdf2_hmac_sha256_64(pass.as_bytes(), &salt, DEFAULT_PBKDF2_ITERS);
    let mut enc_key = [0u8; 32];
    let mut mac_key = [0u8; 32];
    enc_key.copy_from_slice(&derived[..32]);
    mac_key.copy_from_slice(&derived[32..64]);

    let ciphertext = chacha20_xor(&enc_key, &nonce, 1, plaintext);

    let mut out = Vec::with_capacity(
        ENVELOPE_MAGIC.len() + 4 + SALT_LEN + NONCE_LEN + ciphertext.len() + TAG_LEN,
    );
    out.extend_from_slice(ENVELOPE_MAGIC);
    out.extend_from_slice(&DEFAULT_PBKDF2_ITERS.to_be_bytes());
    out.extend_from_slice(&salt);
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&ciphertext);

    let tag = hmac_sha256(&mac_key, &out);
    out.extend_from_slice(&tag);
    Ok(out)
}

/// Descifra y verifica integridad (HMAC-SHA256) de un sobre `HENC1`.
pub fn open_bytes_with_password(blob: &[u8], password: &str) -> Result<Vec<u8>, String> {
    let header_len = ENVELOPE_MAGIC.len() + 4 + SALT_LEN + NONCE_LEN;
    if blob.len() < header_len + TAG_LEN || &blob[..ENVELOPE_MAGIC.len()] != ENVELOPE_MAGIC {
        return Err("El archivo cifrado no tiene un encabezado HADRON válido.".to_string());
    }
    let pass = password.trim();
    if pass.is_empty() {
        return Err(ENCRYPTED_PASSWORD_REQUIRED_ERR.to_string());
    }
    let iters = u32::from_be_bytes([blob[5], blob[6], blob[7], blob[8]]);
    if iters == 0 || iters > 2_000_000 {
        return Err("Parámetros de derivación de clave inválidos.".to_string());
    }
    let salt = &blob[9..9 + SALT_LEN];
    let nonce_slice = &blob[9 + SALT_LEN..header_len];
    let mut nonce = [0u8; NONCE_LEN];
    nonce.copy_from_slice(nonce_slice);

    let mac_pos = blob.len() - TAG_LEN;
    let body = &blob[..mac_pos];
    let stored_tag = &blob[mac_pos..];
    let ciphertext = &blob[header_len..mac_pos];

    let derived = pbkdf2_hmac_sha256_64(pass.as_bytes(), salt, iters);
    let mut enc_key = [0u8; 32];
    let mut mac_key = [0u8; 32];
    enc_key.copy_from_slice(&derived[..32]);
    mac_key.copy_from_slice(&derived[32..64]);

    let expected_tag = hmac_sha256(&mac_key, body);
    if !ct_eq(&expected_tag, stored_tag) {
        return Err("Contraseña incorrecta o archivo de respaldo dañado.".to_string());
    }

    Ok(chacha20_xor(&enc_key, &nonce, 1, ciphertext))
}

/// Base arquitectónica para protección por clave en backend:
/// genera `(salt_hex, check_hash_hex)` sin guardar jamás la contraseña en texto plano.
#[allow(dead_code)]
pub fn create_vault_key_verifier(passphrase: &str) -> Result<(String, String), String> {
    let pass = passphrase.trim();
    if pass.len() < 4 {
        return Err("La clave debe tener al menos 4 caracteres.".to_string());
    }
    let salt: [u8; SALT_LEN] = generate_random_bytes();
    let derived = pbkdf2_hmac_sha256_64(pass.as_bytes(), &salt, DEFAULT_PBKDF2_ITERS);
    let check = Sha256::digest(derived);
    Ok((bytes_to_hex(&salt), bytes_to_hex(&check)))
}

/// Verifica una contraseña contra el verificador almacenado en backend (en tiempo constante).
#[allow(dead_code)]
pub fn verify_vault_passphrase(passphrase: &str, salt_hex: &str, check_hash_hex: &str) -> bool {
    let Some(salt) = hex_to_bytes(salt_hex) else {
        return false;
    };
    let Some(expected) = hex_to_bytes(check_hash_hex) else {
        return false;
    };
    let derived = pbkdf2_hmac_sha256_64(passphrase.trim().as_bytes(), &salt, DEFAULT_PBKDF2_ITERS);
    let actual = Sha256::digest(derived);
    ct_eq(&actual, &expected)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn commercial_sanitizer_removes_sensitive_leaks_and_preserves_property_facts() {
        let raw = concat!(
            "Departamento 2 dormitorios en Bv. Oroño 1450, Rosario. 82 m2 totales. Valor U$D 135.000.\n",
            "Propietario: Juan Pérez (Tel: +54 9 11 5555-0199)\n",
            "Nota interna: baja hasta 125.000 si paga contado.\n",
            "Contacto agente: ventas@ejemplo.com.ar o 011-5555-0198 / wa.me/5491155550199\n",
            "Código RAIZ-2286 [PRIVADO: llaves en portería]. Luminoso con balcón al frente."
        );
        let rep = sanitize_commercial_field(raw);
        assert!(rep.redacted_count >= 5);
        assert!(rep.cleaned.contains("Bv. Oroño 1450"));
        assert!(rep.cleaned.contains("82 m2"));
        assert!(rep.cleaned.contains("135.000"));
        assert!(rep.cleaned.contains("Luminoso con balcón al frente."));
        assert!(!rep.cleaned.contains("Juan Pérez"));
        assert!(!rep.cleaned.contains("5555-0199"));
        assert!(!rep.cleaned.contains("ventas@ejemplo.com.ar"));
        assert!(!rep.cleaned.contains("RAIZ-2286"));
        assert!(!rep.cleaned.contains("llaves en portería"));
        assert!(!rep.cleaned.contains("baja hasta 125.000"));
    }

    #[test]
    fn authenticated_encryption_roundtrip_and_tamper_rejection() {
        let payload = b"HADRON_ZIP_CONTENT_0123456789_SECRETO";
        let sealed = seal_bytes_with_password(payload, "ClaveSegura2026!").expect("seal");
        assert_ne!(sealed.as_slice(), payload.as_slice());

        let opened = open_bytes_with_password(&sealed, "ClaveSegura2026!").expect("open");
        assert_eq!(opened.as_slice(), payload.as_slice());

        assert!(open_bytes_with_password(&sealed, "OtraClave").is_err());

        let mut tampered = sealed.clone();
        let mid = tampered.len() / 2;
        tampered[mid] ^= 0x01;
        assert!(open_bytes_with_password(&tampered, "ClaveSegura2026!").is_err());
    }

    #[test]
    fn vault_key_verifier_roundtrip() {
        let (salt, hash) = create_vault_key_verifier("MiClaveMaestra").expect("verifier");
        assert!(verify_vault_passphrase("MiClaveMaestra", &salt, &hash));
        assert!(!verify_vault_passphrase("ClaveErronea", &salt, &hash));
    }
}
