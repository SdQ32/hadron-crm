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
    }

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
}
