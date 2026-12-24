// HADRON CRM v1.6.1-nightly.1 — Eje A: Integración de CRMs Externos + Barra Puente CRM
// Diseño Cupertino / Progressive Disclosure: 0 MB en reposo, copia en 1 clic con feedback visual
// y liberación total de RAM al cerrar la ventana secundaria.
(function () {
  if (window.__hadronExternalCrmInit) return;
  window.__hadronExternalCrmInit = true;

  const PRESET_NAMES = ['Adinco', 'Tokko Broker', 'Xintel', 'KiteProp', 'MapaProp', '2clics'];
  let profiles = [];
  let currentProp = null;
  let windowOpenFlag = false;

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(msg, type) {
    if (typeof window.toast === 'function') {
      window.toast(msg, type || 'info');
      return;
    }
    const box = document.getElementById('toastBox');
    if (!box) return;
    const el = document.createElement('div');
    el.className = 'px-3 py-2 rounded-xl text-xs font-medium shadow-xl border backdrop-blur-md ' +
      (type === 'error'
        ? 'bg-[#ff453a]/20 border-[#ff453a]/40 text-[#ffd1ce]'
        : type === 'success'
          ? 'bg-[#30d158]/20 border-[#30d158]/40 text-[#d4f8dd]'
          : 'bg-[#1c1c1e]/95 border-white/15 text-white');
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => { el.remove(); }, 3200);
  }

  function isMobileViewport() {
    const html = document.documentElement;
    if (html && html.getAttribute('data-viewport') === 'mobile') return true;
    return !!(window.state && window.state.config && window.state.config.is_mobile);
  }

  async function copyTextWithFeedback(text, btn) {
    const val = String(text || '').trim();
    if (!val) {
      showToast('No hay contenido cargado en ese campo para copiar.', 'info');
      return false;
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(val);
      } else {
        const ta = document.createElement('textarea');
        ta.value = val;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      if (btn) {
        const origHtml = btn.dataset.origHtml || btn.innerHTML;
        btn.dataset.origHtml = origHtml;
        btn.innerHTML = '<span class="text-[#30d158] font-semibold">✓ Copiado</span>';
        btn.classList.add('border-[#30d158]/50');
        clearTimeout(btn._copyTimer);
        btn._copyTimer = setTimeout(() => {
          btn.innerHTML = origHtml;
          btn.classList.remove('border-[#30d158]/50');
        }, 1600);
      }
      return true;
    } catch (_err) {
      showToast('No se pudo copiar al portapapeles.', 'error');
      return false;
    }
  }

  async function openExternalCrmWindow(url, title) {
    const targetUrl = String(url || '').trim();
    if (!targetUrl) {
      showToast('Cargá primero la URL de tu CRM externo en Opciones o en la ficha de la propiedad.', 'info');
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
        showToast(data.error || 'No se pudo abrir la ventana del CRM externo.', 'error');
        return;
      }
      windowOpenFlag = true;
      renderNavDropdown();
      updateCloseButtonVisibility();
      showToast(
        data.reused
          ? 'CRM externo actualizado en la ventana abierta.'
          : 'CRM externo abierto (tu sesión queda guardada).',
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
      updateCloseButtonVisibility();
      if (data && data.closed) {
        showToast('Ventana de CRM externo cerrada y memoria liberada.', 'success');
      }
    } catch (_err) {
      windowOpenFlag = false;
      updateCloseButtonVisibility();
    }
  }

  function updateCloseButtonVisibility() {
    const btnClose = document.getElementById('btnBridgeCloseExternalCrm');
    if (btnClose) {
      btnClose.classList.toggle('hidden', !windowOpenFlag || isMobileViewport());
    }
  }

  async function persistProfilesNow() {
    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ external_crms: profiles })
      });
      if (res.ok && window.state && window.state.config) {
        window.state.config.external_crms = profiles.slice();
      }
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
    if (windowOpenFlag && !isMobileViewport()) {
      rows.push(
        `<button type="button" data-close-ext-crm="1" class="hadron-nav-dropdown-item text-[#ff9f0a]">` +
          `<i data-lucide="power" class="w-3.5 h-3.5"></i>` +
          `<span>Cerrar ventana CRM (liberar RAM)</span>` +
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
        '<div class="text-[11px] text-[#8e8e93] py-1">Agregá la dirección de acceso de Adinco, Tokko, Xintel u otro portal para abrirlo en ventana propia con sesión guardada.</div>';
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

  function formatPropertyPrice(prop) {
    if (!prop) return '';
    const usd = Number(prop.priceUsd) || 0;
    const ars = Number(prop.priceArs) || 0;
    if (usd > 0 && ars > 0) return `USD ${usd.toLocaleString('es-AR')} / ARS ${ars.toLocaleString('es-AR')}`;
    if (usd > 0) return `USD ${usd.toLocaleString('es-AR')}`;
    if (ars > 0) return `ARS ${ars.toLocaleString('es-AR')}`;
    return String(prop.price || prop.mpNumericPrice || '').trim();
  }

  function formatPropertyAddress(prop) {
    if (!prop) return '';
    return [prop.address, prop.betweenStreets ? `(${prop.betweenStreets})` : '', prop.location]
      .map((s) => String(s || '').trim())
      .filter(Boolean)
      .join(' · ');
  }

  function resolvePropertyTargetUrl(prop) {
    const direct = String((prop && prop.externalCrmUrl) || '').trim();
    if (direct) return { url: direct, title: (prop && prop.code ? `CRM · ${prop.code}` : 'CRM Externo') };
    if (profiles.length > 0) return { url: profiles[0].base_url, title: profiles[0].name };
    return { url: '', title: 'CRM Externo' };
  }

  function bindStaticEvents() {
    const presetWrap = document.getElementById('cfgExternalCrmPresets');
    if (presetWrap && !presetWrap.dataset.bound) {
      presetWrap.dataset.bound = '1';
      presetWrap.innerHTML = PRESET_NAMES.map(
        (name) =>
          `<button type="button" data-crm-preset="${esc(name)}" class="px-2 py-0.5 rounded-md text-[10.5px] bg-white/5 hover:bg-white/10 text-[#d1d1d6] border border-white/10 transition">${esc(name)}</button>`
      ).join('');
      presetWrap.querySelectorAll('[data-crm-preset]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nameInp = document.getElementById('cfgExtCrmName');
          const urlInp = document.getElementById('cfgExtCrmUrl');
          if (nameInp) nameInp.value = btn.dataset.crmPreset || '';
          if (urlInp) urlInp.focus();
        });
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
        showToast(`${name} agregado a tus CRMs externos.`, 'success');
      });
    }

    const openPropBtn = document.getElementById('btnOpenPropExternalCrm');
    if (openPropBtn && !openPropBtn.dataset.bound) {
      openPropBtn.dataset.bound = '1';
      openPropBtn.addEventListener('click', () => {
        const urlInput = document.getElementById('fExternalCrmUrl');
        const typedUrl = urlInput ? urlInput.value.trim() : '';
        if (typedUrl) {
          openExternalCrmWindow(typedUrl, currentProp && currentProp.code ? `CRM · ${currentProp.code}` : 'CRM Externo');
          return;
        }
        const target = resolvePropertyTargetUrl(currentProp);
        openExternalCrmWindow(target.url, target.title);
      });
    }

    const bridgeOpenBtn = document.getElementById('btnBridgeOpenExternalCrm');
    if (bridgeOpenBtn && !bridgeOpenBtn.dataset.bound) {
      bridgeOpenBtn.dataset.bound = '1';
      bridgeOpenBtn.addEventListener('click', () => {
        const target = resolvePropertyTargetUrl(currentProp);
        openExternalCrmWindow(target.url, target.title);
      });
    }

    const bridgeCloseBtn = document.getElementById('btnBridgeCloseExternalCrm');
    if (bridgeCloseBtn && !bridgeCloseBtn.dataset.bound) {
      bridgeCloseBtn.dataset.bound = '1';
      bridgeCloseBtn.addEventListener('click', () => { closeExternalCrmWindow(); });
    }

    document.querySelectorAll('[data-crm-bridge-copy]').forEach((btn) => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => {
        if (!currentProp) {
          showToast('Seleccioná una propiedad primero.', 'info');
          return;
        }
        const field = btn.dataset.crmBridgeCopy;
        let text = '';
        if (field === 'code') text = currentProp.externalCrmCode || currentProp.code || '';
        else if (field === 'address') text = formatPropertyAddress(currentProp);
        else if (field === 'price') text = formatPropertyPrice(currentProp);
        else if (field === 'surfaces') text = currentProp.surfaces || '';
        else if (field === 'description') text = currentProp.postText || currentProp.description || '';
        copyTextWithFeedback(text, btn);
      });
    });
  }

  window.HadronExternalCrm = {
    syncFromConfig(list) {
      profiles = Array.isArray(list)
        ? list
            .filter((x) => x && x.name && x.base_url)
            .map((x, i) => ({
              id: String(x.id || `crm_${i + 1}`),
              name: String(x.name).trim(),
              base_url: String(x.base_url).trim(),
              notes: String(x.notes || '').trim()
            }))
        : [];
      bindStaticEvents();
      renderOptionsList();
      renderNavDropdown();
      updateCloseButtonVisibility();
    },
    getProfiles() {
      return profiles.slice();
    },
    syncPropertyBridge(prop) {
      currentProp = prop || null;
      bindStaticEvents();
      const label = document.getElementById('bridgePropCodeBadge');
      if (label) {
        const codeTxt = currentProp ? (currentProp.externalCrmCode || currentProp.code || 'Sin código') : '—';
        label.textContent = codeTxt;
      }
      updateCloseButtonVisibility();
    },
    open: openExternalCrmWindow,
    close: closeExternalCrmWindow
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      bindStaticEvents();
      renderOptionsList();
      renderNavDropdown();
    });
  } else {
    bindStaticEvents();
    renderOptionsList();
    renderNavDropdown();
  }
})();
