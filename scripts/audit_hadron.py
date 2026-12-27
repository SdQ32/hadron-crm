#!/usr/bin/env python3
"""
scripts/audit_hadron.py
Auditor automático de 5 Anillos Concéntricos para HADRON CRM.
Diseñado para ejecutarse localmente antes de cada entrega y en GitHub Actions CI.

Anillo 1: Sintaxis JS (node --check) y patrones críticos de Rust (E0716, char newline, cached_regex, JSON).
Anillo 2: Contratos de structs (HadronConfig 100% sincronizado) y SemVer en manifiestos.
Anillo 3: Contratos cruzados IPC (Rust <-> Bridge) y DOM (HTML <-> JS sin IDs duplicados ni null-crash).
Anillo 4: Integridad de Backups, candado de Workspace y recarga completa de colecciones.
Anillo 5: Higiene de privacidad para repositorio público (cero datos personales/sensibles).
"""

import json
import os
import re
import subprocess
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
RS_DIR = os.path.join(ROOT, "src-tauri", "src")
JS_DIR = os.path.join(ROOT, "src-web", "js")
HTML_PATH = os.path.join(ROOT, "src-web", "index.html")

errors = []
warnings = []


def fail(ring: str, msg: str):
    errors.append(f"[{ring}] {msg}")


def warn(ring: str, msg: str):
    warnings.append(f"[{ring}] {msg}")


def read_text(path: str) -> str:
    with open(path, "r", encoding="utf-8", errors="ignore") as f:
        return f.read()


# =============================================================================
# ANILLO 1: MICRO (SINTAXIS JS + PATRONES COMPILACIÓN RUST + JSON)
# =============================================================================
def audit_ring_1():
    ring = "ANILLO-1"
    # 1a. JS syntax check via node --check (if node is available)
    if os.path.isdir(JS_DIR):
        node_missing = False
        for dirpath, _dirnames, filenames in os.walk(JS_DIR):
            if node_missing:
                break
            for fn in sorted(filenames):
                if not fn.endswith(".js"):
                    continue
                full = os.path.join(dirpath, fn)
                rel_js = os.path.relpath(full, JS_DIR)
                try:
                    res = subprocess.run(
                        ["node", "--check", full],
                        capture_output=True,
                        text=True,
                        timeout=15,
                    )
                    if res.returncode != 0:
                        fail(ring, f"Error de sintaxis JS en {rel_js}: {res.stderr.strip()}")
                except FileNotFoundError:
                    warn(ring, "node no encontrado en PATH; se omite node --check.")
                    node_missing = True
                    break

    # 1b. Rust static pattern checks (recursivo para soportar subcarpetas como commands/)
    for dirpath, _dirnames, filenames in os.walk(RS_DIR):
        for fn in sorted(filenames):
            if not fn.endswith(".rs"):
                continue
            full = os.path.join(dirpath, fn)
            rel_rs = os.path.relpath(full, RS_DIR)
            txt = read_text(full)
            lines = txt.splitlines()

            # Unescaped newline inside single-quoted char literal
            for i in range(len(lines) - 1):
                if lines[i].rstrip().endswith("'") and lines[i + 1].lstrip().startswith("'"):
                    fail(ring, f"Salto de línea sin escapar en literal char: {rel_rs}:{i+1}")

            # E0716: Vec<&str> borrowing from temporary String returned by function call
            for i, line in enumerate(lines, 1):
                if re.search(r"Vec<&str>\s*=\s*[a-zA-Z_][a-zA-Z0-9_]*\([^;]*$", line):
                    fail(ring, f"Posible E0716 (temporary value dropped while borrowed): {rel_rs}:{i}: {line.strip()}")
                if "cached_regex(&format!" in line:
                    fail(ring, f"cached_regex requiere &'static str, no &format!: {rel_rs}:{i}")

    # 1b-bis. Detección de marcadores de conflicto Git (<<<<<<< / >>>>>>>)
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in (".git", "target", "node_modules", "__pycache__")]
        for fn in filenames:
            if not fn.endswith((".rs", ".json", ".toml", ".js", ".css", ".html", ".yml", ".py")):
                continue
            fp = os.path.join(dirpath, fn)
            rel_fp = os.path.relpath(fp, ROOT)
            for idx, ln in enumerate(read_text(fp).splitlines(), 1):
                if ln.startswith("<<<<<<<") or ln.startswith(">>>>>>>"):
                    fail(ring, f"Marcador de conflicto Git sin resolver en {rel_fp}:{idx}")
                    break

    # 1c. JSON validity for tauri.conf.json
    tauri_conf = os.path.join(ROOT, "src-tauri", "tauri.conf.json")
    try:
        json.loads(read_text(tauri_conf))
    except Exception as e:
        fail(ring, f"tauri.conf.json inválido: {e}")


# =============================================================================
# ANILLO 2: CONTRATOS DE STRUCTS (HadronConfig) Y SEMVER
# =============================================================================
def audit_ring_2():
    ring = "ANILLO-2"
    # 2a. Extract all pub fields of HadronConfig in storage.rs
    storage_txt = read_text(os.path.join(RS_DIR, "storage.rs"))
    m_struct = re.search(r"pub struct HadronConfig\s*\{([^}]+)\}", storage_txt, re.S)
    if not m_struct:
        fail(ring, "No se encontró `pub struct HadronConfig` en storage.rs")
    else:
        cfg_fields = re.findall(r"pub\s+([a-zA-Z0-9_]+)\s*:", m_struct.group(1))
        if not cfg_fields:
            fail(ring, "HadronConfig no tiene campos públicos detectables.")
        else:
            # Verify every HadronConfig { ... } initializer without ..Default::default()
            for dirpath, _dirnames, filenames in os.walk(RS_DIR):
                for fn in sorted(filenames):
                    if not fn.endswith(".rs"):
                        continue
                    full_rs = os.path.join(dirpath, fn)
                    rel_rs = os.path.relpath(full_rs, RS_DIR)
                    txt = read_text(full_rs)
                    for m_init in re.finditer(r"(?<!->\s)(?<!struct\s)(?<!impl\s)\bHadronConfig\s*\{([^}]+)\}", txt, re.S):
                        body = m_init.group(1)
                        line_start = txt.rfind("\n", 0, m_init.start()) + 1
                        prefix = txt[line_start:m_init.start()]
                        if "..Default::default()" in body or "pub " in body or "->" in prefix or "struct " in prefix or "impl " in prefix:
                            continue
                        missing = [fld for fld in cfg_fields if not re.search(rf"\b{fld}\s*:", body)]
                        if missing:
                            line_no = txt[: m_init.start()].count("\n") + 1
                            fail(
                                ring,
                                f"Inicializador HadronConfig incompleto en {rel_rs}:{line_no} — faltan campos: {missing}",
                            )

    # 2b. Strict SemVer in Cargo.toml and tauri.conf.json
    semver_re = re.compile(r"^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$")
    cargo_txt = read_text(os.path.join(ROOT, "src-tauri", "Cargo.toml"))
    m_cv = re.search(r'(?m)^version\s*=\s*"([^"]+)"', cargo_txt)
    if not m_cv or not semver_re.match(m_cv.group(1)):
        fail(ring, f"Versión inválida (no SemVer) en Cargo.toml: {m_cv.group(1) if m_cv else 'N/A'}")

    try:
        tauri_conf = json.loads(read_text(os.path.join(ROOT, "src-tauri", "tauri.conf.json")))
    except Exception as e:
        fail(ring, f"No se pudo parsear src-tauri/tauri.conf.json (¿conflicto de Git o coma faltante?): {e}")
        return
    tv = str(tauri_conf.get("version", ""))
    if not semver_re.match(tv):
        fail(ring, f"Versión inválida (no SemVer) en tauri.conf.json: {tv}")

    # 2c. Parity of APP_VERSION in constants.rs vs index.html badge
    const_txt = read_text(os.path.join(RS_DIR, "constants.rs"))
    m_av = re.search(r'pub const APP_VERSION:\s*&str\s*=\s*"([^"]+)"', const_txt)
    html_txt = read_text(HTML_PATH)
    m_hv = re.search(r'id="appVersionBadge"[^>]*>v([^<]+)<', html_txt)
    if m_av and m_hv and m_av.group(1) != m_hv.group(1):
        fail(ring, f"Desfase de versión: constants.rs={m_av.group(1)} vs index.html={m_hv.group(1)}")


# =============================================================================
# ANILLO 3: CONTRATOS CRUZADOS IPC (RUST <-> BRIDGE) Y DOM (HTML <-> JS)
# =============================================================================
def audit_ring_3():
    ring = "ANILLO-3"
    html_txt = read_text(HTML_PATH)
    ids = re.findall(r'\bid="([^"]+)"', html_txt)
    seen, dups = set(), []
    for i in ids:
        if i in seen:
            dups.append(i)
        seen.add(i)
    if dups:
        fail(ring, f"IDs duplicados en src-web/index.html: {sorted(set(dups))}")

    # Check unguarded document.getElementById('X').addEventListener on removed/non-existent IDs
    known_dynamic_prefixes = ("hadronSpell", "note", "photo", "bulk", "ctx", "hadronProf")
    for dirpath, _dirnames, filenames in os.walk(JS_DIR):
        for fn in sorted(filenames):
            if not fn.endswith(".js"):
                continue
            full_js = os.path.join(dirpath, fn)
            rel_js = os.path.relpath(full_js, JS_DIR)
            txt = read_text(full_js)
            for ln_no, line in enumerate(txt.splitlines(), 1):
                if "if (false)" in line:
                    warn(ring, f"Código muerto `if (false)` detectado en {rel_js}:{ln_no}")
                for m in re.finditer(r"document\.getElementById\(['\"]([A-Za-z0-9_-]+)['\"]\)\.addEventListener", line):
                    eid = m.group(1)
                    if eid not in seen and not eid.startswith(known_dynamic_prefixes):
                        # Allow if dynamically created in same file
                        if f"id = '{eid}'" not in txt and f'id="{eid}"' not in txt and f"id = `{eid}`" not in txt:
                            fail(ring, f"Listener sin optional chaining sobre ID inexistente #{eid} en {rel_js}:{ln_no}")

    # Check IPC commands invoked in hadron_api_bridge.js exist in src-tauri/src/**/*.rs
    defined_cmds = set()
    for dirpath, _dirnames, filenames in os.walk(RS_DIR):
        for fn in filenames:
            if fn.endswith(".rs"):
                defined_cmds.update(re.findall(r"pub\s+(?:async\s+)?fn\s+(cmd_[a-zA-Z0-9_]+)\s*\(", read_text(os.path.join(dirpath, fn))))
    bridge_path = os.path.join(JS_DIR, "core", "api_bridge.js")
    if not os.path.exists(bridge_path):
        bridge_path = os.path.join(JS_DIR, "hadron_api_bridge.js")
    bridge_txt = read_text(bridge_path)
    invoked_cmds = set(re.findall(r"['\"](cmd_[a-zA-Z0-9_]+)['\"]", bridge_txt))
    missing_cmds = sorted(invoked_cmds - defined_cmds)
    if missing_cmds:
        fail(ring, f"Comandos IPC invocados en bridge pero ausentes en Rust: {missing_cmds}")


# =============================================================================
# ANILLO 4: INTEGRIDAD DE BACKUPS, WORKSPACE Y CERO PÉRDIDA DE DATOS
# =============================================================================
def audit_ring_4():
    ring = "ANILLO-4"
    storage_txt = read_text(os.path.join(RS_DIR, "storage.rs"))
    if "needs_setup" not in storage_txt:
        fail(ring, "No se detectó el candado `needs_setup` en storage.rs")

    backups_txt = read_text(os.path.join(RS_DIR, "backups.rs"))
    if "integrity_check" not in backups_txt and "integrity_verified" not in backups_txt:
        fail(ring, "backups.rs no contiene verificación de integridad SQLite")

    core_path = os.path.join(JS_DIR, "core", "app.js")
    if not os.path.exists(core_path):
        core_path = os.path.join(JS_DIR, "hadron_core_app.js")
    core_js = read_text(core_path)
    if "executeSelectiveRestore" in core_js:
        m_fn = re.search(r"const executeSelectiveRestore = async[\s\S]{0,2200}", core_js)
        snippet = m_fn.group(0) if m_fn else ""
        for col in ("properties", "clients", "inquiries", "weekly_activity", "sold_records", "tasks", "goals", "speeches"):
            if f"{col}:" not in snippet:
                fail(ring, f"executeSelectiveRestore no recarga la colección `{col}` tras restaurar backup")

    const_txt = read_text(os.path.join(RS_DIR, "constants.rs"))
    if '"spell_custom_dict"' not in const_txt:
        fail(ring, "constants.rs no incluye `spell_custom_dict` en DEFAULT_CRM_KEYS para backup integral")
    if '"properties"' not in backups_txt or '"spell_custom_dict"' not in backups_txt:
        fail(ring, "backups.rs debe soportar restauración selectiva de `properties` y `spell_custom_dict`")
    spell_path = os.path.join(JS_DIR, "ui", "spellcheck.js")
    if not os.path.exists(spell_path):
        spell_path = os.path.join(JS_DIR, "hadron_spellcheck.js")
    spell_js = read_text(spell_path)
    if "importCustomDict" not in spell_js:
        fail(ring, "ui/spellcheck.js no expone `importCustomDict` para restaurar diccionario desde backup")


# =============================================================================
# ANILLO 5: PRIVACIDAD E HIGIENE DE REPOSITORIO PÚBLICO
# =============================================================================
def audit_ring_5():
    ring = "ANILLO-5"
    secret_patterns = [
        ("posible API key de Google/Gemini", re.compile(r"AIza[0-9A-Za-z_-]{35}")),
        ("posible token privado de GitHub", re.compile(r"ghp_[0-9A-Za-z]{36}")),
        ("posible teléfono argentino real en código", re.compile(r"\b549?341\d{7}\b")),
    ]
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in (".git", "target", "node_modules", "__pycache__")]
        for fn in filenames:
            if not fn.endswith((".rs", ".js", ".html", ".md", ".json", ".toml", ".yml", ".yaml")):
                continue
            if fn in ("es_ar_dict.txt", "audit_hadron.py"):
                continue
            full = os.path.join(dirpath, fn)
            content = read_text(full)
            for label, rx in secret_patterns:
                if rx.search(content):
                    rel = os.path.relpath(full, ROOT)
                    fail(ring, f"Posible dato sensible ({label}) encontrado en {rel}")


# =============================================================================
# ANILLO 6: PARIDAD DE RUTAS /api/*, CLAVES DE /api/config Y TÍTULO ESTÁTICO
# =============================================================================
def audit_ring_6():
    ring = "ANILLO-6"
    bridge_txt = read_text(os.path.join(JS_DIR, "core", "api_bridge.js"))
    storage_txt = read_text(os.path.join(RS_DIR, "storage.rs"))
    tauri_conf = read_text(os.path.join(ROOT, "src-tauri", "tauri.conf.json"))

    # 1. Título estático protegido
    if '"title": "HADRON — CRM Inmobiliario Local"' not in tauri_conf:
        fail(ring, 'tauri.conf.json no conserva el título estático "HADRON — CRM Inmobiliario Local"')

    # 2. Extraer campos válidos de HadronConfig en storage.rs
    cfg_block_m = re.search(r"pub struct HadronConfig\s*\{([^}]+)\}", storage_txt, re.S)
    valid_cfg_keys = set()
    if cfg_block_m:
        valid_cfg_keys = set(re.findall(r"pub\s+([a-zA-Z0-9_]+)\s*:", cfg_block_m.group(1)))

    # 3. Verificar llamadas literales a /api/* y claves enviadas a /api/config en todo src-web/js/
    api_call_re = re.compile(r"""(?:fetch|apiJson)\s*\(\s*['"](/api/[a-zA-Z0-9_/-]+)['"]""")
    cfg_post_re = re.compile(r"""apiJson\(\s*['"]/api/config['"]\s*,\s*['"]POST['"]\s*,\s*\{([^}]+)\}""", re.S)
    for dirpath, _, filenames in os.walk(JS_DIR):
        for fn in filenames:
            if not fn.endswith(".js") or fn == "api_bridge.js":
                continue
            full = os.path.join(dirpath, fn)
            rel = os.path.relpath(full, ROOT)
            txt = read_text(full)
            for m in api_call_re.finditer(txt):
                route = m.group(1)
                # Comprobar que la ruta literal o su prefijo exista en api_bridge.js
                if route not in bridge_txt and route.rstrip("/") not in bridge_txt:
                    fail(ring, f"Ruta {route} llamada en {rel} no está declarada en api_bridge.js")
            if valid_cfg_keys:
                for cm in cfg_post_re.finditer(txt):
                    body_str = cm.group(1)
                    for km in re.finditer(r"([a-zA-Z_][a-zA-Z0-9_]*)\s*:", body_str):
                        k = km.group(1)
                        if k not in valid_cfg_keys:
                            fail(ring, f"Clave desconocida '{k}' enviada a POST /api/config en {rel} (no existe en HadronConfig)")


def main():
    print("=== HADRON 6-RING CODE AUDIT ===")
    audit_ring_1()
    audit_ring_2()
    audit_ring_3()
    audit_ring_4()
    audit_ring_5()
    audit_ring_6()

    for w in warnings:
        print(f"WARN  {w}")
    if errors:
        for e in errors:
            print(f"ERROR {e}")
        print(f"\nRESULTADO: FALLÓ con {len(errors)} error(es) y {len(warnings)} advertencia(s).")
        sys.exit(1)

    print(f"RESULTADO: APROBADO (6/6 anillos limpios, {len(warnings)} advertencia(s)).")
    sys.exit(0)


if __name__ == "__main__":
    main()
