//! Motor de generación de archivos PDF binarios reales (`application/pdf`, PDF 1.4)
//! para exportación multiplataforma (Windows, macOS, Linux y Android).
//!
//! Soporta exactamente los **2 formatos oficiales**:
//! 1. **PDF Comercial / Compartido (`commercial`)**: ficha editorial propia (paleta marino,
//!    esmeralda y ámbar con transparencias, degradados y sombras sutiles), foto principal
//!    a ancho completo, 4 KPIs dinámicos según tipología, especificaciones deduplicadas,
//!    mapa visual debajo de especificaciones, servicios en chips, descripción con Markdown
//!    (negritas, cursivas, viñetas y líneas `---`) y galería adaptativa centrada.
//! 2. **PDF Exposición de Seguimiento (`exposure`)**: informe de 2 páginas para propietarios
//!    con miniatura circular de portada, jerarquía visual clara, control cronológico,
//!    distribución por canal con íconos vectoriales minimalistas y gráficas con degradados.

use crate::backups::decode_base64;
use crate::security::sanitize_commercial_field;
use crate::storage::{HadronConfig, WorkspaceStorage};
use chrono::{Local, NaiveDate};
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView, RgbImage};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use std::fmt::Write as FmtWrite;
use std::fs;
use std::path::{Path, PathBuf};

const PAGE_W: f32 = 595.28;
const PAGE_H: f32 = 841.89;
const MARGIN: f32 = 34.0;
const CONTENT_W: f32 = PAGE_W - (MARGIN * 2.0);
const BEZIER_K: f32 = 0.55228475;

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

    fn mix(self, other: Rgb, t: f32) -> Rgb {
        let k = t.clamp(0.0, 1.0);
        Rgb {
            r: self.r * (1.0 - k) + other.r * k,
            g: self.g * (1.0 - k) + other.g * k,
            b: self.b * (1.0 - k) + other.b * k,
        }
    }

    fn darken(self, amount: f32) -> Rgb {
        self.mix(Rgb { r: 0.04, g: 0.07, b: 0.12 }, amount)
    }

    fn lighten(self, amount: f32) -> Rgb {
        self.mix(Rgb { r: 1.0, g: 1.0, b: 1.0 }, amount)
    }
}

fn default_primary_hex() -> String {
    "#0F2438".to_string()
}
fn default_accent_hex() -> String {
    "#1E6FA8".to_string()
}
fn default_secondary_hex() -> String {
    "#0E8A5F".to_string()
}
fn default_danger_hex() -> String {
    "#D64550".to_string()
}
fn default_surface_hex() -> String {
    "#F6F8FB".to_string()
}
fn default_text_hex() -> String {
    "#182230".to_string()
}
fn default_muted_hex() -> String {
    "#5E6B7B".to_string()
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
        }
    }
}

/// Paleta editorial propia basada en teoría de color arquitectónica:
/// - Azul marino profundo (`primary` / `primary_hi`) para autoridad y estructura.
/// - Verde esmeralda (`emerald` / `emerald_bright`) para valores/precios y métricas positivas.
/// - Ámbar cálido (`gold`) como acento editorial complementario.
/// - Superficies marfil-pizarra muy suaves con sombras translúcidas (`ExtGState`).
struct Palette {
    primary: Rgb,
    primary_hi: Rgb,
    accent: Rgb,
    accent_soft: Rgb,
    accent_on_dark: Rgb,
    emerald: Rgb,
    emerald_bright: Rgb,
    emerald_soft: Rgb,
    gold: Rgb,
    danger: Rgb,
    surface: Rgb,
    text: Rgb,
    muted: Rgb,
    border: Rgb,
    grid: Rgb,
    shadow: Rgb,
    white: Rgb,
}

impl Palette {
    fn editorial() -> Self {
        let primary = Rgb::from_hex("#0F2438", Rgb { r: 0.06, g: 0.14, b: 0.22 });
        let primary_hi = Rgb::from_hex("#1D4366", Rgb { r: 0.11, g: 0.26, b: 0.40 });
        let accent = Rgb::from_hex("#1D6FA5", Rgb { r: 0.11, g: 0.44, b: 0.65 });
        let emerald = Rgb::from_hex("#0D8A5E", Rgb { r: 0.05, g: 0.54, b: 0.37 });
        let emerald_bright = Rgb::from_hex("#34D399", Rgb { r: 0.20, g: 0.83, b: 0.60 });
        let gold = Rgb::from_hex("#D48A1F", Rgb { r: 0.83, g: 0.54, b: 0.12 });
        let danger = Rgb::from_hex("#D64550", Rgb { r: 0.84, g: 0.27, b: 0.31 });

        Self {
            primary,
            primary_hi,
            accent,
            accent_soft: accent.lighten(0.90),
            accent_on_dark: Rgb::from_hex("#7DD3FC", Rgb { r: 0.49, g: 0.83, b: 0.99 }),
            emerald,
            emerald_bright,
            emerald_soft: emerald.lighten(0.89),
            gold,
            danger,
            surface: Rgb::from_hex("#F6F8FB", Rgb { r: 0.96, g: 0.97, b: 0.98 }),
            text: Rgb::from_hex("#182230", Rgb { r: 0.09, g: 0.13, b: 0.19 }),
            muted: Rgb::from_hex("#5E6B7B", Rgb { r: 0.37, g: 0.42, b: 0.48 }),
            border: Rgb::from_hex("#DCE3EC", Rgb { r: 0.86, g: 0.89, b: 0.93 }),
            grid: Rgb::from_hex("#EAEEF4", Rgb { r: 0.92, g: 0.93, b: 0.96 }),
            shadow: Rgb::from_hex("#0A1929", Rgb { r: 0.04, g: 0.10, b: 0.16 }),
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
}

impl PdfDoc {
    fn new() -> Self {
        Self {
            pages: Vec::new(),
            images: Vec::new(),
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

    fn encode_dynamic_image(
        &mut self,
        img: DynamicImage,
        max_w: u32,
        max_h: u32,
        bg: (u8, u8, u8),
        quality: u8,
    ) -> Option<(String, u32, u32)> {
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
        self.encode_dynamic_image(img, max_w, max_h, bg, quality)
    }

    fn add_image_from_bytes(
        &mut self,
        raw: &[u8],
        max_w: u32,
        max_h: u32,
        bg: (u8, u8, u8),
        quality: u8,
    ) -> Option<(String, u32, u32)> {
        let img = image::load_from_memory(raw).ok()?;
        self.encode_dynamic_image(img, max_w, max_h, bg, quality)
    }

    fn push_page(&mut self, stream: String) {
        self.pages.push(stream);
    }

    fn build_bytes(&self) -> Vec<u8> {
        let mut out: Vec<u8> = Vec::with_capacity(64 * 1024);
        out.extend_from_slice(b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");

        // 1: Catalog, 2: Pages, 3: F1, 4: F2, 5: F3, 6: GS_SH (sombra 0.08), 7: GS_GL (cristal/textura 0.12)
        let img_start_id = 8usize;
        let page_start_id = img_start_id + self.images.len();

        let mut offsets: Vec<usize> = vec![0];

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

        write_obj(&mut out, &mut offsets, 1, b"<< /Type /Catalog /Pages 2 0 R >>");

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
        write_obj(
            &mut out,
            &mut offsets,
            6,
            b"<< /Type /ExtGState /ca 0.08 /CA 0.08 >>",
        );
        write_obj(
            &mut out,
            &mut offsets,
            7,
            b"<< /Type /ExtGState /ca 0.13 /CA 0.13 >>",
        );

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

        for (i, stream) in self.pages.iter().enumerate() {
            let page_id = page_start_id + i * 2;
            let content_id = page_id + 1;
            let xobj_dict = if xobj_entries.is_empty() {
                String::new()
            } else {
                format!(" /XObject << {xobj_entries}>>")
            };
            let page_body = format!(
                "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {PAGE_W:.2} {PAGE_H:.2}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> /ExtGState << /GS_SH 6 0 R /GS_GL 7 0 R >>{xobj_dict} >> /Contents {content_id} 0 R >>"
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
        writeln_bytes(&mut out, &format!("xref\n0 {total_objs}"));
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

fn pdf_y(y_top: f32) -> f32 {
    PAGE_H - y_top
}

struct PageCanvas {
    buf: String,
}

impl PageCanvas {
    fn new() -> Self {
        Self {
            buf: String::with_capacity(14336),
        }
    }

    fn finish(self) -> String {
        self.buf
    }

    fn append_rounded_rect_path(&mut self, x: f32, y_top: f32, w: f32, h: f32, radius: f32) {
        let r = radius.min(w * 0.5).min(h * 0.5).max(0.0);
        let y_bot = pdf_y(y_top + h);
        let y_hi = y_bot + h;
        let x2 = x + w;
        if r <= 0.1 {
            let _ = write!(self.buf, "{x:.2} {y_bot:.2} {w:.2} {h:.2} re ");
            return;
        }
        let c = r * BEZIER_K;
        let _ = write!(
            self.buf,
            "{:.2} {:.2} m {:.2} {:.2} l {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c {:.2} {:.2} l {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c {:.2} {:.2} l {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c {:.2} {:.2} l {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c h ",
            x + r, y_bot,
            x2 - r, y_bot,
            x2 - r + c, y_bot, x2, y_bot + r - c, x2, y_bot + r,
            x2, y_hi - r,
            x2, y_hi - r + c, x2 - r + c, y_hi, x2 - r, y_hi,
            x + r, y_hi,
            x + r - c, y_hi, x, y_hi - r + c, x, y_hi - r,
            x, y_bot + r,
            x, y_bot + r - c, x + r - c, y_bot, x + r, y_bot,
        );
    }

    fn append_circle_path(&mut self, cx: f32, cy_top: f32, r: f32) {
        let cy = pdf_y(cy_top);
        let c = r * BEZIER_K;
        let _ = write!(
            self.buf,
            "{:.2} {:.2} m {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c h ",
            cx, cy + r,
            cx + c, cy + r, cx + r, cy + c, cx + r, cy,
            cx + r, cy - c, cx + c, cy - r, cx, cy - r,
            cx - c, cy - r, cx - r, cy - c, cx - r, cy,
            cx - r, cy + c, cx - c, cy + r, cx, cy + r,
        );
    }

    fn append_rounded_top_rect_path(&mut self, x: f32, y_top: f32, w: f32, h: f32, radius: f32) {
        let r = radius.min(w * 0.5).min(h).max(0.0);
        let y_bot = pdf_y(y_top + h);
        let y_hi = y_bot + h;
        let x2 = x + w;
        if r <= 0.1 {
            let _ = write!(self.buf, "{x:.2} {y_bot:.2} {w:.2} {h:.2} re ");
            return;
        }
        let c = r * BEZIER_K;
        let _ = write!(
            self.buf,
            "{:.2} {:.2} m {:.2} {:.2} l {:.2} {:.2} l {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c {:.2} {:.2} l {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c {:.2} {:.2} l h ",
            x, y_bot,
            x2, y_bot,
            x2, y_hi - r,
            x2, y_hi - r + c, x2 - r + c, y_hi, x2 - r, y_hi,
            x + r, y_hi,
            x + r - c, y_hi, x, y_hi - r + c, x, y_hi - r,
            x, y_bot,
        );
    }

    fn fill_rect(&mut self, x: f32, y_top: f32, w: f32, h: f32, color: Rgb) {
        let y_bot = pdf_y(y_top + h);
        let _ = writeln!(
            self.buf,
            "q {:.3} {:.3} {:.3} rg {:.2} {:.2} {:.2} {:.2} re f Q",
            color.r, color.g, color.b, x, y_bot, w, h
        );
    }

    fn fill_rounded_rect(&mut self, x: f32, y_top: f32, w: f32, h: f32, r: f32, color: Rgb) {
        let _ = write!(self.buf, "q {:.3} {:.3} {:.3} rg ", color.r, color.g, color.b);
        self.append_rounded_rect_path(x, y_top, w, h, r);
        let _ = writeln!(self.buf, "f Q");
    }

    fn fill_rounded_rect_alpha(
        &mut self,
        x: f32,
        y_top: f32,
        w: f32,
        h: f32,
        r: f32,
        color: Rgb,
        gs: &str,
    ) {
        let _ = write!(
            self.buf,
            "q /{gs} gs {:.3} {:.3} {:.3} rg ",
            color.r, color.g, color.b
        );
        self.append_rounded_rect_path(x, y_top, w, h, r);
        let _ = writeln!(self.buf, "f Q");
    }

    fn stroke_rounded_rect(&mut self, x: f32, y_top: f32, w: f32, h: f32, r: f32, color: Rgb, line_w: f32) {
        let _ = write!(
            self.buf,
            "q {:.2} w {:.3} {:.3} {:.3} RG ",
            line_w, color.r, color.g, color.b
        );
        self.append_rounded_rect_path(x, y_top, w, h, r);
        let _ = writeln!(self.buf, "S Q");
    }

    fn rounded_card(&mut self, x: f32, y_top: f32, w: f32, h: f32, r: f32, fill: Rgb, border: Rgb) {
        // Sombra suave con transparencia real (/GS_SH)
        self.fill_rounded_rect_alpha(x + 1.5, y_top + 2.4, w, h, r, Rgb { r: 0.04, g: 0.10, b: 0.16 }, "GS_SH");
        self.fill_rounded_rect(x, y_top, w, h, r, fill);
        self.stroke_rounded_rect(x, y_top, w, h, r, border, 0.65);
    }

    fn fill_gradient_header(&mut self, x: f32, y_top: f32, w: f32, h: f32, r: f32, pal: &Palette) {
        // Sombra sutil debajo del banner
        self.fill_rounded_rect_alpha(x + 1.5, y_top + 3.0, w, h, r, pal.shadow, "GS_SH");
        let _ = write!(self.buf, "q ");
        self.append_rounded_rect_path(x, y_top, w, h, r);
        let _ = write!(self.buf, "W n ");
        let steps = 18usize;
        let step_w = w / (steps as f32) + 0.6;
        let y_bot = pdf_y(y_top + h);
        for i in 0..steps {
            let t = (i as f32) / ((steps - 1) as f32);
            let col = pal.primary.mix(pal.primary_hi, t);
            let sx = x + (i as f32) * (w / (steps as f32));
            let _ = write!(
                self.buf,
                "{:.3} {:.3} {:.3} rg {:.2} {:.2} {:.2} {:.2} re f ",
                col.r, col.g, col.b, sx, y_bot, step_w, h
            );
        }
        // Textura geométrica translúcida sutil (círculos arquitectónicos en /GS_GL)
        let _ = write!(self.buf, "/GS_GL gs 1.000 1.000 1.000 rg ");
        self.append_circle_path(x + w - 42.0, y_top + 10.0, 56.0);
        let _ = write!(self.buf, "f ");
        self.append_circle_path(x + w - 135.0, y_top + h + 14.0, 44.0);
        let _ = write!(self.buf, "f ");
        // Filete dorado/esmeralda inferior sutil
        let _ = write!(
            self.buf,
            "Q q {:.3} {:.3} {:.3} rg {:.2} {:.2} {:.2} 2.2 re f Q\n",
            pal.gold.r, pal.gold.g, pal.gold.b, x + r, y_bot, (w - r * 2.0).max(0.0)
        );
    }

    fn fill_gradient_bar(&mut self, x: f32, y_top: f32, w: f32, h: f32, r: f32, top_col: Rgb, bot_col: Rgb) {
        if h <= 0.4 || w <= 0.4 {
            return;
        }
        let _ = write!(self.buf, "q ");
        self.append_rounded_top_rect_path(x, y_top, w, h, r);
        let _ = write!(self.buf, "W n ");
        let steps = 10usize;
        let slice_h = h / (steps as f32) + 0.5;
        for i in 0..steps {
            let t = (i as f32) / ((steps - 1) as f32);
            let col = top_col.mix(bot_col, t);
            let sy_top = y_top + (i as f32) * (h / (steps as f32));
            let sy_bot = pdf_y(sy_top + slice_h);
            let _ = write!(
                self.buf,
                "{:.3} {:.3} {:.3} rg {:.2} {:.2} {:.2} {:.2} re f ",
                col.r, col.g, col.b, x, sy_bot, w, slice_h
            );
        }
        let _ = writeln!(self.buf, "Q");
    }

    fn fill_circle(&mut self, cx: f32, cy_top: f32, r: f32, color: Rgb) {
        let _ = write!(self.buf, "q {:.3} {:.3} {:.3} rg ", color.r, color.g, color.b);
        self.append_circle_path(cx, cy_top, r);
        let _ = writeln!(self.buf, "f Q");
    }

    fn stroke_circle(&mut self, cx: f32, cy_top: f32, r: f32, color: Rgb, line_w: f32) {
        let _ = write!(
            self.buf,
            "q {:.2} w {:.3} {:.3} {:.3} RG ",
            line_w, color.r, color.g, color.b
        );
        self.append_circle_path(cx, cy_top, r);
        let _ = writeln!(self.buf, "S Q");
    }

    fn draw_map_pin(&mut self, cx: f32, cy_top: f32, r: f32, color: Rgb, inner: Rgb) {
        self.fill_circle(cx, cy_top, r, color);
        let cy = pdf_y(cy_top);
        let tip_y = cy - r * 1.9;
        let _ = writeln!(
            self.buf,
            "q {:.3} {:.3} {:.3} rg {:.2} {:.2} m {:.2} {:.2} l {:.2} {:.2} l h f Q",
            color.r, color.g, color.b,
            cx - r * 0.72, cy - r * 0.45,
            cx + r * 0.72, cy - r * 0.45,
            cx, tip_y
        );
        self.fill_circle(cx, cy_top, r * 0.38, inner);
    }

    /// Íconos vectoriales minimalistas (sin letras ni arrobas) para cada canal de consulta.
    fn draw_channel_icon(&mut self, x: f32, cy_top: f32, key: &str, pal: &Palette) {
        let col = channel_bar_color(key, pal);
        let cx = x + 6.5;
        let cy = pdf_y(cy_top);
        // Fondo circular suave tintado
        self.fill_circle(cx, cy_top, 6.4, col.lighten(0.86));
        let _ = write!(
            self.buf,
            "q 0.95 w 1 J 1 j {:.3} {:.3} {:.3} RG {:.3} {:.3} {:.3} rg ",
            col.r, col.g, col.b, col.r, col.g, col.b
        );
        match key {
            // Red Inmobiliaria: 3 nodos conectados
            "red_coincidencias" => {
                let _ = write!(
                    self.buf,
                    "{:.2} {:.2} m {:.2} {:.2} l {:.2} {:.2} m {:.2} {:.2} l S ",
                    cx - 2.6, cy - 1.8, cx, cy + 2.4,
                    cx + 2.6, cy - 1.8, cx, cy + 2.4
                );
                let _ = writeln!(self.buf, "Q");
                self.fill_circle(cx, cy_top - 2.4, 1.3, col);
                self.fill_circle(cx - 2.6, cy_top + 1.8, 1.3, col);
                self.fill_circle(cx + 2.6, cy_top + 1.8, 1.3, col);
                return;
            }
            // Red de Colegas: 2 siluetas minimalistas (cabeza + hombros)
            "red_agentes" => {
                let _ = write!(
                    self.buf,
                    "{:.2} {:.2} m {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c S ",
                    cx - 3.6, cy - 2.6, cx - 3.6, cy - 0.6, cx - 0.4, cy - 0.6, cx - 0.4, cy - 2.6
                );
                let _ = write!(
                    self.buf,
                    "{:.2} {:.2} m {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c S ",
                    cx + 0.2, cy - 2.6, cx + 0.2, cy - 0.6, cx + 3.4, cy - 0.6, cx + 3.4, cy - 2.6
                );
                let _ = writeln!(self.buf, "Q");
                self.fill_circle(cx - 2.0, cy_top - 1.8, 1.25, col);
                self.fill_circle(cx + 1.8, cy_top - 1.8, 1.25, col);
                return;
            }
            // Otras Inmobiliarias: edificio minimalista
            "otras_inmob" => {
                let _ = write!(
                    self.buf,
                    "{:.2} {:.2} 5.4 6.2 re S {:.2} {:.2} 1.2 1.2 re f {:.2} {:.2} 1.2 1.2 re f {:.2} {:.2} 1.2 1.2 re f {:.2} {:.2} 1.2 1.2 re f ",
                    cx - 2.7, cy - 3.0,
                    cx - 1.7, cy + 0.8,
                    cx + 0.5, cy + 0.8,
                    cx - 1.7, cy - 1.2,
                    cx + 0.5, cy - 1.2
                );
            }
            // E-mail y redes: sobre minimalista
            "redes_email" => {
                let _ = write!(
                    self.buf,
                    "{:.2} {:.2} 6.8 4.8 re S {:.2} {:.2} m {:.2} {:.2} l {:.2} {:.2} l S ",
                    cx - 3.4, cy - 2.4,
                    cx - 3.2, cy + 2.2, cx, cy - 0.2, cx + 3.2, cy + 2.2
                );
            }
            // Web y portales: globo con paralelo y meridiano
            "web" => {
                let _ = writeln!(self.buf, "Q");
                self.stroke_circle(cx, cy_top, 3.3, col, 0.9);
                let _ = writeln!(
                    self.buf,
                    "q 0.75 w {:.3} {:.3} {:.3} RG {:.2} {:.2} m {:.2} {:.2} l {:.2} {:.2} m {:.2} {:.2} l S Q",
                    col.r, col.g, col.b,
                    cx - 3.2, cy, cx + 3.2, cy,
                    cx, cy - 3.2, cx, cy + 3.2
                );
                return;
            }
            // Cartel en vía pública: poste + tablero
            "cartel" => {
                let _ = write!(
                    self.buf,
                    "{:.2} {:.2} 6.0 3.4 re S {:.2} {:.2} m {:.2} {:.2} l S ",
                    cx - 3.0, cy - 0.2,
                    cx, cy - 0.2, cx, cy - 3.4
                );
            }
            // Clientes propios: silueta individual destacada
            "propios" => {
                let _ = write!(
                    self.buf,
                    "{:.2} {:.2} m {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c S ",
                    cx - 3.0, cy - 2.8, cx - 3.0, cy - 0.2, cx + 3.0, cy - 0.2, cx + 3.0, cy - 2.8
                );
                let _ = writeln!(self.buf, "Q");
                self.fill_circle(cx, cy_top - 1.9, 1.55, col);
                return;
            }
            _ => {
                let _ = writeln!(self.buf, "Q");
                self.fill_circle(cx, cy_top, 2.2, col);
                return;
            }
        }
        let _ = writeln!(self.buf, "Q");
    }

    fn hline(&mut self, x1: f32, x2: f32, y_top: f32, color: Rgb, line_w: f32) {
        let y = pdf_y(y_top);
        let _ = writeln!(
            self.buf,
            "q {:.2} w {:.3} {:.3} {:.3} RG {:.2} {:.2} m {:.2} {:.2} l S Q",
            line_w, color.r, color.g, color.b, x1, y, x2, y
        );
    }

    fn dashed_hline(&mut self, x1: f32, x2: f32, y_top: f32, color: Rgb, line_w: f32) {
        let y = pdf_y(y_top);
        let _ = writeln!(
            self.buf,
            "q [2 3] 0 d {:.2} w {:.3} {:.3} {:.3} RG {:.2} {:.2} m {:.2} {:.2} l S Q",
            line_w, color.r, color.g, color.b, x1, y, x2, y
        );
    }

    fn draw_image_rounded_cover(
        &mut self,
        img_name: &str,
        img_w: u32,
        img_h: u32,
        box_x: f32,
        box_y_top: f32,
        box_w: f32,
        box_h: f32,
        radius: f32,
        border: Rgb,
    ) {
        if img_w == 0 || img_h == 0 || box_w <= 0.0 || box_h <= 0.0 {
            return;
        }
        // Sombra suave debajo del marco fotográfico
        self.fill_rounded_rect_alpha(
            box_x + 1.5,
            box_y_top + 2.5,
            box_w,
            box_h,
            radius,
            Rgb { r: 0.04, g: 0.10, b: 0.16 },
            "GS_SH",
        );

        let iw = img_w as f32;
        let ih = img_h as f32;
        // Ajuste a todo el ancho del bloque (cover) para evitar bordes vacíos
        let scale = (box_w / iw).max(box_h / ih);
        let draw_w = iw * scale;
        let draw_h = ih * scale;
        let dx = box_x + (box_w - draw_w) * 0.5;
        let dy_top = box_y_top + (box_h - draw_h) * 0.5;
        let dy_bot = pdf_y(dy_top + draw_h);

        let _ = write!(self.buf, "q ");
        self.append_rounded_rect_path(box_x, box_y_top, box_w, box_h, radius);
        let _ = writeln!(
            self.buf,
            "W n {:.2} 0 0 {:.2} {:.2} {:.2} cm /{img_name} Do Q",
            draw_w, draw_h, dx, dy_bot
        );
        self.stroke_rounded_rect(box_x, box_y_top, box_w, box_h, radius, border, 0.7);
    }

    fn draw_image_circle(
        &mut self,
        img_name: &str,
        img_w: u32,
        img_h: u32,
        cx: f32,
        cy_top: f32,
        r: f32,
        ring_color: Rgb,
    ) {
        if img_w == 0 || img_h == 0 || r <= 1.0 {
            return;
        }
        let d = r * 2.0;
        let iw = img_w as f32;
        let ih = img_h as f32;
        let scale = (d / iw).max(d / ih);
        let draw_w = iw * scale;
        let draw_h = ih * scale;
        let dx = cx - draw_w * 0.5;
        let dy_top = cy_top - draw_h * 0.5;
        let dy_bot = pdf_y(dy_top + draw_h);

        let _ = write!(self.buf, "q ");
        self.append_circle_path(cx, cy_top, r);
        let _ = writeln!(
            self.buf,
            "W n {:.2} 0 0 {:.2} {:.2} {:.2} cm /{img_name} Do Q",
            draw_w, draw_h, dx, dy_bot
        );
        self.stroke_circle(cx, cy_top, r, ring_color, 1.8);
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

    /// Dibuja una línea con múltiples estilos (Regular/Bold/Italic) dentro de un único bloque `BT ... ET`
    /// para que el motor nativo de PDF avance el cursor con el ancho real de cada glifo (sin solapamientos).
    fn text_runs(&mut self, x: f32, y_top: f32, size: f32, runs: &[(&str, Rgb, String)]) {
        if runs.is_empty() {
            return;
        }
        let y = pdf_y(y_top + size * 0.82);
        let _ = write!(self.buf, "BT 1 0 0 1 {:.2} {:.2} Tm", x, y);
        for (font, color, txt) in runs {
            let lit = pdf_winansi_literal(txt);
            let _ = write!(
                self.buf,
                " /{font} {size:.2} Tf {:.3} {:.3} {:.3} rg {lit} Tj",
                color.r, color.g, color.b
            );
        }
        let _ = writeln!(self.buf, " ET");
    }

    fn text_right(&mut self, right_x: f32, y_top: f32, text: &str, font: &str, size: f32, color: Rgb) {
        let w = estimate_text_width(text, size, font == "F2");
        self.text((right_x - w).max(MARGIN), y_top, text, font, size, color);
    }

    fn text_center(&mut self, center_x: f32, y_top: f32, text: &str, font: &str, size: f32, color: Rgb) {
        let w = estimate_text_width(text, size, font == "F2");
        self.text((center_x - w * 0.5).max(MARGIN), y_top, text, font, size, color);
    }

    fn text_center_unclamped(&mut self, center_x: f32, y_top: f32, text: &str, font: &str, size: f32, color: Rgb) {
        let w = estimate_text_width(text, size, font == "F2");
        self.text(center_x - w * 0.5, y_top, text, font, size, color);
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

    fn draw_section_heading(&mut self, x: f32, y_top: f32, title: &str, pal: &Palette) -> f32 {
        self.fill_rounded_rect(x, y_top + 1.0, 3.5, 10.5, 1.6, pal.gold);
        self.text(x + 9.0, y_top, title, "F2", 9.0, pal.primary);
        self.hline(x, PAGE_W - MARGIN, y_top + 14.0, pal.border, 0.65);
        y_top + 19.5
    }
}

fn estimate_text_width(text: &str, size: f32, bold: bool) -> f32 {
    let mult = if bold { 0.58 } else { 0.54 };
    let mut w = 0.0f32;
    for ch in text.chars() {
        let factor = match ch {
            'i' | 'l' | 'I' | '!' | '|' | '.' | ',' | ':' | ';' | '\'' => 0.28,
            'f' | 'j' | 'r' | 't' | '(' | ')' | '[' | ']' | '-' => 0.36,
            ' ' => 0.28,
            'm' | 'w' | 'M' | 'W' | '%' | '@' | '—' => 0.86,
            'O' | 'Q' | 'G' | 'C' | 'D' | 'U' | 'N' | 'H' | 'R' => 0.74,
            c if c.is_uppercase() => 0.69,
            _ => mult,
        };
        w += factor * size;
    }
    w
}

fn fit_font_size(text: &str, max_w: f32, preferred: f32, min_size: f32, bold: bool) -> f32 {
    let mut sz = preferred;
    while sz > min_size && estimate_text_width(text, sz, bold) > max_w {
        sz -= 0.5;
    }
    sz.max(min_size)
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
            _ => b' ',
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

// =========================================================================
// MOTOR MARKDOWN PARA DESCRIPCIONES (NEGRITAS / CURSIVAS / VIÑETAS / ---)
// =========================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum SpanStyle {
    Regular,
    Bold,
    Italic,
}

#[derive(Debug, Clone)]
struct StyledWord {
    text: String,
    style: SpanStyle,
}

#[derive(Debug, Clone)]
enum StyledLine {
    Spacer,
    Rule,
    Heading(String),
    Body {
        bullet: bool,
        first_bullet_line: bool,
        words: Vec<StyledWord>,
    },
}

fn is_markdown_hr(trimmed: &str) -> bool {
    let compact: String = trimmed.chars().filter(|c| !c.is_whitespace()).collect();
    compact.len() >= 3
        && (compact.chars().all(|c| c == '-')
            || compact.chars().all(|c| c == '*')
            || compact.chars().all(|c| c == '_'))
}

fn strip_web_links_from_description(raw: &str) -> String {
    let url_re = Regex::new(r"(?i)(?:https?://\S+|www\.\S+)").ok();
    let ficha_re = Regex::new(
        r"(?i)^\s*(?:ficha\s+web|ver\s+ficha|link\s+de\s+publicaci[oó]n|publicado\s+en|enlace\s+web)\s*:.*$",
    )
    .ok();
    let mut kept: Vec<String> = Vec::new();
    for line in raw.replace("\r\n", "\n").split('\n') {
        if ficha_re.as_ref().map(|r| r.is_match(line)).unwrap_or(false) {
            continue;
        }
        let cleaned = match &url_re {
            Some(r) => r.replace_all(line, "").to_string(),
            None => line.to_string(),
        };
        kept.push(cleaned.trim_end().to_string());
    }
    kept.join("\n").trim().to_string()
}

fn parse_inline_markdown_words(raw: &str) -> Vec<StyledWord> {
    let mut out = Vec::new();
    let chars: Vec<char> = raw.chars().collect();
    let n = chars.len();
    let mut i = 0usize;
    let mut style = SpanStyle::Regular;
    let mut cur = String::new();

    let flush = |buf: &mut String, st: SpanStyle, target: &mut Vec<StyledWord>| {
        for tok in buf.split_whitespace() {
            if !tok.is_empty() {
                target.push(StyledWord {
                    text: tok.to_string(),
                    style: st,
                });
            }
        }
        buf.clear();
    };

    while i < n {
        if i + 1 < n
            && ((chars[i] == '*' && chars[i + 1] == '*')
                || (chars[i] == '_' && chars[i + 1] == '_'))
        {
            flush(&mut cur, style, &mut out);
            style = if style == SpanStyle::Bold {
                SpanStyle::Regular
            } else {
                SpanStyle::Bold
            };
            i += 2;
            continue;
        }
        if chars[i] == '*'
            && (style == SpanStyle::Italic || (i + 1 < n && !chars[i + 1].is_whitespace()))
        {
            flush(&mut cur, style, &mut out);
            style = if style == SpanStyle::Italic {
                SpanStyle::Regular
            } else {
                SpanStyle::Italic
            };
            i += 1;
            continue;
        }
        cur.push(chars[i]);
        i += 1;
    }
    flush(&mut cur, style, &mut out);
    out
}

fn layout_markdown_lines(raw: &str, max_w: f32, font_size: f32) -> Vec<StyledLine> {
    let mut result: Vec<StyledLine> = Vec::new();
    let normalized = raw.replace("\r\n", "\n");
    for raw_line in normalized.split('\n') {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            if !matches!(result.last(), Some(StyledLine::Spacer) | None) {
                result.push(StyledLine::Spacer);
            }
            continue;
        }

        // Línea separadora horizontal (`---`, `***`, `___`)
        if is_markdown_hr(trimmed) {
            result.push(StyledLine::Rule);
            continue;
        }

        // Encabezados Markdown (#, ##, ###)
        if trimmed.starts_with('#') {
            let h = trimmed.trim_start_matches('#').trim().replace("**", "");
            if !h.is_empty() {
                for wl in wrap_text(&h, max_w, font_size + 0.6, true) {
                    if !wl.is_empty() {
                        result.push(StyledLine::Heading(wl));
                    }
                }
            }
            continue;
        }

        // Viñetas (- , * , • )
        let (is_bullet, content_str) = if let Some(rest) = trimmed.strip_prefix("- ") {
            (true, rest.trim())
        } else if let Some(rest) = trimmed.strip_prefix("* ") {
            (true, rest.trim())
        } else if let Some(rest) = trimmed.strip_prefix("• ") {
            (true, rest.trim())
        } else if let Some(rest) = trimmed.strip_prefix("· ") {
            (true, rest.trim())
        } else {
            (false, trimmed)
        };

        let words = parse_inline_markdown_words(content_str);
        if words.is_empty() {
            continue;
        }
        let line_max_w = if is_bullet { max_w - 13.0 } else { max_w };
        let space_w = estimate_text_width(" ", font_size, false);
        let mut cur_words: Vec<StyledWord> = Vec::new();
        let mut cur_w = 0.0f32;
        let mut first = true;

        for w in words {
            let ww = estimate_text_width(&w.text, font_size, w.style == SpanStyle::Bold);
            let needed = if cur_words.is_empty() { ww } else { space_w + ww };
            if cur_w + needed <= line_max_w || cur_words.is_empty() {
                cur_w += needed;
                cur_words.push(w);
            } else {
                result.push(StyledLine::Body {
                    bullet: is_bullet,
                    first_bullet_line: first,
                    words: cur_words,
                });
                first = false;
                cur_w = ww;
                cur_words = vec![w];
            }
        }
        if !cur_words.is_empty() {
            result.push(StyledLine::Body {
                bullet: is_bullet,
                first_bullet_line: first,
                words: cur_words,
            });
        }
    }
    while matches!(result.last(), Some(StyledLine::Spacer)) {
        result.pop();
    }
    result
}

fn draw_styled_lines(
    canvas: &mut PageCanvas,
    x: f32,
    y_start: f32,
    max_y: f32,
    lines: &[StyledLine],
    font_size: f32,
    line_h: f32,
    pal: &Palette,
) -> (f32, usize) {
    let mut y = y_start;
    let mut consumed = 0usize;

    for item in lines {
        let step_h = match item {
            StyledLine::Spacer => line_h * 0.55,
            StyledLine::Rule => line_h * 0.9,
            StyledLine::Heading(_) => line_h + 2.0,
            StyledLine::Body { .. } => line_h,
        };
        if y + step_h > max_y {
            break;
        }
        match item {
            StyledLine::Spacer => {}
            StyledLine::Rule => {
                canvas.hline(x, PAGE_W - MARGIN, y + step_h * 0.45, pal.border, 0.75);
            }
            StyledLine::Heading(h) => {
                canvas.text(x, y, h, "F2", font_size + 0.5, pal.primary);
            }
            StyledLine::Body {
                bullet,
                first_bullet_line,
                words,
            } => {
                let start_x = if *bullet { x + 12.0 } else { x };
                if *bullet && *first_bullet_line {
                    canvas.fill_circle(x + 4.0, y + font_size * 0.52, 2.0, pal.emerald);
                }
                // Agrupar palabras consecutivas del mismo estilo y emitir toda la línea en un único BT...ET
                // para preservar el espaciado y kerning nativo de Helvetica sin estimación manual por palabra.
                let mut runs: Vec<(&str, Rgb, String)> = Vec::new();
                for (wi, w) in words.iter().enumerate() {
                    let (font, col) = match w.style {
                        SpanStyle::Regular => ("F1", pal.text),
                        SpanStyle::Bold => ("F2", pal.primary),
                        SpanStyle::Italic => ("F3", pal.muted),
                    };
                    if let Some(last) = runs.last_mut() {
                        if last.0 == font {
                            last.2.push(' ');
                            last.2.push_str(&w.text);
                        } else {
                            let mut seg = String::with_capacity(w.text.len() + 1);
                            if wi > 0 {
                                seg.push(' ');
                            }
                            seg.push_str(&w.text);
                            runs.push((font, col, seg));
                        }
                    } else {
                        runs.push((font, col, w.text.clone()));
                    }
                }
                canvas.text_runs(start_x, y, font_size, &runs);
            }
        }
        y += step_h;
        consumed += 1;
    }
    (y, consumed)
}

// =========================================================================
// HELPERS DE DATOS Y FORMATO
// =========================================================================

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

fn opt_coord(v: &Value, key: &str) -> Option<f64> {
    v.get(key)
        .and_then(|x| x.as_f64().or_else(|| x.as_str().and_then(|s| s.trim().parse().ok())))
        .filter(|n| n.is_finite() && n.abs() > 0.0001)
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

fn normalize_key(s: &str) -> String {
    s.trim()
        .to_lowercase()
        .chars()
        .map(|c| match c {
            'á' | 'à' | 'ä' => 'a',
            'é' | 'è' | 'ë' => 'e',
            'í' | 'ì' | 'ï' => 'i',
            'ó' | 'ò' | 'ö' => 'o',
            'ú' | 'ù' | 'ü' => 'u',
            'ñ' => 'n',
            _ => c,
        })
        .filter(|c| c.is_ascii_alphanumeric() || c.is_whitespace())
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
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
    let sources = [str_field(prop, "surfaces"), str_field(prop, "features")];
    for raw in &sources {
        for line in raw.split(|c| c == '\n' || c == '·' || c == '|') {
            let clean = line.trim().trim_start_matches(|c: char| c == '-' || c == '•' || c == '*');
            if let Some((k, v)) = clean.split_once(':') {
                let kl = normalize_key(k);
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

fn looks_like_dimensions(val: &str) -> bool {
    let lower = val.to_lowercase();
    Regex::new(r"\d[\d.,]*\s*[x×]\s*\d[\d.,]*")
        .map(|re| re.is_match(&lower))
        .unwrap_or(false)
}

/// Limpia el campo `Medidas` para mostrar únicamente las dimensiones (`frente x fondo`)
/// sin repetir la superficie total en `m²` ni texto excedente que provoque cortes con `...`.
fn clean_measures_only(raw: &str) -> String {
    if let Some(m) = regex_capture_first(raw, r"(?i)(\d[\d.,]*\s*m?\s*[x×]\s*\d[\d.,]*\s*m?)") {
        let norm = m.replace('×', "x").split_whitespace().collect::<Vec<_>>().join(" ");
        if norm.to_lowercase().ends_with('m') {
            return norm;
        }
        return format!("{norm} m");
    }
    // Si no tiene formato A x B, quitar cualquier sufijo entre paréntesis o m²
    let stripped = Regex::new(r"(?i)(?:\([^)]*m(?:2|²)[^)]*\)|[·|,-]*\s*\d[\d.,]*\s*m(?:2|²).*)")
        .map(|re| re.replace_all(raw, "").to_string())
        .unwrap_or_else(|_| raw.to_string());
    stripped.trim().to_string()
}

fn normalize_m2_display(raw: &str) -> String {
    let t = raw.trim().replace("m2", "m²").replace("M2", "m²");
    if t.ends_with("m²") || t.contains("ha") || t.contains("Ha") {
        t
    } else if t.chars().any(|c| c.is_ascii_digit()) {
        format!("{t} m²")
    } else {
        t
    }
}

fn extract_services_list(prop: &Value) -> Vec<String> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    let raw = str_field(prop, "services");
    for part in raw.split(|c| c == ',' || c == '·' || c == '\n' || c == '|' || c == ';') {
        let clean = part.trim().trim_start_matches(|c: char| c == '-' || c == '•' || c == '*').trim();
        if clean.len() < 2 || clean == "—" || clean == "-" {
            continue;
        }
        let k = normalize_key(clean);
        if seen.insert(k) {
            out.push(clean.to_string());
        }
    }
    out
}

/// Calcula los **4 KPIs dinámicos** del PDF comercial según tipología y operación.
pub fn compute_dynamic_kpis(prop: &Value) -> [KpiCard; 4] {
    let prop_type = {
        let t = str_field(prop, "propertyType");
        if t.is_empty() { str_field(prop, "type") } else { t }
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

    let sup_total = extract_feature_kv(prop, &["sup total", "superficie total", "sup. total", "superficie"])
        .filter(|v| !looks_like_dimensions(v))
        .or_else(|| {
            extract_feature_kv(prop, &["terreno", "lote"])
                .filter(|v| !looks_like_dimensions(v) && (v.to_lowercase().contains('m') || v.chars().all(|c| c.is_ascii_digit() || c == '.' || c == ',' || c == ' ')))
        })
        .or_else(|| regex_capture_first(&combined, r"(?i)(?:sup(?:erficie)?\.?\s*total|terreno|lote)[:\s]+(\d[\d.,]*\s*m(?:2|²))"))
        .or_else(|| regex_capture_first(&combined, r"(?i)(\d[\d.,]*\s*m(?:2|²))"))
        .map(|s| normalize_m2_display(&s));

    let sup_cub = extract_feature_kv(prop, &["sup cubierta", "superficie cubierta", "cubierta"])
        .filter(|v| !looks_like_dimensions(v))
        .or_else(|| regex_capture_first(&combined, r"(?i)cubierta[:\s]+(\d[\d.,]*\s*m(?:2|²))"))
        .map(|s| normalize_m2_display(&s));

    let medidas = extract_feature_kv(prop, &["medidas", "frente", "dimensiones"])
        .or_else(|| extract_feature_kv(prop, &["terreno", "lote"]).filter(|v| looks_like_dimensions(v)))
        .or_else(|| regex_capture_first(&combined, r"(?i)(\d[\d.,]*\s*m?\s*[x×]\s*\d[\d.,]*\s*m?)"))
        .map(|m| clean_measures_only(&m))
        .filter(|m| !m.is_empty());

    let orientacion = extract_feature_kv(prop, &["orientacion", "disposicion"])
        .or_else(|| regex_capture_first(&combined, r"(?i)orientaci[oó]n[:\s]+([A-Za-záéíóúÁÉÍÓÚ\s-]{3,18})"));

    let dorms = extract_feature_kv(prop, &["dormitorio", "habitaci"])
        .or_else(|| regex_capture_first(&combined, r"(?i)\b(\d+)\s*dorm(?:itorio)?s?\b"))
        .or_else(|| {
            if combined.to_lowercase().contains("monoambiente") {
                Some("Monoamb.".to_string())
            } else {
                None
            }
        });

    let ambientes = extract_feature_kv(prop, &["ambiente"])
        .or_else(|| regex_capture_first(&combined, r"(?i)\b(\d+)\s*amb(?:iente)?s?\b"));

    let banos = extract_feature_kv(prop, &["bano", "toilette"])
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

    match group {
        TypologyGroup::Land => {
            let k1 = KpiCard {
                label: "SUP. TOTAL".to_string(),
                value: sup_total.unwrap_or_else(|| "Consultar".to_string()),
                sub: if prop_type.is_empty() { "Terreno".to_string() } else { prop_type },
            };
            let k2 = KpiCard {
                label: if medidas.is_some() { "MEDIDAS" } else { "LOCALIDAD" }.to_string(),
                value: medidas.unwrap_or_else(|| {
                    if location.is_empty() { "Consultar".to_string() } else { location.clone() }
                }),
                sub: "Frente x Fondo".to_string(),
            };
            // En terrenos: Orientación (si existe) u Operación en lugar de Servicios
            let k3 = if let Some(ori) = orientacion {
                KpiCard {
                    label: "ORIENTACIÓN".to_string(),
                    value: ori,
                    sub: "Disposición solar".to_string(),
                }
            } else {
                KpiCard {
                    label: "OPERACIÓN".to_string(),
                    value: if op_type.is_empty() { "Venta".to_string() } else { op_type.clone() },
                    sub: "Modalidad".to_string(),
                }
            };
            let (cond_val, cond_sub) = if apt_credit {
                ("Apto Crédito", "Financiación")
            } else if accepts_swap {
                ("Permuta", "Evalúa propuestas")
            } else {
                ("Disponible", "Comercialización")
            };
            let k4 = KpiCard {
                label: "CONDICIÓN".to_string(),
                value: cond_val.to_string(),
                sub: cond_sub.to_string(),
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
                label: "ZONA".to_string(),
                value: if location.is_empty() { "Consultar".to_string() } else { location },
                sub: "Ubicación".to_string(),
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
                    label: "ZONA".to_string(),
                    value: if location.is_empty() { "Consultar".to_string() } else { location },
                    sub: "Ubicación".to_string(),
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
                    sub: ambientes.clone().map(|a| format!("{a} amb.")).unwrap_or_else(|| "Descanso".to_string()),
                }
            } else {
                KpiCard {
                    label: "AMBIENTES".to_string(),
                    value: ambientes.clone().unwrap_or_else(|| "Consultar".to_string()),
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
    let mut seen_keys: HashSet<String> = HashSet::new();

    fn push_unique(
        specs: &mut Vec<(String, String)>,
        seen_keys: &mut HashSet<String>,
        label: &str,
        val: String,
    ) {
        let v = val.trim().to_string();
        if v.is_empty() || v == "—" || v == "-" {
            return;
        }
        let norm = normalize_key(label);
        if norm.is_empty() || !seen_keys.insert(norm) {
            return;
        }
        specs.push((label.to_string(), v));
    }

    let ptype = {
        let t = str_field(prop, "propertyType");
        if t.is_empty() { str_field(prop, "type") } else { t }
    };
    push_unique(&mut specs, &mut seen_keys, "Tipología", ptype);
    push_unique(&mut specs, &mut seen_keys, "Operación", str_field(prop, "operationType"));

    let addr = str_field(prop, "address").trim().to_string();
    let loc = str_field(prop, "location").trim().to_string();
    let full_ub = match (addr.is_empty(), loc.is_empty()) {
        (false, false) => {
            if addr.to_lowercase().contains(&loc.to_lowercase()) {
                addr
            } else {
                format!("{addr} · {loc}")
            }
        }
        (false, true) => addr,
        (true, false) => loc,
        (true, true) => String::new(),
    };
    push_unique(&mut specs, &mut seen_keys, "Ubicación", full_ub);

    let has_apt_field = prop.get("aptCredit").is_some();
    if bool_field(prop, "aptCredit") {
        push_unique(&mut specs, &mut seen_keys, "Apto Crédito", "Sí — Hipotecario".to_string());
    } else if has_apt_field {
        seen_keys.insert("apto credito".to_string());
    }

    if bool_field(prop, "acceptsSwap") {
        push_unique(&mut specs, &mut seen_keys, "Permuta", "Sí — Evalúa permuta".to_string());
    }
    push_unique(&mut specs, &mut seen_keys, "Expensas", str_field(prop, "expenses"));

    let forbidden = Regex::new(
        r"(?i)c[oó]digo|raiz|propietario|due[ñn]o|escritura|papeles|comisi[oó]n|servicio",
    )
    .ok();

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
                let norm = normalize_key(kt);
                if norm.contains("credito") && seen_keys.contains("apto credito") {
                    continue;
                }
                if norm == "direccion" || norm == "localidad" || norm == "ubicacion" {
                    continue;
                }
                push_unique(&mut specs, &mut seen_keys, kt, vt.to_string());
            }
        }
    }
    specs.truncate(10);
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
    let inst_re =
        Regex::new(r"(?i)institucional|inmobiliaria|brochure|membrete|flyer|banner|logo").ok();

    let mut general_photos: Vec<PathBuf> = Vec::new();
    let mut uncategorized_photos: Vec<PathBuf> = Vec::new();

    for ph in photos {
        let included = ph.get("included").and_then(|v| v.as_bool()).unwrap_or(true);
        let file = str_field(ph, "file");
        if !included || file.is_empty() {
            continue;
        }
        let full = {
            let p1 = base_dir.join(&file);
            if p1.is_file() {
                p1
            } else {
                let p2 = base_dir.join("fotos").join(&file);
                if p2.is_file() {
                    p2
                } else {
                    continue;
                }
            }
        };
        let is_inst = ph
            .get("isInstitutional")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
            || inst_re
                .as_ref()
                .map(|re| re.is_match(&str_field(ph, "name")) || re.is_match(&file))
                .unwrap_or(false);
        if is_inst {
            continue;
        }

        let cat = normalize_key(&str_field(ph, "category"));
        if cat == "general" {
            general_photos.push(full);
        } else if cat.is_empty() {
            uncategorized_photos.push(full);
        }
    }

    if !general_photos.is_empty() {
        general_photos
    } else {
        uncategorized_photos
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
    left_title: &str,
    left_sub: &str,
    legal_note: &str,
    page_num: usize,
    total_pages: usize,
) {
    let y_top = PAGE_H - 54.0;
    canvas.hline(MARGIN, PAGE_W - MARGIN, y_top, pal.border, 0.65);
    canvas.text(MARGIN, y_top + 6.0, left_title, "F2", 8.2, pal.primary);
    if !left_sub.is_empty() {
        canvas.text(MARGIN, y_top + 16.5, left_sub, "F1", 7.4, pal.muted);
    }
    if !legal_note.is_empty() {
        let note_y = if left_sub.is_empty() { y_top + 17.5 } else { y_top + 27.0 };
        let note = truncate_to_width(legal_note, CONTENT_W - 95.0, 6.9, false);
        canvas.text(MARGIN, note_y, &note, "F3", 6.9, pal.muted);
    }
    let pg_txt = format!("Página {page_num} de {total_pages}");
    let pw = estimate_text_width(&pg_txt, 7.6, true) + 14.0;
    canvas.fill_rounded_rect(PAGE_W - MARGIN - pw, y_top + 8.0, pw, 15.0, 7.5, pal.surface);
    canvas.text_center_unclamped(
        PAGE_W - MARGIN - pw * 0.5,
        y_top + 11.2,
        &pg_txt,
        "F2",
        7.6,
        pal.muted,
    );
}

fn draw_compact_continuation_header(
    canvas: &mut PageCanvas,
    pal: &Palette,
    title: &str,
    price_txt: &str,
) {
    canvas.fill_gradient_header(MARGIN, MARGIN, CONTENT_W, 38.0, 10.0, pal);
    let price_sz = fit_font_size(price_txt, 175.0, 10.5, 8.0, true);
    let price_w = estimate_text_width(price_txt, price_sz, true);
    let title_max_w = (CONTENT_W - price_w - 36.0).max(160.0);
    canvas.text(
        MARGIN + 14.0,
        MARGIN + 12.5,
        &truncate_to_width(title, title_max_w, 10.5, true),
        "F2",
        10.5,
        pal.white,
    );
    canvas.text_right(
        PAGE_W - MARGIN - 14.0,
        MARGIN + 13.0,
        price_txt,
        "F2",
        price_sz,
        pal.emerald_bright,
    );
}

// =========================================================================
// PLANIFICADOR ADAPTATIVO Y CENTRADO DE GALERÍA (HORIZONTAL 2 / VERTICAL 3)
// =========================================================================

struct GalleryRow {
    items: Vec<(String, u32, u32)>,
    height: f32,
    target_cols: usize,
}

fn build_adaptive_gallery_pages(imgs: &[(String, u32, u32)]) -> Vec<Vec<GalleryRow>> {
    let mut landscapes: Vec<(String, u32, u32)> = Vec::new();
    let mut portraits: Vec<(String, u32, u32)> = Vec::new();
    for im in imgs {
        if im.2 > im.1 {
            portraits.push(im.clone());
        } else {
            landscapes.push(im.clone());
        }
    }

    let mut rows: Vec<GalleryRow> = Vec::new();
    let mut li = 0usize;
    while li < landscapes.len() {
        let rem = landscapes.len() - li;
        if rem == 1 {
            rows.push(GalleryRow {
                items: vec![landscapes[li].clone()],
                height: 220.0,
                target_cols: 1,
            });
            li += 1;
        } else {
            rows.push(GalleryRow {
                items: vec![landscapes[li].clone(), landscapes[li + 1].clone()],
                height: 186.0,
                target_cols: 2,
            });
            li += 2;
        }
    }

    let mut pi = 0usize;
    while pi < portraits.len() {
        let take = (portraits.len() - pi).min(3);
        rows.push(GalleryRow {
            items: portraits[pi..pi + take].to_vec(),
            height: 215.0,
            target_cols: 3,
        });
        pi += take;
    }

    let max_page_h = 685.0f32;
    let row_gap = 12.0f32;
    let mut pages: Vec<Vec<GalleryRow>> = Vec::new();
    let mut cur_page: Vec<GalleryRow> = Vec::new();
    let mut used_h = 0.0f32;

    for row in rows {
        let add_h = if cur_page.is_empty() {
            row.height
        } else {
            row_gap + row.height
        };
        if !cur_page.is_empty() && used_h + add_h > max_page_h {
            pages.push(cur_page);
            cur_page = vec![row];
            used_h = cur_page[0].height;
        } else {
            used_h += add_h;
            cur_page.push(row);
        }
    }
    if !cur_page.is_empty() {
        pages.push(cur_page);
    }
    pages
}

// =========================================================================
// 1. PDF COMERCIAL / COMPARTIDO
// =========================================================================

pub fn export_commercial_pdf(
    st: &WorkspaceStorage,
    cfg: &HadronConfig,
    code: &str,
    include_broker_override: Option<bool>,
    _theme_override: Option<BrandTheme>,
    map_image_b64: Option<String>,
) -> Result<PdfExportResult, String> {
    let db = st.load_database()?;
    let prop = find_property_by_code(&db, code)
        .ok_or_else(|| format!("No se encontró la propiedad '{code}'."))?;

    // Paleta editorial independiente del tema de la app (teoría de color marino + esmeralda + ámbar)
    let pal = Palette::editorial();
    let mut doc = PdfDoc::new();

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

    let services: Vec<String> = extract_services_list(prop)
        .into_iter()
        .filter_map(|s| {
            let clean_s = sanitize_commercial_text_counted(&s, &mut redacted_leaks);
            if clean_s.is_empty() { None } else { Some(clean_s) }
        })
        .collect();

    let raw_desc = {
        let pt = str_field(prop, "postText");
        if !pt.trim().is_empty() { pt } else { str_field(prop, "description") }
    };
    let desc = strip_web_links_from_description(&sanitize_commercial_text_counted(
        &raw_desc,
        &mut redacted_leaks,
    ));

    let lat_opt = opt_coord(prop, "latitude").or_else(|| opt_coord(prop, "lat"));
    let lng_opt = opt_coord(prop, "longitude").or_else(|| opt_coord(prop, "lng"));

    // Imagen visual del mapa enviada desde el SIG de la app
    let map_img = map_image_b64.and_then(|b64| {
        let clean = b64
            .split_once(',')
            .map(|(_, rest)| rest)
            .unwrap_or(b64.as_str())
            .trim();
        let bytes = decode_base64(clean).ok()?;
        doc.add_image_from_bytes(&bytes, 1100, 440, (246, 248, 251), 85)
    });

    let include_broker = include_broker_override
        .unwrap_or_else(|| cfg.pdf_include_broker.unwrap_or(true));
    let broker_agency = if include_broker {
        cfg.broker_agency
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Ficha Comercial")
            .to_string()
    } else {
        "Ficha Comercial".to_string()
    };
    let broker_cred = if include_broker {
        cfg.broker_credential.clone().unwrap_or_default()
    } else {
        String::new()
    };
    let legal_note = "Datos de referencia (Ley Prov. 13.154); medidas, superficies y valores sujetos a verificación documental.";

    let photo_paths = collect_clean_photo_paths(&st.root, prop);
    let hero_img = photo_paths
        .first()
        .and_then(|p| doc.add_image_from_file(p, 1280, 820, (246, 248, 251), 86));

    let gallery_paths: Vec<&PathBuf> = if photo_paths.len() > 1 {
        photo_paths.iter().skip(1).collect()
    } else {
        Vec::new()
    };
    let mut gallery_imgs: Vec<(String, u32, u32)> = Vec::new();
    for gp in gallery_paths.iter().take(24) {
        if let Some(im) = doc.add_image_from_file(gp, 760, 680, (246, 248, 251), 83) {
            gallery_imgs.push(im);
        }
    }

    // ================= PÁGINA 1 =================
    let mut p1 = PageCanvas::new();
    let mut y = MARGIN;

    // Encabezado editorial con degradado marino, textura geométrica y precio en verde esmeralda
    let hdr_h = 74.0;
    p1.fill_gradient_header(MARGIN, y, CONTENT_W, hdr_h, 12.0, &pal);

    let pill_txt = type_pill.to_uppercase();
    let pill_w = (estimate_text_width(&pill_txt, 7.2, true) + 18.0).clamp(72.0, 200.0);
    p1.fill_rounded_rect(MARGIN + 16.0, y + 11.0, pill_w, 15.0, 7.5, pal.gold);
    p1.text(
        MARGIN + 25.0,
        y + 14.0,
        &truncate_to_width(&pill_txt, pill_w - 16.0, 7.2, true),
        "F2",
        7.2,
        pal.white,
    );

    // Bloque de precio en verde esmeralda (nunca cortado con "...")
    let price_box_max_w = 220.0;
    let price_sz = fit_font_size(&price_txt, price_box_max_w - 22.0, 15.0, 8.8, true);
    let price_actual_w = estimate_text_width(&price_txt, price_sz, true);
    let price_pill_w = (price_actual_w + 26.0).clamp(118.0, price_box_max_w);
    let price_pill_x = PAGE_W - MARGIN - 14.0 - price_pill_w;
    p1.fill_rounded_rect(
        price_pill_x,
        y + 13.0,
        price_pill_w,
        46.0,
        10.0,
        pal.emerald.darken(0.18),
    );
    p1.stroke_rounded_rect(
        price_pill_x,
        y + 13.0,
        price_pill_w,
        46.0,
        10.0,
        pal.emerald_bright,
        0.75,
    );
    p1.text_right(
        PAGE_W - MARGIN - 25.0,
        y + 19.5,
        "VALOR",
        "F2",
        6.8,
        pal.emerald_bright,
    );
    p1.text_right(
        PAGE_W - MARGIN - 25.0,
        y + 33.0 + (15.0 - price_sz) * 0.25,
        &price_txt,
        "F2",
        price_sz,
        pal.white,
    );

    let left_text_w = (price_pill_x - (MARGIN + 26.0)).max(180.0);
    let addr_sz = fit_font_size(&address, left_text_w, 14.5, 10.5, true);
    p1.text(
        MARGIN + 16.0,
        y + 31.0,
        &truncate_to_width(&address, left_text_w, addr_sz, true),
        "F2",
        addr_sz,
        pal.white,
    );
    if !location.is_empty() {
        p1.text(
            MARGIN + 16.0,
            y + 52.0,
            &truncate_to_width(&location, left_text_w, 8.8, false),
            "F1",
            8.8,
            Rgb { r: 0.82, g: 0.87, b: 0.92 },
        );
    }
    y += hdr_h + 12.0;

    // Foto principal ajustada a todo el ancho del bloque
    let hero_h = 192.0;
    if let Some((iname, iw, ih)) = &hero_img {
        p1.draw_image_rounded_cover(
            iname,
            *iw,
            *ih,
            MARGIN,
            y,
            CONTENT_W,
            hero_h,
            10.0,
            pal.border,
        );
        y += hero_h + 12.0;
    } else {
        p1.rounded_card(MARGIN, y, CONTENT_W, 120.0, 10.0, pal.surface, pal.border);
        p1.text_center(
            PAGE_W * 0.5,
            y + 53.0,
            "Sin fotografía principal cargada en categoría General",
            "F3",
            9.5,
            pal.muted,
        );
        y += 132.0;
    }

    // 4 KPIs dinámicos con acentos cromáticos variados y fuente auto-escalada (nunca "...")
    let gap = 9.0;
    let kpi_w = (CONTENT_W - gap * 3.0) / 4.0;
    let kpi_h = 54.0;
    let kpi_accents = [pal.accent, pal.emerald, pal.gold, pal.primary_hi];
    for (idx, kpi) in kpis.iter().enumerate() {
        let kx = MARGIN + (idx as f32) * (kpi_w + gap);
        p1.rounded_card(kx, y, kpi_w, kpi_h, 9.0, pal.surface, pal.border);
        p1.fill_rounded_rect(kx + 10.0, y + 7.0, 22.0, 3.0, 1.5, kpi_accents[idx]);
        p1.text(
            kx + 10.0,
            y + 13.0,
            &truncate_to_width(&kpi.label, kpi_w - 18.0, 6.8, true),
            "F2",
            6.8,
            pal.muted,
        );
        let val_sz = fit_font_size(&kpi.value, kpi_w - 18.0, 11.4, 7.6, true);
        p1.text(
            kx + 10.0,
            y + 24.0 + (11.4 - val_sz) * 0.25,
            &kpi.value,
            "F2",
            val_sz,
            pal.primary,
        );
        p1.text(
            kx + 10.0,
            y + 40.5,
            &truncate_to_width(&kpi.sub, kpi_w - 18.0, 7.0, false),
            "F1",
            7.0,
            pal.muted,
        );
    }
    y += kpi_h + 13.0;

    // Especificaciones principales
    if !specs.is_empty() {
        y = p1.draw_section_heading(MARGIN, y, "ESPECIFICACIONES PRINCIPALES", &pal);
        let col_w = (CONTENT_W - 14.0) * 0.5;
        let max_specs = specs.len().min(8);
        let rows = (max_specs + 1) / 2;
        for r in 0..rows {
            if r % 2 == 1 {
                p1.fill_rounded_rect(MARGIN, y - 2.5, CONTENT_W, 15.0, 4.0, pal.surface);
            }
            for c in 0..2 {
                let idx = r * 2 + c;
                if idx >= max_specs {
                    continue;
                }
                let (lbl, val) = &specs[idx];
                let sx = MARGIN + 6.0 + (c as f32) * (col_w + 14.0);
                p1.text(
                    sx,
                    y,
                    &truncate_to_width(&format!("{lbl}:"), 88.0, 8.0, true),
                    "F2",
                    8.0,
                    pal.muted,
                );
                p1.text(
                    sx + 91.0,
                    y,
                    &truncate_to_width(val, col_w - 97.0, 8.2, false),
                    "F1",
                    8.2,
                    pal.text,
                );
            }
            y += 15.5;
        }
        y += 6.0;
    }

    // UBICACIÓN EN MAPA justo debajo de Especificaciones Principales (con mapa visual real)
    if let Some((mname, mw, mh)) = &map_img {
        if y + 115.0 < PAGE_H - 64.0 {
            y = p1.draw_section_heading(MARGIN, y, "UBICACIÓN EN MAPA", &pal);
            let card_h = 92.0;
            p1.rounded_card(MARGIN, y, CONTENT_W, card_h, 9.0, pal.surface, pal.border);
            let img_w = CONTENT_W * 0.64;
            p1.draw_image_rounded_cover(
                mname,
                *mw,
                *mh,
                MARGIN + 5.0,
                y + 5.0,
                img_w,
                card_h - 10.0,
                7.0,
                pal.border,
            );
            let tx = MARGIN + img_w + 16.0;
            let tw = CONTENT_W - img_w - 26.0;
            p1.draw_map_pin(tx + 5.0, y + 20.0, 5.2, pal.emerald, pal.white);
            p1.text(
                tx + 16.0,
                y + 15.0,
                &truncate_to_width(&address, tw - 16.0, 9.0, true),
                "F2",
                9.0,
                pal.primary,
            );
            if !location.is_empty() {
                p1.text(
                    tx + 16.0,
                    y + 30.0,
                    &truncate_to_width(&location, tw - 16.0, 8.2, false),
                    "F1",
                    8.2,
                    pal.muted,
                );
            }
            if let (Some(lat), Some(lng)) = (lat_opt, lng_opt) {
                p1.text(tx, y + 54.0, "Coordenadas GPS", "F2", 7.2, pal.muted);
                p1.text(tx, y + 65.0, &format!("{lat:.5}, {lng:.5}"), "F1", 8.0, pal.text);
            }
            y += card_h + 11.0;
        }
    } else if let (Some(lat), Some(lng)) = (lat_opt, lng_opt) {
        if y + 55.0 < PAGE_H - 64.0 {
            y = p1.draw_section_heading(MARGIN, y, "UBICACIÓN EN MAPA", &pal);
            let card_h = 34.0;
            p1.rounded_card(MARGIN, y, CONTENT_W, card_h, 8.0, pal.surface, pal.border);
            p1.draw_map_pin(MARGIN + 18.0, y + 15.0, 5.2, pal.emerald, pal.white);
            p1.text(
                MARGIN + 32.0,
                y + 7.5,
                &truncate_to_width(&format!("{address} · {location}"), CONTENT_W - 165.0, 8.6, true),
                "F2",
                8.6,
                pal.primary,
            );
            p1.text(
                MARGIN + 32.0,
                y + 19.5,
                "Ubicación georreferenciada",
                "F1",
                7.4,
                pal.muted,
            );
            p1.text_right(
                PAGE_W - MARGIN - 12.0,
                y + 12.5,
                &format!("{lat:.5}, {lng:.5}"),
                "F2",
                8.0,
                pal.emerald,
            );
            y += card_h + 11.0;
        }
    }

    // Servicios en chips redondeados (si hay espacio en P1)
    if !services.is_empty() && y + 38.0 < PAGE_H - 68.0 {
        y = p1.draw_section_heading(MARGIN, y, "SERVICIOS E INFRAESTRUCTURA", &pal);
        let mut cx = MARGIN;
        let chip_h = 16.0;
        let chip_gap = 6.0;
        let mut rows_used = 1usize;
        for srv in &services {
            let txt_w = estimate_text_width(srv, 7.6, true);
            let chip_w = (txt_w + 18.0).min(CONTENT_W);
            if cx + chip_w > PAGE_W - MARGIN {
                if rows_used >= 2 {
                    break;
                }
                cx = MARGIN;
                y += chip_h + 5.0;
                rows_used += 1;
            }
            p1.fill_rounded_rect(cx, y, chip_w, chip_h, 8.0, pal.emerald_soft);
            p1.stroke_rounded_rect(cx, y, chip_w, chip_h, 8.0, pal.emerald.lighten(0.55), 0.5);
            p1.text(
                cx + 9.0,
                y + 3.8,
                &truncate_to_width(srv, chip_w - 14.0, 7.6, true),
                "F2",
                7.6,
                pal.primary,
            );
            cx += chip_w + chip_gap;
        }
        y += chip_h + 11.0;
    }

    // Descripción comercial con Markdown (incluye líneas ---)
    let md_lines = if !desc.is_empty() {
        layout_markdown_lines(&desc, CONTENT_W, 8.9)
    } else {
        Vec::new()
    };

    let max_y_p1 = PAGE_H - 62.0;
    let mut desc_consumed = 0usize;
    if !md_lines.is_empty() && y + 36.0 < max_y_p1 {
        y = p1.draw_section_heading(MARGIN, y, "DESCRIPCIÓN COMERCIAL", &pal);
        let (_new_y, taken) = draw_styled_lines(
            &mut p1,
            MARGIN,
            y,
            max_y_p1,
            &md_lines,
            8.9,
            12.4,
            &pal,
        );
        desc_consumed = taken;
    }

    // Solo crear páginas de continuación si realmente quedan líneas no vacías
    let remaining_md = &md_lines[desc_consumed..];
    let mut cont_pages: Vec<PageCanvas> = Vec::new();
    let mut md_idx = 0usize;
    while md_idx < remaining_md.len() {
        // Saltar espaciadores sueltos al inicio de página
        while md_idx < remaining_md.len() && matches!(remaining_md[md_idx], StyledLine::Spacer) {
            md_idx += 1;
        }
        if md_idx >= remaining_md.len() {
            break;
        }
        let mut pc = PageCanvas::new();
        draw_compact_continuation_header(&mut pc, &pal, &address, &price_txt);
        let cy = pc.draw_section_heading(MARGIN, MARGIN + 52.0, "DESCRIPCIÓN COMERCIAL", &pal);
        let (_ny, taken) = draw_styled_lines(
            &mut pc,
            MARGIN,
            cy,
            PAGE_H - 66.0,
            &remaining_md[md_idx..],
            9.1,
            12.8,
            &pal,
        );
        if taken == 0 {
            break;
        }
        md_idx += taken;
        cont_pages.push(pc);
    }

    // Galería adaptativa centrada horizontalmente
    let gallery_pages = build_adaptive_gallery_pages(&gallery_imgs);
    let total_pages = 1 + cont_pages.len() + gallery_pages.len();

    draw_footer(&mut p1, &pal, &broker_agency, &broker_cred, legal_note, 1, total_pages);
    doc.push_page(p1.finish());

    let mut cur_page = 2usize;
    for mut pc in cont_pages {
        draw_footer(&mut pc, &pal, &broker_agency, &broker_cred, legal_note, cur_page, total_pages);
        doc.push_page(pc.finish());
        cur_page += 1;
    }

    for rows in gallery_pages {
        let mut pg = PageCanvas::new();
        draw_compact_continuation_header(&mut pg, &pal, &format!("GALERÍA — {address}"), &price_txt);
        let mut gy = MARGIN + 52.0;
        let row_gap = 12.0;
        for row in rows {
            let count = row.items.len();
            if count == 0 {
                continue;
            }
            let col_gap = 10.0;
            let cell_w = (CONTENT_W - col_gap * ((row.target_cols - 1) as f32)) / (row.target_cols as f32);
            let total_row_w = cell_w * (count as f32) + col_gap * ((count - 1) as f32);
            // Centrar la fila a lo ancho del bloque
            let start_x = MARGIN + (CONTENT_W - total_row_w) * 0.5;
            for (ci, (iname, iw, ih)) in row.items.iter().enumerate() {
                let cx = start_x + (ci as f32) * (cell_w + col_gap);
                pg.draw_image_rounded_cover(
                    iname,
                    *iw,
                    *ih,
                    cx,
                    gy,
                    cell_w,
                    row.height,
                    9.0,
                    pal.border,
                );
            }
            gy += row.height + row_gap;
        }
        draw_footer(&mut pg, &pal, &broker_agency, &broker_cred, legal_note, cur_page, total_pages);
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

// =========================================================================
// 2. PDF EXPOSICIÓN DE SEGUIMIENTO (PROPIETARIOS)
// =========================================================================

struct VisitRow {
    from: String,
    to: String,
    source: String,
    days: i64,
    count: i64,
    delta: Option<i64>,
}

struct ChannelRow {
    key: String,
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

fn channel_bar_color(key: &str, pal: &Palette) -> Rgb {
    match key {
        "red_coincidencias" => Rgb::from_hex("#1D6FA5", pal.accent),
        "red_agentes" => Rgb::from_hex("#4F46E5", pal.accent),
        "otras_inmob" => Rgb::from_hex("#7C3AED", pal.accent),
        "redes_email" => Rgb::from_hex("#DB2777", pal.danger),
        "web" => Rgb::from_hex("#0891B2", pal.accent),
        "cartel" => Rgb::from_hex("#D97706", pal.gold),
        "propios" => Rgb::from_hex("#0D8A5E", pal.emerald),
        _ => pal.accent,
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
    canvas.rounded_card(x, y_top, w, h, 11.0, pal.white, pal.border);
    canvas.text(x + 18.0, y_top + 14.0, title, "F2", 9.5, pal.primary);

    let leg_y = y_top + 12.0;
    let l1_x = x + w - 168.0;
    canvas.fill_rounded_rect(l1_x, leg_y, 72.0, 15.0, 7.5, pal.emerald_soft);
    canvas.fill_circle(l1_x + 10.0, leg_y + 7.5, 3.2, pal.emerald);
    canvas.text(l1_x + 18.0, leg_y + 3.5, "Consultas", "F2", 7.4, pal.emerald);

    let l2_x = x + w - 88.0;
    canvas.fill_rounded_rect(l2_x, leg_y, 70.0, 15.0, 7.5, pal.danger.lighten(0.88));
    canvas.fill_circle(l2_x + 10.0, leg_y + 7.5, 3.2, pal.danger);
    canvas.text(l2_x + 18.0, leg_y + 3.5, "Muestras", "F2", 7.4, pal.danger);

    let plot_x = x + 38.0;
    let plot_w = w - 58.0;
    let plot_top = y_top + 44.0;
    let plot_h = h - 76.0;
    let base_y = plot_top + plot_h;

    if rows.is_empty() {
        canvas.text_center(
            x + w * 0.5,
            plot_top + plot_h * 0.45,
            "Sin datos mensuales registrados",
            "F3",
            9.0,
            pal.muted,
        );
        return;
    }

    let max_val = rows
        .iter()
        .flat_map(|r| [r.inquiries, r.showings])
        .max()
        .unwrap_or(1)
        .max(1) as f32;

    for step in 1..=3 {
        let gy = base_y - (plot_h * (step as f32) / 3.0);
        canvas.dashed_hline(plot_x, plot_x + plot_w, gy, pal.grid, 0.6);
        let gv = ((max_val * (step as f32) / 3.0).round() as i64).to_string();
        canvas.text_right(plot_x - 6.0, gy - 4.0, &gv, "F1", 7.2, pal.muted);
    }
    canvas.hline(plot_x, plot_x + plot_w, base_y, pal.border, 0.85);

    let slice = &rows[rows.len().saturating_sub(12)..];
    let slot_w = plot_w / (slice.len() as f32);
    let bar_w = (slot_w * 0.30).clamp(8.0, 22.0);
    for (i, r) in slice.iter().enumerate() {
        let cx = plot_x + (i as f32) * slot_w + slot_w * 0.5;
        let h_inq = ((r.inquiries.max(0) as f32) / max_val) * plot_h;
        let h_sho = ((r.showings.max(0) as f32) / max_val) * plot_h;
        if h_inq > 0.5 {
            canvas.fill_gradient_bar(
                cx - bar_w - 2.0,
                base_y - h_inq,
                bar_w,
                h_inq,
                4.5,
                pal.emerald.lighten(0.18),
                pal.emerald.darken(0.12),
            );
            canvas.text_center_unclamped(
                cx - bar_w * 0.5 - 2.0,
                base_y - h_inq - 11.0,
                &r.inquiries.to_string(),
                "F2",
                7.2,
                pal.emerald,
            );
        }
        if h_sho > 0.5 {
            canvas.fill_gradient_bar(
                cx + 2.0,
                base_y - h_sho,
                bar_w,
                h_sho,
                4.5,
                pal.danger.lighten(0.16),
                pal.danger.darken(0.10),
            );
            canvas.text_center_unclamped(
                cx + bar_w * 0.5 + 2.0,
                base_y - h_sho - 11.0,
                &r.showings.to_string(),
                "F2",
                7.2,
                pal.danger,
            );
        }
        canvas.text_center_unclamped(
            cx,
            base_y + 8.0,
            &truncate_to_width(&r.month, slot_w - 4.0, 7.4, false),
            "F1",
            7.4,
            pal.muted,
        );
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
    canvas.rounded_card(x, y_top, w, h, 11.0, pal.white, pal.border);
    canvas.text(x + 18.0, y_top + 14.0, title, "F2", 9.5, pal.primary);

    let plot_x = x + 38.0;
    let plot_w = w - 58.0;
    let plot_top = y_top + 42.0;
    let plot_h = h - 74.0;
    let base_y = plot_top + plot_h;

    for step in [25, 50, 75, 100] {
        let gy = base_y - (plot_h * (step as f32) / 100.0);
        canvas.dashed_hline(plot_x, plot_x + plot_w, gy, pal.grid, 0.6);
        canvas.text_right(plot_x - 6.0, gy - 4.0, &format!("{step}%"), "F1", 7.0, pal.muted);
    }
    canvas.hline(plot_x, plot_x + plot_w, base_y, pal.border, 0.85);

    if rows.is_empty() {
        return;
    }
    let slot_w = plot_w / (rows.len() as f32);
    let bar_w = (slot_w * 0.48).clamp(14.0, 34.0);
    for (i, r) in rows.iter().enumerate() {
        let cx = plot_x + (i as f32) * slot_w + slot_w * 0.5;
        let pct_clamped = (r.pct as f32).clamp(0.0, 100.0);
        let bh = (pct_clamped / 100.0) * plot_h;
        let col = channel_bar_color(&r.key, pal);
        if bh > 0.5 {
            canvas.fill_gradient_bar(
                cx - bar_w * 0.5,
                base_y - bh,
                bar_w,
                bh,
                5.5,
                col.lighten(0.22),
                col.darken(0.08),
            );
        }
        canvas.text_center_unclamped(
            cx,
            (base_y - bh - 11.0).max(plot_top - 4.0),
            &format!("{}%", r.pct.round() as i64),
            "F2",
            7.4,
            col,
        );
        canvas.text_center_unclamped(cx, base_y + 8.0, &r.short_label, "F1", 7.2, pal.muted);
    }
}

pub fn export_exposure_pdf(
    st: &WorkspaceStorage,
    _cfg: &HadronConfig,
    code: &str,
    _theme_override: Option<BrandTheme>,
) -> Result<PdfExportResult, String> {
    let db = st.load_database()?;
    let prop = find_property_by_code(&db, code)
        .ok_or_else(|| format!("No se encontró la propiedad '{code}'."))?;

    let pal = Palette::editorial();
    let mut doc = PdfDoc::new();

    // Primera foto de la propiedad para avatar circular en encabezado superior
    let avatar_img = collect_clean_photo_paths(&st.root, prop)
        .first()
        .and_then(|p| doc.add_image_from_file(p, 320, 320, (246, 248, 251), 85));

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
    let valuation_preset = str_field(&tracking, "valuationPreset").trim().to_lowercase();

    // 1) Visit periods
    let mut raw_vps = tracking
        .get("visitPeriods")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    raw_vps.sort_by(|a, b| str_field(a, "from").cmp(&str_field(b, "from")));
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
        ("red_coincidencias", "Coincidencias en la Red Inmobiliaria", "Red Coinc."),
        ("red_agentes", "Consultas de la Red de Colegas", "Red Agentes"),
        ("otras_inmob", "Consultas de otras inmobiliarias", "Otras Inmob."),
        ("redes_email", "E-mail, newsletter y redes sociales", "Redes/Email"),
        ("web", "Consultas de la Web y portales", "Web"),
        ("cartel", "Consultas por cartel en vía pública", "Cartel"),
        ("propios", "Clientes propios y cartera directa", "Propios"),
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
            key: k.to_string(),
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
    let mut y = MARGIN;

    let hdr_h = 64.0;
    p1.fill_gradient_header(MARGIN, y, CONTENT_W, hdr_h, 12.0, &pal);

    // Miniatura circular de la primera foto de la propiedad en el encabezado
    let text_left_x = if let Some((aname, aw, ah)) = &avatar_img {
        p1.draw_image_circle(aname, *aw, *ah, MARGIN + 36.0, y + hdr_h * 0.5, 22.0, pal.white);
        MARGIN + 70.0
    } else {
        MARGIN + 16.0
    };

    p1.text(
        text_left_x,
        y + 13.0,
        "INFORME DE EXPOSICIÓN COMERCIAL",
        "F2",
        7.8,
        pal.accent_on_dark,
    );
    let title_str = if prop_code.trim().is_empty() {
        address.clone()
    } else {
        format!("{address} — {prop_code}")
    };
    let max_title_w = (PAGE_W - MARGIN - 145.0) - text_left_x;
    p1.text(
        text_left_x,
        y + 28.0,
        &truncate_to_width(&title_str, max_title_w.max(180.0), 13.8, true),
        "F2",
        13.8,
        pal.white,
    );
    p1.text_right(
        PAGE_W - MARGIN - 16.0,
        y + 14.0,
        &format!("Emisión: {today}"),
        "F1",
        8.2,
        Rgb { r: 0.84, g: 0.88, b: 0.92 },
    );
    let st_w = (estimate_text_width(&market_status, 8.0, true) + 18.0).clamp(58.0, 125.0);
    p1.fill_rounded_rect(
        PAGE_W - MARGIN - 16.0 - st_w,
        y + 32.0,
        st_w,
        16.5,
        8.2,
        pal.emerald,
    );
    p1.text_center_unclamped(
        PAGE_W - MARGIN - 16.0 - st_w * 0.5,
        y + 36.0,
        &market_status,
        "F2",
        8.0,
        pal.white,
    );
    y += hdr_h + 10.0;

    // 4 KPI Cards
    let gap = 9.0;
    let kpi_w = (CONTENT_W - gap * 3.0) / 4.0;
    let kpi_colors = [pal.primary, pal.accent, pal.emerald, pal.danger];
    for (idx, kpi) in kpis.iter().enumerate() {
        let kx = MARGIN + (idx as f32) * (kpi_w + gap);
        p1.rounded_card(kx, y, kpi_w, 54.0, 9.0, pal.surface, pal.border);
        p1.fill_rounded_rect(kx + 10.0, y + 7.0, 22.0, 3.0, 1.5, kpi_colors[idx]);
        p1.text(kx + 10.0, y + 13.0, &kpi.label, "F2", 6.8, pal.muted);
        p1.text(kx + 10.0, y + 23.0, &kpi.value, "F2", 14.5, kpi_colors[idx]);
        p1.text(
            kx + 10.0,
            y + 40.0,
            &truncate_to_width(&kpi.sub, kpi_w - 18.0, 7.1, false),
            "F1",
            7.1,
            pal.muted,
        );
    }
    y += 66.0;

    // Sección 1: Ficha del inmueble y comercialización
    y = p1.draw_section_heading(MARGIN, y, "1. FICHA DEL INMUEBLE Y COMERCIALIZACIÓN", &pal);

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
    let sign_placed = if str_field(&tracking, "signPlaced").is_empty() {
        "SI".to_string()
    } else {
        str_field(&tracking, "signPlaced")
    };
    let dates_line = format!(
        "{} al {}",
        if str_field(&tracking, "startDate").is_empty() { "—".to_string() } else { str_field(&tracking, "startDate") },
        if str_field(&tracking, "endDate").is_empty() { "—".to_string() } else { str_field(&tracking, "endDate") }
    );
    let app_str = if app_p > 0.0 {
        format!("U$D {}", format_thousands(app_p.round() as i64))
    } else {
        "—".to_string()
    };
    let pub_str = if pub_p > 0.0 {
        format!("U$D {}", format_thousands(pub_p.round() as i64))
    } else {
        format_price_summary(prop)
    };

    let h_gap = 8.0;
    let hi_w = (CONTENT_W - h_gap * 2.0) / 3.0;
    let hi_h = 44.0;
    let highlights = [
        ("TASADO / PUBLICADO", format!("{app_str} / {pub_str}"), format!("Desvío: {excedido:+.1}%"), pal.emerald, pal.emerald_soft),
        ("AUTORIZACIÓN Y CARTEL", auth_line, format!("Cartel colocado: {sign_placed}"), pal.accent, pal.accent_soft),
        ("VIGENCIA COMERCIAL", dates_line, format!("Estatus: {market_status}"), pal.primary, pal.surface),
    ];
    for (idx, (lbl, val, sub, col, bg)) in highlights.iter().enumerate() {
        let hx = MARGIN + (idx as f32) * (hi_w + h_gap);
        p1.rounded_card(hx, y, hi_w, hi_h, 8.0, bg.mix(pal.white, 0.35), pal.border);
        p1.text(hx + 9.0, y + 6.5, lbl, "F2", 6.6, pal.muted);
        let vsz = fit_font_size(val, hi_w - 16.0, 9.2, 7.2, true);
        p1.text(hx + 9.0, y + 17.0, &truncate_to_width(val, hi_w - 16.0, vsz, true), "F2", vsz, *col);
        p1.text(hx + 9.0, y + 31.0, &truncate_to_width(sub, hi_w - 16.0, 7.2, false), "F1", 7.2, pal.muted);
    }
    y += hi_h + 8.0;

    let loc_ref = {
        let l = str_field(prop, "location");
        if l.is_empty() { "—".to_string() } else { l }
    };
    let ref_rows = [
        ("Propietario", owner, "Tipología / Op.", format!("{ptype} · {op}")),
        ("Dirección", address.clone(), "Localidad", loc_ref),
    ];
    let ref_h = 52.0;
    p1.rounded_card(MARGIN, y, CONTENT_W, ref_h, 8.0, pal.white, pal.border);
    let half_w = CONTENT_W * 0.5;
    let mut ry = y + 6.0;
    for (k1, v1, k2, v2) in &ref_rows {
        p1.text(MARGIN + 10.0, ry, k1, "F2", 7.6, pal.muted);
        p1.text(MARGIN + 78.0, ry, &truncate_to_width(v1, half_w - 86.0, 7.9, true), "F2", 7.9, pal.text);
        p1.text(MARGIN + half_w + 6.0, ry, k2, "F2", 7.6, pal.muted);
        p1.text(MARGIN + half_w + 78.0, ry, &truncate_to_width(v2, half_w - 86.0, 7.9, false), "F1", 7.9, pal.text);
        ry += 15.0;
    }
    let sup_srv = {
        let s1 = str_field(prop, "surfaces").replace('\n', " · ");
        let s2 = str_field(prop, "services").replace('\n', ", ");
        match (s1.trim().is_empty(), s2.trim().is_empty()) {
            (false, false) => format!("{s1}  |  Servicios: {s2}"),
            (false, true) => s1,
            (true, false) => format!("Servicios: {s2}"),
            (true, true) => "—".to_string(),
        }
    };
    p1.text(MARGIN + 10.0, ry, "Sup. / Serv.", "F2", 7.6, pal.muted);
    p1.text(
        MARGIN + 78.0,
        ry,
        &truncate_to_width(&sup_srv, CONTENT_W - 88.0, 7.7, false),
        "F1",
        7.7,
        pal.text,
    );
    y += ref_h + 13.0;

    // Sección 2: Control cronológico de visitas web
    y = p1.draw_section_heading(MARGIN, y, "2. CONTROL CRONOLÓGICO DE VISITAS WEB", &pal);
    p1.fill_rounded_rect(MARGIN, y, CONTENT_W, 17.0, 5.0, pal.surface);
    p1.text(MARGIN + 8.0, y + 4.5, "Desde", "F2", 7.5, pal.primary);
    p1.text(MARGIN + 82.0, y + 4.5, "Hasta", "F2", 7.5, pal.primary);
    p1.text(MARGIN + 158.0, y + 4.5, "Origen", "F2", 7.5, pal.primary);
    p1.text_right(MARGIN + 365.0, y + 4.5, "Días", "F2", 7.5, pal.primary);
    p1.text_right(MARGIN + 445.0, y + 4.5, "Visitas", "F2", 7.5, pal.primary);
    p1.text_right(PAGE_W - MARGIN - 8.0, y + 4.5, "Variación", "F2", 7.5, pal.primary);
    y += 18.0;

    if vps.is_empty() {
        p1.text_center(PAGE_W * 0.5, y + 4.5, "Sin períodos registrados", "F3", 8.0, pal.muted);
        y += 18.0;
    } else {
        for (i, vp) in vps.iter().take(9).enumerate() {
            if i % 2 == 1 {
                p1.fill_rect(MARGIN, y, CONTENT_W, 15.0, pal.surface);
            }
            p1.text(MARGIN + 8.0, y + 3.5, &vp.from, "F1", 7.6, pal.text);
            p1.text(MARGIN + 82.0, y + 3.5, &vp.to, "F1", 7.6, pal.text);
            p1.text(MARGIN + 158.0, y + 3.5, &truncate_to_width(&vp.source, 145.0, 7.6, false), "F1", 7.6, pal.text);
            p1.text_right(MARGIN + 365.0, y + 3.5, &vp.days.to_string(), "F1", 7.6, pal.text);
            p1.text_right(MARGIN + 445.0, y + 3.5, &format_thousands(vp.count), "F2", 7.6, pal.text);
            let d_txt = match vp.delta {
                Some(d) if d > 0 => format!("+{d}"),
                Some(d) => d.to_string(),
                None => "—".to_string(),
            };
            p1.text_right(PAGE_W - MARGIN - 8.0, y + 3.5, &d_txt, "F1", 7.6, pal.muted);
            y += 15.0;
        }
    }
    p1.fill_rounded_rect(MARGIN, y + 1.0, CONTENT_W, 18.0, 5.0, pal.accent_soft);
    p1.text(MARGIN + 8.0, y + 5.5, "TOTAL GENERAL DE VISITAS WEB", "F2", 7.7, pal.primary);
    p1.text_right(MARGIN + 365.0, y + 5.5, &total_days.to_string(), "F2", 7.7, pal.primary);
    p1.text_right(MARGIN + 445.0, y + 5.5, &format_thousands(total_visits), "F2", 7.7, pal.primary);
    p1.text_right(PAGE_W - MARGIN - 8.0, y + 5.5, &format!("{clicks_day:.2} / día"), "F2", 7.7, pal.accent);
    y += 29.0;

    // Sección 3: Distribución de consultas por canal con ÍCONOS VECTORIALES MINIMALISTAS
    y = p1.draw_section_heading(MARGIN, y, "3. DISTRIBUCIÓN DE CONSULTAS POR CANAL", &pal);
    p1.fill_rounded_rect(MARGIN, y, CONTENT_W, 17.0, 5.0, pal.surface);
    p1.text(MARGIN + 8.0, y + 4.5, "Medio / Canal", "F2", 7.5, pal.primary);
    p1.text_right(MARGIN + 325.0, y + 4.5, "Últ. mes", "F2", 7.5, pal.primary);
    p1.text_right(MARGIN + 390.0, y + 4.5, "Acum. ant.", "F2", 7.5, pal.primary);
    p1.text_right(MARGIN + 445.0, y + 4.5, "Total", "F2", 7.5, pal.primary);
    p1.text_right(PAGE_W - MARGIN - 8.0, y + 4.5, "Participación", "F2", 7.5, pal.primary);
    y += 18.5;

    for (i, ch) in ch_rows.iter().enumerate() {
        if i % 2 == 1 {
            p1.fill_rect(MARGIN, y, CONTENT_W, 17.0, pal.surface);
        }
        p1.draw_channel_icon(MARGIN + 6.0, y + 8.5, &ch.key, &pal);
        p1.text(
            MARGIN + 24.0,
            y + 4.5,
            &truncate_to_width(&ch.label, 250.0, 7.6, false),
            "F1",
            7.6,
            pal.text,
        );
        p1.text_right(MARGIN + 325.0, y + 4.5, &ch.lm.to_string(), "F1", 7.6, pal.text);
        p1.text_right(MARGIN + 390.0, y + 4.5, &ch.pa.to_string(), "F1", 7.6, pal.text);
        p1.text_right(MARGIN + 445.0, y + 4.5, &ch.total.to_string(), "F2", 7.6, pal.primary);

        let bar_x = MARGIN + 455.0;
        let bar_max_w = 34.0;
        p1.fill_rounded_rect(bar_x, y + 6.2, bar_max_w, 4.5, 2.2, pal.grid);
        let fill_w = ((ch.pct as f32).clamp(0.0, 100.0) / 100.0) * bar_max_w;
        if fill_w > 0.5 {
            p1.fill_rounded_rect(bar_x, y + 6.2, fill_w.max(3.5), 4.5, 2.2, channel_bar_color(&ch.key, &pal));
        }
        p1.text_right(PAGE_W - MARGIN - 8.0, y + 4.5, &format!("{}%", ch.pct.round() as i64), "F2", 7.5, pal.muted);
        y += 17.0;
    }
    p1.fill_rounded_rect(MARGIN, y + 1.0, CONTENT_W, 18.0, 5.0, pal.emerald_soft);
    p1.text(MARGIN + 8.0, y + 5.5, "TOTAL CONSULTAS RECIBIDAS", "F2", 7.7, pal.primary);
    p1.text_right(MARGIN + 325.0, y + 5.5, &tot_lm.to_string(), "F2", 7.7, pal.primary);
    p1.text_right(MARGIN + 390.0, y + 5.5, &tot_pa.to_string(), "F2", 7.7, pal.primary);
    p1.text_right(MARGIN + 445.0, y + 5.5, &total_inq.to_string(), "F2", 7.7, pal.primary);
    p1.text_right(PAGE_W - MARGIN - 8.0, y + 5.5, "100%", "F2", 7.7, pal.emerald);

    let url_footer = {
        let u = str_field(prop, "url");
        if u.trim().is_empty() {
            "Informe de Exposición Comercial".to_string()
        } else {
            format!("Publicación: {u}")
        }
    };
    draw_footer(&mut p1, &pal, &url_footer, "", "", 1, 2);
    doc.push_page(p1.finish());

    // ================= PÁGINA 2 =================
    let mut p2 = PageCanvas::new();
    let mut y2 = MARGIN;

    p2.fill_gradient_header(MARGIN, y2, CONTENT_W, 44.0, 10.0, &pal);
    p2.text(
        MARGIN + 16.0,
        y2 + 15.0,
        &truncate_to_width(&format!("EVOLUCIÓN Y ANÁLISIS COMERCIAL — {address}"), CONTENT_W - 150.0, 11.5, true),
        "F2",
        11.5,
        pal.white,
    );
    p2.text_right(
        PAGE_W - MARGIN - 16.0,
        y2 + 16.0,
        &format!("Emisión: {today}"),
        "F1",
        8.5,
        pal.accent_on_dark,
    );
    y2 += 56.0;

    draw_grouped_bar_chart(
        &mut p2,
        &pal,
        MARGIN,
        y2,
        CONTENT_W,
        228.0,
        "CONTROL MENSUAL DE CONSULTAS Y MUESTRAS",
        &monthly,
    );
    y2 += 244.0;

    draw_channel_pct_chart(
        &mut p2,
        &pal,
        MARGIN,
        y2,
        CONTENT_W,
        214.0,
        "DISTRIBUCIÓN PORCENTUAL DE CONSULTAS POR CANAL (%)",
        &ch_rows,
    );
    y2 += 230.0;

    // Tarjeta de Análisis de Mercado y Conversión (respeta opción "Ninguna")
    let hide_notes = valuation_preset == "none";
    let card_h = if hide_notes { 92.0 } else { 196.0 };
    p2.rounded_card(MARGIN, y2, CONTENT_W, card_h, 11.0, pal.white, pal.border);
    p2.fill_rounded_rect(MARGIN + 16.0, y2 + 15.0, 3.5, 11.0, 1.6, pal.gold);
    p2.text(MARGIN + 25.0, y2 + 14.0, "ANÁLISIS DE MERCADO Y CONVERSIÓN", "F2", 9.5, pal.primary);

    let pill_gap = 10.0;
    let col3 = (CONTENT_W - 32.0 - pill_gap * 2.0) / 3.0;
    let rates = [
        ("Visitas -> Consultas", format!("{conv_vis_inq:.2}%"), pal.accent, pal.accent_soft),
        ("Consultas -> Muestras", format!("{conv_inq_show:.1}%"), pal.emerald, pal.emerald_soft),
        ("Desvío Pub. vs. Tasado", format!("{excedido:+.1}%"), pal.primary, pal.surface),
    ];
    for (i, (lbl, val, col, bg)) in rates.iter().enumerate() {
        let rx = MARGIN + 16.0 + (i as f32) * (col3 + pill_gap);
        p2.rounded_card(rx, y2 + 34.0, col3, 42.0, 8.0, *bg, pal.border);
        p2.text(rx + 10.0, y2 + 41.0, lbl, "F1", 7.6, pal.muted);
        p2.text(rx + 10.0, y2 + 53.0, val, "F2", 14.0, *col);
    }

    if !hide_notes {
        p2.text(MARGIN + 16.0, y2 + 88.0, "Observaciones de tasación y estrategia comercial:", "F2", 8.5, pal.primary);
        let val_notes = {
            let vn = str_field(prop, "valuationNotes");
            if vn.trim().is_empty() {
                "Sin observaciones adicionales cargadas. Se recomienda revisar el posicionamiento de precio frente a comparables activos si la conversión de visitas a consultas se mantiene por debajo del 2%.".to_string()
            } else {
                vn
            }
        };
        let _ = p2.text_wrapped(
            MARGIN + 16.0,
            y2 + 104.0,
            CONTENT_W - 32.0,
            &val_notes,
            "F1",
            8.8,
            12.8,
            pal.text,
            6,
        );
    }

    draw_footer(
        &mut p2,
        &pal,
        "Informe de Exposición Comercial",
        "Seguimiento de posicionamiento y consultas para el propietario",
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
    fn dynamic_kpis_land_shows_clean_measures_and_operation_or_orientation() {
        let prop = json!({
            "propertyType": "Terreno",
            "operationType": "Venta",
            "location": "Funes, Santa Fe",
            "surfaces": "Terreno: 15 x 40 m (600 m2) · Sup. Total: 600 m2",
            "features": "Medidas: 15 x 40 m (600 m2)\nOrientación: Norte",
            "aptCredit": true
        });
        let kpis = compute_dynamic_kpis(&prop);
        assert_eq!(kpis[0].label, "SUP. TOTAL");
        assert!(kpis[0].value.contains("600"));
        assert_eq!(kpis[1].label, "MEDIDAS");
        assert_eq!(kpis[1].value, "15 x 40 m");
        assert!(!kpis[1].value.contains("600"));
        assert_eq!(kpis[2].label, "ORIENTACIÓN");
        assert_eq!(kpis[2].value, "Norte");
    }

    #[test]
    fn markdown_parser_handles_bold_bullets_and_hr() {
        let md = "## Destacados\n- **Excelente** ubicación\n---\nTexto plano.";
        let lines = layout_markdown_lines(md, 400.0, 9.0);
        assert!(lines.iter().any(|l| matches!(l, StyledLine::Rule)));
        assert!(matches!(lines[0], StyledLine::Heading(_)));
    }

    #[test]
    fn strip_web_links_removes_urls_and_ficha_lines() {
        let raw = "Hermosa casa.\nFicha web: portal.ejemplo/123\nMás info en www.ejemplo.com";
        let clean = strip_web_links_from_description(raw);
        assert!(!clean.contains("Ficha web"));
        assert!(!clean.contains("www.ejemplo.com"));
        assert!(clean.contains("Hermosa casa."));
    }

    #[test]
    fn pdf_builder_emits_valid_pdf_14_binary() {
        let mut doc = PdfDoc::new();
        let mut pg = PageCanvas::new();
        let pal = Palette::editorial();
        pg.fill_gradient_header(MARGIN, MARGIN, CONTENT_W, 44.0, 10.0, &pal);
        pg.text(MARGIN + 10.0, MARGIN + 14.0, "Prueba Español: áéíóú ñÑ U$D 120.000", "F2", 12.0, pal.white);
        doc.push_page(pg.finish());
        let bytes = doc.build_bytes();
        assert!(bytes.starts_with(b"%PDF-1.4\n"));
        let tail = String::from_utf8_lossy(&bytes[bytes.len().saturating_sub(64)..]);
        assert!(tail.contains("startxref"));
        assert!(tail.contains("%%EOF"));
    }
}
