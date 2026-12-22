//! Motor de generación de archivos PDF binarios reales (`application/pdf`, PDF 1.4)
//! para HADRON CRM (Windows, macOS, Linux y Android).
//!
//! Soporta exactamente los **2 formatos oficiales** del sistema:
//! 1. **PDF Comercial / Compartido (`commercial`)**: ficha unificada para colegas y clientes,
//!    con portada, 4 KPIs dinámicos según tipología/operación, especificaciones, descripción
//!    comercial multipágina, galería fotográfica (6 fotos/pág.) y pie normativo Ley 13.154.
//! 2. **PDF Exposición de Seguimiento (`exposure`)**: informe de 2 páginas para propietarios
//!    con KPIs de exposición, tablas de visitas/canales, gráficos vectoriales nativos y
//!    análisis de conversión y tasación.
//!
//! Integra plantillas gráficas creadas en **Affinity (by Canva)** desde `<workspace>/plantillas/`:
//! - `brand_theme.json`
//! - `encabezado_ficha.png`
//! - `pie_institucional.png`
//! - `marca_agua.png`

use crate::security::sanitize_commercial_field;
use crate::storage::{HadronConfig, WorkspaceStorage, APP_VERSION};
use chrono::{Local, NaiveDate};
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView, RgbImage};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fmt::Write as FmtWrite;
use std::fs;
use std::path::{Path, PathBuf};

const PAGE_W: f32 = 595.28;
const PAGE_H: f32 = 841.89;
const MARGIN: f32 = 34.0;
const CONTENT_W: f32 = PAGE_W - (MARGIN * 2.0);

#[derive(Debug, Clone, Copy)]
struct Rgb {
    r: f32,
    g: f32,
    b: f32,
}

impl Rgb {
    fn from_hex(hex: &str, fallback: Rgb) -> Self {
        let clean = hex.trim().trim_start_matches('#');
        if clean.len() != 6 {
            return fallback;
        }
        let r = u8::from_str_radix(&clean[0..2], 16);
        let g = u8::from_str_radix(&clean[2..4], 16);
        let b = u8::from_str_radix(&clean[4..6], 16);
        match (r, g, b) {
            (Ok(r), Ok(g), Ok(b)) => Self {
                r: (r as f32) / 255.0,
                g: (g as f32) / 255.0,
                b: (b as f32) / 255.0,
            },
            _ => fallback,
        }
    }

    #[allow(dead_code)]
    fn to_u8_tuple(self) -> (u8, u8, u8) {
        (
            (self.r * 255.0).round().clamp(0.0, 255.0) as u8,
            (self.g * 255.0).round().clamp(0.0, 255.0) as u8,
            (self.b * 255.0).round().clamp(0.0, 255.0) as u8,
        )
    }
}

fn default_primary_hex() -> String {
    "#1C1C1E".to_string()
}
fn default_accent_hex() -> String {
    "#0A84FF".to_string()
}
fn default_secondary_hex() -> String {
    "#248A3D".to_string()
}
fn default_danger_hex() -> String {
    "#FF3B30".to_string()
}
fn default_surface_hex() -> String {
    "#F5F5F7".to_string()
}
fn default_text_hex() -> String {
    "#1C1C1E".to_string()
}
fn default_muted_hex() -> String {
    "#6E6E73".to_string()
}
fn default_watermark_opacity() -> f32 {
    0.08
}
fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BrandTheme {
    #[serde(default = "default_primary_hex")]
    pub primary_hex: String,
    #[serde(default = "default_accent_hex")]
    pub accent_hex: String,
    #[serde(default = "default_secondary_hex")]
    pub secondary_hex: String,
    #[serde(default = "default_danger_hex")]
    pub danger_hex: String,
    #[serde(default = "default_surface_hex")]
    pub surface_hex: String,
    #[serde(default = "default_text_hex")]
    pub text_hex: String,
    #[serde(default = "default_muted_hex")]
    pub muted_hex: String,
    #[serde(default = "default_watermark_opacity")]
    pub watermark_opacity: f32,
    #[serde(default = "default_true")]
    pub use_header_png: bool,
    #[serde(default = "default_true")]
    pub use_footer_png: bool,
    #[serde(default = "default_true")]
    pub use_watermark_png: bool,
}

impl Default for BrandTheme {
    fn default() -> Self {
        Self {
            primary_hex: default_primary_hex(),
            accent_hex: default_accent_hex(),
            secondary_hex: default_secondary_hex(),
            danger_hex: default_danger_hex(),
            surface_hex: default_surface_hex(),
            text_hex: default_text_hex(),
            muted_hex: default_muted_hex(),
            watermark_opacity: default_watermark_opacity(),
            use_header_png: true,
            use_footer_png: true,
            use_watermark_png: true,
        }
    }
}

struct Palette {
    primary: Rgb,
    accent: Rgb,
    secondary: Rgb,
    danger: Rgb,
    surface: Rgb,
    text: Rgb,
    muted: Rgb,
    border: Rgb,
    white: Rgb,
}

impl Palette {
    fn from_theme(t: &BrandTheme) -> Self {
        Self {
            primary: Rgb::from_hex(&t.primary_hex, Rgb { r: 0.11, g: 0.11, b: 0.12 }),
            accent: Rgb::from_hex(&t.accent_hex, Rgb { r: 0.04, g: 0.52, b: 1.0 }),
            secondary: Rgb::from_hex(&t.secondary_hex, Rgb { r: 0.14, g: 0.54, b: 0.24 }),
            danger: Rgb::from_hex(&t.danger_hex, Rgb { r: 1.0, g: 0.23, b: 0.19 }),
            surface: Rgb::from_hex(&t.surface_hex, Rgb { r: 0.96, g: 0.96, b: 0.97 }),
            text: Rgb::from_hex(&t.text_hex, Rgb { r: 0.11, g: 0.11, b: 0.12 }),
            muted: Rgb::from_hex(&t.muted_hex, Rgb { r: 0.43, g: 0.43, b: 0.45 }),
            border: Rgb { r: 0.82, g: 0.82, b: 0.84 },
            white: Rgb { r: 1.0, g: 1.0, b: 1.0 },
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct KpiCard {
    pub label: String,
    pub value: String,
    pub sub: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PdfExportResult {
    pub path: PathBuf,
    pub filename: String,
    pub pages: usize,
    pub size_bytes: usize,
    pub kpis: Vec<KpiCard>,
    pub redacted_leaks: usize,
}

struct EmbeddedImage {
    name: String,
    width: u32,
    height: u32,
    jpeg_bytes: Vec<u8>,
}

struct PdfDoc {
    pages: Vec<String>,
    images: Vec<EmbeddedImage>,
    watermark_opacity: f32,
}

impl PdfDoc {
    fn new(watermark_opacity: f32) -> Self {
        Self {
            pages: Vec::new(),
            images: Vec::new(),
            watermark_opacity: watermark_opacity.clamp(0.03, 0.35),
        }
    }

    fn add_jpeg_image(&mut self, width: u32, height: u32, jpeg_bytes: Vec<u8>) -> String {
        let idx = self.images.len() + 1;
        let name = format!("Im{idx}");
        self.images.push(EmbeddedImage {
            name: name.clone(),
            width,
            height,
            jpeg_bytes,
        });
        name
    }

    fn add_image_from_file(
        &mut self,
        path: &Path,
        max_w: u32,
        max_h: u32,
        bg: (u8, u8, u8),
        quality: u8,
    ) -> Option<(String, u32, u32)> {
        if !path.is_file() {
            return None;
        }
        let img = image::open(path).ok()?;
        let (ow, oh) = img.dimensions();
        if ow == 0 || oh == 0 {
            return None;
        }
        let resized = if ow > max_w || oh > max_h {
            img.resize(max_w, max_h, FilterType::Lanczos3)
        } else {
            img
        };
        let rgba = resized.to_rgba8();
        let (w, h) = rgba.dimensions();
        let mut rgb = Vec::with_capacity((w as usize) * (h as usize) * 3);
        for px in rgba.pixels() {
            let a = (px[3] as f32) / 255.0;
            let r = ((px[0] as f32) * a + (bg.0 as f32) * (1.0 - a))
                .round()
                .clamp(0.0, 255.0) as u8;
            let g = ((px[1] as f32) * a + (bg.1 as f32) * (1.0 - a))
                .round()
                .clamp(0.0, 255.0) as u8;
            let b = ((px[2] as f32) * a + (bg.2 as f32) * (1.0 - a))
                .round()
                .clamp(0.0, 255.0) as u8;
            rgb.push(r);
            rgb.push(g);
            rgb.push(b);
        }
        let rgb_img = RgbImage::from_raw(w, h, rgb)?;
        let dyn_rgb = DynamicImage::ImageRgb8(rgb_img);
        let mut jpeg_buf = Vec::new();
        let mut enc = JpegEncoder::new_with_quality(&mut jpeg_buf, quality);
        enc.encode_image(&dyn_rgb).ok()?;
        let name = self.add_jpeg_image(w, h, jpeg_buf);
        Some((name, w, h))
    }

    fn push_page(&mut self, stream: String) {
        self.pages.push(stream);
    }

    fn build_bytes(&self) -> Vec<u8> {
        let mut out: Vec<u8> = Vec::with_capacity(64 * 1024);
        out.extend_from_slice(b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");

        // Object numbering:
        // 1: Catalog
        // 2: Pages
        // 3: Font F1 (Helvetica / WinAnsiEncoding)
        // 4: Font F2 (Helvetica-Bold / WinAnsiEncoding)
        // 5: Font F3 (Helvetica-Oblique / WinAnsiEncoding)
        // 6: ExtGState GS1 (watermark opacity)
        // 7..(7 + imgs): Image XObjects
        // next..: pairs of (Page object, Content stream object)
        let img_start_id = 7usize;
        let page_start_id = img_start_id + self.images.len();

        let mut offsets: Vec<usize> = vec![0]; // 1-indexed via offsets[id]

        let write_obj = |buf: &mut Vec<u8>, offs: &mut Vec<usize>, id: usize, body: &[u8]| {
            while offs.len() <= id {
                offs.push(0);
            }
            offs[id] = buf.len();
            let header = format!("{id} 0 obj\n");
            buf.extend_from_slice(header.as_bytes());
            buf.extend_from_slice(body);
            buf.extend_from_slice(b"\nendobj\n");
        };

        // 1: Catalog
        write_obj(&mut out, &mut offsets, 1, b"<< /Type /Catalog /Pages 2 0 R >>");

        // 2: Pages
        let mut kids = String::new();
        for i in 0..self.pages.len() {
            let pid = page_start_id + i * 2;
            let _ = write!(kids, "{pid} 0 R ");
        }
        let pages_body = format!(
            "<< /Type /Pages /Kids [ {kids}] /Count {} >>",
            self.pages.len()
        );
        write_obj(&mut out, &mut offsets, 2, pages_body.as_bytes());

        // 3..5: Standard 14 Fonts with WinAnsiEncoding (full Spanish charset)
        write_obj(
            &mut out,
            &mut offsets,
            3,
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        );
        write_obj(
            &mut out,
            &mut offsets,
            4,
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
        );
        write_obj(
            &mut out,
            &mut offsets,
            5,
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>",
        );

        // 6: ExtGState for subtle watermark
        let gs_body = format!(
            "<< /Type /ExtGState /ca {:.3} /CA {:.3} >>",
            self.watermark_opacity, self.watermark_opacity
        );
        write_obj(&mut out, &mut offsets, 6, gs_body.as_bytes());

        // 7..: Image XObjects
        let mut xobj_entries = String::new();
        for (idx, img) in self.images.iter().enumerate() {
            let oid = img_start_id + idx;
            let _ = write!(xobj_entries, "/{} {oid} 0 R ", img.name);
            let mut body = Vec::with_capacity(img.jpeg_bytes.len() + 200);
            let dict = format!(
                "<< /Type /XObject /Subtype /Image /Width {} /Height {} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length {} >>\nstream\n",
                img.width,
                img.height,
                img.jpeg_bytes.len()
            );
            body.extend_from_slice(dict.as_bytes());
            body.extend_from_slice(&img.jpeg_bytes);
            body.extend_from_slice(b"\nendstream");
            write_obj(&mut out, &mut offsets, oid, &body);
        }

        // Pages + Content Streams
        for (i, stream) in self.pages.iter().enumerate() {
            let page_id = page_start_id + i * 2;
            let content_id = page_id + 1;
            let xobj_dict = if xobj_entries.is_empty() {
                String::new()
            } else {
                format!(" /XObject << {xobj_entries}>>")
            };
            let page_body = format!(
                "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {PAGE_W:.2} {PAGE_H:.2}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> /ExtGState << /GS1 6 0 R >>{xobj_dict} >> /Contents {content_id} 0 R >>"
            );
            write_obj(&mut out, &mut offsets, page_id, page_body.as_bytes());

            let sbytes = stream.as_bytes();
            let mut cbody = Vec::with_capacity(sbytes.len() + 64);
            let cdict = format!("<< /Length {} >>\nstream\n", sbytes.len());
            cbody.extend_from_slice(cdict.as_bytes());
            cbody.extend_from_slice(sbytes);
            cbody.extend_from_slice(b"\nendstream");
            write_obj(&mut out, &mut offsets, content_id, &cbody);
        }

        let total_objs = offsets.len();
        let xref_pos = out.len();
        let _ = writeln_bytes(&mut out, &format!("xref\n0 {total_objs}"));
        out.extend_from_slice(b"0000000000 65535 f \n");
        for off in offsets.iter().skip(1) {
            let line = format!("{off:010} 00000 n \n");
            out.extend_from_slice(line.as_bytes());
        }
        let trailer = format!(
            "trailer\n<< /Size {total_objs} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n"
        );
        out.extend_from_slice(trailer.as_bytes());
        out
    }
}

fn writeln_bytes(out: &mut Vec<u8>, s: &str) {
    out.extend_from_slice(s.as_bytes());
    out.push(b'\n');
}

/// Convierte coordenadas top-down (y=0 arriba) a PDF bottom-up (y=0 abajo).
fn pdf_y(y_top: f32) -> f32 {
    PAGE_H - y_top
}

struct PageCanvas {
    buf: String,
}

impl PageCanvas {
    fn new() -> Self {
        Self {
            buf: String::with_capacity(8192),
        }
    }

    fn finish(self) -> String {
        self.buf
    }

    fn fill_rect(&mut self, x: f32, y_top: f32, w: f32, h: f32, color: Rgb) {
        let y_bot = pdf_y(y_top + h);
        let _ = writeln!(
            self.buf,
            "q {:.3} {:.3} {:.3} rg {:.2} {:.2} {:.2} {:.2} re f Q",
            color.r, color.g, color.b, x, y_bot, w, h
        );
    }

    fn stroke_rect(&mut self, x: f32, y_top: f32, w: f32, h: f32, color: Rgb, line_w: f32) {
        let y_bot = pdf_y(y_top + h);
        let _ = writeln!(
            self.buf,
            "q {:.2} w {:.3} {:.3} {:.3} RG {:.2} {:.2} {:.2} {:.2} re S Q",
            line_w, color.r, color.g, color.b, x, y_bot, w, h
        );
    }

    fn card(&mut self, x: f32, y_top: f32, w: f32, h: f32, fill: Rgb, border: Rgb) {
        self.fill_rect(x, y_top, w, h, fill);
        self.stroke_rect(x, y_top, w, h, border, 0.75);
    }

    fn hline(&mut self, x1: f32, x2: f32, y_top: f32, color: Rgb, line_w: f32) {
        let y = pdf_y(y_top);
        let _ = writeln!(
            self.buf,
            "q {:.2} w {:.3} {:.3} {:.3} RG {:.2} {:.2} m {:.2} {:.2} l S Q",
            line_w, color.r, color.g, color.b, x1, y, x2, y
        );
    }

    fn draw_image_fit(
        &mut self,
        img_name: &str,
        img_w: u32,
        img_h: u32,
        box_x: f32,
        box_y_top: f32,
        box_w: f32,
        box_h: f32,
        watermark: bool,
    ) {
        if img_w == 0 || img_h == 0 || box_w <= 0.0 || box_h <= 0.0 {
            return;
        }
        let scale = (box_w / (img_w as f32)).min(box_h / (img_h as f32));
        let draw_w = (img_w as f32) * scale;
        let draw_h = (img_h as f32) * scale;
        let dx = box_x + (box_w - draw_w) * 0.5;
        let dy_top = box_y_top + (box_h - draw_h) * 0.5;
        let dy_bot = pdf_y(dy_top + draw_h);
        if watermark {
            let _ = writeln!(
                self.buf,
                "q /GS1 gs {:.2} 0 0 {:.2} {:.2} {:.2} cm /{img_name} Do Q",
                draw_w, draw_h, dx, dy_bot
            );
        } else {
            let _ = writeln!(
                self.buf,
                "q {:.2} 0 0 {:.2} {:.2} {:.2} cm /{img_name} Do Q",
                draw_w, draw_h, dx, dy_bot
            );
        }
    }

    fn text(&mut self, x: f32, y_top: f32, text: &str, font: &str, size: f32, color: Rgb) {
        let y = pdf_y(y_top + size * 0.82);
        let lit = pdf_winansi_literal(text);
        let _ = writeln!(
            self.buf,
            "BT /{font} {size:.2} Tf {:.3} {:.3} {:.3} rg 1 0 0 1 {:.2} {:.2} Tm {lit} Tj ET",
            color.r, color.g, color.b, x, y
        );
    }

    fn text_right(&mut self, right_x: f32, y_top: f32, text: &str, font: &str, size: f32, color: Rgb) {
        let w = estimate_text_width(text, size, font == "F2");
        self.text((right_x - w).max(MARGIN), y_top, text, font, size, color);
    }

    fn text_center(&mut self, center_x: f32, y_top: f32, text: &str, font: &str, size: f32, color: Rgb) {
        let w = estimate_text_width(text, size, font == "F2");
        self.text((center_x - w * 0.5).max(MARGIN), y_top, text, font, size, color);
    }

    fn text_wrapped(
        &mut self,
        x: f32,
        y_top: f32,
        max_w: f32,
        text: &str,
        font: &str,
        size: f32,
        line_h: f32,
        color: Rgb,
        max_lines: usize,
    ) -> (f32, Vec<String>) {
        let lines = wrap_text(text, max_w, size, font == "F2");
        let take = lines.len().min(max_lines);
        let mut cy = y_top;
        for line in lines.iter().take(take) {
            if !line.is_empty() {
                self.text(x, cy, line, font, size, color);
            }
            cy += line_h;
        }
        let overflow = if lines.len() > take {
            lines[take..].to_vec()
        } else {
            Vec::new()
        };
        (cy, overflow)
    }
}

fn estimate_text_width(text: &str, size: f32, bold: bool) -> f32 {
    let mult = if bold { 0.56 } else { 0.52 };
    let mut w = 0.0f32;
    for ch in text.chars() {
        let factor = match ch {
            'i' | 'l' | 'I' | '!' | '|' | '.' | ',' | ':' | ';' | '\'' => 0.30,
            'f' | 'j' | 'r' | 't' | '(' | ')' | '[' | ']' | '-' => 0.38,
            ' ' => 0.28,
            'm' | 'w' | 'M' | 'W' | '%' | '@' | '—' => 0.84,
            c if c.is_uppercase() => 0.66,
            _ => mult,
        };
        w += factor * size;
    }
    w
}

fn wrap_text(text: &str, max_w: f32, size: f32, bold: bool) -> Vec<String> {
    let mut out = Vec::new();
    for raw_para in text.replace("\r\n", "\n").split('\n') {
        let trimmed = raw_para.trim();
        if trimmed.is_empty() {
            out.push(String::new());
            continue;
        }
        let mut current = String::new();
        for word in trimmed.split_whitespace() {
            let candidate = if current.is_empty() {
                word.to_string()
            } else {
                format!("{current} {word}")
            };
            if estimate_text_width(&candidate, size, bold) <= max_w || current.is_empty() {
                current = candidate;
            } else {
                out.push(current);
                current = word.to_string();
            }
        }
        if !current.is_empty() {
            out.push(current);
        }
    }
    out
}

fn truncate_to_width(text: &str, max_w: f32, size: f32, bold: bool) -> String {
    if estimate_text_width(text, size, bold) <= max_w {
        return text.to_string();
    }
    let mut out = String::new();
    for ch in text.chars() {
        let mut cand = out.clone();
        cand.push(ch);
        cand.push_str("...");
        if estimate_text_width(&cand, size, bold) > max_w {
            break;
        }
        out.push(ch);
    }
    if out.is_empty() {
        "...".to_string()
    } else {
        format!("{out}...")
    }
}

/// Codifica UTF-8 a bytes WinAnsi (CP1252) y escapa caracteres especiales para literales PDF `(...)`.
fn pdf_winansi_literal(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 8);
    out.push('(');
    for ch in input.chars() {
        let byte: u8 = match ch {
            '\u{0020}'..='\u{007E}' => ch as u8,
            '€' => 0x80,
            '‚' => 0x82,
            '„' => 0x84,
            '…' => 0x85,
            '†' => 0x86,
            '‡' => 0x87,
            '‰' => 0x89,
            '‹' => 0x8B,
            '‘' => 0x91,
            '’' => 0x92,
            '“' => 0x93,
            '”' => 0x94,
            '•' => 0x95,
            '–' => 0x96,
            '—' => 0x97,
            '™' => 0x99,
            '›' => 0x9B,
            '\u{00A0}'..='\u{00FF}' => ch as u8,
            '²' => 0xB2,
            '³' => 0xB3,
            '°' => 0xB0,
            '·' => 0xB7,
            _ => b'?',
        };
        match byte {
            b'(' => out.push_str(r"\("),
            b')' => out.push_str(r"\)"),
            b'\\' => out.push_str(r"\\"),
            0x20..=0x7E => out.push(byte as char),
            _ => {
                let _ = write!(out, "\\{:03o}", byte);
            }
        }
    }
    out.push(')');
    out
}

fn str_field(v: &Value, key: &str) -> String {
    v.get(key)
        .and_then(|x| {
            if let Some(s) = x.as_str() {
                Some(s.to_string())
            } else if let Some(arr) = x.as_array() {
                let joined: Vec<String> = arr
                    .iter()
                    .filter_map(|e| e.as_str().map(|s| s.to_string()))
                    .collect();
                Some(joined.join(", "))
            } else if x.is_number() || x.is_boolean() {
                Some(x.to_string())
            } else {
                None
            }
        })
        .unwrap_or_default()
}

fn num_field(v: &Value, key: &str) -> f64 {
    v.get(key)
        .and_then(|x| x.as_f64().or_else(|| x.as_str().and_then(|s| s.parse().ok())))
        .unwrap_or(0.0)
}

fn bool_field(v: &Value, key: &str) -> bool {
    v.get(key).and_then(|x| x.as_bool()).unwrap_or(false)
}

fn nested_str(v: &Value, k1: &str, k2: &str) -> String {
    v.get(k1)
        .and_then(|o| o.get(k2))
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string()
}

fn format_thousands(n: i64) -> String {
    let neg = n < 0;
    let digits = n.unsigned_abs().to_string();
    let mut rev = String::with_capacity(digits.len() + digits.len() / 3);
    for (i, ch) in digits.chars().rev().enumerate() {
        if i > 0 && i % 3 == 0 {
            rev.push('.');
        }
        rev.push(ch);
    }
    let formatted: String = rev.chars().rev().collect();
    if neg {
        format!("-{formatted}")
    } else {
        formatted
    }
}

fn format_price_summary(prop: &Value) -> String {
    let usd = num_field(prop, "priceUsd").round() as i64;
    let ars = num_field(prop, "priceArs").round() as i64;
    let mut parts = Vec::new();
    if usd > 0 {
        parts.push(format!("U$D {}", format_thousands(usd)));
    }
    if ars > 0 {
        parts.push(format!("$ {}", format_thousands(ars)));
    }
    if !parts.is_empty() {
        return parts.join(" · ");
    }
    let raw = str_field(prop, "price").trim().to_string();
    if raw.is_empty() {
        "Consultar".to_string()
    } else {
        raw
    }
}

fn sanitize_pdf_filename(raw: &str, fallback: &str) -> String {
    let clean: String = raw
        .trim()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else if c.is_whitespace() {
                '_'
            } else {
                match c {
                    'á' | 'Á' => 'a',
                    'é' | 'É' => 'e',
                    'í' | 'Í' => 'i',
                    'ó' | 'Ó' => 'o',
                    'ú' | 'Ú' | 'ü' | 'Ü' => 'u',
                    'ñ' | 'Ñ' => 'n',
                    _ => '_',
                }
            }
        })
        .collect();
    let collapsed = clean
        .split('_')
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("_");
    let trimmed: String = collapsed.chars().take(64).collect();
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed
    }
}

/// Crea `plantillas/` con `brand_theme.json` y guía para Affinity (by Canva) si aún no existen,
/// y devuelve el tema cargado.
pub fn ensure_and_load_brand_theme(workspace_root: &Path) -> (PathBuf, BrandTheme) {
    let dir = workspace_root.join("plantillas");
    let _ = fs::create_dir_all(&dir);
    let theme_path = dir.join("brand_theme.json");
    if !theme_path.exists() {
        let def = BrandTheme::default();
        if let Ok(pretty) = serde_json::to_string_pretty(&def) {
            let _ = fs::write(&theme_path, pretty);
        }
    }
    let readme_path = dir.join("LEEME_AFFINITY.txt");
    if !readme_path.exists() {
        let guide = concat!(
            "PLANTILLAS GRÁFICAS HADRON CRM — AFFINITY (BY CANVA)\n",
            "====================================================\n\n",
            "Podés personalizar tus PDFs comerciales y de exposición guardando estos PNG en esta carpeta:\n",
            "  1. encabezado_ficha.png   -> Banner superior (recomendado: 2480 x 320 px, 300 DPI)\n",
            "  2. pie_institucional.png  -> Pie institucional (recomendado: 2480 x 220 px, 300 DPI)\n",
            "  3. marca_agua.png         -> Logo centrado sutil (recomendado: 1200 x 1200 px, PNG)\n\n",
            "También podés editar los colores institucionales y la opacidad de marca de agua en:\n",
            "  - brand_theme.json\n\n",
            "Si algún PNG no existe, HADRON usa automáticamente su diseño limpio Cupertino.\n"
        );
        let _ = fs::write(&readme_path, guide);
    }
    let theme = fs::read_to_string(&theme_path)
        .ok()
        .and_then(|s| serde_json::from_str::<BrandTheme>(&s).ok())
        .unwrap_or_default();
    (dir, theme)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum TypologyGroup {
    Land,
    Garage,
    Commercial,
    Residential,
}

fn classify_typology(prop_type: &str) -> TypologyGroup {
    let lower = prop_type.to_lowercase();
    if lower.contains("terreno")
        || lower.contains("lote")
        || lower.contains("campo")
        || lower.contains("isla")
        || lower.contains("fracci")
    {
        TypologyGroup::Land
    } else if lower.contains("cochera") || lower.contains("garage") || lower.contains("garaje") {
        TypologyGroup::Garage
    } else if lower.contains("local")
        || lower.contains("oficina")
        || lower.contains("galp")
        || lower.contains("depósito")
        || lower.contains("deposito")
        || lower.contains("fondo de comercio")
        || lower.contains("negocio")
        || lower.contains("hotel")
        || lower.contains("edificio")
    {
        TypologyGroup::Commercial
    } else {
        TypologyGroup::Residential
    }
}

fn regex_capture_first(haystack: &str, pattern: &str) -> Option<String> {
    let re = Regex::new(pattern).ok()?;
    let caps = re.captures(haystack)?;
    caps.get(1).map(|m| m.as_str().trim().to_string())
}

fn extract_feature_kv(prop: &Value, keys: &[&str]) -> Option<String> {
    let sources = [str_field(prop, "features"), str_field(prop, "surfaces")];
    for raw in &sources {
        for line in raw.split(|c| c == '\n' || c == '·' || c == '|') {
            let clean = line.trim().trim_start_matches(|c: char| c == '-' || c == '•' || c == '*');
            if let Some((k, v)) = clean.split_once(':') {
                let kl = k.trim().to_lowercase();
                if keys.iter().any(|needle| kl.contains(needle)) {
                    let val = v.trim();
                    if !val.is_empty() && val != "—" && val != "-" {
                        return Some(val.to_string());
                    }
                }
            }
        }
    }
    None
}

/// Calcula los **4 KPIs dinámicos** del PDF comercial según tipología y operación.
/// - Terrenos / Campos / Islas: nunca muestran dormitorios, baños ni cochera.
/// - Cocheras / Garages: nunca muestran dormitorios ni baños.
/// - Locales / Oficinas / Galpones: nunca muestran dormitorios; cochera solo si aplica.
/// - Residencial (Casa / Depto / PH / Quinta): prioriza Superficie, Dormitorios/Ambientes,
///   Baños y 4° indicador dinámico según operación (Expensas en Alquiler, Cochera si aplica,
///   Apto Crédito en Venta o Sup. Cubierta).
pub fn compute_dynamic_kpis(prop: &Value) -> [KpiCard; 4] {
    let prop_type = {
        let t = str_field(prop, "propertyType");
        if t.is_empty() {
            str_field(prop, "type")
        } else {
            t
        }
    };
    let op_type = str_field(prop, "operationType");
    let op_lower = op_type.to_lowercase();
    let is_rent = op_lower.contains("alquiler");
    let group = classify_typology(&prop_type);

    let combined = format!(
        "{}\n{}\n{}\n{}",
        str_field(prop, "surfaces"),
        str_field(prop, "features"),
        str_field(prop, "postText"),
        str_field(prop, "description")
    );

    let sup_total = extract_feature_kv(prop, &["sup. total", "superficie total", "terreno", "lote"])
        .or_else(|| regex_capture_first(&combined, r"(?i)(?:sup(?:erficie)?\.?\s*total|terreno)[:\s]+(\d[\d.,]*\s*m(?:2|²))"))
        .or_else(|| regex_capture_first(&combined, r"(?i)(\d[\d.,]*\s*m(?:2|²))"));

    let sup_cub = extract_feature_kv(prop, &["sup. cubierta", "superficie cubierta", "cubierta"])
        .or_else(|| regex_capture_first(&combined, r"(?i)cubierta[:\s]+(\d[\d.,]*\s*m(?:2|²))"));

    let medidas = extract_feature_kv(prop, &["medidas", "frente", "dimensiones"])
        .or_else(|| regex_capture_first(&combined, r"(?i)(\d[\d.,]*\s*x\s*\d[\d.,]*\s*m?)"));

    let dorms = extract_feature_kv(prop, &["dormitorio", "habitaci"])
        .or_else(|| regex_capture_first(&combined, r"(?i)\b(\d+)\s*dorm(?:itorio)?s?\b"))
        .or_else(|| {
            if combined.to_lowercase().contains("monoambiente") {
                Some("Monoambiente".to_string())
            } else {
                None
            }
        });

    let ambientes = extract_feature_kv(prop, &["ambiente"])
        .or_else(|| regex_capture_first(&combined, r"(?i)\b(\d+)\s*amb(?:iente)?s?\b"));

    let banos = extract_feature_kv(prop, &["baño", "bano", "toilette"])
        .or_else(|| regex_capture_first(&combined, r"(?i)\b(\d+)\s*ba[ñn]os?\b"));

    let cochera_raw = extract_feature_kv(prop, &["cochera", "garage", "garaje", "estacionamiento"])
        .or_else(|| {
            let low = combined.to_lowercase();
            if low.contains("sin cochera") || low.contains("no tiene cochera") {
                None
            } else if let Some(n) = regex_capture_first(&combined, r"(?i)\b(\d+)\s*cocheras?\b") {
                Some(format!("{n} coch."))
            } else if low.contains("cochera") || low.contains("garage") || low.contains("garaje") {
                Some("Sí".to_string())
            } else {
                None
            }
        });

    let expenses = str_field(prop, "expenses").trim().to_string();
    let apt_credit = bool_field(prop, "aptCredit");
    let accepts_swap = bool_field(prop, "acceptsSwap");
    let location = str_field(prop, "location").trim().to_string();
    let services_raw = str_field(prop, "services").trim().to_string();
    let services_count = services_raw
        .split(|c| c == ',' || c == '·' || c == '\n' || c == '|')
        .filter(|s| !s.trim().is_empty())
        .count();

    match group {
        TypologyGroup::Land => {
            let k1 = KpiCard {
                label: "SUP. TOTAL".to_string(),
                value: sup_total.unwrap_or_else(|| "Consultar".to_string()),
                sub: if prop_type.is_empty() { "Terreno".to_string() } else { prop_type },
            };
            let k2 = KpiCard {
                label: if medidas.is_some() { "MEDIDAS" } else { "UBICACIÓN" }.to_string(),
                value: medidas.unwrap_or_else(|| {
                    if location.is_empty() { "Consultar".to_string() } else { location.clone() }
                }),
                sub: "Frente / Zona".to_string(),
            };
            let k3 = KpiCard {
                label: "SERVICIOS".to_string(),
                value: if services_count > 0 {
                    format!("{services_count} disponibles")
                } else {
                    "Consultar".to_string()
                },
                sub: if services_count > 0 {
                    truncate_to_width(&services_raw.replace('\n', ", "), 110.0, 7.5, false)
                } else {
                    "Infraestructura".to_string()
                },
            };
            let cond = if apt_credit {
                ("Apto Crédito", "Hipotecario")
            } else if accepts_swap {
                ("Permuta", "Evalúa propuestas")
            } else {
                (if op_type.is_empty() { "Venta" } else { &op_type }, "Operación")
            };
            let k4 = KpiCard {
                label: "CONDICIÓN".to_string(),
                value: cond.0.to_string(),
                sub: cond.1.to_string(),
            };
            [k1, k2, k3, k4]
        }
        TypologyGroup::Garage => {
            let k1 = KpiCard {
                label: "TIPOLOGÍA".to_string(),
                value: if prop_type.is_empty() { "Cochera".to_string() } else { prop_type },
                sub: if op_type.is_empty() { "Inmueble".to_string() } else { op_type.clone() },
            };
            let k2 = KpiCard {
                label: "SUPERFICIE".to_string(),
                value: sup_total.or(sup_cub).unwrap_or_else(|| "Estándar".to_string()),
                sub: "Espacio vehicular".to_string(),
            };
            let k3 = if !expenses.is_empty() {
                KpiCard {
                    label: "EXPENSAS".to_string(),
                    value: expenses,
                    sub: "Aproximadas".to_string(),
                }
            } else {
                KpiCard {
                    label: "OPERACIÓN".to_string(),
                    value: if op_type.is_empty() { "Consultar".to_string() } else { op_type },
                    sub: "Modalidad".to_string(),
                }
            };
            let k4 = KpiCard {
                label: "UBICACIÓN".to_string(),
                value: if location.is_empty() { "Consultar".to_string() } else { location },
                sub: "Zona".to_string(),
            };
            [k1, k2, k3, k4]
        }
        TypologyGroup::Commercial => {
            let k1 = KpiCard {
                label: "SUPERFICIE".to_string(),
                value: sup_total.or(sup_cub.clone()).unwrap_or_else(|| "Consultar".to_string()),
                sub: if sup_cub.is_some() { "Total / Cubierta".to_string() } else { prop_type },
            };
            let k2 = if let Some(b) = banos {
                KpiCard {
                    label: "BAÑOS".to_string(),
                    value: b,
                    sub: "Sanitarios".to_string(),
                }
            } else {
                KpiCard {
                    label: "AMBIENTES".to_string(),
                    value: ambientes.unwrap_or_else(|| "Planta libre".to_string()),
                    sub: "Distribución".to_string(),
                }
            };
            let k3 = if let Some(coch) = cochera_raw {
                KpiCard {
                    label: "COCHERA".to_string(),
                    value: coch,
                    sub: "Estacionamiento".to_string(),
                }
            } else if !expenses.is_empty() {
                KpiCard {
                    label: "EXPENSAS".to_string(),
                    value: expenses.clone(),
                    sub: "Aproximadas".to_string(),
                }
            } else {
                KpiCard {
                    label: "UBICACIÓN".to_string(),
                    value: if location.is_empty() { "Consultar".to_string() } else { location },
                    sub: "Zona comercial".to_string(),
                }
            };
            let k4 = if is_rent && !expenses.is_empty() && k3.label != "EXPENSAS" {
                KpiCard {
                    label: "EXPENSAS".to_string(),
                    value: expenses,
                    sub: "Mensuales aprox.".to_string(),
                }
            } else {
                KpiCard {
                    label: "OPERACIÓN".to_string(),
                    value: if op_type.is_empty() { "Consultar".to_string() } else { op_type },
                    sub: if apt_credit { "Apto Crédito".to_string() } else { "Comercial".to_string() },
                }
            };
            [k1, k2, k3, k4]
        }
        TypologyGroup::Residential => {
            let k1 = KpiCard {
                label: if sup_total.is_some() { "SUP. TOTAL" } else { "SUP. CUBIERTA" }.to_string(),
                value: sup_total.clone().or(sup_cub.clone()).unwrap_or_else(|| "Consultar".to_string()),
                sub: match (&sup_total, &sup_cub) {
                    (Some(_), Some(c)) => format!("Cub.: {c}"),
                    _ => if prop_type.is_empty() { "Inmueble".to_string() } else { prop_type },
                },
            };
            let k2 = if let Some(d) = dorms {
                KpiCard {
                    label: "DORMITORIOS".to_string(),
                    value: d,
                    sub: ambientes.map(|a| format!("{a} amb.")).unwrap_or_else(|| "Descanso".to_string()),
                }
            } else {
                KpiCard {
                    label: "AMBIENTES".to_string(),
                    value: ambientes.unwrap_or_else(|| "Consultar".to_string()),
                    sub: "Distribución".to_string(),
                }
            };
            let k3 = KpiCard {
                label: "BAÑOS".to_string(),
                value: banos.unwrap_or_else(|| "Consultar".to_string()),
                sub: "Sanitarios".to_string(),
            };
            let k4 = if is_rent && !expenses.is_empty() {
                KpiCard {
                    label: "EXPENSAS".to_string(),
                    value: expenses,
                    sub: "Mensuales aprox.".to_string(),
                }
            } else if let Some(coch) = cochera_raw {
                KpiCard {
                    label: "COCHERA".to_string(),
                    value: coch,
                    sub: "Estacionamiento".to_string(),
                }
            } else if !is_rent && apt_credit {
                KpiCard {
                    label: "APTO CRÉDITO".to_string(),
                    value: "Sí".to_string(),
                    sub: "Hipotecario".to_string(),
                }
            } else if !expenses.is_empty() {
                KpiCard {
                    label: "EXPENSAS".to_string(),
                    value: expenses,
                    sub: "Aproximadas".to_string(),
                }
            } else {
                KpiCard {
                    label: "OPERACIÓN".to_string(),
                    value: if op_type.is_empty() { "Consultar".to_string() } else { op_type },
                    sub: if accepts_swap { "Acepta permuta".to_string() } else { "Disponible".to_string() },
                }
            };
            [k1, k2, k3, k4]
        }
    }
}

fn sanitize_commercial_text_counted(raw: &str, total_redacted: &mut usize) -> String {
    let rep = sanitize_commercial_field(raw);
    *total_redacted += rep.redacted_count;
    rep.cleaned
}

fn extract_commercial_specs(prop: &Value) -> Vec<(String, String)> {
    let mut specs: Vec<(String, String)> = Vec::new();
    let mut push_if = |label: &str, val: String| {
        let v = val.trim().to_string();
        if !v.is_empty() && v != "—" && v != "-" {
            specs.push((label.to_string(), v));
        }
    };
    let ptype = {
        let t = str_field(prop, "propertyType");
        if t.is_empty() { str_field(prop, "type") } else { t }
    };
    push_if("Tipología", ptype);
    push_if("Operación", str_field(prop, "operationType"));
    push_if("Ubicación", str_field(prop, "location"));
    if bool_field(prop, "aptCredit") {
        push_if("Apto Crédito", "Sí — Hipotecario".to_string());
    }
    if bool_field(prop, "acceptsSwap") {
        push_if("Permuta", "Sí — Evalúa permuta".to_string());
    }
    push_if("Expensas", str_field(prop, "expenses"));

    let forbidden = Regex::new(r"(?i)c[oó]digo|raiz|propietario|due[ñn]o|escritura|papeles|comisi[oó]n").ok();
    for line in str_field(prop, "features").split(|c| c == '\n' || c == '·' || c == '|') {
        let clean = line.trim().trim_start_matches(|c: char| c == '-' || c == '•' || c == '*');
        if clean.is_empty() {
            continue;
        }
        if let Some((k, v)) = clean.split_once(':') {
            let kt = k.trim();
            let vt = v.trim();
            if kt.len() >= 2 && kt.len() <= 32 && !vt.is_empty() {
                if forbidden.as_ref().map(|re| re.is_match(kt)).unwrap_or(false) {
                    continue;
                }
                push_if(kt, vt.to_string());
            }
        }
    }
    let serv = str_field(prop, "services").replace('\n', " · ");
    push_if("Servicios", serv);
    specs.truncate(12);
    specs
}

fn collect_clean_photo_paths(workspace_root: &Path, prop: &Value) -> Vec<PathBuf> {
    let folder = str_field(prop, "folderName");
    if folder.is_empty() {
        return Vec::new();
    }
    let base_dir = workspace_root.join("propiedades").join(&folder);
    let photos = match prop.get("photos").and_then(|v| v.as_array()) {
        Some(arr) => arr,
        None => return Vec::new(),
    };
    let inst_re = Regex::new(r"(?i)institucional|inmobiliaria|brochure|membrete|flyer|banner|logo").ok();
    let mut clean: Vec<PathBuf> = Vec::new();
    let mut fallback: Vec<PathBuf> = Vec::new();

    for ph in photos {
        let included = ph.get("included").and_then(|v| v.as_bool()).unwrap_or(false);
        let file = str_field(ph, "file");
        if !included || file.is_empty() {
            continue;
        }
        let full = base_dir.join(&file);
        if !full.is_file() {
            continue;
        }
        let is_inst = ph.get("isInstitutional").and_then(|v| v.as_bool()).unwrap_or(false)
            || inst_re
                .as_ref()
                .map(|re| re.is_match(&str_field(ph, "name")) || re.is_match(&file))
                .unwrap_or(false);
        if is_inst {
            fallback.push(full);
        } else {
            clean.push(full);
        }
    }
    if clean.is_empty() {
        fallback
    } else {
        clean
    }
}

fn find_property_by_code<'a>(db: &'a Value, code: &str) -> Option<&'a Value> {
    let needle = code.trim().to_lowercase();
    let props = db.get("properties").and_then(|v| v.as_array())?;
    props.iter().find(|p| {
        str_field(p, "code").trim().to_lowercase() == needle
            || str_field(p, "id").trim().to_lowercase() == needle
    })
}

fn draw_footer(
    canvas: &mut PageCanvas,
    pal: &Palette,
    footer_img: Option<&(String, u32, u32)>,
    left_title: &str,
    left_sub: &str,
    legal_note: &str,
    page_num: usize,
    total_pages: usize,
) {
    let y_top = PAGE_H - 60.0;
    if let Some((name, w, h)) = footer_img {
        canvas.draw_image_fit(name, *w, *h, MARGIN, y_top - 4.0, CONTENT_W - 84.0, 42.0, false);
        canvas.text_right(
            PAGE_W - MARGIN,
            y_top + 14.0,
            &format!("Página {page_num} de {total_pages}"),
            "F2",
            8.5,
            pal.muted,
        );
        return;
    }
    canvas.hline(MARGIN, PAGE_W - MARGIN, y_top, pal.border, 0.75);
    canvas.text(MARGIN, y_top + 6.0, left_title, "F2", 8.5, pal.text);
    if !left_sub.is_empty() {
        canvas.text(MARGIN, y_top + 17.0, left_sub, "F1", 7.8, pal.muted);
    }
    if !legal_note.is_empty() {
        let note = truncate_to_width(legal_note, CONTENT_W - 95.0, 6.8, false);
        canvas.text(MARGIN, y_top + 28.0, &note, "F3", 6.8, pal.muted);
    }
    canvas.text_right(
        PAGE_W - MARGIN,
        y_top + 10.0,
        &format!("Página {page_num} de {total_pages}"),
        "F2",
        8.5,
        pal.muted,
    );
}

fn draw_watermark_if_any(canvas: &mut PageCanvas, wm: Option<&(String, u32, u32)>) {
    if let Some((name, w, h)) = wm {
        canvas.draw_image_fit(name, *w, *h, (PAGE_W - 260.0) * 0.5, 290.0, 260.0, 260.0, true);
    }
}

/// Genera el **PDF Comercial / Compartido** binario (`application/pdf`).
pub fn export_commercial_pdf(
    st: &WorkspaceStorage,
    cfg: &HadronConfig,
    code: &str,
    include_broker_override: Option<bool>,
) -> Result<PdfExportResult, String> {
    let db = st.load_database()?;
    let prop = find_property_by_code(&db, code)
        .ok_or_else(|| format!("No se encontró la propiedad '{code}'."))?;

    let (tpl_dir, theme) = ensure_and_load_brand_theme(&st.root);
    let pal = Palette::from_theme(&theme);
    let mut doc = PdfDoc::new(theme.watermark_opacity);

    let header_img = if theme.use_header_png {
        doc.add_image_from_file(&tpl_dir.join("encabezado_ficha.png"), 1600, 360, (255, 255, 255), 88)
    } else {
        None
    };
    let footer_img = if theme.use_footer_png {
        doc.add_image_from_file(&tpl_dir.join("pie_institucional.png"), 1600, 260, (255, 255, 255), 88)
    } else {
        None
    };
    let wm_img = if theme.use_watermark_png {
        doc.add_image_from_file(&tpl_dir.join("marca_agua.png"), 900, 900, (255, 255, 255), 82)
    } else {
        None
    };

    let mut redacted_leaks = 0usize;
    let address = {
        let a = sanitize_commercial_text_counted(&str_field(prop, "address"), &mut redacted_leaks);
        if a.is_empty() { "Propiedad".to_string() } else { a }
    };
    let location = sanitize_commercial_text_counted(&str_field(prop, "location"), &mut redacted_leaks);
    let prop_type = {
        let t = str_field(prop, "propertyType");
        if t.is_empty() { str_field(prop, "type") } else { t }
    };
    let op_type = str_field(prop, "operationType");
    let type_pill = match (prop_type.trim().is_empty(), op_type.trim().is_empty()) {
        (false, false) => format!("{} · {}", prop_type.trim(), op_type.trim()),
        (false, true) => prop_type.trim().to_string(),
        (true, false) => op_type.trim().to_string(),
        (true, true) => "Inmueble".to_string(),
    };
    let price_txt = format_price_summary(prop);
    let mut kpis = compute_dynamic_kpis(prop);
    for k in &mut kpis {
        k.value = sanitize_commercial_text_counted(&k.value, &mut redacted_leaks);
        k.sub = sanitize_commercial_text_counted(&k.sub, &mut redacted_leaks);
    }
    let specs: Vec<(String, String)> = extract_commercial_specs(prop)
        .into_iter()
        .filter_map(|(k, v)| {
            let clean_v = sanitize_commercial_text_counted(&v, &mut redacted_leaks);
            if clean_v.is_empty() { None } else { Some((k, clean_v)) }
        })
        .collect();
    let raw_desc = {
        let pt = str_field(prop, "postText");
        if !pt.trim().is_empty() { pt } else { str_field(prop, "description") }
    };
    let desc = sanitize_commercial_text_counted(&raw_desc, &mut redacted_leaks);

    let include_broker = include_broker_override
        .unwrap_or_else(|| cfg.pdf_include_broker.unwrap_or(true));
    let broker_agency = if include_broker {
        cfg.broker_agency
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Ficha Comercial Compartida")
            .to_string()
    } else {
        "Ficha Comercial Compartida".to_string()
    };
    let broker_cred = if include_broker {
        cfg.broker_credential.clone().unwrap_or_default()
    } else {
        String::new()
    };
    let legal_note = "Información comercial veraz (Ley Prov. 13.154). Medidas, superficies y expensas aproximadas sujetas a verificación documental.";

    let photo_paths = collect_clean_photo_paths(&st.root, prop);
    let hero_img = photo_paths
        .first()
        .and_then(|p| doc.add_image_from_file(p, 1280, 820, (245, 245, 247), 85));

    let gallery_paths: Vec<&PathBuf> = if photo_paths.len() > 1 {
        photo_paths.iter().skip(1).collect()
    } else {
        Vec::new()
    };
    let mut gallery_imgs: Vec<(String, u32, u32)> = Vec::new();
    for gp in gallery_paths.iter().take(24) {
        if let Some(im) = doc.add_image_from_file(gp, 720, 540, (245, 245, 247), 82) {
            gallery_imgs.push(im);
        }
    }

    // Pre-cálculo de páginas para paginación exacta
    let mut p1 = PageCanvas::new();
    draw_watermark_if_any(&mut p1, wm_img.as_ref());

    let mut y = MARGIN;
    if let Some((hname, hw, hh)) = &header_img {
        p1.draw_image_fit(hname, *hw, *hh, MARGIN, y, CONTENT_W, 64.0, false);
        y += 70.0;
    }

    // Bloque título + precio
    let hdr_h = 66.0;
    p1.fill_rect(MARGIN, y, CONTENT_W, hdr_h, pal.primary);
    p1.fill_rect(MARGIN + 14.0, y + 10.0, 170.0, 14.0, pal.accent);
    p1.text(
        MARGIN + 20.0,
        y + 12.5,
        &truncate_to_width(&type_pill.to_uppercase(), 158.0, 7.5, true),
        "F2",
        7.5,
        pal.white,
    );
    p1.text(
        MARGIN + 14.0,
        y + 28.0,
        &truncate_to_width(&address, CONTENT_W - 190.0, 15.0, true),
        "F2",
        15.0,
        pal.white,
    );
    if !location.is_empty() {
        p1.text(
            MARGIN + 14.0,
            y + 48.0,
            &truncate_to_width(&location, CONTENT_W - 190.0, 9.0, false),
            "F1",
            9.0,
            Rgb { r: 0.82, g: 0.82, b: 0.86 },
        );
    }
    p1.text_right(PAGE_W - MARGIN - 14.0, y + 14.0, "VALOR", "F2", 7.5, Rgb { r: 0.40, g: 0.82, b: 1.0 });
    p1.text_right(
        PAGE_W - MARGIN - 14.0,
        y + 28.0,
        &truncate_to_width(&price_txt, 165.0, 14.0, true),
        "F2",
        14.0,
        pal.white,
    );
    y += hdr_h + 10.0;

    // Foto principal
    let hero_h = if header_img.is_some() { 185.0 } else { 215.0 };
    p1.card(MARGIN, y, CONTENT_W, hero_h, pal.surface, pal.border);
    if let Some((iname, iw, ih)) = &hero_img {
        p1.draw_image_fit(iname, *iw, *ih, MARGIN + 4.0, y + 4.0, CONTENT_W - 8.0, hero_h - 8.0, false);
    } else {
        p1.text_center(PAGE_W * 0.5, y + hero_h * 0.46, "Sin fotografía principal cargada", "F3", 10.0, pal.muted);
    }
    y += hero_h + 10.0;

    // 4 KPIs dinámicos según tipología/operación
    let gap = 8.0;
    let kpi_w = (CONTENT_W - gap * 3.0) / 4.0;
    let kpi_h = 52.0;
    for (idx, kpi) in kpis.iter().enumerate() {
        let kx = MARGIN + (idx as f32) * (kpi_w + gap);
        p1.card(kx, y, kpi_w, kpi_h, pal.surface, pal.border);
        p1.fill_rect(kx, y, kpi_w, 3.0, pal.accent);
        p1.text(kx + 8.0, y + 8.0, &truncate_to_width(&kpi.label, kpi_w - 14.0, 7.0, true), "F2", 7.0, pal.muted);
        p1.text(kx + 8.0, y + 20.0, &truncate_to_width(&kpi.value, kpi_w - 14.0, 11.5, true), "F2", 11.5, pal.text);
        p1.text(kx + 8.0, y + 36.0, &truncate_to_width(&kpi.sub, kpi_w - 14.0, 7.2, false), "F1", 7.2, pal.muted);
    }
    y += kpi_h + 12.0;

    // Especificaciones en grilla 2 columnas
    if !specs.is_empty() {
        p1.text(MARGIN, y, "ESPECIFICACIONES PRINCIPALES", "F2", 9.0, pal.primary);
        p1.hline(MARGIN, PAGE_W - MARGIN, y + 12.0, pal.border, 0.75);
        y += 16.0;
        let col_w = (CONTENT_W - 10.0) * 0.5;
        let max_specs = specs.len().min(8);
        let rows = (max_specs + 1) / 2;
        for r in 0..rows {
            for c in 0..2 {
                let idx = r * 2 + c;
                if idx >= max_specs {
                    continue;
                }
                let (lbl, val) = &specs[idx];
                let sx = MARGIN + (c as f32) * (col_w + 10.0);
                p1.text(sx, y, &truncate_to_width(&format!("{lbl}:"), 95.0, 8.2, true), "F2", 8.2, pal.muted);
                p1.text(sx + 98.0, y, &truncate_to_width(val, col_w - 100.0, 8.4, false), "F1", 8.4, pal.text);
            }
            y += 14.0;
        }
        y += 6.0;
    }

    // Descripción comercial con desborde inteligente
    let max_y_p1 = PAGE_H - 72.0;
    let mut overflow_lines: Vec<String> = Vec::new();
    if !desc.is_empty() && y + 30.0 < max_y_p1 {
        p1.text(MARGIN, y, "DESCRIPCIÓN COMERCIAL", "F2", 9.0, pal.primary);
        p1.hline(MARGIN, PAGE_W - MARGIN, y + 12.0, pal.border, 0.75);
        y += 17.0;
        let avail_lines = (((max_y_p1 - y) / 12.5).floor() as usize).max(2);
        let (_, ov) = p1.text_wrapped(MARGIN, y, CONTENT_W, &desc, "F1", 9.2, 12.5, pal.text, avail_lines);
        overflow_lines = ov;
    }

    // Calcular páginas de desborde de descripción y galería
    let mut desc_chunks: Vec<Vec<String>> = Vec::new();
    let mut idx_ov = 0;
    let lines_per_ov = 48usize;
    while idx_ov < overflow_lines.len() {
        let end = (idx_ov + lines_per_ov).min(overflow_lines.len());
        desc_chunks.push(overflow_lines[idx_ov..end].to_vec());
        idx_ov = end;
    }
    let gallery_pages_count = (gallery_imgs.len() + 5) / 6;
    let total_pages = 1 + desc_chunks.len() + gallery_pages_count;

    draw_footer(&mut p1, &pal, footer_img.as_ref(), &broker_agency, &broker_cred, legal_note, 1, total_pages);
    doc.push_page(p1.finish());

    let mut cur_page = 2usize;

    // Páginas de continuación de descripción (si existiera)
    for chunk in desc_chunks {
        let mut pc = PageCanvas::new();
        draw_watermark_if_any(&mut pc, wm_img.as_ref());
        pc.fill_rect(MARGIN, MARGIN, CONTENT_W, 38.0, pal.primary);
        pc.text(MARGIN + 12.0, MARGIN + 12.0, &truncate_to_width(&address, CONTENT_W - 165.0, 11.0, true), "F2", 11.0, pal.white);
        pc.text_right(PAGE_W - MARGIN - 12.0, MARGIN + 12.0, &truncate_to_width(&price_txt, 150.0, 10.5, true), "F2", 10.5, Rgb { r: 0.40, g: 0.82, b: 1.0 });
        let mut cy = MARGIN + 52.0;
        pc.text(MARGIN, cy, "DESCRIPCIÓN COMERCIAL (CONTINUACIÓN)", "F2", 9.0, pal.primary);
        pc.hline(MARGIN, PAGE_W - MARGIN, cy + 12.0, pal.border, 0.75);
        cy += 20.0;
        for line in chunk {
            if !line.is_empty() {
                pc.text(MARGIN, cy, &line, "F1", 9.4, pal.text);
            }
            cy += 13.0;
        }
        draw_footer(&mut pc, &pal, footer_img.as_ref(), &broker_agency, &broker_cred, legal_note, cur_page, total_pages);
        doc.push_page(pc.finish());
        cur_page += 1;
    }

    // Páginas de galería fotográfica (2 columnas x 3 filas = 6 fotos/pág.)
    for page_slice in gallery_imgs.chunks(6) {
        let mut pg = PageCanvas::new();
        draw_watermark_if_any(&mut pg, wm_img.as_ref());
        pg.fill_rect(MARGIN, MARGIN, CONTENT_W, 38.0, pal.primary);
        pg.text(MARGIN + 12.0, MARGIN + 12.0, &truncate_to_width(&format!("GALERÍA — {address}"), CONTENT_W - 165.0, 11.0, true), "F2", 11.0, pal.white);
        pg.text_right(PAGE_W - MARGIN - 12.0, MARGIN + 12.0, &truncate_to_width(&price_txt, 150.0, 10.5, true), "F2", 10.5, Rgb { r: 0.40, g: 0.82, b: 1.0 });

        let grid_top = MARGIN + 50.0;
        let cell_gap = 10.0;
        let cell_w = (CONTENT_W - cell_gap) * 0.5;
        let cell_h = 212.0;
        for (i, (iname, iw, ih)) in page_slice.iter().enumerate() {
            let col = i % 2;
            let row = i / 2;
            let cx = MARGIN + (col as f32) * (cell_w + cell_gap);
            let cy = grid_top + (row as f32) * (cell_h + cell_gap);
            pg.card(cx, cy, cell_w, cell_h, pal.surface, pal.border);
            pg.draw_image_fit(iname, *iw, *ih, cx + 4.0, cy + 4.0, cell_w - 8.0, cell_h - 8.0, false);
        }
        draw_footer(&mut pg, &pal, footer_img.as_ref(), &broker_agency, &broker_cred, legal_note, cur_page, total_pages);
        doc.push_page(pg.finish());
        cur_page += 1;
    }

    let bytes = doc.build_bytes();
    let exports_dir = st.root.join("exportaciones");
    let _ = fs::create_dir_all(&exports_dir);
    let safe_addr = sanitize_pdf_filename(&address, "Propiedad");
    let filename = format!("Ficha_Comercial_{safe_addr}.pdf");
    let path = exports_dir.join(&filename);
    fs::write(&path, &bytes).map_err(|e| format!("No se pudo guardar el PDF comercial: {e}"))?;

    Ok(PdfExportResult {
        path,
        filename,
        pages: total_pages,
        size_bytes: bytes.len(),
        kpis: kpis.to_vec(),
        redacted_leaks,
    })
}

struct VisitRow {
    from: String,
    to: String,
    source: String,
    days: i64,
    count: i64,
    delta: Option<i64>,
}

struct ChannelRow {
    label: String,
    short_label: String,
    lm: i64,
    pa: i64,
    total: i64,
    pct: f64,
}

struct MonthlyRow {
    month: String,
    inquiries: i64,
    showings: i64,
}

fn days_between_iso(from: &str, to: &str) -> i64 {
    let a = NaiveDate::parse_from_str(from.trim(), "%Y-%m-%d").ok();
    let b = NaiveDate::parse_from_str(to.trim(), "%Y-%m-%d").ok();
    match (a, b) {
        (Some(d1), Some(d2)) => (d2 - d1).num_days().max(0),
        _ => 0,
    }
}

fn draw_grouped_bar_chart(
    canvas: &mut PageCanvas,
    pal: &Palette,
    x: f32,
    y_top: f32,
    w: f32,
    h: f32,
    title: &str,
    rows: &[MonthlyRow],
) {
    canvas.card(x, y_top, w, h, pal.white, pal.border);
    canvas.text_center(x + w * 0.5, y_top + 10.0, title, "F2", 9.5, pal.text);

    // Leyenda
    let leg_y = y_top + 25.0;
    canvas.fill_rect(x + w * 0.5 - 88.0, leg_y + 1.0, 9.0, 9.0, pal.secondary);
    canvas.text(x + w * 0.5 - 75.0, leg_y, "Consultas", "F1", 8.0, pal.text);
    canvas.fill_rect(x + w * 0.5 + 10.0, leg_y + 1.0, 9.0, 9.0, pal.danger);
    canvas.text(x + w * 0.5 + 23.0, leg_y, "Muestras", "F1", 8.0, pal.text);

    let plot_x = x + 36.0;
    let plot_w = w - 52.0;
    let plot_top = y_top + 44.0;
    let plot_h = h - 72.0;
    let base_y = plot_top + plot_h;
    canvas.hline(plot_x, plot_x + plot_w, base_y, pal.border, 0.9);

    if rows.is_empty() {
        canvas.text_center(x + w * 0.5, plot_top + plot_h * 0.45, "Sin datos mensuales registrados", "F3", 9.0, pal.muted);
        return;
    }

    let max_val = rows
        .iter()
        .flat_map(|r| [r.inquiries, r.showings])
        .max()
        .unwrap_or(1)
        .max(1) as f32;

    // Líneas guía horizontales
    for step in 1..=4 {
        let gy = base_y - (plot_h * (step as f32) / 4.0);
        canvas.hline(plot_x, plot_x + plot_w, gy, Rgb { r: 0.92, g: 0.92, b: 0.94 }, 0.5);
        let gv = ((max_val * (step as f32) / 4.0).round() as i64).to_string();
        canvas.text_right(plot_x - 5.0, gy - 4.0, &gv, "F1", 7.0, pal.muted);
    }

    let slice = &rows[rows.len().saturating_sub(12)..];
    let slot_w = plot_w / (slice.len() as f32);
    let bar_w = (slot_w * 0.34).clamp(6.0, 22.0);
    for (i, r) in slice.iter().enumerate() {
        let cx = plot_x + (i as f32) * slot_w + slot_w * 0.5;
        let h_inq = ((r.inquiries.max(0) as f32) / max_val) * plot_h;
        let h_sho = ((r.showings.max(0) as f32) / max_val) * plot_h;
        if h_inq > 0.5 {
            canvas.fill_rect(cx - bar_w - 1.5, base_y - h_inq, bar_w, h_inq, pal.secondary);
            canvas.text_center(cx - bar_w * 0.5 - 1.5, base_y - h_inq - 10.0, &r.inquiries.to_string(), "F2", 7.0, pal.secondary);
        }
        if h_sho > 0.5 {
            canvas.fill_rect(cx + 1.5, base_y - h_sho, bar_w, h_sho, pal.danger);
            canvas.text_center(cx + bar_w * 0.5 + 1.5, base_y - h_sho - 10.0, &r.showings.to_string(), "F2", 7.0, pal.danger);
        }
        canvas.text_center(cx, base_y + 6.0, &truncate_to_width(&r.month, slot_w - 2.0, 7.2, false), "F1", 7.2, pal.muted);
    }
}

fn draw_channel_pct_chart(
    canvas: &mut PageCanvas,
    pal: &Palette,
    x: f32,
    y_top: f32,
    w: f32,
    h: f32,
    title: &str,
    rows: &[ChannelRow],
) {
    canvas.card(x, y_top, w, h, pal.white, pal.border);
    canvas.text_center(x + w * 0.5, y_top + 10.0, title, "F2", 9.5, pal.text);

    let plot_x = x + 36.0;
    let plot_w = w - 52.0;
    let plot_top = y_top + 32.0;
    let plot_h = h - 60.0;
    let base_y = plot_top + plot_h;
    canvas.hline(plot_x, plot_x + plot_w, base_y, pal.border, 0.9);

    for step in [25, 50, 75, 100] {
        let gy = base_y - (plot_h * (step as f32) / 100.0);
        canvas.hline(plot_x, plot_x + plot_w, gy, Rgb { r: 0.92, g: 0.92, b: 0.94 }, 0.5);
        canvas.text_right(plot_x - 5.0, gy - 4.0, &format!("{step}%"), "F1", 7.0, pal.muted);
    }

    if rows.is_empty() {
        return;
    }
    let slot_w = plot_w / (rows.len() as f32);
    let bar_w = (slot_w * 0.54).clamp(12.0, 38.0);
    for (i, r) in rows.iter().enumerate() {
        let cx = plot_x + (i as f32) * slot_w + slot_w * 0.5;
        let pct_clamped = (r.pct as f32).clamp(0.0, 100.0);
        let bh = (pct_clamped / 100.0) * plot_h;
        if bh > 0.5 {
            canvas.fill_rect(cx - bar_w * 0.5, base_y - bh, bar_w, bh, pal.accent);
        }
        canvas.text_center(cx, (base_y - bh - 10.0).max(plot_top - 4.0), &format!("{}%", r.pct.round() as i64), "F2", 7.2, pal.text);
        canvas.text_center(cx, base_y + 6.0, &r.short_label, "F1", 7.0, pal.muted);
    }
}

/// Genera el **PDF Exposición de Seguimiento (propietarios)** binario (`application/pdf`, 2 páginas).
pub fn export_exposure_pdf(
    st: &WorkspaceStorage,
    _cfg: &HadronConfig,
    code: &str,
) -> Result<PdfExportResult, String> {
    let db = st.load_database()?;
    let prop = find_property_by_code(&db, code)
        .ok_or_else(|| format!("No se encontró la propiedad '{code}'."))?;

    let (tpl_dir, theme) = ensure_and_load_brand_theme(&st.root);
    let pal = Palette::from_theme(&theme);
    let mut doc = PdfDoc::new(theme.watermark_opacity);

    let footer_img = if theme.use_footer_png {
        doc.add_image_from_file(&tpl_dir.join("pie_institucional.png"), 1600, 260, (255, 255, 255), 88)
    } else {
        None
    };
    let wm_img = if theme.use_watermark_png {
        doc.add_image_from_file(&tpl_dir.join("marca_agua.png"), 900, 900, (255, 255, 255), 82)
    } else {
        None
    };

    let tracking = prop.get("tracking").cloned().unwrap_or_else(|| serde_json::json!({}));
    let address = {
        let a = str_field(prop, "address").trim().to_string();
        if a.is_empty() { "Propiedad".to_string() } else { a }
    };
    let prop_code = str_field(prop, "code");
    let today = Local::now().format("%d/%m/%Y").to_string();
    let market_status = {
        let s = nested_str(prop, "tracking", "marketStatus");
        if s.trim().is_empty() { "Activa".to_string() } else { s }
    };

    // 1) Visit periods
    let mut raw_vps = tracking
        .get("visitPeriods")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    raw_vps.sort_by(|a, b| {
        let fa = str_field(a, "from");
        let fb = str_field(b, "from");
        fa.cmp(&fb)
    });
    let mut vps: Vec<VisitRow> = Vec::new();
    let mut prev_cnt: Option<i64> = None;
    for vp in &raw_vps {
        let from = str_field(vp, "from");
        let to = str_field(vp, "to");
        let source = {
            let s = str_field(vp, "source");
            if s.trim().is_empty() { "General".to_string() } else { s }
        };
        let days = days_between_iso(&from, &to);
        let count = num_field(vp, "count").round() as i64;
        let delta = prev_cnt.map(|p| count - p);
        prev_cnt = Some(count);
        vps.push(VisitRow { from, to, source, days, count, delta });
    }
    let mut total_days: i64 = vps.iter().map(|v| v.days).sum();
    if total_days == 0 {
        let start_d = str_field(&tracking, "startDate");
        if !start_d.is_empty() {
            let now_iso = Local::now().format("%Y-%m-%d").to_string();
            total_days = days_between_iso(&start_d, &now_iso).max(1);
        }
    }
    let total_visits: i64 = vps.iter().map(|v| v.count).sum();
    let clicks_day = if total_days > 0 { (total_visits as f64) / (total_days as f64) } else { 0.0 };

    // 2) Channels
    const CH_DEFS: [(&str, &str, &str); 7] = [
        ("red_coincidencias", "Coincidencias en la Red Inmobiliaria.", "Red Coinc."),
        ("red_agentes", "Consultas de la Red de Colegas.", "Red Agentes"),
        ("otras_inmob", "Consultas de otras inmobiliarias.", "Otras Inmob."),
        ("redes_email", "E-mail, newsletter y redes sociales.", "Redes/Email"),
        ("web", "Consultas de la Web.", "Web"),
        ("cartel", "Consultas por cartel.", "Cartel"),
        ("propios", "Clientes propios.", "Propios"),
    ];
    let ch_map = tracking.get("channels");
    let mut tot_lm: i64 = 0;
    let mut tot_pa: i64 = 0;
    let mut ch_rows: Vec<ChannelRow> = Vec::new();
    for (k, lbl, short_lbl) in CH_DEFS {
        let node = ch_map.and_then(|m| m.get(k));
        let lm = node.map(|n| num_field(n, "lastMonth").round() as i64).unwrap_or(0);
        let pa = node.map(|n| num_field(n, "prevAccum").round() as i64).unwrap_or(0);
        tot_lm += lm;
        tot_pa += pa;
        ch_rows.push(ChannelRow {
            label: lbl.to_string(),
            short_label: short_lbl.to_string(),
            lm,
            pa,
            total: lm + pa,
            pct: 0.0,
        });
    }
    let total_inq = tot_lm + tot_pa;
    for r in &mut ch_rows {
        r.pct = if total_inq > 0 { ((r.total as f64) / (total_inq as f64)) * 100.0 } else { 0.0 };
    }

    // 3) Monthly & conversion
    let monthly: Vec<MonthlyRow> = tracking
        .get("monthly")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .map(|m| MonthlyRow {
                    month: str_field(m, "month"),
                    inquiries: num_field(m, "inquiries").round() as i64,
                    showings: num_field(m, "showings").round() as i64,
                })
                .collect()
        })
        .unwrap_or_default();
    let total_showings: i64 = monthly.iter().map(|m| m.showings).sum();
    let app_p = num_field(&tracking, "appraisedPrice");
    let pub_p = num_field(&tracking, "publishedPrice");
    let excedido = if app_p > 0.0 && pub_p > 0.0 {
        ((pub_p - app_p) / app_p) * 100.0
    } else {
        0.0
    };
    let conv_vis_inq = if total_visits > 0 {
        ((total_inq as f64) / (total_visits as f64)) * 100.0
    } else {
        0.0
    };
    let conv_inq_show = if total_inq > 0 {
        ((total_showings as f64) / (total_inq as f64)) * 100.0
    } else {
        0.0
    };

    let kpis = vec![
        KpiCard {
            label: "DÍAS EN MERCADO".to_string(),
            value: total_days.to_string(),
            sub: market_status.clone(),
        },
        KpiCard {
            label: "VISITAS WEB".to_string(),
            value: format_thousands(total_visits),
            sub: format!("{clicks_day:.2} clics / día"),
        },
        KpiCard {
            label: "CONSULTAS TOTALES".to_string(),
            value: total_inq.to_string(),
            sub: format!("{conv_vis_inq:.2}% conv."),
        },
        KpiCard {
            label: "MUESTRAS REALIZADAS".to_string(),
            value: total_showings.to_string(),
            sub: format!("{conv_inq_show:.1}% de consultas"),
        },
    ];

    // ================= PÁGINA 1 =================
    let mut p1 = PageCanvas::new();
    draw_watermark_if_any(&mut p1, wm_img.as_ref());
    let mut y = MARGIN;

    p1.fill_rect(MARGIN, y, CONTENT_W, 56.0, pal.primary);
    p1.text(MARGIN + 14.0, y + 10.0, "HADRON CRM · INFORME DE EXPOSICIÓN COMERCIAL", "F2", 8.0, Rgb { r: 0.40, g: 0.82, b: 1.0 });
    p1.text(
        MARGIN + 14.0,
        y + 24.0,
        &truncate_to_width(&format!("{address} — {prop_code}"), CONTENT_W - 170.0, 14.0, true),
        "F2",
        14.0,
        pal.white,
    );
    p1.text_right(PAGE_W - MARGIN - 14.0, y + 14.0, &format!("Emisión: {today}"), "F1", 8.5, Rgb { r: 0.85, g: 0.85, b: 0.88 });
    p1.text_right(PAGE_W - MARGIN - 14.0, y + 30.0, &format!("Estatus: {market_status}"), "F2", 9.0, Rgb { r: 0.19, g: 0.82, b: 0.35 });
    y += 66.0;

    // 4 KPI Cards
    let gap = 8.0;
    let kpi_w = (CONTENT_W - gap * 3.0) / 4.0;
    let kpi_colors = [pal.text, pal.accent, pal.secondary, pal.danger];
    for (idx, kpi) in kpis.iter().enumerate() {
        let kx = MARGIN + (idx as f32) * (kpi_w + gap);
        p1.card(kx, y, kpi_w, 54.0, pal.white, pal.border);
        p1.text(kx + 8.0, y + 7.0, &kpi.label, "F2", 7.0, pal.muted);
        p1.text(kx + 8.0, y + 19.0, &kpi.value, "F2", 15.0, kpi_colors[idx]);
        p1.text(kx + 8.0, y + 38.0, &truncate_to_width(&kpi.sub, kpi_w - 14.0, 7.2, false), "F1", 7.2, pal.muted);
    }
    y += 64.0;

    // Tabla 1: Ficha del inmueble y comercialización
    p1.fill_rect(MARGIN, y, CONTENT_W, 18.0, pal.primary);
    p1.text(MARGIN + 8.0, y + 4.5, "1. FICHA DEL INMUEBLE Y COMERCIALIZACIÓN", "F2", 8.8, pal.white);
    y += 18.0;
    let owner = {
        let o = str_field(&tracking, "owner");
        if o.trim().is_empty() { "Sin especificar".to_string() } else { o }
    };
    let ptype = {
        let t = str_field(prop, "propertyType");
        if t.is_empty() { "Casa".to_string() } else { t }
    };
    let op = {
        let o = str_field(prop, "operationType");
        if o.is_empty() { "Venta".to_string() } else { o }
    };
    let auth_line = format!(
        "{} · {}",
        if str_field(&tracking, "authSigned").is_empty() { "SI".to_string() } else { str_field(&tracking, "authSigned") },
        if str_field(&tracking, "authType").is_empty() { "Exclusiva".to_string() } else { str_field(&tracking, "authType") }
    );
    let sign_placed = if str_field(&tracking, "signPlaced").is_empty() { "SI".to_string() } else { str_field(&tracking, "signPlaced") };
    let dates_line = format!(
        "{} al {}",
        if str_field(&tracking, "startDate").is_empty() { "—".to_string() } else { str_field(&tracking, "startDate") },
        if str_field(&tracking, "endDate").is_empty() { "—".to_string() } else { str_field(&tracking, "endDate") }
    );
    let price_line = format!(
        "{} / {} ({:+.1}%)",
        if app_p > 0.0 { format_thousands(app_p.round() as i64) } else { "—".to_string() },
        if pub_p > 0.0 { format_thousands(pub_p.round() as i64) } else { format_price_summary(prop) },
        excedido
    );
    let ficha_rows = [
        ("Propietario", owner, "Tipología / Op.", format!("{ptype} · {op}")),
        ("Dirección", address.clone(), "Localidad", { let l = str_field(prop, "location"); if l.is_empty() { "—".to_string() } else { l } }),
        ("Autorización", auth_line, "Cartel colocado", sign_placed),
        ("Inicio / Fin", dates_line, "Tasado / Pub.", price_line),
    ];
    let half_w = CONTENT_W * 0.5;
    for (i, (k1, v1, k2, v2)) in ficha_rows.iter().enumerate() {
        let bg = if i % 2 == 0 { pal.white } else { pal.surface };
        p1.fill_rect(MARGIN, y, CONTENT_W, 17.0, bg);
        p1.stroke_rect(MARGIN, y, CONTENT_W, 17.0, pal.border, 0.45);
        p1.text(MARGIN + 6.0, y + 4.5, k1, "F2", 7.8, pal.muted);
        p1.text(MARGIN + 82.0, y + 4.5, &truncate_to_width(v1, half_w - 88.0, 8.0, true), "F2", 8.0, pal.text);
        p1.text(MARGIN + half_w + 6.0, y + 4.5, k2, "F2", 7.8, pal.muted);
        p1.text(MARGIN + half_w + 82.0, y + 4.5, &truncate_to_width(v2, half_w - 88.0, 8.0, false), "F1", 8.0, pal.text);
        y += 17.0;
    }
    for (lbl, val) in [
        ("Superficies", str_field(prop, "surfaces")),
        ("Servicios", str_field(prop, "services")),
    ] {
        p1.fill_rect(MARGIN, y, CONTENT_W, 17.0, pal.white);
        p1.stroke_rect(MARGIN, y, CONTENT_W, 17.0, pal.border, 0.45);
        p1.text(MARGIN + 6.0, y + 4.5, lbl, "F2", 7.8, pal.muted);
        let txt = if val.trim().is_empty() { "—".to_string() } else { val.replace('\n', " · ") };
        p1.text(MARGIN + 82.0, y + 4.5, &truncate_to_width(&txt, CONTENT_W - 88.0, 7.9, false), "F1", 7.9, pal.text);
        y += 17.0;
    }
    y += 10.0;

    // Tabla 2: Control cronológico de visitas web
    p1.fill_rect(MARGIN, y, CONTENT_W, 18.0, pal.primary);
    p1.text(MARGIN + 8.0, y + 4.5, "2. CONTROL CRONOLÓGICO DE VISITAS WEB", "F2", 8.8, pal.white);
    y += 18.0;
    p1.fill_rect(MARGIN, y, CONTENT_W, 16.0, pal.surface);
    p1.stroke_rect(MARGIN, y, CONTENT_W, 16.0, pal.border, 0.45);
    p1.text(MARGIN + 6.0, y + 4.0, "Desde", "F2", 7.6, pal.text);
    p1.text(MARGIN + 82.0, y + 4.0, "Hasta", "F2", 7.6, pal.text);
    p1.text(MARGIN + 158.0, y + 4.0, "Origen", "F2", 7.6, pal.text);
    p1.text_right(MARGIN + 365.0, y + 4.0, "Días", "F2", 7.6, pal.text);
    p1.text_right(MARGIN + 445.0, y + 4.0, "Visitas", "F2", 7.6, pal.text);
    p1.text_right(PAGE_W - MARGIN - 6.0, y + 4.0, "Variación", "F2", 7.6, pal.text);
    y += 16.0;

    if vps.is_empty() {
        p1.fill_rect(MARGIN, y, CONTENT_W, 17.0, pal.white);
        p1.stroke_rect(MARGIN, y, CONTENT_W, 17.0, pal.border, 0.45);
        p1.text_center(PAGE_W * 0.5, y + 4.5, "Sin períodos registrados", "F3", 8.0, pal.muted);
        y += 17.0;
    } else {
        for (i, vp) in vps.iter().take(10).enumerate() {
            let bg = if i % 2 == 0 { pal.white } else { pal.surface };
            p1.fill_rect(MARGIN, y, CONTENT_W, 15.5, bg);
            p1.stroke_rect(MARGIN, y, CONTENT_W, 15.5, pal.border, 0.4);
            p1.text(MARGIN + 6.0, y + 3.8, &vp.from, "F1", 7.6, pal.text);
            p1.text(MARGIN + 82.0, y + 3.8, &vp.to, "F1", 7.6, pal.text);
            p1.text(MARGIN + 158.0, y + 3.8, &truncate_to_width(&vp.source, 145.0, 7.6, false), "F1", 7.6, pal.text);
            p1.text_right(MARGIN + 365.0, y + 3.8, &vp.days.to_string(), "F1", 7.6, pal.text);
            p1.text_right(MARGIN + 445.0, y + 3.8, &format_thousands(vp.count), "F2", 7.6, pal.text);
            let d_txt = match vp.delta {
                Some(d) if d > 0 => format!("+{d}"),
                Some(d) => d.to_string(),
                None => "—".to_string(),
            };
            p1.text_right(PAGE_W - MARGIN - 6.0, y + 3.8, &d_txt, "F1", 7.6, pal.muted);
            y += 15.5;
        }
    }
    p1.fill_rect(MARGIN, y, CONTENT_W, 17.0, pal.surface);
    p1.stroke_rect(MARGIN, y, CONTENT_W, 17.0, pal.border, 0.6);
    p1.text(MARGIN + 6.0, y + 4.5, "TOTAL GENERAL DE VISITAS WEB", "F2", 7.8, pal.text);
    p1.text_right(MARGIN + 365.0, y + 4.5, &total_days.to_string(), "F2", 7.8, pal.text);
    p1.text_right(MARGIN + 445.0, y + 4.5, &format_thousands(total_visits), "F2", 7.8, pal.text);
    p1.text_right(PAGE_W - MARGIN - 6.0, y + 4.5, &format!("{clicks_day:.2} / día"), "F2", 7.8, pal.accent);
    y += 26.0;

    // Tabla 3: Distribución de consultas por canal
    p1.fill_rect(MARGIN, y, CONTENT_W, 18.0, pal.primary);
    p1.text(MARGIN + 8.0, y + 4.5, "3. DISTRIBUCIÓN DE CONSULTAS POR CANAL", "F2", 8.8, pal.white);
    y += 18.0;
    p1.fill_rect(MARGIN, y, CONTENT_W, 16.0, pal.surface);
    p1.stroke_rect(MARGIN, y, CONTENT_W, 16.0, pal.border, 0.45);
    p1.text(MARGIN + 6.0, y + 4.0, "Medio / Canal", "F2", 7.6, pal.text);
    p1.text_right(MARGIN + 335.0, y + 4.0, "Últ. mes", "F2", 7.6, pal.text);
    p1.text_right(MARGIN + 405.0, y + 4.0, "Acum. ant.", "F2", 7.6, pal.text);
    p1.text_right(MARGIN + 465.0, y + 4.0, "Total", "F2", 7.6, pal.text);
    p1.text_right(PAGE_W - MARGIN - 6.0, y + 4.0, "%", "F2", 7.6, pal.text);
    y += 16.0;
    for (i, ch) in ch_rows.iter().enumerate() {
        let bg = if i % 2 == 0 { pal.white } else { pal.surface };
        p1.fill_rect(MARGIN, y, CONTENT_W, 15.5, bg);
        p1.stroke_rect(MARGIN, y, CONTENT_W, 15.5, pal.border, 0.4);
        p1.text(MARGIN + 6.0, y + 3.8, &truncate_to_width(&ch.label, 270.0, 7.6, false), "F1", 7.6, pal.text);
        p1.text_right(MARGIN + 335.0, y + 3.8, &ch.lm.to_string(), "F1", 7.6, pal.text);
        p1.text_right(MARGIN + 405.0, y + 3.8, &ch.pa.to_string(), "F1", 7.6, pal.text);
        p1.text_right(MARGIN + 465.0, y + 3.8, &ch.total.to_string(), "F2", 7.6, pal.text);
        p1.text_right(PAGE_W - MARGIN - 6.0, y + 3.8, &format!("{}%", ch.pct.round() as i64), "F1", 7.6, pal.muted);
        y += 15.5;
    }
    p1.fill_rect(MARGIN, y, CONTENT_W, 17.0, pal.surface);
    p1.stroke_rect(MARGIN, y, CONTENT_W, 17.0, pal.border, 0.6);
    p1.text(MARGIN + 6.0, y + 4.5, "TOTAL CONSULTAS RECIBIDAS", "F2", 7.8, pal.text);
    p1.text_right(MARGIN + 335.0, y + 4.5, &tot_lm.to_string(), "F2", 7.8, pal.text);
    p1.text_right(MARGIN + 405.0, y + 4.5, &tot_pa.to_string(), "F2", 7.8, pal.text);
    p1.text_right(MARGIN + 465.0, y + 4.5, &total_inq.to_string(), "F2", 7.8, pal.text);
    p1.text_right(PAGE_W - MARGIN - 6.0, y + 4.5, "100%", "F2", 7.8, pal.text);

    let url_footer = {
        let u = str_field(prop, "url");
        if u.trim().is_empty() { "HADRON CRM — Informe de Exposición".to_string() } else { format!("Ficha web: {u}") }
    };
    draw_footer(&mut p1, &pal, footer_img.as_ref(), &url_footer, "", "", 1, 2);
    doc.push_page(p1.finish());

    // ================= PÁGINA 2 =================
    let mut p2 = PageCanvas::new();
    draw_watermark_if_any(&mut p2, wm_img.as_ref());
    let mut y2 = MARGIN;

    p2.fill_rect(MARGIN, y2, CONTENT_W, 42.0, pal.primary);
    p2.text(
        MARGIN + 14.0,
        y2 + 13.0,
        &truncate_to_width(&format!("GRÁFICAS DE EVOLUCIÓN Y ANÁLISIS — {prop_code}"), CONTENT_W - 180.0, 12.0, true),
        "F2",
        12.0,
        pal.white,
    );
    p2.text_right(
        PAGE_W - MARGIN - 14.0,
        y2 + 14.0,
        &truncate_to_width(&address, 165.0, 9.0, false),
        "F1",
        9.0,
        Rgb { r: 0.40, g: 0.82, b: 1.0 },
    );
    y2 += 54.0;

    // Gráfico vectorial 1: Control mensual de consultas y muestras
    draw_grouped_bar_chart(
        &mut p2,
        &pal,
        MARGIN,
        y2,
        CONTENT_W,
        220.0,
        "CONTROL MENSUAL DE CONSULTAS Y MUESTRAS",
        &monthly,
    );
    y2 += 232.0;

    // Gráfico vectorial 2: Distribución porcentual de consultas por canal
    draw_channel_pct_chart(
        &mut p2,
        &pal,
        MARGIN,
        y2,
        CONTENT_W,
        205.0,
        "DISTRIBUCIÓN PORCENTUAL DE CONSULTAS POR CANAL (%)",
        &ch_rows,
    );
    y2 += 218.0;

    // Tarjeta de Análisis de Mercado y Conversión
    let card_h = 205.0;
    p2.card(MARGIN, y2, CONTENT_W, card_h, pal.white, pal.border);
    p2.text(MARGIN + 14.0, y2 + 12.0, "ANÁLISIS DE MERCADO INMOBILIARIO Y CONVERSIÓN", "F2", 9.5, pal.primary);
    p2.hline(MARGIN + 14.0, PAGE_W - MARGIN - 14.0, y2 + 26.0, pal.border, 0.7);

    let col3 = (CONTENT_W - 28.0) / 3.0;
    let rates = [
        ("Tasa Visitas -> Consultas", format!("{conv_vis_inq:.2}%"), pal.accent),
        ("Tasa Consultas -> Muestras", format!("{conv_inq_show:.1}%"), pal.secondary),
        ("Desvío Publicado vs. Tasado", format!("{excedido:+.1}%"), pal.text),
    ];
    for (i, (lbl, val, col)) in rates.iter().enumerate() {
        let rx = MARGIN + 14.0 + (i as f32) * col3;
        p2.text(rx, y2 + 34.0, lbl, "F1", 8.0, pal.muted);
        p2.text(rx, y2 + 46.0, val, "F2", 14.5, *col);
    }

    p2.text(MARGIN + 14.0, y2 + 76.0, "Observaciones de tasación y estrategia comercial:", "F2", 8.5, pal.text);
    let val_notes = {
        let vn = str_field(prop, "valuationNotes");
        if vn.trim().is_empty() {
            "Sin observaciones adicionales cargadas. Se recomienda revisar el posicionamiento de precio frente a comparables activos si la conversión de visitas a consultas se mantiene por debajo del 2%.".to_string()
        } else {
            vn
        }
    };
    let _ = p2.text_wrapped(
        MARGIN + 14.0,
        y2 + 92.0,
        CONTENT_W - 28.0,
        &val_notes,
        "F1",
        8.8,
        12.5,
        pal.text,
        8,
    );

    draw_footer(
        &mut p2,
        &pal,
        footer_img.as_ref(),
        &format!("Generado por HADRON CRM v{APP_VERSION}"),
        "",
        "",
        2,
        2,
    );
    doc.push_page(p2.finish());

    let bytes = doc.build_bytes();
    let exports_dir = st.root.join("exportaciones");
    let _ = fs::create_dir_all(&exports_dir);
    let safe_addr = sanitize_pdf_filename(&address, "Propiedad");
    let filename = format!("Exposicion_Seguimiento_{safe_addr}.pdf");
    let path = exports_dir.join(&filename);
    fs::write(&path, &bytes).map_err(|e| format!("No se pudo guardar el PDF de exposición: {e}"))?;

    Ok(PdfExportResult {
        path,
        filename,
        pages: 2,
        size_bytes: bytes.len(),
        kpis,
        redacted_leaks: 0,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn dynamic_kpis_land_never_shows_bedrooms_or_baths() {
        let prop = json!({
            "propertyType": "Terreno",
            "operationType": "Venta",
            "location": "Funes, Santa Fe",
            "surfaces": "Sup. Total: 600 m2",
            "features": "Medidas: 15x40m",
            "services": "Agua corriente, Gas natural, Luz eléctrica",
            "aptCredit": true
        });
        let kpis = compute_dynamic_kpis(&prop);
        for k in &kpis {
            let l = k.label.to_lowercase();
            assert!(!l.contains("dormitorio"), "Terreno no debe mostrar dormitorios");
            assert!(!l.contains("baño"), "Terreno no debe mostrar baños");
            assert!(!l.contains("cochera"), "Terreno no debe mostrar cochera");
        }
        assert_eq!(kpis[0].label, "SUP. TOTAL");
        assert!(kpis[0].value.contains("600"));
    }

    #[test]
    fn dynamic_kpis_apartment_rent_prioritizes_expenses() {
        let prop = json!({
            "propertyType": "Departamento",
            "operationType": "Alquiler",
            "surfaces": "Sup. Total: 68 m2",
            "features": "Dormitorios: 2\nBaños: 1",
            "expenses": "$ 85.000"
        });
        let kpis = compute_dynamic_kpis(&prop);
        assert_eq!(kpis[1].label, "DORMITORIOS");
        assert_eq!(kpis[2].label, "BAÑOS");
        assert_eq!(kpis[3].label, "EXPENSAS");
        assert_eq!(kpis[3].value, "$ 85.000");
    }

    #[test]
    fn dynamic_kpis_house_sale_shows_garage_when_present() {
        let prop = json!({
            "propertyType": "Casa",
            "operationType": "Venta",
            "surfaces": "Sup. Total: 220 m2 · Sup. Cubierta: 165 m2",
            "features": "Dormitorios: 3\nBaños: 2\nCochera: Doble",
            "aptCredit": false
        });
        let kpis = compute_dynamic_kpis(&prop);
        assert_eq!(kpis[3].label, "COCHERA");
        assert_eq!(kpis[3].value, "Doble");
    }

    #[test]
    fn brand_theme_partial_json_uses_defaults() {
        let partial = r#"{"primary_hex":"#002244","watermark_opacity":0.12}"#;
        let theme: BrandTheme = serde_json::from_str(partial).expect("parse partial BrandTheme");
        assert_eq!(theme.primary_hex, "#002244");
        assert_eq!(theme.accent_hex, "#0A84FF");
        assert!(theme.use_header_png);
    }

    #[test]
    fn pdf_builder_emits_valid_pdf_14_binary() {
        let mut doc = PdfDoc::new(0.08);
        let mut pg = PageCanvas::new();
        let pal = Palette::from_theme(&BrandTheme::default());
        pg.fill_rect(MARGIN, MARGIN, CONTENT_W, 40.0, pal.primary);
        pg.text(MARGIN + 10.0, MARGIN + 12.0, "Prueba Español: áéíóú ñÑ U$D 120.000", "F2", 12.0, pal.white);
        doc.push_page(pg.finish());
        let bytes = doc.build_bytes();
        assert!(bytes.starts_with(b"%PDF-1.4\n"));
        let tail = String::from_utf8_lossy(&bytes[bytes.len().saturating_sub(64)..]);
        assert!(tail.contains("startxref"));
        assert!(tail.contains("%%EOF"));
    }
}
