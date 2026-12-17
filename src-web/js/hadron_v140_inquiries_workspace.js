/**
 * src-web/js/hadron_v140_inquiries_workspace.js
 * HADRON v1.4.0 — Workspace Dual de Seguimiento de Consultas y Búsquedas:
 * - Vista "Base de datos de Seguimiento de Consultas y Búsquedas" (tabla ordenable) + Vista "Fichas" (Cartelera + Ficha multi-pestaña).
 * - Cartelera de Seguimientos: fecha, lead, medio, tag y título de la búsqueda.
 * - Ficha multi-pestaña editable + bloques relacionales: Clientes vinculados, Notas donde se menciona/relaciona (+ botón nueva nota)
 *   y Coincidencias con la cartera (clic para abrir en Propiedades → Fichas o botón Quitar persistente).
 */
(function () {
  'use strict';

  const STORE_TABS_KEY = 'hadron_inquiry_open_tabs_v1';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function normStr(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  }

  function getApp() {
    return window.HadronApp || null;
  }

  function getState() {
    const app = getApp();
    return (app && app.state) || window.state || {};
  }

  const ES_DAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const ES_MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

  function formatSpanishDate(dateStr) {
    const raw = String(dateStr || '').trim();
    const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return raw || 'Sin fecha';
    const y = Number(m[1]), mo = Number(m[2]) - 1, d = Number(m[3]);
    const dt = new Date(y, mo, d);
    if (isNaN(dt.getTime())) return raw;
    return `${ES_DAYS[dt.getDay()]} ${d}, ${ES_MONTHS[mo]} ${y}`;
  }

  function channelBadgeClass(ch) {
    const k = normStr(ch);
    if (k.includes('whatsapp')) return 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30';
    if (k.includes('instagram')) return 'bg-pink-500/15 text-pink-300 border-pink-400/30';
    if (k.includes('facebook') || k.includes('marketplace')) return 'bg-blue-500/15 text-blue-300 border-blue-400/30';
    if (k.includes('llamada') || k.includes('tel')) return 'bg-cyan-500/15 text-cyan-300 border-cyan-400/30';
    if (k.includes('web') || k.includes('sitio')) return 'bg-indigo-500/15 text-indigo-300 border-indigo-400/30';
    if (k.includes('cartel')) return 'bg-amber-500/15 text-amber-300 border-amber-400/30';
    if (k.includes('referido')) return 'bg-violet-500/15 text-violet-300 border-violet-400/30';
    return 'bg-white/10 text-[#d1d1d6] border-white/15';
  }

  function tagBadgeClass(tag) {
    const k = String(tag || 'POT').toUpperCase();
    if (k === 'C') return 'bg-emerald-500/20 text-emerald-300 border-emerald-400/35';
    if (k === 'BDD') return 'bg-violet-500/20 text-violet-300 border-violet-400/35';
    return 'bg-amber-500/20 text-amber-300 border-amber-400/35';
  }

  function businessBadgeClass(bt) {
    const k = normStr(bt);
    if (k.includes('temporario')) return 'bg-pink-500/15 text-pink-300 border-pink-400/25';
    if (k.includes('alquiler')) return 'bg-amber-500/15 text-amber-300 border-amber-400/25';
    if (k.includes('tasacion') || k.includes('venta')) return 'bg-violet-500/15 text-violet-300 border-violet-400/25';
    if (k.includes('inversion')) return 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25';
    return 'bg-sky-500/15 text-sky-300 border-sky-400/25';
  }

  function getInquiryPropCodes(inq) {
    const out = [];
    const seen = new Set();
    const pushCode = (c) => {
      const up = String(c || '').trim().toUpperCase();
      if (!up || seen.has(up)) return;
      seen.add(up);
      out.push(up);
    };
    if (Array.isArray(inq.propertyCodes)) inq.propertyCodes.forEach(pushCode);
    if (inq.propertyCode) String(inq.propertyCode).split(/[,;\s]+/).forEach(pushCode);
    return out;
  }

  function getInquiryTitle(inq) {
    if (!inq) return 'Búsqueda';
    const explicit = String(inq.searchTitle || inq.title || '').trim();
    if (explicit) return explicit;
    if (inq.propertyCode) return `${inq.businessType || 'Consulta'} · ${inq.propertyCode}`;
    const noteFirst = String(inq.notes || '').split(/\r?\n/)[0].trim();
    if (noteFirst) return noteFirst.length > 46 ? noteFirst.slice(0, 45) + '…' : noteFirst;
    return inq.businessType || 'Búsqueda abierta';
  }

  function getMatches(inq) {
    const raw = (window.HadronV65 && typeof window.HadronV65.getMatchingPropertiesForInquiry === 'function')
      ? window.HadronV65.getMatchingPropertiesForInquiry(inq)
      : [];
    const dismissed = new Set(Array.isArray(inq.dismissedMatches) ? inq.dismissedMatches.map(String) : []);
    return raw.filter(p => !dismissed.has(String(p.id)) && !dismissed.has(String(p.code || '').toUpperCase()));
  }

  function getLinkedClients(inq) {
    const st = getState();
    const clients = st.clients || [];
    const out = [];
    const seen = new Set();
    const add = (c) => {
      if (!c || seen.has(String(c.id))) return;
      seen.add(String(c.id));
      out.push(c);
    };
    if (Array.isArray(inq.linkedClientIds)) {
      inq.linkedClientIds.forEach(cid => add(clients.find(c => String(c.id) === String(cid))));
    }
    if (inq.clientId) {
      add(clients.find(c => String(c.id) === String(inq.clientId)));
    }
    const qName = normStr(inq.name);
    const qPhone = String(inq.phone || '').replace(/\D+/g, '');
    clients.forEach(c => {
      if (Array.isArray(c.linkedInquiryIds) && c.linkedInquiryIds.map(String).includes(String(inq.id))) {
        add(c);
        return;
      }
      const cName = normStr(c.name);
      if (qName && qName.length >= 4 && cName && (cName === qName || cName.includes(qName) || qName.includes(cName))) {
        add(c);
        return;
      }
      const cPhone = String(c.phone || '').replace(/\D+/g, '');
      if (qPhone.length >= 7 && cPhone.length >= 7 && cPhone.endsWith(qPhone.slice(-7))) {
        add(c);
      }
    });
    return out;
  }

  function getLinkedNotes(inq) {
    const notes = (window.HadronNotes && Array.isArray(window.HadronNotes.notes)) ? window.HadronNotes.notes : [];
    const needleId = `[[inquiry:${inq.id}|`.toLowerCase();
    const nameNorm = normStr(inq.name);
    const titleNorm = normStr(inq.searchTitle || inq.title || '');
    return notes.filter(n => {
      const bodyLow = String(n.body || '').toLowerCase();
      if (bodyLow.includes(needleId)) return true;
      const nt = normStr(n.title || '');
      const nb = normStr(n.body || '');
      if (titleNorm && titleNorm.length >= 4 && (nt.includes(titleNorm) || nb.includes(titleNorm))) return true;
      if (nameNorm && nameNorm.length >= 4 && (nt.includes(nameNorm) || nb.includes(nameNorm))) return true;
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

  let viewMode = 'table'; // 'table' | 'cards'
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
    document.getElementById('inquiriesTableWrap')?.classList.toggle('hidden', viewMode !== 'table');
    document.getElementById('inquiriesWorkspaceSplit')?.classList.toggle('hidden', viewMode !== 'cards');
    document.querySelectorAll('[data-inq-view-mode]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.inqViewMode === viewMode);
    });
    window.HadronShortcutsUX?.syncDropdownActiveStates?.();
    if (viewMode === 'cards') renderWorkspace();
  }

  function openInquiryTab(inqId, switchToCards) {
    if (!inqId) return;
    const sid = String(inqId);
    if (!openIds.includes(sid)) openIds.push(sid);
    activeId = sid;
    persistTabs();
    if (switchToCards) setViewMode('cards');
    else renderWorkspace();
  }

  function closeInquiryTab(inqId) {
    const sid = String(inqId);
    const idx = openIds.indexOf(sid);
    if (idx === -1) return;
    const finish = () => {
      const i = openIds.indexOf(sid);
      if (i === -1) return;
      openIds.splice(i, 1);
      if (String(activeId) === sid) {
        activeId = openIds[i] || openIds[i - 1] || null;
      }
      persistTabs();
      renderWorkspace();
    };
    const tabEl = document.querySelector(`#inquiryTabsBar [data-inq-tab="${CSS.escape(sid)}"]`);
    if (tabEl && !tabEl.classList.contains('hadron-tab-closing')) {
      tabEl.classList.add('hadron-tab-closing');
      setTimeout(finish, 135);
    } else {
      finish();
    }
  }

  function getFilteredInquiries() {
    const st = getState();
    const q = (viewMode === 'cards'
      ? (document.getElementById('searchInquiriesCards')?.value || '')
      : (document.getElementById('searchInquiries')?.value || '')).trim();
    let list = (st.inquiries || []).slice();
    if (q) {
      if (window.HadronContextSearch && typeof window.HadronContextSearch.search === 'function') {
        list = window.HadronContextSearch.search(list, q, [
          { get: x => `${x.searchTitle || ''} ${x.name || ''} ${x.propertyCode || ''}`, weight: 3.5 },
          { get: x => `${x.channel || ''} ${x.businessType || ''} ${x.leadTag || ''} ${x.loyaltyStatus || ''}`, weight: 2.0 },
          { get: x => `${x.notes || ''} ${x.date || ''} ${x.budget || ''} ${x.currency || ''}`, weight: 1.4 }
        ]);
      } else {
        const ql = normStr(q);
        list = list.filter(x => normStr(`${x.searchTitle} ${x.name} ${x.channel} ${x.businessType} ${x.propertyCode} ${x.notes} ${x.date}`).includes(ql));
      }
    } else {
      list.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    }
    return list;
  }

  function renderTabsBar() {
    const st = getState();
    const valid = new Set((st.inquiries || []).map(x => String(x.id)));
    openIds = openIds.filter(id => valid.has(String(id)));
    if (activeId && !valid.has(String(activeId))) activeId = openIds[0] || null;
    if (!activeId && openIds.length) activeId = openIds[0];
    persistTabs();

    const bar = document.getElementById('inquiryTabsBar');
    if (!bar) return;
    if (!openIds.length) {
      bar.classList.add('hidden');
      bar.innerHTML = '';
      return;
    }
    bar.classList.remove('hidden');
    bar.innerHTML = openIds.map(id => {
      const inq = (st.inquiries || []).find(x => String(x.id) === String(id));
      if (!inq) return '';
      const active = String(activeId) === String(id);
      const label = `${inq.name || 'Lead'} · ${getInquiryTitle(inq)}`;
      return `<div class="hadron-entity-tab ${active ? 'active' : ''}" data-inq-tab="${esc(id)}" title="${esc(label)}">
        <span class="font-mono-code text-[10px] text-[#30d158] shrink-0">${esc(inq.leadTag || 'POT')}</span>
        <span class="truncate">${esc(label)}</span>
        <button type="button" class="hadron-entity-tab-close" data-inq-tab-close="${esc(id)}" title="Cerrar pestaña">×</button>
      </div>`;
    }).join('');

    bar.querySelectorAll('[data-inq-tab]').forEach(el => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('[data-inq-tab-close]')) return;
        activeId = el.dataset.inqTab;
        renderWorkspace();
      });
    });
    bar.querySelectorAll('[data-inq-tab-close]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        closeInquiryTab(btn.dataset.inqTabClose);
      });
    });
  }

  function renderCards() {
    const listEl = document.getElementById('inquiriesCardList');
    const countEl = document.getElementById('inquiriesCardCount');
    if (!listEl) return;
    const st = getState();
    const filtered = getFilteredInquiries();
    if (countEl) countEl.textContent = `${filtered.length}/${(st.inquiries || []).length}`;

    if (!filtered.length) {
      listEl.innerHTML = '<p class="p-6 text-xs text-[#98989d] text-center">No se encontraron seguimientos con ese criterio.</p>';
      return;
    }

    listEl.innerHTML = filtered.map(inq => {
      const active = String(inq.id) === String(activeId);
      const title = getInquiryTitle(inq);
      const matchCnt = getMatches(inq).length;
      const budgetTxt = Number(inq.budget) > 0 ? `${inq.currency === 'ARS' ? '$ ' : 'U$D '}${Number(inq.budget).toLocaleString('es-AR')}` : '';
      const datePretty = formatSpanishDate(inq.date);
      return `
        <button type="button" data-inq-card="${esc(inq.id)}" class="w-full text-left px-3 py-2 transition-colors border-b border-white/5 border-l-4 ${active ? 'bg-[#0a84ff]/15 border-l-[#0a84ff]' : 'hover:bg-white/5 border-l-transparent'}">
          <div class="flex items-center justify-between gap-1.5">
            <span class="text-[10px] text-[#aeaeb2] truncate">${esc(datePretty)}</span>
            <div class="flex items-center gap-1 shrink-0">
              <span class="text-[9.5px] px-1.5 py-0.5 rounded border ${channelBadgeClass(inq.channel)}">${esc(inq.channel || 'Medio')}</span>
              <span class="text-[9.5px] font-mono-code font-semibold px-1.5 py-0.5 rounded border ${tagBadgeClass(inq.leadTag)}">${esc(inq.leadTag || 'POT')}</span>
            </div>
          </div>
          <div class="flex items-center justify-between gap-2 mt-0.5">
            <span class="text-[12.5px] font-bold text-white truncate">${esc(inq.name || 'Cliente sin nombre')}</span>
            <span class="text-[9.5px] px-1.5 py-0.5 rounded border shrink-0 ${businessBadgeClass(inq.businessType)}">${esc(inq.businessType || 'Compra')}</span>
          </div>
          <div class="text-[11px] text-[#d1d1d6] truncate mt-0.5">${esc(title)}</div>
          <div class="flex items-center justify-between gap-2 mt-0.5 text-[10px]">
            <span class="font-mono-code text-[#aeaeb2] truncate">${esc(budgetTxt || 'Sin presupuesto')}</span>
            <span class="shrink-0 font-semibold ${matchCnt ? 'text-[#30d158]' : 'text-[#8e8e93]'}">${matchCnt ? `${matchCnt} coinc.` : 'Sin coinc.'}</span>
          </div>
        </button>`;
    }).join('');

    listEl.querySelectorAll('[data-inq-card]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (window.HadronInquiriesWorkspace && typeof window.HadronInquiriesWorkspace.openInquiryTab === 'function') {
          window.HadronInquiriesWorkspace.openInquiryTab(btn.dataset.inqCard, false);
        } else {
          openInquiryTab(btn.dataset.inqCard, false);
        }
      });
    });
  }

  function renderInspector() {
    const emptyEl = document.getElementById('inquiryInspectorEmpty');
    const paneEl = document.getElementById('inquiryInspectorContent');
    if (!emptyEl || !paneEl) return;

    const st = getState();
    const inq = (st.inquiries || []).find(x => String(x.id) === String(activeId));
    emptyEl.classList.toggle('hidden', !!inq);
    paneEl.classList.toggle('hidden', !inq);
    if (!inq) return;

    const linkedClients = getLinkedClients(inq);
    const linkedNotes = getLinkedNotes(inq);
    const matches = getMatches(inq);
    const dismissedCount = Array.isArray(inq.dismissedMatches) ? inq.dismissedMatches.length : 0;

    const propCodes = getInquiryPropCodes(inq);
    const linkedClientIdsSet = new Set(linkedClients.map(c => String(c.id)));

    const clientsHtml = linkedClients.length ? linkedClients.map(c => `
      <div class="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-xl bg-white/[0.05] border border-white/10 text-xs">
        <button type="button" data-inq-open-cl="${esc(c.id)}" class="inline-flex items-center gap-1.5 hover:text-[#64d2ff] transition text-left">
          <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#0a84ff]/20 text-[#64d2ff]">${esc(c.rating || 'B')}</span>
          <span class="font-semibold text-white">${esc(c.name || 'Cliente')}</span>
          <span class="text-[10.5px] text-[#98989d]">${esc(c.phone || c.location || '')}</span>
          <span class="text-[10px] text-[#64d2ff]">→</span>
        </button>
        <button type="button" data-inq-unlink-cl="${esc(c.id)}" class="w-5 h-5 rounded-md hover:bg-[#ff453a]/25 text-[#98989d] hover:text-[#ff6961] text-xs font-bold flex items-center justify-center" title="Desvincular cliente">×</button>
      </div>`).join('') : '<p class="text-[11px] text-[#8e8e93]">Sin clientes vinculados todavía.</p>';

    const propChipsHtml = propCodes.length ? propCodes.map(code => `
      <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-[#0a84ff]/15 border border-[#0a84ff]/30 text-[11px] font-mono-code text-[#64d2ff]">
        <span>${esc(code)}</span>
        <button type="button" data-inq-rm-prop="${esc(code)}" class="hover:text-[#ff6961] font-bold" title="Quitar propiedad">×</button>
      </span>`).join('') : '<span class="text-[10.5px] text-[#8e8e93]">Sin propiedades consultadas cargadas</span>';

    const notesHtml = linkedNotes.length ? linkedNotes.map(n => `
      <button type="button" data-inq-jump-note="${esc(n.id)}" class="w-full text-left px-3 py-2 rounded-lg bg-[#bf5af2]/10 hover:bg-[#bf5af2]/20 border border-[#bf5af2]/25 flex items-center justify-between gap-2 transition">
        <span class="text-xs font-medium text-[#e9d5ff] truncate">${esc(n.title || n.filename || 'Nota')}</span>
        <span class="text-[10px] text-[#bf5af2] shrink-0">Abrir →</span>
      </button>`).join('') : '<p class="text-[11px] text-[#8e8e93]">No hay notas relacionadas con esta consulta aún.</p>';

    const matchesHtml = matches.length ? matches.map(p => {
      const cover = (window.HadronV66 && typeof window.HadronV66.getBestCoverPhoto === 'function')
        ? window.HadronV66.getBestCoverPhoto(p)
        : ((p.photos || []).find(ph => ph && ph.included) || null);
      const imgHtml = (cover && p.folderName)
        ? `<img src="/api/photo/${encodeURIComponent(p.folderName)}/${encodeURIComponent(cover.file || cover.name || '')}" class="w-12 h-12 rounded-lg object-cover bg-black border border-white/10 shrink-0" loading="lazy" decoding="async" />`
        : `<div class="w-12 h-12 rounded-lg bg-[#2c2c2e] border border-white/10 flex items-center justify-center shrink-0 text-[#6e6e73] text-sm">🏠</div>`;
      return `
        <div class="p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 flex items-center gap-3 transition">
          <button type="button" data-inq-open-prop="${esc(p.id)}" class="flex-1 min-w-0 flex items-center gap-3 text-left">
            ${imgHtml}
            <div class="min-w-0 flex-1">
              <div class="text-xs font-bold text-white truncate">${esc(p.address || p.code)}</div>
              <div class="flex items-center gap-1.5 mt-0.5 flex-wrap">
                <span class="font-mono-code text-[10px] font-semibold text-[#64d2ff]">${esc(p.code || '')}</span>
                <span class="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-[#d1d1d6]">${esc(p.propertyType || p.type || 'Inmueble')}</span>
              </div>
              <div class="text-[11px] font-mono-code font-semibold text-[#30d158] mt-0.5 truncate">${esc(formatPropPrice(p))} <span class="text-[#8e8e93] font-sans font-normal">· ${esc(p.location || '')}</span></div>
            </div>
          </button>
          <button type="button" data-inq-dismiss-match="${esc(p.id)}" class="shrink-0 px-2 py-1 rounded-lg bg-[#ff453a]/15 hover:bg-[#ff453a]/30 text-[#ff6961] text-[10.5px] font-semibold transition" title="Quitar esta coincidencia de la búsqueda">Quitar</button>
        </div>`;
    }).join('') : '<p class="text-[11px] text-[#8e8e93] py-2">Sin coincidencias activas con la cartera actual.</p>';

    const clientOptions = '<option value="">Seleccionar cliente...</option>' +
      (st.clients || [])
        .filter(c => !linkedClientIdsSet.has(String(c.id)))
        .map(c => `<option value="${esc(c.id)}">${esc(c.name)} (${esc(c.rating || 'B')})</option>`).join('');

    paneEl.innerHTML = `
      <div class="px-5 py-3.5 border-b border-white/10 bg-[#242426] flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="font-mono-code text-[10px] font-semibold px-2 py-0.5 rounded border ${tagBadgeClass(inq.leadTag)}">${esc(inq.leadTag || 'POT')}</span>
            <span class="text-[10px] px-2 py-0.5 rounded border ${channelBadgeClass(inq.channel)}">${esc(inq.channel || 'WhatsApp')}</span>
            <span class="text-[10px] px-2 py-0.5 rounded border ${businessBadgeClass(inq.businessType)}">${esc(inq.businessType || 'Compra')}</span>
            <span class="text-[11px] text-[#98989d]">${esc(formatSpanishDate(inq.date))}</span>
          </div>
          <h3 class="text-base font-bold text-white mt-1 truncate">${esc(inq.name || 'Cliente')} — ${esc(getInquiryTitle(inq))}</h3>
        </div>
        <div class="flex items-center gap-2 flex-wrap">
          <button id="btnInqSheetSave" type="button" class="cu-btn-primary px-3 py-1.5 text-xs font-semibold">Guardar cambios</button>
          <button id="btnInqSheetDelete" type="button" class="cu-btn-danger px-2.5 py-1.5 text-xs font-semibold">Eliminar</button>
        </div>
      </div>

      <div class="p-5 space-y-5">
        <form id="formInqSheetEdit" class="space-y-4">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-[10px] font-semibold uppercase tracking-wider text-[#98989d] mb-1">Nombre del cliente *</label>
              <input id="inqfName" type="text" list="dlClients" required value="${esc(inq.name || '')}" class="cu-input w-full px-3 py-1.5 text-xs" />
            </div>
            <div>
              <label class="block text-[10px] font-semibold uppercase tracking-wider text-[#98989d] mb-1">Título de la búsqueda</label>
              <input id="inqfTitle" type="text" value="${esc(inq.searchTitle || '')}" placeholder="Ej. Depto 2 dorm. Centro c/ cochera" class="cu-input w-full px-3 py-1.5 text-xs" />
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label class="block text-[10px] font-semibold uppercase tracking-wider text-[#98989d] mb-1">Fecha</label>
              <input id="inqfDate" type="date" value="${esc(inq.date || '')}" class="cu-input w-full px-2.5 py-1.5 text-xs" />
            </div>
            <div>
              <label class="block text-[10px] font-semibold uppercase tracking-wider text-[#98989d] mb-1">Medio</label>
              <select id="inqfChannel" class="cu-input w-full px-2.5 py-1.5 text-xs">
                ${['WhatsApp', 'Facebook Marketplace', 'Llamada', 'Sitio Web Propio', 'Cartel', 'Instagram', 'Referido'].map(ch =>
                  `<option value="${esc(ch)}" ${inq.channel === ch ? 'selected' : ''}>${esc(ch)}</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="block text-[10px] font-semibold uppercase tracking-wider text-[#98989d] mb-1">Teléfono</label>
              <input id="inqfPhone" type="text" value="${esc(inq.phone || '')}" class="cu-input w-full px-2.5 py-1.5 text-xs font-mono-code" />
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-5 gap-3">
            <div>
              <label class="block text-[10px] font-semibold uppercase tracking-wider text-[#98989d] mb-1">Negocio</label>
              <select id="inqfBusinessType" class="cu-input w-full px-2 py-1.5 text-xs">
                ${['Compra', 'Alquiler', 'Alquiler Temporario', 'Tasación / Venta', 'Inversión'].map(bt =>
                  `<option value="${esc(bt)}" ${(inq.businessType || 'Compra') === bt ? 'selected' : ''}>${esc(bt)}</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="block text-[10px] font-semibold uppercase tracking-wider text-[#98989d] mb-1">Tag</label>
              <select id="inqfTag" class="cu-input w-full px-2 py-1.5 text-xs">
                ${['POT', 'C', 'BDD'].map(tg => `<option value="${esc(tg)}" ${(inq.leadTag || 'POT') === tg ? 'selected' : ''}>${esc(tg)}</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="block text-[10px] font-semibold uppercase tracking-wider text-[#98989d] mb-1">Fidelización</label>
              <select id="inqfLoyalty" class="cu-input w-full px-2 py-1.5 text-xs">
                ${['En Proceso', 'Sí', 'Sin Respuesta', 'No'].map(lo => `<option value="${esc(lo)}" ${(inq.loyaltyStatus || 'En Proceso') === lo ? 'selected' : ''}>${esc(lo)}</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="block text-[10px] font-semibold uppercase tracking-wider text-[#98989d] mb-1">Moneda</label>
              <select id="inqfCurrency" class="cu-input w-full px-2 py-1.5 text-xs">
                <option value="USD" ${(inq.currency || 'USD') === 'USD' ? 'selected' : ''}>USD</option>
                <option value="ARS" ${inq.currency === 'ARS' ? 'selected' : ''}>ARS</option>
              </select>
            </div>
            <div>
              <label class="block text-[10px] font-semibold uppercase tracking-wider text-[#98989d] mb-1">Presupuesto máx.</label>
              <input id="inqfBudget" type="number" min="0" value="${esc(inq.budget || '')}" class="cu-input w-full px-2.5 py-1.5 text-xs font-mono-code" />
            </div>
          </div>

          <div>
            <label class="block text-[10px] font-semibold uppercase tracking-wider text-[#98989d] mb-1">Propiedades consultadas</label>
            <div class="flex items-center gap-2 mb-1.5">
              <input id="inqfPropCode" type="text" list="dlProperties" placeholder="Agregar código (RAIZ-...)" class="cu-input flex-1 px-2.5 py-1.5 text-xs font-mono-code" />
              <button id="btnInqfAddProp" type="button" class="cu-btn-secondary px-3 py-1.5 text-xs font-semibold shrink-0">+ Agregar propiedad</button>
            </div>
            <div class="flex flex-wrap gap-1.5">${propChipsHtml}</div>
          </div>

          <div>
            <label class="block text-[10px] font-semibold uppercase tracking-wider text-[#98989d] mb-1">Criterios de búsqueda y notas de seguimiento</label>
            <textarea id="inqfNotes" rows="3" class="cu-input w-full px-3 py-2 text-xs leading-relaxed">${esc(inq.notes || '')}</textarea>
          </div>
        </form>

        <!-- Bloque Relacional 1: Clientes vinculados (multi-cliente con + Vincular cliente) -->
        <div class="pt-3 border-t border-white/10 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h4 class="text-xs font-semibold uppercase tracking-wider text-[#98989d]">Clientes vinculados (${linkedClients.length})</h4>
            <div class="flex items-center gap-1.5">
              <select id="inqfAddClientSelect" class="cu-input px-2.5 py-1 text-[11px] min-w-[190px]">${clientOptions}</select>
              <button id="btnInqfLinkClient" type="button" class="cu-btn-secondary px-2.5 py-1 text-[11px] font-semibold shrink-0">+ Vincular cliente</button>
            </div>
          </div>
          <div class="flex flex-wrap gap-2">${clientsHtml}</div>
        </div>

        <!-- Bloque Relacional 2: Notas relacionadas -->
        <div class="pt-3 border-t border-white/10 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <h4 class="text-xs font-semibold uppercase tracking-wider text-[#98989d]">Notas relacionadas (${linkedNotes.length})</h4>
            <button id="btnInqSheetAddNote2" type="button" class="text-[11px] text-[#d8b4fe] hover:underline font-medium">+ Crear nota desde esta consulta</button>
          </div>
          <div class="space-y-1.5">${notesHtml}</div>
        </div>

        <!-- Bloque Relacional 3: Coincidencias con la cartera -->
        <div class="pt-3 border-t border-white/10 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <h4 class="text-xs font-semibold uppercase tracking-wider text-[#98989d]">Coincidencias con la cartera (${matches.length})</h4>
            ${dismissedCount ? `<button id="btnInqRestoreMatches" type="button" class="text-[11px] text-[#64d2ff] hover:underline">Restaurar ${dismissedCount} quitada(s)</button>` : ''}
          </div>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-2">${matchesHtml}</div>
        </div>
      </div>
    `;

    const saveCurrentInquiry = () => {
      const app = getApp();
      inq.name = (paneEl.querySelector('#inqfName')?.value || '').trim() || inq.name;
      inq.searchTitle = (paneEl.querySelector('#inqfTitle')?.value || '').trim();
      inq.date = paneEl.querySelector('#inqfDate')?.value || inq.date;
      inq.channel = paneEl.querySelector('#inqfChannel')?.value || inq.channel;
      inq.phone = (paneEl.querySelector('#inqfPhone')?.value || '').trim();
      inq.businessType = paneEl.querySelector('#inqfBusinessType')?.value || 'Compra';
      inq.leadTag = paneEl.querySelector('#inqfTag')?.value || 'POT';
      inq.loyaltyStatus = paneEl.querySelector('#inqfLoyalty')?.value || 'En Proceso';
      const pendingProp = (paneEl.querySelector('#inqfPropCode')?.value || '').trim().toUpperCase();
      if (pendingProp) {
        const list = getInquiryPropCodes(inq);
        if (!list.includes(pendingProp)) list.push(pendingProp);
        inq.propertyCodes = list;
        inq.propertyCode = list[0] || '';
      }
      inq.currency = paneEl.querySelector('#inqfCurrency')?.value || 'USD';
      inq.budget = Number(paneEl.querySelector('#inqfBudget')?.value || 0) || 0;
      inq.notes = (paneEl.querySelector('#inqfNotes')?.value || '').trim();
      if (app) {
        app.markDirty?.();
        app.renderAll?.();
        app.toast?.('Seguimiento actualizado.', 'ok');
      }
      renderWorkspace();
    };

    paneEl.querySelector('#btnInqSheetSave')?.addEventListener('click', saveCurrentInquiry);
    paneEl.querySelector('#formInqSheetEdit')?.addEventListener('submit', (e) => { e.preventDefault(); saveCurrentInquiry(); });

    // Agregar / quitar múltiples propiedades consultadas
    paneEl.querySelector('#btnInqfAddProp')?.addEventListener('click', () => {
      const inp = paneEl.querySelector('#inqfPropCode');
      const code = (inp?.value || '').trim().toUpperCase();
      if (!code) return;
      const list = getInquiryPropCodes(inq);
      if (!list.includes(code)) list.push(code);
      inq.propertyCodes = list;
      inq.propertyCode = list[0] || '';
      if (inp) inp.value = '';
      const app = getApp();
      app?.markDirty?.();
      app?.renderAll?.();
      renderWorkspace();
    });
    paneEl.querySelectorAll('[data-inq-rm-prop]').forEach(btn => {
      btn.addEventListener('click', () => {
        const code = String(btn.dataset.inqRmProp || '').toUpperCase();
        const list = getInquiryPropCodes(inq).filter(c => c !== code);
        inq.propertyCodes = list;
        inq.propertyCode = list[0] || '';
        const app = getApp();
        app?.markDirty?.();
        app?.renderAll?.();
        renderWorkspace();
      });
    });

    // Vincular / desvincular múltiples clientes
    paneEl.querySelector('#btnInqfLinkClient')?.addEventListener('click', () => {
      const sel = paneEl.querySelector('#inqfAddClientSelect');
      const cid = String(sel?.value || '').trim();
      if (!cid) return;
      inq.linkedClientIds = Array.isArray(inq.linkedClientIds) ? inq.linkedClientIds.map(String) : (inq.clientId ? [String(inq.clientId)] : []);
      if (!inq.linkedClientIds.includes(cid)) inq.linkedClientIds.push(cid);
      if (!inq.clientId) inq.clientId = cid;
      const app = getApp();
      app?.markDirty?.();
      app?.renderAll?.();
      renderWorkspace();
    });
    paneEl.querySelectorAll('[data-inq-unlink-cl]').forEach(btn => {
      btn.addEventListener('click', () => {
        const cid = String(btn.dataset.inqUnlinkCl || '');
        inq.linkedClientIds = (Array.isArray(inq.linkedClientIds) ? inq.linkedClientIds.map(String) : []).filter(x => x !== cid);
        if (String(inq.clientId || '') === cid) inq.clientId = inq.linkedClientIds[0] || '';
        const app = getApp();
        app?.markDirty?.();
        app?.renderAll?.();
        renderWorkspace();
      });
    });

    const triggerNote = () => {
      if (window.HadronNotes && typeof window.HadronNotes.openOrCreateEntityNote === 'function') {
        window.HadronNotes.openOrCreateEntityNote('inquiry', inq.id);
      }
    };
    paneEl.querySelector('#btnInqSheetAddNote2')?.addEventListener('click', triggerNote);

    paneEl.querySelector('#btnInqSheetDelete')?.addEventListener('click', async () => {
      const app = getApp();
      const ok = window.HadronConfirm
        ? await window.HadronConfirm('Eliminar consulta', `¿Eliminar el seguimiento de "${inq.name || 'este lead'}"?`, 'Sí, eliminar', true)
        : false;
      if (!ok) return;
      st.inquiries = (st.inquiries || []).filter(x => String(x.id) !== String(inq.id));
      closeInquiryTab(inq.id);
      if (app) {
        app.markDirty?.();
        app.renderAll?.();
        app.toast?.('Consulta eliminada.', 'ok');
      }
    });

    paneEl.querySelectorAll('[data-inq-open-cl]').forEach(btn => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.inqOpenCl;
        document.querySelector('[data-crm-tab="clientes"]')?.click();
        window.HadronClientsWorkspace?.openClientTab?.(cid, true);
      });
    });

    paneEl.querySelectorAll('[data-inq-jump-note]').forEach(btn => {
      btn.addEventListener('click', () => {
        const nid = btn.dataset.inqJumpNote;
        if (typeof window.switchMainTab === 'function') window.switchMainTab('notas');
        else document.querySelector('[data-main-tab="notas"]')?.click();
        window.HadronNotes?.jumpToNote?.(nid);
      });
    });

    paneEl.querySelectorAll('[data-inq-open-prop]').forEach(btn => {
      btn.addEventListener('click', () => {
        const pid = btn.dataset.inqOpenProp;
        if (typeof window.switchMainTab === 'function') window.switchMainTab('propiedades');
        else document.querySelector('[data-main-tab="propiedades"]')?.click();
        window.HadronPropTabs?.open?.(pid, { switchToSplit: true });
      });
    });

    paneEl.querySelectorAll('[data-inq-dismiss-match]').forEach(btn => {
      btn.addEventListener('click', () => {
        const pid = String(btn.dataset.inqDismissMatch || '');
        if (!pid) return;
        inq.dismissedMatches = Array.isArray(inq.dismissedMatches) ? inq.dismissedMatches : [];
        if (!inq.dismissedMatches.includes(pid)) inq.dismissedMatches.push(pid);
        const app = getApp();
        app?.markDirty?.();
        app?.renderCrm?.();
        renderWorkspace();
      });
    });

    paneEl.querySelector('#btnInqRestoreMatches')?.addEventListener('click', () => {
      inq.dismissedMatches = [];
      const app = getApp();
      app?.markDirty?.();
      app?.renderCrm?.();
      renderWorkspace();
    });
  }

  function renderWorkspace() {
    if (viewMode !== 'cards') return;
    renderTabsBar();
    renderCards();
    renderInspector();
  }

  function init() {
    document.querySelectorAll('[data-inq-view-mode]').forEach(btn => {
      btn.addEventListener('click', () => setViewMode(btn.dataset.inqViewMode));
    });
    document.getElementById('searchInquiries')?.addEventListener('input', () => {
      if (viewMode === 'cards') renderCards();
    });
    document.getElementById('searchInquiriesCards')?.addEventListener('input', () => {
      if (viewMode === 'cards') renderCards();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 200));
  } else {
    setTimeout(init, 200);
  }

  window.HadronInquiriesWorkspace = {
    setViewMode,
    openInquiryTab,
    closeInquiryTab,
    renderWorkspace,
    getMatches,
    getInquiryTitle,
    getViewMode: () => viewMode
  };
})();
