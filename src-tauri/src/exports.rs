use crate::storage::WorkspaceStorage;
use chrono::{DateTime, Local};
use rust_xlsxwriter::{
    Chart, ChartType, Color, Format, FormatAlign, FormatBorder, Workbook, Worksheet,
};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;

// Paleta Cupertino Ejecutiva HADRON (paridad estética v0.6.8)
const NAVY: u32 = 0x1C1C1E;
const SLATE_DARK: u32 = 0x2C2C2E;
const SLATE_LIGHT: u32 = 0xF2F2F7;
const ZEBRA: u32 = 0xF9F9FB;
const EMERALD_BG: u32 = 0xE8F8EE;
const EMERALD_TXT: u32 = 0x1D7A36;
const BLUE_ACCENT: u32 = 0x0A84FF;
const BORDER_COLOR: u32 = 0xD1D1D6;
const TEXT_BODY: u32 = 0x1E293B;
const TEXT_MUTED: u32 = 0x64748B;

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

fn nested_str(v: &Value, k1: &str, k2: &str) -> String {
    v.get(k1)
        .and_then(|o| o.get(k2))
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string()
}

fn fmt_banner() -> Format {
    Format::new()
        .set_font_name("Segoe UI")
        .set_font_size(14)
        .set_bold()
        .set_font_color(Color::White)
        .set_background_color(Color::RGB(NAVY))
        .set_align(FormatAlign::Left)
        .set_align(FormatAlign::VerticalCenter)
}

fn fmt_subtitle() -> Format {
    Format::new()
        .set_font_name("Segoe UI")
        .set_font_size(10)
        .set_italic()
        .set_font_color(Color::RGB(TEXT_MUTED))
        .set_background_color(Color::RGB(SLATE_LIGHT))
        .set_align(FormatAlign::Left)
        .set_align(FormatAlign::VerticalCenter)
}

fn fmt_section() -> Format {
    Format::new()
        .set_font_name("Segoe UI")
        .set_font_size(11)
        .set_bold()
        .set_font_color(Color::RGB(NAVY))
        .set_background_color(Color::RGB(SLATE_LIGHT))
        .set_border_bottom(FormatBorder::Medium)
        .set_border_color(Color::RGB(NAVY))
        .set_align(FormatAlign::VerticalCenter)
}

fn fmt_header() -> Format {
    Format::new()
        .set_font_name("Segoe UI")
        .set_font_size(10)
        .set_bold()
        .set_font_color(Color::White)
        .set_background_color(Color::RGB(NAVY))
        .set_border(FormatBorder::Thin)
        .set_border_color(Color::RGB(SLATE_DARK))
        .set_align(FormatAlign::Center)
        .set_align(FormatAlign::VerticalCenter)
        .set_text_wrap()
}

fn fmt_cell(zebra: bool) -> Format {
    let f = Format::new()
        .set_font_name("Segoe UI")
        .set_font_size(10)
        .set_font_color(Color::RGB(TEXT_BODY))
        .set_border(FormatBorder::Thin)
        .set_border_color(Color::RGB(BORDER_COLOR))
        .set_align(FormatAlign::VerticalCenter)
        .set_text_wrap();
    if zebra {
        f.set_background_color(Color::RGB(ZEBRA))
    } else {
        f.set_background_color(Color::White)
    }
}

fn fmt_bold_cell(zebra: bool) -> Format {
    fmt_cell(zebra).set_bold()
}

fn fmt_num_cell(zebra: bool, pattern: &str) -> Format {
    fmt_cell(zebra)
        .set_num_format(pattern)
        .set_align(FormatAlign::Right)
}

fn fmt_kpi_label() -> Format {
    Format::new()
        .set_font_name("Segoe UI")
        .set_font_size(9)
        .set_bold()
        .set_font_color(Color::RGB(TEXT_MUTED))
        .set_background_color(Color::RGB(SLATE_LIGHT))
        .set_border(FormatBorder::Thin)
        .set_border_color(Color::RGB(BORDER_COLOR))
        .set_align(FormatAlign::Center)
        .set_align(FormatAlign::VerticalCenter)
}

fn fmt_kpi_value(pattern: &str) -> Format {
    let f = Format::new()
        .set_font_name("Segoe UI")
        .set_font_size(15)
        .set_bold()
        .set_font_color(Color::RGB(EMERALD_TXT))
        .set_background_color(Color::RGB(EMERALD_BG))
        .set_border(FormatBorder::Thin)
        .set_border_color(Color::RGB(BORDER_COLOR))
        .set_align(FormatAlign::Center)
        .set_align(FormatAlign::VerticalCenter);
    if !pattern.is_empty() {
        f.set_num_format(pattern)
    } else {
        f
    }
}

fn fmt_link(zebra: bool) -> Format {
    fmt_cell(zebra)
        .set_font_color(Color::RGB(BLUE_ACCENT))
        .set_underline(rust_xlsxwriter::FormatUnderline::Single)
}

fn write_banner(ws: &mut Worksheet, title: &str, subtitle: &str, last_col: u16) {
    let _ = ws.set_row_height(0, 30);
    let _ = ws.set_row_height(1, 20);
    let _ = ws.merge_range(0, 0, 0, last_col, title, &fmt_banner());
    let _ = ws.merge_range(1, 0, 1, last_col, subtitle, &fmt_subtitle());
}

fn set_widths(ws: &mut Worksheet, widths: &[f64]) {
    for (c, w) in widths.iter().enumerate() {
        let _ = ws.set_column_width(c as u16, *w);
    }
}

pub fn export_excel_by_kind(
    st: &WorkspaceStorage,
    kind: &str,
    code: &str,
) -> Result<PathBuf, String> {
    let db = st.load_database()?;
    let out_dir = st.root.join("exportaciones");
    fs::create_dir_all(&out_dir).map_err(|e| e.to_string())?;
    let stamp = Local::now().format("%Y%m%d_%H%M").to_string();

    let (filename, wb) = match kind {
        "client" => {
            let safe_code: String = code
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
                .collect();
            let tag = if safe_code.is_empty() { "PROPIEDAD".to_string() } else { safe_code };
            (format!("EXPOSICION_{tag}_{stamp}.xlsx"), build_client_property_wb(&db, code)?)
        }
        "calendar" => (format!("CALENDARIO_{stamp}.xlsx"), build_calendar_wb(&db)?),
        "clients" => (format!("CLIENTES_{stamp}.xlsx"), build_clients_wb(&db)?),
        "inquiries" => (format!("CONSULTAS_{stamp}.xlsx"), build_inquiries_wb(&db)?),
        "agenda" => (format!("AGENDA_SEMANAL_{stamp}.xlsx"), build_agenda_wb(&db)?),
        "sold" => (format!("VENDIDO_GRAFICAS_{stamp}.xlsx"), build_sold_wb(&db)?),
        "global" => (format!("EXCEL_GLOBAL_{stamp}.xlsx"), build_global_wb(&db)?),
        _ => (format!("CARTELERA_PROPIEDADES_{stamp}.xlsx"), build_executive_wb(&db)?),
    };

    let out_path = out_dir.join(filename);
    let mut workbook = wb;
    workbook
        .save(&out_path)
        .map_err(|e| format!("Error guardando Excel: {e}"))?;
    Ok(out_path)
}

pub fn export_excel_bytes_by_kind(db: &Value, kind: &str) -> Result<Vec<u8>, String> {
    let mut wb = match kind {
        "calendar" => build_calendar_wb(db)?,
        "clients" => build_clients_wb(db)?,
        "inquiries" => build_inquiries_wb(db)?,
        "agenda" => build_agenda_wb(db)?,
        "sold" => build_sold_wb(db)?,
        "global" => build_global_wb(db)?,
        _ => build_executive_wb(db)?,
    };
    wb.save_to_buffer()
        .map_err(|e| format!("Error serializando Excel en memoria: {e}"))
}

fn build_executive_wb(db: &Value) -> Result<Workbook, String> {
    let mut wb = Workbook::new();
    let props = db
        .get("properties")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let inqs = db
        .get("inquiries")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    let now_txt = Local::now().format("%d/%m/%Y %H:%M").to_string();
    let total_props = props.len() as f64;
    let mut active_count = 0.0;
    let mut published_count = 0.0;
    let mut total_usd = 0.0;
    let mut total_photos = 0.0;
    let mut by_type: BTreeMap<String, u32> = BTreeMap::new();
    let mut by_status: BTreeMap<String, u32> = BTreeMap::new();

    for p in &props {
        let mk = {
            let s = nested_str(p, "tracking", "marketStatus");
            if s.is_empty() { "Activa".to_string() } else { s }
        };
        if mk == "Activa" {
            active_count += 1.0;
        }
        *by_status.entry(mk).or_insert(0) += 1;

        let pub_st = str_field(p, "mpStatus");
        if pub_st.to_lowercase().contains("publicad") {
            published_count += 1.0;
        }
        total_usd += num_field(p, "priceUsd");
        if let Some(phs) = p.get("photos").and_then(|v| v.as_array()) {
            total_photos += phs
                .iter()
                .filter(|ph| ph.get("included").and_then(|v| v.as_bool()).unwrap_or(true))
                .count() as f64;
        }
        let pt = {
            let t = str_field(p, "propertyType");
            if t.is_empty() { "Propiedad".to_string() } else { t }
        };
        *by_type.entry(pt).or_insert(0) += 1;
    }

    // ==================== HOJA 1: DASHBOARD EJECUTIVO ====================
    {
        let ws = wb.add_worksheet();
        let _ = ws.set_name("Dashboard_Ejecutivo");
        write_banner(
            ws,
            "  HADRON CRM — DASHBOARD EJECUTIVO DE CARTERA",
            &format!("  Generado el {now_txt} · Resumen de cartera inmobiliaria y métricas de publicación"),
            5,
        );
        set_widths(ws, &[24.0, 18.0, 22.0, 18.0, 22.0, 18.0]);

        let kpis = [
            ("TOTAL PROPIEDADES", total_props, "#,##0"),
            ("ACTIVAS EN MERCADO", active_count, "#,##0"),
            ("PUBLICADAS", published_count, "#,##0"),
            ("CARTERA TOTAL USD", total_usd, "\"U$D \"#,##0"),
            ("CONSULTAS REGISTRADAS", inqs.len() as f64, "#,##0"),
            ("FOTOS INCLUIDAS", total_photos, "#,##0"),
        ];
        let _ = ws.set_row_height(3, 20);
        let _ = ws.set_row_height(4, 30);
        for (i, (lbl, val, pat)) in kpis.iter().enumerate() {
            let _ = ws.write_string_with_format(3, i as u16, *lbl, &fmt_kpi_label());
            let _ = ws.write_number_with_format(4, i as u16, *val, &fmt_kpi_value(pat));
        }

        // Resumen por Tipología
        let _ = ws.merge_range(6, 0, 6, 1, "  Distribución por Tipología", &fmt_section());
        let _ = ws.write_string_with_format(7, 0, "Tipología", &fmt_header());
        let _ = ws.write_string_with_format(7, 1, "Cantidad", &fmt_header());
        for (idx, (k, v)) in by_type.iter().enumerate() {
            let r = (8 + idx) as u32;
            let z = idx % 2 == 1;
            let _ = ws.write_string_with_format(r, 0, k, &fmt_cell(z));
            let _ = ws.write_number_with_format(r, 1, *v as f64, &fmt_num_cell(z, "#,##0"));
        }

        // Resumen por Estado de Mercado
        let _ = ws.merge_range(6, 3, 6, 4, "  Distribución por Estado de Mercado", &fmt_section());
        let _ = ws.write_string_with_format(7, 3, "Estado", &fmt_header());
        let _ = ws.write_string_with_format(7, 4, "Cantidad", &fmt_header());
        for (idx, (k, v)) in by_status.iter().enumerate() {
            let r = (8 + idx) as u32;
            let z = idx % 2 == 1;
            let _ = ws.write_string_with_format(r, 3, k, &fmt_cell(z));
            let _ = ws.write_number_with_format(r, 4, *v as f64, &fmt_num_cell(z, "#,##0"));
        }

        if !by_type.is_empty() {
            let mut chart = Chart::new(ChartType::Column);
            chart.title().set_name("Cartera por Tipología");
            let last_r = (7 + by_type.len()) as u32;
            chart
                .add_series()
                .set_categories(("Dashboard_Ejecutivo", 8, 0, last_r, 0))
                .set_values(("Dashboard_Ejecutivo", 8, 1, last_r, 1));
            let _ = ws.insert_chart(16, 0, &chart);
        }
    }

    // ==================== HOJA 2: BASE PROPIEDADES COMPLETA ====================
    {
        let ws = wb.add_worksheet();
        let _ = ws.set_name("Base_Propiedades");
        let headers = [
            "Código",
            "Dirección",
            "Entre Calles",
            "Ubicación",
            "Tipología",
            "Operación",
            "Precio Texto",
            "Precio USD",
            "Precio ARS",
            "Expensas",
            "Superficies",
            "Características",
            "Servicios",
            "Estado Mercado",
            "Estado Publicación",
            "Fecha Publicación",
            "Consultas",
            "Fotos",
            "Propietario / Agente",
            "URL Ficha",
            "Descripción",
            "Notas Internas",
            "Título de Venta",
            "Apto Crédito",
            "Acepta Permuta",
            "Latitud",
            "Longitud",
        ];
        let last_col = (headers.len() - 1) as u16;
        write_banner(
            ws,
            "  BASE COMPLETA DE PROPIEDADES — HADRON CRM",
            &format!("  {now_txt} · {} propiedades registradas con todos sus metadatos", props.len()),
            last_col,
        );
        set_widths(
            ws,
            &[
                14.0, 28.0, 20.0, 22.0, 15.0, 14.0, 16.0, 15.0, 16.0, 16.0, 22.0, 24.0, 24.0,
                15.0, 17.0, 15.0, 11.0, 9.0, 22.0, 28.0, 38.0, 26.0, 34.0, 14.0, 15.0, 13.0, 13.0,
            ],
        );
        let _ = ws.set_row_height(3, 26);
        for (c, h) in headers.iter().enumerate() {
            let _ = ws.write_string_with_format(3, c as u16, *h, &fmt_header());
        }
        let _ = ws.set_freeze_panes(4, 2);

        for (i, p) in props.iter().enumerate() {
            let r = (4 + i) as u32;
            let z = i % 2 == 1;
            let code = str_field(p, "code");
            let mk = {
                let s = nested_str(p, "tracking", "marketStatus");
                if s.is_empty() { "Activa".to_string() } else { s }
            };
            let exp_amt = num_field(p, "expensesAmount");
            let exp_txt = if exp_amt > 0.0 {
                format!("{} {:.0}", str_field(p, "expensesCurrency"), exp_amt)
            } else {
                String::new()
            };
            let owner = {
                let ow = nested_str(p, "tracking", "owner");
                if !ow.is_empty() { ow } else { str_field(p, "agent") }
            };
            let prop_inqs = inqs
                .iter()
                .filter(|iq| str_field(iq, "propertyCode").eq_ignore_ascii_case(&code))
                .count() as f64;
            let photo_cnt = p
                .get("photos")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter(|ph| ph.get("included").and_then(|v| v.as_bool()).unwrap_or(true))
                        .count()
                })
                .unwrap_or(0) as f64;

            let _ = ws.write_string_with_format(r, 0, &code, &fmt_bold_cell(z));
            let _ = ws.write_string_with_format(r, 1, str_field(p, "address"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 2, str_field(p, "betweenStreets"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 3, str_field(p, "location"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 4, str_field(p, "propertyType"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 5, str_field(p, "operationType"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 6, str_field(p, "price"), &fmt_cell(z));
            let _ = ws.write_number_with_format(r, 7, num_field(p, "priceUsd"), &fmt_num_cell(z, "\"U$D \"#,##0"));
            let _ = ws.write_number_with_format(r, 8, num_field(p, "priceArs"), &fmt_num_cell(z, "\"$ \"#,##0"));
            let _ = ws.write_string_with_format(r, 9, exp_txt, &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 10, str_field(p, "surfaces"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 11, str_field(p, "features"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 12, str_field(p, "services"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 13, mk, &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 14, str_field(p, "mpStatus"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 15, str_field(p, "mpDate"), &fmt_cell(z));
            let _ = ws.write_number_with_format(r, 16, prop_inqs, &fmt_num_cell(z, "#,##0"));
            let _ = ws.write_number_with_format(r, 17, photo_cnt, &fmt_num_cell(z, "#,##0"));
            let _ = ws.write_string_with_format(r, 18, owner, &fmt_cell(z));
            let url = str_field(p, "url");
            if url.starts_with("http://") || url.starts_with("https://") {
                let _ = ws.write_url_with_format(r, 19, url.as_str(), &fmt_link(z));
            } else {
                let _ = ws.write_string_with_format(r, 19, url, &fmt_cell(z));
            }
            let _ = ws.write_string_with_format(r, 20, str_field(p, "description"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 21, str_field(p, "valuationNotes"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 22, str_field(p, "saleTitle"), &fmt_cell(z));
            let apt_txt = if p.get("aptCredit").and_then(|v| v.as_bool()).unwrap_or(false) { "Sí" } else { "No" };
            let swap_txt = if p.get("acceptsSwap").and_then(|v| v.as_bool()).unwrap_or(false) { "Sí" } else { "No" };
            let _ = ws.write_string_with_format(r, 23, apt_txt, &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 24, swap_txt, &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 25, str_field(p, "latitude"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 26, str_field(p, "longitude"), &fmt_cell(z));
        }
        let last_r = (3 + props.len()) as u32;
        let _ = ws.autofilter(3, 0, last_r.max(4), last_col);
    }

    // ==================== HOJA 3: PLAN DE MARKETING (PMKT) ====================
    {
        let ws = wb.add_worksheet();
        let _ = ws.set_name("PMKT");
        let headers = [
            "Código",
            "Dirección",
            "Estado Publicación",
            "Fecha Publicación",
            "Título de Publicación",
            "Link de Publicación",
            "Visitas Web Acum.",
            "Consultas",
            "Notas de Publicación",
        ];
        let last_col = (headers.len() - 1) as u16;
        write_banner(
            ws,
            "  PLAN DE MARKETING Y EXPOSICIÓN (PMKT) — HADRON CRM",
            &format!("  Seguimiento de publicaciones y exposición digital · {now_txt}"),
            last_col,
        );
        set_widths(ws, &[14.0, 28.0, 18.0, 16.0, 32.0, 30.0, 16.0, 12.0, 30.0]);
        let _ = ws.set_row_height(3, 26);
        for (c, h) in headers.iter().enumerate() {
            let _ = ws.write_string_with_format(3, c as u16, *h, &fmt_header());
        }
        let _ = ws.set_freeze_panes(4, 2);

        for (i, p) in props.iter().enumerate() {
            let r = (4 + i) as u32;
            let z = i % 2 == 1;
            let code = str_field(p, "code");
            let visits_sum: f64 = p
                .get("tracking")
                .and_then(|t| t.get("visitPeriods"))
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .map(|vp| num_field(vp, "visits") + num_field(vp, "clicks"))
                        .sum()
                })
                .unwrap_or(0.0);
            let prop_inqs = inqs
                .iter()
                .filter(|iq| str_field(iq, "propertyCode").eq_ignore_ascii_case(&code))
                .count() as f64;

            let _ = ws.write_string_with_format(r, 0, &code, &fmt_bold_cell(z));
            let _ = ws.write_string_with_format(r, 1, str_field(p, "address"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 2, str_field(p, "mpStatus"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 3, str_field(p, "mpDate"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 4, str_field(p, "mpTitle"), &fmt_cell(z));
            let link = str_field(p, "mpFbLink");
            if link.starts_with("http://") || link.starts_with("https://") {
                let _ = ws.write_url_with_format(r, 5, link.as_str(), &fmt_link(z));
            } else {
                let _ = ws.write_string_with_format(r, 5, link, &fmt_cell(z));
            }
            let _ = ws.write_number_with_format(r, 6, visits_sum, &fmt_num_cell(z, "#,##0"));
            let _ = ws.write_number_with_format(r, 7, prop_inqs, &fmt_num_cell(z, "#,##0"));
            let _ = ws.write_string_with_format(r, 8, str_field(p, "mpNotes"), &fmt_cell(z));
        }
        let last_r = (3 + props.len()) as u32;
        let _ = ws.autofilter(3, 0, last_r.max(4), last_col);
    }

    Ok(wb)
}

fn build_client_property_wb(db: &Value, code: &str) -> Result<Workbook, String> {
    let mut wb = Workbook::new();
    let props = db
        .get("properties")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let prop = props
        .iter()
        .find(|p| str_field(p, "code").eq_ignore_ascii_case(code))
        .or_else(|| props.first())
        .cloned()
        .unwrap_or(Value::Null);

    let ws = wb.add_worksheet();
    let _ = ws.set_name("Exposicion_Propiedad");
    let p_code = str_field(&prop, "code");
    let p_addr = str_field(&prop, "address");
    let now_txt = Local::now().format("%d/%m/%Y %H:%M").to_string();

    write_banner(
        ws,
        &format!("  INFORME DE EXPOSICIÓN — {p_code} · {p_addr}"),
        &format!("  HADRON CRM · Generado el {now_txt}"),
        4,
    );
    set_widths(ws, &[24.0, 34.0, 18.0, 18.0, 26.0]);

    let _ = ws.merge_range(3, 0, 3, 4, "  1. Datos Generales de la Propiedad", &fmt_section());
    let rows = [
        ("Código", p_code.clone()),
        ("Dirección", p_addr.clone()),
        ("Entre Calles", str_field(&prop, "betweenStreets")),
        ("Ubicación", str_field(&prop, "location")),
        ("Tipología / Operación", format!("{} · {}", str_field(&prop, "propertyType"), str_field(&prop, "operationType"))),
        ("Valor Publicado", str_field(&prop, "price")),
        ("Superficies", str_field(&prop, "surfaces")),
        ("Características", str_field(&prop, "features")),
        ("Servicios", str_field(&prop, "services")),
        ("Estado de Publicación", str_field(&prop, "mpStatus")),
        ("Propietario / Contacto", {
            let ow = nested_str(&prop, "tracking", "owner");
            if !ow.is_empty() { ow } else { str_field(&prop, "agent") }
        }),
        ("Descripción", str_field(&prop, "description")),
    ];
    for (i, (lbl, val)) in rows.iter().enumerate() {
        let r = (4 + i) as u32;
        let z = i % 2 == 1;
        let _ = ws.write_string_with_format(r, 0, *lbl, &fmt_bold_cell(z));
        let _ = ws.merge_range(r, 1, r, 4, val, &fmt_cell(z));
    }

    // Bloque 2: Control de Visitas Web por período
    let base_r = (5 + rows.len()) as u32;
    let _ = ws.merge_range(base_r, 0, base_r, 4, "  2. Evolución de Visitas Web y Exposición", &fmt_section());
    let hdr_r = base_r + 1;
    for (c, h) in ["Período / Fecha", "Portal / Fuente", "Visitas", "Clics / Contactos", "Observaciones"]
        .iter()
        .enumerate()
    {
        let _ = ws.write_string_with_format(hdr_r, c as u16, *h, &fmt_header());
    }
    let periods = prop
        .get("tracking")
        .and_then(|t| t.get("visitPeriods"))
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    for (i, vp) in periods.iter().enumerate() {
        let r = hdr_r + 1 + i as u32;
        let z = i % 2 == 1;
        let label = {
            let l = str_field(vp, "label");
            if !l.is_empty() { l } else { str_field(vp, "period") }
        };
        let _ = ws.write_string_with_format(r, 0, label, &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 1, str_field(vp, "source"), &fmt_cell(z));
        let _ = ws.write_number_with_format(r, 2, num_field(vp, "visits"), &fmt_num_cell(z, "#,##0"));
        let _ = ws.write_number_with_format(r, 3, num_field(vp, "clicks"), &fmt_num_cell(z, "#,##0"));
        let _ = ws.write_string_with_format(r, 4, str_field(vp, "notes"), &fmt_cell(z));
    }
    if !periods.is_empty() {
        let mut chart = Chart::new(ChartType::Column);
        chart.title().set_name("Visitas Web por Período");
        let last_r = hdr_r + periods.len() as u32;
        chart
            .add_series()
            .set_categories(("Exposicion_Propiedad", hdr_r + 1, 0, last_r, 0))
            .set_values(("Exposicion_Propiedad", hdr_r + 1, 2, last_r, 2));
        let _ = ws.insert_chart(last_r + 2, 0, &chart);
    }
    Ok(wb)
}

fn build_calendar_wb(db: &Value) -> Result<Workbook, String> {
    let mut wb = Workbook::new();
    let ws = wb.add_worksheet();
    let _ = ws.set_name("Calendario");
    let headers = [
        "Fecha / Inicio",
        "Fin (Evento)",
        "Tipo",
        "Título",
        "Prioridad",
        "Estado",
        "Color",
        "Recurrencia",
        "Propiedades",
        "Clientes",
        "Detalles",
    ];
    let last_col = (headers.len() - 1) as u16;
    write_banner(
        ws,
        "  CALENDARIO DE TAREAS Y EVENTOS — HADRON CRM",
        &format!("  Exportado el {}", Local::now().format("%d/%m/%Y %H:%M")),
        last_col,
    );
    set_widths(ws, &[18.0, 18.0, 11.0, 30.0, 12.0, 13.0, 12.0, 15.0, 20.0, 20.0, 36.0]);
    let _ = ws.set_row_height(3, 26);
    for (c, h) in headers.iter().enumerate() {
        let _ = ws.write_string_with_format(3, c as u16, *h, &fmt_header());
    }
    let _ = ws.set_freeze_panes(4, 1);

    let tasks = db.get("tasks").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    for (i, t) in tasks.iter().enumerate() {
        let r = (4 + i) as u32;
        let z = i % 2 == 1;
        let is_ev = str_field(t, "itemType") == "event";
        let done = t.get("done").and_then(|v| v.as_bool()).unwrap_or(false);
        let _ = ws.write_string_with_format(r, 0, str_field(t, "deadline").replace('T', " "), &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 1, if is_ev { str_field(t, "endAt").replace('T', " ") } else { String::new() }, &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 2, if is_ev { "Evento" } else { "Tarea" }, &fmt_bold_cell(z));
        let _ = ws.write_string_with_format(r, 3, str_field(t, "title"), &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 4, str_field(t, "priority"), &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 5, if done { "Completada" } else { "Pendiente" }, &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 6, str_field(t, "color"), &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 7, str_field(t, "recurrence"), &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 8, str_field(t, "linkedProperties"), &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 9, str_field(t, "linkedClients"), &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 10, str_field(t, "details"), &fmt_cell(z));
    }
    let _ = ws.autofilter(3, 0, (3 + tasks.len()).max(4) as u32, last_col);
    Ok(wb)
}

fn build_clients_wb(db: &Value) -> Result<Workbook, String> {
    let mut wb = Workbook::new();
    let ws = wb.add_worksheet();
    let _ = ws.set_name("Clientes");
    let headers = [
        "Calificación",
        "Nombre y Apellido",
        "Tipo",
        "Teléfono / WhatsApp",
        "E-mail",
        "Localidad",
        "Profesión",
        "Relación / Referido",
        "Propiedades Vinculadas",
        "Observaciones",
    ];
    let last_col = (headers.len() - 1) as u16;
    let clients = db.get("clients").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    write_banner(
        ws,
        "  CARTERA DE CLIENTES (A / B / C) — HADRON CRM",
        &format!("  {} clientes registrados · Exportado el {}", clients.len(), Local::now().format("%d/%m/%Y %H:%M")),
        last_col,
    );
    set_widths(ws, &[13.0, 26.0, 16.0, 20.0, 24.0, 18.0, 18.0, 20.0, 26.0, 32.0]);
    let _ = ws.set_row_height(3, 26);
    for (c, h) in headers.iter().enumerate() {
        let _ = ws.write_string_with_format(3, c as u16, *h, &fmt_header());
    }
    let _ = ws.set_freeze_panes(4, 2);

    for (i, cl) in clients.iter().enumerate() {
        let r = (4 + i) as u32;
        let z = i % 2 == 1;
        let grade = {
            let g = str_field(cl, "rating");
            if !g.is_empty() { g } else { str_field(cl, "grade") }
        };
        let _ = ws.write_string_with_format(r, 0, grade, &fmt_bold_cell(z));
        let _ = ws.write_string_with_format(r, 1, str_field(cl, "name"), &fmt_bold_cell(z));
        let _ = ws.write_string_with_format(r, 2, str_field(cl, "type"), &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 3, str_field(cl, "phone"), &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 4, str_field(cl, "email"), &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 5, str_field(cl, "location"), &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 6, str_field(cl, "profession"), &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 7, str_field(cl, "relationship"), &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 8, str_field(cl, "linkedProperties"), &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 9, str_field(cl, "notes"), &fmt_cell(z));
    }
    let _ = ws.autofilter(3, 0, (3 + clients.len()).max(4) as u32, last_col);
    Ok(wb)
}

fn build_inquiries_wb(db: &Value) -> Result<Workbook, String> {
    let mut wb = Workbook::new();
    let ws = wb.add_worksheet();
    let _ = ws.set_name("Consultas");
    let headers = [
        "Fecha",
        "Nombre",
        "Teléfono",
        "Canal",
        "Propiedad",
        "Operación",
        "Tipología",
        "Zona / Barrio",
        "Moneda",
        "Presupuesto",
        "Notas",
    ];
    let last_col = (headers.len() - 1) as u16;
    let inqs = db.get("inquiries").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    write_banner(
        ws,
        "  REGISTRO DE CONSULTAS Y DEMANDAS — HADRON CRM",
        &format!("  {} consultas registradas · Exportado el {}", inqs.len(), Local::now().format("%d/%m/%Y %H:%M")),
        last_col,
    );
    set_widths(ws, &[14.0, 24.0, 18.0, 18.0, 16.0, 14.0, 15.0, 18.0, 10.0, 16.0, 34.0]);
    let _ = ws.set_row_height(3, 26);
    for (c, h) in headers.iter().enumerate() {
        let _ = ws.write_string_with_format(3, c as u16, *h, &fmt_header());
    }
    let _ = ws.set_freeze_panes(4, 2);

    for (i, inq) in inqs.iter().enumerate() {
        let r = (4 + i) as u32;
        let z = i % 2 == 1;
        let _ = ws.write_string_with_format(r, 0, str_field(inq, "date"), &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 1, str_field(inq, "name"), &fmt_bold_cell(z));
        let _ = ws.write_string_with_format(r, 2, str_field(inq, "phone"), &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 3, str_field(inq, "channel"), &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 4, str_field(inq, "propertyCode"), &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 5, str_field(inq, "operation"), &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 6, str_field(inq, "propertyType"), &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 7, str_field(inq, "zone"), &fmt_cell(z));
        let _ = ws.write_string_with_format(r, 8, str_field(inq, "currency"), &fmt_cell(z));
        let _ = ws.write_number_with_format(r, 9, num_field(inq, "budget"), &fmt_num_cell(z, "#,##0"));
        let _ = ws.write_string_with_format(r, 10, str_field(inq, "notes"), &fmt_cell(z));
    }
    let _ = ws.autofilter(3, 0, (3 + inqs.len()).max(4) as u32, last_col);
    Ok(wb)
}

fn build_agenda_wb(db: &Value) -> Result<Workbook, String> {
    let mut wb = Workbook::new();
    let ws = wb.add_worksheet();
    let _ = ws.set_name("Agenda_Semanal");
    let headers = ["Semana", "Fecha", "Categoría", "Acción", "Etiqueta", "Notas / Resultado"];
    let last_col = (headers.len() - 1) as u16;
    write_banner(
        ws,
        "  ACTIVIDAD Y AGENDA SEMANAL — HADRON CRM",
        &format!("  Exportado el {}", Local::now().format("%d/%m/%Y %H:%M")),
        last_col,
    );
    set_widths(ws, &[15.0, 14.0, 22.0, 30.0, 18.0, 38.0]);
    let _ = ws.set_row_height(3, 26);
    for (c, h) in headers.iter().enumerate() {
        let _ = ws.write_string_with_format(3, c as u16, *h, &fmt_header());
    }
    let _ = ws.set_freeze_panes(4, 1);

    let mut r: u32 = 4;
    if let Some(weeks) = db.get("weekly_activity").and_then(|v| v.as_array()) {
        for wk in weeks {
            let ws_start = str_field(wk, "weekStart");
            if let Some(actions) = wk.get("actions").and_then(|v| v.as_array()) {
                for act in actions {
                    let z = (r % 2) == 1;
                    let _ = ws.write_string_with_format(r, 0, &ws_start, &fmt_bold_cell(z));
                    let _ = ws.write_string_with_format(r, 1, str_field(act, "date"), &fmt_cell(z));
                    let _ = ws.write_string_with_format(r, 2, str_field(act, "category"), &fmt_cell(z));
                    let _ = ws.write_string_with_format(r, 3, str_field(act, "action"), &fmt_cell(z));
                    let _ = ws.write_string_with_format(r, 4, str_field(act, "tag"), &fmt_cell(z));
                    let _ = ws.write_string_with_format(r, 5, str_field(act, "notes"), &fmt_cell(z));
                    r += 1;
                }
            }
        }
    }
    let _ = ws.autofilter(3, 0, r.max(4), last_col);
    Ok(wb)
}

fn build_sold_wb(db: &Value) -> Result<Workbook, String> {
    let mut wb = Workbook::new();
    let sold = db.get("sold_records").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    let mut by_type: BTreeMap<String, u32> = BTreeMap::new();

    {
        let ws = wb.add_worksheet();
        let _ = ws.set_name("Vendido_Base");
        let headers = [
            "Fecha Cierre",
            "Código",
            "Dirección",
            "Ubicación",
            "Tipología",
            "Operación",
            "Precio Publicado",
            "Precio Cierre",
            "Comisión USD",
            "Comisión ARS",
            "DOM (días)",
            "Notas",
        ];
        let last_col = (headers.len() - 1) as u16;
        write_banner(
            ws,
            "  VENDIDO ACUMULADO Y CIERRES — HADRON CRM",
            &format!("  {} operaciones cerradas · Exportado el {}", sold.len(), Local::now().format("%d/%m/%Y %H:%M")),
            last_col,
        );
        set_widths(ws, &[14.0, 14.0, 28.0, 20.0, 15.0, 13.0, 17.0, 17.0, 16.0, 16.0, 12.0, 30.0]);
        let _ = ws.set_row_height(3, 26);
        for (c, h) in headers.iter().enumerate() {
            let _ = ws.write_string_with_format(3, c as u16, *h, &fmt_header());
        }
        let _ = ws.set_freeze_panes(4, 2);

        for (i, s) in sold.iter().enumerate() {
            let r = (4 + i) as u32;
            let z = i % 2 == 1;
            let ptype = {
                let t = str_field(s, "propertyType");
                if t.is_empty() { "Propiedad".into() } else { t }
            };
            *by_type.entry(ptype.clone()).or_insert(0) += 1;
            let _ = ws.write_string_with_format(r, 0, str_field(s, "date"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 1, str_field(s, "code"), &fmt_bold_cell(z));
            let _ = ws.write_string_with_format(r, 2, str_field(s, "address"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 3, str_field(s, "location"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 4, ptype, &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 5, str_field(s, "operationType"), &fmt_cell(z));
            let _ = ws.write_number_with_format(r, 6, num_field(s, "publishedPrice"), &fmt_num_cell(z, "\"U$D \"#,##0"));
            let _ = ws.write_number_with_format(r, 7, num_field(s, "closingPrice"), &fmt_num_cell(z, "\"U$D \"#,##0"));
            let _ = ws.write_number_with_format(r, 8, num_field(s, "commissionUsd"), &fmt_num_cell(z, "\"U$D \"#,##0"));
            let _ = ws.write_number_with_format(r, 9, num_field(s, "commissionArs"), &fmt_num_cell(z, "\"$ \"#,##0"));
            let _ = ws.write_number_with_format(r, 10, num_field(s, "dom"), &fmt_num_cell(z, "#,##0"));
            let _ = ws.write_string_with_format(r, 11, str_field(s, "notes"), &fmt_cell(z));
        }
        let _ = ws.autofilter(3, 0, (3 + sold.len()).max(4) as u32, last_col);
    }

    // Hoja 2: Gráficas nativas
    {
        let ws_ch = wb.add_worksheet();
        let _ = ws_ch.set_name("Graficas_Ventas");
        write_banner(
            ws_ch,
            "  GRÁFICAS DE OPERACIONES CERRADAS — HADRON CRM",
            "  Distribución por tipología con gráfico nativo de columnas",
            4,
        );
        set_widths(ws_ch, &[24.0, 16.0, 14.0, 14.0, 14.0]);
        let _ = ws_ch.write_string_with_format(3, 0, "Tipología", &fmt_header());
        let _ = ws_ch.write_string_with_format(3, 1, "Operaciones", &fmt_header());
        for (i, (k, v)) in by_type.iter().enumerate() {
            let r = (4 + i) as u32;
            let z = i % 2 == 1;
            let _ = ws_ch.write_string_with_format(r, 0, k, &fmt_cell(z));
            let _ = ws_ch.write_number_with_format(r, 1, *v as f64, &fmt_num_cell(z, "#,##0"));
        }
        if !by_type.is_empty() {
            let mut chart = Chart::new(ChartType::Column);
            chart.title().set_name("Ventas por Tipología");
            let last_r = (3 + by_type.len()) as u32;
            chart
                .add_series()
                .set_categories(("Graficas_Ventas", 4, 0, last_r, 0))
                .set_values(("Graficas_Ventas", 4, 1, last_r, 1));
            let _ = ws_ch.insert_chart(3, 3, &chart);
        }
    }
    Ok(wb)
}


fn build_global_wb(db: &Value) -> Result<Workbook, String> {
    let mut wb = Workbook::new();
    let props = db.get("properties").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    let clients = db.get("clients").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    let inqs = db.get("inquiries").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    let agenda = db.get("weekly_activity").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    let sold = db.get("sold_records").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    let tasks = db.get("tasks").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    let now_txt = Local::now().format("%d/%m/%Y %H:%M").to_string();

    // 1. Resumen Global
    {
        let ws = wb.add_worksheet();
        let _ = ws.set_name("Resumen_Global");
        write_banner(
            ws,
            "  EXCEL GLOBAL — TODAS LAS BASES DE DATOS HADRON CRM",
            &format!("  Exportado el {now_txt} · Libro unificado de 6 módulos"),
            3,
        );
        set_widths(ws, &[28.0, 16.0, 26.0, 34.0]);
        let _ = ws.set_row_height(3, 24);
        for (c, h) in ["Módulo", "Registros", "Hoja", "Descripción"].iter().enumerate() {
            let _ = ws.write_string_with_format(3, c as u16, *h, &fmt_header());
        }
        let rows: [(&str, usize, &str, &str); 6] = [
            ("Cartelera de Propiedades", props.len(), "Propiedades", "Cartera completa con precios USD/ARS, estado y propietario"),
            ("Clientes (A/B/C)", clients.len(), "Clientes", "Directorio CRM con roles, teléfonos y vinculaciones"),
            ("Consultas y Búsquedas", inqs.len(), "Consultas", "Demandas activas, presupuestos y zonas"),
            ("Agenda Semanal", agenda.len(), "Agenda_Semanal", "Acciones semanales de captación y seguimiento"),
            ("Operaciones Vendidas", sold.len(), "Vendido", "Cierres concretados y montos en USD/ARS"),
            ("Calendario y Tareas", tasks.len(), "Calendario_Tareas", "Eventos, vencimientos y recordatorios"),
        ];
        for (idx, (m, cnt, sheet, desc)) in rows.iter().enumerate() {
            let r = (4 + idx) as u32;
            let z = idx % 2 == 1;
            let _ = ws.write_string_with_format(r, 0, *m, &fmt_bold_cell(z));
            let _ = ws.write_number_with_format(r, 1, *cnt as f64, &fmt_num_cell(z, "#,##0"));
            let _ = ws.write_string_with_format(r, 2, *sheet, &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 3, *desc, &fmt_cell(z));
        }
    }

    // 2. Propiedades
    {
        let ws = wb.add_worksheet();
        let _ = ws.set_name("Propiedades");
        let headers = ["Código", "Dirección", "Localidad", "Tipología", "Operación", "USD", "ARS", "Estado", "Publicación", "Propietario"];
        write_banner(ws, "  CARTELERA DE PROPIEDADES", &format!("  {} propiedades · {now_txt}", props.len()), (headers.len() - 1) as u16);
        set_widths(ws, &[14.0, 28.0, 18.0, 15.0, 14.0, 15.0, 15.0, 14.0, 16.0, 22.0]);
        for (c, h) in headers.iter().enumerate() { let _ = ws.write_string_with_format(3, c as u16, *h, &fmt_header()); }
        let _ = ws.set_freeze_panes(4, 2);
        for (i, p) in props.iter().enumerate() {
            let r = (4 + i) as u32;
            let z = i % 2 == 1;
            let _ = ws.write_string_with_format(r, 0, str_field(p, "code"), &fmt_bold_cell(z));
            let _ = ws.write_string_with_format(r, 1, str_field(p, "address"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 2, str_field(p, "location"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 3, str_field(p, "propertyType"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 4, str_field(p, "operation"), &fmt_cell(z));
            let _ = ws.write_number_with_format(r, 5, num_field(p, "priceUsd"), &fmt_num_cell(z, "#,##0"));
            let _ = ws.write_number_with_format(r, 6, num_field(p, "priceArs"), &fmt_num_cell(z, "#,##0"));
            let _ = ws.write_string_with_format(r, 7, nested_str(p, "tracking", "marketStatus"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 8, str_field(p, "mpStatus"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 9, nested_str(p, "tracking", "ownerName"), &fmt_cell(z));
        }
        let _ = ws.autofilter(3, 0, (3 + props.len()).max(4) as u32, (headers.len() - 1) as u16);
    }

    // 3. Clientes
    {
        let ws = wb.add_worksheet();
        let _ = ws.set_name("Clientes");
        let headers = ["Calificación", "Nombre", "Rol / Tipo", "Teléfono", "E-mail", "Localidad", "Profesión", "Observaciones"];
        write_banner(ws, "  BASE DE DATOS DE CLIENTES", &format!("  {} clientes · {now_txt}", clients.len()), (headers.len() - 1) as u16);
        set_widths(ws, &[12.0, 26.0, 18.0, 18.0, 24.0, 18.0, 18.0, 32.0]);
        for (c, h) in headers.iter().enumerate() { let _ = ws.write_string_with_format(3, c as u16, *h, &fmt_header()); }
        let _ = ws.set_freeze_panes(4, 2);
        for (i, cl) in clients.iter().enumerate() {
            let r = (4 + i) as u32;
            let z = i % 2 == 1;
            let _ = ws.write_string_with_format(r, 0, str_field(cl, "rating"), &fmt_bold_cell(z));
            let _ = ws.write_string_with_format(r, 1, str_field(cl, "name"), &fmt_bold_cell(z));
            let _ = ws.write_string_with_format(r, 2, str_field(cl, "type"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 3, str_field(cl, "phone"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 4, str_field(cl, "email"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 5, str_field(cl, "location"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 6, str_field(cl, "profession"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 7, str_field(cl, "notes"), &fmt_cell(z));
        }
        let _ = ws.autofilter(3, 0, (3 + clients.len()).max(4) as u32, (headers.len() - 1) as u16);
    }

    // 4. Consultas
    {
        let ws = wb.add_worksheet();
        let _ = ws.set_name("Consultas");
        let headers = ["Fecha", "Nombre", "Teléfono", "Canal", "Propiedad", "Operación", "Zona", "Moneda", "Presupuesto", "Notas"];
        write_banner(ws, "  CONSULTAS Y BÚSQUEDAS", &format!("  {} consultas · {now_txt}", inqs.len()), (headers.len() - 1) as u16);
        set_widths(ws, &[14.0, 24.0, 18.0, 16.0, 16.0, 14.0, 18.0, 10.0, 15.0, 32.0]);
        for (c, h) in headers.iter().enumerate() { let _ = ws.write_string_with_format(3, c as u16, *h, &fmt_header()); }
        let _ = ws.set_freeze_panes(4, 2);
        for (i, q) in inqs.iter().enumerate() {
            let r = (4 + i) as u32;
            let z = i % 2 == 1;
            let _ = ws.write_string_with_format(r, 0, str_field(q, "date"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 1, str_field(q, "name"), &fmt_bold_cell(z));
            let _ = ws.write_string_with_format(r, 2, str_field(q, "phone"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 3, str_field(q, "channel"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 4, str_field(q, "propertyCode"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 5, str_field(q, "operation"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 6, str_field(q, "zone"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 7, str_field(q, "currency"), &fmt_cell(z));
            let _ = ws.write_number_with_format(r, 8, num_field(q, "budget"), &fmt_num_cell(z, "#,##0"));
            let _ = ws.write_string_with_format(r, 9, str_field(q, "notes"), &fmt_cell(z));
        }
        let _ = ws.autofilter(3, 0, (3 + inqs.len()).max(4) as u32, (headers.len() - 1) as u16);
    }

    // 5. Agenda Semanal
    {
        let ws = wb.add_worksheet();
        let _ = ws.set_name("Agenda_Semanal");
        let headers = ["Fecha", "Día", "Tipo de Acción", "Detalle / Notas"];
        write_banner(ws, "  AGENDA SEMANAL DE GESTIÓN", &format!("  {} registros · {now_txt}", agenda.len()), 3);
        set_widths(ws, &[14.0, 14.0, 26.0, 44.0]);
        for (c, h) in headers.iter().enumerate() { let _ = ws.write_string_with_format(3, c as u16, *h, &fmt_header()); }
        for (i, a) in agenda.iter().enumerate() {
            let r = (4 + i) as u32;
            let z = i % 2 == 1;
            let _ = ws.write_string_with_format(r, 0, str_field(a, "date"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 1, str_field(a, "day"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 2, str_field(a, "type"), &fmt_bold_cell(z));
            let _ = ws.write_string_with_format(r, 3, str_field(a, "notes"), &fmt_cell(z));
        }
    }

    // 6. Vendido
    {
        let ws = wb.add_worksheet();
        let _ = ws.set_name("Vendido");
        let headers = ["Fecha", "Código", "Dirección", "Operación", "Monto USD", "Monto ARS", "Notas"];
        write_banner(ws, "  OPERACIONES VENDIDAS Y CERRADAS", &format!("  {} cierres · {now_txt}", sold.len()), (headers.len() - 1) as u16);
        set_widths(ws, &[14.0, 14.0, 28.0, 14.0, 16.0, 16.0, 32.0]);
        for (c, h) in headers.iter().enumerate() { let _ = ws.write_string_with_format(3, c as u16, *h, &fmt_header()); }
        for (i, s) in sold.iter().enumerate() {
            let r = (4 + i) as u32;
            let z = i % 2 == 1;
            let _ = ws.write_string_with_format(r, 0, str_field(s, "date"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 1, str_field(s, "code"), &fmt_bold_cell(z));
            let _ = ws.write_string_with_format(r, 2, str_field(s, "address"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 3, str_field(s, "operation"), &fmt_cell(z));
            let _ = ws.write_number_with_format(r, 4, num_field(s, "amountUsd"), &fmt_num_cell(z, "#,##0"));
            let _ = ws.write_number_with_format(r, 5, num_field(s, "amountArs"), &fmt_num_cell(z, "#,##0"));
            let _ = ws.write_string_with_format(r, 6, str_field(s, "notes"), &fmt_cell(z));
        }
    }

    // 7. Calendario y Tareas
    {
        let ws = wb.add_worksheet();
        let _ = ws.set_name("Calendario_Tareas");
        let headers = ["Fecha / Inicio", "Tipo", "Título", "Prioridad", "Estado", "Notas"];
        write_banner(ws, "  CALENDARIO Y TAREAS", &format!("  {} ítems · {now_txt}", tasks.len()), (headers.len() - 1) as u16);
        set_widths(ws, &[18.0, 14.0, 30.0, 12.0, 14.0, 34.0]);
        for (c, h) in headers.iter().enumerate() { let _ = ws.write_string_with_format(3, c as u16, *h, &fmt_header()); }
        for (i, t) in tasks.iter().enumerate() {
            let r = (4 + i) as u32;
            let z = i % 2 == 1;
            let done = t.get("done").and_then(|v| v.as_bool()).unwrap_or(false);
            let _ = ws.write_string_with_format(r, 0, str_field(t, "dueDate"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 1, str_field(t, "kind"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 2, str_field(t, "title"), &fmt_bold_cell(z));
            let _ = ws.write_string_with_format(r, 3, str_field(t, "priority"), &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 4, if done { "Completada" } else { "Pendiente" }, &fmt_cell(z));
            let _ = ws.write_string_with_format(r, 5, str_field(t, "notes"), &fmt_cell(z));
        }
    }

    Ok(wb)
}

pub fn list_exports_history(st: &WorkspaceStorage) -> Result<Value, String> {
    let out_dir = st.root.join("exportaciones");
    let _ = fs::create_dir_all(&out_dir);
    let mut rows: Vec<(i64, Value)> = Vec::new();
    if let Ok(rd) = fs::read_dir(&out_dir) {
        for entry in rd.flatten() {
            let p = entry.path();
            if !p.is_file() {
                continue;
            }
            let Some(fname) = p.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let low = fname.to_lowercase();
            if !low.ends_with(".xlsx") {
                continue;
            }
            let meta = entry.metadata().ok();
            let size_bytes = meta.as_ref().map(|m| m.len()).unwrap_or(0);
            let modified_dt: DateTime<Local> = meta
                .and_then(|m| m.modified().ok())
                .map(DateTime::<Local>::from)
                .unwrap_or_else(Local::now);
            let epoch = modified_dt.timestamp();
            let up = fname.to_uppercase();
            let (kind, label) = if up.starts_with("EXCEL_GLOBAL_") {
                ("global", "Excel Global")
            } else if up.starts_with("CARTELERA_PROPIEDADES_") || up.starts_with("CARTERA_EJECUTIVA_") {
                ("executive", "Cartelera de Propiedades")
            } else if up.starts_with("CLIENTES_") {
                ("clients", "Clientes")
            } else if up.starts_with("CONSULTAS_") {
                ("inquiries", "Consultas")
            } else if up.starts_with("AGENDA_SEMANAL_") {
                ("agenda", "Agenda Semanal")
            } else if up.starts_with("VENDIDO_") {
                ("sold", "Vendido + Gráficas")
            } else if up.starts_with("CALENDARIO_") {
                ("calendar", "Calendario")
            } else if up.starts_with("EXPOSICION_") {
                ("client", "Exposición Propiedad")
            } else {
                ("other", "Excel Exportado")
            };
            rows.push((
                epoch,
                json!({
                    "filename": fname,
                    "path": p.to_string_lossy(),
                    "kind": kind,
                    "label": label,
                    "size_bytes": size_bytes,
                    "modified_epoch": epoch,
                    "modified_display": modified_dt.format("%d/%m/%Y %H:%M").to_string(),
                }),
            ));
        }
    }
    rows.sort_by(|a, b| b.0.cmp(&a.0));
    let items: Vec<Value> = rows.into_iter().map(|(_, v)| v).collect();
    Ok(json!({
        "status": "ok",
        "folder": out_dir.to_string_lossy(),
        "items": items
    }))
}
