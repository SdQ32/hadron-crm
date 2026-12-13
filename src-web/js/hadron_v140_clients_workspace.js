/**
 * src-web/js/hadron_v140_clients_workspace.js
 * HADRON v1.4.0 — Workspace Dual de Clientes:
 * - Vista "Base de datos de Clientes" (tabla ordenable) + Vista "Fichas" (Cartelera de Clientes + Ficha multi-pestaña editable).
 * - Roles múltiples acumulables (Vendedor, Comprador, Locador, Inquilino, Referido / Indirecto) retrocompatibles con clientType.
 * - Conserva calificación y filtro A/B/C dentro de la gestión de clientes.
 * - Bloques relacionales en Ficha: Propiedades (con foto y datos estilo cartera local), Consultas/Búsquedas y Notas vinculadas.
 */
(function () {
  'use strict';

  const ALL_ROLES = ['Vendedor', 'Comprador', 'Locador', 'Inquilino', 'Referido / Indirecto'];
  const STORE_TABS_KEY = 'hadron_client_open_tabs_v1';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function normStr(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  }

  function getRoles(client) {
    if (!client) return [];
    if (Array.isArray(client.clientRoles) && client.clientRoles.length) {
      return client.clientRoles.filter(Boolean);
    }
    const raw = String(client.clientType || '').trim();
    if (!raw) return [];
    const parts = raw.split(/\s*[·,]\s*/).map(x => x.trim()).filter(Boolean);
    return parts.length ? parts : [raw];
  }

  function formatRoles(client) {
    const r = getRoles(client);
    return r.length ? r.join(' · ') : '—';
  }

  function getApp() {
    return window.HadronApp || null;
  }

  function getState() {
    const app = getApp();
    return (app && app.state) || window.state || {};
  }

  function getLinkedProperties(client) {
    const st = getState();
    const props = st.properties || [];
    const codes = new Set(
      (Array.isArray(client.linkedProperties) ? client.linkedProperties : [])
        .concat(Array.isArray(client.linkedPropertyCodes) ? client.linkedPropertyCodes : [])
        .concat(client.linkedProperty ? [client.linkedProperty] : [])
        .concat(client.propertyCode ? [client.propertyCode] : [])
        .map(x => String(x || '').trim().toUpperCase())
        .filter(Boolean)
    );
    const clNameNorm = normStr(client.name);
    return props.filter(p => {
      const pCode = String(p.code || '').trim().toUpperCase();
      if (pCode && codes.has(pCode)) return true;
      const ownerNorm = normStr((p.tracking && p.tracking.owner) || p.ownerName || '');
      if (clNameNorm && clNameNorm.length >= 4 && ownerNorm && (ownerNorm === clNameNorm || ownerNorm.includes(clNameNorm))) {
        return true;
      }
      return false;
    });
  }

  function getLinkedInquiries(client) {
    const st = getState();
    const inqs = st.inquiries || [];
    const clId = String(client.id || '');
    const clNameNorm = normStr(client.name);
    const clPhoneDigits = String(client.phone || '').replace(/\D+/g, '');
    return inqs.filter(q => {
      if (q.clientId && String(q.clientId) === clId) return true;
      const qName = normStr(q.name);
      if (clNameNorm && clNameNorm.length >= 4 && qName && (qName === clNameNorm || qName.includes(clNameNorm))) return true;
      const qPhone = String(q.phone || '').replace(/\D+/g, '');
      if (clPhoneDigits.length >= 7 && qPhone.length >= 7 && qPhone.endsWith(clPhoneDigits.slice(-7))) return true;
      return false;
    });
  }

  function getLinkedNotes(client) {
    const notes = (window.HadronNotes && Array.isArray(window.HadronNotes.notes)) ? window.HadronNotes.notes : [];
    const needleId = `[[client:${client.id}|`.toLowerCase();
    const nameNorm = normStr(client.name);
    return notes.filter(n => {
      const bodyLow = String(n.body || '').toLowerCase();
      if (bodyLow.includes(needleId)) return true;
      if (nameNorm && nameNorm.length >= 4) {
        const titleNorm = normStr(n.title || '');
        const bodyNorm = normStr(n.body || '');
        if (titleNorm.includes(nameNorm) || bodyNorm.includes(nameNorm)) return true;
      }
      return false;
    });
  }

  function formatPropPrice(p) {
    if (window.HadronV5 && typeof window.HadronV5.resolveEffectivePrice === 'function') {
      const eff = window.HadronV5.resolveEffectivePrice(p);
      const parts = [];
      if (eff.usd > 0) parts.push('U$D ' + eff.usd.toLocaleString('es-AR'));
      if (eff.ars > 0) parts.push('$ ' + eff.ars.toLocaleString('es-AR'));
      if (parts.length) return parts.join(' · ');
    }
    return p.price || 'Consultar';
  }

  function ratingBadgeClass(r) {
    if (r === 'A') return 'bg-[#30d158]/20 text-[#30d158] border-[#30d158]/35';
    if (r === 'C') return 'bg-white/10 text-[#aeaeb2] border-white/15';
    return 'bg-[#0a84ff]/20 text-[#64d2ff] border-[#0a84ff]/35';
  }

  function roleBadgeClass(role) {
    const k = normStr(role);
    if (k.includes('vendedor')) return 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25';
    if (k.includes('comprador')) return 'bg-sky-500/15 text-sky-300 border-sky-400/25';
    if (k.includes('locador')) return 'bg-amber-500/15 text-amber-300 border-amber-400/25';
    if (k.includes('inquilino')) return 'bg-cyan-500/15 text-cyan-300 border-cyan-400/25';
    if (k.includes('referido') || k.includes('indirecto')) return 'bg-violet-500/15 text-violet-300 border-violet-400/25';
    return 'bg-white/10 text-[#d1d1d6] border-white/15';
  }

  function hashSeed(str) {
    let h = 2166136261 >>> 0;
    const s = String(str || 'cliente');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function clientAvatarSvg(seedStr, size) {
    const h = hashSeed(seedStr);
    const sz = size || 34;
    const bgs = ['#1e3a5f', '#3b1f4a', '#1b4332', '#4a2c1d', '#2b2d42', '#1f3b4d', '#3f2a47', '#264653'];
    const skins = ['#f6d5b8', '#eac096', '#d9a173', '#c68652', '#a86b42', '#f1c29b'];
    const hairs = ['#1f1b18', '#4a3123', '#7a4b2a', '#b57c3e', '#2c2c34', '#8b3a2b', '#c29b61', '#5a5a66'];
    const shirts = ['#0a84ff', '#30d158', '#bf5af2', '#ff9f0a', '#ff375f', '#64d2ff', '#5e5ce6', '#32ade6'];

    const bg = bgs[h % bgs.length];
    const skin = skins[(h >>> 3) % skins.length];
    const hair = hairs[(h >>> 6) % hairs.length];
    const shirt = shirts[(h >>> 9) % shirts.length];
    const hairStyle = (h >>> 12) % 5;
    const hasGlasses = ((h >>> 15) % 4) === 0;
    const smileType = (h >>> 17) % 2;

    let hairPath = '';
    if (hairStyle === 0) {
      // Corte corto moderno
      hairPath = `<path d="M13 18 C13 10, 27 10, 27 18 C25 14, 15 14, 13 18 Z" fill="${hair}"/>`;
    } else if (hairStyle === 1) {
      // Melena bob
      hairPath = `<path d="M11 24 C10 11, 30 11, 29 24 L27 25 C27 17, 13 17, 13 25 Z" fill="${hair}"/>`;
    } else if (hairStyle === 2) {
      // Rulos / volumen superior
      hairPath = `<circle cx="16" cy="13" r="4" fill="${hair}"/><circle cx="20" cy="11.5" r="4.5" fill="${hair}"/><circle cx="24" cy="13" r="4" fill="${hair}"/>`;
    } else if (hairStyle === 3) {
      // Raya al costado
      hairPath = `<path d="M12.5 19 C12.5 9.5, 27.5 9.5, 27.5 19 C24.5 13.5, 17 13, 12.5 19 Z" fill="${hair}"/><path d="M15 13 Q20 15 26 14" stroke="${hair}" stroke-width="2" fill="none"/>`;
    } else {
      // Rodete arriba + flequillo
      hairPath = `<circle cx="20" cy="8.5" r="3.2" fill="${hair}"/><path d="M12.5 19 C12.5 10.5, 27.5 10.5, 27.5 19 C25 14.5, 15 14.5, 12.5 19 Z" fill="${hair}"/>`;
    }

    const glassesSvg = hasGlasses
      ? `<rect x="14.2" y="18.2" width="4.8" height="3.4" rx="1.2" fill="none" stroke="#1c1c1e" stroke-width="1.1"/><rect x="21" y="18.2" width="4.8" height="3.4" rx="1.2" fill="none" stroke="#1c1c1e" stroke-width="1.1"/><line x1="19" y1="19.8" x2="21" y2="19.8" stroke="#1c1c1e" stroke-width="1.1"/>`
      : '';
    const mouthSvg = smileType === 0
      ? `<path d="M17.5 23.8 Q20 25.8 22.5 23.8" stroke="#6b3e2e" stroke-width="1.2" stroke-linecap="round" fill="none"/>`
      : `<path d="M18 24.2 Q20 25.3 22 24.2" stroke="#6b3e2e" stroke-width="1.15" stroke-linecap="round" fill="none"/>`;

    return `<svg width="${sz}" height="${sz}" viewBox="0 0 40 40" class="rounded-full shrink-0 border border-white/15 shadow-sm" aria-hidden="true">
      <rect width="40" height="40" rx="20" fill="${bg}"/>
      <path d="M8 40 C9 31, 14 28.5, 20 28.5 C26 28.5, 31 31, 32 40 Z" fill="${shirt}"/>
      <rect x="17.2" y="25.5" width="5.6" height="4.5" rx="2" fill="${skin}"/>
      <circle cx="20" cy="19.5" r="7.2" fill="${skin}"/>
      ${hairPath}
      <circle cx="17.2" cy="19.8" r="1.05" fill="#1c1c1e"/>
      <circle cx="22.8" cy="19.8" r="1.05" fill="#1c1c1e"/>
      ${glassesSvg}
      ${mouthSvg}
    </svg>`;
  }

  // Estado del workspace de Clientes
  let viewMode = 'table'; // 'table' (Base de datos de Clientes) | 'cards' (Fichas)
  let openIds = [];
  let activeId = null;

  try {
    const saved = JSON.parse(sessionStorage.getItem(STORE_TABS_KEY) || '[]');
    if (Array.isArray(saved)) openIds = saved.map(String);
  } catch (_) {}

  function persistTabs() {
    try { sessionStorage.setItem(STORE_TABS_KEY, JSON.stringify(openIds)); } catch (_) {}
  }

  function setViewMode(mode) {
    viewMode = mode === 'cards' ? 'cards' : 'table';
    document.getElementById('clientsTableWrap')?.classList.toggle('hidden', viewMode !== 'table');
    document.getElementById('clientsWorkspaceSplit')?.classList.toggle('hidden', viewMode !== 'cards');
    document.querySelectorAll('[data-cl-view-mode]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.clViewMode === viewMode);
    });
    window.HadronShortcutsUX?.syncDropdownActiveStates?.();
    if (viewMode === 'cards') renderWorkspace();
  }

  function openClientTab(clientId, switchToCards) {
    if (!clientId) return;
    const sid = String(clientId);
    if (!openIds.includes(sid)) openIds.push(sid);
    activeId = sid;
    persistTabs();
    if (switchToCards) setViewMode('cards');
    else renderWorkspace();
  }

  function closeClientTab(clientId) {
    const sid = String(clientId);
    const idx = openIds.indexOf(sid);
    if (idx === -1) return;
    openIds.splice(idx, 1);
    if (String(activeId) === sid) {
      activeId = openIds[idx] || openIds[idx - 1] || null;
    }
    persistTabs();
    renderWorkspace();
  }

  function getFilteredClients() {
    const st = getState();
    const q = (viewMode === 'cards'
      ? (document.getElementById('searchClientsCards')?.value || '')
      : (document.getElementById('searchClients')?.value || '')).trim();
    let list = (st.clients || []).slice();
    if (viewMode !== 'cards') {
      const ratingFilter = (document.getElementById('filterClientRating')?.value || '').trim();
      if (ratingFilter && ratingFilter !== 'ALL') {
        list = list.filter(c => String(c.rating || 'B').toUpperCase() === ratingFilter);
      }
    }
    if (q) {
      if (window.HadronContextSearch && typeof window.HadronContextSearch.search === 'function') {
        list = window.HadronContextSearch.search(list, q, [
          { get: c => c.name || '', weight: 4.5 },
          { get: c => `${c.phone || ''} ${c.email || ''} ${c.location || ''} ${formatRoles(c)}`, weight: 2.5 },
          { get: c => `${c.profession || ''} ${c.relationship || ''} ${c.notes || ''}`, weight: 1.8 }
        ]);
      } else {
        const ql = normStr(q);
        list = list.filter(c => normStr(`${c.name} ${c.phone} ${c.email} ${c.location} ${formatRoles(c)} ${c.notes}`).includes(ql));
      }
    }
    return list;
  }

  function renderClientTabsBar() {
    const st = getState();
    const valid = new Set((st.clients || []).map(c => String(c.id)));
    openIds = openIds.filter(id => valid.has(String(id)));
    if (activeId && !valid.has(String(activeId))) activeId = openIds[0] || null;
    if (!activeId && openIds.length) activeId = openIds[0];
    persistTabs();

    const bar = document.getElementById('clientTabsBar');
    if (!bar) return;
    if (!openIds.length) {
      bar.classList.add('hidden');
      bar.innerHTML = '';
      return;
    }
    bar.classList.remove('hidden');
    bar.innerHTML = openIds.map(id => {
      const cl = (st.clients || []).find(c => String(c.id) === String(id));
      if (!cl) return '';
      const active = String(activeId) === String(id);
      return `<div class="hadron-entity-tab ${active ? 'active' : ''}" data-cl-tab="${esc(id)}" title="${esc(cl.name || 'Cliente')}">
        <span class="text-[10px] font-bold px-1 rounded ${ratingBadgeClass(cl.rating || 'B')}">${esc(cl.rating || 'B')}</span>
        <span class="truncate">${esc(cl.name || 'Cliente')}</span>
        <button type="button" class="hadron-entity-tab-close" data-cl-tab-close="${esc(id)}" title="Cerrar pestaña">×</button>
      </div>`;
    }).join('');

    bar.querySelectorAll('[data-cl-tab]').forEach(el => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('[data-cl-tab-close]')) return;
        activeId = el.dataset.clTab;
        renderWorkspace();
      });
    });
    bar.querySelectorAll('[data-cl-tab-close]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        closeClientTab(btn.dataset.clTabClose);
      });
    });
  }

  function renderClientCards() {
    const listEl = document.getElementById('clientsCardList');
    const countEl = document.getElementById('clientsCardCount');
    if (!listEl) return;
    const st = getState();
    const filtered = getFilteredClients();
    if (countEl) countEl.textContent = `${filtered.length}/${(st.clients || []).length}`;

    if (!filtered.length) {
      listEl.innerHTML = '<p class="p-6 text-xs text-[#98989d] text-center">No se encontraron clientes con ese criterio.</p>';
      return;
    }

    listEl.innerHTML = filtered.map(c => {
      const active = String(c.id) === String(activeId);
      const roles = getRoles(c);
      const propCnt = getLinkedProperties(c).length;
      const inqCnt = getLinkedInquiries(c).length;
      const avatar = clientAvatarSvg(`${c.id || ''}_${c.name || ''}`, 34);
      return `
        <button type="button" data-cl-card="${esc(c.id)}" class="w-full text-left px-3 py-2 transition-colors border-l-4 flex items-center gap-2.5 ${active ? 'bg-[#0a84ff]/15 border-[#0a84ff]' : 'hover:bg-white/5 border-transparent'}">
          ${avatar}
          <div class="min-w-0 flex-1">
            <div class="flex items-center justify-between gap-1.5">
              <span class="text-[12.5px] font-bold text-white truncate">${esc(c.name || 'Sin nombre')}</span>
              <span class="text-[9.5px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${ratingBadgeClass(c.rating || 'B')}">${esc(c.rating || 'B')}</span>
            </div>
            <div class="flex flex-wrap items-center gap-1 mt-0.5">
              ${roles.length ? roles.slice(0, 3).map(r => `<span class="text-[9.5px] px-1.5 py-0.5 rounded border ${roleBadgeClass(r)}">${esc(r)}</span>`).join('') : '<span class="text-[9.5px] text-[#8e8e93]">Sin rol</span>'}
            </div>
            <div class="flex items-center justify-between gap-2 mt-0.5 text-[10px] text-[#98989d]">
              <span class="truncate">${esc(c.location || c.phone || '—')}</span>
              <span class="shrink-0 font-mono-code text-[#64d2ff]">${propCnt}p · <span class="text-[#30d158]">${inqCnt}c</span></span>
            </div>
          </div>
        </button>`;
    }).join('');

    listEl.querySelectorAll('[data-cl-card]').forEach(btn => {
      btn.addEventListener('click', () => openClientTab(btn.dataset.clCard, false));
    });
  }

  function renderClientInspector() {
    const emptyEl = document.getElementById('clientInspectorEmpty');
    const paneEl = document.getElementById('clientInspectorContent');
    if (!emptyEl || !paneEl) return;

    const st = getState();
    const cl = (st.clients || []).find(c => String(c.id) === String(activeId));
    emptyEl.classList.toggle('hidden', !!cl);
    paneEl.classList.toggle('hidden', !cl);
    if (!cl) return;

    const roles = getRoles(cl);
    const linkedProps = getLinkedProperties(cl);
    const linkedInqs = getLinkedInquiries(cl);
    const linkedNotes = getLinkedNotes(cl);

    const propsHtml = linkedProps.length ? linkedProps.map(p => {
      const cover = (window.HadronV66 && typeof window.HadronV66.getBestCoverPhoto === 'function')
        ? window.HadronV66.getBestCoverPhoto(p)
        : ((p.photos || []).find(ph => ph && ph.included) || null);
      const imgHtml = (cover && p.folderName)
        ? `<img src="/api/photo/${encodeURIComponent(p.folderName)}/${encodeURIComponent(cover.file || cover.name || '')}" class="w-12 h-12 rounded-lg object-cover bg-black border border-white/10 shrink-0" loading="lazy" decoding="async" />`
        : `<div class="w-12 h-12 rounded-lg bg-[#2c2c2e] border border-white/10 flex items-center justify-center shrink-0 text-[#6e6e73] text-sm">🏠</div>`;
      return `
        <button type="button" data-cl-open-prop="${esc(p.id)}" class="w-full text-left p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 flex items-center gap-3 transition">
          ${imgHtml}
          <div class="min-w-0 flex-1">
            <div class="text-xs font-bold text-white truncate">${esc(p.address || p.code)}</div>
            <div class="flex items-center gap-1.5 mt-0.5 flex-wrap">
              <span class="font-mono-code text-[10px] font-semibold text-[#64d2ff]">${esc(p.code || '')}</span>
              <span class="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-[#d1d1d6]">${esc(p.propertyType || p.type || 'Inmueble')}</span>
              <span class="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-[#aeaeb2]">${esc(p.mpStatus || 'Pendiente')}</span>
            </div>
            <div class="text-[11px] font-mono-code font-semibold text-[#30d158] mt-0.5 truncate">${esc(formatPropPrice(p))} <span class="text-[#8e8e93] font-sans font-normal">· ${esc(p.location || '')}</span></div>
          </div>
        </button>`;
    }).join('') : '<p class="text-[11px] text-[#8e8e93] py-2">Sin propiedades vinculadas todavía.</p>';

    const inqsHtml = linkedInqs.length ? linkedInqs.map(q => {
      const title = q.searchTitle || q.title || q.businessType || 'Consulta';
      const budget = Number(q.budget) > 0 ? `${q.currency || 'USD'} ${Number(q.budget).toLocaleString('es-AR')}` : '';
      const ctx = [q.channel, budget, q.zones || q.propertyCode, q.notes].filter(Boolean).join(' · ').slice(0, 120);
      return `
        <div data-cl-open-inq="${esc(q.id)}" class="p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 cursor-pointer transition">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-semibold text-white truncate">${esc(title)}</span>
            <span class="text-[10px] font-mono-code text-[#98989d] shrink-0">${esc(q.date || '')}</span>
          </div>
          <div class="text-[11px] text-[#aeaeb2] truncate mt-0.5">${esc(ctx || 'Sin detalle adicional')}</div>
        </div>`;
    }).join('') : '<p class="text-[11px] text-[#8e8e93] py-2">Este cliente todavía no tiene consultas o búsquedas asociadas.</p>';

    const notesHtml = linkedNotes.length ? linkedNotes.map(n => `
      <button type="button" data-cl-jump-note="${esc(n.id)}" class="w-full text-left px-3 py-2 rounded-lg bg-[#bf5af2]/10 hover:bg-[#bf5af2]/20 border border-[#bf5af2]/25 flex items-center justify-between gap-2 transition">
        <span class="text-xs font-medium text-[#e9d5ff] truncate">${esc(n.title || n.filename || 'Nota')}</span>
        <span class="text-[10px] text-[#bf5af2] shrink-0">Abrir →</span>
      </button>`).join('') : '<p class="text-[11px] text-[#8e8e93] py-1">No aparece mencionado en ninguna nota aún.</p>';

    paneEl.innerHTML = `
      <div class="px-5 py-3.5 border-b border-white/10 bg-[#242426] flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-3 min-w-0">
          ${clientAvatarSvg(`${cl.id || ''}_${cl.name || ''}`, 42)}
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="text-[10px] font-bold px-1.5 py-0.5 rounded border ${ratingBadgeClass(cl.rating || 'B')}">Calificación ${esc(cl.rating || 'B')}</span>
              ${roles.map(r => `<span class="text-[10px] px-1.5 py-0.5 rounded border ${roleBadgeClass(r)}">${esc(r)}</span>`).join('')}
            </div>
            <h3 class="text-base font-bold text-white mt-0.5 truncate">${esc(cl.name || 'Cliente')}</h3>
          </div>
        </div>
        <div class="flex items-center gap-2 flex-wrap">
          <button id="btnClSheetCreateNote" type="button" class="cu-btn-secondary px-3 py-1.5 text-xs font-semibold text-[#d8b4fe] border-[#bf5af2]/35 hover:bg-[#bf5af2]/20">
            + Nota de ${esc((cl.name || 'Cliente').split(' ')[0])}
          </button>
          <button id="btnClSheetSave" type="button" class="cu-btn-primary px-3 py-1.5 text-xs font-semibold">Guardar cambios</button>
          <button id="btnClSheetDelete" type="button" class="cu-btn-danger px-2.5 py-1.5 text-xs font-semibold" title="Eliminar cliente">Eliminar</button>
        </div>
      </div>

      <div class="p-5 space-y-5">
        <!-- Formulario jerárquico en 2 columnas -->
        <form id="formClSheetEdit" class="space-y-4">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-[10px] font-semibold uppercase tracking-wider text-[#98989d] mb-1">Nombre y apellido *</label>
              <input id="clfName" type="text" required value="${esc(cl.name || '')}" class="cu-input w-full px-3 py-1.5 text-xs" />
            </div>
            <div>
              <label class="block text-[10px] font-semibold uppercase tracking-wider text-[#98989d] mb-1">Calificación (A / B / C)</label>
              <select id="clfRating" class="cu-input w-full px-2.5 py-1.5 text-xs">
                <option value="A" ${cl.rating === 'A' ? 'selected' : ''}>A — Exclusivo / Activo</option>
                <option value="B" ${(cl.rating || 'B') === 'B' ? 'selected' : ''}>B — Prospecto / Seguimiento</option>
                <option value="C" ${cl.rating === 'C' ? 'selected' : ''}>C — Directorio / Contacto</option>
              </select>
            </div>
          </div>

          <div>
            <label class="block text-[10px] font-semibold uppercase tracking-wider text-[#98989d] mb-1.5">Roles del cliente (podés seleccionar varios)</label>
            <div id="clfRolesWrap" class="flex flex-wrap gap-1.5">
              ${ALL_ROLES.map(role => {
                const checked = roles.includes(role);
                return `<label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs cursor-pointer transition ${checked ? 'bg-[#0a84ff]/25 border-[#0a84ff]/60 text-white font-semibold' : 'bg-white/5 border-white/10 text-[#aeaeb2] hover:bg-white/10'}">
                  <input type="checkbox" class="cu-check-circle clf-role-chk" value="${esc(role)}" ${checked ? 'checked' : ''} />
                  <span>${esc(role)}</span>
                </label>`;
              }).join('')}
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label class="block text-[10px] font-semibold uppercase tracking-wider text-[#98989d] mb-1">Teléfono / WhatsApp</label>
              <input id="clfPhone" type="text" value="${esc(cl.phone || '')}" class="cu-input w-full px-3 py-1.5 text-xs font-mono-code" />
            </div>
            <div>
              <label class="block text-[10px] font-semibold uppercase tracking-wider text-[#98989d] mb-1">E-mail</label>
              <input id="clfEmail" type="email" value="${esc(cl.email || '')}" class="cu-input w-full px-3 py-1.5 text-xs" />
            </div>
            <div>
              <label class="block text-[10px] font-semibold uppercase tracking-wider text-[#98989d] mb-1">Localidad</label>
              <input id="clfLocation" type="text" value="${esc(cl.location || '')}" class="cu-input w-full px-3 py-1.5 text-xs" />
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-[10px] font-semibold uppercase tracking-wider text-[#98989d] mb-1">Profesión / Trabajo</label>
              <input id="clfProfession" type="text" value="${esc(cl.profession || '')}" class="cu-input w-full px-3 py-1.5 text-xs" />
            </div>
            <div>
              <label class="block text-[10px] font-semibold uppercase tracking-wider text-[#98989d] mb-1">Relación / Referido por</label>
              <input id="clfRelationship" type="text" value="${esc(cl.relationship || '')}" class="cu-input w-full px-3 py-1.5 text-xs" />
            </div>
          </div>

          <div>
            <label class="block text-[10px] font-semibold uppercase tracking-wider text-[#98989d] mb-1">Observaciones y contexto</label>
            <textarea id="clfNotes" rows="3" class="cu-input w-full px-3 py-2 text-xs">${esc(cl.notes || '')}</textarea>
          </div>
        </form>

        <!-- Bloque Relacional 1: Propiedades del Cliente -->
        <div class="pt-3 border-t border-white/10 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h4 class="text-xs font-semibold uppercase tracking-wider text-[#98989d]">Propiedades vinculadas (${linkedProps.length})</h4>
            <div class="flex items-center gap-1.5">
              <input id="clfLinkPropInput" type="text" list="dlProperties" placeholder="Vincular código..." class="cu-input px-2 py-1 text-[11px] w-40" />
              <button id="btnClfLinkProp" type="button" class="cu-btn-secondary px-2.5 py-1 text-[11px] font-semibold">+ Vincular</button>
            </div>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-2">${propsHtml}</div>
        </div>

        <!-- Bloque Relacional 2: Consultas / Búsquedas -->
        <div class="pt-3 border-t border-white/10 space-y-2">
          <h4 class="text-xs font-semibold uppercase tracking-wider text-[#98989d]">Consultas y búsquedas realizadas (${linkedInqs.length})</h4>
          <div class="space-y-1.5">${inqsHtml}</div>
        </div>

        <!-- Bloque Relacional 3: Notas relacionadas -->
        <div class="pt-3 border-t border-white/10 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <h4 class="text-xs font-semibold uppercase tracking-wider text-[#98989d]">Notas donde se menciona (${linkedNotes.length})</h4>
            <button id="btnClSheetAddNote2" type="button" class="text-[11px] text-[#d8b4fe] hover:underline font-medium">+ Crear nota con su nombre</button>
          </div>
          <div class="space-y-1.5">${notesHtml}</div>
        </div>
      </div>
    `;

    // Bind events inside client inspector
    paneEl.querySelectorAll('.clf-role-chk').forEach(chk => {
      chk.addEventListener('change', () => {
        const lbl = chk.closest('label');
        if (lbl) {
          lbl.className = `inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs cursor-pointer transition ${chk.checked ? 'bg-[#0a84ff]/25 border-[#0a84ff]/60 text-white font-semibold' : 'bg-white/5 border-white/10 text-[#aeaeb2] hover:bg-white/10'}`;
        }
      });
    });

    const saveCurrentClient = () => {
      const app = getApp();
      const selRoles = Array.from(paneEl.querySelectorAll('.clf-role-chk:checked')).map(x => x.value);
      cl.name = (paneEl.querySelector('#clfName')?.value || '').trim() || cl.name;
      cl.rating = paneEl.querySelector('#clfRating')?.value || 'B';
      cl.clientRoles = selRoles.length ? selRoles : ['Comprador'];
      cl.clientType = cl.clientRoles.join(' · ');
      cl.phone = (paneEl.querySelector('#clfPhone')?.value || '').trim();
      cl.email = (paneEl.querySelector('#clfEmail')?.value || '').trim();
      cl.location = (paneEl.querySelector('#clfLocation')?.value || '').trim();
      cl.profession = (paneEl.querySelector('#clfProfession')?.value || '').trim();
      cl.relationship = (paneEl.querySelector('#clfRelationship')?.value || '').trim();
      cl.notes = (paneEl.querySelector('#clfNotes')?.value || '').trim();
      if (app) {
        app.markDirty?.();
        app.renderAll?.();
        app.toast?.('Ficha de cliente guardada.', 'ok');
      }
      renderWorkspace();
    };

    paneEl.querySelector('#btnClSheetSave')?.addEventListener('click', saveCurrentClient);
    paneEl.querySelector('#formClSheetEdit')?.addEventListener('submit', (e) => { e.preventDefault(); saveCurrentClient(); });

    const triggerNote = () => {
      if (window.HadronNotes && typeof window.HadronNotes.openOrCreateEntityNote === 'function') {
        window.HadronNotes.openOrCreateEntityNote('client', cl.id);
      }
    };
    paneEl.querySelector('#btnClSheetCreateNote')?.addEventListener('click', triggerNote);
    paneEl.querySelector('#btnClSheetAddNote2')?.addEventListener('click', triggerNote);

    paneEl.querySelector('#btnClSheetDelete')?.addEventListener('click', async () => {
      const app = getApp();
      const ok = window.HadronConfirm
        ? await window.HadronConfirm('Eliminar cliente', `¿Eliminar a "${cl.name || 'este cliente'}" de la cartera?`, 'Sí, eliminar', true)
        : false;
      if (!ok) return;
      st.clients = (st.clients || []).filter(x => String(x.id) !== String(cl.id));
      closeClientTab(cl.id);
      if (app) {
        app.markDirty?.();
        app.renderAll?.();
        app.toast?.('Cliente eliminado.', 'ok');
      }
    });

    paneEl.querySelector('#btnClfLinkProp')?.addEventListener('click', () => {
      const inp = paneEl.querySelector('#clfLinkPropInput');
      const code = (inp?.value || '').trim().toUpperCase();
      if (!code) return;
      cl.linkedProperties = Array.isArray(cl.linkedProperties) ? cl.linkedProperties : (cl.linkedProperty ? [cl.linkedProperty] : []);
      if (!cl.linkedProperties.includes(code)) cl.linkedProperties.push(code);
      if (!cl.linkedProperty) cl.linkedProperty = code;
      if (inp) inp.value = '';
      const app = getApp();
      app?.markDirty?.();
      app?.renderAll?.();
      renderWorkspace();
    });

    paneEl.querySelectorAll('[data-cl-open-prop]').forEach(btn => {
      btn.addEventListener('click', () => {
        const pid = btn.dataset.clOpenProp;
        if (typeof window.switchMainTab === 'function') window.switchMainTab('propiedades');
        else document.querySelector('[data-main-tab="propiedades"]')?.click();
        if (window.HadronPropTabs) window.HadronPropTabs.open(pid, { switchToSplit: true });
      });
    });

    paneEl.querySelectorAll('[data-cl-open-inq]').forEach(el => {
      el.addEventListener('click', () => {
        const qid = el.dataset.clOpenInq;
        document.querySelector('[data-crm-tab="consultas"]')?.click();
        if (window.HadronInquiriesWorkspace && typeof window.HadronInquiriesWorkspace.openInquiryTab === 'function') {
          window.HadronInquiriesWorkspace.openInquiryTab(qid, true);
        } else if (window.HadronV5 && typeof window.HadronV5.openInquiryModal === 'function') {
          window.HadronV5.openInquiryModal(qid);
        }
      });
    });

    paneEl.querySelectorAll('[data-cl-jump-note]').forEach(btn => {
      btn.addEventListener('click', () => {
        const nid = btn.dataset.clJumpNote;
        if (typeof window.switchMainTab === 'function') window.switchMainTab('notas');
        else document.querySelector('[data-main-tab="notas"]')?.click();
        window.HadronNotes?.jumpToNote?.(nid);
      });
    });
  }

  function renderWorkspace() {
    if (viewMode !== 'cards') return;
    renderClientTabsBar();
    renderClientCards();
    renderClientInspector();
  }

  function enhanceAddClientRoles() {
    const sel = document.getElementById('clType');
    if (!sel || sel.dataset.multiRolesEnhanced) return;
    sel.dataset.multiRolesEnhanced = '1';
    sel.classList.add('hidden');

    const wrap = document.createElement('div');
    wrap.id = 'clAddRolesWrap';
    wrap.className = 'sm:col-span-2 md:col-span-3 flex flex-wrap items-center gap-1.5';
    wrap.innerHTML = `<span class="text-[10px] uppercase tracking-wider text-[#98989d] w-full">Roles del cliente (multi-selección)</span>` +
      ALL_ROLES.map((role, idx) => `
        <label class="inline-flex items-center gap-1.5 px-2 py-1 rounded-full border text-[11px] cursor-pointer transition ${idx === 0 ? 'bg-[#0a84ff]/25 border-[#0a84ff]/60 text-white font-semibold' : 'bg-white/5 border-white/10 text-[#aeaeb2] hover:bg-white/10'}">
          <input type="checkbox" class="cu-check-circle cl-add-role-chk" value="${esc(role)}" ${idx === 0 ? 'checked' : ''} />
          <span>${esc(role)}</span>
        </label>`).join('');
    sel.insertAdjacentElement('afterend', wrap);

    const syncHiddenSelect = () => {
      const checked = Array.from(wrap.querySelectorAll('.cl-add-role-chk:checked')).map(x => x.value);
      if (checked.length) sel.value = checked[0];
      wrap.querySelectorAll('.cl-add-role-chk').forEach(chk => {
        const lbl = chk.closest('label');
        if (lbl) {
          lbl.className = `inline-flex items-center gap-1.5 px-2 py-1 rounded-full border text-[11px] cursor-pointer transition ${chk.checked ? 'bg-[#0a84ff]/25 border-[#0a84ff]/60 text-white font-semibold' : 'bg-white/5 border-white/10 text-[#aeaeb2] hover:bg-white/10'}`;
        }
      });
    };
    wrap.querySelectorAll('.cl-add-role-chk').forEach(chk => chk.addEventListener('change', syncHiddenSelect));
  }

  function init() {
    enhanceAddClientRoles();

    document.querySelectorAll('[data-cl-view-mode]').forEach(btn => {
      btn.addEventListener('click', () => setViewMode(btn.dataset.clViewMode));
    });
    document.getElementById('searchClients')?.addEventListener('input', () => {
      if (viewMode === 'cards') renderClientCards();
    });
    document.getElementById('searchClientsCards')?.addEventListener('input', () => {
      if (viewMode === 'cards') renderClientCards();
    });
    document.getElementById('filterClientRating')?.addEventListener('change', () => {
      const app = getApp();
      app?.renderCrm?.();
      if (viewMode === 'cards') renderClientCards();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 200));
  } else {
    setTimeout(init, 200);
  }

  window.HadronClientRoles = {
    ALL_ROLES,
    getRoles,
    formatRoles,
    getSelectedAddRoles() {
      const wrap = document.getElementById('clAddRolesWrap');
      if (!wrap) {
        const v = document.getElementById('clType')?.value;
        return v ? [v] : ['Comprador'];
      }
      const checked = Array.from(wrap.querySelectorAll('.cl-add-role-chk:checked')).map(x => x.value);
      return checked.length ? checked : ['Comprador'];
    }
  };

  window.HadronClientsWorkspace = {
    setViewMode,
    openClientTab,
    closeClientTab,
    renderWorkspace,
    getViewMode: () => viewMode,
    clientAvatarSvg
  };
})();
