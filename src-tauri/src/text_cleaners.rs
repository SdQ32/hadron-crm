//! Motor de limpieza de textos inmobiliarios y filtrado anti-fantasma.
//!
//! Responsabilidades:
//! - Normalizar unidades rotas de PDF/HTML (`m\n2` -> `m²`).
//! - Depurar servicios detallados eliminando etiquetas pegadas como `Otros:` y duplicados.
//! - Separar especificaciones técnicas evitando duplicación con `Superficies`.
//! - Recortar pies de portal, widgets de mapas, cláusulas legales y firmas de inmobiliaria
//!   que suelen contaminar la descripción al importar desde portales.
//! - Bloquear archivos auxiliares del navegador (`*_files/f.txt`, Closure Library) para
//!   evitar la creación de propiedades fantasma.

use crate::constants::{TEXT_MIN_REAL_ESTATE_SIGNALS, TEXT_NON_PROP_SAMPLE_CHARS};
use regex::Regex;
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::{OnceLock, RwLock};

/// Compila y cachea una expresión regular estática una sola vez por proceso.
pub fn cached_regex(pattern: &'static str) -> Regex {
    static CACHE: OnceLock<RwLock<HashMap<&'static str, Regex>>> = OnceLock::new();
    let cache = CACHE.get_or_init(|| RwLock::new(HashMap::new()));
    if let Ok(guard) = cache.read() {
        if let Some(r) = guard.get(pattern) {
            return r.clone();
        }
    }
    let compiled = Regex::new(pattern).expect("Invalid static regex pattern");
    if let Ok(mut guard) = cache.write() {
        guard.insert(pattern, compiled.clone());
    }
    compiled
}

/// Unifica saltos rotos en unidades de superficie (`m\n2`, `m2` -> `m²`).
pub fn normalize_m2_breaks(raw: &str) -> String {
    let s = raw.replace("\r\n", "\n");
    let s = cached_regex(r"(?i)\bm\s*\n+\s*2\b")
        .replace_all(&s, "m²")
        .to_string();
    cached_regex(r"(?i)\bm2\b")
        .replace_all(&s, "m²")
        .to_string()
}

/// Limpia la lista de servicios eliminando etiquetas `Otros:` (incluso pegadas) y duplicados.
pub fn clean_services_text(raw: &str) -> String {
    if raw.trim().is_empty() {
        return String::new();
    }
    let normalized = normalize_m2_breaks(raw);
    let split_glued = cached_regex(r"(?i)(?:Otros|Adicionales|Ambientes|Comodidades)\s*:\s*")
        .replace_all(&normalized, " | ")
        .to_string();
    let mut seen: HashSet<String> = HashSet::new();
    let mut items: Vec<String> = Vec::new();
    for tok in cached_regex(r"\s*(?:\||·|•|\n| - |,|;)\s*").split(&split_glued) {
        let clean = tok
            .trim()
            .trim_matches(|c: char| c == '-' || c == ':' || c == '.' || c == '·' || c == '•')
            .trim()
            .to_string();
        let low = clean.to_lowercase();
        if clean.len() < 2
            || low == "otros"
            || low == "servicios"
            || low == "adicionales"
            || low.starts_with("compartir")
            || low.starts_with("imprimir")
            || low.contains("whatsapp")
            || low.contains("adinco")
        {
            continue;
        }
        if seen.insert(low) {
            items.push(clean);
        }
    }
    items.join(" · ")
}

/// Depura el bloque de características evitando duplicar líneas ya presentes en `surfaces`.
pub fn clean_specs_text(raw: &str, surfaces: &str) -> String {
    if raw.trim().is_empty() {
        return String::new();
    }
    let norm = normalize_m2_breaks(raw);
    let surf_low = normalize_m2_breaks(surfaces).to_lowercase();
    let mut seen: HashSet<String> = HashSet::new();
    let mut out_lines: Vec<String> = Vec::new();

    for line in norm.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let low = trimmed.to_lowercase();
        if low == "superficies" || low == "superﬁcies" {
            break;
        }
        if low.starts_with("compartir")
            || low.starts_with("imprimir")
            || low.contains("whatsapp")
            || low.contains("adinco")
            || low.contains("openstreetmap")
        {
            continue;
        }
        if !surf_low.is_empty()
            && (low.starts_with("sup.")
                || low.starts_with("superficie")
                || low.starts_with("fondo libre")
                || low.starts_with("medida del terreno"))
            && surf_low.contains(&low)
        {
            continue;
        }
        if seen.insert(low) {
            out_lines.push(trimmed.to_string());
        }
    }
    out_lines.join("\n")
}

/// Recorta pies de portal, mapas, cláusulas legales y firmas de inmobiliaria en la descripción.
pub fn sanitize_property_description(raw: &str) -> String {
    if raw.trim().is_empty() {
        return String::new();
    }
    let norm = normalize_m2_breaks(raw);
    let stop_markers = [
        "los datos de las publicaciones deber",
        "toda la información y medidas provistas",
        "toda la informacion y medidas provistas",
        "fotografías no vinculantes",
        "fotografias no vinculantes",
        "te brindamos un servicio distinto",
        "nota importante:",
        "adinco ©",
        "openstreetmap",
        "estado de la propiedad:",
        "superficie total:",
        "código aviso:",
        "codigo aviso:",
        "contactar por whatsapp",
        "software inmobiliario",
        "al enviar estás aceptando",
        "al enviar estas aceptando",
        "cumpliendo sueños",
        "casa central",
        "lunes a viernes",
        "propiedades similares",
        "propiedades relacionadas",
        "consultá por esta propiedad",
        "consulta por esta propiedad",
    ];
    let phone_or_email_re =
        cached_regex(r"(?i)^(?:\+?\d[\d\s\-]{7,}|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})$");
    let map_ctrl_re = cached_regex(r"^\+\s*[−\-]$");
    let broker_license_re = cached_regex(r"(?i)\b(?:cci|cucicba|cmcpsi)\s*mat\.?\s*\d+");

    let mut seen: HashSet<String> = HashSet::new();
    let mut kept: Vec<String> = Vec::new();
    for line in norm.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let low = trimmed.to_lowercase();
        if low == "ubicación" || low == "ubicacion" || low == "compartir" || low == "imprimir" {
            if !kept.is_empty() {
                break;
            }
            continue;
        }
        if map_ctrl_re.is_match(trimmed)
            || stop_markers.iter().any(|m| low.contains(m))
            || broker_license_re.is_match(trimmed)
            || low.contains("servicios inmobiliarios")
        {
            if !kept.is_empty() {
                break;
            }
            continue;
        }
        if phone_or_email_re.is_match(trimmed) {
            continue;
        }
        if seen.insert(low) {
            kept.push(trimmed.to_string());
        }
    }
    kept.join("\n")
}

/// Determina si una ruta pertenece a carpetas auxiliares de navegador o internas de HADRON.
pub fn is_auxiliary_asset_path(path: &Path) -> bool {
    for comp in path.components() {
        let s = comp.as_os_str().to_string_lossy().to_lowercase();
        if s.ends_with("_files")
            || s.ends_with("_archivos")
            || s.ends_with("_ficheros")
            || s == "archivo_frio"
            || s == "backups_manuales"
            || s == "backups_db"
            || s == "__macosx"
            || s == "node_modules"
            || s == ".git"
        {
            return true;
        }
    }
    false
}

/// Detecta archivos de script/sistema (`f.txt`, Closure Library, logs) que no son fichas inmobiliarias.
pub fn is_non_property_content(raw: &str, filename: &str, is_txt: bool) -> bool {
    let low_name = filename.to_lowercase();
    if low_name == "f.txt"
        || low_name == "robots.txt"
        || low_name == "license.txt"
        || low_name == "readme.txt"
        || low_name == "leeme_resumen_cartera.txt"
        || low_name.starts_with("crm_inmobiliario")
    {
        return true;
    }
    let sample: String = raw.chars().take(TEXT_NON_PROP_SAMPLE_CHARS).collect();
    let low = sample.to_lowercase();
    if low.contains("copyright the closure library authors")
        || low.contains("goog.provide(")
        || low.contains("goog.module(")
        || low.contains("duration-50")
        || (raw.len() < 800 && (low.contains("recaptcha") || low.contains("googletagmanager")))
    {
        return true;
    }
    if is_txt {
        let signals = [
            "venta",
            "alquiler",
            "dormitorio",
            "ambiente",
            "m2",
            "m²",
            "u$d",
            "usd",
            "expensas",
            "cochera",
            "balcón",
            "balcon",
            "departamento",
            "casa",
            "terreno",
            "local",
            "ubicación",
            "ubicacion",
            "dirección",
            "direccion",
            "superficie",
            "baño",
            "bano",
            "propiedad",
        ];
        let full_low = raw.to_lowercase();
        let hits = signals.iter().filter(|k| full_low.contains(**k)).count();
        if hits < TEXT_MIN_REAL_ESTATE_SIGNALS {
            return true;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_clean_services_strips_glued_otros_and_dedupes() {
        let raw = "Agua Corriente - Cloacas - VideocableOtros: Amueblado - Parrilla - Patio - Cloacas";
        let cleaned = clean_services_text(raw);
        assert!(!cleaned.contains("Otros"));
        assert!(cleaned.contains("Videocable · Amueblado"));
        assert_eq!(cleaned.matches("Cloacas").count(), 1);
    }

    #[test]
    fn test_sanitize_description_cuts_portal_and_legal_footer() {
        let raw = "Casa de 3 dormitorios con patio y parrilla.\nPLANTA BAJA: Living comedor amplio.\nLos datos de las publicaciones deberán ser corroborados en la visita.\nUbicación\n+ −\nAdinco © OpenStreetMap\nContactar por WhatsApp";
        let cleaned = sanitize_property_description(raw);
        assert!(cleaned.contains("Living comedor amplio."));
        assert!(!cleaned.contains("OpenStreetMap"));
        assert!(!cleaned.contains("WhatsApp"));
        assert!(!cleaned.contains("corroborados"));
    }

    #[test]
    fn test_clean_specs_fixes_m2_and_dedupes_surfaces() {
        let raw = "Dormitorio/s: 3\nBaño/s: 2\nSuperficies\nSup. total: 217 m\n2";
        let cleaned = clean_specs_text(raw, "Sup. total: 217 m²");
        assert!(cleaned.contains("Dormitorio/s: 3"));
        assert!(!cleaned.contains("Superficies"));
        assert!(!cleaned.contains("217"));
    }

    #[test]
    fn test_blocks_closure_library_and_auxiliary_paths() {
        assert!(is_auxiliary_asset_path(Path::new("Downloads/Venta_files/f.txt")));
        assert!(!is_auxiliary_asset_path(Path::new("Downloads/Venta.html")));
        assert!(is_non_property_content(
            "// Copyright The Closure Library Authors. DURATION-50",
            "f.txt",
            true
        ));
    }

    #[test]
    fn test_allows_real_property_txt() {
        let sheet = "Venta Departamento 2 dormitorios con balcón. Superficie 68 m2. U$D 95.000.";
        assert!(!is_non_property_content(sheet, "ficha_centro.txt", true));
    }
}
