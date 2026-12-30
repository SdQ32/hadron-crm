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

/// Unifica saltos rotos en unidades de superficie (`m\n2`, `m2` -> `m²`) y ligaduras PDF (`ﬁ`/`ﬂ`).
pub fn normalize_m2_breaks(raw: &str) -> String {
    let s = raw
        .replace("\r\n", "\n")
        .replace('\u{fb01}', "fi")
        .replace('\u{fb02}', "fl");
    let s = cached_regex(r"(?i)\bm\s*\n+\s*2\b")
        .replace_all(&s, "m²")
        .to_string();
    cached_regex(r"(?i)\bm2\b")
        .replace_all(&s, "m²")
        .to_string()
}

/// Desconcatena etiquetas inmobiliarias pegadas sin espacio ni salto de línea
/// (ej.: `Dormitorios: 3Baños: 2Sup. total: 120 m²Superficie cubierta: 85 m²`).
pub fn deconcatenate_real_estate_text(raw: &str) -> String {
    if raw.trim().is_empty() {
        return String::new();
    }
    let norm = normalize_m2_breaks(raw);
    // Reparar cortes erróneos como "Acondicionador de | aire"
    let fixed_phrases = cached_regex(r"(?i)Acondicionador\s+de\s*\|\s*aire")
        .replace_all(&norm, "Acondicionador de aire")
        .to_string();
    const KEYS_PAT: &str = r"(?:Superficies\s+y\s+medidas|Superficie\s+y\s+medidas|Superficies|Superficie\s+total|Superficie\s+cubierta|Superficie\s+semicubierta|Superficie\s+descubierta|Superficie\s+terreno|Superficie\s+del\s+terreno|Superficie\s+del\s+lote|Superficie\s+de\s+lote|Superficie\s+exclusiva|Superficie\s+propia|Superficie\s+construida|Superficie\s+edificada|Superficie\s+[uú]til|Superficie\s+com[uú]n|Sup\.\s*total|Sup\.\s*cubierta|Sup\.\s*semicubierta|Sup\.\s*descubierta|Sup\.\s*terreno|Sup\.\s*lote|Medidas\s+del\s+terreno|Medida\s+del\s+terreno|Medidas\s+del\s+lote|Medida\s+frente|Medida\s+fondo|Metros\s+de\s+frente|Metros\s+de\s+fondo|Largo\s+del\s+terreno|Ancho\s+del\s+terreno|Frente\s+del\s+terreno|Fondo\s+del\s+terreno|Fondo\s+libre|Frente\s+y\s+fondo|Frente\s*:|Fondo\s*:|Largo\s*:|Ancho\s*:|Dormitorio/s|Dormitorios|Ba[nñ]o/s|Ba[nñ]os|Toilette/s|Toilettes|Ambiente/s|Ambientes|Cochera/s|Cocheras|Antig[uü]edad|Cant\.\s*plantas|Cantidad\s+de\s+plantas|Orientaci[oó]n|Disposici[oó]n|Luminosidad|Apto\s+cr[eé]dito|Acepta\s+permuta|Permuta\s*:|Apto\s+prof\.?|Apto\s+profesional|Estado\s*:|Agua\s+caliente|Calefacci[oó]n)";
    static RE1: OnceLock<Regex> = OnceLock::new();
    static RE2: OnceLock<Regex> = OnceLock::new();
    static RE3: OnceLock<Regex> = OnceLock::new();
    let re = RE1.get_or_init(|| {
        Regex::new(&format!(r"(?i)([^\n\s])({KEYS_PAT})")).expect("valid RE1")
    });
    let step1 = re.replace_all(&fixed_phrases, "$1\n$2").to_string();
    let re2 = RE2.get_or_init(|| {
        Regex::new(&format!(
            r"(?i)(m²|m2|\bmts?\b|\bm\b|a[nñ]os|\bS[ií]\b|\bNo\b|Muy\s+bueno|Excelente|Bueno|Regular|A\s+estrenar|Norte|Sur|Este|Oeste)\s+({KEYS_PAT})"
        ))
        .expect("valid RE2")
    });
    let step2 = re2.replace_all(&step1, "$1\n$2").to_string();
    // Solo separar número + etiqueta si la etiqueta viene con ':' (ej. "Dormitorios: 3 Baños: 2"),
    // preservando frases naturales como "2 dormitorios" o "3 ambientes".
    let re3 = RE3.get_or_init(|| {
        Regex::new(&format!(r"(?i)(\d+)\s+({KEYS_PAT}\s*:)"))
            .expect("valid RE3")
    });
    let step3 = re3.replace_all(&step2, "$1\n$2").to_string();
    normalize_m2_breaks(&step3)
}

fn is_surface_header(low: &str) -> bool {
    matches!(
        low.trim_end_matches(':').trim(),
        "superficies"
            | "superficies y medidas"
            | "superficie y medidas"
            | "medidas"
            | "dimensiones"
            | "medidas del terreno"
            | "medidas del lote"
    )
}

fn is_non_surface_header(low: &str) -> bool {
    matches!(
        low.trim_end_matches(':').trim(),
        "servicios"
            | "servicios disponibles"
            | "comodidades y servicios"
            | "amenities"
            | "descripción"
            | "descripcion"
            | "ubicación"
            | "ubicacion"
            | "otros"
            | "adicionales"
    )
}

fn is_surface_measurement_line(low: &str) -> bool {
    if low.starts_with("sup.")
        || low.starts_with("sup ")
        || low.starts_with("superficie")
        || low.starts_with("fondo libre")
        || low.starts_with("fondo del terreno")
        || low.starts_with("frente del terreno")
        || low.starts_with("largo del terreno")
        || low.starts_with("ancho del terreno")
        || low.starts_with("medida del terreno")
        || low.starts_with("medidas del terreno")
        || low.starts_with("medidas del lote")
        || low.starts_with("medida del lote")
        || low.starts_with("medida frente")
        || low.starts_with("medida fondo")
        || low.starts_with("metros de frente")
        || low.starts_with("metros de fondo")
        || low.starts_with("frente:")
        || low.starts_with("frente ")
        || low.starts_with("fondo:")
        || low.starts_with("fondo ")
        || low.starts_with("largo:")
        || low.starts_with("largo ")
        || low.starts_with("ancho:")
        || low.starts_with("ancho ")
        || low.starts_with("terreno:")
        || low.starts_with("lote:")
        || low.starts_with("dimensiones:")
        || low.starts_with("medidas:")
    {
        return true;
    }
    if cached_regex(r"(?i)\b\d+(?:[.,]\d+)?\s*(?:m²|m2|ha|hect[aá]reas?)\b").is_match(low) {
        return true;
    }
    if cached_regex(r"(?i)\b\d+(?:[.,]\d+)?\s*(?:m|mts?|metros?)?\s*[x×]\s*\d+(?:[.,]\d+)?\s*(?:m|mts?|metros?)?\b").is_match(low)
        && (low.contains("terreno") || low.contains("lote") || low.contains("frente") || low.contains("fondo") || low.contains("medida") || low.contains("m") || low.len() <= 28)
    {
        return true;
    }
    false
}

/// Enriquecimiento inteligente de superficies y medidas desde la descripción.
/// - Detecta medidas lineales explícitas (frente/ancho, fondo/largo, `X x Y m`).
/// - Detecta superficies etiquetadas (total, cubierta, semicubierta, descubierta, terreno/lote).
/// - Si la descripción menciona una superficie numérica (ej. `300m2` / `300 m²`) sin especificar tipo
///   o que no coincide con los valores ya cargados, la agrega advertida con `??` para verificación.
pub fn enrich_surfaces_with_description_measurements(current_surfaces: &str, description: &str) -> String {
    let desc_norm = normalize_m2_breaks(description);
    if desc_norm.trim().is_empty() {
        return current_surfaces.to_string();
    }
    let mut out: Vec<String> = current_surfaces
        .lines()
        .map(|l| l.trim().to_string())
        .filter(|l| !l.is_empty())
        .collect();
    let mut existing_nums: HashSet<String> = HashSet::new();
    let num_re = cached_regex(r"\d+(?:[.,]\d+)?");
    for ln in &out {
        for m in num_re.find_iter(ln) {
            existing_nums.insert(m.as_str().replace(',', "."));
        }
    }
    let existing_low = out.join("\n").to_lowercase();
    let mut added_keys: HashSet<String> = HashSet::new();

    // 1. Medidas de terreno `X x Y` en la descripción (ej. "lote de 10 x 30 m", "terreno 8,66 x 25")
    let has_dims = existing_low.contains(" x ")
        || existing_low.contains("×")
        || (existing_low.contains("frente") && existing_low.contains("fondo"))
        || (existing_low.contains("ancho") && existing_low.contains("largo"));
    if !has_dims {
        let dim_re = cached_regex(
            r"(?i)(?:terreno|lote|medidas?|frente\s*(?:y|x)\s*fondo|mide|de)\s*(?:de\s+)?(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:m|mts?|metros?)?\s*[x×]\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:m|mts?|metros?)?\b",
        );
        if let Some(cap) = dim_re.captures(&desc_norm) {
            let a = cap[1].trim();
            let b = cap[2].trim();
            let av = a.replace(',', ".").parse::<f64>().unwrap_or(0.0);
            let bv = b.replace(',', ".").parse::<f64>().unwrap_or(0.0);
            if av >= 3.0 && bv >= 4.0 && av <= 500.0 && bv <= 500.0 {
                let line = format!("Medidas del terreno: {a} x {b} m");
                if added_keys.insert(line.to_lowercase()) {
                    out.push(line);
                }
                existing_nums.insert(a.replace(',', "."));
                existing_nums.insert(b.replace(',', "."));
            }
        }
    }

    // 2. Frente / Ancho y Fondo / Largo explícitos en descripción
    if !existing_low.contains("frente") && !existing_low.contains("ancho") {
        let frente_re = cached_regex(
            r"(?i)(?:(?:frente|ancho)(?:\s+de|\s*[:=])\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:m|mts?|metros?)\b|\b(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:m|mts?|metros?)\s+de\s+(?:frente|ancho)\b)",
        );
        if let Some(cap) = frente_re.captures(&desc_norm) {
            if let Some(m) = cap.get(1).or_else(|| cap.get(2)) {
                let val = m.as_str().trim();
                let line = format!("Frente / Ancho: {val} m");
                if added_keys.insert(line.to_lowercase()) {
                    out.push(line);
                }
            }
        }
    }
    if !existing_low.contains("fondo") && !existing_low.contains("largo") {
        let fondo_re = cached_regex(
            r"(?i)(?:(?:fondo|largo)(?:\s+de|\s*[:=])\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:m|mts?|metros?)\b|\b(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:m|mts?|metros?)\s+de\s+(?:fondo|largo)\b)",
        );
        if let Some(cap) = fondo_re.captures(&desc_norm) {
            if let Some(m) = cap.get(1).or_else(|| cap.get(2)) {
                let val = m.as_str().trim();
                let line = format!("Fondo / Largo: {val} m");
                if added_keys.insert(line.to_lowercase()) {
                    out.push(line);
                }
            }
        }
    }

    // 3. Superficies en m² mencionadas en la descripción (etiquetadas o dudosas marcadas con `??`)
    let m2_re = cached_regex(r"(?i)([^\n.;,]{0,42})\b(\d{1,5}(?:[.,]\d{1,2})?)\s*(?:m²|m2|metros?\s+cuadrados?)\b([^\n.;,]{0,32})");
    for cap in m2_re.captures_iter(&desc_norm) {
        let before = cap.get(1).map(|m| m.as_str()).unwrap_or("").to_lowercase();
        let num_raw = cap.get(2).map(|m| m.as_str()).unwrap_or("").trim();
        let after = cap.get(3).map(|m| m.as_str()).unwrap_or("").to_lowercase();
        let norm_num = num_raw.replace(',', ".");
        let parsed_val = norm_num.parse::<f64>().unwrap_or(0.0);
        if parsed_val < 8.0 || parsed_val > 50_000.0 {
            continue;
        }
        if existing_nums.contains(&norm_num) {
            continue;
        }
        let ctx = format!("{before} {after}");
        let label_opt = if ctx.contains("semicub") || ctx.contains("semi cub") {
            Some("Sup. semicubierta")
        } else if ctx.contains("descub") {
            Some("Sup. descubierta")
        } else if ctx.contains("cubiert") || ctx.contains("edificad") || ctx.contains("construid") {
            Some("Sup. cubierta")
        } else if ctx.contains("terreno") || ctx.contains("lote") || ctx.contains("parcela") {
            Some("Sup. terreno")
        } else if ctx.contains("total") {
            Some("Sup. total")
        } else if ctx.contains("exclusiv") || ctx.contains("propi") {
            Some("Sup. exclusiva")
        } else {
            None
        };
        let line = match label_opt {
            Some(lbl) => format!("{lbl}: {num_raw} m² (desde descripción ??)"),
            None => format!("Sup. en descripción: {num_raw} m² ?? (verificar si es total/cubierta/terreno)"),
        };
        if added_keys.insert(line.to_lowercase()) {
            out.push(line);
            existing_nums.insert(norm_num);
        }
    }

    out.join("\n")
}

/// Desconcatena y separa `Características` y `Superficies y medidas`:
/// Normaliza una línea de superficie a una clave semántica `(bucket, valor_numérico)` para
/// evitar duplicados como `"300 m² tot."` y `"Sup. total: 300 m²"`, o `"119 m² Cubierta"` y `"Sup. Cubierta: 119 m²"`.
fn canonical_surface_key_and_label(raw: &str) -> Option<(String, String)> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains('?') || trimmed.contains('¿') {
        return None;
    }
    // Descartar etiquetas sueltas sin ningún dígito (ej. "Sup. Total", "Ancho del terreno")
    if !trimmed.chars().any(|c| c.is_ascii_digit()) {
        return None;
    }
    let low = fold_spanish_accents(&trimmed.to_lowercase());
    let has_label_colon = trimmed.contains(':');
    // Medidas "9 x 20" / "10 x 30 m"
    if let Some(cap) = cached_regex(r"(\d+(?:[.,]\d+)?)\s*(?:m|mts?)?\s*[x×]\s*(\d+(?:[.,]\d+)?)").captures(&low) {
        let a = cap[1].replace(',', ".");
        let b = cap[2].replace(',', ".");
        return Some((format!("dims:{a}x{b}"), trimmed.to_string()));
    }
    let num = cached_regex(r"(\d+(?:[.,]\d+)?)")
        .captures(&low)
        .map(|c| c[1].replace('.', "").replace(',', "."))
        .unwrap_or_default();
    if num.is_empty() {
        return None;
    }
    let pick_label = |fallback: String| -> String {
        if has_label_colon { trimmed.to_string() } else { fallback }
    };
    if low.contains("semicub") {
        return Some((format!("semicubierta:{num}"), pick_label(format!("Sup. semicubierta: {num} m²"))));
    }
    if low.contains("descub") {
        return Some((format!("descubierta:{num}"), pick_label(format!("Sup. descubierta: {num} m²"))));
    }
    if low.contains("cubiert") || low.contains("cub.") || low.ends_with(" cub") {
        return Some((format!("cubierta:{num}"), pick_label(format!("Sup. cubierta: {num} m²"))));
    }
    if low.contains("terreno") || low.contains("lote") {
        if low.contains("ancho") || low.contains("frente") {
            return Some((format!("ancho:{num}"), pick_label(format!("Frente / Ancho: {num} m"))));
        }
        if low.contains("largo") || low.contains("fondo") {
            return Some((format!("largo:{num}"), pick_label(format!("Fondo / Largo: {num} m"))));
        }
        return Some((format!("terreno:{num}"), pick_label(format!("Sup. terreno: {num} m²"))));
    }
    if low.contains("frente") || low.contains("ancho") {
        return Some((format!("ancho:{num}"), pick_label(format!("Frente / Ancho: {num} m"))));
    }
    if low.contains("fondo") || low.contains("largo") {
        return Some((format!("largo:{num}"), pick_label(format!("Fondo / Largo: {num} m"))));
    }
    if low.contains("total") || low.contains("tot.") || low.ends_with(" tot") {
        return Some((format!("total:{num}"), pick_label(format!("Sup. total: {num} m²"))));
    }
    Some((format!("raw:{low}"), trimmed.to_string()))
}

/// Limpia, separa y deduplica características y superficies/medidas de forma universal.
/// Filtra ruido de UI/formularios/menús, re-empareja pares `Etiqueta | Valor` separados
/// (ej. Propia) y deduplica superficies semánticamente (`300 m² tot.` == `Sup. total: 300 m²`).
pub fn split_and_clean_features_and_surfaces(raw_features: &str, raw_surfaces: &str) -> (String, String) {
    let feat_norm = deconcatenate_real_estate_text(raw_features);
    let surf_norm = deconcatenate_real_estate_text(raw_surfaces);

    let mut seen_surf: HashSet<String> = HashSet::new();
    let mut out_surf: Vec<String> = Vec::new();
    let mut seen_feat: HashSet<String> = HashSet::new();
    let mut out_feat: Vec<String> = Vec::new();

    let is_ui_noise = |low_raw: &str| -> bool {
        let low = fold_spanish_accents(low_raw);
        low.contains('?')
            || low.contains('¿')
            || low.starts_with('@')
            || low.contains("@gmail")
            || low.contains("@hotmail")
            || low.contains("@yahoo")
            || low.contains("@outlook")
            || low.starts_with("compartir")
            || low.starts_with("imprimir")
            || low.contains("whatsapp")
            || low.contains("adinco")
            || low.contains("argenprop")
            || low.contains("zonaprop")
            || low.contains("mercadolibre")
            || low.contains("mercado libre")
            || low.contains("openstreetmap")
            || low.contains("ocultar aviso")
            || low.contains("mostrar aviso")
            || low.contains("agregar comentario")
            || low.contains("sigue disponible")
            || low.contains("nunca te pediremos")
            || low.contains("codigos de verificacion")
            || low.starts_with("identificador")
            || low.starts_with("...")
            || low.contains("celulares y smartphones")
            || low.contains("accesorios para celulares")
            || low.contains("repuestos de celulares")
            || low.contains("componentes de pc")
            || low.contains("tablets y accesorios")
            || low.contains("conectividad y redes")
            || low.contains("monitores y accesorios")
            || low.contains("camaras digitales")
            || low.contains("accesorios para camaras")
            || low.contains("filmadoras")
            || low.contains("accesorios para audio")
            || low.contains("componentes electronicos")
            || low.contains("drones y accesorios")
            || low.contains("audio para vehiculos")
            || low.contains("para playstation")
            || low.contains("para nintendo")
            || low == "impresion"
            || low == "pc"
            || low == "audio"
            || low == "televisores"
            || low == "videojuegos"
            || low == "venta"
            || low == "alquiler"
            || low == "en venta"
            || low == "en alquiler"
            || low == "santa fe"
            || low == "rosario"
            || low == "datos basicos"
            || low == "instalaciones"
            || low == "caracteristicas"
            || low == "caracteristicas de la propiedad"
            || low == "caracteristicas del edificio"
            || low == "caracteristicas generales"
            || low == "servicios del edificio"
            || low == "datos del edificio"
            || low == "informacion del edificio"
            || low == "rentas municipales"
            || low == "impuestos municipales"
            || low == "tasa municipal"
            || low == "impuestos"
            || low == "tgi"
            || low == "api"
            || low == "aguas santafesinas"
            || low == "otros datos"
            || low == "adicionales"
            || low == "comodidades"
            || low == "generales"
            || low == "detalles"
            || low == "detalles de la propiedad"
            || low == "informacion basica"
            || low == "informacion general"
            || low == "ficha tecnica"
            || low == "ambientes"
            || low == "servicios"
            || low == "descripcion"
            || low == "ubicacion"
            || low == "inicio"
            || low == "propiedades"
            || low == "emprendimientos"
            || low == "tasaciones"
            || low == "la empresa"
            || low == "contacto"
            || low.starts_with("codigo aviso")
            || low.starts_with("codigo de aviso")
            || low.starts_with("codigo:")
            || low.starts_with("cod.:")
            || low.starts_with("cod:")
            || low.starts_with("ref.:")
            || low.starts_with("ref:")
            || low.starts_with("id aviso")
            || cached_regex(r"^(?:casa(?:\s+de\s+pasillo)?|departamento|depto|ph|terreno|lote|local|oficina|galpon|cochera|campo|quinta|duplex|triplex)\s+en\s+(?:venta|alquiler)\b")
                .is_match(&low)
    };

    let push_surface = |candidate: &str, seen_s: &mut HashSet<String>, out_s: &mut Vec<String>| {
        // Dividir líneas pegadas tipo "Sup. Cubierta: 119 m²: Sup. Total: 300 m²" sin look-ahead (compatible con regex Rust)
        let split_glued = cached_regex(r"(?i)(?:m²|m2)\s*:\s*(sup\.|superficie|frente|fondo|largo|ancho)")
            .replace_all(candidate, " m²\n$1")
            .to_string();
        for piece in split_glued.lines() {
            let p = piece.trim();
            if p.is_empty() {
                continue;
            }
            let low = p.to_lowercase();
            if is_surface_header(&low) || is_ui_noise(&low) {
                continue;
            }
            if let Some((canon_key, nice_label)) = canonical_surface_key_and_label(p) {
                if seen_s.insert(canon_key) {
                    out_s.push(nice_label);
                }
            }
        }
    };

    // Re-emparejar superficies cuando la etiqueta y el valor vienen en líneas separadas (ej. "Sup. total:\n150 m²")
    let surf_raw_lines: Vec<&str> = surf_norm.lines().map(|l| l.trim()).filter(|l| !l.is_empty()).collect();
    let mut surf_stitched: Vec<String> = Vec::with_capacity(surf_raw_lines.len());
    let mut si = 0usize;
    while si < surf_raw_lines.len() {
        let cur = surf_raw_lines[si];
        let cur_low = fold_spanish_accents(&cur.trim_end_matches(':').to_lowercase());
        let looks_surf_lbl = (cur.ends_with(':') || matches!(cur_low.as_str(), "sup. total" | "sup. cubierta" | "sup. semicubierta" | "sup. descubierta" | "sup. terreno" | "sup. del terreno" | "superficie total" | "superficie cubierta" | "superficie semicubierta" | "superficie descubierta" | "superficie terreno" | "superficie del terreno" | "frente" | "fondo" | "largo" | "ancho"))
            && !cur.chars().any(|c| c.is_ascii_digit());
        if looks_surf_lbl && si + 1 < surf_raw_lines.len() {
            let nxt = surf_raw_lines[si + 1];
            if nxt.chars().any(|c| c.is_ascii_digit()) && nxt.len() <= 28 && !nxt.contains(':') {
                surf_stitched.push(format!("{}: {}", cur.trim_end_matches(':').trim(), nxt));
                si += 2;
                continue;
            }
        }
        surf_stitched.push(cur.to_string());
        si += 1;
    }
    for line in &surf_stitched {
        push_surface(line, &mut seen_surf, &mut out_surf);
    }

    // Recolectar tokens de características y re-emparejar pares separados tipo "Condición | Muy Bueno" (Propia)
    let raw_tokens: Vec<String> = feat_norm
        .lines()
        .flat_map(|ln| ln.split('|'))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    let is_standalone_label = |s: &str| -> bool {
        let low = fold_spanish_accents(&s.trim().trim_end_matches(':').to_lowercase());
        matches!(
            low.as_str(),
            "condicion"
                | "estado"
                | "orientacion"
                | "tipo de construccion"
                | "tipo de edificacion"
                | "tipo de piso"
                | "tipo de techo"
                | "tipo de garage"
                | "tipo de unidad"
                | "tipo de operacion"
                | "situacion"
                | "luminosidad"
                | "antiguedad"
                | "agua caliente"
                | "calefaccion"
                | "plantas"
                | "cocheras"
                | "sup. total"
                | "sup. cubierta"
                | "sup. del terreno"
                | "ancho del terreno"
                | "largo del terreno"
                | "medidas de terreno"
                | "medidas del terreno"
                | "identificador"
        )
    };

    let mut paired_tokens: Vec<String> = Vec::with_capacity(raw_tokens.len());
    let mut i = 0;
    while i < raw_tokens.len() {
        let cur = &raw_tokens[i];
        let cur_low = fold_spanish_accents(&cur.trim().trim_end_matches(':').to_lowercase());
        if cur_low == "identificador" {
            // Saltar "Identificador" y su número siguiente (ej. "505139")
            if i + 1 < raw_tokens.len() && raw_tokens[i + 1].chars().all(|c| c.is_ascii_digit() || c == '-') {
                i += 2;
                continue;
            }
            i += 1;
            continue;
        }
        if !cur.contains(':') && is_standalone_label(cur) && i + 1 < raw_tokens.len() {
            let next = &raw_tokens[i + 1];
            if !next.contains(':') && !is_standalone_label(next) && next.len() <= 45 {
                paired_tokens.push(format!("{}: {}", cur.trim_end_matches(':'), next.trim()));
                i += 2;
                continue;
            }
        }
        paired_tokens.push(cur.clone());
        i += 1;
    }

    let mut in_surface_block = false;
    for tok in paired_tokens {
        let trimmed = tok.trim();
        if trimmed.is_empty() {
            continue;
        }
        let low = trimmed.to_lowercase();
        if is_ui_noise(&low) {
            continue;
        }
        // Descartar valores sueltos sin etiqueta que solo sean un número de ID (5+ dígitos)
        if trimmed.len() >= 5 && trimmed.chars().all(|c| c.is_ascii_digit()) {
            continue;
        }
        if is_surface_header(&low) {
            in_surface_block = true;
            continue;
        }
        if is_non_surface_header(&low) {
            in_surface_block = false;
            continue;
        }
        if in_surface_block || is_surface_measurement_line(&low) {
            push_surface(trimmed, &mut seen_surf, &mut out_surf);
            continue;
        }
        if seen_feat.insert(low) {
            out_feat.push(trimmed.to_string());
        }
    }

    (out_feat.join(" | "), out_surf.join("\n"))
}

/// Limpia la lista de servicios eliminando etiquetas `Otros:` (incluso pegadas),
/// servicios negativos (`Gas natural: No`, `Sin gas`, `✗ Gas`), pies legales/inmobiliaria y duplicados.
pub fn clean_services_text(raw: &str) -> String {
    if raw.trim().is_empty() {
        return String::new();
    }
    let normalized = normalize_m2_breaks(raw);
    let split_glued = cached_regex(r"(?i)(?:Instalaciones|Servicios(?:\s+del\s+edificio)?|Amenities|Otros|Adicionales|Ambientes|Comodidades)\s*:\s*")
        .replace_all(&normalized, " | ")
        .to_string();
    let neg_suffix_re = cached_regex(
        r"(?i)(?::\s*(?:no|no\s+posee|no\s+tiene|no\s+disponible|sin|sin\s+conexi[oó]n|inactivo|ninguno)|\(\s*no\s*\)|\s+-\s+no)$",
    );
    let pos_suffix_re = cached_regex(r"(?i):\s*(?:s[ií]|disponible|conectado|activo)$");
    let mut seen: HashSet<String> = HashSet::new();
    let mut items: Vec<String> = Vec::new();
    for tok in cached_regex(r"\s*(?:\||·|•|\n| - |,|;)\s*").split(&split_glued) {
        let raw_tok = tok.trim();
        let low_raw = raw_tok.to_lowercase();
        if low_raw.starts_with('✗')
            || low_raw.starts_with('✘')
            || low_raw.starts_with("× ")
            || low_raw.starts_with("sin ")
            || low_raw.starts_with("no tiene ")
            || low_raw.starts_with("no posee ")
            || low_raw.starts_with("no dispone")
            || low_raw.starts_with("no cuenta con ")
            || neg_suffix_re.is_match(&low_raw)
        {
            continue;
        }
        let stripped_pos = pos_suffix_re.replace(raw_tok, "").to_string();
        let clean = stripped_pos
            .trim()
            .trim_matches(|c: char| c == '-' || c == ':' || c == '.' || c == '·' || c == '•' || c == '✓' || c == '✔' || c == ')')
            .trim()
            .to_string();
        let low = clean.to_lowercase();
        let folded = fold_spanish_accents(&low);
        let uppercase_letters = clean.chars().filter(|c| c.is_uppercase()).count();
        let is_all_caps_slogan = uppercase_letters >= 10 && clean.split_whitespace().count() >= 2 && clean == clean.to_uppercase();
        let is_portal_junk = clean.len() > 42
            || clean.contains('?')
            || clean.contains('¿')
            || clean.contains('©')
            || is_all_caps_slogan
            || folded.contains("publicar aviso")
            || folded.contains("valua tu propiedad")
            || folded.contains("comprar en pozo")
            || folded.contains("otras operaciones")
            || folded.contains("otras provincias")
            || folded.contains("emprendimientos")
            || folded.contains("mas tipos")
            || folded.contains("propiedades e inmuebles")
            || folded.contains("en alquiler")
            || folded.contains("en venta")
            || folded.contains("capital federal")
            || folded.contains("gba ")
            || folded.contains("recamaras")
            || folded.contains("estacionamientos")
            || folded.contains("que necesito")
            || folded.contains("razones para")
            || folded.contains("numeros de")
            || folded.contains("servicios inmobiliarios")
            || folded.contains("cci mat")
            || folded.contains("te brindamos")
            || folded.contains("expresados")
            || folded.contains("leer menos")
            || folded.contains("leer mas")
            || folded.contains("corroborados")
            || folded.contains("aproximadas")
            || folded.contains("contractual")
            || folded.contains("anunciante")
            || folded.contains("calificaciones")
            || folded.contains("visualizaciones")
            || folded.contains("vendida")
            || folded.contains("reservada")
            || folded.contains("contactar")
            || folded.contains("otros motivos")
            || folded.contains("publicado hace")
            || folded.contains("ver mas")
            || folded.contains("ver telefono")
            || folded.contains("zonaprop")
            || folded.contains("argenprop")
            || folded.contains("mercadolibre")
            || folded.contains("adinco")
            || folded.contains("arrepentimiento")
            || folded.contains("baja de servicios")
            || folded.contains("defensa de")
            || folded.contains("consumidor")
            || folded.contains("reclamos")
            || folded.contains("denuncias")
            || folded.contains("consultas")
            || folded.contains("adhesion")
            || folded.contains("ley n")
            || folded.contains("copyright")
            || folded.contains("privacidad")
            || folded.starts_with("etc")
            || folded.starts_with("nivel ")
            || folded.starts_with("ver ")
            || folded == "favorito"
            || folded == "otros servicios"
            || folded == "api"
            || folded == "tgi"
            || folded == "aguas"
            || folded == "alquilar"
            || folded == "temporal"
            || folded == "comprar"
            || folded == "ambientes"
            || folded == "cocina"
            || folded == "comedor"
            || folded == "living"
            || folded == "living comedor"
            || folded == "paises"
            || folded == "seguinos"
            || folded == "apps"
            || folded == "e-mail"
            || folded == "email"
            || folded == "acepto";
        let is_valid_service = cached_regex(
            r"(?i)\b(?:agua|gas|luz|electricidad|energia|cloacas?|desagues?|pavimento|asfalto|internet|wi-?fi|fibra|cable|videocable|telefono|calefaccion|caldera|losa\s+radiante|piso\s+radiante|radiador(?:es)?|estufas?|tiro\s+balanceado|termotanque|calefon|aire\s+acondicionado|splits?|extractor(?:es)?|seguridad|vigilancia|camaras?|alarmas?|porteria|encargado|control\s+de\s+acceso|porton|cerco|grupo\s+electrogeno|ascensor(?:es)?|piletas?|piscinas?|parrillas?|parrilleros?|quinchos?|solarium|gimnasio|gym|sum|usos\s+multiples|sauna|jacuzzi|hidromasajes?|laundry|lavaderos?|coworking|bicicleteros?|bauleras?|cocheras?|garages?|garajes?|jardin(?:es)?|parque|patios?|terrazas?|balcon(?:es)?|galerias?|decks?|fogon(?:es)?|aberturas|dvh|doble\s+vidrio|placards?|placares|vestidor(?:es)?|riego|amueblad[oa]s?|amoblad[oa]s?|cocina\s+equipada|muebles\s+de\s+cocina|apto\s+mascotas|mascotas|apto\s+profesional|profesional|rampas?|accesibilidad|juegos|canchas?|microcine|domotica|solar|bombas?|cisternas?|tanques?|hogar|salamandra|ventilador(?:es)?|rejas|persianas?|cortinas?|mosquiteros?|blindada|cerradura|bodegas?|despensa|dependencia|altillo|entrepiso|sotano|vivienda\s+multifamiliar|pozo\s+ciego|red\s+cloacal|tv)\b",
        )
        .is_match(&folded);
        if is_portal_junk
            || !is_valid_service
            || clean.len() < 2
            || low == "no"
            || low == "si"
            || low == "sí"
            || low == "servicios"
            || low == "otros"
        {
            continue;
        }
        if seen.insert(low) {
            items.push(clean);
        }
    }
    items.join(" · ")
}

/// Depura los servicios y aplica verificación contextual contra falsos positivos
/// (por ejemplo, quita `Gas` / `Gas natural` si la ficha indica explícitamente `sin gas` o `100% eléctrico`).
pub fn clean_services_with_context(raw_services: &str, description: &str, features: &str) -> String {
    let cleaned = clean_services_text(raw_services);
    if cleaned.is_empty() {
        return cleaned;
    }
    let ctx = format!("{description}\n{features}").to_lowercase();
    let no_gas_re = cached_regex(
        r"(?i)\b(?:sin\s+gas|no\s+tiene\s+gas|no\s+posee\s+gas|no\s+cuenta\s+con\s+gas|sin\s+conexi[oó]n\s+de\s+gas|100%\s*el[eé]ctric[oa]|todo\s+el[eé]ctric[oa]|totalmente\s+el[eé]ctric[oa]|edificio\s+el[eé]ctrico)\b",
    );
    let has_gas_override_re = cached_regex(r"(?i)\b(?:con\s+gas\s+natural|gas\s+natural\s+instalado|gas\s+natural\s+conectado)\b");
    if no_gas_re.is_match(&ctx) && !has_gas_override_re.is_match(&ctx) {
        let filtered: Vec<&str> = cleaned
            .split(" · ")
            .filter(|item| {
                let low = item.trim().to_lowercase();
                !(low == "gas" || low == "gas natural" || low == "gas de red" || low == "gas envasado")
            })
            .collect();
        return filtered.join(" · ");
    }
    cleaned
}

/// Detecta servicios básicos, instalaciones y amenities de edificio mencionados explícitamente
/// en la descripción o características (respetando negaciones como "sin gas" o "sin ascensor").
pub fn extract_services_and_amenities_from_text(description: &str, features: &str) -> String {
    let ctx = format!("{features}\n{description}");
    let norm = fold_spanish_accents(&ctx);
    let mut found: Vec<&'static str> = Vec::new();

    let rules: [(&'static str, &[&str], &[&str]); 26] = [
        ("Agua corriente", &["agua corriente", "agua potable", "agua de red"], &["sin agua"]),
        ("Gas natural", &["gas natural", "gas de red", "con gas"], &["sin gas", "no tiene gas", "no posee gas", "100% electric", "todo electric", "edificio electrico"]),
        ("Cloacas", &["cloaca", "cloacas", "desague cloacal"], &["sin cloaca", "sin cloacas"]),
        ("Electricidad", &["electricidad", "energia electrica", "luz electrica"], &["sin luz", "sin electricidad"]),
        ("Pavimento", &["pavimento", "calle pavimentada", "asfalto", "calle asfaltada"], &["sin pavimento", "sin asfalto"]),
        ("Internet / WiFi", &["internet", "wi-fi", "wifi", "fibra optica"], &["sin internet"]),
        ("Ascensor", &["ascensor", "ascensores"], &["sin ascensor", "por escalera"]),
        ("SUM", &["salon de usos multiples", "s.u.m", " sum ", " sum,", " sum.", "y sum"], &["sin sum"]),
        ("Pileta / Piscina", &["pileta", "piscina"], &["sin pileta", "sin piscina"]),
        ("Gimnasio", &["gimnasio", "gym"], &["sin gimnasio"]),
        ("Solárium", &["solarium"], &["sin solarium"]),
        ("Seguridad 24hs", &["seguridad 24", "vigilancia 24", "guardia 24", "seguridad las 24", "porteria 24"], &["sin seguridad"]),
        ("Control de acceso / Cámaras", &["control de acceso", "camaras de seguridad", "monitoreo", "cerradura electronica"], &[]),
        ("Parrillero / Quincho", &["quincho", "parrillero", "parrilla"], &["sin parrilla", "sin parrillero", "sin quincho"]),
        ("Hidromasaje / Jacuzzi", &["hidromasaje", "hidromasajes", "jacuzzi"], &[]),
        ("Aire acondicionado", &["aire acondicionado", "equipos split", "preinstalacion de aire", "aire frio/calor", "aire frio calor"], &[]),
        ("Calefacción / Radiadores", &["calefaccion", "radiadores", "losa radiante", "piso radiante", "caldera dual", "caldera individual"], &[]),
        ("Lavadero", &["lavadero", "laundry"], &["sin lavadero"]),
        ("Baulera", &["baulera"], &["sin baulera"]),
        ("Balcón", &["balcon", "balcones"], &["sin balcon"]),
        ("Patio / Jardín", &["patio", "jardin", "parque propio"], &["sin patio"]),
        ("Terraza", &["terraza"], &["sin terraza"]),
        ("Portón automático", &["porton automatico", "porton electrico", "porton levadizo"], &[]),
        ("Grupo electrógeno", &["grupo electrogeno"], &[]),
        ("Aberturas DVH", &["aberturas dvh", "vidrio doble", "doble vidrio", "dvh"], &[]),
        ("Coworking / Bicicletero", &["coworking", "bicicletero"], &[]),
    ];

    let padded = format!(" {norm} ");
    for (label, positives, negatives) in rules {
        if negatives.iter().any(|n| padded.contains(n)) {
            continue;
        }
        if positives.iter().any(|p| padded.contains(p)) {
            found.push(label);
        }
    }
    found.join(" · ")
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
    let broker_license_re = cached_regex(r"(?i)\b(?:cci|cucicba|cmcpsi|cpi)\s*(?:mat\.?|matr[ií]cula)?\s*n?°?\s*\d+");

    let mut seen: HashSet<String> = HashSet::new();
    let mut kept: Vec<String> = Vec::new();
    for line in norm.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let low = trimmed.to_lowercase();
        if low == "ubicación en el mapa"
            || low == "ubicacion en el mapa"
            || low == "compartir"
            || low == "imprimir"
            || low == "inicio"
            || low == "propiedades"
            || low == "emprendimientos"
            || low == "tasaciones"
            || low == "la empresa"
            || low == "en venta"
            || low == "en alquiler"
            || low == "contacto"
            || low == "descripción"
            || low == "descripcion"
            || map_ctrl_re.is_match(trimmed)
        {
            if !kept.is_empty() && (low == "ubicación en el mapa" || low == "ubicacion en el mapa" || low == "compartir" || low == "imprimir") {
                break;
            }
            continue;
        }
        // Si un marcador legal o matrícula aparece dentro de un párrafo largo (ej. ZonaProp en 1 bloque),
        // conservar todo el texto válido anterior al marcador y recortar solo el pie legal.
        let mut earliest_cut: Option<usize> = None;
        for m in &stop_markers {
            if let Some(pos) = low.find(m) {
                earliest_cut = Some(earliest_cut.map_or(pos, |cur| cur.min(pos)));
            }
        }
        if let Some(m) = broker_license_re.find(trimmed) {
            let pos = m.start();
            earliest_cut = Some(earliest_cut.map_or(pos, |cur| cur.min(pos)));
        }
        if let Some(pos) = low.find("servicios inmobiliarios") {
            earliest_cut = Some(earliest_cut.map_or(pos, |cur| cur.min(pos)));
        }
        if let Some(cut_idx) = earliest_cut {
            let prefix: String = trimmed
                .chars()
                .take(low[..cut_idx].chars().count())
                .collect();
            let prefix_clean = prefix
                .trim()
                .trim_end_matches(|c: char| c == '-' || c == '·' || c == '|' || c == ':')
                .trim();
            if prefix_clean.len() >= 18 {
                let pk = prefix_clean.to_lowercase();
                if seen.insert(pk) {
                    kept.push(prefix_clean.to_string());
                }
            }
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


/// Plegado rápido de tildes en español para análisis contextual del scraper HTML/PDF.
pub fn fold_spanish_accents(raw: &str) -> String {
    raw.to_lowercase()
        .replace('á', "a")
        .replace('é', "e")
        .replace('í', "i")
        .replace('ó', "o")
        .replace('ú', "u")
        .replace('ü', "u")
        .replace('ñ', "n")
}

/// Infiere la tipología inmobiliaria a partir de abreviaturas y sinónimos argentinos
/// presentes en títulos o fichas HTML/PDF (ej.: `depto`, `semipiso`, `ph`, `lote`, `galpon`).
/// Clasifica la tipología de un inmueble mediante scoring ponderado (evita falsos `Terreno`
/// cuando una Casa o PH menciona `Medida del terreno` o `Superficie del terreno`).
pub fn infer_property_type_scored(
    title_or_portal: &str,
    features_and_surfaces: &str,
    description: &str,
) -> Option<&'static str> {
    let strip_terrain_specs = |s: &str| -> String {
        let folded = fold_spanish_accents(s);
        cached_regex(
            r"(?i)(?:medidas?\s+del\s+terreno|superficie\s+del\s+terreno|sup\.\s*terreno|frente\s+del\s+terreno|largo\s+del\s+terreno|terreno\s*:\s*\d)",
        )
        .replace_all(&folded, " ")
        .to_string()
    };

    let z1 = strip_terrain_specs(title_or_portal);
    let z2 = strip_terrain_specs(features_and_surfaces);
    let z3 = strip_terrain_specs(description);
    let all_raw = fold_spanish_accents(&format!("{title_or_portal} {features_and_surfaces} {description}"));

    if z1.trim().is_empty() && z2.trim().is_empty() && z3.trim().is_empty() {
        return None;
    }

    let rules: [(&[&str], &'static str); 9] = [
        (&["casa interna", "casa de pasillo", "casa en venta", "casa a la venta", "casa en alquiler", "chalet", "vivienda", "casa"], "Casa"),
        (&["monoambiente", "semipiso", "departamento", "depto", "dpto", "piso exclusivo"], "Departamento"),
        (&["duplex", "triplex", "ph ", "propiedad horizontal"], "PH / Dúplex"),
        (&["terreno", "lote", "parcela", "fraccion"], "Terreno"),
        (&["cochera", "garage", "garaje", "estacionamiento"], "Cochera"),
        (&["galpon", "deposito", "nave industrial"], "Galpón"),
        (&["oficina", "consultorio", "estudio profesional"], "Oficina"),
        (&["local comercial", "local ", "salon comercial"], "Local"),
        (&["campo", "chacra", "quinta"], "Quinta / Campo"),
    ];

    let has_housing_structure = cached_regex(r"(?i)(?:dormitorio|dorm\.?\s*[:=]?\s*[1-9]|[1-9]\s*dorm|ba[nñ]o/s\s*:\s*[1-9]|[1-9]\s*ba[nñ]o|cant\.\s*plantas\s*:\s*[1-9]|sup\.\s*cubierta\s*:\s*[2-9]\d|sup\.\s*cubierta\s*:\s*\d{3})")
        .is_match(&all_raw);

    let mut best: Option<(&'static str, i32)> = None;
    for (keywords, canonical) in rules {
        let mut score = 0i32;
        if keywords.iter().any(|k| z1.contains(k)) {
            score += 12;
        }
        if keywords.iter().any(|k| z2.contains(k)) {
            score += 5;
        }
        if keywords.iter().any(|k| z3.contains(k)) {
            score += 4;
        }
        if canonical == "Terreno" && has_housing_structure {
            // Si hay dormitorios, baños, plantas o >= 20 m² cubiertos, penalizar Terreno
            score -= 18;
        }
        if canonical == "Casa" && has_housing_structure && score > 0 {
            score += 3;
        }
        if score > 0 {
            if best.map(|(_, bs)| score > bs).unwrap_or(true) {
                best = Some((canonical, score));
            }
        }
    }
    best.map(|(c, _)| c)
}

pub fn infer_contextual_property_type(raw_text: &str) -> Option<&'static str> {
    infer_property_type_scored(raw_text, "", "")
}


/// Factores técnicos y geográficos extraídos automáticamente de una ficha inmobiliaria.
#[derive(Debug, Clone, Default)]
pub struct PropertyFactors {
    pub apt_credit: bool,
    pub condition: String,
    pub antiquity: String,
    pub disposition: String,
    pub orientation: String,
    pub locality: String,
    pub neighborhood: String,
}

/// Detecta la localidad específica (priorizando Santa Fe y Gran Rosario) evitando el genérico "Santa Fe, Argentina".
pub fn resolve_specific_locality(raw_location: &str, address: &str, description: &str) -> String {
    let combined = format!("{raw_location} {address} {description}");
    let norm = fold_spanish_accents(&combined);
    let cities: [(&[&str], &str); 42] = [
        (&["granadero baigorria", "baigorria"], "Granadero Baigorria, Santa Fe"),
        (&["capitan bermudez", "bermudez"], "Capitán Bermúdez, Santa Fe"),
        (&["fray luis beltran"], "Fray Luis Beltrán, Santa Fe"),
        (&["puerto general san martin", "puerto san martin", "pgsm"], "Puerto General San Martín, Santa Fe"),
        (&["villa gobernador galvez", "v.g.g", "vgg"], "Villa Gobernador Gálvez, Santa Fe"),
        (&["san lorenzo"], "San Lorenzo, Santa Fe"),
        (&["carcarana"], "Carcarañá, Santa Fe"),
        (&["san jeronimo sud"], "San Jerónimo Sud, Santa Fe"),
        (&["ricardone"], "Ricardone, Santa Fe"),
        (&["timbues"], "Timbúes, Santa Fe"),
        (&["oliveros"], "Oliveros, Santa Fe"),
        (&["funes"], "Funes, Santa Fe"),
        (&["roldan"], "Roldán, Santa Fe"),
        (&["pueblo esther"], "Pueblo Esther, Santa Fe"),
        (&["general lagos"], "General Lagos, Santa Fe"),
        (&["arroyo seco"], "Arroyo Seco, Santa Fe"),
        (&["fighiera"], "Fighiera, Santa Fe"),
        (&["ibarlucea"], "Ibarlucea, Santa Fe"),
        (&["soldini"], "Soldini, Santa Fe"),
        (&["pinero"], "Piñero, Santa Fe"),
        (&["villa amelia"], "Villa Amelia, Santa Fe"),
        (&["acebal"], "Acebal, Santa Fe"),
        (&["alvarez"], "Álvarez, Santa Fe"),
        (&["zavalla"], "Zavalla, Santa Fe"),
        (&["alvear"], "Alvear, Santa Fe"),
        (&["perez"], "Pérez, Santa Fe"),
        (&["casilda"], "Casilda, Santa Fe"),
        (&["correa"], "Correa, Santa Fe"),
        (&["canada de gomez"], "Cañada de Gómez, Santa Fe"),
        (&["las parejas"], "Las Parejas, Santa Fe"),
        (&["armstrong"], "Armstrong, Santa Fe"),
        (&["totoras"], "Totoras, Santa Fe"),
        (&["villa constitucion"], "Villa Constitución, Santa Fe"),
        (&["venado tuerto"], "Venado Tuerto, Santa Fe"),
        (&["firmat"], "Firmat, Santa Fe"),
        (&["santo tome"], "Santo Tomé, Santa Fe"),
        (&["sauce viejo"], "Sauce Viejo, Santa Fe"),
        (&["esperanza"], "Esperanza, Santa Fe"),
        (&["rafaela"], "Rafaela, Santa Fe"),
        (&["reconquista"], "Reconquista, Santa Fe"),
        (&["santa fe capital", "ciudad de santa fe"], "Santa Fe Capital, Santa Fe"),
        (&["rosario", "saladillo", "echesortu", "pichincha", "abasto", "fisherton", "arroyito", "alberdi", "las delicias", "roque saenz pena", "parque regional sur", "puerto norte", "la florida", "bella vista", "azcuenaga", "luduena", "matheu", "refineria", "republica de la sexta", "tiro suizo", "barrio martin", "lourdes"], "Rosario, Santa Fe"),
    ];
    for (patterns, canonical) in cities {
        if patterns.iter().any(|p| norm.contains(p)) {
            return canonical.to_string();
        }
    }
    let clean_loc = raw_location.trim();
    let low_loc = fold_spanish_accents(clean_loc);
    if clean_loc.is_empty()
        || low_loc == "santa fe"
        || low_loc == "santa fe, argentina"
        || low_loc == "argentina"
        || low_loc.contains("desde mercado libre")
        || low_loc.contains("pin o codigos")
        || low_loc.contains("nunca te pediremos")
        || low_loc.contains("contrasenas")
        || low_loc.contains("verificacion")
    {
        return String::new();
    }
    clean_loc.to_string()
}

/// Infiere el barrio o zona de forma estructural (sin depender solo de listas fijas):
/// 1) Etiqueta explícita `Barrio:` / `Zona:` o `Barrio <Nombre>` / `B° <Nombre>`
/// 2) Segmento intermedio en ubicación (`Matheu, Rosario, Santa Fe`)
/// 3) Catálogo ampliado de barrios de Rosario / Gran Rosario y heurística de Centro.
pub fn infer_neighborhood(address: &str, location: &str, description: &str, features: &str) -> String {
    let combined = format!("{address}\n{location}\n{features}\n{description}");
    let is_scam_or_ui_junk = |low: &str| -> bool {
        low.contains("nunca te pediremos")
            || low.contains("contrasena")
            || low.contains("pin o codigo")
            || low.contains("verificacion")
            || low.contains("desde mercado libre")
            || low.contains("whatsapp")
            || low.contains("sms o email")
    };

    // 1. Etiqueta explícita estructurada (ej. "Barrio: Matheu", "Zona: Pichincha", "B° Echesortu")
    let explicit_re = cached_regex(
        r"(?i)(?:^|[\n\|·,;])\s*(?:barrio|zona|subzona|b°)[ \t]*[:=][ \t]*([A-Za-zÁÉÍÓÚÑáéíóúñ0-9][A-Za-zÁÉÍÓÚÑáéíóúñ0-9\s\.\-]{2,34})",
    );
    if let Some(cap) = explicit_re.captures(&combined) {
        let cand = cap[1].trim().trim_end_matches('.').trim();
        let low = fold_spanish_accents(cand);
        if !cand.is_empty()
            && !is_scam_or_ui_junk(&low)
            && !matches!(low.as_str(), "rosario" | "santa fe" | "argentina" | "buenos aires" | "cordoba" | "norte" | "sur" | "este" | "oeste" | "no" | "si" | "sin especificar")
        {
            return cand.to_string();
        }
    }

    // 2. Ubicación segmentada tipo "Matheu, Rosario, Santa Fe" o "Pichincha, Rosario"
    let loc_parts: Vec<&str> = location
        .split(',')
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect();
    if loc_parts.len() >= 2 {
        let first = loc_parts[0];
        let first_low = fold_spanish_accents(first);
        let is_city_or_prov = matches!(
            first_low.as_str(),
            "rosario" | "santa fe" | "argentina" | "funes" | "roldan" | "perez" | "baigorria"
                | "granadero baigorria" | "villa gobernador galvez" | "san lorenzo" | "arroyo seco"
                | "pueblo esther" | "ibarlucea" | "alvarez" | "alvear" | "casilda" | "rafaela"
                | "buenos aires" | "capital federal" | "caba" | "cordoba" | "mendoza"
        );
        let looks_like_street = cached_regex(r"\b\d{2,5}\b").is_match(first);
        if !is_city_or_prov && !looks_like_street && first.len() >= 3 && first.len() <= 36 {
            return first.to_string();
        }
    }

    let norm = fold_spanish_accents(&combined);
    let barrios: [(&[&str], &str); 47] = [
        (&["puerto norte", "ciudad ribera", "condominios del alto", "dolphins", "forum puerto norte"], "Puerto Norte"),
        (&["pichincha", "alberto olmedo"], "Pichincha"),
        (&["lourdes", "barrio lourdes"], "Lourdes"),
        (&["echesortu"], "Echesortu"),
        (&["microcentro"], "Microcentro"),
        (&["barrio martin", "parque urquiza"], "Barrio Martin"),
        (&["abasto"], "Abasto"),
        (&["republica de la sexta", "la sexta", "siberia"], "República de la Sexta"),
        (&["fisherton", "aldrea", "aldea", "palos verdes", "san eduardo", "hostal del sol"], "Fisherton"),
        (&["la florida", "costa alta"], "La Florida"),
        (&["alberdi", "nuevo alberdi"], "Alberdi"),
        (&["arroyito", "lisandro de la torre"], "Arroyito"),
        (&["refineria"], "Refinería"),
        (&["domingo matheu", "barrio matheu", "matheu"], "Matheu"),
        (&["tiro suizo"], "Tiro Suizo"),
        (&["roque saenz pena"], "Roque Sáenz Peña"),
        (&["san martin", "barrio san martin"], "San Martín"),
        (&["luduena"], "Ludueña"),
        (&["empalme graneros"], "Empalme Graneros"),
        (&["parque casado"], "Parque Casado"),
        (&["parque field"], "Parque Field"),
        (&["barrio rucci", "jose ignacio rucci"], "Barrio Rucci"),
        (&["triangulo", "barrio triangulo"], "Triángulo"),
        (&["san francisquito"], "San Francisquito"),
        (&["bella vista"], "Bella Vista"),
        (&["cinco esquinas", "5 esquinas"], "Cinco Esquinas"),
        (&["azcuenaga"], "Azcuénaga"),
        (&["barrio belgrano"], "Belgrano"),
        (&["parque espana"], "Parque España"),
        (&["parque independencia"], "Parque Independencia"),
        (&["espana y hospitales", "barrio hospitales"], "Hospitales"),
        (&["tablada", "la tablada"], "Tablada"),
        (&["saladillo"], "Saladillo"),
        (&["las delicias"], "Las Delicias"),
        (&["las flores"], "Las Flores"),
        (&["barrio sarmiento"], "Sarmiento"),
        (&["la guardia"], "La Guardia"),
        (&["remedios de escalada"], "Remedios de Escalada"),
        (&["funes hills", "miraflores", "cadaques", "san marino"], "Funes Hills"),
        (&["funes town"], "Funes Town"),
        (&["kentucky"], "Kentucky"),
        (&["tierra de suenos"], "Tierra de Sueños"),
        (&["san sebastian"], "San Sebastián"),
        (&["barrio alvear"], "Alvear"),
        (&["zona norte"], "Zona Norte"),
        (&["zona sur"], "Zona Sur"),
        (&["zona oeste"], "Zona Oeste"),
    ];
    for (patterns, canonical) in barrios {
        if patterns.iter().any(|p| norm.contains(p)) {
            return canonical.to_string();
        }
    }

    // 3. Mención libre "Barrio <Nombre>" o "B° <Nombre>" en descripción (sirve para cualquier ciudad)
    let free_nb_re = cached_regex(
        r"(?i)\b(?:barrio|b°)\s+([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+(?:de\s+la\s+|del\s+|de\s+)?[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+){0,2})",
    );
    if let Some(cap) = free_nb_re.captures(&combined) {
        let cand = cap[1].trim();
        let low = fold_spanish_accents(cand);
        if cand.len() >= 3
            && !matches!(low.as_str(), "privado" | "cerrado" | "abierto" | "residencial" | "tranquilo" | "seguro" | "nuevo" | "hermoso" | "lindo" | "exclusivo" | "consolidado")
        {
            return cand.to_string();
        }
    }

    // 4. Heurística por dirección clásica del Centro de Rosario
    let addr_norm = fold_spanish_accents(address);
    if (addr_norm.contains("bv. orono") || addr_norm.contains("bulevar orono") || addr_norm.contains("orono ")
        || addr_norm.contains("cordoba ") || addr_norm.contains("santa fe ") || addr_norm.contains("san lorenzo ")
        || addr_norm.contains("rioja ") || addr_norm.contains("san luis ") || addr_norm.contains("mendoza ")
        || addr_norm.contains("pellegrini ") || addr_norm.contains("corrientes ") || addr_norm.contains("entre rios ")
        || addr_norm.contains("mitre ") || addr_norm.contains("sarmiento ") || addr_norm.contains("san martin ")
        || addr_norm.contains("maipu ") || addr_norm.contains("laprida ") || addr_norm.contains("buenos aires "))
        && (norm.contains("rosario") || addr_norm.contains("orono") || addr_norm.contains("pellegrini"))
    {
        if let Some(m) = cached_regex(r"\b(\d{2,4})\b").captures(&addr_norm) {
            if let Ok(num) = m[1].parse::<u32>() {
                if num <= 2000 {
                    return "Centro".to_string();
                }
            }
        }
    }
    if norm.contains("centro") {
        return "Centro".to_string();
    }
    String::new()
}

/// Descarta segmentos interrogativos (como chips de consulta "¿Acepta crédito hipotecario?")
/// antes de evaluar indicadores booleanos como Apto Crédito o Permuta.
fn strip_interrogative_segments(text: &str) -> String {
    text.lines()
        .flat_map(|ln| ln.split('|'))
        .filter(|seg| !seg.contains('?') && !seg.contains('¿'))
        .collect::<Vec<_>>()
        .join("\n")
}

/// Detecta si el texto afirma Apto Crédito respetando negaciones explícitas ("Apto crédito: No", "No apto crédito", etc.)
/// e ignorando preguntas de formularios ("¿Acepta crédito hipotecario?").
pub fn detect_apt_credit(text: &str) -> bool {
    let cleaned = strip_interrogative_segments(text);
    let norm = fold_spanish_accents(&cleaned);
    let neg_re = cached_regex(
        r"(?i)(?:\bno\s+(?:es\s+)?apto\s+(?:para\s+)?credito\b|\bapto\s+(?:para\s+)?credito(?:\s+hipotecario)?\s*[:=\-]?\s*no\b|\bcredito\s+hipotecario\s*[:=\-]?\s*no\b|\bsin\s+credito\b|\bno\s+acepta\s+credito\b)",
    );
    if neg_re.is_match(&norm) {
        return false;
    }
    let pos_re = cached_regex(
        r"(?i)(?:\bapto\s+(?:para\s+)?credito(?:\s+hipotecario)?(?:\s*[:=\-]?\s*si)?\b|\bapto\s+banco\b|\bcredito\s+hipotecario\s*[:=\-]\s*si\b|\bacepta\s+credito\s+hipotecario\b)",
    );
    pos_re.is_match(&norm)
}

/// Detecta si el texto afirma Apto / Acepta Permuta respetando negaciones explícitas ("Permuta: No", "No acepta permuta", etc.)
/// e ignorando preguntas de formularios.
pub fn detect_accepts_swap(text: &str) -> bool {
    let cleaned = strip_interrogative_segments(text);
    let norm = fold_spanish_accents(&cleaned);
    let neg_re = cached_regex(
        r"(?i)(?:\bno\s+(?:acepta\s+|admite\s+|es\s+apto\s+|recibe\s+|toma\s+|evalua\s+)?permuta\b|\b(?:acepta\s+|admite\s+|apto\s+)?permuta\s*[:=\-]?\s*no\b|\bsin\s+permuta\b|\bno\s+(?:recibe|acepta|toma)\s+(?:menor|propiedad|vehiculo|auto|parte\s+de\s+pago)\b)",
    );
    if neg_re.is_match(&norm) {
        return false;
    }
    let pos_re = cached_regex(
        r"(?i)(?:\b(?:acepta|admite|recibe|toma|evalua|escucha|considera|apto|posibilidad\s+de)\s+(?:en\s+)?permuta\b|\bpermuta\s*[:=\-]?\s*si\b|\bpermuta\b|\b(?:recibe|acepta|toma)\s+(?:propiedad|depto|departamento|casa|lote|terreno|vehiculo|auto|camioneta|menor|inmueble)\s+(?:en\s+)?parte\s+de\s+pago\b|\b(?:recibe|toma|acepta)\s+menor\b|\ben\s+parte\s+de\s+pago\b|\bacepta\s+canje\b)",
    );
    pos_re.is_match(&norm)
}

/// Extrae automáticamente Apto Crédito, Estado, Antigüedad, Orientación, Localidad específica y Barrio/Zona.
pub fn extract_property_factors(
    features: &str,
    description: &str,
    address: &str,
    location: &str,
) -> PropertyFactors {
    let full = format!("{features}\n{description}");
    let norm = fold_spanish_accents(&full);

    // 1. Apto Crédito (con detección estricta de negaciones "Apto crédito: No" y sin preguntas de formulario)
    let apt_credit = detect_apt_credit(&full);

    // 2. Estado (soporta "Estado:", "Estado de la propiedad:", "Estado del inmueble:", "Estado general:", "Condición:")
    let condition = if cached_regex(r"(?i)(?:estado(?:\s+(?:de\s+la\s+propiedad|del\s+inmueble|general))?|condicion)\s*[:=\-]?\s*regular\b").is_match(&norm) {
        "Regular".to_string()
    } else if norm.contains("en construccion") || norm.contains("en pozo") {
        "En construcción".to_string()
    } else if norm.contains("a estrenar") {
        "A estrenar".to_string()
    } else if norm.contains("a reciclar") || norm.contains("para reciclar") || norm.contains("a refaccionar") {
        "A reciclar".to_string()
    } else if cached_regex(r"(?i)(?:estado(?:\s+(?:de\s+la\s+propiedad|del\s+inmueble|general))?|condicion)\s*[:=\-]?\s*excelente\b").is_match(&norm)
        || norm.contains("excelente estado")
        || norm.contains("impecable estado")
    {
        "Excelente".to_string()
    } else if cached_regex(r"(?i)(?:estado(?:\s+(?:de\s+la\s+propiedad|del\s+inmueble|general))?|condicion)\s*[:=\-]?\s*muy\s+buen[oa]\b").is_match(&norm)
        || norm.contains("muy buen estado")
    {
        "Muy bueno".to_string()
    } else if cached_regex(r"(?i)(?:estado(?:\s+(?:de\s+la\s+propiedad|del\s+inmueble|general))?|condicion)\s*[:=\-]?\s*buen[oa]\b").is_match(&norm)
        || norm.contains("buen estado")
    {
        "Bueno".to_string()
    } else {
        String::new()
    };

    // 3. Antigüedad (usa solo espacios horizontales tras ':' para jamás capturar la etiqueta de la línea siguiente como "Baño/s:")
    let is_valid_antiquity = |raw: &str| -> bool {
        let t = raw.trim();
        if t.is_empty() || t.ends_with(':') || t.len() > 36 {
            return false;
        }
        let low = fold_spanish_accents(&t.to_lowercase());
        if low.contains("bano")
            || low.contains("dormitorio")
            || low.contains("ambiente")
            || low.contains("cochera")
            || low.contains("sup.")
            || low.contains("superficie")
            || low.contains("precio")
            || low.contains("orientacion")
            || low.contains("estado")
        {
            return false;
        }
        t.chars().any(|c| c.is_ascii_digit())
            || low.contains("estrenar")
            || low.contains("pozo")
            || low.contains("construccion")
    };
    let normalize_antiquity = |raw: &str| -> String {
        let t = raw.trim();
        if t.chars().all(|c| c.is_ascii_digit()) {
            if let Ok(n) = t.parse::<u32>() {
                if n > 0 && n <= 250 {
                    return format!("{n} años");
                }
            }
        }
        t.to_string()
    };
    let antiquity = if let Some(cap) = cached_regex(r"(?i)antig[uü]edad[ \t]*:[ \t]*([^\|\n,;]+)")
        .captures(&full)
        .filter(|c| is_valid_antiquity(&c[1]))
    {
        normalize_antiquity(&cap[1])
    } else if let Some(cap) = cached_regex(r"(?i)\b(\d{1,3})\s*a[nñ]os\s+de\s+antig[uü]edad\b").captures(&full) {
        format!("{} años", &cap[1])
    } else if let Some(cap) = cached_regex(r"(?i)(?:^|[\|\n])\s*(\d{1,3})\s*a[nñ]os\s*(?:$|[\|\n])").captures(features) {
        format!("{} años", &cap[1])
    } else if norm.contains("a estrenar") {
        "A estrenar".to_string()
    } else if norm.contains("en pozo") || norm.contains("en construccion") {
        "En construcción".to_string()
    } else {
        String::new()
    };

    // 4a. Disposición (separada de Orientación: Al frente, Contrafrente, Interno, Lateral)
    let normalize_disp = |raw: &str| -> String {
        let low = fold_spanish_accents(raw.trim());
        if low.contains("contrafrente") {
            "Contrafrente".to_string()
        } else if low.contains("frente") {
            "Al frente".to_string()
        } else if low.contains("interno") || low.contains("interna") {
            "Interno".to_string()
        } else if low.contains("lateral") {
            "Lateral".to_string()
        } else {
            String::new()
        }
    };
    let disposition = if let Some(cap) = cached_regex(r"(?i)disposici[oó]n\s*[:=\-]?\s*(al\s+frente|frente|contrafrente|interno|interna|lateral)\b").captures(&full) {
        normalize_disp(&cap[1])
    } else if norm.contains("contrafrente") {
        "Contrafrente".to_string()
    } else if norm.contains("al frente") {
        "Al frente".to_string()
    } else if cached_regex(r"(?i)(?:^|[\|\n·,;])\s*(?:interno|lateral)\s*(?:$|[\|\n·,;])").is_match(&norm) {
        if norm.contains("lateral") { "Lateral".to_string() } else { "Interno".to_string() }
    } else {
        String::new()
    };

    // 4b. Orientación (exclusivamente puntos cardinales: N, S, E, O, NE, NO, SE, SO)
    let normalize_ori = |raw: &str| -> String {
        let up = raw.trim().trim_matches('.').to_uppercase();
        match up.as_str() {
            "N" | "NORTE" => "Norte".to_string(),
            "S" | "SUR" => "Sur".to_string(),
            "E" | "ESTE" => "Este".to_string(),
            "O" | "W" | "OESTE" => "Oeste".to_string(),
            "NE" | "NORESTE" => "Noreste".to_string(),
            "NO" | "NW" | "NOROESTE" => "Noroeste".to_string(),
            "SE" | "SURESTE" | "SUDESTE" => "Sureste".to_string(),
            "SO" | "SW" | "SUROESTE" | "SUDOESTE" => "Suroeste".to_string(),
            _ => String::new(),
        }
    };
    let orientation = if let Some(cap) = cached_regex(r"(?i)orientaci[oó]n\s*[:=\-]?\s*(NE|NO|SE|SO|NW|SW|Noreste|Noroeste|Sureste|Suroeste|Sudeste|Sudoeste|Norte|Sur|Este|Oeste|[NSEO])\b").captures(&full) {
        normalize_ori(&cap[1])
    } else if let Some(cap) = cached_regex(r"(?i)(?:^|[\|\n·,;])\s*(NE|NO|SE|SO|[NSEO])\s*(?:$|[\|\n·,;])").captures(features) {
        normalize_ori(&cap[1])
    } else if norm.contains("orientacion noreste") || norm.contains("al noreste") {
        "Noreste".to_string()
    } else if norm.contains("orientacion noroeste") || norm.contains("al noroeste") {
        "Noroeste".to_string()
    } else if norm.contains("orientacion sureste") || norm.contains("al sureste") {
        "Sureste".to_string()
    } else if norm.contains("orientacion suroeste") || norm.contains("al suroeste") {
        "Suroeste".to_string()
    } else if norm.contains("orientacion norte") || norm.contains("al norte") {
        "Norte".to_string()
    } else if norm.contains("orientacion sur") || norm.contains("al sur") {
        "Sur".to_string()
    } else if norm.contains("orientacion este") || norm.contains("al este") {
        "Este".to_string()
    } else if norm.contains("orientacion oeste") || norm.contains("al oeste") {
        "Oeste".to_string()
    } else {
        String::new()
    };

    // 5. Localidad específica + 6. Barrio / Zona
    let locality = resolve_specific_locality(location, address, description);
    let neighborhood = infer_neighborhood(address, location, description, features);

    PropertyFactors {
        apt_credit,
        condition,
        antiquity,
        disposition,
        orientation,
        locality,
        neighborhood,
    }
}


/// Clasifica el origen de la propiedad según su código y portal:
/// `Inmobiliaria propia` (si coincide con el prefijo configurado), `Red de corredores` o `Vendedor directo`.
pub fn classify_property_origin(
    code: &str,
    portal: &str,
    url: &str,
    agency_prefix: &str,
) -> &'static str {
    let code_up = code.trim().to_uppercase();
    let pref_up = agency_prefix.trim().to_uppercase();
    let pref_base = pref_up.trim_end_matches('-');
    if !pref_base.is_empty()
        && (code_up.starts_with(&format!("{pref_base}-"))
            || code_up.starts_with(&pref_up)
            || code_up == pref_base)
    {
        return "Inmobiliaria propia";
    }
    let p_low = portal.trim().to_lowercase();
    let u_low = url.trim().to_lowercase();
    if p_low.contains("zonaprop")
        || p_low.contains("adinco")
        || p_low.contains("argenprop")
        || p_low.contains("propia")
        || p_low.contains("inmobiliaria")
        || u_low.contains("zonaprop")
        || u_low.contains("adinco")
        || u_low.contains("argenprop")
        || u_low.contains("inmobiliaria")
    {
        return "Red de corredores";
    }
    "Vendedor directo"
}

/// Genera un título de venta destacado TODO EN MAYÚSCULAS usando un sistema de puntos
/// para elegir los 2 atributos más atractivos:
/// `$TIPOLOGIA$ EN $OPERACION$ · $DESTACADOS$ · $BARRIO$, $LOCALIDAD$`
pub fn build_featured_sale_title(
    property_type: &str,
    operation_type: &str,
    features: &str,
    services: &str,
    surfaces: &str,
    description: &str,
    neighborhood: &str,
    location: &str,
    apt_credit: bool,
    accepts_swap: bool,
) -> String {
    let ctx = fold_spanish_accents(&format!("{features} {services} {surfaces} {description}"));
    let ptype = if property_type.trim().is_empty() { "PROPIEDAD" } else { property_type.trim() };
    let op = if operation_type.trim().is_empty() { "VENTA" } else { operation_type.trim() };

    let mut scored: Vec<(i32, String)> = Vec::new();

    // 1. Dormitorios (en viviendas)
    if let Some(cap) = cached_regex(r"(?i)(?:dormitorio/s|dormitorios?)\s*[:=]?\s*(\d+)|(\d+)\s*(?:dormitorios?|dorm\.)").captures(&ctx) {
        let n_str = cap.get(1).or_else(|| cap.get(2)).map(|m| m.as_str()).unwrap_or("");
        if let Ok(n) = n_str.parse::<u32>() {
            if n > 0 && n <= 10 {
                scored.push((100, if n == 1 { "1 DORMITORIO".into() } else { format!("{n} DORMITORIOS") }));
            }
        }
    }
    let ptype_norm = fold_spanish_accents(ptype);
    let is_cochera_type = ptype_norm.contains("cochera") || ptype_norm.contains("garage") || ptype_norm.contains("garaje");
    let is_land_type = ptype_norm.contains("terreno") || ptype_norm.contains("lote") || ptype_norm.contains("campo");
    let ctx_neg_credit = cached_regex(
        r"(?i)(?:\bno\s+(?:es\s+)?apto\s+(?:para\s+)?credito\b|\bapto\s+(?:para\s+)?credito\s*[:=\-]?\s*no\b|\bsin\s+credito\b)",
    ).is_match(&ctx);
    let ctx_neg_swap = cached_regex(
        r"(?i)(?:\bno\s+(?:acepta\s+|admite\s+|es\s+apto\s+|recibe\s+)?permuta\b|\b(?:acepta\s+|apto\s+)?permuta\s*[:=\-]?\s*no\b|\bsin\s+permuta\b)",
    ).is_match(&ctx);
    let ctx_neg_cochera = cached_regex(
        r"(?i)(?:\bsin\s+cochera\b|\bcocheras?\s*[:=\-]?\s*(?:0|no)\b|\bgarages?\s*[:=\-]?\s*(?:0|no)\b|\bno\s+(?:tiene|posee|incluye)\s+cochera\b)",
    ).is_match(&ctx);

    if is_land_type {
        if let Some(cap) = cached_regex(r"(?i)(\d{2,5}(?:[.,]\d+)?)\s*m(?:2|²)").captures(surfaces) {
            scored.push((98, format!("{} M²", &cap[1])));
        }
    }
    if (accepts_swap || detect_accepts_swap(&ctx)) && !ctx_neg_swap {
        scored.push((92, "APTO PERMUTA".into()));
    }
    if (apt_credit || detect_apt_credit(&ctx)) && !ctx_neg_credit && !is_land_type && !is_cochera_type {
        scored.push((90, "APTO CRÉDITO".into()));
    }
    if ctx.contains("piscina") || ctx.contains("pileta") {
        scored.push((85, "CON PISCINA".into()));
    }
    if !is_cochera_type
        && !is_land_type
        && cached_regex(r"(?i)\b(?:cocheras?|garages?|garajes?)\b").is_match(&ctx)
        && !ctx_neg_cochera
    {
        scored.push((80, "CON COCHERA".into()));
    }
    if ctx.contains("terraza") && (ctx.contains("parrilla") || ctx.contains("parrillero")) {
        scored.push((78, "TERRAZA Y PARRILLA".into()));
    } else if ctx.contains("quincho") {
        scored.push((76, "CON QUINCHO".into()));
    } else if ctx.contains("terraza") {
        scored.push((74, "CON TERRAZA".into()));
    } else if ctx.contains("parrilla") || ctx.contains("parrillero") {
        scored.push((72, "CON PARRILLA".into()));
    }
    if ctx.contains("patio") || ctx.contains("jardin") {
        scored.push((70, "CON PATIO".into()));
    }
    if ctx.contains("a estrenar") {
        scored.push((65, "A ESTRENAR".into()));
    } else if ctx.contains("reciclad") {
        scored.push((62, "RECICLADA".into()));
    }
    if ctx.contains("seguridad 24") || ctx.contains("vigilancia 24") {
        scored.push((58, "SEGURIDAD 24HS".into()));
    }
    if ctx.contains("balcon") {
        scored.push((50, "CON BALCÓN".into()));
    }

    scored.sort_by(|a, b| b.0.cmp(&a.0));
    let has_swap = scored.iter().any(|(_, s)| s == "APTO PERMUTA");
    let take_n = if has_swap { 3 } else { 2 };
    let top_highlights: Vec<String> = scored.into_iter().take(take_n).map(|(_, s)| s).collect();

    let mut parts: Vec<String> = vec![format!("{} EN {}", ptype.to_uppercase(), op.to_uppercase())];
    if !top_highlights.is_empty() {
        parts.push(top_highlights.join(" + "));
    }

    let clean_nb = neighborhood.trim();
    let city_short = location.split(',').next().unwrap_or("").trim();
    let loc_bit = match (clean_nb.is_empty(), city_short.is_empty()) {
        (false, false) => {
            if fold_spanish_accents(clean_nb) == fold_spanish_accents(city_short) {
                city_short.to_uppercase()
            } else {
                format!("{}, {}", clean_nb.to_uppercase(), city_short.to_uppercase())
            }
        }
        (false, true) => clean_nb.to_uppercase(),
        (true, false) => city_short.to_uppercase(),
        (true, true) => String::new(),
    };
    if !loc_bit.is_empty() {
        parts.push(loc_bit);
    }

    parts.join(" · ")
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

    #[test]
    fn test_split_deconcatenates_features_and_moves_surfaces() {
        let raw_feat = "Dormitorios: 3Baños: 2Superficies y medidas:Sup. total: 120 m2Superficie cubierta: 85 m²";
        let (feat, surf) = split_and_clean_features_and_surfaces(raw_feat, "");
        assert!(feat.contains("Dormitorios: 3 | Baños: 2"));
        assert!(!feat.contains("120"));
        assert!(!feat.contains("85"));
        assert!(surf.contains("Sup. total: 120 m²"));
        assert!(surf.contains("Superficie cubierta: 85 m²"));
    }

    #[test]
    fn test_clean_services_filters_negative_gas_and_normalizes_si() {
        let raw = "Agua corriente: Sí | Gas natural: No | Cloacas: No posee | Electricidad | Sin gas | ✗ Gas";
        let cleaned = clean_services_text(raw);
        assert!(cleaned.contains("Agua corriente"));
        assert!(cleaned.contains("Electricidad"));
        assert!(!cleaned.to_lowercase().contains("gas"));
        assert!(!cleaned.to_lowercase().contains("cloacas"));
    }

    #[test]
    fn test_clean_services_with_context_removes_false_positive_gas() {
        let cleaned = clean_services_with_context(
            "Agua corriente · Gas Natural · Electricidad",
            "Departamento a estrenar en edificio 100% eléctrico, sin gas.",
            "Dormitorios: 1",
        );
        assert!(cleaned.contains("Agua corriente"));
        assert!(cleaned.contains("Electricidad"));
        assert!(!cleaned.to_lowercase().contains("gas"));
    }

    #[test]
    fn test_nightly_channel_isolation_names() {
        use crate::constants::{
            config_file_name, default_workspace_folder_name, is_nightly_build,
            workspace_pointer_file_name, APP_VERSION, CONFIG_FILE_NIGHTLY, CONFIG_FILE_STABLE,
            DEFAULT_WORKSPACE_DIR_NIGHTLY, DEFAULT_WORKSPACE_DIR_STABLE,
            WORKSPACE_POINTER_NIGHTLY, WORKSPACE_POINTER_STABLE,
        };
        let expected_nightly = APP_VERSION.contains("-nightly");
        assert_eq!(is_nightly_build(), expected_nightly);
        if expected_nightly {
            assert_eq!(default_workspace_folder_name(), DEFAULT_WORKSPACE_DIR_NIGHTLY);
            assert_eq!(config_file_name(), CONFIG_FILE_NIGHTLY);
            assert_eq!(workspace_pointer_file_name(), WORKSPACE_POINTER_NIGHTLY);
        } else {
            assert_eq!(default_workspace_folder_name(), DEFAULT_WORKSPACE_DIR_STABLE);
            assert_eq!(config_file_name(), CONFIG_FILE_STABLE);
            assert_eq!(workspace_pointer_file_name(), WORKSPACE_POINTER_STABLE);
        }
        assert_ne!(DEFAULT_WORKSPACE_DIR_NIGHTLY, DEFAULT_WORKSPACE_DIR_STABLE);
        assert_ne!(CONFIG_FILE_NIGHTLY, CONFIG_FILE_STABLE);
        assert_ne!(WORKSPACE_POINTER_NIGHTLY, WORKSPACE_POINTER_STABLE);
    }

    #[test]
    fn test_contextual_property_type_inference() {
        assert_eq!(infer_contextual_property_type("Venta Depto 2 dormitorios con balcón"), Some("Departamento"));
        assert_eq!(infer_contextual_property_type("Lote 10x30 en Funes"), Some("Terreno"));
        assert_eq!(infer_contextual_property_type("Galpón industrial con portón"), Some("Galpón"));
        assert_eq!(infer_contextual_property_type("Cochera cubierta céntrica"), Some("Cochera"));
    }

    #[test]
    fn test_extract_property_factors_and_santa_fe_localities() {
        let f1 = extract_property_factors(
            "Dormitorios: 2 | Antigüedad: 12 años | Orientación: Norte | Apto crédito",
            "Excelente estado en barrio Echesortu, Rosario.",
            "Mendoza 3800",
            "Santa Fe, Argentina",
        );
        assert!(f1.apt_credit);
        assert_eq!(f1.condition, "Excelente");
        assert_eq!(f1.antiquity, "12 años");
        assert_eq!(f1.orientation, "Norte");
        assert_eq!(f1.locality, "Rosario, Santa Fe");
        assert_eq!(f1.neighborhood, "Echesortu");

        let f2 = extract_property_factors(
            "A estrenar",
            "Casa en Funes Hills con pileta.",
            "Av. Fuerza Aérea 2100",
            "Santa Fe, Argentina",
        );
        assert_eq!(f2.locality, "Funes, Santa Fe");
        assert_eq!(f2.neighborhood, "Funes Hills");
        assert_eq!(f2.condition, "A estrenar");

        assert_eq!(resolve_specific_locality("Santa Fe, Argentina", "San Martín 900, San Lorenzo", ""), "San Lorenzo, Santa Fe");
        assert_eq!(resolve_specific_locality("Santa Fe, Argentina", "Av. San Martín 1400, Granadero Baigorria", ""), "Granadero Baigorria, Santa Fe");
        assert_eq!(resolve_specific_locality("Santa Fe, Argentina", "Belgrano 450, Carcarañá", ""), "Carcarañá, Santa Fe");
    }

    #[test]
    fn test_v134_scored_property_type_prevents_casa_to_terreno() {
        let ptype = infer_property_type_scored(
            "Casa en Venta · De Riego 496, Rosario",
            "Dormitorio/s: 3 | Baño/s: 2 | Sup. cubierta: 140 m² | Sup. terreno: 250 m²",
            "Amplia casa familiar con lote parquizado y pileta.",
        );
        assert_eq!(ptype, Some("Casa"));
    }

    #[test]
    fn test_v134_clean_services_strips_portal_navigation_junk() {
        let raw = "Agua corriente · Publicar aviso para vender · Valuá tu propiedad · Propiedades e inmuebles en alquiler en Capital Federal · Gas natural · Cloacas · Departamentos en alquiler";
        let cleaned = clean_services_text(raw);
        assert!(cleaned.contains("Agua corriente"));
        assert!(cleaned.contains("Gas natural"));
        assert!(cleaned.contains("Cloacas"));
        assert!(!cleaned.contains("Publicar aviso"));
        assert!(!cleaned.contains("Capital Federal"));
        assert!(!cleaned.contains("Departamentos en alquiler"));
    }

    #[test]
    fn test_v134_featured_sale_title_and_origin_classification() {
        let title = build_featured_sale_title(
            "Casa",
            "Venta",
            "Dormitorios: 3 | Cochera",
            "Agua corriente · Piscina",
            "Sup. total: 210 m²",
            "Excelente propiedad apto crédito.",
            "Saladillo",
            "Rosario, Santa Fe",
            true,
            false,
        );
        assert_eq!(title, title.to_uppercase());
        assert!(title.contains("CASA EN VENTA"));
        assert!(title.contains("3 DORMITORIOS"));
        assert!(title.contains("SALADILLO, ROSARIO"));

        assert_eq!(classify_property_origin("DEMO-1024", "Web", "", "DEMO"), "Inmobiliaria propia");
        assert_eq!(classify_property_origin("ZP-5860", "ZonaProp", "https://www.zonaprop.com.ar/x", "DEMO"), "Red de corredores");
        assert_eq!(classify_property_origin("PART-99", "Manual", "", "DEMO"), "Vendedor directo");
    }

    #[test]
    fn test_v134c_deconcatenate_preserves_count_noun_phrases() {
        let natural = "3 ambientes | 2 dormitorios | 1 baño(s) | Apto crédito";
        let out_nat = deconcatenate_real_estate_text(natural);
        assert!(out_nat.contains("3 ambientes"), "got: {out_nat}");
        assert!(out_nat.contains("2 dormitorios"), "got: {out_nat}");

        let glued = "Dormitorios: 3 Baños: 2 Sup. total: 120 m²";
        let out_glued = deconcatenate_real_estate_text(glued);
        assert!(out_glued.contains("Dormitorios: 3\nBaños: 2\nSup. total: 120 m²"), "got: {out_glued}");
    }

    #[test]
    fn test_v135_orientation_abbreviations_and_hyphen_prefix() {
        let f_n = extract_property_factors("Dormitorios: 2 | Orientación: N", "", "Mitre 500", "Rosario");
        assert_eq!(f_n.orientation, "Norte");
        let f_o = extract_property_factors("Dormitorios: 2 | O | Balcón", "", "Mitre 500", "Rosario");
        assert_eq!(f_o.orientation, "Oeste");
        let f_se = extract_property_factors("Orientación SE", "", "Mitre 500", "Rosario");
        assert_eq!(f_se.orientation, "Sureste");

        assert_eq!(classify_property_origin("DEMO-1234", "Web", "", "DEMO-"), "Inmobiliaria propia");
        assert_eq!(classify_property_origin("DEMO-1234", "Web", "", "DEMO"), "Inmobiliaria propia");
    }

    #[test]
    fn test_v141_credit_negation_cochera_type_and_permuta_title() {
        assert!(!detect_apt_credit("Apto crédito: No | Cochera: 0"));
        assert!(!detect_apt_credit("No es apto crédito hipotecario"));
        assert!(detect_apt_credit("Apto crédito: Sí"));
        assert!(!detect_accepts_swap("Permuta: No | No acepta permuta"));
        assert!(detect_accepts_swap("Acepta permuta por departamento menor valor"));

        // Cochera nunca debe decir "CON COCHERA" ni "APTO CRÉDITO"
        let t_cochera = build_featured_sale_title(
            "Cochera",
            "Venta",
            "Apto crédito: No | Cocheras: 1",
            "",
            "Sup. total: 14 m²",
            "Cochera cubierta en edificio céntrico.",
            "Centro",
            "Rosario, Santa Fe",
            false,
            false,
        );
        assert!(!t_cochera.contains("CON COCHERA"), "got: {t_cochera}");
        assert!(!t_cochera.contains("APTO CRÉDITO"), "got: {t_cochera}");

        // Terreno con permuta debe mostrar APTO PERMUTA y no APTO CRÉDITO ni CON COCHERA
        let t_lote = build_featured_sale_title(
            "Terreno",
            "Venta",
            "Apto crédito: No | Acepta permuta: Sí",
            "",
            "Sup. terreno: 300 m²",
            "Lote ideal desarrollo, acepta permuta.",
            "Fisherton",
            "Rosario, Santa Fe",
            false,
            true,
        );
        assert!(t_lote.contains("APTO PERMUTA"), "got: {t_lote}");
        assert!(!t_lote.contains("APTO CRÉDITO"), "got: {t_lote}");
        assert!(!t_lote.contains("CON COCHERA"), "got: {t_lote}");

        // Descripción con encabezado interno "UBICACIÓN" no debe cortarse
        let raw_desc = "CASA 2 DORMITORIOS\nUBICACIÓN\nSUIPACHA Y RUEDA\nDESCRIPCIÓN\nPatio con jardín y terraza.";
        let cleaned = sanitize_property_description(raw_desc);
        assert!(cleaned.contains("Patio con jardín y terraza."), "got: {cleaned}");
    }

    #[test]
    fn test_v162_n6_dimensions_and_ambiguous_m2_warning() {
        // Adinco / portales con Largo y Ancho en características -> deben pasar a superficies
        let raw_feat = "Dormitorios: 3 | Baños: 2 | Ancho: 10 m | Largo: 30 m | Frente: 10 m | Fondo: 30 m";
        let (feat, surf) = split_and_clean_features_and_surfaces(raw_feat, "");
        assert!(feat.contains("Dormitorios: 3"), "feat: {feat}");
        assert!(surf.contains("Ancho: 10 m"), "surf: {surf}");
        assert!(surf.contains("Largo: 30 m"), "surf: {surf}");

        // Descripción con 300m2 no declarados en superficies -> advertir con ??
        let enriched = enrich_surfaces_with_description_measurements(
            "Sup. cubierta: 120 m²",
            "Excelente casa desarrollada sobre un terreno de 10 x 30 m con 300m2 totales y jardín.",
        );
        assert!(enriched.contains("10 x 30"), "enriched: {enriched}");
        assert!(enriched.contains("300"), "enriched: {enriched}");
        assert!(enriched.contains("??"), "expected ?? warning, got: {enriched}");

        // Si 300 m² ya está en superficies, no debe duplicar ni agregar ?? por ese valor
        let already_known = enrich_surfaces_with_description_measurements(
            "Sup. total: 300 m²",
            "Terreno de 300m2 en excelente esquina.",
        );
        assert!(!already_known.contains("??"), "unexpected ?? warning: {already_known}");
    }

    #[test]
    fn test_v162_n6_zonaprop_single_paragraph_desc_swap_and_neighborhood() {
        // Descripción en un solo párrafo con pie legal/matrícula al final no debe perderse
        let raw_zp = "Casa amplia en dos plantas con patio, quincho y pileta climatizada. Living comedor luminoso y cocina separada. Corredor Responsable: Juan Pérez CCI Mat. 1234. Todas las medidas son aproximadas.";
        let cleaned = sanitize_property_description(raw_zp);
        assert!(cleaned.contains("patio, quincho y pileta"), "got: {cleaned}");
        assert!(!cleaned.contains("CCI Mat. 1234"), "got: {cleaned}");

        // Permuta en frases locales argentinas + respeto a negaciones
        assert!(detect_accepts_swap("Propietario recibe menor valor en Rosario o vehículo en parte de pago."));
        assert!(detect_accepts_swap("Permuta: Sí"));
        assert!(!detect_accepts_swap("No recibe menor valor ni acepta permuta."));

        // Barrios por estructura de ubicación o mención explícita
        assert_eq!(
            infer_neighborhood("Italia 4100", "Matheu, Rosario, Santa Fe", "", ""),
            "Matheu"
        );
        assert_eq!(
            infer_neighborhood("San Martín 5200", "Rosario, Santa Fe", "Casa en Barrio Tiro Suizo", ""),
            "Tiro Suizo"
        );
    }

    #[test]
    fn test_v162_n8_portal_noise_dedup_antiquity_and_credit() {
        // 1. Antigüedad nunca debe capturar "Baño/s:" cuando viene vacía en su línea
        let f = extract_property_factors(
            "Antigüedad:\nBaño/s:\n2\n40 años",
            "Con aproximadamente 40 años de antigüedad, orientación oeste.",
            "Italia al 4100",
            "Matheu, Rosario",
        );
        assert_eq!(f.antiquity, "40 años", "got: {}", f.antiquity);
        assert!(!f.apt_credit);

        // 2. Preguntas de formularios en ArgenProp NO deben activar Apto Crédito ni entrar en superficies/características
        assert!(!detect_apt_credit("¿Acepta crédito hipotecario? | ¿Tiene garage o cochera?"));
        let (feat_ap, surf_ap) = split_and_clean_features_and_surfaces(
            "Casa | 4 dormitorios | ¿Acepta crédito hipotecario? | @gmail.com | Ocultar aviso Mostrar aviso | Celulares y Smartphones | Videojuegos",
            "119 m² Cubierta\nSup. Cubierta: 119 m²\nSup. Total: 300 m²\nSup. Cubierta: 119 m²: Sup. Total: 300 m²\n¿Cuántos m² cubiertos y de terreno tiene?",
        );
        assert!(!feat_ap.contains("@gmail.com"), "feat: {feat_ap}");
        assert!(!feat_ap.contains("Celulares"), "feat: {feat_ap}");
        assert!(!feat_ap.contains("Ocultar aviso"), "feat: {feat_ap}");
        assert!(!surf_ap.contains("¿Cuántos"), "surf: {surf_ap}");
        assert_eq!(surf_ap.lines().filter(|l| l.contains("119")).count(), 1, "surf: {surf_ap}");
        assert_eq!(surf_ap.lines().filter(|l| l.contains("300")).count(), 1, "surf: {surf_ap}");

        // 3. Propia: re-emparejar "Condición | Muy Bueno" y descartar "Identificador | 505139" + etiquetas vacías en superficies
        let (feat_pr, surf_pr) = split_and_clean_features_and_surfaces(
            "Identificador | 505139 | Condición | Muy Bueno | Orientación | Oeste | Tipo de techo | Losa",
            "Sup. Total\nSup. Cubierta\nAncho del terreno\n300 m² tot.\nSup. total: 300 m²",
        );
        assert!(!feat_pr.contains("505139"), "feat: {feat_pr}");
        assert!(feat_pr.contains("Condición: Muy Bueno"), "feat: {feat_pr}");
        assert!(feat_pr.contains("Orientación: Oeste"), "feat: {feat_pr}");
        assert_eq!(surf_pr.lines().count(), 1, "surf: {surf_pr}");

        // 4. ZonaProp servicios: filtrar pie de inmobiliaria / Leer menos / Favorito / API / TGI
        let srv_zp = clean_services_text(
            "Agua Corriente · Cloacas · Gas · EXCELLENCE SERVICIOS INMOBILIARIOS · MATIAS JESUS RAGUSA CCI MAT1269 · TE BRINDAMOS UN SERVICIO DISTINTO · API · TGI · AGUAS · etc.) expresados · Leer menos · Favorito",
        );
        assert!(srv_zp.contains("Agua Corriente"), "srv: {srv_zp}");
        assert!(!srv_zp.contains("EXCELLENCE"), "srv: {srv_zp}");
        assert!(!srv_zp.contains("Favorito"), "srv: {srv_zp}");
        assert!(!srv_zp.contains("Leer menos"), "srv: {srv_zp}");

        // 5. MercadoLibre: rechazar textos anti-estafa en localidad y barrio
        assert_eq!(
            resolve_specific_locality("PIN o códigos de verificación a través de WhatsApp, teléfono, SMS o email.", "Desde Mercado Libre", ""),
            ""
        );
        assert_eq!(
            infer_neighborhood("Desde Mercado Libre", "nunca te pediremos contraseñas", "", ""),
            ""
        );
    }

    #[test]
    fn test_v162_n10_section_headers_noise_and_two_line_surfaces() {
        let (feat, surf) = split_and_clean_features_and_surfaces(
            "Casa en Venta, Abasto | Datos básicos | Instalaciones | Características de la propiedad | Código aviso: 1549 | Dormitorios: 2 | Baños: 1",
            "Sup. total:\n150 m²\nSup. cubierta:\n110 m²",
        );
        assert!(feat.contains("Dormitorios: 2"), "feat: {feat}");
        assert!(feat.contains("Baños: 1"), "feat: {feat}");
        assert!(!feat.contains("Datos básicos"), "feat: {feat}");
        assert!(!feat.contains("Instalaciones"), "feat: {feat}");
        assert!(!feat.contains("Características de la propiedad"), "feat: {feat}");
        assert!(!feat.contains("Código aviso"), "feat: {feat}");
        assert!(!feat.contains("Casa en Venta"), "feat: {feat}");
        assert!(surf.contains("150"), "surf: {surf}");
        assert!(surf.contains("110"), "surf: {surf}");
    }

    #[test]
    fn test_v162_n10_extract_services_and_amenities_respects_negations() {
        let desc = "Edificio moderno 100% eléctrico, sin gas, con ascensor, SUM, pileta, seguridad 24hs, aberturas DVH y balcón.";
        let svcs = extract_services_and_amenities_from_text(desc, "Lavadero | Baulera");
        assert!(svcs.contains("Ascensor"), "svcs: {svcs}");
        assert!(svcs.contains("SUM"), "svcs: {svcs}");
        assert!(svcs.contains("Pileta / Piscina"), "svcs: {svcs}");
        assert!(svcs.contains("Seguridad 24hs"), "svcs: {svcs}");
        assert!(svcs.contains("Aberturas DVH"), "svcs: {svcs}");
        assert!(!svcs.contains("Gas natural"), "no debe sumar gas si es sin gas: {svcs}");
        assert_eq!(resolve_specific_locality("Santa Fe", "Av. Luján 2400, Santo Tomé", ""), "Santo Tomé, Santa Fe");
    }

    #[test]
    fn test_v162_n12_adinco_conditions_disposition_services_and_noise() {
        let raw_feat = "Rentas municipales | Extractor Aire | Servicios del edificio | Características del edificio | Dormitorios: 2 | Baños: 1 | Cantidad de pisos: 8 | Luminosidad: Luminoso | Agua caliente: Calefón | Calefacción: Tiro balanceado | Tipo de edificación: PH | Ascensores principales: 1 | Acepta mascotas: Sí | Propiedad ocupada: No | Disposición: Al frente | Orientación: Este | Apto crédito: Sí | Estado de la propiedad: Regular | Antigüedad: 45 años";
        let (feat, _surf) = split_and_clean_features_and_surfaces(raw_feat, "");
        assert!(!feat.contains("Rentas municipales"), "feat: {feat}");
        assert!(!feat.contains("Servicios del edificio"), "feat: {feat}");
        assert!(!feat.contains("Características del edificio"), "feat: {feat}");
        assert!(feat.contains("Cantidad de pisos: 8"), "feat: {feat}");
        assert!(feat.contains("Agua caliente: Calefón"), "feat: {feat}");
        assert!(feat.contains("Calefacción: Tiro balanceado"), "feat: {feat}");
        assert!(feat.contains("Tipo de edificación: PH"), "feat: {feat}");

        let svcs = clean_services_text("Instalaciones: Lavadero · Servicios del edificio: Ascensor · Gas natural");
        assert!(svcs.contains("Lavadero") && !svcs.contains("Instalaciones:"), "svcs: {svcs}");
        assert!(svcs.contains("Ascensor") && !svcs.contains("Servicios del edificio:"), "svcs: {svcs}");

        let f = extract_property_factors(&feat, "", "Mitre 1200", "Rosario, Santa Fe");
        assert!(f.apt_credit, "debe detectar Apto crédito: Sí");
        assert_eq!(f.condition, "Regular");
        assert_eq!(f.antiquity, "45 años");
        assert_eq!(f.disposition, "Al frente");
        assert_eq!(f.orientation, "Este");
    }

    #[test]
    fn test_v162_n12_zonaprop_services_filters_ambientes_and_footer() {
        let raw = "Internet / Wifi · Ambientes · Cocina · Comedor · Living · Living comedor · Información del anunciante · Nivel 4 · Ver 23 calificaciones · Ver teléfono · La propiedad está vendida o reservada · No me puedo contactar · Otros motivos · Publicado hace más de 1 año · 205 visualizaciones · Saavedra 2348 · Departamento de Pasillo 2 Dorm · Jorge Cura · Rosario · Ver más en Jorge Cura · Más Zonaprop · Anunciantes · Países · Seguinos · Apps · Botón de arrepentimiento · Botón de baja de servicios · Defensa de las y los Consumidores · Para reclamos ingrese aquí · Normativa de Defensa del Consumidor · E-mail · Contratos de adhesión · Ley N° 24.240 de Defensa del Consumidor · © Copyright 2026 zonaprop.com.ar · ver nuestra Política de Privacidad · Acepto";
        let cleaned = clean_services_text(raw);
        assert_eq!(cleaned, "Internet / Wifi");
    }
}
