use crate::storage::{append_structured_log, WorkspaceStorage};
use chrono::Local;
use image::{DynamicImage, GenericImageView, ImageFormat};
use crate::constants::{
    IMG_LOGO_MIN_AREA_PX, IMG_LOGO_MIN_HEIGHT_PX, IMG_LOGO_MIN_WIDTH_PX, IMG_MAX_ASPECT_RATIO,
    IMG_MIN_HEIGHT_PX, IMG_MIN_PHOTOS_TARGET, IMG_MIN_WIDTH_PX, IMG_STATS_THUMB_SIZE,
    LEGACY_SKIP_MIN_PHOTOS,
};
pub use crate::text_cleaners::{
    build_featured_sale_title, cached_regex as rx, classify_property_origin,
    clean_services_with_context, detect_accepts_swap, detect_apt_credit,
    enrich_surfaces_with_description_measurements, extract_property_factors,
    extract_services_and_amenities_from_text, infer_property_type_scored,
    is_auxiliary_asset_path, is_non_property_content, sanitize_property_description,
    split_and_clean_features_and_surfaces,
};
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{Cursor, Read};
use std::path::{Path, PathBuf};
use tauri::Emitter;
use zip::ZipArchive;

fn sanitize_slug(raw: &str, max_len: usize) -> String {
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
        if out.len() >= max_len {
            break;
        }
    }
    let trimmed = out.trim_matches('-').to_string();
    if trimmed.is_empty() {
        "PROP".to_string()
    } else {
        trimmed
    }
}

pub fn normalize_code(raw: &str) -> String {
    let up = raw.trim().to_uppercase();
    let clean: String = up
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if clean.is_empty() {
        "SIN-CODIGO".to_string()
    } else {
        clean
    }
}

fn strip_file_extension(name: &str) -> String {
    let re_ext = rx(r"(?i)(\.html?|\.pdf|\.mhtml?)$");
    let re_files = rx(r"(?i)(_files|_archivos)$");
    let re_dup = rx(r"\s*\(\d+\)$");
    let s = re_ext.replace(name.trim(), "");
    let s = re_files.replace(&s, "");
    let s = re_dup.replace(&s, "");
    s.trim().to_string()
}

pub fn is_primary_property_html(rel_path: &str, filename: &str) -> bool {
    let low = filename.to_lowercase();
    if !(low.ends_with(".html") || low.ends_with(".htm")) {
        return false;
    }
    let norm_rel = rel_path.replace('\\', "/").to_lowercase();
    if norm_rel.contains("_files/") || norm_rel.contains("_archivos/") {
        return false;
    }
    let aux_re = rx(r"(?i)^(anchor|bframe|saved_resource|recaptcha|blank|empty|iframe|embed|widget|pixel|tracker|analytics|gtm|xetbx)(\(\d+\))?(\.html?)?$");
    let stem = strip_file_extension(filename);
    if aux_re.is_match(filename) || aux_re.is_match(&stem) {
        return false;
    }
    true
}

fn is_potential_image_file(filename: &str) -> bool {
    if filename.trim().is_empty() {
        return false;
    }
    let non_img = rx(r"(?i)\.(js|mjs|css|html?|xml|json|txt|woff2?|ttf|eot|otf|svg|ico|map|mp4|webm|mov|avi|pdf|zip|7z|rar|tar|gz)$");
    if non_img.is_match(filename) {
        return false;
    }
    let excl = rx(r"(?i)(logo|icon|icono|favicon|qr|avatar|sprite|badge|watermark|marca|whatsapp|facebook|instagram|twitter|linkedin|youtube|youtu\.be|vimeo|tiktok|play[-_]?btn|video|maps\.googleapis|google\.com/maps|openstreetmap|mapbox|cartocdn|staticmap|khms|maptile|leaflet|marker|pin[-_]?map|loading|spinner|placeholder|blank)");
    let tile = rx(r"(?i)^(vt|tile|khms|staticmap|maptile|roadmap|satellite|hybrid|terrain|osm|mapbox|carto|gmap|map)(\s*\(\d+\)|[_-]\d+)*(\.[a-z0-9]+)?$");
    if excl.is_match(filename) || tile.is_match(filename) {
        return false;
    }
    true
}

fn compute_ahash(im: &DynamicImage) -> String {
    let small = im.resize_exact(8, 8, image::imageops::FilterType::Triangle).to_luma8();
    let pixels: Vec<u8> = small.pixels().map(|p| p.0[0]).collect();
    if pixels.is_empty() {
        return String::new();
    }
    let avg = pixels.iter().map(|&v| v as f64).sum::<f64>() / pixels.len() as f64;
    pixels
        .iter()
        .map(|&p| if (p as f64) >= avg { '1' } else { '0' })
        .collect()
}

fn hamming_distance(h1: &str, h2: &str) -> usize {
    if h1.is_empty() || h2.is_empty() || h1.len() != h2.len() {
        return 999;
    }
    h1.bytes()
        .zip(h2.bytes())
        .filter(|(a, b)| a != b)
        .count()
}

fn canonical_image_key(name: &str) -> String {
    let clean = name.split('?').next().unwrap_or(name);
    let stem = Path::new(clean)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    let re = rx(r"(?i)([_-])?(thumb|thumbnail|small|mini|medium|med|large|big|full|orig|original|preview|low|high|hd|s|m|l|\d{2,4}x\d{2,4})$");
    re.replace(&stem, "").trim_end_matches(['_', '-']).to_string()
}

fn analyze_and_encode_image(
    raw_bytes: &[u8],
    filename: &str,
    is_dom_map: bool,
    min_w: u32,
    min_h: u32,
    idx: usize,
) -> Option<(Value, Vec<u8>)> {
    let im = image::load_from_memory(raw_bytes).ok()?;
    let (w, h) = im.dimensions();
    if w == 0 || h == 0 {
        return None;
    }
    let area = (w as f64) * (h as f64);
    let ar = (w.max(h) as f64) / (w.min(h).max(1) as f64);

    let small_rgb = im
        .resize_exact(IMG_STATS_THUMB_SIZE, IMG_STATS_THUMB_SIZE, image::imageops::FilterType::Nearest)
        .to_rgb8();
    let mut sum_r = 0.0;
    let mut sum_g = 0.0;
    let mut sum_b = 0.0;
    let mut q_colors: HashSet<(u8, u8, u8)> = HashSet::new();
    let n = 1024.0;
    for p in small_rgb.pixels() {
        sum_r += p.0[0] as f64;
        sum_g += p.0[1] as f64;
        sum_b += p.0[2] as f64;
        q_colors.insert((p.0[0] >> 4, p.0[1] >> 4, p.0[2] >> 4));
    }
    let mean_r = sum_r / n;
    let mean_g = sum_g / n;
    let mean_b = sum_b / n;
    let mut var_r = 0.0;
    let mut var_g = 0.0;
    let mut var_b = 0.0;
    for p in small_rgb.pixels() {
        var_r += (p.0[0] as f64 - mean_r).powi(2);
        var_g += (p.0[1] as f64 - mean_g).powi(2);
        var_b += (p.0[2] as f64 - mean_b).powi(2);
    }
    let color_std = ((var_r / n).sqrt() + (var_g / n).sqrt() + (var_b / n).sqrt()) / 3.0;
    let unique_ratio = q_colors.len() as f64 / 1024.0;

    let gray = DynamicImage::ImageRgb8(small_rgb).to_luma8();
    let gpx: Vec<f64> = gray.pixels().map(|p| p.0[0] as f64).collect();
    let mut border_rows = Vec::with_capacity(192);
    border_rows.extend_from_slice(&gpx[..96.min(gpx.len())]);
    if gpx.len() >= 96 {
        border_rows.extend_from_slice(&gpx[gpx.len() - 96..]);
    }
    let b_mean = border_rows.iter().sum::<f64>() / border_rows.len().max(1) as f64;
    let border_std = (border_rows
        .iter()
        .map(|v| (v - b_mean).powi(2))
        .sum::<f64>()
        / border_rows.len().max(1) as f64)
        .sqrt();

    let mut diffs = 0.0;
    for r_i in 0..32 {
        let row_off = r_i * 32;
        for c_i in 0..31 {
            if row_off + c_i + 1 < gpx.len() {
                diffs += (gpx[row_off + c_i] - gpx[row_off + c_i + 1]).abs();
            }
        }
    }
    let edge_score = diffs / (32.0 * 31.0);

    let inst_re = rx(r"(?i)(institucional|inmobiliaria|brochure|membrete|flyer|banner|portada[-_]?emp|encabezado|pie[-_]?pagina|datos[-_]?oficina|cocir|matricula|quienes[-_]?somos|nuestros[-_]?servicios|presentacion[-_]?emp|contacto[-_]?emp)");

    let is_logo_or_qr = w < IMG_LOGO_MIN_WIDTH_PX
        || h < IMG_LOGO_MIN_HEIGHT_PX
        || area < IMG_LOGO_MIN_AREA_PX
        || ar > IMG_MAX_ASPECT_RATIO
        || (color_std < 11.0 && unique_ratio < 0.06);

    let is_institutional = inst_re.is_match(filename)
        || (!is_logo_or_qr && border_std < 8.5 && unique_ratio < 0.22 && color_std < 48.0)
        || (!is_logo_or_qr && unique_ratio < 0.13 && color_std < 26.0);

    let is_map_tile = is_dom_map || (w == 256 && h == 256);
    let too_small = w < min_w || h < min_h;
    let excluded = is_map_tile || is_logo_or_qr || too_small;

    let ratio_wh = (w as f64) / (h.max(1) as f64);
    let landscape_bonus = if (1.1..=2.0).contains(&ratio_wh) {
        250.0
    } else if w >= h {
        100.0
    } else {
        0.0
    };
    let res_score = area.min(1920.0 * 1080.0) / 3000.0;
    let photo_richness = (color_std * 2.5) + (unique_ratio * 400.0) + (edge_score * 3.0);
    let mut relevance = res_score + landscape_bonus + photo_richness;
    if is_institutional {
        relevance -= 10000.0;
    }
    if is_logo_or_qr {
        relevance -= 20000.0;
    }

    let reason = if is_map_tile {
        "Mapa web (tile)".to_string()
    } else if is_logo_or_qr {
        format!("Logo/QR ({w}x{h})")
    } else if too_small {
        format!("Baja resolución ({w}x{h})")
    } else {
        String::new()
    };

    let ahash = compute_ahash(&im);
    let is_already_jpeg = raw_bytes.len() >= 3
        && raw_bytes[0] == 0xFF
        && raw_bytes[1] == 0xD8
        && raw_bytes[2] == 0xFF;
    let jpg_bytes = if is_already_jpeg {
        raw_bytes.to_vec()
    } else {
        let rgb_out = im.to_rgb8();
        let mut buf = Vec::new();
        if DynamicImage::ImageRgb8(rgb_out)
            .write_to(&mut Cursor::new(&mut buf), ImageFormat::Jpeg)
            .is_err()
        {
            return None;
        }
        buf
    };

    let safe_name = format!(
        "img_{:03}_{}.jpg",
        idx + 1,
        sanitize_slug(
            Path::new(filename)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("foto"),
            20
        )
    );

    let meta = json!({
        "id": format!("web_{idx}_{}", sanitize_slug(filename, 14)),
        "file": safe_name,
        "name": safe_name,
        "width": w,
        "height": h,
        "byteSize": jpg_bytes.len(),
        "hash": ahash,
        "included": !excluded,
        "reason": reason,
        "srcName": filename,
        "srcSize": raw_bytes.len(),
        "isLogoOrQr": is_logo_or_qr,
        "isInstitutional": is_institutional,
        "relevanceScore": (relevance * 10.0).round() / 10.0,
    });
    Some((meta, jpg_bytes))
}

fn deduplicate_photos(mut items: Vec<(Value, Vec<u8>)>, min_photos_target: usize) -> Vec<(Value, Vec<u8>)> {
    let mut order: Vec<usize> = (0..items.len()).collect();
    order.sort_by(|&a, &b| {
        let area_a = items[a].0.get("width").and_then(|v| v.as_u64()).unwrap_or(0)
            * items[a].0.get("height").and_then(|v| v.as_u64()).unwrap_or(0);
        let area_b = items[b].0.get("width").and_then(|v| v.as_u64()).unwrap_or(0)
            * items[b].0.get("height").and_then(|v| v.as_u64()).unwrap_or(0);
        area_b.cmp(&area_a)
    });

    let mut kept: Vec<(String, String)> = Vec::new();
    let is_dup = |ph: &Value, kept_list: &[(String, String)]| -> bool {
        let h = ph.get("hash").and_then(|v| v.as_str()).unwrap_or("");
        let key = canonical_image_key(ph.get("name").and_then(|v| v.as_str()).unwrap_or(""));
        for (kh, kk) in kept_list {
            if !h.is_empty() && !kh.is_empty() && hamming_distance(h, kh) <= 4 {
                return true;
            }
            if key.len() >= 5 && !kk.is_empty() && key == *kk {
                return true;
            }
        }
        false
    };

    // Paso 1: Deduplicar incluidas
    for &idx in &order {
        let inc = items[idx].0.get("included").and_then(|v| v.as_bool()).unwrap_or(true);
        if !inc {
            continue;
        }
        if is_dup(&items[idx].0, &kept) {
            if let Some(obj) = items[idx].0.as_object_mut() {
                let w = obj.get("width").and_then(|v| v.as_u64()).unwrap_or(0);
                let h = obj.get("height").and_then(|v| v.as_u64()).unwrap_or(0);
                obj.insert("included".into(), json!(false));
                obj.insert("reason".into(), json!(format!("Duplicada ({w}x{h})")));
            }
        } else {
            let h = items[idx].0.get("hash").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let k = canonical_image_key(items[idx].0.get("name").and_then(|v| v.as_str()).unwrap_or(""));
            kept.push((h, k));
        }
    }

    // Paso 2: Rescate si hay menos de 8 fotos incluidas
    let mut included_count = items
        .iter()
        .filter(|(m, _)| m.get("included").and_then(|v| v.as_bool()).unwrap_or(false))
        .count();
    if included_count < min_photos_target {
        for &idx in &order {
            if included_count >= min_photos_target {
                break;
            }
            let inc = items[idx].0.get("included").and_then(|v| v.as_bool()).unwrap_or(false);
            if inc {
                continue;
            }
            let reason_l = items[idx]
                .0
                .get("reason")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_lowercase();
            if reason_l.contains("duplicada") || reason_l.contains("mapa") || reason_l.contains("tile") {
                continue;
            }
            if items[idx].0.get("isLogoOrQr").and_then(|v| v.as_bool()).unwrap_or(false) {
                continue;
            }
            let w = items[idx].0.get("width").and_then(|v| v.as_u64()).unwrap_or(0);
            let h = items[idx].0.get("height").and_then(|v| v.as_u64()).unwrap_or(0);
            if w < 90 || h < 75 || (w * h) < 8500 {
                continue;
            }
            if is_dup(&items[idx].0, &kept) {
                continue;
            }
            if let Some(obj) = items[idx].0.as_object_mut() {
                obj.insert("included".into(), json!(true));
                obj.insert("rescuedLowQuality".into(), json!(true));
                obj.insert("reason".into(), json!(format!("Rescatada menor calidad ({w}x{h})")));
            }
            let hash = items[idx].0.get("hash").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let k = canonical_image_key(items[idx].0.get("name").and_then(|v| v.as_str()).unwrap_or(""));
            kept.push((hash, k));
            included_count += 1;
        }
    }

    // Paso 3: Ordenar (incluidas -> reales relevantes -> rescatadas -> institucionales al final)
    items.sort_by(|(a, _), (b, _)| {
        let key_of = |ph: &Value| -> (u8, u8, u8, i64, i64) {
            let inc = if ph.get("included").and_then(|v| v.as_bool()).unwrap_or(false) { 0 } else { 1 };
            let inst = if ph.get("isInstitutional").and_then(|v| v.as_bool()).unwrap_or(false) { 1 } else { 0 };
            let resc = if ph.get("rescuedLowQuality").and_then(|v| v.as_bool()).unwrap_or(false) { 1 } else { 0 };
            let rel = -(ph.get("relevanceScore").and_then(|v| v.as_f64()).unwrap_or(0.0) * 10.0) as i64;
            let area = -((ph.get("width").and_then(|v| v.as_u64()).unwrap_or(0)
                * ph.get("height").and_then(|v| v.as_u64()).unwrap_or(0)) as i64);
            (inc, inst, resc, rel, area)
        };
        key_of(a).cmp(&key_of(b))
    });
    items
}

fn parse_arg_money_int(raw_num: &str) -> u64 {
    let re_cents = rx(r"[,.]\d{1,2}$");
    let stripped = re_cents.replace(raw_num.trim(), "");
    let digits: String = stripped.chars().filter(|c| c.is_ascii_digit()).collect();
    digits.parse::<u64>().unwrap_or(0)
}

fn extract_expenses(text: &str) -> (u64, String) {
    let p1 = rx(r"(?i)expensas\s*(?:aprox\.?|aproximadas|mensuales|ordinarias|de)?\s*[:\-]?\s*(U\$D|USD|US\$|AR\$|ARS|\$)?\s*([\d]{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|[\d]{2,9}(?:[.,]\d{1,2})?)");
    let p2 = rx(r"(?i)(?:\+\s*)?(U\$D|USD|US\$|AR\$|ARS|\$)\s*([\d]{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|[\d]{2,9}(?:[.,]\d{1,2})?)\s*(?:de\s+)?expensas");
    for re in [&p1, &p2] {
        if let Some(cap) = re.captures(text) {
            let cur_tok = cap.get(1).map(|m| m.as_str()).unwrap_or("").to_uppercase();
            let val = parse_arg_money_int(cap.get(2).map(|m| m.as_str()).unwrap_or(""));
            if val > 0 {
                let cur = if cur_tok.contains("U$D") || cur_tok.contains("USD") || cur_tok.contains("US$") {
                    "USD"
                } else {
                    "ARS"
                };
                return (val, cur.to_string());
            }
        }
    }
    (0, "ARS".to_string())
}

fn extract_split_prices(price_str: &str, full_text: &str) -> (u64, u64) {
    let re_usd = rx(r"(?i)(?:U\$D|USD|US\$)\s*([\d.,]+)");
    let re_ars = rx(r"(?i)(?:ARS|AR\$|(?:^|[^A-Za-z])\$)\s*([\d.,]+)");
    let re_ars_strict = rx(r"(?i)(?:ARS|AR\$)\s*([\d.,]+)");
    let skip_ctx = rx(r"(?i)(?:expensas?|cuotas?|anticipo|por\s*m2|por\s*m²|/\s*m2|/\s*m²|comisi[oó]n)");

    let pick_valid = |haystack: &str, re: &regex::Regex, min_val: u64| -> u64 {
        for cap in re.captures_iter(haystack) {
            let Some(m_full) = cap.get(0) else { continue };
            let Some(m_num) = cap.get(1) else { continue };
            let val = parse_arg_money_int(m_num.as_str());
            if val < min_val {
                continue;
            }
            let ctx_start = m_full.start().saturating_sub(28);
            let ctx_end = (m_full.end() + 22).min(haystack.len());
            let mut s = ctx_start;
            while s > 0 && !haystack.is_char_boundary(s) { s -= 1; }
            let mut e = ctx_end;
            while e < haystack.len() && !haystack.is_char_boundary(e) { e += 1; }
            if skip_ctx.is_match(&haystack[s..e]) {
                continue;
            }
            return val;
        }
        0
    };

    let mut usd_val = pick_valid(price_str, &re_usd, 100);
    let mut ars_val = pick_valid(price_str, &re_ars, 10_000);

    if !full_text.is_empty() && !(usd_val > 0 && ars_val > 0) {
        let head: String = full_text.chars().take(1200).collect();
        if usd_val == 0 {
            usd_val = pick_valid(&head, &re_usd, 1_500);
        }
        if ars_val == 0 {
            ars_val = pick_valid(&head, &re_ars_strict, 50_000);
        }
    }
    (usd_val, ars_val)
}

fn normalize_property_and_operation(raw_type: &str) -> (String, String) {
    let low = raw_type.to_lowercase();
    let ptype = if low.contains("departamento") || low.contains("depto") {
        "Departamento"
    } else if low.contains("dúplex") || low.contains("duplex") {
        "Dúplex"
    } else if low.contains("ph") {
        "PH"
    } else if low.contains("casa") {
        "Casa"
    } else if low.contains("terreno") || low.contains("lote") {
        "Terreno / Lote"
    } else if low.contains("local") {
        "Local Comercial"
    } else if low.contains("oficina") {
        "Oficina"
    } else if low.contains("cochera") || low.contains("garage") {
        "Cochera"
    } else if low.contains("galpón") || low.contains("galpon") || low.contains("depósito") {
        "Galpón / Depósito"
    } else if low.contains("campo") || low.contains("chacra") {
        "Campo"
    } else if low.contains("quinta") {
        "Quinta"
    } else {
        "Propiedad"
    };

    let op = if low.contains("temporario") || low.contains("temporal") {
        "Alquiler Temporario"
    } else if low.contains("alquiler") || low.contains("alquila") {
        "Alquiler"
    } else if low.contains("permuta") {
        "Permuta"
    } else {
        "Venta"
    };
    (ptype.to_string(), op.to_string())
}

fn format_thousands(n: u64) -> String {
    let s = n.to_string();
    let mut out = String::new();
    for (i, ch) in s.chars().rev().enumerate() {
        if i > 0 && i % 3 == 0 {
            out.push('.');
        }
        out.push(ch);
    }
    out.chars().rev().collect()
}

fn build_post_text(prop: &Map<String, Value>) -> String {
    let s = |k: &str| prop.get(k).and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
    let clean_addr = strip_file_extension(&s("address"));
    let sale_title = s("saleTitle");
    let ptype = {
        let t = s("type");
        if t.is_empty() { "Propiedad".to_string() } else { t }
    };
    let op_type = s("operationType");
    let headline = if !sale_title.is_empty() {
        sale_title
    } else if !op_type.is_empty() && !clean_addr.is_empty() {
        format!("{} EN {} — {}", ptype.to_uppercase(), op_type.to_uppercase(), clean_addr.to_uppercase())
    } else {
        format!("{} — {}", ptype.to_uppercase(), clean_addr.to_uppercase())
    };
    let mut lines = vec![headline];

    let loc = s("location");
    let nb = s("neighborhood");
    let between = s("betweenStreets");
    if !clean_addr.is_empty() || !nb.is_empty() || !loc.is_empty() {
        let mut loc_parts: Vec<String> = Vec::new();
        if !clean_addr.is_empty() {
            loc_parts.push(clean_addr.clone());
        }
        if !between.is_empty() {
            loc_parts.push(format!("(entre {between})"));
        }
        let zone = if !nb.is_empty() && !loc.is_empty() && !loc.to_lowercase().contains(&nb.to_lowercase()) {
            format!("{nb}, {loc}")
        } else if !loc.is_empty() {
            loc.clone()
        } else {
            nb.clone()
        };
        if !zone.is_empty() {
            loc_parts.push(zone);
        }
        lines.push(format!("Ubicación: {}", loc_parts.join(" · ")));
    }

    let price_usd = prop.get("priceUsd").and_then(|v| v.as_u64()).unwrap_or(0);
    let price_ars = prop.get("priceArs").and_then(|v| v.as_u64()).unwrap_or(0);
    let price_display = if price_usd > 0 {
        format!("USD {}", format_thousands(price_usd))
    } else if price_ars > 0 {
        format!("ARS $ {}", format_thousands(price_ars))
    } else {
        s("price")
    };
    let exp_amt = prop.get("expensesAmount").and_then(|v| v.as_u64()).unwrap_or(0);
    let exp_cur = { let c = s("expensesCurrency"); if c.is_empty() { "ARS".to_string() } else { c } };
    if !price_display.is_empty() {
        if exp_amt > 0 {
            let exp_fmt = if exp_cur.eq_ignore_ascii_case("USD") {
                format!("USD {}", format_thousands(exp_amt))
            } else {
                format!("$ {}", format_thousands(exp_amt))
            };
            lines.push(format!("Valor: {price_display} · Expensas: {exp_fmt}"));
        } else {
            lines.push(format!("Valor: {price_display}"));
        }
    }

    let mut cond_items: Vec<String> = Vec::new();
    if prop.get("aptCredit").and_then(|v| v.as_bool()).unwrap_or(false) {
        cond_items.push("Apto crédito hipotecario".to_string());
    }
    if prop.get("acceptsSwap").and_then(|v| v.as_bool()).unwrap_or(false) {
        cond_items.push("Acepta permuta".to_string());
    }
    if !s("condition").is_empty() {
        cond_items.push(format!("Estado: {}", s("condition")));
    }
    if !s("antiquity").is_empty() {
        cond_items.push(format!("Antigüedad: {}", s("antiquity")));
    }
    if !s("orientation").is_empty() {
        cond_items.push(format!("Orientación: {}", s("orientation")));
    }
    if !s("disposition").is_empty() {
        cond_items.push(format!("Disposición: {}", s("disposition")));
    }
    if !cond_items.is_empty() {
        lines.push(format!("Condiciones: {}", cond_items.join(" · ")));
    }

    let mut surf_lines: Vec<String> = Vec::new();
    if !s("surfaces").is_empty() {
        for ln in s("surfaces").lines() {
            let t = ln.trim();
            if !t.is_empty() {
                surf_lines.push(format!("• {t}"));
            }
        }
    }
    if !surf_lines.is_empty() {
        lines.push(String::new());
        lines.push("Superficies y medidas:".to_string());
        lines.extend(surf_lines);
    }

    let mut feat_lines: Vec<String> = Vec::new();
    if !s("features").is_empty() {
        for tok in s("features").split(|c| c == '|' || c == '\n') {
            let t = tok.trim();
            if !t.is_empty() {
                feat_lines.push(format!("• {t}"));
            }
        }
    }
    if !feat_lines.is_empty() {
        lines.push(String::new());
        lines.push("Características principales:".to_string());
        lines.extend(feat_lines);
    }

    let raw_svcs = s("services");
    if !raw_svcs.is_empty() {
        let svcs: Vec<&str> = raw_svcs
            .split(|c| c == '·' || c == '|' || c == '\n')
            .map(|x| x.trim().trim_start_matches('-').trim())
            .filter(|x| !x.is_empty())
            .collect();
        if !svcs.is_empty() {
            lines.push(String::new());
            lines.push(format!("Servicios y amenities: {}", svcs.join(" · ")));
        }
    }

    if !s("description").is_empty() {
        let clean_desc = rx(r"(?im)^(?:UBICACI[OÓ]N|DESCRIPCI[OÓ]N)\s*:\s*")
            .replace_all(&s("description"), "")
            .trim()
            .to_string();
        if !clean_desc.is_empty() {
            lines.push(String::new());
            lines.push(clean_desc);
        }
    }

    if !s("url").is_empty() {
        lines.push(String::new());
        lines.push(format!("Ficha web: {}", s("url")));
    }
    lines.join("\n").trim().to_string()
}

fn grab_section(lines: &[String], starts: &[&str], stops: &[&str]) -> String {
    let idx = lines.iter().position(|ln| {
        let clean = ln.trim_end_matches(':').to_lowercase();
        starts.iter().any(|st| clean == st.to_lowercase())
    });
    let Some(start_idx) = idx else {
        return String::new();
    };
    let mut buf = Vec::new();
    for ln in &lines[start_idx + 1..] {
        let low = ln.trim_end_matches(':').to_lowercase();
        if stops
            .iter()
            .any(|st| {
                let stl = st.to_lowercase();
                low == stl || low.starts_with(&stl)
            })
        {
            break;
        }
        buf.push(ln.as_str());
    }
    buf.join("\n").trim().to_string()
}

fn detect_portal(og_url: &str, raw_title: &str) -> String {
    let combo = format!("{og_url} {raw_title}").to_lowercase();
    if combo.contains("propia.com") || combo.contains("| propia") {
        "Propia".to_string()
    } else if combo.contains("adinco.net") {
        "Adinco".to_string()
    } else if combo.contains("argenprop") {
        "Argenprop".to_string()
    } else if combo.contains("zonaprop") {
        "ZonaProp".to_string()
    } else if combo.contains("mercadolibre") {
        "MercadoLibre".to_string()
    } else {
        "HTML".to_string()
    }
}

fn valid_coord(lat: f64, lng: f64) -> bool {
    lat.is_finite()
        && lng.is_finite()
        && lat.abs() > 0.1
        && lng.abs() > 0.1
        && (-90.0..=90.0).contains(&lat)
        && (-180.0..=180.0).contains(&lng)
}

fn extract_coordinates(raw: &str) -> (Option<f64>, Option<f64>) {
    // 1. JSON "latitude": -32.9477 ... "longitude": -60.6408 (Adinco, MercadoLibre, JSON-LD)
    let re_json = rx(r#"(?i)"latitude"\s*:\s*"?(-?\d{1,2}\.\d{4,10})"?[\s\S]{0,80}?"longitude"\s*:\s*"?(-?\d{1,3}\.\d{4,10})"?"#);
    if let Some(c) = re_json.captures(raw) {
        if let (Ok(lat), Ok(lng)) = (c[1].parse::<f64>(), c[2].parse::<f64>()) {
            if valid_coord(lat, lng) {
                return (Some(lat), Some(lng));
            }
        }
    }

    // 2. Texto plano: Latitud -32.9477 ... Longitud -60.6408 (Adinco ficha)
    let re_txt = rx(r"(?is)latitud[:\s]+(-?\d{1,2}\.\d{4,10}).{0,60}?longitud[:\s]+(-?\d{1,3}\.\d{4,10})");
    if let Some(c) = re_txt.captures(raw) {
        if let (Ok(lat), Ok(lng)) = (c[1].parse::<f64>(), c[2].parse::<f64>()) {
            if valid_coord(lat, lng) {
                return (Some(lat), Some(lng));
            }
        }
    }

    // 3. URLs de mapas: center=-32.9478%2C-60.6400 o @-32.9478,-60.6400
    let re_url = rx(r"(?i)(?:center=|@)(-?\d{1,2}\.\d{4,10})(?:,|%2C)(-?\d{1,3}\.\d{4,10})");
    if let Some(c) = re_url.captures(raw) {
        if let (Ok(lat), Ok(lng)) = (c[1].parse::<f64>(), c[2].parse::<f64>()) {
            if valid_coord(lat, lng) {
                return (Some(lat), Some(lng));
            }
        }
    }

    // 4. Array compacto (Propia): ,-32.947716,-60.640858,
    let re_arr = rx(r",(-?\d{1,2}\.\d{5,8}),(-?\d{1,3}\.\d{5,8}),");
    if let Some(c) = re_arr.captures(raw) {
        if let (Ok(lat), Ok(lng)) = (c[1].parse::<f64>(), c[2].parse::<f64>()) {
            if valid_coord(lat, lng) {
                return (Some(lat), Some(lng));
            }
        }
    }

    (None, None)
}

fn extract_pdf_embedded_jpegs(pdf_bytes: &[u8]) -> Vec<(Value, Vec<u8>)> {
    let mut photos = Vec::new();
    let mut pos = 0usize;
    let mut idx = 0usize;
    let len = pdf_bytes.len();
    while pos + 4 < len && idx < 40 {
        if pdf_bytes[pos] == 0xFF && pdf_bytes[pos + 1] == 0xD8 && pdf_bytes[pos + 2] == 0xFF {
            let start = pos;
            let mut end = None;
            let mut j = pos + 3;
            while j + 1 < len {
                if pdf_bytes[j] == 0xFF && pdf_bytes[j + 1] == 0xD9 {
                    end = Some(j + 2);
                    break;
                }
                j += 1;
            }
            if let Some(e) = end {
                let slice = &pdf_bytes[start..e];
                if slice.len() >= 2500 {
                    let fname = format!("pdf_img_{:02}.jpg", idx + 1);
                    if let Some(rec) = analyze_and_encode_image(slice, &fname, false, 180, 120, idx) {
                        photos.push(rec);
                        idx += 1;
                    }
                }
                pos = e;
                continue;
            }
        }
        pos += 1;
    }
    deduplicate_photos(photos, IMG_MIN_PHOTOS_TARGET)
}


pub fn parse_property_text(
    raw_text: &str,
    file_name: &str,
    source_type: &str,
    base_url: &str,
    explicit_url: &str,
    hints: &HashMap<String, String>,
) -> Value {
    let stem = strip_file_extension(file_name);
    let ws_re = rx(r"\s+");
    let lines: Vec<String> = raw_text
        .lines()
        .map(|ln| ws_re.replace_all(ln.trim(), " ").to_string())
        .filter(|ln| !ln.is_empty())
        .collect();
    let full = lines.join("\n");

    let code_re = rx(r"(?i)\b([A-ZÁÉÍÓÚÑ]{2,20}-\d{2,8})\b");
    let bad_code_re = rx(r"(?i)^(DURATION|UTF|ISO|SHA|MD|CSS|JS|HTTP|HTTPS|FONT|ICON|BORDER|MARGIN|PADDING|WIDTH|HEIGHT|COLOR|SIZE|MAX|MIN|GRID|FLEX|COL|ROW|GAP|ZINDEX|OPACITY|SCALE|ROTATE|TRANSITION|ANIMATION|LINEAR|RADIAL|RGBA|HSL|ERROR|STATUS|CODE|VERSION|BUILD|CHROME|SAFARI|MOZILLA|WEBKIT|ARIA|DATA|TEST)-\d+$");
    let is_synthetic_capture_stem = |s: &str| -> bool {
        let up = s.trim().to_uppercase();
        up.ends_with("_CAPTURA") || up.ends_with("-CAPTURA") || up == "CAPTURA" || up == "WEB-CAPTURA"
    };
    let mut code = String::new();
    for src in [explicit_url, full.as_str(), stem.as_str()] {
        if src == stem.as_str() && is_synthetic_capture_stem(src) {
            continue;
        }
        for cap in code_re.captures_iter(src) {
            if let Some(m) = cap.get(1) {
                let cand = m.as_str().to_uppercase();
                if !bad_code_re.is_match(&cand) && !is_synthetic_capture_stem(&cand) {
                    code = cand;
                    break;
                }
            }
        }
        if !code.is_empty() {
            break;
        }
    }

    // Extracción universal de código único para portales e inmobiliarias:
    // evita colisiones como ADINCO-CAPTURA cuando el aviso usa doble guion (--ID) o slug sin número.
    let u_trim = explicit_url.trim();
    let u_low = u_trim.to_lowercase();
    let p_low = hints.get("sourcePortal").cloned().unwrap_or_default().to_lowercase();
    let portal_prefix: Option<String> = if u_low.contains("zonaprop") || p_low.contains("zonaprop") {
        Some("ZONAPROP".into())
    } else if u_low.contains("argenprop") || p_low.contains("argenprop") {
        Some("ARGEN".into())
    } else if u_low.contains("propia") || p_low.contains("propia") {
        Some("PROPIA".into())
    } else if u_low.contains("adinco") || p_low.contains("adinco") {
        Some("ADINCO".into())
    } else if u_low.contains("mercadolibre") || p_low.contains("mercadolibre") {
        Some("ML".into())
    } else if u_low.contains("remax") || p_low.contains("remax") {
        Some("REMAX".into())
    } else if !u_low.is_empty() {
        rx(r"^https?://([^/?#]+)")
            .captures(&u_low)
            .and_then(|c| c.get(1))
            .map(|m| {
                let stripped = rx(r"^(?:www|m|mobile|propiedades|casa|casas|departamento|departamentos|inmuebles|portal|app)\.")
                    .replace(m.as_str(), "")
                    .to_string();
                let label = stripped.split('.').next().unwrap_or("web");
                let trimmed = label
                    .strip_prefix("inmobiliaria")
                    .filter(|rest| rest.len() >= 3)
                    .unwrap_or(label);
                let clean: String = trimmed
                    .chars()
                    .filter(|ch| ch.is_ascii_alphanumeric())
                    .take(10)
                    .collect();
                if clean.len() >= 2 {
                    clean.to_uppercase()
                } else {
                    "WEB".into()
                }
            })
    } else {
        None
    };

    if let Some(ref ppref) = portal_prefix {
        let ml_id = rx(r"(?i)\bMLA-?(\d{6,14})\b")
            .captures(u_trim)
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_string());
        let url_num_id = rx(r"(?:--|-|/)(\d{4,12})(?:\.html|/|\?|#|$)")
            .captures(&u_low)
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_string());
        let query_id = rx(r"(?i)[?&](?:id|cod|codigo|aviso|propiedad|ref)=([a-z0-9_-]{3,16})")
            .captures(u_trim)
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_uppercase());
        let path_slug_num = u_low
            .split('?')
            .next()
            .unwrap_or("")
            .trim_end_matches('/')
            .rsplit('/')
            .next()
            .and_then(|seg| {
                rx(r"([a-z0-9]+-\d{2,10})$")
                    .captures(seg)
                    .and_then(|c| c.get(1))
                    .map(|m| m.as_str().to_uppercase())
            })
            .filter(|s| !bad_code_re.is_match(s) && !s.ends_with("-CAPTURA"));
        let text_labeled_id = rx(r"(?i)(?:c[óo]d(?:igo)?\.?|ref(?:erencia)?\.?|id\s+(?:de\s+)?(?:aviso|propiedad|inmueble))\s*[:#]?\s*([A-Z0-9][A-Z0-9_-]{2,14})")
            .captures(&full)
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_uppercase())
            .filter(|s| {
                s.chars().any(|ch| ch.is_ascii_digit())
                    && !bad_code_re.is_match(s)
                    && !is_synthetic_capture_stem(s)
            });

        let extracted_unique = ml_id
            .or(url_num_id)
            .or(query_id)
            .or(path_slug_num)
            .or(text_labeled_id);

        if let Some(uniq) = extracted_unique {
            let uniq_clean = uniq.trim_start_matches(&format!("{ppref}-"));
            let combined = format!("{ppref}-{uniq_clean}");
            code = combined.chars().take(24).collect();
        } else if code.is_empty() || is_synthetic_capture_stem(&code) {
            // Hash determinista FNV-1a de la URL normalizada: único por publicación y estable al recapturar
            let norm_for_hash = u_low.trim_end_matches('/');
            let mut h: u32 = 0x811c_9dc5;
            for b in norm_for_hash.as_bytes() {
                h ^= u32::from(*b);
                h = h.wrapping_mul(0x0100_0193);
            }
            code = format!("{ppref}-{:06X}", h & 0x00FF_FFFF);
        }
    }

    if code.is_empty() || is_synthetic_capture_stem(&code) {
        let fallback = if !stem.is_empty() && !is_synthetic_capture_stem(&stem) {
            stem.as_str()
        } else {
            "PROP"
        };
        code = sanitize_slug(fallback, 24).to_uppercase();
    }
    let code = normalize_code(&code);

    let price_re = rx(r"(?i)(?:U\$D|USD|US\$|\$)\s?[\d.,]+");
    let mut price = hints
        .get("price")
        .cloned()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            price_re
                .find(&full)
                .map(|m| ws_re.replace_all(m.as_str(), " ").trim().to_string())
                .unwrap_or_else(|| "Consultar".to_string())
        });

    let mut prop_type = hints.get("type").cloned().unwrap_or_default();
    let mut address = hints.get("address").cloned().unwrap_or_default();
    let mut between = String::new();
    let mut location = hints.get("location").cloned().unwrap_or_default();

    if let Some(h_idx) = lines
        .iter()
        .position(|ln| ln.to_uppercase().contains(&code) && ln.contains('|'))
    {
        if prop_type.is_empty() {
            if let Some((_, rhs)) = lines[h_idx].split_once('|') {
                prop_type = rhs.trim().to_string();
            }
        }
        let skip_sec = rx(r"(?i)^(Características|Superficies|Servicios|Descripción)$");
        let nxt: Vec<&String> = lines[h_idx + 1..(h_idx + 6).min(lines.len())]
            .iter()
            .filter(|ln| !skip_sec.is_match(ln) && !ln.contains(&price))
            .collect();
        if address.is_empty() && !nxt.is_empty() {
            address = nxt[0].clone();
        }
        let entre_re = rx(r"(?i)^entre\s");
        let pipe_re = rx(r"\s*\|\s*");
        for ln in nxt.iter().skip(1) {
            if entre_re.is_match(ln) {
                between = (*ln).clone();
            } else if ln.contains('|') && location.is_empty() {
                location = pipe_re.replace_all(ln, ", ").to_string();
            }
        }
    }

    if prop_type.is_empty() {
        let op_re = rx(r"(?i)(Departamento|Casa|Terreno|Lote|Local|Oficina|Cochera|Galpón|PH|Campo|Dúplex|Quinta|Tipo casa PH)[^\n]{0,35}(Venta|Alquiler|Temporario)");
        prop_type = op_re
            .find(&full)
            .map(|m| m.as_str().trim().to_string())
            .unwrap_or_else(|| "Propiedad en Venta".to_string());
    }

    if address.is_empty() {
        let nav_re = rx(r"(?i)^(inicio|home|propiedades|contacto|buscar|menu|inmobiliaria)");
        let cand = lines
            .iter()
            .find(|ln| ln.len() > 4 && ln.len() < 75 && !nav_re.is_match(ln))
            .map(|s| s.as_str())
            .unwrap_or(if stem.is_empty() { &code } else { &stem });
        address = strip_file_extension(cand);
    }

    let features = hints
        .get("features")
        .cloned()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            grab_section(
                &lines,
                &["Características", "Caracteristicas", "Ficha técnica", "Detalles"],
                &["Superficies", "Servicios", "Descripción", "Descripcion", "Ubicación", "Nota importante", "Mapa"],
            )
        });

    let surfaces = hints
        .get("surfaces")
        .cloned()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            grab_section(
                &lines,
                &[
                    "Superficies",
                    "Superficies y medidas",
                    "Superficie y medidas",
                    "Medidas",
                    "Dimensiones",
                ],
                &["Servicios", "Descripción", "Descripcion", "Características", "Caracteristicas", "Ubicación", "Nota importante"],
            )
        });

    let services = hints
        .get("services")
        .cloned()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            grab_section(
                &lines,
                &["Servicios", "Servicios disponibles", "Comodidades y servicios", "Amenities"],
                &[
                    "Descripción",
                    "Descripcion",
                    "Características",
                    "Caracteristicas",
                    "Superficies",
                    "Ubicación",
                    "Ubicacion",
                    "Ambientes",
                    "Información del anunciante",
                    "Informacion del anunciante",
                    "Datos del anunciante",
                    "Publicado hace",
                    "Propiedades similares",
                    "Avisos similares",
                    "Más Zonaprop",
                    "Mas Zonaprop",
                    "Botón de arrepentimiento",
                    "Defensa de las y los Consumidores",
                    "Defensa del Consumidor",
                    "Consultá por esta propiedad",
                    "Contactar",
                    "Denunciar",
                    "Ver más en",
                    "Ver mas en",
                    "Nota importante",
                    "Mapa",
                    "Compartir",
                ],
            )
        });

    let hint_desc = hints.get("description").cloned().unwrap_or_default();
    // Si el extractor estructurado ya entregó una descripción enfocada (>= 40 caracteres),
    // respetarla tal cual: nunca dejar que grab_section sobre combined_text matchee un subtítulo
    // interno como "DESCRIPCIÓN DE LA PROPIEDAD" y arrastre el menú/encabezado de raw_text.
    let mut description = if hint_desc.trim().len() >= 40 {
        hint_desc
    } else {
        let sec_desc = grab_section(
            &lines,
            &["Descripción", "Descripcion", "Descripción de la propiedad", "Detalle", "Observaciones"],
            &[
                "Nota importante",
                "Agente Responsable",
                "Propiedades similares",
                "Propiedades relacionadas",
                "Consultá por esta propiedad",
                "Consulta por esta propiedad",
                "Ubicación en el mapa",
                "Mapa de ubicación",
                "Compartir en",
                "Formulario de contacto",
                "Aviso legal",
            ],
        );
        if sec_desc.len() > hint_desc.len() {
            sec_desc
        } else {
            hint_desc
        }
    };
    if description.len() < 30 {
        let legal_re = rx(r"(?i)nota importante:|toda la información y medidas provistas|cookies|derechos reservados|copyright");
        let long_paras: Vec<&str> = lines
            .iter()
            .filter(|ln| ln.len() >= 60 && !legal_re.is_match(ln))
            .take(6)
            .map(|s| s.as_str())
            .collect();
        if !long_paras.is_empty() {
            description = long_paras.join("\n");
        }
    }

    let email_re = rx(r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}");
    let wa_re1 = rx(r"(?i)(\d{9,14})\s*\(Whatsapp\)");
    let wa_re2 = rx(r"(?i)whatsapp[:\s]+(\+?\d[\d\s-]{7,15})");
    let email = email_re
        .find_iter(&full)
        .map(|m| m.as_str().to_string())
        .find(|e| {
            let low = e.to_lowercase();
            !(low.contains("argenprop.")
                || low.contains("zonaprop.")
                || low.contains("mercadolibre.")
                || low.contains("mercadopago.")
                || low.contains("propia.com")
                || low.contains("adinco.")
                || low.contains("consumidor.gob.ar")
                || low.contains("noreply")
                || low.contains("no-reply")
                || low.starts_with("privacidad@")
                || low.starts_with("legales@")
                || low.starts_with("soporte@")
                || low.starts_with("ayuda@")
                || low.ends_with("@gmail.com")
                || low.ends_with("@hotmail.com")
                || low.ends_with("@outlook.com")
                || low.ends_with("@yahoo.com.ar"))
        })
        .unwrap_or_default();
    let wa = wa_re1
        .captures(&full)
        .or_else(|| wa_re2.captures(&full))
        .and_then(|c| c.get(1))
        .map(|m| format!("WhatsApp: {}", m.as_str().trim()))
        .unwrap_or_default();
    let agent = [wa, email]
        .into_iter()
        .filter(|x| !x.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");

    let clean_base = base_url.trim().trim_end_matches('/');
    let url = if !explicit_url.trim().is_empty() {
        explicit_url.trim().to_string()
    } else if !clean_base.is_empty() {
        format!("{clean_base}/{}", code.to_lowercase())
    } else {
        String::new()
    };

    let (mut price_usd, mut price_ars) = extract_split_prices(&price, &full);
    let (exp_amount, exp_currency) = extract_expenses(&full);
    let mut expenses_as_primary = false;
    if (price_usd <= 1 && price_ars <= 1) && exp_amount > 0 {
        expenses_as_primary = true;
        if exp_currency == "USD" {
            price_usd = exp_amount;
            price = format!("U$D {}", format_thousands(price_usd));
        } else {
            price_ars = exp_amount;
            price = format!("$ {} ARS", format_thousands(price_ars));
        }
    }

    let (num_price, currency) = if price_usd > 0 {
        (price_usd.to_string(), "USD".to_string())
    } else if price_ars > 0 {
        (price_ars.to_string(), "ARS".to_string())
    } else {
        let digits: String = price.chars().filter(|c| c.is_ascii_digit()).collect();
        let cur = if price.to_uppercase().contains("USD") || price.to_uppercase().contains("U$D") {
            "USD"
        } else {
            "ARS"
        };
        (digits, cur.to_string())
    };

    let (norm_ptype, mut norm_op) = normalize_property_and_operation(&prop_type);
    // v1.3.5: Priorizar operación explícita en URL (ej. ZonaProp vecl* = Venta, alcl* = Alquiler)
    {
        let u_low = url.to_lowercase();
        if u_low.contains("/clasificado/vecl") || u_low.contains("-venta-") || u_low.contains("/venta/") {
            norm_op = "Venta".to_string();
        } else if u_low.contains("/clasificado/alcl") || u_low.contains("-alquiler-") || u_low.contains("/alquiler/") {
            norm_op = "Alquiler".to_string();
        }
    }
    let is_rent = norm_op.to_lowercase().contains("alquiler");
    let surf_re = rx(r"(?i)(\d+[\d.,]*\s*m(?:2|²))");
    let surf_tok = surf_re.find(&surfaces).map(|m| m.as_str().to_string()).unwrap_or_default();
    let clean_addr = strip_file_extension(&address);
    let loc_final = if location.is_empty() {
        "Santa Fe, Argentina".to_string()
    } else {
        location
    };
    let mp_title: String = [
        prop_type.clone(),
        surf_tok,
        clean_addr.clone(),
        loc_final.clone(),
    ]
    .into_iter()
    .filter(|x| !x.is_empty())
    .collect::<Vec<_>>()
    .join(" · ")
    .chars()
    .take(80)
    .collect();

    let mut obj = Map::new();
    obj.insert("id".into(), json!(format!("p_{}_{}", code.to_lowercase(), Local::now().timestamp_millis() % 100000)));
    obj.insert("sourceType".into(), json!(source_type));
    obj.insert("fileName".into(), json!(if stem.is_empty() { code.clone() } else { stem }));
    obj.insert("code".into(), json!(code));
    obj.insert("folderName".into(), json!(code));
    let z1_title = format!("{} {} {}", hints.get("saleTitle").cloned().unwrap_or_default(), clean_addr, &prop_type);
    let z2_specs = format!("{features} {surfaces}");
    let contextual_ptype = infer_property_type_scored(&z1_title, &z2_specs, &description)
        .map(str::to_string)
        .unwrap_or_else(|| if norm_ptype.is_empty() { "Casa".to_string() } else { norm_ptype.clone() });
    obj.insert("propertyType".into(), json!(contextual_ptype));
    obj.insert("operationType".into(), json!(norm_op));
    obj.insert("type".into(), json!(format!("{contextual_ptype} · {norm_op}")));
    obj.insert("address".into(), json!(clean_addr));
    obj.insert("betweenStreets".into(), json!(between));
    obj.insert("location".into(), json!(loc_final));
    obj.insert("price".into(), json!(price));
    obj.insert("priceUsd".into(), json!(price_usd));
    obj.insert("priceArs".into(), json!(price_ars));
    obj.insert("expensesAmount".into(), json!(exp_amount));
    obj.insert("expensesCurrency".into(), json!(exp_currency));
    obj.insert("expensesAsPrimary".into(), json!(expenses_as_primary));
    let (features_clean, surfaces_split) =
        split_and_clean_features_and_surfaces(&features, &surfaces);
    let desc_clean = sanitize_property_description(&description);
    let surfaces_clean = enrich_surfaces_with_description_measurements(&surfaces_split, &desc_clean);
    let services_clean = clean_services_with_context(&services, &desc_clean, &features_clean);
    obj.insert("surfaces".into(), json!(surfaces_clean));
    obj.insert("features".into(), json!(features_clean));
    obj.insert("services".into(), json!(services_clean));
    obj.insert("description".into(), json!(desc_clean));
    obj.insert("agent".into(), json!(agent));
    obj.insert("url".into(), json!(url));
    obj.insert("photos".into(), json!([]));
    obj.insert("rawBackups".into(), json!([]));
    obj.insert("mpStatus".into(), json!("Pendiente"));
    obj.insert("mpCategory".into(), json!(if is_rent { "Alquileres · Propiedad en alquiler" } else { "Propiedades en venta" }));
    obj.insert("mpNumericPrice".into(), json!(num_price));
    obj.insert("mpCurrency".into(), json!(currency));
    obj.insert("mpTitle".into(), json!(mp_title));
    obj.insert("mpDate".into(), json!(""));
    obj.insert("mpFbLink".into(), json!(""));
    obj.insert("mpNotes".into(), json!(""));
    let sale_title = hints
        .get("saleTitle")
        .cloned()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| mp_title.clone());
    let apt_credit = detect_apt_credit(&full);
    let accepts_swap = detect_accepts_swap(&full);
    let (mut lat_opt, mut lng_opt) = (
        hints.get("lat").and_then(|s| s.parse::<f64>().ok()),
        hints.get("lng").and_then(|s| s.parse::<f64>().ok()),
    );
    if lat_opt.is_none() || lng_opt.is_none() {
        let (fl, fn_) = extract_coordinates(&full);
        if lat_opt.is_none() { lat_opt = fl; }
        if lng_opt.is_none() { lng_opt = fn_; }
    }
    let portal = hints
        .get("sourcePortal")
        .cloned()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| source_type.to_string());

    let factors = extract_property_factors(&features_clean, &desc_clean, &clean_addr, &loc_final);
    let ptype_low_chk = contextual_ptype.to_lowercase();
    let disallow_credit_type = ptype_low_chk.contains("terreno")
        || ptype_low_chk.contains("lote")
        || ptype_low_chk.contains("cochera")
        || ptype_low_chk.contains("garage");
    let final_apt_credit = !disallow_credit_type && (apt_credit || factors.apt_credit);
    if !factors.locality.is_empty() {
        obj.insert("location".into(), json!(factors.locality));
    }
    let final_neighborhood = hints
        .get("neighborhood")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| factors.neighborhood.clone());
    obj.insert("neighborhood".into(), json!(final_neighborhood));
    obj.insert("condition".into(), json!(factors.condition));
    obj.insert("antiquity".into(), json!(factors.antiquity));
    obj.insert("orientation".into(), json!(factors.orientation));
    obj.insert("disposition".into(), json!(factors.disposition));
    let effective_loc = if !factors.locality.is_empty() { &factors.locality } else { &loc_final };
    let featured_title = build_featured_sale_title(
        &contextual_ptype,
        &norm_op,
        &features_clean,
        &services_clean,
        &surfaces_clean,
        &desc_clean,
        &final_neighborhood,
        effective_loc,
        final_apt_credit,
        accepts_swap,
    );
    let final_sale_title = if !featured_title.is_empty() { featured_title } else { sale_title.to_uppercase() };
    let origin = classify_property_origin(&code, &portal, &url, "");
    obj.insert("saleTitle".into(), json!(final_sale_title));
    obj.insert("propertyOrigin".into(), json!(origin));
    obj.insert("aptCredit".into(), json!(final_apt_credit));
    obj.insert("acceptsSwap".into(), json!(accepts_swap));
    obj.insert("sourcePortal".into(), json!(portal));
    if let (Some(la), Some(lo)) = (lat_opt, lng_opt) {
        obj.insert("latitude".into(), json!(la));
        obj.insert("longitude".into(), json!(lo));
        obj.insert("geoPrecision".into(), json!("exact"));
    }
    obj.insert("geminiEnhanced".into(), json!(false));
    obj.insert(
        "tracking".into(),
        json!({
            "marketStatus": "Activa",
            "initialPrice": num_price,
            "visitPeriods": [],
            "channels": {},
            "monthly": []
        }),
    );
    let post_txt = build_post_text(&obj);
    obj.insert("postText".into(), json!(post_txt));
    Value::Object(obj)
}

fn decode_html_entities(s: &str) -> String {
    s.replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&aacute;", "á")
        .replace("&eacute;", "é")
        .replace("&iacute;", "í")
        .replace("&oacute;", "ó")
        .replace("&uacute;", "ú")
        .replace("&ntilde;", "ñ")
        .replace("&Aacute;", "Á")
        .replace("&Eacute;", "É")
        .replace("&Iacute;", "Í")
        .replace("&Oacute;", "Ó")
        .replace("&Uacute;", "Ú")
        .replace("&Ntilde;", "Ñ")
}

/// Elimina elementos HTML tachados o deshabilitados (ej. `<li class="disabled">Gas</li>`
/// o `<li><i class="fa-times"></i> Gas Natural</li>`) antes de convertir el HTML a texto plano,
/// evitando falsos positivos en servicios que la propiedad NO posee.
fn strip_disabled_html_items(html: &str) -> String {
    let del_re = rx(r"(?is)<(del|s|strike)\b[^>]*>.*?</(del|s|strike)>");
    let no_del = del_re.replace_all(html, " ");
    let disabled_li_re = rx(
        r#"(?i)(?:class\s*=\s*["'][^"']*\b(?:disabled|inactive|unavailable|no-disponible|sin-servicio|not-available|unchecked|tachado|line-through|service-no|no-service)\b|fa-times|fa-xmark|fa-close|icon-cross|bi-x-lg|bi-x-circle|text-decoration\s*:\s*line-through|✗|✘)"#,
    );
    let li_re = rx(r"(?is)<li\b[^>]*>.*?</li>");
    li_re
        .replace_all(&no_del, |caps: &regex::Captures| {
            let block = caps.get(0).map(|m| m.as_str()).unwrap_or("");
            if disabled_li_re.is_match(block) {
                " ".to_string()
            } else {
                block.to_string()
            }
        })
        .to_string()
}

fn strip_html_blocks_and_tags(html: &str) -> String {
    let block_re = rx(r"(?is)<(script|style|noscript|video|iframe|svg|nav|footer|aside|form|button)\b[^>]*>.*?</(script|style|noscript|video|iframe|svg|nav|footer|aside|form|button)>");
    let cleaned = block_re.replace_all(html, "\n");
    let active_only = strip_disabled_html_items(&cleaned);
    let br_re = rx(r"(?i)<(br|p|div|li|tr|h1|h2|h3|h4|h5|h6|section|article)\b[^>]*>");
    let with_nl = br_re.replace_all(&active_only, "\n");
    let tag_re = rx(r"(?s)<[^>]+>");
    let plain = tag_re.replace_all(&with_nl, " ");
    decode_html_entities(&plain)
}

fn looks_like_marketing_title(s: &str) -> bool {
    let low = s.trim().to_lowercase();
    if low.is_empty() || low.len() > 85 {
        return true;
    }
    let marketing_starts = [
        "venta ",
        "alquiler ",
        "departamento ",
        "depto ",
        "casa ",
        "ph ",
        "terreno ",
        "lote ",
        "local ",
        "oficina ",
        "cochera ",
        "galpón ",
        "galpon ",
        "duplex ",
        "dúplex ",
        "excelente ",
        "hermoso ",
        "hermosa ",
        "oportunidad ",
        "imperdible ",
    ];
    if marketing_starts.iter().any(|p| low.starts_with(p)) {
        return true;
    }
    low.contains("dormitorio") || low.contains("dorm.") || low.contains("ambientes") || low.contains("con balc")
}

fn clean_extracted_address(raw: &str) -> String {
    let tag_re = rx(r"(?s)<[^>]+>");
    let decoded = decode_html_entities(&tag_re.replace_all(raw, " "));
    let collapsed = rx(r"\s+").replace_all(&decoded, " ").trim().to_string();
    let trimmed = collapsed
        .trim_matches(|c: char| c == ',' || c == '-' || c == '|' || c == '·' || c == '"' || c == '\'')
        .trim()
        .to_string();
    if trimmed.contains('{') || trimmed.contains('}') || trimmed.contains("font-size") || trimmed.len() > 95 {
        return String::new();
    }
    trimmed
}

fn extract_structured_address_and_location(
    html: &str,
    raw_title: &str,
    full_text: &str,
    portal: &str,
) -> (String, String) {
    let mut addr = String::new();
    let mut loc = String::new();

    // 1. JSON-LD streetAddress / addressLocality (ZonaProp, Argenprop, etc.)
    if let Some(c) = rx(r#""streetAddress"\s*:\s*"([^"]{3,90})""#).captures(html) {
        let cand = clean_extracted_address(c.get(1).map(|m| m.as_str()).unwrap_or(""));
        if !cand.is_empty() && !looks_like_marketing_title(&cand) {
            addr = cand;
        }
    }
    if let Some(c) = rx(r#""addressLocality"\s*:\s*"([^"]{2,60})""#).captures(html) {
        let cand = clean_extracted_address(c.get(1).map(|m| m.as_str()).unwrap_or(""));
        if !cand.is_empty() {
            loc = cand;
        }
    }
    if let Some(c) = rx(r#""addressRegion"\s*:\s*"([^"]{2,60})""#).captures(html) {
        let reg = clean_extracted_address(c.get(1).map(|m| m.as_str()).unwrap_or(""));
        if !reg.is_empty() && !loc.to_lowercase().contains(&reg.to_lowercase()) {
            loc = if loc.is_empty() { reg } else { format!("{loc}, {reg}") };
        }
    }

    // 2. MercadoLibre embedded JSON item_address / item_location
    if addr.is_empty() {
        if let Some(c) = rx(r#""item_address"\s*:\s*"([^"]{3,90})""#).captures(html) {
            let cand = clean_extracted_address(c.get(1).map(|m| m.as_str()).unwrap_or(""));
            if !cand.is_empty() && !looks_like_marketing_title(&cand) {
                addr = cand;
            }
        }
    }
    if loc.is_empty() {
        if let Some(c) = rx(r#""item_location"\s*:\s*"([^"]{2,80})""#).captures(html) {
            let cand = clean_extracted_address(c.get(1).map(|m| m.as_str()).unwrap_or(""));
            if !cand.is_empty() {
                loc = cand;
            }
        }
    }

    // 3. Argenprop titlebar__address / ZonaProp section-location-property
    if addr.is_empty() {
        for pat in [
            r#"(?is)<(?:h2|h3|h4|p|div)[^>]*class="[^"]*titlebar__address[^"]*"[^>]*>(.*?)</(?:h2|h3|h4|p|div)>"#,
            r#"(?is)<(?:h2|h3|h4|p|div)[^>]*class="[^"]*section-location-property[^"]*"[^>]*>(.*?)</(?:h2|h3|h4|p|div)>"#,
        ] {
            if let Some(c) = rx(pat).captures(html) {
                let cand = clean_extracted_address(c.get(1).map(|m| m.as_str()).unwrap_or(""));
                if !cand.is_empty() && !looks_like_marketing_title(&cand) {
                    addr = cand.split(',').next().unwrap_or(&cand).trim().to_string();
                    break;
                }
            }
        }
    }

    // 4. Adinco / Propia <title> patterns
    let clean_title = rx(r"(?i)\s*[|–-]\s*(Propia|Argenprop|Zonaprop|Mercado\s*Libre|MercadoLibre|Adinco).*$")
        .replace(raw_title, "")
        .trim()
        .to_string();

    if addr.is_empty() && (portal == "Adinco" || clean_title.contains(" - ")) {
        let parts: Vec<&str> = clean_title.split(" - ").map(|s| s.trim()).filter(|s| !s.is_empty()).collect();
        if let Some(last) = parts.last() {
            if !looks_like_marketing_title(last) && rx(r"\d{2,5}").is_match(last) {
                addr = (*last).to_string();
            }
        }
    }

    if addr.is_empty() {
        // Propia style: "Ricardone 1200, Santa Fe VENTA DEPARTAMENTO..."
        if let Some(c) = rx(r"(?i)^((?:Bv\.|Av\.|Pte\.|Cda\.|Cortada|Pasaje|Pje\.)?\s*[A-ZÁÉÍÓÚÑ][a-zA-ZÁÉÍÓÚÑáéíóúñ\s\.]{2,32}\s+(?:al\s+)?\d{2,5})\b").captures(&clean_title) {
            let cand = c.get(1).map(|m| m.as_str().trim().to_string()).unwrap_or_default();
            if !cand.is_empty() && !looks_like_marketing_title(&cand) {
                addr = cand;
            }
        }
    }

    // 5. Structured text labels ("Dirección:", "Ubicación:", "Cortada Ricardone 1290")
    if addr.is_empty() {
        if let Some(c) = rx(r"(?im)^(?:Direcci[oó]n|Domicilio|Calle)\s*[:\-]\s*([^\n]{4,80})$").captures(full_text) {
            let cand = clean_extracted_address(c.get(1).map(|m| m.as_str()).unwrap_or(""));
            if !cand.is_empty() && !looks_like_marketing_title(&cand) {
                addr = cand;
            }
        }
    }
    if addr.is_empty() {
        if let Some(c) = rx(r"(?i)\b((?:Bv\.|Av\.|Pte\.|Cda\.|Cortada|Pasaje|Pje\.)\s*[A-ZÁÉÍÓÚÑ][a-zA-ZÁÉÍÓÚÑáéíóúñ\s\.]{2,28}\s+(?:al\s+)?\d{2,5})\b").captures(full_text) {
            let cand = clean_extracted_address(c.get(1).map(|m| m.as_str()).unwrap_or(""));
            if !cand.is_empty() && !looks_like_marketing_title(&cand) {
                addr = cand;
            }
        }
    }

    (addr, loc)
}


fn extract_js_json_object(html: &str, key_pat: &str) -> Option<Value> {
    let re = regex::Regex::new(&format!(r#"(?i)(?:const|let|var|"|')?\b{key_pat}\b(?:"|')?\s*[:=]\s*\{{"#)).ok()?;
    let m = re.find(html)?;
    let start_brace = html[m.start()..].find('{')? + m.start();
    let bytes = html.as_bytes();
    let mut depth = 0i32;
    let mut in_str = false;
    let mut escaped = false;
    let mut end_idx = None;
    let mut i = start_brace;
    while i < bytes.len() {
        let b = bytes[i];
        if in_str {
            if escaped {
                escaped = false;
            } else if b == b'\\' {
                escaped = true;
            } else if b == b'"' {
                in_str = false;
            }
        } else {
            if b == b'"' {
                in_str = true;
            } else if b == b'{' {
                depth += 1;
            } else if b == b'}' {
                depth -= 1;
                if depth == 0 {
                    end_idx = Some(i + 1);
                    break;
                }
            }
        }
        i += 1;
    }
    let end = end_idx?;
    serde_json::from_str::<Value>(&html[start_brace..end]).ok()
}

fn extract_zonaprop_structured(html: &str) -> (String, String, String) {
    let mut surf_lines: Vec<String> = Vec::new();
    let mut feat_lines: Vec<String> = Vec::new();
    let mut serv_lines: Vec<String> = Vec::new();

    if let Some(mf) = extract_js_json_object(html, "mainFeatures") {
        if let Some(obj) = mf.as_object() {
            for (_k, item) in obj {
                let icon = item.get("icon").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
                let label = item.get("label").and_then(|v| v.as_str()).unwrap_or("").trim();
                let measure = item.get("measure").and_then(|v| v.as_str()).unwrap_or("").trim();
                let val = item
                    .get("value")
                    .map(|v| v.as_str().map(str::to_string).unwrap_or_else(|| v.to_string()))
                    .unwrap_or_default();
                let val = val.trim();
                if val.is_empty() || val == "0" {
                    continue;
                }
                if icon.contains("stotal") || label.to_lowercase().contains("tot") {
                    surf_lines.push(format!("Sup. total: {val} {}", if measure.is_empty() { "m²" } else { measure }));
                } else if icon.contains("scubierta") || label.to_lowercase().contains("cub") {
                    surf_lines.push(format!("Sup. cubierta: {val} {}", if measure.is_empty() { "m²" } else { measure }));
                } else if icon.contains("sterreno") || label.to_lowercase().contains("terreno") {
                    surf_lines.push(format!("Sup. terreno: {val} {}", if measure.is_empty() { "m²" } else { measure }));
                } else if icon.contains("ambiente") || label.to_lowercase().contains("amb") {
                    feat_lines.push(format!("{val} ambientes"));
                } else if icon.contains("dormitorio") || label.to_lowercase().contains("dorm") {
                    feat_lines.push(format!("{val} dormitorios"));
                } else if icon.contains("bano") || label.to_lowercase().contains("bañ") {
                    feat_lines.push(format!("{val} baño(s)"));
                } else if icon.contains("cochera") || label.to_lowercase().contains("coch") {
                    feat_lines.push(format!("{val} cochera(s)"));
                } else if icon.contains("antiguedad") || label.to_lowercase().contains("año") {
                    feat_lines.push(format!("Antigüedad: {val} años"));
                } else if !label.is_empty() {
                    feat_lines.push(format!("{label}: {val}"));
                } else {
                    feat_lines.push(val.to_string());
                }
            }
        }
    }

    // Fallback DOM: <ul id="section-icon-features-property">...</ul>
    if surf_lines.is_empty() || feat_lines.is_empty() {
        if let Some(m_ul) = rx(r#"(?is)<ul[^>]+id=["']section-icon-features-property["'][^>]*>(.*?)</ul>"#).captures(html) {
            let ul_body = m_ul.get(1).map(|m| m.as_str()).unwrap_or("");
            let tag_re = rx(r"(?s)<[^>]+>");
            for li_cap in rx(r"(?is)<li[^>]*>(.*?)</li>").captures_iter(ul_body) {
                let raw_li = li_cap.get(1).map(|m| m.as_str()).unwrap_or("");
                let txt = decode_html_entities(&tag_re.replace_all(raw_li, " "));
                let clean = rx(r"\s+").replace_all(txt.trim(), " ").to_string();
                if clean.is_empty() {
                    continue;
                }
                let low = clean.to_lowercase();
                if low.contains("m²") || low.contains("m2") {
                    if low.contains("tot") && !surf_lines.iter().any(|s| s.to_lowercase().contains("total")) {
                        surf_lines.push(format!("Sup. total: {}", clean.replace("tot.", "").trim()));
                    } else if low.contains("cub") && !surf_lines.iter().any(|s| s.to_lowercase().contains("cubierta")) {
                        surf_lines.push(format!("Sup. cubierta: {}", clean.replace("cub.", "").trim()));
                    } else if !surf_lines.iter().any(|s| s.eq_ignore_ascii_case(&clean)) {
                        surf_lines.push(clean);
                    }
                } else if !feat_lines.iter().any(|f| f.eq_ignore_ascii_case(&clean)) {
                    feat_lines.push(clean);
                }
            }
        }
    }

    if let Some(gf) = extract_js_json_object(html, "generalFeatures") {
        if let Some(cats) = gf.as_object() {
            for (cat_name, items_val) in cats {
                let is_service_cat = cat_name.to_lowercase().contains("servicio");
                let Some(items_obj) = items_val.as_object() else { continue };
                for (_id, item) in items_obj {
                    let label = item.get("label").and_then(|v| v.as_str()).unwrap_or("").trim();
                    if label.is_empty() {
                        continue;
                    }
                    let val = item
                        .get("value")
                        .map(|v| v.as_str().map(str::to_string).unwrap_or_else(|| v.to_string()))
                        .unwrap_or_default();
                    let val = val.trim();
                    let low_val = val.to_lowercase();
                    if val == "0" || low_val == "no" || low_val == "false" {
                        continue;
                    }
                    let low_lbl = label.to_lowercase();
                    if low_lbl.contains("superficie") || low_lbl.contains("frente del terreno") || low_lbl.contains("largo del terreno") {
                        if !val.is_empty() {
                            surf_lines.push(format!("{label}: {val}"));
                        }
                        continue;
                    }
                    let entry = if val.is_empty() || low_val == "si" || low_val == "sí" || low_val == "true" || val == "1" {
                        label.to_string()
                    } else {
                        format!("{label}: {val}")
                    };
                    if is_service_cat {
                        serv_lines.push(entry);
                    } else {
                        feat_lines.push(entry);
                    }
                }
            }
        }
    }

    (surf_lines.join("\n"), feat_lines.join(" | "), serv_lines.join(" | "))
}

fn extract_adinco_next_data(html: &str) -> (String, String, String, String, String) {
    let mut surf_lines: Vec<String> = Vec::new();
    let mut feat_lines: Vec<String> = Vec::new();
    let mut serv_lines: Vec<String> = Vec::new();
    let mut addr_fallback = String::new();
    let mut full_desc = String::new();

    let Some(cap) = rx(r#"(?is)<script[^>]+id=["']__NEXT_DATA__["'][^>]*>(.*?)</script>"#).captures(html) else {
        return (String::new(), String::new(), String::new(), String::new(), String::new());
    };
    let Ok(nd) = serde_json::from_str::<Value>(cap.get(1).map(|m| m.as_str()).unwrap_or("")) else {
        return (String::new(), String::new(), String::new(), String::new(), String::new());
    };
    let Some(prop) = nd.pointer("/props/pageProps/property") else {
        return (String::new(), String::new(), String::new(), String::new(), String::new());
    };

    let num_f = |k: &str| -> Option<f64> {
        prop.get(k).and_then(|v| v.as_f64().or_else(|| v.as_str().and_then(|s| s.parse::<f64>().ok())))
    };

    if let Some(v) = num_f("totalArea").filter(|v| *v > 0.0) {
        surf_lines.push(format!("Sup. total: {} m²", v));
    }
    if let Some(v) = num_f("coveredArea").filter(|v| *v > 0.0) {
        surf_lines.push(format!("Sup. cubierta: {} m²", v));
    }
    if let Some(v) = num_f("landArea").filter(|v| *v > 0.0) {
        surf_lines.push(format!("Sup. terreno: {} m²", v));
    }
    if let Some(v) = num_f("buildableArea").filter(|v| *v > 0.0) {
        surf_lines.push(format!("Sup. edificable: {} m²", v));
    }
    if let (Some(w), Some(l)) = (num_f("width").filter(|v| *v > 0.0), num_f("length").filter(|v| *v > 0.0)) {
        surf_lines.push(format!("Medidas: {} x {} mts", w, l));
    }

    if let Some(v) = num_f("rooms").filter(|v| *v > 0.0) {
        feat_lines.push(format!("{} ambientes", v as u64));
    }
    if let Some(v) = num_f("bedrooms").filter(|v| *v > 0.0) {
        feat_lines.push(format!("{} dormitorios", v as u64));
    }
    if let Some(v) = num_f("bathrooms").filter(|v| *v > 0.0) {
        feat_lines.push(format!("{} baño(s)", v as u64));
    }
    if let Some(v) = num_f("garages").filter(|v| *v > 0.0) {
        feat_lines.push(format!("{} cochera(s)", v as u64));
    }
    if let Some(v) = num_f("old").filter(|v| *v > 0.0) {
        feat_lines.push(format!("Antigüedad: {} años", v as u64));
    }
    if let Some(v) = num_f("expenses").filter(|v| *v > 0.0) {
        feat_lines.push(format!("Expensas: $ {}", v as u64));
    }
    if let Some(ac) = prop.get("aptoCredito").and_then(|v| v.as_bool()) {
        feat_lines.push(if ac { "Apto crédito: Sí".into() } else { "Apto crédito: No".into() });
    }
    if let Some(pm) = prop.get("permuta").and_then(|v| v.as_bool()) {
        feat_lines.push(if pm { "Acepta permuta: Sí".into() } else { "Acepta permuta: No".into() });
    }
    if prop.get("allowsPets").and_then(|v| v.as_i64()).unwrap_or(0) > 0
        || prop.get("allowsPets").and_then(|v| v.as_bool()).unwrap_or(false)
    {
        feat_lines.push("Acepta mascotas".into());
    }
    if prop.get("professional").and_then(|v| v.as_i64()).unwrap_or(0) > 0
        || prop.get("professional").and_then(|v| v.as_bool()).unwrap_or(false)
    {
        feat_lines.push("Apto profesional".into());
    }

    for arr_k in ["others", "ambients", "buildingOthers"] {
        if let Some(arr) = prop.get(arr_k).and_then(|v| v.as_array()) {
            for it in arr {
                if let Some(name) = it.get("name").and_then(|v| v.as_str()) {
                    let t = name.trim();
                    if !t.is_empty() {
                        feat_lines.push(t.to_string());
                    }
                }
            }
        }
    }
    for arr_k in ["services", "buildingServices"] {
        if let Some(arr) = prop.get(arr_k).and_then(|v| v.as_array()) {
            for it in arr {
                if let Some(name) = it.get("name").and_then(|v| v.as_str()) {
                    let t = name.trim();
                    if !t.is_empty() {
                        serv_lines.push(t.to_string());
                    }
                }
            }
        }
    }

    if let Some(addr_obj) = prop.get("address").and_then(|v| v.as_object()) {
        let street = addr_obj.get("street").and_then(|v| v.as_str()).unwrap_or("").trim();
        let number = addr_obj.get("number").and_then(|v| v.as_str()).unwrap_or("").trim();
        if !street.is_empty() {
            addr_fallback = if number.is_empty() {
                street.to_string()
            } else {
                format!("{street} {number}")
            };
        }
    }

    for dk in ["description", "longDescription", "richDescription", "observations", "detail"] {
        if let Some(raw_d) = prop.get(dk).and_then(|v| v.as_str()) {
            let trimmed = raw_d.trim();
            if trimmed.len() > full_desc.len() {
                let with_breaks = rx(r"(?i)<br\s*/?>|</p>|</div>|</li>")
                    .replace_all(trimmed, "\n")
                    .to_string();
                let no_tags = rx(r"(?is)<[^>]+>").replace_all(&with_breaks, "").to_string();
                let unesc = decode_html_entities(&no_tags).trim().to_string();
                if unesc.len() > full_desc.len() {
                    full_desc = unesc;
                }
            }
        }
    }

    (surf_lines.join("\n"), feat_lines.join(" | "), serv_lines.join(" | "), addr_fallback, full_desc)
}

pub fn extract_html_metadata_only(
    html_bytes: &[u8],
    filename: &str,
    base_url: &str,
) -> Value {
    let html = String::from_utf8_lossy(html_bytes);
    let og_url = rx(r#"(?i)<meta[^>]+property=["']og:url["'][^>]+content=["']([^"']+)["']"#)
        .captures(&html)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(|| {
            rx(r#"(?i)<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']"#)
                .captures(&html)
                .and_then(|c| c.get(1))
                .map(|m| m.as_str().trim().to_string())
                .filter(|s| !s.is_empty())
        })
        .or_else(|| {
            rx(r"(?i)saved\s+from\s+url=\(\d+\)([^\s>]+)")
                .captures(&html)
                .and_then(|c| c.get(1))
                .map(|m| m.as_str().trim().to_string())
                .filter(|s| !s.is_empty())
        })
        .unwrap_or_default();

    let mut hints: HashMap<String, String> = HashMap::new();
    let tag_re = rx(r"(?s)<[^>]+>");

    let h1_title = rx(r"(?is)<h1\b[^>]*>(.*?)</h1>")
        .captures(&html)
        .and_then(|c| c.get(1))
        .map(|m| decode_html_entities(&tag_re.replace_all(m.as_str(), " ")).trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_default();

    let page_title = rx(r"(?is)<title\b[^>]*>(.*?)</title>")
        .captures(&html)
        .and_then(|c| c.get(1))
        .map(|m| decode_html_entities(m.as_str()).trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(|| {
            rx(r#"(?i)<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']"#)
                .captures(&html)
                .and_then(|c| c.get(1))
                .map(|m| decode_html_entities(m.as_str()).trim().to_string())
                .filter(|s| !s.is_empty())
        })
        .unwrap_or_default();

    let raw_title = if !h1_title.is_empty() { h1_title.clone() } else { page_title.clone() };
    let portal = detect_portal(&og_url, if !page_title.is_empty() { &page_title } else { &raw_title });
    hints.insert("sourcePortal".into(), portal.clone());
    if let (Some(la), Some(lo)) = extract_coordinates(&html) {
        hints.insert("lat".into(), la.to_string());
        hints.insert("lng".into(), lo.to_string());
    }
    if !raw_title.is_empty() {
        let no_portal = rx(r"(?i)\s*[|–-]\s*(Propia|Argenprop|Zonaprop|Mercado\s*Libre|MercadoLibre|Adinco).*$")
            .replace(&raw_title, "");
        let cleaned = rx(r"(?i)^[A-Z]{2,15}-\d{2,8}\s*[-|:]\s*")
            .replace(&no_portal, "")
            .trim()
            .to_string();
        if !cleaned.is_empty() {
            hints.insert("saleTitle".into(), cleaned);
        }
    }

    let portal_low = portal.to_lowercase();
    if portal_low.contains("zonaprop") {
        let (zp_surf, zp_feat, zp_serv) = extract_zonaprop_structured(&html);
        if !zp_surf.is_empty() {
            hints.insert("surfaces".into(), zp_surf);
        }
        if !zp_feat.is_empty() {
            hints.insert("features".into(), zp_feat);
        }
        if !zp_serv.is_empty() {
            hints.insert("services".into(), zp_serv);
        }
    } else if portal_low.contains("adinco") || html.contains("__NEXT_DATA__") {
        let (ad_surf, ad_feat, ad_serv, ad_addr, ad_desc) = extract_adinco_next_data(&html);
        if !ad_surf.is_empty() {
            hints.insert("surfaces".into(), ad_surf);
        }
        if !ad_feat.is_empty() {
            hints.insert("features".into(), ad_feat);
        }
        if !ad_serv.is_empty() {
            hints.insert("services".into(), ad_serv);
        }
        if !ad_addr.is_empty() && !hints.contains_key("address") {
            hints.insert("address".into(), ad_addr);
        }
        if !ad_desc.is_empty() {
            hints.insert("description".into(), ad_desc);
        }
    }
    if !hints.contains_key("description") {
        // Fallback JSON-LD description (evita recortes por botón "Ver más" en DOM)
        for cap in rx(r#"(?is)<script[^>]+type=["']application/ld\+json["'][^>]*>(.*?)</script>"#).captures_iter(&html) {
            if let Ok(ld) = serde_json::from_str::<Value>(cap.get(1).map(|m| m.as_str()).unwrap_or("")) {
                if let Some(d) = ld.get("description").and_then(|v| v.as_str()) {
                    let clean_d = decode_html_entities(d).trim().to_string();
                    if clean_d.len() > 80 {
                        hints.insert("description".into(), clean_d);
                        break;
                    }
                }
            }
        }
    }

    let full_text = strip_html_blocks_and_tags(&html);
    let title_for_addr = if !page_title.is_empty() { &page_title } else { &raw_title };
    let (structured_addr, structured_loc) =
        extract_structured_address_and_location(&html, title_for_addr, &full_text, &portal);
    if !structured_addr.is_empty() {
        hints.insert("address".into(), strip_file_extension(&structured_addr));
    }
    if !structured_loc.is_empty() {
        hints.insert("location".into(), structured_loc);
    }

    parse_property_text(&full_text, filename, "HTML", base_url, &og_url, &hints)
}

#[allow(dead_code)]
pub fn extract_html_property(
    html_bytes: &[u8],
    filename: &str,
    local_images: &[(String, Vec<u8>)],
    base_url: &str,
) -> (Value, Vec<(Value, Vec<u8>)>) {
    let prop = extract_html_metadata_only(html_bytes, filename, base_url);
    let mut photos = Vec::new();
    for (idx, (img_name, bytes)) in local_images.iter().enumerate() {
        if !is_potential_image_file(img_name) {
            continue;
        }
        if let Some(rec) = analyze_and_encode_image(bytes, img_name, false, IMG_MIN_WIDTH_PX, IMG_MIN_HEIGHT_PX, idx) {
            photos.push(rec);
        }
    }
    let photos = deduplicate_photos(photos, IMG_MIN_PHOTOS_TARGET);
    (prop, photos)
}

pub fn extract_pdf_property(
    pdf_bytes: &[u8],
    filename: &str,
    base_url: &str,
) -> (Value, Vec<(Value, Vec<u8>)>) {
    let bytes_owned = pdf_bytes.to_vec();
    let extracted = std::panic::catch_unwind(move || {
        pdf_extract::extract_text_from_mem(&bytes_owned).unwrap_or_default()
    })
    .unwrap_or_default();
    let hints = HashMap::new();
    let prop = parse_property_text(&extracted, filename, "PDF", base_url, "", &hints);
    let photos = extract_pdf_embedded_jpegs(pdf_bytes);
    (prop, photos)
}

fn is_incomplete_field(v: &str) -> bool {
    let s = v.trim().to_lowercase();
    s.is_empty()
        || s == "consultar"
        || s == "sin-codigo"
        || s == "propiedad"
        || s == "propiedad en venta"
        || s == "santa fe"
        || s == "santa fe, argentina"
}

fn smart_merge_property(existing: &mut Map<String, Value>, incoming: &Map<String, Value>) -> usize {
    let mut completed = 0usize;
    for k in [
        "type",
        "propertyType",
        "operationType",
        "address",
        "betweenStreets",
        "location",
        "price",
        "surfaces",
        "features",
        "services",
        "agent",
        "url",
    ] {
        let cur = existing.get(k).and_then(|v| v.as_str()).unwrap_or("").trim();
        let inc = incoming.get(k).and_then(|v| v.as_str()).unwrap_or("").trim();
        if !inc.is_empty()
            && !is_incomplete_field(inc)
            && (is_incomplete_field(cur) || (k == "services" && inc.len() > cur.len() + 6))
        {
            existing.insert(k.into(), json!(inc));
            completed += 1;
        }
    }

    for num_k in ["priceUsd", "priceArs", "expensesAmount"] {
        let cur = existing.get(num_k).and_then(|v| v.as_u64()).unwrap_or(0);
        let inc = incoming.get(num_k).and_then(|v| v.as_u64()).unwrap_or(0);
        if cur == 0 && inc > 0 {
            existing.insert(num_k.into(), json!(inc));
            completed += 1;
        }
    }

    for bool_k in ["aptCredit", "acceptsSwap"] {
        let cur = existing.get(bool_k).and_then(|v| v.as_bool()).unwrap_or(false);
        let inc = incoming.get(bool_k).and_then(|v| v.as_bool()).unwrap_or(false);
        if !cur && inc {
            existing.insert(bool_k.into(), json!(true));
            completed += 1;
        }
    }
    if existing.get("latitude").is_none() && incoming.get("latitude").is_some() {
        if let (Some(la), Some(lo)) = (incoming.get("latitude").cloned(), incoming.get("longitude").cloned()) {
            existing.insert("latitude".into(), la);
            existing.insert("longitude".into(), lo);
            completed += 1;
        }
    }
    if existing.get("saleTitle").and_then(|v| v.as_str()).unwrap_or("").is_empty() {
        if let Some(st_val) = incoming.get("saleTitle").and_then(|v| v.as_str()) {
            if !st_val.is_empty() {
                existing.insert("saleTitle".into(), json!(st_val));
                completed += 1;
            }
        }
    }

    let cur_desc = existing.get("description").and_then(|v| v.as_str()).unwrap_or("").trim();
    let inc_desc = incoming.get("description").and_then(|v| v.as_str()).unwrap_or("").trim();
    if inc_desc.len() > cur_desc.len() + 25 {
        existing.insert("description".into(), json!(inc_desc));
        completed += 1;
    }

    let cur_src = existing.get("sourceType").and_then(|v| v.as_str()).unwrap_or("");
    let inc_src = incoming.get("sourceType").and_then(|v| v.as_str()).unwrap_or("");
    if !inc_src.is_empty() && !cur_src.contains(inc_src) {
        let joined = if cur_src.is_empty() {
            inc_src.to_string()
        } else {
            format!("{cur_src} + {inc_src}")
        };
        existing.insert("sourceType".into(), json!(joined));
    }

    if completed > 0 && !existing.get("geminiEnhanced").and_then(|v| v.as_bool()).unwrap_or(false) {
        let pt = build_post_text(existing);
        existing.insert("postText".into(), json!(pt));
    }
    completed
}

fn is_supported_archive(name: &str) -> bool {
    let low = name.to_lowercase();
    low.ends_with(".zip")
        || low.ends_with(".7z")
        || low.ends_with(".rar")
        || low.ends_with(".tar")
        || low.ends_with(".tgz")
        || low.ends_with(".tar.gz")
}

fn extract_archive_to_dir(archive_bytes: &[u8], archive_name: &str, out_dir: &Path) -> Result<(), String> {
    fs::create_dir_all(out_dir).map_err(|e| e.to_string())?;
    let low = archive_name.to_lowercase();

    if low.ends_with(".zip") {
        let mut arch = ZipArchive::new(Cursor::new(archive_bytes))
            .map_err(|e| format!("Error abriendo ZIP: {e}"))?;
        for i in 0..arch.len() {
            if let Ok(mut entry) = arch.by_index(i) {
                let ename = match entry.name() {
                    Ok(n) => n.to_string(),
                    Err(_) => continue,
                };
                if ename.ends_with('/') || ename.ends_with('\\') || ename.contains("..") {
                    continue;
                }
                let target = out_dir.join(ename.replace('\\', "/"));
                if let Some(parent) = target.parent() {
                    let _ = fs::create_dir_all(parent);
                }
                let mut buf = Vec::new();
                if entry.read_to_end(&mut buf).is_ok() {
                    let _ = fs::write(&target, &buf);
                }
            }
        }
        return Ok(());
    }

    if low.ends_with(".7z") {
        let tmp_7z = out_dir.join("__input.7z");
        fs::write(&tmp_7z, archive_bytes).map_err(|e| e.to_string())?;
        let res = sevenz_rust2::decompress_file(&tmp_7z, out_dir)
            .map_err(|e| format!("Error descomprimiendo .7z: {e}"));
        let _ = fs::remove_file(&tmp_7z);
        return res;
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let tmp_arch = out_dir.join(format!("__input_{}", sanitize_slug(archive_name, 32)));
        fs::write(&tmp_arch, archive_bytes).map_err(|e| e.to_string())?;

        // Windows 11 (bsdtar/libarchive) soporta .rar, .7z, .tar, .tar.gz nativamente con `tar -xf`
        let try_tar = std::process::Command::new("tar")
            .args(["-xf", &tmp_arch.to_string_lossy(), "-C", &out_dir.to_string_lossy()])
            .status();
        let mut ok = matches!(try_tar, Ok(s) if s.success());

        if !ok && low.ends_with(".rar") {
            for (bin, args) in [
                ("unrar", vec!["x", "-o+", "-y"]),
                ("unar", vec!["-f", "-o"]),
                ("7z", vec!["x", "-y"]),
            ] {
                let mut cmd = std::process::Command::new(bin);
                if bin == "unar" {
                    cmd.args(&args).arg(out_dir).arg(&tmp_arch);
                } else if bin == "7z" {
                    cmd.args(&args)
                        .arg(format!("-o{}", out_dir.to_string_lossy()))
                        .arg(&tmp_arch);
                } else {
                    cmd.args(&args).arg(&tmp_arch).arg(out_dir);
                }
                if let Ok(s) = cmd.status() {
                    if s.success() {
                        ok = true;
                        break;
                    }
                }
            }
        }
        let _ = fs::remove_file(&tmp_arch);
        if ok {
            return Ok(());
        }
        return Err(format!(
            "No se pudo descomprimir '{archive_name}'. Probá en formato .ZIP o .7z."
        ));
    }

    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        Err(format!(
            "En Android se soportan nativamente archivos .ZIP y .7z (no se pudo abrir '{archive_name}')."
        ))
    }
}

fn collect_sibling_images_for_html(html_path: &Path) -> Vec<(String, Vec<u8>)> {
    let mut out = Vec::new();
    let Some(parent) = html_path.parent() else {
        return out;
    };
    let stem = html_path.file_stem().and_then(|s| s.to_str()).unwrap_or("");
    for suffix in ["_files", "_archivos"] {
        let dir = parent.join(format!("{stem}{suffix}"));
        if dir.is_dir() {
            if let Ok(rd) = fs::read_dir(&dir) {
                for entry in rd.flatten() {
                    let p = entry.path();
                    if p.is_file() {
                        if let (Some(fname), Ok(bytes)) = (p.file_name().and_then(|n| n.to_str()), fs::read(&p)) {
                            out.push((fname.to_string(), bytes));
                        }
                    }
                }
            }
        }
    }
    out
}

fn persist_property_photos(
    st: &WorkspaceStorage,
    prop: &mut Map<String, Value>,
    photos: Vec<(Value, Vec<u8>)>,
) {
    if photos.is_empty() {
        return;
    }
    let folder = prop
        .get("folderName")
        .and_then(|v| v.as_str())
        .or_else(|| prop.get("code").and_then(|v| v.as_str()))
        .unwrap_or("PROP")
        .to_string();
    let photos_dir = st.root.join("propiedades").join(&folder).join("fotos");
    let _ = fs::create_dir_all(&photos_dir);

    let mut existing_hashes: HashSet<String> = HashSet::new();
    let mut existing_arr = prop
        .get("photos")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    for ph in &existing_arr {
        if let Some(h) = ph.get("hash").and_then(|v| v.as_str()) {
            if !h.is_empty() {
                existing_hashes.insert(h.to_string());
            }
        }
    }

    for (meta, jpg_bytes) in photos {
        let reason_l = meta
            .get("reason")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_lowercase();
        if reason_l.contains("mapa web") || reason_l.contains("tile") {
            continue;
        }
        let h = meta.get("hash").and_then(|v| v.as_str()).unwrap_or("").to_string();
        if !h.is_empty() && existing_hashes.contains(&h) {
            continue;
        }
        let name = meta
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or("foto.jpg")
            .to_string();
        let is_inc = meta.get("included").and_then(|v| v.as_bool()).unwrap_or(true);
        let sub_dir = if is_inc { "general" } else { "descartadas" };
        let target_dir = photos_dir.join(sub_dir);
        let _ = fs::create_dir_all(&target_dir);
        let rel_file = format!("{sub_dir}/{name}");
        if fs::write(target_dir.join(&name), &jpg_bytes).is_ok() {
            let mut m = meta;
            if let Some(mobj) = m.as_object_mut() {
                mobj.insert("file".into(), json!(rel_file.clone()));
                mobj.insert("category".into(), json!("General"));
                mobj.insert("webUrl".into(), json!(format!("/media/{folder}/fotos/{rel_file}")));
            }
            if !h.is_empty() {
                existing_hashes.insert(h);
            }
            existing_arr.push(m);
        }
    }
    prop.insert("photos".into(), Value::Array(existing_arr));
}

fn upsert_property_in_db(
    st: &WorkspaceStorage,
    db: &mut Value,
    incoming_val: Value,
    photos: Vec<(Value, Vec<u8>)>,
) -> (bool, String) {
    let incoming_obj = match incoming_val.as_object() {
        Some(o) => o,
        None => return (false, String::new()),
    };
    let inc_code = normalize_code(incoming_obj.get("code").and_then(|v| v.as_str()).unwrap_or(""));

    if let Some(arr) = db.get_mut("properties").and_then(|v| v.as_array_mut()) {
        if let Some(existing_val) = arr.iter_mut().find(|p| {
            let ec = normalize_code(p.get("code").and_then(|v| v.as_str()).unwrap_or(""));
            !inc_code.is_empty() && ec == inc_code
        }) {
            if let Some(eobj) = existing_val.as_object_mut() {
                smart_merge_property(eobj, incoming_obj);
                persist_property_photos(st, eobj, photos);
                let id = eobj.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
                return (false, id);
            }
        }
        let mut new_obj = incoming_obj.clone();
        persist_property_photos(st, &mut new_obj, photos);
        let id = new_obj.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
        arr.insert(0, Value::Object(new_obj));
        return (true, id);
    }
    (false, String::new())
}

fn existing_property_photo_sigs(db: &Value, inc_code: &str, fname: &str) -> (bool, usize, HashSet<(String, usize)>) {
    let mut sigs = HashSet::new();
    if inc_code.is_empty() {
        return (false, 0, sigs);
    }
    if let Some(arr) = db.get("properties").and_then(|v| v.as_array()) {
        if let Some(existing) = arr.iter().find(|p| {
            normalize_code(p.get("code").and_then(|v| v.as_str()).unwrap_or("")) == inc_code
        }) {
            let existing_photos = existing
                .get("photos")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            for ph in &existing_photos {
                if let (Some(sn), Some(sz)) = (
                    ph.get("srcName").and_then(|v| v.as_str()),
                    ph.get("srcSize").and_then(|v| v.as_u64()),
                ) {
                    sigs.insert((sn.to_string(), sz as usize));
                }
            }
            let same_source = existing
                .get("sourceFile")
                .and_then(|v| v.as_str())
                .map(|sf| sf.eq_ignore_ascii_case(fname))
                .unwrap_or(false);
            let skip_all_legacy = same_source && existing_photos.len() >= LEGACY_SKIP_MIN_PHOTOS && sigs.is_empty();
            return (skip_all_legacy, existing_photos.len(), sigs);
        }
    }
    (false, 0, sigs)
}

fn walk_collect_paths(root: &Path, out: &mut Vec<PathBuf>) {
    if is_auxiliary_asset_path(root) {
        return;
    }
    if root.is_file() {
        out.push(root.to_path_buf());
        return;
    }
    if let Ok(rd) = fs::read_dir(root) {
        for entry in rd.flatten() {
            let p = entry.path();
            if is_auxiliary_asset_path(&p) {
                continue;
            }
            if p.is_dir() {
                walk_collect_paths(&p, out);
            } else {
                out.push(p);
            }
        }
    }
}

pub fn ingest_paths(
    st: &WorkspaceStorage,
    paths: &[PathBuf],
    base_url: &str,
    app: Option<&tauri::AppHandle>,
) -> Result<Value, String> {
    let emit_prog = |phase: &str, current: usize, total: usize, item: &str, added: usize, merged: usize| {
        if let Some(a) = app {
            let _ = a.emit(
                "hadron://ingest-progress",
                json!({
                    "phase": phase,
                    "current": current,
                    "total": total,
                    "item": item,
                    "added": added,
                    "merged": merged
                }),
            );
        }
    };
    emit_prog("Analizando archivos y carpetas...", 0, 0, "", 0, 0);
    let mut db = st.load_database()?;
    let mut all_files: Vec<PathBuf> = Vec::new();
    for p in paths {
        walk_collect_paths(p, &mut all_files);
    }

    let mut added = 0usize;
    let mut merged = 0usize;
    let mut last_id = String::new();
    let mut temp_dirs: Vec<PathBuf> = Vec::new();

    // Primero expandir archivos comprimidos (.zip, .7z, .rar, .tar, .gz)
    let mut expanded_files: Vec<PathBuf> = Vec::new();
    for p in all_files {
        let fname = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if is_supported_archive(fname) {
            if let Ok(bytes) = fs::read(&p) {
                let tmp = std::env::temp_dir().join(format!(
                    "hadron_ingest_{}_{}",
                    Local::now().timestamp_millis(),
                    expanded_files.len()
                ));
                if extract_archive_to_dir(&bytes, fname, &tmp).is_ok() {
                    walk_collect_paths(&tmp, &mut expanded_files);
                    temp_dirs.push(tmp);
                }
            }
        } else {
            expanded_files.push(p);
        }
    }

    let total_files = expanded_files.len();
    for (f_idx, p) in expanded_files.into_iter().enumerate() {
        if is_auxiliary_asset_path(&p) {
            continue;
        }
        let fname = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if f_idx == 0 || f_idx % 2 == 0 || f_idx + 1 == total_files {
            emit_prog("Extrayendo fichas y fotos...", f_idx + 1, total_files, fname, added, merged);
        }
        let rel = p.to_string_lossy();
        let low = fname.to_lowercase();

        if is_primary_property_html(&rel, fname) {
            if let Ok(bytes) = fs::read(&p) {
                let raw_check = String::from_utf8_lossy(&bytes);
                if is_non_property_content(&raw_check, fname, false) {
                    continue;
                }
                // Fase rápida: extraer metadatos primero antes de tocar imágenes
                let prop = extract_html_metadata_only(&bytes, fname, base_url);
                let inc_code = normalize_code(prop.get("code").and_then(|v| v.as_str()).unwrap_or(""));
                let (skip_all_legacy, existing_count, known_sigs) =
                    existing_property_photo_sigs(&db, &inc_code, fname);

                let photos = if skip_all_legacy {
                    Vec::new()
                } else {
                    let imgs = collect_sibling_images_for_html(&p);
                    let mut parsed_photos = Vec::new();
                    for (idx, (img_name, img_bytes)) in imgs.iter().enumerate() {
                        if !is_potential_image_file(img_name) {
                            continue;
                        }
                        if known_sigs.contains(&(img_name.clone(), img_bytes.len())) {
                            continue;
                        }
                        // Si ya tiene galería poblada y la foto ya existe con mismo nombre en disco, saltear decodificación
                        if existing_count >= 1 && known_sigs.iter().any(|(n, _)| n == img_name) {
                            continue;
                        }
                        if let Some(rec) = analyze_and_encode_image(img_bytes, img_name, false, IMG_MIN_WIDTH_PX, IMG_MIN_HEIGHT_PX, idx) {
                            parsed_photos.push(rec);
                        }
                    }
                    deduplicate_photos(parsed_photos, IMG_MIN_PHOTOS_TARGET)
                };

                let (is_new, pid) = upsert_property_in_db(st, &mut db, prop, photos);
                if is_new { added += 1; } else { merged += 1; }
                if !pid.is_empty() { last_id = pid; }
            }
        } else if low.ends_with(".pdf") {
            if let Ok(bytes) = fs::read(&p) {
                let (prop, photos) = extract_pdf_property(&bytes, fname, base_url);
                let (is_new, pid) = upsert_property_in_db(st, &mut db, prop, photos);
                if is_new { added += 1; } else { merged += 1; }
                if !pid.is_empty() { last_id = pid; }
            }
        } else if low.ends_with(".txt") || low.ends_with(".md") {
            if let Ok(bytes) = fs::read(&p) {
                let text = String::from_utf8_lossy(&bytes);
                if is_non_property_content(&text, fname, true) {
                    continue;
                }
                let prop = parse_property_text(&text, fname, "TXT", base_url, "", &HashMap::new());
                let (is_new, pid) = upsert_property_in_db(st, &mut db, prop, Vec::new());
                if is_new { added += 1; } else { merged += 1; }
                if !pid.is_empty() { last_id = pid; }
            }
        }
    }

    for td in temp_dirs {
        let _ = fs::remove_dir_all(td);
    }

    emit_prog("Guardando cartera en SQLite...", total_files, total_files, "", added, merged);
    st.save_database(&db)?;
    append_structured_log(
        &st.log_file(),
        "OK",
        "INGEST_PATHS",
        "Extraer metadatos reales, filtrar auxiliares y fusionar por código",
        &format!("Importadas {added} nuevas, {merged} actualizadas"),
    );

    Ok(json!({
        "status": "ok",
        "detected": format!("{} propiedad(es) procesadas", added + merged),
        "added": added,
        "merged": merged,
        "last_id": last_id,
        "properties": db.get("properties").cloned().unwrap_or(json!([]))
    }))
}

pub fn ingest_named_buffers(
    st: &WorkspaceStorage,
    items: Vec<(String, Vec<u8>)>,
    base_url: &str,
    app: Option<&tauri::AppHandle>,
) -> Result<Value, String> {
    let tmp = std::env::temp_dir().join(format!(
        "hadron_buf_{}",
        Local::now().timestamp_millis()
    ));
    fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
    for (i, (raw_name, bytes)) in items.into_iter().enumerate() {
        let safe_rel = raw_name.replace('\\', "/").trim_start_matches('/').to_string();
        if safe_rel.contains("..") {
            continue;
        }
        let target = if safe_rel.is_empty() {
            tmp.join(format!("archivo_{i}"))
        } else {
            tmp.join(&safe_rel)
        };
        if let Some(parent) = target.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let _ = fs::write(&target, &bytes);
    }
    let res = ingest_paths(st, &[tmp.clone()], base_url, app);
    let _ = fs::remove_dir_all(&tmp);
    res
}

/// Ingesta directa de una propiedad capturada desde el Scraper WebView nativo (Sprint B · T-05/T-06).
/// Normaliza campos, deduplica por URL/código, filtra/convierte fotos HD y persiste en SQLite en vivo.
#[cfg_attr(any(target_os = "android", target_os = "ios"), allow(dead_code))]
pub fn ingest_scraped_property(
    st: &WorkspaceStorage,
    payload: &Value,
    raw_photos: Vec<(String, Vec<u8>)>,
    app: Option<&tauri::AppHandle>,
) -> Result<Value, String> {
    let get_str = |key: &str| -> String {
        payload
            .get(key)
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .unwrap_or_default()
    };

    let url = get_str("url");
    let portal = {
        let p = get_str("portal");
        if p.is_empty() {
            "Web".to_string()
        } else {
            p
        }
    };
    let title = get_str("title");
    let address = get_str("address");
    let location = get_str("location");
    let neighborhood = get_str("neighborhood");
    let price_text = get_str("price_text");
    let property_type = get_str("property_type");
    let operation_type = get_str("operation_type");
    let surfaces = get_str("surfaces");
    let features = get_str("features");
    let services = get_str("services");
    let agent_scraped = get_str("agent");
    let between_scraped = get_str("between_streets");
    let description = get_str("description");
    let raw_text = get_str("raw_text");

    let price_usd = payload.get("price_usd").and_then(|v| v.as_u64()).unwrap_or(0);
    let price_ars = payload.get("price_ars").and_then(|v| v.as_u64()).unwrap_or(0);
    let expenses_amount = payload.get("expenses_amount").and_then(|v| v.as_u64()).unwrap_or(0);
    let expenses_currency = get_str("expenses_currency");

    let mut hints: HashMap<String, String> = HashMap::new();
    hints.insert("sourcePortal".into(), portal.clone());
    if !title.is_empty() {
        hints.insert("saleTitle".into(), title.clone());
    }
    if !address.is_empty() {
        hints.insert("address".into(), address.clone());
    }
    if !location.is_empty() {
        hints.insert("location".into(), location.clone());
    }
    if !neighborhood.is_empty() {
        hints.insert("neighborhood".into(), neighborhood.clone());
    }
    if !property_type.is_empty() {
        hints.insert("type".into(), property_type.clone());
    }
    if !surfaces.is_empty() {
        hints.insert("surfaces".into(), surfaces.clone());
    }
    if !features.is_empty() {
        hints.insert("features".into(), features.clone());
    }
    if !services.is_empty() {
        hints.insert("services".into(), services.clone());
    }
    if !description.is_empty() {
        hints.insert("description".into(), description.clone());
    }
    if let Some(lat) = payload.get("lat").and_then(|v| v.as_f64()) {
        if (-90.0..=90.0).contains(&lat) && lat != 0.0 {
            hints.insert("lat".into(), lat.to_string());
        }
    }
    if let Some(lng) = payload.get("lng").and_then(|v| v.as_f64()) {
        if (-180.0..=180.0).contains(&lng) && lng != 0.0 {
            hints.insert("lng".into(), lng.to_string());
        }
    }

    let mut combined_parts: Vec<String> = Vec::new();
    for part in [
        &title,
        &price_text,
        &address,
        &neighborhood,
        &location,
        &surfaces,
        &features,
        &services,
        &description,
    ] {
        if !part.is_empty() {
            combined_parts.push(part.clone());
        }
    }
    if !raw_text.is_empty() {
        let truncated: String = raw_text.chars().take(24_000).collect();
        combined_parts.push(truncated);
    }
    let combined_text = combined_parts.join("\n");
    let fname = format!("{}_captura.html", sanitize_slug(&portal, 20));
    let mut prop_val = parse_property_text(&combined_text, &fname, "WEB", "", &url, &hints);

    let mut db = st.load_database()?;

    // 1) Código manual elegido por el usuario desde la barra de captura (si lo editó)
    let custom_code_raw = get_str("custom_code");
    if !custom_code_raw.is_empty() {
        let clean_custom = normalize_code(&custom_code_raw);
        if !clean_custom.is_empty() {
            if let Some(obj) = prop_val.as_object_mut() {
                obj.insert("code".into(), json!(clean_custom));
            }
        }
    }

    // 2) Deduplicación por URL: solo si ya existe una ficha con la MISMA URL normalizada reutilizamos su código
    let norm_url = url.trim().trim_end_matches('/').to_lowercase();
    let mut matched_same_url = false;
    if !norm_url.is_empty() && custom_code_raw.is_empty() {
        if let Some(arr) = db.get("properties").and_then(|v| v.as_array()) {
            if let Some(existing) = arr.iter().find(|p| {
                p.get("url")
                    .and_then(|v| v.as_str())
                    .map(|u| u.trim().trim_end_matches('/').to_lowercase() == norm_url)
                    .unwrap_or(false)
            }) {
                if let Some(ex_code) = existing.get("code").and_then(|v| v.as_str()) {
                    if let Some(obj) = prop_val.as_object_mut() {
                        obj.insert("code".into(), json!(ex_code));
                        matched_same_url = true;
                    }
                }
            }
        }
    }

    // 3) Escudo anti-colisión: si es una URL distinta y el código ya pertenece a otra propiedad, desambiguar
    if !matched_same_url {
        if let Some(arr) = db.get("properties").and_then(|v| v.as_array()) {
            let base_code = prop_val
                .get("code")
                .and_then(|v| v.as_str())
                .unwrap_or("PROP")
                .to_string();
            let collides_with_other = |cand: &str| -> bool {
                arr.iter().any(|p| {
                    let p_code = p.get("code").and_then(|v| v.as_str()).unwrap_or("");
                    if !p_code.eq_ignore_ascii_case(cand) {
                        return false;
                    }
                    let p_url = p
                        .get("url")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim()
                        .trim_end_matches('/')
                        .to_lowercase();
                    norm_url.is_empty() || p_url != norm_url
                })
            };
            if collides_with_other(&base_code) {
                let mut suffix = 2u32;
                let mut unique_code = format!("{base_code}-{suffix}");
                while collides_with_other(&unique_code) && suffix < 9999 {
                    suffix += 1;
                    unique_code = format!("{base_code}-{suffix}");
                }
                if let Some(obj) = prop_val.as_object_mut() {
                    obj.insert("code".into(), json!(unique_code));
                }
            }
        }
    }

    // Reforzar campos de alta confianza extraídos por el extractor específico del portal
    // manteniendo la separación limpia de características/superficies y reconstruyendo postText al final.
    let clean_consumer_email = |s: &str| -> String {
        let re = regex::Regex::new(r"(?i)consultas@consumidor\.gob\.ar").ok();
        let out = match re {
            Some(r) => r.replace_all(s, "").to_string(),
            None => s.to_string(),
        };
        out.trim().to_string()
    };

    if let Some(obj) = prop_val.as_object_mut() {
        if !url.is_empty() {
            obj.insert("url".into(), json!(url));
        }
        obj.insert("sourcePortal".into(), json!(portal));
        if !address.is_empty() {
            obj.insert("address".into(), json!(address));
        }
        if !location.is_empty() {
            let cur_loc = obj.get("location").and_then(|v| v.as_str()).unwrap_or("");
            if cur_loc.is_empty() || cur_loc == "Santa Fe, Argentina" {
                obj.insert("location".into(), json!(location));
            }
        }
        if !neighborhood.is_empty() {
            obj.insert("neighborhood".into(), json!(neighborhood));
        }
        if !property_type.is_empty() {
            obj.insert("propertyType".into(), json!(property_type));
            obj.insert("type".into(), json!(property_type));
        }
        if !operation_type.is_empty() {
            obj.insert("operationType".into(), json!(operation_type));
        }

        // Consolidar descripción completa limpia: priorizar siempre la descripción enfocada del portal/web
        // para que nunca sea pisada por un volcado crudo de página con menú de navegación.
        let parsed_desc = obj
            .get("description")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let sanitized_portal_desc = sanitize_property_description(&clean_consumer_email(&description));
        let final_desc = if !sanitized_portal_desc.is_empty() {
            sanitized_portal_desc
        } else if !parsed_desc.is_empty() {
            parsed_desc
        } else {
            clean_consumer_email(&description)
        };
        if !final_desc.is_empty() {
            obj.insert("description".into(), json!(final_desc));
        }

        // Rescatar superficies y atributos técnicos/condiciones en formato etiqueta/valor en dos líneas o inline desde raw_text
        let mut raw_text_surfaces: Vec<String> = Vec::new();
        let mut raw_text_tech_attrs: Vec<String> = Vec::new();
        if !raw_text.is_empty() {
            let rt_lines: Vec<&str> = raw_text.lines().map(|l| l.trim()).filter(|l| !l.is_empty()).collect();
            let surf_pair_lbl_re = rx(r"(?i)^(?:sup\.?\s*(?:total|cubierta|semicubierta|descubierta|terreno|del\s+terreno)|superficie\s*(?:total|cubierta|semicubierta|descubierta|terreno|del\s+terreno)|frente|fondo|largo(?:\s+del\s+terreno)?|ancho(?:\s+del\s+terreno)?|medidas?\s+de(?:l)?\s+terreno)\s*:?$");
            let surf_inline_re = rx(r"(?i)^(?:sup\.?\s*(?:total|cubierta|semicubierta|descubierta|terreno|del\s+terreno)|superficie\s*(?:total|cubierta|semicubierta|descubierta|terreno|del\s+terreno)|frente|fondo|largo|ancho)\s*[:\-]\s*\d[\d.,]*(?:\s*[xX×]\s*\d[\d.,]*)?\s*(?:m²|m2|m\b|mts?\b)?");
            let tech_pair_lbl_re = rx(r"(?i)^(?:apto\s+(?:para\s+)?cr[eé]dito(?:\s+hipotecario)?|acepta\s+permuta|permuta|estado(?:\s+de\s+la\s+propiedad|\s+del\s+inmueble|\s+general)?|antig[uü]edad|disposici[oó]n|orientaci[oó]n|cantidad\s+de\s+pisos|pisos\s+del\s+edificio|plantas|luminosidad|agua\s+caliente|calefacci[oó]n|tipo\s+de\s+edificaci[oó]n|ascensores(?:\s+principales|\s+de\s+servicio)?|acepta\s+mascotas|mascotas|propiedad\s+ocupada|ocupada|condici[oó]n)\s*:?$");
            let tech_inline_re = rx(r"(?i)^(?:apto\s+(?:para\s+)?cr[eé]dito(?:\s+hipotecario)?|acepta\s+permuta|permuta|estado(?:\s+de\s+la\s+propiedad|\s+del\s+inmueble|\s+general)?|antig[uü]edad|disposici[oó]n|orientaci[oó]n|cantidad\s+de\s+pisos|pisos\s+del\s+edificio|plantas|luminosidad|agua\s+caliente|calefacci[oó]n|tipo\s+de\s+edificaci[oó]n|ascensores(?:\s+principales|\s+de\s+servicio)?|acepta\s+mascotas|mascotas|propiedad\s+ocupada|ocupada|condici[oó]n)\s*[:\-]\s*.+$");
            let mut ri = 0usize;
            while ri < rt_lines.len() {
                let cur = rt_lines[ri];
                if surf_inline_re.is_match(cur) {
                    raw_text_surfaces.push(cur.to_string());
                    ri += 1;
                    continue;
                }
                if surf_pair_lbl_re.is_match(cur) && ri + 1 < rt_lines.len() {
                    let nxt = rt_lines[ri + 1];
                    if nxt.chars().any(|c| c.is_ascii_digit()) && nxt.len() <= 28 && !nxt.contains(':') {
                        raw_text_surfaces.push(format!("{}: {}", cur.trim_end_matches(':').trim(), nxt));
                        ri += 2;
                        continue;
                    }
                }
                if tech_inline_re.is_match(cur) && cur.len() <= 80 {
                    raw_text_tech_attrs.push(cur.to_string());
                    ri += 1;
                    continue;
                }
                if tech_pair_lbl_re.is_match(cur) && ri + 1 < rt_lines.len() {
                    let nxt = rt_lines[ri + 1];
                    if !nxt.is_empty()
                        && nxt.len() <= 45
                        && !nxt.contains(':')
                        && !tech_pair_lbl_re.is_match(nxt)
                        && !surf_pair_lbl_re.is_match(nxt)
                    {
                        raw_text_tech_attrs.push(format!("{}: {}", cur.trim_end_matches(':').trim(), nxt));
                        ri += 2;
                        continue;
                    }
                }
                ri += 1;
            }
        }

        // Consolidar características y superficies/medidas sin pisar la limpieza ni la detección `??`
        let mut feat_blocks: Vec<String> = Vec::new();
        let cur_f = obj.get("features").and_then(|v| v.as_str()).unwrap_or("").to_string();
        if !cur_f.is_empty() {
            feat_blocks.push(cur_f);
        }
        if !features.is_empty() {
            feat_blocks.push(features.clone());
        }
        if !raw_text_tech_attrs.is_empty() {
            feat_blocks.push(raw_text_tech_attrs.join("\n"));
        }
        let merged_features_raw = feat_blocks.join("\n");
        let mut surf_blocks: Vec<String> = Vec::new();
        if !surfaces.is_empty() {
            surf_blocks.push(surfaces.clone());
        }
        let cur_s = obj.get("surfaces").and_then(|v| v.as_str()).unwrap_or("");
        if !cur_s.is_empty() {
            surf_blocks.push(cur_s.to_string());
        }
        if !raw_text_surfaces.is_empty() {
            surf_blocks.push(raw_text_surfaces.join("\n"));
        }
        let merged_surfaces_raw = surf_blocks.join("\n");
        let (final_feats, split_surfs) =
            split_and_clean_features_and_surfaces(&merged_features_raw, &merged_surfaces_raw);
        let desc_for_surfs = obj
            .get("description")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let final_surfs = enrich_surfaces_with_description_measurements(&split_surfs, &desc_for_surfs);
        if !final_feats.is_empty() {
            obj.insert("features".into(), json!(final_feats));
        }
        if !final_surfs.is_empty() {
            obj.insert("surfaces".into(), json!(final_surfs));
        }
        if !agent_scraped.is_empty() {
            let cur_ag = obj.get("agent").and_then(|v| v.as_str()).unwrap_or("").trim();
            if cur_ag.is_empty() || agent_scraped.len() > cur_ag.len() {
                obj.insert("agent".into(), json!(clean_consumer_email(&agent_scraped)));
            }
        }
        if !between_scraped.is_empty() {
            let clean_bw = rx(r"(?i)(?:\.\s*(?:barrio|zona|rosario|santa\s+fe|funes|rold[aá]n)\b.*|\s+(?:barrio|zona|rosario|santa\s+fe|funes|rold[aá]n)\b.*|[,;\(\n].*)$")
                .replace(&between_scraped, "")
                .trim()
                .trim_end_matches(|c: char| c == '.' || c == ',' || c == ';' || c == '-')
                .trim()
                .to_string();
            let cur_bw = obj.get("betweenStreets").and_then(|v| v.as_str()).unwrap_or("").trim();
            if cur_bw.is_empty() && !clean_bw.is_empty() {
                obj.insert("betweenStreets".into(), json!(clean_bw));
            }
        }
        // Consolidar servicios y amenities desde portal + descripción + características (respetando negaciones)
        let inferred_svcs = extract_services_and_amenities_from_text(&desc_for_surfs, &final_feats);
        let mut srv_parts: Vec<String> = Vec::new();
        let cur_srv = obj.get("services").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
        if !cur_srv.is_empty() { srv_parts.push(cur_srv); }
        if !services.is_empty() { srv_parts.push(services.clone()); }
        if !inferred_svcs.is_empty() { srv_parts.push(inferred_svcs); }
        if !srv_parts.is_empty() {
            let cleaned_srv = clean_services_with_context(&srv_parts.join(" · "), &desc_for_surfs, &final_feats);
            if !cleaned_srv.is_empty() {
                obj.insert("services".into(), json!(cleaned_srv));
            }
        }

        // Recalcular factores técnicos sobre los datos YA consolidados y limpios (Estado, Antigüedad, Orientación, Disposición, Barrio, Localidad)
        let eff_addr = obj.get("address").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let eff_loc = obj.get("location").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let mut factor_hints: Vec<String> = vec![final_feats.clone()];
        if !raw_text_tech_attrs.is_empty() {
            factor_hints.push(raw_text_tech_attrs.join("\n"));
        }
        let sc_cond = get_str("condition");
        if !sc_cond.is_empty() { factor_hints.push(format!("Estado de la propiedad: {sc_cond}")); }
        let sc_ant = get_str("antiquity");
        if !sc_ant.is_empty() { factor_hints.push(format!("Antigüedad: {sc_ant}")); }
        let sc_disp = get_str("disposition");
        if !sc_disp.is_empty() { factor_hints.push(format!("Disposición: {sc_disp}")); }
        let sc_ori = get_str("orientation");
        if !sc_ori.is_empty() { factor_hints.push(format!("Orientación: {sc_ori}")); }
        let factors_input_feats = factor_hints.join("\n");
        let recon_factors = extract_property_factors(&factors_input_feats, &desc_for_surfs, &eff_addr, &eff_loc);
        if !recon_factors.condition.is_empty() {
            obj.insert("condition".into(), json!(recon_factors.condition));
        }
        if !recon_factors.antiquity.is_empty() {
            obj.insert("antiquity".into(), json!(recon_factors.antiquity));
        }
        if !recon_factors.orientation.is_empty() {
            obj.insert("orientation".into(), json!(recon_factors.orientation));
        }
        if !recon_factors.disposition.is_empty() {
            obj.insert("disposition".into(), json!(recon_factors.disposition));
        }
        if !recon_factors.locality.is_empty() {
            obj.insert("location".into(), json!(recon_factors.locality));
        }
        let cur_nb = obj.get("neighborhood").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
        if cur_nb.is_empty() && !recon_factors.neighborhood.is_empty() {
            obj.insert("neighborhood".into(), json!(recon_factors.neighborhood));
        }

        // Reforzar flags booleanos explícitos (Permuta / Crédito) si el extractor estructurado o raw_text los detectó
        if let Some(swap_flag) = payload.get("accepts_swap").and_then(|v| v.as_bool()) {
            obj.insert("acceptsSwap".into(), json!(swap_flag));
        } else if rx(r"(?i)(?:acepta\s+|apto\s+)?permuta\s*[:\-]\s*s[ií]\b").is_match(&factors_input_feats) {
            obj.insert("acceptsSwap".into(), json!(true));
        }
        if let Some(credit_flag) = payload.get("apt_credit").and_then(|v| v.as_bool()) {
            obj.insert("aptCredit".into(), json!(credit_flag));
        } else if recon_factors.apt_credit || rx(r"(?i)(?:apto\s+(?:para\s+)?)?cr[eé]dito(?:\s+hipotecario)?\s*[:\-]\s*s[ií]\b").is_match(&factors_input_feats) {
            let pt_low = obj.get("type").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
            if !pt_low.contains("terreno") && !pt_low.contains("lote") && !pt_low.contains("cochera") {
                obj.insert("aptCredit".into(), json!(true));
            }
        }

        if price_usd > 0 {
            obj.insert("priceUsd".into(), json!(price_usd));
            obj.insert("price".into(), json!(format!("USD {}", format_thousands(price_usd))));
        } else if price_ars > 0 {
            obj.insert("priceArs".into(), json!(price_ars));
            obj.insert("price".into(), json!(format!("ARS $ {}", format_thousands(price_ars))));
        } else if !price_text.is_empty() {
            let cur_price = obj.get("price").and_then(|v| v.as_str()).unwrap_or("");
            if cur_price.is_empty() || cur_price.eq_ignore_ascii_case("Consultar") {
                obj.insert("price".into(), json!(price_text));
            }
        }
        if expenses_amount > 0 {
            obj.insert("expensesAmount".into(), json!(expenses_amount));
            if !expenses_currency.is_empty() {
                obj.insert("expensesCurrency".into(), json!(expenses_currency));
            }
        }

        // Recalcular título de venta (saleTitle) y título de publicación (mpTitle) con 100% de los datos consolidados
        let rebuilt_title = build_featured_sale_title(
            obj.get("type").and_then(|v| v.as_str()).unwrap_or(""),
            obj.get("operationType").and_then(|v| v.as_str()).unwrap_or("Venta"),
            obj.get("features").and_then(|v| v.as_str()).unwrap_or(""),
            obj.get("services").and_then(|v| v.as_str()).unwrap_or(""),
            obj.get("surfaces").and_then(|v| v.as_str()).unwrap_or(""),
            obj.get("description").and_then(|v| v.as_str()).unwrap_or(""),
            obj.get("neighborhood").and_then(|v| v.as_str()).unwrap_or(""),
            obj.get("location").and_then(|v| v.as_str()).unwrap_or(""),
            obj.get("aptCredit").and_then(|v| v.as_bool()).unwrap_or(false),
            obj.get("acceptsSwap").and_then(|v| v.as_bool()).unwrap_or(false),
        );
        if !rebuilt_title.is_empty() {
            obj.insert("saleTitle".into(), json!(rebuilt_title.clone()));
            obj.insert("mpTitle".into(), json!(rebuilt_title));
        }
    }

    let mut encoded_photos: Vec<(Value, Vec<u8>)> = Vec::new();
    for (idx, (img_name, bytes)) in raw_photos.into_iter().enumerate() {
        if bytes.len() < 2048 {
            continue;
        }
        if let Some(rec) = analyze_and_encode_image(
            &bytes,
            &img_name,
            false,
            IMG_MIN_WIDTH_PX,
            IMG_MIN_HEIGHT_PX,
            idx,
        ) {
            encoded_photos.push(rec);
        }
    }
    let encoded_photos = deduplicate_photos(encoded_photos, IMG_MIN_PHOTOS_TARGET);
    let photos_count = encoded_photos.len();

    // Limpiar correos de Defensa del Consumidor y RECONSTRUIR postText con todos los datos consolidados
    // (incluyendo la descripción completa, superficies, medidas y características).
    if let Some(obj) = prop_val.as_object_mut() {
        for k in ["description", "email", "contactEmail", "notes"] {
            if let Some(v) = obj.get(k).and_then(|x| x.as_str()).map(|s| s.to_string()) {
                let cleaned = clean_consumer_email(&v);
                obj.insert(k.into(), json!(cleaned));
            }
        }
        let rebuilt_post = clean_consumer_email(&build_post_text(obj));
        obj.insert("postText".into(), json!(rebuilt_post));
    }

    let final_code = prop_val
        .get("code")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let final_address = prop_val
        .get("address")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let (added, id) = upsert_property_in_db(st, &mut db, prop_val, encoded_photos);
    st.save_database(&db)?;

    append_structured_log(
        &st.log_file(),
        "OK",
        "WEB_SCRAPER_CAPTURE",
        &format!("Captura directa desde {portal}"),
        &format!(
            "code={final_code}, added={added}, photos={photos_count}, address={final_address}"
        ),
    );

    let out = json!({
        "status": "ok",
        "added": added,
        "id": id,
        "code": final_code,
        "address": final_address,
        "portal": portal,
        "photos_count": photos_count,
        "url": url
    });

    if let Some(a) = app {
        let _ = a.emit("hadron:scraper-captured", out.clone());
    }

    Ok(out)
}

/// Adjunta fotos HD descargadas en segundo plano a una propiedad ya capturada por el scraper.
#[cfg_attr(any(target_os = "android", target_os = "ios"), allow(dead_code))]
pub fn attach_scraped_photos_to_property(
    st: &WorkspaceStorage,
    code: &str,
    raw_photos: Vec<(String, Vec<u8>)>,
    app: Option<&tauri::AppHandle>,
) -> Result<usize, String> {
    if raw_photos.is_empty() {
        return Ok(0);
    }
    let mut encoded_photos: Vec<(Value, Vec<u8>)> = Vec::new();
    for (idx, (img_name, bytes)) in raw_photos.into_iter().enumerate() {
        if bytes.len() < 2048 {
            continue;
        }
        if let Some(rec) = analyze_and_encode_image(
            &bytes,
            &img_name,
            false,
            IMG_MIN_WIDTH_PX,
            IMG_MIN_HEIGHT_PX,
            idx,
        ) {
            encoded_photos.push(rec);
        }
    }
    let encoded_photos = deduplicate_photos(encoded_photos, IMG_MIN_PHOTOS_TARGET);
    if encoded_photos.is_empty() {
        return Ok(0);
    }

    let mut db = st.load_database()?;
    let target_prop = db
        .get("properties")
        .and_then(|v| v.as_array())
        .and_then(|arr| {
            arr.iter().find(|p| {
                p.get("code")
                    .and_then(|v| v.as_str())
                    .map(|c| c.eq_ignore_ascii_case(code))
                    .unwrap_or(false)
            })
        })
        .cloned();

    let Some(prop_val) = target_prop else {
        return Ok(0);
    };

    let saved_count = encoded_photos.len();
    let (_added, id) = upsert_property_in_db(st, &mut db, prop_val, encoded_photos);
    st.save_database(&db)?;

    if let Some(a) = app {
        let _ = a.emit(
            "hadron:scraper-photos-ready",
            json!({
                "code": code,
                "id": id,
                "photos_count": saved_count
            }),
        );
    }
    Ok(saved_count)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_zonaprop_structured_extraction() {
        let html = r#"
        <html><head>
            <link rel="canonical" href="https://www.zonaprop.com.ar/propiedades/clasificado/demo-casa-2-dorm-123456.html">
            <title>Casa Demo 2 Dormitorios - Rosario - Zonaprop</title>
        </head><body>
            <script>
                const mainFeatures = {"CFT100":{"featureId":"CFT100","label":"tot.","measure":"m²","value":"95","icon":"stotal"},"CFT101":{"featureId":"CFT101","label":"cub.","measure":"m²","value":"78","icon":"scubierta"},"CFT1":{"featureId":"CFT1","label":"amb.","value":"3","icon":"ambiente"},"CFT2":{"featureId":"CFT2","label":"dorm.","value":"2","icon":"dormitorio"},"CFT3":{"featureId":"CFT3","label":"baño","value":"1","icon":"bano"}};
                const generalFeatures = {"Características generales":{"1":{"label":"Apto crédito","value":"1"}},"Servicios":{"2":{"label":"Gas natural","value":"1"}}};
            </script>
            <h1>Casa Demo 2 Dormitorios</h1>
            <p>USD 85.000</p>
        </body></html>"#;

        let prop = extract_html_metadata_only(html.as_bytes(), "demo_zp.html", "");
        let surfaces = prop.get("surfaces").and_then(|v| v.as_str()).unwrap_or("");
        let features = prop.get("features").and_then(|v| v.as_str()).unwrap_or("");
        let url = prop.get("url").and_then(|v| v.as_str()).unwrap_or("");
        assert!(surfaces.contains("95"), "expected total area in surfaces, got: {surfaces}");
        assert!(surfaces.contains("78"), "expected covered area in surfaces, got: {surfaces}");
        assert!(features.contains("2 dormitorios"), "expected bedrooms in features, got: {features}");
        assert_eq!(url, "https://www.zonaprop.com.ar/propiedades/clasificado/demo-casa-2-dorm-123456.html");
    }

    #[test]
    fn test_adinco_next_data_extraction() {
        let html = r#"
        <html><head>
            <link rel="canonical" href="https://propiedades.adinco.net/aviso/demo-depto-venta-rosario--999999">
            <title>U$D 55.000 - Departamento Venta - Calle Falsa 123</title>
        </head><body>
            <script id="__NEXT_DATA__" type="application/json">
            {"props":{"pageProps":{"property":{"title":"Depto Demo","address":{"street":"Calle Falsa","number":"123"},"totalArea":64,"coveredArea":58,"bedrooms":2,"bathrooms":1,"old":15,"expenses":35000,"aptoCredito":true,"permuta":false,"services":[{"name":"Agua Corriente"},{"name":"Cloacas"}],"others":[{"name":"Balcón"},{"name":"Lavadero"}]}}}}
            </script>
        </body></html>"#;

        let prop = extract_html_metadata_only(html.as_bytes(), "demo_adinco.html", "");
        let surfaces = prop.get("surfaces").and_then(|v| v.as_str()).unwrap_or("");
        let features = prop.get("features").and_then(|v| v.as_str()).unwrap_or("");
        let services = prop.get("services").and_then(|v| v.as_str()).unwrap_or("");
        assert!(surfaces.contains("64"), "expected totalArea in surfaces, got: {surfaces}");
        assert!(surfaces.contains("58"), "expected coveredArea in surfaces, got: {surfaces}");
        assert!(features.contains("2 dormitorios"), "expected bedrooms in features, got: {features}");
        assert!(features.contains("35000"), "expected expenses in features, got: {features}");
        assert!(services.to_lowercase().contains("agua corriente"), "expected service, got: {services}");
    }

    #[test]
    fn test_universal_unique_web_codes_prevent_adinco_captura_collision() {
        let mut hints = HashMap::new();
        hints.insert("sourcePortal".into(), "Adinco".into());
        let p1 = parse_property_text(
            "Casa en venta",
            "adinco_captura.html",
            "WEB",
            "",
            "https://adinco.example/aviso/casa-demo-1--100001",
            &hints,
        );
        let p2 = parse_property_text(
            "Casa en venta",
            "adinco_captura.html",
            "WEB",
            "",
            "https://adinco.example/aviso/casa-demo-2--100002",
            &hints,
        );
        assert_eq!(p1.get("code").and_then(|v| v.as_str()), Some("ADINCO-100001"));
        assert_eq!(p2.get("code").and_then(|v| v.as_str()), Some("ADINCO-100002"));

        let mut propia_hints = HashMap::new();
        propia_hints.insert("sourcePortal".into(), "Propia".into());
        let pr1 = parse_property_text(
            "Casa",
            "propia_captura.html",
            "WEB",
            "",
            "https://propia.example/propiedad/casa-demo-a",
            &propia_hints,
        );
        let pr2 = parse_property_text(
            "Casa",
            "propia_captura.html",
            "WEB",
            "",
            "https://propia.example/propiedad/depto-demo-b",
            &propia_hints,
        );
        let c1 = pr1.get("code").and_then(|v| v.as_str()).unwrap_or("");
        let c2 = pr2.get("code").and_then(|v| v.as_str()).unwrap_or("");
        assert!(c1.starts_with("PROPIA-") && !c1.contains("CAPTURA"), "got {c1}");
        assert!(c2.starts_with("PROPIA-") && !c2.contains("CAPTURA"), "got {c2}");
        assert_ne!(c1, c2, "different Propia URLs must generate distinct codes");

        let mut web_hints = HashMap::new();
        web_hints.insert("sourcePortal".into(), "Web".into());
        let ag = parse_property_text(
            "Casa en venta",
            "web_captura.html",
            "WEB",
            "",
            "https://www.inmobiliariaejemplo.example/ragusa-2301",
            &web_hints,
        );
        assert_eq!(ag.get("code").and_then(|v| v.as_str()), Some("EJEMPLO-2301"));
    }

    #[test]
    fn test_v162_n10_faithful_post_text_includes_conditions_expenses_and_full_description() {
        let mut m = Map::new();
        m.insert("saleTitle".into(), json!("DEPARTAMENTO EN VENTA · 2 DORMITORIOS + APTO CRÉDITO · PICHINCHA, ROSARIO"));
        m.insert("type".into(), json!("Departamento"));
        m.insert("operationType".into(), json!("Venta"));
        m.insert("address".into(), json!("Güemes 2400"));
        m.insert("betweenStreets".into(), json!("Alvear y Santiago"));
        m.insert("neighborhood".into(), json!("Pichincha"));
        m.insert("location".into(), json!("Rosario, Santa Fe"));
        m.insert("priceUsd".into(), json!(135000u64));
        m.insert("expensesAmount".into(), json!(65000u64));
        m.insert("expensesCurrency".into(), json!("ARS"));
        m.insert("aptCredit".into(), json!(true));
        m.insert("acceptsSwap".into(), json!(true));
        m.insert("condition".into(), json!("Excelente"));
        m.insert("antiquity".into(), json!("8 años"));
        m.insert("orientation".into(), json!("Norte"));
        m.insert("surfaces".into(), json!("Sup. total: 78 m²\nSup. cubierta: 70 m²"));
        m.insert("features".into(), json!("Dormitorios: 2 | Baños: 2 | Cocheras: 1"));
        m.insert("services".into(), json!("Agua corriente · Gas natural · Ascensor · SUM · Pileta / Piscina"));
        m.insert("description".into(), json!("Departamento semipiso al frente con ventilación cruzada y balcón corrido."));
        let post = build_post_text(&m);
        assert!(post.contains("USD 135.000 · Expensas: $ 65.000"), "post: {post}");
        assert!(post.contains("Güemes 2400 · (entre Alvear y Santiago) · Pichincha, Rosario, Santa Fe"), "post: {post}");
        assert!(post.contains("Apto crédito hipotecario"), "post: {post}");
        assert!(post.contains("Acepta permuta"), "post: {post}");
        assert!(post.contains("Estado: Excelente"), "post: {post}");
        assert!(post.contains("Servicios y amenities:"), "post: {post}");
        assert!(post.contains("Departamento semipiso al frente"), "post: {post}");
    }
}
