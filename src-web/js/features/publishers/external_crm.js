// HADRON CRM v1.6.1-nightly.3 — Eje A: Gestión de CRMs Externos (Adinco, Tokko, Xintel, etc.)
// Sesión persistente, pestañas integradas, indicador de carga y botón "Apagar CRM Externo" para liberar RAM.
(function () {
  if (window.__hadronExternalCrmInit) return;
  window.__hadronExternalCrmInit = true;

  const PRESET_NAMES = ['Adinco', 'Tokko Broker', 'Xintel', 'KiteProp', 'MapaProp', '2clics'];
  let profiles = [];
  let windowOpenFlag = false;

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(msg, type) {
    if (window.HadronApp && typeof window.HadronApp.toast === 'function') {
      window.HadronApp.toast(msg, type || 'info');
      return;
    }
    if (typeof window.toast === 'function') {
      window.toast(msg, type || 'info');
    }
  }

  function isMobileViewport() {
    const html = document.documentElement;
    if (html && html.getAttribute('data-viewport') === 'mobile') return true;
    const st = window.HadronApp && window.HadronApp.state;
    return !!(st && st.config && st.config.is_mobile);
  }

  function normalizeProfiles(list) {
    if (!Array.isArray(list)) return [];
    return list
      .filter((x) => x && x.name && x.base_url)
      .map((x, i) => ({
        id: String(x.id || `crm_${i + 1}`),
        name: String(x.name).trim(),
        base_url: String(x.base_url).trim(),
        notes: String(x.notes || '').trim()
      }));
  }

  function hydrateFromExistingState() {
    if (Array.isArray(window.__hadronInitialExternalCrms) && window.__hadronInitialExternalCrms.length) {
      profiles = normalizeProfiles(window.__hadronInitialExternalCrms);
      return;
    }
    const cfgList = window.HadronApp && window.HadronApp.state && window.HadronApp.state.config && window.HadronApp.state.config.external_crms;
    if (Array.isArray(cfgList) && cfgList.length) {
      profiles = normalizeProfiles(cfgList);
    }
  }

  async function openExternalCrmWindow(url, title) {
    const targetUrl = String(url || '').trim();
    if (!targetUrl) {
      showToast('Cargá primero la dirección de tu CRM externo en Opciones.', 'info');
      return;
    }
    if (isMobileViewport()) {
      window.open(targetUrl, '_blank', 'noopener');
      return;
    }
    try {
      const res = await fetch('/api/external-crm/open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: targetUrl, title: title || 'CRM Externo' })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) {
        showToast(data.error || 'No se pudo abrir el CRM externo.', 'error');
        return;
      }
      windowOpenFlag = true;
      renderNavDropdown();
      showToast(
        data.reused
          ? 'CRM externo actualizado en la ventana abierta.'
          : 'CRM externo abierto con pestañas y sesión guardada.',
        'success'
      );
    } catch (err) {
      showToast('Error al abrir el CRM externo: ' + (err && err.message ? err.message : err), 'error');
    }
  }

  async function closeExternalCrmWindow() {
    try {
      const res = await fetch('/api/external-crm/close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const data = await res.json().catch(() => ({}));
      windowOpenFlag = false;
      renderNavDropdown();
      if (data && data.closed) {
        showToast('CRM externo apagado y memoria liberada.', 'success');
      }
    } catch (_err) {
      windowOpenFlag = false;
      renderNavDropdown();
    }
  }

  async function persistProfilesNow() {
    window.__hadronInitialExternalCrms = profiles.slice();
    if (window.HadronApp && window.HadronApp.state && window.HadronApp.state.config) {
      window.HadronApp.state.config.external_crms = profiles.slice();
    }
    try {
      await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ external_crms: profiles })
      });
    } catch (_err) {
      // Se persistirá también al pulsar "Aplicar cambios" en Opciones
    }
  }

  function renderNavDropdown() {
    const dd = document.getElementById('navExternalCrmDropdown');
    if (!dd) return;
    const rows = [];
    if (profiles.length === 0) {
      rows.push(
        '<div class="px-3 py-2 text-[11px] text-[#98989d]">Todavía no configuraste un CRM externo.</div>'
      );
    } else {
      profiles.forEach((crm, idx) => {
        rows.push(
          `<button type="button" data-open-ext-crm="${idx}" class="hadron-nav-dropdown-item">` +
            `<i data-lucide="external-link" class="w-3.5 h-3.5 text-[#64d2ff]"></i>` +
            `<span class="truncate">${esc(crm.name)}</span>` +
          `</button>`
        );
      });
    }
    if (!isMobileViewport() && windowOpenFlag) {
      rows.push(
        `<button type="button" data-close-ext-crm="1" class="hadron-nav-dropdown-item text-[#ff6961]">` +
          `<i data-lucide="power" class="w-3.5 h-3.5"></i>` +
          `<span>Apagar CRM Externo</span>` +
        `</button>`
      );
    }
    rows.push(
      `<button type="button" data-config-ext-crm="1" class="hadron-nav-dropdown-item border-t border-white/10 mt-1 pt-1.5 text-[#aeaeb2]">` +
        `<i data-lucide="settings-2" class="w-3.5 h-3.5"></i>` +
        `<span>Configurar CRMs en Opciones...</span>` +
      `</button>`
    );
    dd.innerHTML = rows.join('');

    dd.querySelectorAll('[data-open-ext-crm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const crm = profiles[Number(btn.dataset.openExtCrm)];
        if (crm) openExternalCrmWindow(crm.base_url, crm.name);
      });
    });
    const closeBtn = dd.querySelector('[data-close-ext-crm]');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => { closeExternalCrmWindow(); });
    }
    const cfgBtn = dd.querySelector('[data-config-ext-crm]');
    if (cfgBtn) {
      cfgBtn.addEventListener('click', () => {
        const optBtn = document.getElementById('btnOpenOptions');
        if (optBtn) optBtn.click();
        setTimeout(() => {
          const card = document.getElementById('cfgExternalCrmsCard');
          if (card && card.scrollIntoView) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 120);
      });
    }
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons({ attrs: { width: 14, height: 14 } });
    }
  }

  function renderOptionsList() {
    const listEl = document.getElementById('cfgExternalCrmsList');
    if (!listEl) return;
    if (!profiles.length) {
      listEl.innerHTML =
        '<div class="text-[11px] text-[#8e8e93] py-1">Agregá la dirección de acceso de Adinco, Tokko, Xintel u otro portal para abrirlo con pestañas y sesión guardada.</div>';
      return;
    }
    listEl.innerHTML = profiles
      .map(
        (crm, idx) =>
          `<div class="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-black/35 border border-white/10">` +
            `<div class="min-w-0 flex-1">` +
              `<div class="text-xs font-semibold text-white truncate">${esc(crm.name)}</div>` +
              `<div class="text-[10.5px] font-mono-code text-[#64d2ff] truncate">${esc(crm.base_url)}</div>` +
              (crm.notes ? `<div class="text-[10px] text-[#98989d] truncate">${esc(crm.notes)}</div>` : '') +
            `</div>` +
            `<div class="flex items-center gap-1.5 shrink-0">` +
              `<button type="button" data-opt-open-crm="${idx}" class="cu-btn-secondary px-2 py-1 text-[11px] font-medium">Abrir</button>` +
              `<button type="button" data-opt-del-crm="${idx}" class="px-2 py-1 text-[11px] rounded-lg bg-[#ff453a]/15 hover:bg-[#ff453a]/25 text-[#ff6961] border border-[#ff453a]/30" title="Quitar CRM">×</button>` +
            `</div>` +
          `</div>`
      )
      .join('');

    listEl.querySelectorAll('[data-opt-open-crm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const crm = profiles[Number(btn.dataset.optOpenCrm)];
        if (crm) openExternalCrmWindow(crm.base_url, crm.name);
      });
    });
    listEl.querySelectorAll('[data-opt-del-crm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.optDelCrm);
        profiles.splice(idx, 1);
        renderOptionsList();
        renderNavDropdown();
        persistProfilesNow();
      });
    });
  }

  function bindStaticEvents() {
    const dl = document.getElementById('dlExternalCrmNames');
    if (dl && !dl.dataset.populated) {
      dl.dataset.populated = '1';
      dl.innerHTML = PRESET_NAMES.map((name) => `<option value="${esc(name)}"></option>`).join('');
    }

    const optLoginBtn = document.getElementById('btnOptLoginExtCrm');
    if (optLoginBtn && !optLoginBtn.dataset.bound) {
      optLoginBtn.dataset.bound = '1';
      optLoginBtn.addEventListener('click', () => {
        if (profiles.length > 0) {
          openExternalCrmWindow(profiles[0].base_url, profiles[0].name);
        } else {
          const card = document.getElementById('cfgExternalCrmsCard');
          if (card && card.scrollIntoView) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
          const nameInp = document.getElementById('cfgExtCrmName');
          if (nameInp) nameInp.focus();
          showToast('Agregá primero la URL de tu CRM externo debajo para iniciar sesión.', 'info');
        }
      });
    }

    const addBtn = document.getElementById('btnAddExternalCrm');
    if (addBtn && !addBtn.dataset.bound) {
      addBtn.dataset.bound = '1';
      addBtn.addEventListener('click', () => {
        const nameEl = document.getElementById('cfgExtCrmName');
        const urlEl = document.getElementById('cfgExtCrmUrl');
        const notesEl = document.getElementById('cfgExtCrmNotes');
        const name = (nameEl && nameEl.value ? nameEl.value : '').trim();
        const base_url = (urlEl && urlEl.value ? urlEl.value : '').trim();
        const notes = (notesEl && notesEl.value ? notesEl.value : '').trim();
        if (!name || !base_url) {
          showToast('Completá el nombre y la dirección web del CRM externo.', 'info');
          return;
        }
        const id = 'crm_' + Date.now().toString(36);
        profiles.push({ id, name, base_url, notes });
        if (nameEl) nameEl.value = '';
        if (urlEl) urlEl.value = '';
        if (notesEl) notesEl.value = '';
        renderOptionsList();
        renderNavDropdown();
        persistProfilesNow();
        showToast(`${name} guardado en tus CRMs externos.`, 'success');
      });
    }
  }

  window.HadronExternalCrm = {
    syncFromConfig(list) {
      profiles = normalizeProfiles(list);
      window.__hadronInitialExternalCrms = profiles.slice();
      bindStaticEvents();
      renderOptionsList();
      renderNavDropdown();
    },
    getProfiles() {
      return profiles.slice();
    },
    open: openExternalCrmWindow,
    close: closeExternalCrmWindow
  };

  function bindNativeEvents() {
    const listen = window.__TAURI__ && window.__TAURI__.event && window.__TAURI__.event.listen;
    if (typeof listen !== 'function' || window.__hadronExtCrmCloseListenerBound) return;
    window.__hadronExtCrmCloseListenerBound = true;
    listen('hadron://ext-crm-closed', () => {
      windowOpenFlag = false;
      renderNavDropdown();
    });
  }

  function boot() {
    hydrateFromExistingState();
    bindStaticEvents();
    bindNativeEvents();
    renderOptionsList();
    renderNavDropdown();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
