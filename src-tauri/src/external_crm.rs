//! Ventana secundaria aislada con sesión persistente, barra de pestañas y carga visual para CRMs externos
//! (Adinco, Tokko Broker, Xintel, KiteProp, MapaProp, 2clics, etc.).
//!
//! Principios de diseño y rendimiento (`v1.6.1-nightly.3`):
//! - Creación 100% bajo demanda: consume 0 MB de RAM hasta que el usuario abre un CRM.
//! - Ocupa exactamente el mismo espacio/tamaño que la ventana principal de HADRON para integrarse en bloques.
//! - Barra superior liviana en Shadow DOM (estética Cupertino) con:
//!   - Indicador visual de carga al iniciar sesión o navegar.
//!   - Pestañas reales que capturan enlaces `target="_blank"` y `window.open()` (soluciona fichas en Adinco).
//!   - Botón "Apagar CRM Externo" que cierra y destruye la ventana, liberando 100% de la RAM de inmediato
//!     mientras mantiene las cookies/sesión guardadas en disco (`webview_sessions/crm_externo`).
//! - `disable_drag_drop_handler()` activado para permitir arrastrar archivos/fotos nativamente.
//! - El label `"hadron_external_crm"` NO está en `capabilities/default.json` (cero acceso al IPC de Tauri).
//! - Solo activo en escritorio (`not(android/ios)`). En Android compila un stub limpio.

use serde_json::Value;

pub const EXTERNAL_CRM_WINDOW_LABEL: &str = "hadron_external_crm";

/// Valida y normaliza una URL de CRM externo (solo http/https; soporta `www.` o dominio simple).
pub fn sanitize_external_crm_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Ingresá una URL válida para abrir el CRM externo.".into());
    }
    let lower = trimmed.to_lowercase();
    let http_prefix = concat!("http", "://");
    let https_prefix = concat!("https", "://");
    let normalized = if lower.starts_with(http_prefix) || lower.starts_with(https_prefix) {
        trimmed.to_string()
    } else if lower.starts_with("www.") {
        format!("{https_prefix}{trimmed}")
    } else if !lower.contains("://") && lower.contains('.') && !lower.contains(' ') {
        format!("{https_prefix}{trimmed}")
    } else {
        return Err("Solo se permiten direcciones web http o https para el CRM externo.".into());
    };

    let parsed = tauri::Url::parse(&normalized)
        .map_err(|e| format!("URL de CRM externo inválida ({normalized}): {e}"))?;
    match parsed.scheme() {
        "http" | "https" => Ok(parsed.to_string()),
        _ => Err("Solo se permiten direcciones web http o https para el CRM externo.".into()),
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod desktop_impl {
    use super::{sanitize_external_crm_url, EXTERNAL_CRM_WINDOW_LABEL};
    use crate::storage::{append_structured_log, WorkspaceStorage};
    use serde_json::{json, Value};
    use std::sync::{Mutex, OnceLock};
    use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

    /// Estado autoritativo de pestañas en memoria Rust: sobrevive a redirecciones, recargas y cambios de dominio
    /// (donde Chromium/WebView2 borra `window.name` y separa `sessionStorage`).
    static HOST_TABS_STATE: OnceLock<Mutex<String>> = OnceLock::new();

    fn host_tabs_lock() -> &'static Mutex<String> {
        HOST_TABS_STATE.get_or_init(|| Mutex::new(String::new()))
    }

    fn set_host_tabs_state(json_str: String) {
        if let Ok(mut g) = host_tabs_lock().lock() {
            *g = json_str;
        }
    }

    fn get_host_tabs_state() -> String {
        host_tabs_lock().lock().map(|g| g.clone()).unwrap_or_default()
    }

    fn clear_host_tabs_state() {
        set_host_tabs_state(String::new());
    }

    fn build_window_title(title: Option<&str>) -> String {
        let clean = title.unwrap_or("").trim();
        if clean.is_empty() {
            "HADRON · CRM Externo".to_string()
        } else {
            format!("HADRON · {clean}")
        }
    }

    const CLOSE_SENTINEL_HOST: &str = "hadron-close-crm.local";
    const TITLE_SYNC_PREFIX: &str = "__HADRON_TABS_SYNC__:";

    /// Barra superior Cupertino conectada estilo HADRON dentro de la ventana CRM:
    /// - Estado de pestañas respaldado en Rust vía `on_document_title_changed` (cero impacto en navegación ni carga)
    /// - Clic con la ruedita central sobre cualquier pestaña la cierra al instante
    /// - Barra de progreso (4px) y botón "Apagar CRM Externo" para liberar 100% RAM
    fn build_crm_tabs_init_script() -> &'static str {
        r#"(function(){
  if (window !== window.top || window.__hadronCrmTabsInit) return;
  window.__hadronCrmTabsInit = true;
  const KEY = '__hadron_crm_tabs_v5';
  const ACTIVE_KEY = '__hadron_crm_active_tab_v5';
  const WIN_PREFIX = '__HADRON_CRM_STATE_V5__::';
  const TITLE_SYNC_PREFIX = '__HADRON_TABS_SYNC__:';
  const BAR_H = 44;
  const CLOSE_URL = 'https://hadron-close-crm.local/poweroff';
  let tabSeq = 0;
  let isNavigatingAway = false;
  let lastOpenUrl = '';
  let lastOpenTs = 0;
  let hostMirror = null;

  function makeTabId() {
    tabSeq += 1;
    return 'tab_' + Date.now().toString(36) + '_' + tabSeq + '_' + Math.random().toString(36).slice(2, 5);
  }
  function readWinState() {
    if (hostMirror && typeof hostMirror === 'object' && Array.isArray(hostMirror.tabs)) {
      return hostMirror;
    }
    try {
      if (typeof window.name === 'string' && window.name.startsWith(WIN_PREFIX)) {
        const obj = JSON.parse(window.name.slice(WIN_PREFIX.length));
        if (obj && typeof obj === 'object') return obj;
      }
    } catch (_) {}
    return null;
  }
  let isPulsingTitle = false;
  function pushStateToRust(obj) {
    try {
      if (!document || typeof document.title !== 'string') return;
      const payload = JSON.stringify({ tabs: (obj.tabs || []).slice(-14), activeId: obj.activeId || '' });
      const prev = document.title.startsWith(TITLE_SYNC_PREFIX) ? '' : document.title;
      isPulsingTitle = true;
      document.title = TITLE_SYNC_PREFIX + payload;
      document.title = prev;
      isPulsingTitle = false;
    } catch (_) {
      isPulsingTitle = false;
    }
  }
  function writeWinState(obj, syncHost) {
    hostMirror = { tabs: (obj.tabs || []).slice(-14), activeId: obj.activeId || '' };
    try { window.name = WIN_PREFIX + JSON.stringify(hostMirror); } catch (_) {}
    try {
      sessionStorage.setItem(KEY, JSON.stringify(hostMirror.tabs));
      sessionStorage.setItem(ACTIVE_KEY, hostMirror.activeId);
    } catch (_) {}
    if (syncHost !== false) pushStateToRust(hostMirror);
  }
  function loadTabs() {
    const ws = readWinState();
    if (ws && Array.isArray(ws.tabs) && ws.tabs.length) {
      return ws.tabs.filter(t => t && t.id && t.url);
    }
    try {
      const parsed = JSON.parse(sessionStorage.getItem(KEY) || '[]');
      return Array.isArray(parsed) ? parsed.filter(t => t && t.id && t.url) : [];
    } catch (_) { return []; }
  }
  function saveTabs(list, syncHost) {
    const trimmed = list.slice(-14);
    const ws = readWinState() || { tabs: [], activeId: '' };
    ws.tabs = trimmed;
    writeWinState(ws, syncHost);
  }
  function getActiveTabId() {
    const ws = readWinState();
    if (ws && typeof ws.activeId === 'string' && ws.activeId) return ws.activeId;
    try { return sessionStorage.getItem(ACTIVE_KEY) || ''; } catch (_) { return ''; }
  }
  function setActiveTabId(id, syncHost) {
    const ws = readWinState() || { tabs: loadTabs(), activeId: '' };
    ws.activeId = id || '';
    writeWinState(ws, syncHost);
  }
  function cleanLabel(raw) {
    return String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 28);
  }
  function shortTitle(url, fallback) {
    const cleanFb = cleanLabel(fallback);
    if (cleanFb && cleanFb !== url && !/^https?:\/\//i.test(cleanFb)) return cleanFb;
    try {
      const u = new URL(url);
      const seg = u.pathname.split('/').filter(Boolean).pop();
      return (seg ? decodeURIComponent(seg) : u.hostname.replace(/^www\./, '')).slice(0, 28);
    } catch (_) { return 'Pestaña'; }
  }

  // Vincular esta instancia de documento a UN único PAGE_TAB_ID inmutable
  let tabs = loadTabs();
  const curUrl = location.href;
  let activeId = getActiveTabId();
  let activeIdx = tabs.findIndex(t => t.id === activeId);
  if (activeIdx === -1) {
    activeIdx = tabs.findIndex(t => t.url === curUrl);
  }
  if (activeIdx === -1) {
    const newId = makeTabId();
    tabs.push({ id: newId, url: curUrl, title: shortTitle(curUrl, document.title), titleLocked: false });
    if (tabs.length > 14) tabs.shift();
    activeId = newId;
    activeIdx = tabs.length - 1;
    setActiveTabId(activeId, false);
    saveTabs(tabs, false);
  } else {
    // Actualizar solo la pestaña propia si la URL cambió por navegación/redirección
    if (tabs[activeIdx].url !== curUrl) {
      tabs[activeIdx].url = curUrl;
      if (document.title && document.title.trim() && !document.title.startsWith(TITLE_SYNC_PREFIX)) {
        tabs[activeIdx].title = shortTitle(curUrl, document.title);
      } else if (!tabs[activeIdx].title) {
        tabs[activeIdx].title = shortTitle(curUrl, '');
      }
      tabs[activeIdx].titleLocked = false;
      saveTabs(tabs, false);
    }
    activeId = tabs[activeIdx].id;
    setActiveTabId(activeId, false);
  }
  const PAGE_TAB_ID = activeId;

  function navigateCurrentTo(url, targetTabId) {
    isNavigatingAway = true;
    if (targetTabId) setActiveTabId(targetTabId);
    showLoading();
    location.href = url;
  }

  function closeCrmWindow() {
    isNavigatingAway = true;
    showLoading();
    location.href = CLOSE_URL;
  }

  function openInTab(rawUrl, switchNow, hintTitle) {
    if (!rawUrl || /^javascript:/i.test(rawUrl)) return;
    let abs = rawUrl;
    try { abs = new URL(rawUrl, location.href).href; } catch (_) {}
    if (!/^https?:/i.test(abs)) return;

    // Evitar duplicación cuando un enlace dispara auxclick + click o onclick="window.open(...)"
    const now = Date.now();
    if (abs === lastOpenUrl && (now - lastOpenTs) < 350) return;
    lastOpenUrl = abs;
    lastOpenTs = now;

    tabs = loadTabs();
    const newId = makeTabId();
    const initialTitle = shortTitle(abs, hintTitle || '');
    tabs.push({ id: newId, url: abs, title: initialTitle, titleLocked: false });
    if (tabs.length > 14) tabs.shift();
    saveTabs(tabs);
    if (switchNow !== false) {
      navigateCurrentTo(abs, newId);
    } else {
      // Pestaña en segundo plano: NO cambiar ACTIVE_KEY ni tocar la pestaña activa
      renderTabs(false);
      prefetchUrl(abs);
    }
  }

  function closeTabAt(idx) {
    tabs = loadTabs();
    if (idx < 0 || idx >= tabs.length) return;
    if (tabs.length <= 1) {
      closeCrmWindow();
      return;
    }
    const curActive = getActiveTabId();
    const removed = tabs.splice(idx, 1)[0];
    saveTabs(tabs);
    if (removed && removed.id === curActive && tabs.length) {
      const nextTab = tabs[Math.max(0, idx - 1)];
      navigateCurrentTo(nextTab.url, nextTab.id);
    } else {
      renderTabs(false);
    }
  }

  // Prefetch liviano al pasar el mouse sobre enlaces para que el cambio de página sea más ágil
  const prefetched = new Set();
  function prefetchUrl(u) {
    if (!u || prefetched.has(u) || prefetched.size > 24 || !/^https?:/i.test(u)) return;
    prefetched.add(u);
    try {
      const link = document.createElement('link');
      link.rel = 'prefetch';
      link.href = u;
      (document.head || document.documentElement).appendChild(link);
    } catch (_) {}
  }
  document.addEventListener('mouseover', function(ev) {
    const a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
    if (a && a.href && /^https?:/i.test(a.href)) prefetchUrl(a.href);
  }, { passive: true, capture: true });

  // Interceptar window.open y enlaces target="_blank"
  const nativeOpen = window.open;
  window.open = function(u) {
    if (typeof u === 'string' && u.trim()) {
      openInTab(u.trim(), true, '');
      return window;
    }
    return nativeOpen ? nativeOpen.apply(window, arguments) : null;
  };

  function getLinkHint(a) {
    if (!a) return '';
    const t = a.getAttribute('title') || a.getAttribute('aria-label') || a.textContent || '';
    const cleaned = cleanLabel(t);
    return cleaned.length >= 2 ? cleaned : '';
  }

  document.addEventListener('click', function(ev) {
    if (ev.button !== 0) return;
    const a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
    if (!a) return;
    const href = a.getAttribute('href') || '';
    if (!href || href.startsWith('#') || /^javascript:/i.test(href)) return;
    const target = (a.getAttribute('target') || '').toLowerCase();
    if (target === '_blank' || target === 'new' || ev.ctrlKey || ev.metaKey) {
      ev.preventDefault();
      ev.stopPropagation();
      openInTab(a.href, true, getLinkHint(a));
    } else {
      isNavigatingAway = true;
      showLoading();
    }
  }, true);

  // Clic con la ruedita del mouse (botón central) abre el enlace en otra pestaña en segundo plano
  document.addEventListener('auxclick', function(ev) {
    if (ev.button !== 1) return;
    const a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
    if (!a) return;
    const href = a.getAttribute('href') || '';
    if (!href || href.startsWith('#') || /^javascript:/i.test(href)) return;
    ev.preventDefault();
    ev.stopPropagation();
    openInTab(a.href, false, getLinkHint(a));
  }, true);

  document.addEventListener('submit', function() { isNavigatingAway = true; showLoading(); }, true);

  // Atajos de teclado: Ctrl+W cerrar pestaña, Ctrl+R recargar, Alt+Flechas navegar, Ctrl+Tab cambiar pestaña
  document.addEventListener('keydown', function(ev) {
    const k = (ev.key || '').toLowerCase();
    if ((ev.ctrlKey || ev.metaKey) && k === 'w') {
      ev.preventDefault();
      tabs = loadTabs();
      const idx = tabs.findIndex(t => t.id === PAGE_TAB_ID);
      closeTabAt(idx === -1 ? 0 : idx);
    } else if ((ev.ctrlKey || ev.metaKey) && k === 'r') {
      ev.preventDefault();
      isNavigatingAway = true;
      showLoading();
      location.reload();
    } else if (ev.altKey && ev.key === 'ArrowLeft') {
      ev.preventDefault();
      isNavigatingAway = true;
      showLoading();
      history.back();
    } else if (ev.altKey && ev.key === 'ArrowRight') {
      ev.preventDefault();
      isNavigatingAway = true;
      showLoading();
      history.forward();
    } else if (ev.ctrlKey && ev.key === 'Tab') {
      ev.preventDefault();
      tabs = loadTabs();
      if (tabs.length > 1) {
        const idx = Math.max(0, tabs.findIndex(t => t.id === PAGE_TAB_ID));
        const next = ev.shiftKey ? (idx - 1 + tabs.length) % tabs.length : (idx + 1) % tabs.length;
        navigateCurrentTo(tabs[next].url, tabs[next].id);
      }
    }
  }, true);

  let host = null;
  let shadow = null;
  let loaderEl = null;

  function showLoading() {
    if (loaderEl) loaderEl.classList.add('loading');
  }
  function hideLoading() {
    if (loaderEl) loaderEl.classList.remove('loading');
  }

  function syncOwnTabTitle() {
    if (isNavigatingAway || isPulsingTitle) return;
    if (getActiveTabId() !== PAGE_TAB_ID) return;
    const rawTitle = (document.title || '').trim();
    if (!rawTitle || rawTitle.startsWith(TITLE_SYNC_PREFIX)) return;
    tabs = loadTabs();
    const myIdx = tabs.findIndex(t => t.id === PAGE_TAB_ID);
    if (myIdx === -1) return;
    const nextTitle = shortTitle(location.href, rawTitle);
    if (tabs[myIdx].title !== nextTitle || tabs[myIdx].url !== location.href) {
      tabs[myIdx].url = location.href;
      tabs[myIdx].title = nextTitle;
      tabs[myIdx].titleLocked = true;
      saveTabs(tabs);
    }
  }

  function renderTabs(captureTitleNow) {
    if (!shadow) return;
    const strip = shadow.getElementById('hc-tabs');
    if (!strip) return;
    if (captureTitleNow) syncOwnTabTitle();
    tabs = loadTabs();
    const aid = getActiveTabId() || PAGE_TAB_ID;
    strip.innerHTML = '';
    tabs.forEach((t, i) => {
      const isAct = t.id === aid;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hc-tab' + (isAct ? ' active' : '');
      const lbl = document.createElement('span');
      lbl.className = 'hc-tab-lbl';
      lbl.textContent = t.title || shortTitle(t.url, '');
      lbl.title = t.url;
      btn.appendChild(lbl);
      if (tabs.length > 1) {
        const x = document.createElement('span');
        x.className = 'hc-tab-x';
        x.textContent = '×';
        x.title = 'Cerrar pestaña (Ctrl+W)';
        x.addEventListener('click', (e) => {
          e.stopPropagation();
          closeTabAt(i);
        });
        btn.appendChild(x);
      }
      btn.addEventListener('mousedown', (e) => {
        if (e.button === 1) {
          e.preventDefault();
          e.stopPropagation();
          closeTabAt(i);
        }
      });
      btn.addEventListener('auxclick', (e) => {
        if (e.button === 1) { e.preventDefault(); e.stopPropagation(); }
      });
      btn.addEventListener('click', () => {
        if (!isAct) {
          navigateCurrentTo(t.url, t.id);
        }
      });
      strip.appendChild(btn);
    });
  }

  function watchTitleChanges() {
    if (window.__hadronTitleObs) return;
    const titleEl = document.querySelector('title');
    if (!titleEl) return;
    window.__hadronTitleObs = new MutationObserver(() => {
      if (!isNavigatingAway && !isPulsingTitle && getActiveTabId() === PAGE_TAB_ID) {
        renderTabs(true);
      }
    });
    window.__hadronTitleObs.observe(titleEl, { childList: true, characterData: true, subtree: true });
  }

  function mountBar() {
    if (host || !document.documentElement) return;
    host = document.createElement('div');
    host.id = 'hadron-crm-shell-bar';
    host.style.cssText = 'position:fixed;top:0;left:0;right:0;height:' + BAR_H + 'px;z-index:2147483647;overflow:hidden;';
    shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;}
        .bar{height:${BAR_H}px;background:#1c1c1e;border-bottom:1px solid rgba(255,255,255,.14);display:flex;align-items:flex-end;gap:8px;padding:0 10px;color:#f5f5f7;user-select:none;position:relative;overflow:hidden;}
        .nav{display:flex;gap:4px;flex-shrink:0;align-self:center;}
        .btn{height:28px;padding:0 9px;border-radius:8px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.06);color:#e5e5ea;font-size:12px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;}
        .btn:hover{background:rgba(255,255,255,.14);color:#fff;}
        .tabs{display:flex;align-items:flex-end;gap:3px;flex:1;min-width:0;overflow-x:auto;overflow-y:hidden;overscroll-behavior:none;scrollbar-width:none;height:${BAR_H}px;padding-top:8px;}
        .tabs::-webkit-scrollbar{display:none;}
        .hc-tab{height:35px;max-width:210px;padding:0 11px;border-radius:10px 10px 0 0;border:1px solid rgba(255,255,255,.08);border-bottom:none;background:rgba(255,255,255,.04);color:#aeaeb2;font-size:11.5px;cursor:pointer;display:inline-flex;align-items:center;gap:6px;flex-shrink:0;transition:background .12s,color .12s;}
        .hc-tab:hover{background:rgba(255,255,255,.09);color:#fff;}
        .hc-tab.active{background:#2c2c2e;border-color:rgba(10,132,255,.65);color:#fff;font-weight:600;box-shadow:inset 0 2px 0 #0a84ff;height:36px;}
        .hc-tab-lbl{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
        .hc-tab-x{opacity:.7;font-weight:700;padding:0 3px;border-radius:4px;}
        .hc-tab-x:hover{opacity:1;background:rgba(255,69,58,.32);color:#fff;}
        .off{align-self:center;background:rgba(255,69,58,.18);border-color:rgba(255,69,58,.45);color:#ff6961;font-weight:600;flex-shrink:0;}
        .off:hover{background:rgba(255,69,58,.32);color:#fff;}
        .loader{position:absolute;left:0;right:0;bottom:0;height:4px;background:transparent;overflow:hidden;pointer-events:none;z-index:2;}
        .loader.loading{background:rgba(10,132,255,.16);}
        .loader.loading::after{content:"";position:absolute;top:0;left:-42%;width:42%;height:100%;background:linear-gradient(90deg,#0a84ff,#64d2ff,#0a84ff);box-shadow:0 0 10px rgba(10,132,255,.75);animation:hcSlide .95s infinite ease-in-out;}
        @keyframes hcSlide{0%{left:-42%}100%{left:100%}}
      </style>
      <div class="bar">
        <div class="nav">
          <button id="hc-back" class="btn" title="Atrás (Alt+←)">←</button>
          <button id="hc-fwd" class="btn" title="Adelante (Alt+→)">→</button>
          <button id="hc-reload" class="btn" title="Recargar (Ctrl+R)">↻</button>
        </div>
        <div id="hc-tabs" class="tabs"></div>
        <button id="hc-poweroff" class="btn off" title="Apagar CRM externo y liberar RAM">Apagar CRM Externo</button>
        <div id="hc-loader" class="loader loading"></div>
      </div>
    `;
    document.documentElement.appendChild(host);
    document.documentElement.style.marginTop = BAR_H + 'px';
    loaderEl = shadow.getElementById('hc-loader');
    const tabsStrip = shadow.getElementById('hc-tabs');
    if (tabsStrip) {
      tabsStrip.addEventListener('wheel', (ev) => {
        ev.preventDefault();
        tabsStrip.scrollLeft += (ev.deltaY || ev.deltaX);
      }, { passive: false });
    }
    shadow.getElementById('hc-back').addEventListener('click', () => { isNavigatingAway = true; showLoading(); history.back(); });
    shadow.getElementById('hc-fwd').addEventListener('click', () => { isNavigatingAway = true; showLoading(); history.forward(); });
    shadow.getElementById('hc-reload').addEventListener('click', () => { isNavigatingAway = true; showLoading(); location.reload(); });
    shadow.getElementById('hc-poweroff').addEventListener('click', () => { closeCrmWindow(); });
    renderTabs(false);
  }

  // Montaje instantáneo en document_start sin esperar DOMContentLoaded de la web remota
  if (document.documentElement) {
    mountBar();
  } else {
    const mo = new MutationObserver(() => {
      if (document.documentElement) { mo.disconnect(); mountBar(); }
    });
    mo.observe(document, { childList: true });
  }
  window.__hadronApplyHostTabs = function(hostObj) {
    if (!hostObj || !Array.isArray(hostObj.tabs) || !hostObj.tabs.length) return;
    const list = hostObj.tabs.filter(t => t && t.id && t.url);
    if (!list.length) return;
    let aid = hostObj.activeId || '';
    let idx = list.findIndex(t => t.id === aid);
    if (idx === -1) idx = list.findIndex(t => t.url === location.href);
    if (idx === -1) {
      const id = makeTabId();
      list.push({ id, url: location.href, title: shortTitle(location.href, document.title), titleLocked: false });
      aid = id;
    } else {
      aid = list[idx].id;
      if (location.href && /^https?:/i.test(location.href)) {
        list[idx].url = location.href;
      }
      if (document.title && document.title.trim()) {
        list[idx].title = shortTitle(location.href, document.title);
      }
    }
    writeWinState({ tabs: list, activeId: aid }, false);
    tabs = list;
    mountBar();
    renderTabs(false);
  };
  document.addEventListener('DOMContentLoaded', () => { mountBar(); watchTitleChanges(); renderTabs(false); });
  window.addEventListener('load', () => { mountBar(); watchTitleChanges(); renderTabs(true); hideLoading(); });
  window.addEventListener('beforeunload', () => { isNavigatingAway = true; showLoading(); });
  setTimeout(() => { mountBar(); hideLoading(); }, 4500);
})();"#
    }

    pub fn open_external_crm(
        app: &AppHandle,
        url: String,
        title: Option<String>,
    ) -> Result<Value, String> {
        let clean_url = sanitize_external_crm_url(&url)?;
        let parsed_url = tauri::Url::parse(&clean_url)
            .map_err(|e| format!("URL de CRM externo inválida: {e}"))?;
        let win_title = build_window_title(title.as_deref());

        // 1. Reutilizar la ventana secundaria existente para evitar multiplicar procesos WebView2
        if let Some(existing) = app.get_webview_window(EXTERNAL_CRM_WINDOW_LABEL) {
            let _ = existing.set_title(&win_title);
            existing
                .navigate(parsed_url)
                .map_err(|e| format!("No se pudo navegar en la ventana del CRM externo: {e}"))?;
            let _ = existing.unminimize();
            let _ = existing.show();
            let _ = existing.set_focus();
            return Ok(json!({
                "status": "ok",
                "reused": true,
                "url": clean_url,
                "title": win_title
            }));
        }

        // 2. Carpeta de sesión persistente dentro del workspace (cookies/login sobreviven al cierre y reinicio)
        let st = WorkspaceStorage::for_app(app)?;
        let session_dir = st.root.join("webview_sessions").join("crm_externo");
        std::fs::create_dir_all(&session_dir)
            .map_err(|e| format!("No se pudo preparar la carpeta de sesión del CRM externo: {e}"))?;

        clear_host_tabs_state();
        let app_for_nav = app.clone();
        let mut builder = WebviewWindowBuilder::new(
            app,
            EXTERNAL_CRM_WINDOW_LABEL,
            WebviewUrl::External(parsed_url),
        )
        .title(&win_title)
        .data_directory(session_dir)
        .disable_drag_drop_handler()
        .initialization_script(build_crm_tabs_init_script())
        .on_document_title_changed(|_win, new_title| {
            if let Some(payload) = new_title.strip_prefix(TITLE_SYNC_PREFIX) {
                let trimmed = payload.trim();
                if trimmed.starts_with('{') && trimmed.len() <= 32_768 {
                    set_host_tabs_state(trimmed.to_string());
                }
            }
        })
        .on_navigation(move |nav_url| {
            if nav_url.host_str() == Some(CLOSE_SENTINEL_HOST) {
                let app_close = app_for_nav.clone();
                std::thread::spawn(move || {
                    let _ = close_external_crm(&app_close);
                });
                return false;
            }
            true
        })
        .on_page_load(|webview, payload| {
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                let saved = get_host_tabs_state();
                if !saved.is_empty() && saved.starts_with('{') {
                    let js = format!("window.__hadronApplyHostTabs && window.__hadronApplyHostTabs({saved});");
                    let _ = webview.eval(&js);
                }
            }
        })
        .resizable(true);

        // 3. Igualar el tamaño y posición de la ventana principal de HADRON para integrarse en bloques
        if let Some(main_win) = app.get_webview_window("main") {
            let scale = main_win.scale_factor().unwrap_or(1.0).max(1.0);
            if let (Ok(size), Ok(pos)) = (main_win.inner_size(), main_win.outer_position()) {
                let w = (size.width as f64 / scale).max(960.0);
                let h = (size.height as f64 / scale).max(640.0);
                let x = pos.x as f64 / scale;
                let y = pos.y as f64 / scale;
                builder = builder.inner_size(w, h).position(x, y);
            } else {
                builder = builder.inner_size(1380.0, 860.0).center();
            }
            if main_win.is_maximized().unwrap_or(false) {
                builder = builder.maximized(true);
            }
        } else {
            builder = builder.inner_size(1380.0, 860.0).center();
        }

        let win = builder
            .build()
            .map_err(|e| format!("No se pudo abrir la ventana del CRM externo: {e}"))?;
        let _ = win.show();
        let _ = win.set_focus();

        let app_ev = app.clone();
        win.on_window_event(move |event| {
            if matches!(event, tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed) {
                clear_host_tabs_state();
                let _ = app_ev.emit("hadron://ext-crm-closed", json!({ "open": false }));
            }
        });

        append_structured_log(
            &st.log_file(),
            "OK",
            "EXTERNAL_CRM_OPEN",
            "Abrir CRM externo con barra de pestañas, indicador de carga y sesión persistente",
            &format!("title={}, url={}", win_title, clean_url),
        );

        Ok(json!({
            "status": "ok",
            "reused": false,
            "url": clean_url,
            "title": win_title
        }))
    }

    pub fn close_external_crm(app: &AppHandle) -> Value {
        clear_host_tabs_state();
        let _ = app.emit("hadron://ext-crm-closed", json!({ "open": false }));
        if let Some(win) = app.get_webview_window(EXTERNAL_CRM_WINDOW_LABEL) {
            let _ = win.destroy();
            return json!({ "status": "ok", "closed": true });
        }
        json!({ "status": "ok", "closed": false })
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
mod mobile_stub {
    use serde_json::{json, Value};

    pub fn open_external_crm(
        _app: &tauri::AppHandle,
        _url: String,
        _title: Option<String>,
    ) -> Result<Value, String> {
        Err("La ventana secundaria de CRM externo está disponible en la versión de escritorio (Windows/macOS/Linux).".into())
    }

    pub fn close_external_crm(_app: &tauri::AppHandle) -> Value {
        json!({ "status": "ok", "closed": false, "unsupported": true })
    }
}

pub fn open_external_crm(
    app: &tauri::AppHandle,
    url: String,
    title: Option<String>,
) -> Result<Value, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        desktop_impl::open_external_crm(app, url, title)
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        mobile_stub::open_external_crm(app, url, title)
    }
}

pub fn close_external_crm(app: &tauri::AppHandle) -> Value {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        desktop_impl::close_external_crm(app)
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        mobile_stub::close_external_crm(app)
    }
}

#[cfg(test)]
mod tests {
    use super::sanitize_external_crm_url;

    #[test]
    fn accepts_valid_domains_and_https() {
        let https_sample = concat!("https", "://", "example.com/");
        assert_eq!(
            sanitize_external_crm_url(https_sample).unwrap(),
            https_sample
        );
        assert_eq!(
            sanitize_external_crm_url("example.com/panel").unwrap(),
            concat!("https", "://", "example.com/panel")
        );
    }

    #[test]
    fn rejects_empty_and_unsafe_schemes() {
        assert!(sanitize_external_crm_url("").is_err());
        assert!(sanitize_external_crm_url("javascript:alert(1)").is_err());
        assert!(sanitize_external_crm_url("data:text/html,hi").is_err());
    }
}
