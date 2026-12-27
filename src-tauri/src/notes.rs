//! Persistencia local-first de Notas Interconectadas en Markdown (`.md`) con YAML Frontmatter.
//!
//! Diseñado para interoperabilidad directa con Obsidian, Logseq y Notion:
//! - Cada nota se almacena como `<workspace>/notas/<Titulo>.md` usando escritura atómica.
//! - Los metadatos (`id`, `title`, `category`, `category_icon`, `tags`, `created_at`, `updated_at`)
//!   se serializan en YAML Frontmatter estándar (`--- ... ---`).
//! - Las categorías personalizadas y sus íconos se persisten en `<workspace>/notas/_categories.json`.
//! - Todos los archivos de `<workspace>/notas/` se incluyen automáticamente en `backups.rs`.

use crate::storage::{atomic_write_bytes, WorkspaceStorage};
use chrono::Local;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::Path;

const CATEGORIES_FILE: &str = "_categories.json";

/// Convierte un título en un nombre de archivo `.md` seguro para Windows, macOS, Linux y Android,
/// conservando legibilidad y tildes.
pub fn sanitize_note_filename(title: &str) -> String {
    let trimmed = title.trim();
    let base = if trimmed.is_empty() {
        "Nota sin titulo"
    } else {
        trimmed
    };
    let mut cleaned = String::with_capacity(base.len());
    for ch in base.chars() {
        let forbidden = matches!(ch, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|')
            || ch.is_control();
        if forbidden {
            cleaned.push(' ');
        } else {
            cleaned.push(ch);
        }
    }
    let collapsed = cleaned
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim_matches('.')
        .trim()
        .to_string();
    let final_stem = if collapsed.is_empty() {
        "Nota sin titulo".to_string()
    } else {
        collapsed.chars().take(110).collect()
    };
    if final_stem.to_lowercase().ends_with(".md") {
        final_stem
    } else {
        format!("{final_stem}.md")
    }
}

/// Parsea un encabezado YAML Frontmatter estándar (`--- ... ---`) y devuelve `(metadatos, cuerpo)`.
/// Compatible con archivos `.md` externos de Obsidian, Notion o Logseq sin frontmatter.
pub fn parse_frontmatter(raw: &str) -> (HashMap<String, String>, String) {
    let norm = raw.replace("\r\n", "\n");
    let mut meta: HashMap<String, String> = HashMap::new();
    let trimmed_start = norm.trim_start_matches('\u{feff}');
    if let Some(rest) = trimmed_start.strip_prefix("---\n") {
        if let Some(end_idx) = rest.find("\n---\n") {
            let yaml_block = &rest[..end_idx];
            let body = rest[end_idx + 5..].trim_start_matches('\n').to_string();
            for line in yaml_block.lines() {
                if let Some((k, v)) = line.split_once(':') {
                    let key = k.trim().to_lowercase();
                    let val = v
                        .trim()
                        .trim_matches('"')
                        .trim_matches('\'')
                        .trim()
                        .to_string();
                    if !key.is_empty() {
                        meta.insert(key, val);
                    }
                }
            }
            return (meta, body);
        }
    }
    (meta, trimmed_start.to_string())
}

fn yaml_escape(s: &str) -> String {
    let clean = s.replace('\r', " ").replace('\n', " ").replace('"', "\\\"");
    format!("\"{clean}\"")
}

/// Serializa metadatos y cuerpo en formato Markdown estándar con YAML Frontmatter.
pub fn build_markdown_with_frontmatter(
    id: &str,
    title: &str,
    category: &str,
    category_icon: &str,
    tags: &str,
    created_at: &str,
    updated_at: &str,
    body: &str,
) -> String {
    format!(
        "---\nid: {}\ntitle: {}\ncategory: {}\ncategory_icon: {}\ntags: {}\ncreated_at: {}\nupdated_at: {}\n---\n\n{}",
        yaml_escape(id),
        yaml_escape(title),
        yaml_escape(category),
        yaml_escape(category_icon),
        yaml_escape(tags),
        yaml_escape(created_at),
        yaml_escape(updated_at),
        body
    )
}

fn default_categories() -> Value {
    json!([
        { "id": "cat_general", "name": "General", "icon": "📝" },
        { "id": "cat_propiedades", "name": "Propiedades", "icon": "🏠" },
        { "id": "cat_clientes", "name": "Clientes", "icon": "👤" },
        { "id": "cat_operaciones", "name": "Operaciones", "icon": "💰" },
        { "id": "cat_ideas", "name": "Ideas y Reuniones", "icon": "💡" }
    ])
}

pub fn load_categories(notes_dir: &Path) -> Value {
    let p = notes_dir.join(CATEGORIES_FILE);
    if let Ok(raw) = fs::read_to_string(&p) {
        if let Ok(val) = serde_json::from_str::<Value>(&raw) {
            if val.as_array().map(|a| !a.is_empty()).unwrap_or(false) {
                return val;
            }
        }
    }
    default_categories()
}

pub fn save_categories(st: &WorkspaceStorage, categories: &Value) -> Result<Value, String> {
    let dir = st.notes_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("No se pudo crear carpeta de notas: {e}"))?;
    let bytes = serde_json::to_vec_pretty(categories).map_err(|e| e.to_string())?;
    atomic_write_bytes(&dir.join(CATEGORIES_FILE), &bytes)?;
    Ok(json!({ "status": "ok", "categories": categories }))
}

pub fn list_notes_and_categories(st: &WorkspaceStorage) -> Result<Value, String> {
    let dir = st.notes_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("No se pudo crear carpeta de notas: {e}"))?;
    let categories = load_categories(&dir);
    let mut notes: Vec<Value> = Vec::new();

    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let fname = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("")
                .to_string();
            if !fname.to_lowercase().ends_with(".md") {
                continue;
            }
            let Ok(raw) = fs::read_to_string(&path) else {
                continue;
            };
            let (meta, body) = parse_frontmatter(&raw);
            let stem = fname.strip_suffix(".md").unwrap_or(&fname).to_string();
            let title = meta
                .get("title")
                .filter(|s| !s.trim().is_empty())
                .cloned()
                .unwrap_or_else(|| stem.clone());
            let id = meta
                .get("id")
                .filter(|s| !s.trim().is_empty())
                .cloned()
                .unwrap_or_else(|| format!("note_{stem}"));
            let category = meta
                .get("category")
                .filter(|s| !s.trim().is_empty())
                .cloned()
                .unwrap_or_else(|| "General".to_string());
            let category_icon = meta
                .get("category_icon")
                .filter(|s| !s.trim().is_empty())
                .cloned()
                .unwrap_or_else(|| "📝".to_string());
            let tags = meta.get("tags").cloned().unwrap_or_default();
            let created_at = meta
                .get("created_at")
                .filter(|s| !s.trim().is_empty())
                .cloned()
                .unwrap_or_else(|| Local::now().to_rfc3339());
            let updated_at = meta
                .get("updated_at")
                .filter(|s| !s.trim().is_empty())
                .cloned()
                .unwrap_or_else(|| created_at.clone());

            notes.push(json!({
                "id": id,
                "filename": fname,
                "title": title,
                "category": category,
                "categoryIcon": category_icon,
                "tags": tags,
                "createdAt": created_at,
                "updatedAt": updated_at,
                "body": body
            }));
        }
    }

    notes.sort_by(|a, b| {
        let ua = a.get("updatedAt").and_then(|v| v.as_str()).unwrap_or("");
        let ub = b.get("updatedAt").and_then(|v| v.as_str()).unwrap_or("");
        ub.cmp(ua)
    });

    Ok(json!({
        "status": "ok",
        "notes_dir": dir.to_string_lossy(),
        "categories": categories,
        "notes": notes
    }))
}

pub fn save_note(st: &WorkspaceStorage, payload: &Value) -> Result<Value, String> {
    let dir = st.notes_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("No se pudo crear carpeta de notas: {e}"))?;

    let now = Local::now().to_rfc3339();
    let title = payload
        .get("title")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Nota sin titulo")
        .to_string();
    let id = payload
        .get("id")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("note_{}", Local::now().timestamp_millis()));
    let category = payload
        .get("category")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("General")
        .to_string();
    let category_icon = payload
        .get("categoryIcon")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("📝")
        .to_string();
    let tags = payload
        .get("tags")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let created_at = payload
        .get("createdAt")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&now)
        .to_string();
    let body = payload
        .get("body")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let prev_filename = payload
        .get("prevFilename")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("");

    let filename = sanitize_note_filename(&title);
    let target_path = dir.join(&filename);
    let md_content = build_markdown_with_frontmatter(
        &id,
        &title,
        &category,
        &category_icon,
        &tags,
        &created_at,
        &now,
        &body,
    );
    atomic_write_bytes(&target_path, md_content.as_bytes())?;

    // Si cambió el título (renombre), eliminar el archivo .md anterior de forma segura
    if !prev_filename.is_empty()
        && prev_filename != filename
        && !prev_filename.contains('/')
        && !prev_filename.contains('\\')
        && !prev_filename.contains("..")
        && prev_filename.to_lowercase().ends_with(".md")
    {
        let old_path = dir.join(prev_filename);
        if old_path.exists() {
            let _ = fs::remove_file(&old_path);
        }
        st.delete_note_fts(prev_filename);
    }
    st.upsert_note_fts(&filename, &title, &category, &tags, &body);

    Ok(json!({
        "status": "ok",
        "note": {
            "id": id,
            "filename": filename,
            "title": title,
            "category": category,
            "categoryIcon": category_icon,
            "tags": tags,
            "createdAt": created_at,
            "updatedAt": now,
            "body": body
        }
    }))
}

pub fn delete_note(st: &WorkspaceStorage, filename: &str) -> Result<Value, String> {
    let clean = filename.trim();
    if clean.is_empty()
        || clean.contains('/')
        || clean.contains('\\')
        || clean.contains("..")
        || !clean.to_lowercase().ends_with(".md")
    {
        return Err("Nombre de archivo .md inválido.".to_string());
    }
    let path = st.notes_dir().join(clean);
    if path.exists() {
        fs::remove_file(&path).map_err(|e| format!("No se pudo eliminar la nota: {e}"))?;
    }
    st.delete_note_fts(clean);
    Ok(json!({ "status": "ok", "deleted": clean }))
}


/// Elimina una categoría de `_categories.json` y, según `mode`:
/// - `"delete_notes"`: borra físicamente todos los archivos `.md` pertenecientes a esa categoría.
/// - `"move"` (por defecto): reasigna esas notas a `target_category` (ej. `"General"`).
pub fn delete_category(
    st: &WorkspaceStorage,
    name: &str,
    mode: &str,
    target_category: &str,
) -> Result<Value, String> {
    let cat_name = name.trim();
    if cat_name.is_empty() || cat_name.eq_ignore_ascii_case("General") {
        return Err("No se puede eliminar la categoría base General.".to_string());
    }
    let dir = st.notes_dir();
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;

    let mut cats = load_categories(&dir).as_array().cloned().unwrap_or_default();
    cats.retain(|c| {
        let cname = c.get("name").and_then(|v| v.as_str()).unwrap_or("").trim();
        !cname.eq_ignore_ascii_case(cat_name)
    });
    if cats.is_empty() {
        cats = default_categories().as_array().cloned().unwrap_or_default();
    }
    let cats_val = Value::Array(cats.clone());
    save_categories(st, &cats_val)?;

    let target_name = if target_category.trim().is_empty() {
        "General"
    } else {
        target_category.trim()
    };
    let target_icon = cats
        .iter()
        .find(|c| {
            c.get("name")
                .and_then(|v| v.as_str())
                .map(|s| s.eq_ignore_ascii_case(target_name))
                .unwrap_or(false)
        })
        .and_then(|c| c.get("icon").and_then(|v| v.as_str()))
        .unwrap_or("📝")
        .to_string();

    let delete_all = mode.trim().eq_ignore_ascii_case("delete_notes");
    let now = Local::now().format("%Y-%m-%d %H:%M:%S").to_string();
    let mut affected: usize = 0;

    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let ext_ok = path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("md"))
                .unwrap_or(false);
            if !ext_ok {
                continue;
            }
            let Ok(raw) = fs::read_to_string(&path) else { continue };
            let (meta, body) = parse_frontmatter(&raw);
            let note_cat = meta.get("category").map(|s| s.as_str()).unwrap_or("General");
            if !note_cat.eq_ignore_ascii_case(cat_name) {
                continue;
            }
            if delete_all {
                if fs::remove_file(&path).is_ok() {
                    affected += 1;
                }
            } else {
                let stem = path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("Nota")
                    .to_string();
                let id = meta.get("id").cloned().unwrap_or_else(|| format!("note_{stem}"));
                let title = meta.get("title").cloned().unwrap_or(stem);
                let tags = meta.get("tags").cloned().unwrap_or_default();
                let created_at = meta.get("created_at").cloned().unwrap_or_else(|| now.clone());
                let updated_md = build_markdown_with_frontmatter(
                    &id,
                    &title,
                    target_name,
                    &target_icon,
                    &tags,
                    &created_at,
                    &now,
                    &body,
                );
                if atomic_write_bytes(&path, updated_md.as_bytes()).is_ok() {
                    affected += 1;
                }
            }
        }
    }

    Ok(json!({
        "status": "ok",
        "deleted_category": cat_name,
        "mode": if delete_all { "delete_notes" } else { "move" },
        "target_category": target_name,
        "affected_notes": affected
    }))
}


/// Sanitiza el nombre de una categoría para usarlo como subcarpeta dentro del ZIP exportado.
fn sanitize_category_folder(cat: &str) -> String {
    let trimmed = cat.trim();
    let base = if trimmed.is_empty() { "General" } else { trimmed };
    let mut out = String::with_capacity(base.len());
    for ch in base.chars() {
        let forbidden = matches!(ch, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|')
            || ch.is_control();
        if forbidden {
            out.push(' ');
        } else {
            out.push(ch);
        }
    }
    let collapsed = out
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim_matches('.')
        .trim()
        .to_string();
    if collapsed.is_empty() {
        "General".to_string()
    } else {
        collapsed.chars().take(64).collect()
    }
}

/// Exporta exclusivamente todas las Notas (.md) en un archivo ZIP organizado en subcarpetas
/// por Categoría, incluyendo un `INDICE_NOTAS.md` general y `_categories.json`.
pub fn export_notes_zip(st: &WorkspaceStorage) -> Result<Value, String> {
    use std::collections::{BTreeMap, HashSet};
    use std::io::{Cursor, Write};
    use zip::write::SimpleFileOptions;
    use zip::{CompressionMethod, ZipWriter};

    let listed = list_notes_and_categories(st)?;
    let notes = listed["notes"].as_array().cloned().unwrap_or_default();
    let categories = listed["categories"].as_array().cloned().unwrap_or_default();

    let mut icon_by_cat: HashMap<String, String> = HashMap::new();
    for c in &categories {
        if let Some(name) = c.get("name").and_then(|v| v.as_str()) {
            let icon = c.get("icon").and_then(|v| v.as_str()).unwrap_or("📁");
            icon_by_cat.insert(name.to_string(), icon.to_string());
        }
    }

    let mut grouped: BTreeMap<String, Vec<Value>> = BTreeMap::new();
    for n in &notes {
        let cat = n
            .get("category")
            .and_then(|v| v.as_str())
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .unwrap_or("General")
            .to_string();
        grouped.entry(cat).or_default().push(n.clone());
    }

    let exports_dir = st.root.join("exportaciones");
    fs::create_dir_all(&exports_dir)
        .map_err(|e| format!("No se pudo crear carpeta de exportaciones: {e}"))?;

    let stamp = Local::now().format("%Y%m%d_%H%M%S").to_string();
    let filename = format!("HADRON_Notas_{stamp}.zip");
    let out_path = exports_dir.join(&filename);

    let mut buf: Vec<u8> = Vec::new();
    {
        let mut zf = ZipWriter::new(Cursor::new(&mut buf));
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

        let mut index_md = String::new();
        index_md.push_str("# Índice de Notas — HADRON CRM\n\n");
        index_md.push_str(&format!(
            "- **Exportado:** {}\n- **Total de notas:** {}\n- **Categorías con notas:** {}\n\n",
            Local::now().format("%d/%m/%Y %H:%M"),
            notes.len(),
            grouped.len()
        ));

        let mut used_paths: HashSet<String> = HashSet::new();

        for (cat_name, cat_notes) in &grouped {
            let folder = sanitize_category_folder(cat_name);
            let icon = icon_by_cat
                .get(cat_name)
                .map(|s| s.as_str())
                .unwrap_or("📁");
            index_md.push_str(&format!("## {icon} {cat_name} ({})\n\n", cat_notes.len()));

            for n in cat_notes {
                let id = n.get("id").and_then(|v| v.as_str()).unwrap_or("");
                let title = n.get("title").and_then(|v| v.as_str()).unwrap_or("Nota sin titulo");
                let cat_icon = n.get("categoryIcon").and_then(|v| v.as_str()).unwrap_or(icon);
                let tags = n.get("tags").and_then(|v| v.as_str()).unwrap_or("");
                let created_at = n.get("createdAt").and_then(|v| v.as_str()).unwrap_or("");
                let updated_at = n.get("updatedAt").and_then(|v| v.as_str()).unwrap_or("");
                let body = n.get("body").and_then(|v| v.as_str()).unwrap_or("");
                let orig_fn = n
                    .get("filename")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .map(|s| sanitize_note_filename(s))
                    .unwrap_or_else(|| sanitize_note_filename(title));

                let mut entry_path = format!("{folder}/{orig_fn}");
                if used_paths.contains(&entry_path.to_lowercase()) {
                    let stem = orig_fn.trim_end_matches(".md");
                    let mut k = 2usize;
                    loop {
                        let cand = format!("{folder}/{stem} ({k}).md");
                        if !used_paths.contains(&cand.to_lowercase()) {
                            entry_path = cand;
                            break;
                        }
                        k += 1;
                    }
                }
                used_paths.insert(entry_path.to_lowercase());

                let md_content = build_markdown_with_frontmatter(
                    id, title, cat_name, cat_icon, tags, created_at, updated_at, body,
                );
                zf.start_file(&entry_path, opts)
                    .map_err(|e| format!("Error creando entrada ZIP de nota: {e}"))?;
                zf.write_all(md_content.as_bytes())
                    .map_err(|e| format!("Error escribiendo nota en ZIP: {e}"))?;

                index_md.push_str(&format!("- **{title}** — `{entry_path}`\n"));
            }
            index_md.push('\n');
        }

        zf.start_file("INDICE_NOTAS.md", opts)
            .map_err(|e| format!("Error creando INDICE_NOTAS.md: {e}"))?;
        zf.write_all(index_md.as_bytes())
            .map_err(|e| format!("Error escribiendo INDICE_NOTAS.md: {e}"))?;

        let cats_json = serde_json::to_string_pretty(&categories)
            .map_err(|e| format!("Error serializando categorías: {e}"))?;
        zf.start_file("_categories.json", opts)
            .map_err(|e| format!("Error creando _categories.json en ZIP: {e}"))?;
        zf.write_all(cats_json.as_bytes())
            .map_err(|e| format!("Error escribiendo _categories.json en ZIP: {e}"))?;

        zf.finish()
            .map_err(|e| format!("Error finalizando ZIP de notas: {e}"))?;
    }

    atomic_write_bytes(&out_path, &buf)?;

    Ok(json!({
        "status": "ok",
        "filename": filename,
        "path": out_path.to_string_lossy(),
        "folder": exports_dir.to_string_lossy(),
        "notes_count": notes.len(),
        "categories_count": grouped.len()
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_notes_crud_rename_and_frontmatter_roundtrip() {
        let dir = std::env::temp_dir().join(format!(
            "hadron_notes_test_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let st = WorkspaceStorage::new(dir.clone()).expect("init workspace");

        let saved = save_note(
            &st,
            &json!({
                "id": "note_1",
                "title": "Reunión Ricardone 1200",
                "category": "Propiedades",
                "categoryIcon": "🏠",
                "tags": "tasacion, centro",
                "body": "Revisar [[prop:RAIZ-0001|Ricardone 1200]] con [[client:c_1|Juan Pérez]]."
            }),
        )
        .expect("save note");
        assert_eq!(saved["note"]["filename"], "Reunión Ricardone 1200.md");
        assert!(st.notes_dir().join("Reunión Ricardone 1200.md").exists());

        // Renombrar la nota y verificar que el archivo anterior se elimine
        let renamed = save_note(
            &st,
            &json!({
                "id": "note_1",
                "title": "Tasación Final Ricardone",
                "prevFilename": "Reunión Ricardone 1200.md",
                "category": "Propiedades",
                "categoryIcon": "🏠",
                "body": "Actualizado con valor final."
            }),
        )
        .expect("rename note");
        assert_eq!(renamed["note"]["filename"], "Tasación Final Ricardone.md");
        assert!(!st.notes_dir().join("Reunión Ricardone 1200.md").exists());
        assert!(st.notes_dir().join("Tasación Final Ricardone.md").exists());

        let listed = list_notes_and_categories(&st).expect("list notes");
        assert_eq!(listed["notes"].as_array().unwrap().len(), 1);
        assert_eq!(listed["notes"][0]["title"], "Tasación Final Ricardone");
        assert_eq!(listed["notes"][0]["category"], "Propiedades");

        delete_note(&st, "Tasación Final Ricardone.md").expect("delete note");
        assert!(!st.notes_dir().join("Tasación Final Ricardone.md").exists());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_delete_category_move_and_delete_notes() {
        let dir = std::env::temp_dir().join(format!(
            "hadron_notes_delcat_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let st = WorkspaceStorage::new(dir.clone()).expect("init workspace");
        save_categories(
            &st,
            &json!([
                {"id": "general", "name": "General", "icon": "📝"},
                {"id": "tas", "name": "Tasaciones", "icon": "📊"},
                {"id": "tmp", "name": "Borradores", "icon": "📌"}
            ]),
        )
        .expect("save cats");

        save_note(&st, &json!({ "id": "n1", "title": "Nota Tasacion", "category": "Tasaciones", "categoryIcon": "📊", "body": "Datos" })).unwrap();
        save_note(&st, &json!({ "id": "n2", "title": "Nota Borrador", "category": "Borradores", "categoryIcon": "📌", "body": "Descartable" })).unwrap();

        // 1. Mover notas de Tasaciones -> General
        let res_move = delete_category(&st, "Tasaciones", "move", "General").expect("move cat");
        assert_eq!(res_move["affected_notes"], 1);
        assert!(st.notes_dir().join("Nota Tasacion.md").exists());
        let listed1 = list_notes_and_categories(&st).unwrap();
        let moved_note = listed1["notes"].as_array().unwrap().iter().find(|n| n["title"] == "Nota Tasacion").unwrap();
        assert_eq!(moved_note["category"], "General");

        // 2. Eliminar categoría Borradores junto con sus notas
        let res_del = delete_category(&st, "Borradores", "delete_notes", "General").expect("del cat");
        assert_eq!(res_del["affected_notes"], 1);
        assert!(!st.notes_dir().join("Nota Borrador.md").exists());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_export_notes_zip_grouped_by_category() {
        let dir = std::env::temp_dir().join(format!(
            "hadron_notes_export_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let st = WorkspaceStorage::new(dir.clone()).expect("init workspace");
        save_note(&st, &json!({ "id": "e1", "title": "Nota Prop", "category": "Propiedades", "categoryIcon": "🏠", "body": "Detalle 1" })).unwrap();
        save_note(&st, &json!({ "id": "e2", "title": "Nota Cliente", "category": "Clientes", "categoryIcon": "👤", "body": "Detalle 2" })).unwrap();

        let res = export_notes_zip(&st).expect("export notes zip");
        assert_eq!(res["status"], "ok");
        assert_eq!(res["notes_count"], 2);
        assert_eq!(res["categories_count"], 2);
        let zip_path = std::path::PathBuf::from(res["path"].as_str().unwrap());
        assert!(zip_path.exists());

        let file = fs::File::open(&zip_path).expect("open exported zip");
        let mut archive = zip::ZipArchive::new(file).expect("read exported zip");
        let mut names: Vec<String> = Vec::new();
        for i in 0..archive.len() {
            names.push(archive.by_index(i).unwrap().name().unwrap().to_string());
        }
        assert!(names.iter().any(|n| n == "INDICE_NOTAS.md"));
        assert!(names.iter().any(|n| n == "_categories.json"));
        assert!(names.iter().any(|n| n.starts_with("Propiedades/") && n.ends_with(".md")));
        assert!(names.iter().any(|n| n.starts_with("Clientes/") && n.ends_with(".md")));

        let _ = fs::remove_dir_all(&dir);
    }
}
