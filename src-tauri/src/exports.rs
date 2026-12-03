use crate::storage::WorkspaceStorage;
use chrono::Local;
use rust_xlsxwriter::{Chart, ChartType, Color, Format, Workbook};
use serde_json::Value;
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;

fn str_field(v: &Value, key: &str) -> String {
    v.get(key)
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string()
}

fn num_field(v: &Value, key: &str) -> f64 {
    v.get(key)
        .and_then(|x| x.as_f64().or_else(|| x.as_str().and_then(|s| s.parse().ok())))
        .unwrap_or(0.0)
}

fn header_format() -> Format {
    Format::new()
        .set_bold()
        .set_font_color(Color::White)
        .set_background_color(Color::RGB(0x1C1C1E))
}

pub fn export_excel_by_kind(
    st: &WorkspaceStorage,
    kind: &str,
    _code: &str,
) -> Result<PathBuf, String> {
    let db = st.load_database()?;
    let out_dir = st.root.join("exportaciones");
    fs::create_dir_all(&out_dir).map_err(|e| e.to_string())?;
    let stamp = Local::now().format("%Y%m%d_%H%M").to_string();

    let (filename, wb) = match kind {
        "calendar" => (format!("CALENDARIO_{stamp}.xlsx"), build_calendar_wb(&db)?),
        "clients" => (format!("CLIENTES_{stamp}.xlsx"), build_clients_wb(&db)?),
        "inquiries" => (format!("CONSULTAS_{stamp}.xlsx"), build_inquiries_wb(&db)?),
        "agenda" => (format!("AGENDA_SEMANAL_{stamp}.xlsx"), build_agenda_wb(&db)?),
        "sold" => (format!("VENDIDO_GRAFICAS_{stamp}.xlsx"), build_sold_wb(&db)?),
        _ => (format!("CARTERA_EJECUTIVA_{stamp}.xlsx"), build_executive_wb(&db)?),
    };

    let out_path = out_dir.join(filename);
    let mut workbook = wb;
    workbook
        .save(&out_path)
        .map_err(|e| format!("Error guardando Excel: {e}"))?;
    Ok(out_path)
}

fn build_executive_wb(db: &Value) -> Result<Workbook, String> {
    let mut wb = Workbook::new();
    let ws = wb.add_worksheet();
    let _ = ws.set_name("Base_Propiedades");
    let hdr = header_format();
    let headers = [
        "Código",
        "Dirección",
        "Ubicación",
        "Tipología",
        "Operación",
        "Precio USD",
        "Precio ARS",
        "Estado Mercado",
        "Estado FB",
    ];
    for (c, h) in headers.iter().enumerate() {
        let _ = ws.write_string_with_format(0, c as u16, *h, &hdr);
    }
    if let Some(props) = db.get("properties").and_then(|v| v.as_array()) {
        for (i, p) in props.iter().enumerate() {
            let r = (i + 1) as u32;
            let _ = ws.write_string(r, 0, str_field(p, "code"));
            let _ = ws.write_string(r, 1, str_field(p, "address"));
            let _ = ws.write_string(r, 2, str_field(p, "location"));
            let _ = ws.write_string(r, 3, str_field(p, "propertyType"));
            let _ = ws.write_string(r, 4, str_field(p, "operationType"));
            let _ = ws.write_number(r, 5, num_field(p, "priceUsd"));
            let _ = ws.write_number(r, 6, num_field(p, "priceArs"));
            let mk = p
                .get("tracking")
                .and_then(|t| t.get("marketStatus"))
                .and_then(|v| v.as_str())
                .unwrap_or("Activa");
            let _ = ws.write_string(r, 7, mk);
            let _ = ws.write_string(r, 8, str_field(p, "mpStatus"));
        }
    }
    Ok(wb)
}

fn build_calendar_wb(db: &Value) -> Result<Workbook, String> {
    let mut wb = Workbook::new();
    let ws = wb.add_worksheet();
    let _ = ws.set_name("Calendario");
    let hdr = header_format();
    for (c, h) in [
        "Fecha / Inicio",
        "Fin (Evento)",
        "Tipo",
        "Título",
        "Prioridad",
        "Color",
        "Detalles",
    ]
    .iter()
    .enumerate()
    {
        let _ = ws.write_string_with_format(0, c as u16, *h, &hdr);
    }
    if let Some(tasks) = db.get("tasks").and_then(|v| v.as_array()) {
        for (i, t) in tasks.iter().enumerate() {
            let r = (i + 1) as u32;
            let is_ev = str_field(t, "itemType") == "event";
            let _ = ws.write_string(r, 0, str_field(t, "deadline").replace('T', " "));
            let _ = ws.write_string(r, 1, if is_ev { str_field(t, "endAt").replace('T', " ") } else { String::new() });
            let _ = ws.write_string(r, 2, if is_ev { "Evento" } else { "Tarea" });
            let _ = ws.write_string(r, 3, str_field(t, "title"));
            let _ = ws.write_string(r, 4, str_field(t, "priority"));
            let _ = ws.write_string(r, 5, str_field(t, "color"));
            let _ = ws.write_string(r, 6, str_field(t, "details"));
        }
    }
    Ok(wb)
}

fn build_clients_wb(db: &Value) -> Result<Workbook, String> {
    let mut wb = Workbook::new();
    let ws = wb.add_worksheet();
    let _ = ws.set_name("Clientes");
    let hdr = header_format();
    for (c, h) in [
        "Calificación",
        "Nombre y Apellido",
        "Teléfono",
        "E-mail",
        "Relación",
        "Notas",
    ]
    .iter()
    .enumerate()
    {
        let _ = ws.write_string_with_format(0, c as u16, *h, &hdr);
    }
    if let Some(clients) = db.get("clients").and_then(|v| v.as_array()) {
        for (i, cl) in clients.iter().enumerate() {
            let r = (i + 1) as u32;
            let _ = ws.write_string(r, 0, str_field(cl, "grade"));
            let _ = ws.write_string(r, 1, str_field(cl, "name"));
            let _ = ws.write_string(r, 2, str_field(cl, "phone"));
            let _ = ws.write_string(r, 3, str_field(cl, "email"));
            let _ = ws.write_string(r, 4, str_field(cl, "relationship"));
            let _ = ws.write_string(r, 5, str_field(cl, "notes"));
        }
    }
    Ok(wb)
}

fn build_inquiries_wb(db: &Value) -> Result<Workbook, String> {
    let mut wb = Workbook::new();
    let ws = wb.add_worksheet();
    let _ = ws.set_name("Consultas");
    let hdr = header_format();
    for (c, h) in [
        "Fecha",
        "Nombre",
        "Teléfono",
        "Canal",
        "Propiedad",
        "Moneda",
        "Presupuesto",
        "Notas",
    ]
    .iter()
    .enumerate()
    {
        let _ = ws.write_string_with_format(0, c as u16, *h, &hdr);
    }
    if let Some(inqs) = db.get("inquiries").and_then(|v| v.as_array()) {
        for (i, inq) in inqs.iter().enumerate() {
            let r = (i + 1) as u32;
            let _ = ws.write_string(r, 0, str_field(inq, "date"));
            let _ = ws.write_string(r, 1, str_field(inq, "name"));
            let _ = ws.write_string(r, 2, str_field(inq, "phone"));
            let _ = ws.write_string(r, 3, str_field(inq, "channel"));
            let _ = ws.write_string(r, 4, str_field(inq, "propertyCode"));
            let _ = ws.write_string(r, 5, str_field(inq, "currency"));
            let _ = ws.write_number(r, 6, num_field(inq, "budget"));
            let _ = ws.write_string(r, 7, str_field(inq, "notes"));
        }
    }
    Ok(wb)
}

fn build_agenda_wb(db: &Value) -> Result<Workbook, String> {
    let mut wb = Workbook::new();
    let ws = wb.add_worksheet();
    let _ = ws.set_name("Agenda_Semanal");
    let hdr = header_format();
    for (c, h) in ["Semana", "Fecha", "Categoría", "Acción", "Tag", "Notas"]
        .iter()
        .enumerate()
    {
        let _ = ws.write_string_with_format(0, c as u16, *h, &hdr);
    }
    let mut r: u32 = 1;
    if let Some(weeks) = db.get("weekly_activity").and_then(|v| v.as_array()) {
        for wk in weeks {
            let ws_start = str_field(wk, "weekStart");
            if let Some(actions) = wk.get("actions").and_then(|v| v.as_array()) {
                for act in actions {
                    let _ = ws.write_string(r, 0, &ws_start);
                    let _ = ws.write_string(r, 1, str_field(act, "date"));
                    let _ = ws.write_string(r, 2, str_field(act, "category"));
                    let _ = ws.write_string(r, 3, str_field(act, "action"));
                    let _ = ws.write_string(r, 4, str_field(act, "tag"));
                    let _ = ws.write_string(r, 5, str_field(act, "notes"));
                    r += 1;
                }
            }
        }
    }
    Ok(wb)
}

fn build_sold_wb(db: &Value) -> Result<Workbook, String> {
    let mut wb = Workbook::new();
    let ws = wb.add_worksheet();
    let _ = ws.set_name("Vendido_Base");
    let hdr = header_format();
    for (c, h) in [
        "Fecha Cierre",
        "Código",
        "Dirección",
        "Tipología",
        "Precio Publicado",
        "Precio Cierre",
        "Comisión USD",
        "Comisión ARS",
        "DOM",
    ]
    .iter()
    .enumerate()
    {
        let _ = ws.write_string_with_format(0, c as u16, *h, &hdr);
    }

    let mut by_type: BTreeMap<String, u32> = BTreeMap::new();
    if let Some(sold) = db.get("sold_records").and_then(|v| v.as_array()) {
        for (i, s) in sold.iter().enumerate() {
            let r = (i + 1) as u32;
            let ptype = {
                let t = str_field(s, "propertyType");
                if t.is_empty() { "Casa".into() } else { t }
            };
            *by_type.entry(ptype.clone()).or_insert(0) += 1;
            let _ = ws.write_string(r, 0, str_field(s, "date"));
            let _ = ws.write_string(r, 1, str_field(s, "code"));
            let _ = ws.write_string(r, 2, str_field(s, "address"));
            let _ = ws.write_string(r, 3, ptype);
            let _ = ws.write_number(r, 4, num_field(s, "publishedPrice"));
            let _ = ws.write_number(r, 5, num_field(s, "closingPrice"));
            let _ = ws.write_number(r, 6, num_field(s, "commissionUsd"));
            let _ = ws.write_number(r, 7, num_field(s, "commissionArs"));
            let _ = ws.write_number(r, 8, num_field(s, "dom"));
        }
    }

    // Hoja 2: Gráficas nativas
    let ws_ch = wb.add_worksheet();
    let _ = ws_ch.set_name("Graficas_Ventas");
    let _ = ws_ch.write_string_with_format(0, 0, "Tipología", &hdr);
    let _ = ws_ch.write_string_with_format(0, 1, "Operaciones", &hdr);
    for (i, (k, v)) in by_type.iter().enumerate() {
        let r = (i + 1) as u32;
        let _ = ws_ch.write_string(r, 0, k);
        let _ = ws_ch.write_number(r, 1, *v as f64);
    }
    if !by_type.is_empty() {
        let mut chart = Chart::new(ChartType::Column);
        chart.title().set_name("Ventas por Tipología");
        let last_r = by_type.len() as u32;
        chart
            .add_series()
            .set_categories(("Graficas_Ventas", 1, 0, last_r, 0))
            .set_values(("Graficas_Ventas", 1, 1, last_r, 1));
        let _ = ws_ch.insert_chart(1, 3, &chart);
    }
    Ok(wb)
}
