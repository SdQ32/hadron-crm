/**
 * src-web/js/hadron_themes.js
 * HADRON v1.1.0 — Motor Extensible de Temas (Cupertino Auto Claro/Oscuro + Comunidad + Creador de Temas).
 */
(function () {
  'use strict';

  const STORAGE_KEY_ACTIVE = 'hadron_theme_active_v1';
  const STORAGE_KEY_CUSTOM = 'hadron_theme_custom_v1';

  const BUILTIN_THEMES = {
    'auto': {
      id: 'auto',
      name: 'Automático (Sistema Cupertino)',
      mode: 'auto',
      vars: null
    },
    'cupertino-dark': {
      id: 'cupertino-dark',
      name: 'Cupertino Oscuro',
      mode: 'dark',
      vars: {
        '--bg-base': '#000000',
        '--bg-surface': '#1c1c1e',
        '--bg-elevated': '#2c2c2e',
        '--bg-hover': '#3a3a3c',
        '--accent-blue': '#0a84ff',
        '--accent-green': '#30d158'
      }
    },
    'cupertino-light': {
      id: 'cupertino-light',
      name: 'Cupertino Claro',
      mode: 'light',
      vars: {
        '--bg-base': '#f2f2f7',
        '--bg-surface': '#ffffff',
        '--bg-elevated': '#f2f2f7',
        '--bg-hover': '#e5e5ea',
        '--accent-blue': '#007aff',
        '--accent-green': '#248a3d'
      }
    },
    'nord-dark': {
      id: 'nord-dark',
      name: 'Nord Polar (Comunidad)',
      mode: 'dark',
      vars: {
        '--bg-base': '#2e3440',
        '--bg-surface': '#3b4252',
        '--bg-elevated': '#434c5e',
        '--bg-hover': '#4c566a',
        '--accent-blue': '#88c0d0',
        '--accent-green': '#a3be8c'
      }
    },
    'catppuccin-mocha': {
      id: 'catppuccin-mocha',
      name: 'Catppuccin Mocha (Comunidad)',
      mode: 'dark',
      vars: {
        '--bg-base': '#11111b',
        '--bg-surface': '#1e1e2e',
        '--bg-elevated': '#313244',
        '--bg-hover': '#45475a',
        '--accent-blue': '#89b4fa',
        '--accent-green': '#a6e3a1'
      }
    },
    'material-indigo-light': {
      id: 'material-indigo-light',
      name: 'Material You Claro (Android)',
      mode: 'light',
      vars: {
        '--bg-base': '#f6f7fb',
        '--bg-surface': '#ffffff',
        '--bg-elevated': '#eceff7',
        '--bg-hover': '#dfe4f2',
        '--accent-blue': '#3f51b5',
        '--accent-green': '#2e7d32'
      }
    }
  };

  function getCustomThemes() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_CUSTOM);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveCustomThemes(list) {
    try {
      localStorage.setItem(STORAGE_KEY_CUSTOM, JSON.stringify(list || []));
    } catch (_) {}
  }

  function getAllThemes() {
    const out = Object.values(BUILTIN_THEMES).slice();
    getCustomThemes().forEach((t) => {
      if (t && t.id && t.name) out.push(t);
    });
    return out;
  }

  function resolveEffectiveMode(mode) {
    if (mode === 'light' || mode === 'dark') return mode;
    try {
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    } catch (_) {
      return 'dark';
    }
  }

  function applyTheme(themeId) {
    const id = themeId || localStorage.getItem(STORAGE_KEY_ACTIVE) || 'auto';
    const all = getAllThemes();
    const theme = all.find((t) => t.id === id) || BUILTIN_THEMES.auto;
    const effectiveMode = resolveEffectiveMode(theme.mode);

    const root = document.documentElement;
    root.setAttribute('data-theme-id', theme.id);
    root.setAttribute('data-theme-mode', effectiveMode);
    if (effectiveMode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }

    // Limpiar overrides previos
    ['--bg-base', '--bg-surface', '--bg-elevated', '--bg-hover', '--accent-blue', '--accent-green'].forEach((k) => {
      root.style.removeProperty(k);
    });

    const varsToApply = theme.vars || (effectiveMode === 'light' ? BUILTIN_THEMES['cupertino-light'].vars : BUILTIN_THEMES['cupertino-dark'].vars);
    if (varsToApply) {
      Object.entries(varsToApply).forEach(([k, v]) => root.style.setProperty(k, v));
    }

    try { localStorage.setItem(STORAGE_KEY_ACTIVE, theme.id); } catch (_) {}
    const sel = document.getElementById('cfgThemeSelect');
    if (sel && sel.value !== theme.id) sel.value = theme.id;
  }

  function populateThemeSelect() {
    const sel = document.getElementById('cfgThemeSelect');
    if (!sel) return;
    const active = localStorage.getItem(STORAGE_KEY_ACTIVE) || 'auto';
    sel.innerHTML = '';
    getAllThemes().forEach((t) => {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = t.name;
      sel.appendChild(opt);
    });
    sel.value = active;
  }

  function injectThemeControlsInOptions() {
    const modal = document.getElementById('optionsModal');
    const saveBtn = document.getElementById('btnSaveConfig');
    if (!modal || !saveBtn || document.getElementById('hadronThemeConfigBox')) return;

    const box = document.createElement('div');
    box.id = 'hadronThemeConfigBox';
    box.className = 'cu-elevated p-3.5 space-y-2.5';
    box.innerHTML = `
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs font-semibold text-white">Apariencia y Temas</span>
        <span class="text-[10px] text-[#98989d]">Claro / Oscuro automático</span>
      </div>
      <div class="flex flex-wrap gap-2 items-center">
        <select id="cfgThemeSelect" class="cu-input flex-1 px-2.5 py-2 text-xs"></select>
        <button id="btnAddCustomTheme" type="button" class="cu-btn-secondary px-3 py-2 text-xs font-semibold">+ Sumar tema</button>
      </div>
      <div id="customThemeCreator" class="hidden pt-2 border-t border-white/10 space-y-2">
        <div class="grid grid-cols-2 gap-2">
          <input id="ctName" type="text" placeholder="Nombre del tema" class="cu-input px-2.5 py-1.5 text-xs" />
          <select id="ctMode" class="cu-input px-2.5 py-1.5 text-xs">
            <option value="dark">Base Oscura</option>
            <option value="light">Base Clara</option>
          </select>
        </div>
        <div class="grid grid-cols-3 gap-2 text-[11px] text-[#98989d]">
          <label class="flex items-center justify-between gap-1 bg-black/20 px-2 py-1 rounded-lg">Fondo <input id="ctBg" type="color" value="#0f172a" /></label>
          <label class="flex items-center justify-between gap-1 bg-black/20 px-2 py-1 rounded-lg">Tarjetas <input id="ctSurface" type="color" value="#1e293b" /></label>
          <label class="flex items-center justify-between gap-1 bg-black/20 px-2 py-1 rounded-lg">Acento <input id="ctAccent" type="color" value="#0a84ff" /></label>
        </div>
        <div class="flex justify-end gap-2">
          <button id="btnCancelCustomTheme" type="button" class="cu-btn-secondary px-2.5 py-1 text-xs">Cancelar</button>
          <button id="btnSaveCustomTheme" type="button" class="cu-btn-primary px-3 py-1 text-xs font-semibold">Guardar y aplicar</button>
        </div>
      </div>
    `;

    // Insertar justo antes de la fila de botones de guardar configuración
    const parentRow = saveBtn.parentElement;
    if (parentRow && parentRow.parentElement) {
      parentRow.parentElement.insertBefore(box, parentRow);
    }

    populateThemeSelect();

    document.getElementById('cfgThemeSelect').addEventListener('change', (e) => {
      applyTheme(e.target.value);
    });

    document.getElementById('btnAddCustomTheme').addEventListener('click', () => {
      document.getElementById('customThemeCreator').classList.toggle('hidden');
    });

    document.getElementById('btnCancelCustomTheme').addEventListener('click', () => {
      document.getElementById('customThemeCreator').classList.add('hidden');
    });

    document.getElementById('btnSaveCustomTheme').addEventListener('click', () => {
      const name = (document.getElementById('ctName').value || '').trim();
      if (!name) { window.HadronApp?.toast?.('Escribí un nombre para el tema.', 'error'); return; }
      const mode = document.getElementById('ctMode').value || 'dark';
      const bg = document.getElementById('ctBg').value;
      const surface = document.getElementById('ctSurface').value;
      const accent = document.getElementById('ctAccent').value;
      const id = 'custom_' + Date.now();
      const custom = getCustomThemes();
      custom.push({
        id,
        name: name + ' (Personalizado)',
        mode,
        vars: {
          '--bg-base': bg,
          '--bg-surface': surface,
          '--bg-elevated': surface,
          '--bg-hover': accent,
          '--accent-blue': accent,
          '--accent-green': '#30d158'
        }
      });
      saveCustomThemes(custom);
      populateThemeSelect();
      applyTheme(id);
      document.getElementById('ctName').value = '';
      document.getElementById('customThemeCreator').classList.add('hidden');
    });
  }

  // Escuchar cambios del modo claro/oscuro del sistema en tiempo real
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if ((localStorage.getItem(STORAGE_KEY_ACTIVE) || 'auto') === 'auto') {
        applyTheme('auto');
      }
    };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
  }

  applyTheme();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      injectThemeControlsInOptions();
      applyTheme();
    });
  } else {
    injectThemeControlsInOptions();
  }

  window.HadronThemes = { applyTheme, getAllThemes, populateThemeSelect };
})();


// HADRON v1.1.2 — Selector de Tipografía Empresarial (IBM Plex Sans por defecto, modificable por el usuario)
(function () {
  'use strict';
  const FONT_KEY = 'hadron_font_family_v1';
  const FONTS = {
    'ibm-plex': { name: 'IBM Plex Sans (Empresarial)', css: '"IBM Plex Sans", "Inter", system-ui, sans-serif' },
    'inter': { name: 'Inter (Moderna / SaaS)', css: '"Inter", "IBM Plex Sans", system-ui, sans-serif' },
    'source-sans': { name: 'Source Sans 3 (Editorial)', css: '"Source Sans 3", "IBM Plex Sans", system-ui, sans-serif' },
    'jakarta': { name: 'Plus Jakarta Sans (Geométrica)', css: '"Plus Jakarta Sans", "Inter", system-ui, sans-serif' },
    'system': { name: 'Tipografía nativa del sistema', css: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif' }
  };

  function applyFont(fontId) {
    const id = fontId || localStorage.getItem(FONT_KEY) || 'ibm-plex';
    const f = FONTS[id] || FONTS['ibm-plex'];
    document.documentElement.style.setProperty('--font-ui', f.css);
    try { localStorage.setItem(FONT_KEY, id); } catch (_) {}
    const sel = document.getElementById('cfgFontSelect');
    if (sel && sel.value !== id) sel.value = id;
  }

  function injectFontSelector() {
    const box = document.getElementById('hadronThemeConfigBox');
    if (!box || document.getElementById('cfgFontSelect')) return;
    const row = document.createElement('div');
    row.className = 'pt-2 border-t border-white/10 space-y-1.5';
    row.innerHTML = `
      <div class="flex items-center justify-between">
        <span class="text-[11px] font-semibold text-[#d1d1d6]">Tipografía Empresarial</span>
        <span class="text-[10px] text-[#98989d]">Editable en PC y Android</span>
      </div>
      <select id="cfgFontSelect" class="cu-input w-full px-2.5 py-2 text-xs"></select>
    `;
    box.appendChild(row);
    const sel = document.getElementById('cfgFontSelect');
    Object.entries(FONTS).forEach(([id, meta]) => {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = meta.name;
      sel.appendChild(opt);
    });
    sel.value = localStorage.getItem(FONT_KEY) || 'ibm-plex';
    sel.addEventListener('change', (e) => applyFont(e.target.value));
  }

  applyFont();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { injectFontSelector(); applyFont(); });
  } else {
    setTimeout(() => { injectFontSelector(); applyFont(); }, 50);
  }
})();
