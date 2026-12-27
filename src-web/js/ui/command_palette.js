/**
 * src-web/js/hadron_command_palette.js
 * HADRON v1.3.0-nightly.10 — Paleta de Comandos y Búsqueda Global (Ctrl+K / Cmd+K)
 * Integra HadronContextSearch (BM25 + sinónimos) sobre Propiedades, Clientes, Consultas,
 * Notas, Tareas/Eventos y Acciones Rápidas sin perder el flujo de trabajo.
 */
(function () {
  'use strict';

  let isOpen = false;
  let results = [];
  let selectedIdx = 0;

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getAppState() {
    return window.HadronApp && window.HadronApp.state ? window.HadronApp.state : null;
  }

  function getQuickActions() {
    return [
      {
        group: 'Acciones rápidas',
        icon: '➕',
        title: 'Nueva Propiedad',
        sub: 'Abrir formulario de carga manual de propiedad',
        keywords: 'crear nueva propiedad inmueble casa depto alta',
        run: () => {
          window.HadronApp?.switchMainTab('propiedades');
          document.getElementById('btnOpenNewProp')?.click();
        }
      },
      {
        group: 'Acciones rápidas',
        icon: '👤',
        title: 'Nuevo Cliente (CRM)',
        sub: 'Ir a CRM → Clientes para registrar un cliente',
        keywords: 'crear nuevo cliente contacto propietario comprador',
        run: () => {
          document.querySelector('[data-main-tab="crm"]')?.click();
          document.querySelector('[data-crm-tab="clientes"]')?.click();
          setTimeout(() => {
            const btn = document.getElementById('btnOpenModalAddClient');
            if (btn) btn.click();
            setTimeout(() => document.getElementById('clName')?.focus(), 60);
          }, 80);
        }
      },
      {
        group: 'Acciones rápidas',
        icon: '🔎',
        title: 'Nueva Consulta / Búsqueda',
        sub: 'Abrir el creador flotante de nueva consulta',
        keywords: 'crear nueva consulta busqueda pedido demanda',
        run: () => {
          document.querySelector('[data-main-tab="crm"]')?.click();
          document.querySelector('[data-crm-tab="consultas"]')?.click();
          setTimeout(() => {
            const btn = document.getElementById('btnOpenModalAddInquiry');
            if (btn) {
              btn.click();
            } else {
              document.getElementById('inqTitle')?.focus();
            }
          }, 80);
        }
      },
      {
        group: 'Acciones rápidas',
        icon: '📝',
        title: 'Nueva Nota Markdown',
        sub: 'Crear una nueva nota en la categoría activa',
        keywords: 'crear nueva nota apunte markdown escribir',
        run: () => {
          window.HadronApp?.switchMainTab('notas');
          setTimeout(() => document.getElementById('btnNoteNew')?.click(), 90);
        }
      },
      {
        group: 'Acciones rápidas',
        icon: '✅',
        title: 'Nueva Tarea o Evento',
        sub: 'Abrir el modal para agendar tarea o visita',
        keywords: 'crear nueva tarea evento visita agenda recordatorio',
        run: () => document.getElementById('btnOpenNewTaskModal')?.click()
      },
      {
        group: 'Acciones rápidas',
        icon: '💾',
        title: 'Guardar cambios ahora',
        sub: 'Persistir inmediatamente en base de datos local',
        keywords: 'guardar save persistir base de datos',
        run: () => document.getElementById('btnSaveNow')?.click()
      },
      {
        group: 'Navegación',
        icon: '🏢',
        title: 'Ir a Propiedades',
        sub: 'Catálogo, ficha, mapa SIG y seguimiento',
        keywords: 'ir propiedades catalogo listado',
        run: () => window.HadronApp?.switchMainTab('propiedades')
      },
      {
        group: 'Navegación',
        icon: '📅',
        title: 'Ir a Calendario',
        sub: 'Agenda mensual de visitas, vencimientos y tareas',
        keywords: 'ir calendario agenda fechas mes',
        run: () => window.HadronApp?.switchMainTab('calendario')
      },
      {
        group: 'Navegación',
        icon: '🤝',
        title: 'Ir a CRM',
        sub: 'Clientes, consultas, agenda comercial y speech',
        keywords: 'ir crm clientes consultas',
        run: () => window.HadronApp?.switchMainTab('crm')
      },
      {
        group: 'Navegación',
        icon: '📓',
        title: 'Ir a Notas',
        sub: 'Notas Markdown con vínculos bidireccionales',
        keywords: 'ir notas markdown conocimiento',
        run: () => window.HadronApp?.switchMainTab('notas')
      },
      {
        group: 'Navegación',
        icon: '📂',
        title: 'Ir a Archivos y Exportaciones',
        sub: 'Importar archivos, scrapers y exportaciones Excel/PDF',
        keywords: 'ir archivos exportaciones importar subir',
        run: () => window.HadronApp?.switchMainTab('archivos')
      },
      {
        group: 'HUD y Sistema',
        icon: '◫',
        title: 'Mostrar / Ocultar Panel Lateral (Proyecto y Tareas)',
        sub: 'Alternar la columna derecha en la vista actual',
        keywords: 'panel lateral columna derecha tareas proyecto ocultar mostrar',
        run: () => document.getElementById('btnToggleRightRail')?.click()
      },
      {
        group: 'HUD y Sistema',
        icon: '⚙️',
        title: 'Abrir Opciones y Respaldos',
        sub: 'Preferencias diarias, matrícula PDF, temas y backups',
        keywords: 'opciones configuracion ajustes temas backups respaldos',
        run: () => document.getElementById('btnOpenOptions')?.click()
      }
    ];
  }

  function buildResults(query) {
    const q = String(query || '').trim();
    const qLow = q.toLowerCase();
    const state = getAppState();
    const cs = window.HadronContextSearch;
    const actions = getQuickActions();

    if (!q) {
      const recent = [];
      if (state && Array.isArray(state.properties)) {
        state.properties.slice(0, 4).forEach((p) => {
          recent.push({
            group: 'Propiedades recientes',
            icon: '🏠',
            title: `${p.code || 'SIN-COD'} · ${p.address || p.title || 'Sin dirección'}`,
            sub: `${p.propertyType || ''} · ${p.operationType || ''} · ${p.location || ''}`.replace(/^ · | · $/g, ''),
            run: () => {
              if (window.HadronV5 && window.HadronV5.jumpToPropertyByCode) {
                window.HadronV5.jumpToPropertyByCode(p.code || p.id);
              } else {
                state.selectedId = p.id;
                state.viewMode = 'split';
                window.HadronApp?.switchMainTab('propiedades');
                window.HadronApp?.renderAll();
              }
            }
          });
        });
      }
      return [...actions.slice(0, 6), ...recent];
    }

    const out = [];

    // 1. Acciones rápidas
    const matchedActions = actions.filter((a) =>
      a.title.toLowerCase().includes(qLow) ||
      a.sub.toLowerCase().includes(qLow) ||
      a.keywords.toLowerCase().includes(qLow)
    );
    matchedActions.slice(0, 4).forEach((a) => out.push(a));

    // 2. Propiedades (con soporte Geo-Espacial por km/barrios)
    if (state && Array.isArray(state.properties) && state.properties.length) {
      let propPool = state.properties;
      const geoIntent = window.HadronGeoSearch ? window.HadronGeoSearch.parseGeoQuery(q) : null;
      let textQ = q;
      if (geoIntent && window.HadronGeoSearch) {
        const gRes = window.HadronGeoSearch.filterByRadius(propPool, geoIntent, () => {
          const inp = document.getElementById('cmdPaletteInput');
          if (inp && isOpen) inp.dispatchEvent(new Event('input'));
        });
        if (gRes) {
          propPool = gRes.properties;
          textQ = geoIntent.residual || '';
        }
      }
      const normText = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const propRichBlob = (p) => {
        const trk = p.tracking || {};
        const aptoTag = /apto\s*cr[eé]dito|cr[eé]dito\s*hipotecario|apto\s*banco/i.test(
          `${p.features || ''} ${p.description || ''} ${p.services || ''} ${p.postText || ''} ${p.valuationNotes || ''} ${p.mpNotes || ''}`
        ) ? 'apto credito hipotecario banco' : '';
        return normText([
          p.code, p.address, p.betweenStreets, p.neighborhood, p.location,
          p.type, p.propertyType, p.operationType, p.price, p.mpNumericPrice,
          p.surfaces, p.features, p.services, p.description, p.valuationNotes,
          p.title, p.mpTitle, p.postText, p.mpStatus, p.ownerName,
          trk.owner, trk.marketStatus, aptoTag
        ].filter(Boolean).join(' '));
      };
      const tokens = normText(textQ).split(/\s+/).filter((t) => t.length >= 2);
      const tokenMatches = (blob) => tokens.length > 0 && tokens.every((tk) => blob.includes(tk));

      let propMatches = [];
      if (!textQ && geoIntent) {
        propMatches = propPool.slice(0, 8);
      } else {
        const seenIds = new Set();
        if (cs && cs.search) {
          const bm = cs.search(propPool, textQ, [
            { get: (p) => p.code || '', weight: 4.0 },
            { get: (p) => p.address || '', weight: 3.5 },
            { get: (p) => p.neighborhood || '', weight: 3.0 },
            { get: (p) => p.location || '', weight: 2.6 },
            { get: (p) => `${p.type || ''} ${p.propertyType || ''}`, weight: 2.4 },
            { get: (p) => `${p.price || ''} ${p.mpNumericPrice || ''}`, weight: 2.4 },
            { get: (p) => `${p.features || ''} ${p.services || ''} ${p.surfaces || ''}`, weight: 2.6 },
            { get: (p) => `${p.description || ''} ${p.postText || ''} ${p.valuationNotes || ''}`, weight: 2.0 },
            { get: (p) => p.operationType || '', weight: 1.8 },
            { get: (p) => `${p.ownerName || ''} ${(p.tracking && p.tracking.owner) || ''}`, weight: 2.0 },
            { get: (p) => `${p.title || ''} ${p.mpTitle || ''}`, weight: 1.8 }
          ], { limit: 8 });
          bm.forEach((p) => { if (!seenIds.has(p.id)) { seenIds.add(p.id); propMatches.push(p); } });
        }
        propPool.forEach((p) => {
          if (propMatches.length >= 10 || seenIds.has(p.id)) return;
          if (tokenMatches(propRichBlob(p))) {
            seenIds.add(p.id);
            propMatches.push(p);
          }
        });
      }
      propMatches.forEach((p) => {
        const distBadge = (geoIntent && Number.isFinite(p._geoDistKm)) ? `📍 ${p._geoDistKm} km de ${p._geoAnchorLabel}` : '';
        const isApto = /apto\s*cr[eé]dito|cr[eé]dito\s*hipotecario|apto\s*banco/i.test(
          `${p.features || ''} ${p.description || ''} ${p.postText || ''}`
        );
        const aptoBadge = isApto ? '🏦 Apto crédito' : '';
        out.push({
          group: geoIntent ? `Propiedades (≤ ${geoIntent.radiusKm} km de ${geoIntent.place})` : 'Propiedades (Cartera Local)',
          icon: '🏠',
          title: `${p.code || 'PROP'} · ${p.address || p.title || 'Sin dirección'}`,
          sub: [distBadge, aptoBadge, p.type || p.propertyType, p.operationType, p.neighborhood || p.location, p.price].filter(Boolean).join(' · '),
          run: () => {
            if (window.HadronV5 && window.HadronV5.jumpToPropertyByCode) {
              window.HadronV5.jumpToPropertyByCode(p.code || p.id);
            } else {
              state.selectedId = p.id;
              state.viewMode = 'split';
              window.HadronApp?.switchMainTab('propiedades');
              window.HadronApp?.renderAll();
            }
          }
        });
      });
    }

    const normQ = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const qTokens = normQ(q).split(/\s+/).filter((t) => t.length >= 2);
    const matchAllTokens = (blob) => qTokens.length > 0 && qTokens.every((tk) => blob.includes(tk));

    // 3. Clientes (motor unificado con roles, notas, teléfono, email y etiquetas)
    if (state && Array.isArray(state.clients) && state.clients.length) {
      const seenCl = new Set();
      const clMatches = [];
      if (cs && cs.search) {
        cs.search(state.clients, q, [
          { get: (c) => c.name || '', weight: 4.0 },
          { get: (c) => c.phone || '', weight: 2.8 },
          { get: (c) => c.email || '', weight: 2.2 },
          { get: (c) => `${c.type || ''} ${c.role || ''} ${(Array.isArray(c.roles) ? c.roles.join(' ') : '')}`, weight: 2.2 },
          { get: (c) => `${c.notes || ''} ${c.address || ''} ${c.rating || ''}`, weight: 1.6 }
        ], { limit: 6 }).forEach((c) => { if (!seenCl.has(c.id)) { seenCl.add(c.id); clMatches.push(c); } });
      }
      state.clients.forEach((c) => {
        if (clMatches.length >= 6 || seenCl.has(c.id)) return;
        const blob = normQ(`${c.name || ''} ${c.phone || ''} ${c.email || ''} ${c.type || ''} ${c.role || ''} ${(Array.isArray(c.roles) ? c.roles.join(' ') : '')} ${c.notes || ''} ${c.address || ''}`);
        if (matchAllTokens(blob)) { seenCl.add(c.id); clMatches.push(c); }
      });
      clMatches.forEach((c) => {
        const rolesTxt = Array.isArray(c.roles) && c.roles.length ? c.roles.join(', ') : (c.type || c.role);
        out.push({
          group: 'Clientes (CRM)',
          icon: '👤',
          title: c.name || 'Cliente sin nombre',
          sub: [rolesTxt, c.phone, c.email].filter(Boolean).join(' · ') || 'Cliente CRM',
          run: () => {
            if (window.HadronV65 && window.HadronV65.openClientEditor) {
              window.HadronV65.openClientEditor(c.id);
            } else {
              window.HadronApp?.switchMainTab('crm');
            }
          }
        });
      });
    }

    // 4. Consultas / Búsquedas (con zonas, presupuestos, tipología y requisitos)
    if (state && Array.isArray(state.inquiries) && state.inquiries.length) {
      const seenInq = new Set();
      const inqMatches = [];
      if (cs && cs.search) {
        cs.search(state.inquiries, q, [
          { get: (i) => i.title || '', weight: 3.5 },
          { get: (i) => i.clientName || '', weight: 3.2 },
          { get: (i) => `${i.zone || ''} ${i.neighborhood || ''}`, weight: 2.8 },
          { get: (i) => `${i.propertyType || ''} ${i.operationType || ''}`, weight: 2.4 },
          { get: (i) => `${i.budget || ''} ${i.maxPrice || ''}`, weight: 2.2 },
          { get: (i) => `${i.notes || ''} ${i.requirements || ''} ${i.status || ''}`, weight: 2.0 }
        ], { limit: 6 }).forEach((i) => { if (!seenInq.has(i.id)) { seenInq.add(i.id); inqMatches.push(i); } });
      }
      state.inquiries.forEach((inq) => {
        if (inqMatches.length >= 6 || seenInq.has(inq.id)) return;
        const blob = normQ(`${inq.title || ''} ${inq.clientName || ''} ${inq.zone || ''} ${inq.neighborhood || ''} ${inq.propertyType || ''} ${inq.operationType || ''} ${inq.budget || ''} ${inq.maxPrice || ''} ${inq.notes || ''} ${inq.requirements || ''} ${inq.status || ''}`);
        if (matchAllTokens(blob)) { seenInq.add(inq.id); inqMatches.push(inq); }
      });
      inqMatches.forEach((inq) => {
        out.push({
          group: 'Consultas y Búsquedas',
          icon: '🔎',
          title: inq.title || inq.clientName || 'Consulta',
          sub: [inq.clientName, inq.operationType, inq.propertyType, inq.zone].filter(Boolean).join(' · '),
          run: () => {
            if (window.HadronV5 && window.HadronV5.openInquiryModal) {
              window.HadronV5.openInquiryModal(inq.id);
            } else {
              document.querySelector('[data-main-tab="crm"]')?.click();
              document.querySelector('[data-crm-tab="consultas"]')?.click();
            }
          }
        });
      });
    }

    // 5. Notas Markdown
    const notesList = window.HadronNotes && Array.isArray(window.HadronNotes.notes) ? window.HadronNotes.notes : [];
    if (notesList.length) {
      const noteMatches = notesList.filter((n) =>
        `${n.title || ''} ${n.category || ''} ${n.body || ''}`.toLowerCase().includes(qLow)
      ).slice(0, 5);
      noteMatches.forEach((n) => {
        out.push({
          group: 'Notas',
          icon: '📝',
          title: n.title || n.filename || 'Nota',
          sub: `Categoría: ${n.category || 'General'}`,
          run: () => {
            if (window.HadronNotes && window.HadronNotes.jumpToNote) {
              window.HadronNotes.jumpToNote(n.id);
            } else {
              window.HadronApp?.switchMainTab('notas');
            }
          }
        });
      });
    }

    // 6. Tareas y Eventos
    if (state && Array.isArray(state.tasks) && state.tasks.length) {
      const taskMatches = state.tasks.filter((t) =>
        `${t.title || ''} ${t.notes || ''} ${t.dueDate || ''}`.toLowerCase().includes(qLow)
      ).slice(0, 4);
      taskMatches.forEach((t) => {
        out.push({
          group: 'Tareas y Eventos',
          icon: t.done ? '☑️' : '📌',
          title: t.title || 'Tarea',
          sub: [t.dueDate, t.dueTime, t.done ? 'Completada' : 'Pendiente'].filter(Boolean).join(' · '),
          run: () => {
            if (window.HadronV7Tasks && window.HadronV7Tasks.openTaskEditor) {
              window.HadronV7Tasks.openTaskEditor(t.id);
            } else if (window.HadronV65 && window.HadronV65.openTaskEditor) {
              window.HadronV65.openTaskEditor(t.id);
            }
          }
        });
      });
    }

    return out.slice(0, 18);
  }

  function updateActiveRow(shouldScroll) {
    const listEl = document.getElementById('cmdPaletteResults');
    if (!listEl) return;
    const btns = listEl.querySelectorAll('[data-cmd-idx]');
    btns.forEach((btn) => {
      const idx = Number(btn.dataset.cmdIdx);
      const isActive = idx === selectedIdx;
      btn.classList.toggle('bg-[#0a84ff]/25', isActive);
      btn.classList.toggle('text-white', isActive);
      btn.classList.toggle('border-[#0a84ff]/40', isActive);
      btn.classList.toggle('text-[#e5e5ea]', !isActive);
      btn.classList.toggle('border-transparent', !isActive);
      const enterHint = btn.querySelector('.cmd-enter-hint');
      if (enterHint) enterHint.classList.toggle('hidden', !isActive);
      if (isActive && shouldScroll && btn.scrollIntoView) {
        btn.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  function render() {
    const listEl = document.getElementById('cmdPaletteResults');
    if (!listEl) return;
    if (!results.length) {
      listEl.innerHTML = `<div class="px-4 py-8 text-center text-xs text-[#8e8e93]">No se encontraron coincidencias para tu búsqueda.</div>`;
      return;
    }
    if (selectedIdx < 0 || selectedIdx >= results.length) selectedIdx = 0;
    let lastGroup = '';
    const html = [];
    results.forEach((item, idx) => {
      if (item.group !== lastGroup) {
        lastGroup = item.group;
        html.push(`<div class="px-3 pt-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#8e8e93]">${esc(item.group)}</div>`);
      }
      const isActive = idx === selectedIdx;
      const activeCls = isActive
        ? 'bg-[#0a84ff]/25 text-white border-[#0a84ff]/40'
        : 'text-[#e5e5ea] border-transparent hover:bg-white/[0.06]';
      html.push(`
        <button type="button" data-cmd-idx="${idx}" class="w-full text-left px-3 py-2 rounded-xl border flex items-center justify-between gap-3 transition ${activeCls}">
          <div class="flex items-center gap-2.5 min-w-0 pointer-events-none">
            <span class="text-sm shrink-0">${item.icon}</span>
            <div class="min-w-0">
              <div class="text-xs font-medium truncate">${esc(item.title)}</div>
              ${item.sub ? `<div class="text-[10.5px] text-[#98989d] truncate">${esc(item.sub)}</div>` : ''}
            </div>
          </div>
          <span class="cmd-enter-hint text-[10px] font-mono-code text-[#64d2ff] shrink-0 pointer-events-none ${isActive ? '' : 'hidden'}">↵</span>
        </button>
      `);
    });
    listEl.innerHTML = html.join('');
    updateActiveRow(false);
  }

  function executeItem(idx) {
    const item = results[idx];
    if (!item) return;
    closePalette();
    try {
      item.run();
    } catch (e) {
      console.error('[HadronCommandPalette] Error ejecutando acción:', e);
    }
  }

  function openPalette() {
    const modal = document.getElementById('hadronCommandPalette');
    const inp = document.getElementById('cmdPaletteInput');
    if (!modal || !inp) return;
    isOpen = true;
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    inp.value = '';
    selectedIdx = 0;
    results = buildResults('');
    render();
    requestAnimationFrame(() => {
      inp.focus();
      setTimeout(() => { if (isOpen) inp.focus(); }, 30);
    });
  }

  function closePalette() {
    const modal = document.getElementById('hadronCommandPalette');
    if (!modal) return;
    isOpen = false;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  function init() {
    const modal = document.getElementById('hadronCommandPalette');
    const inp = document.getElementById('cmdPaletteInput');
    const listEl = document.getElementById('cmdPaletteResults');
    const openBtn = document.getElementById('btnOpenCommandPalette');
    const closeBtn = document.getElementById('btnCloseCommandPalette');
    if (!modal || !inp) return;

    openBtn?.addEventListener('click', openPalette);
    closeBtn?.addEventListener('click', closePalette);

    // Clic en el fondo oscuro cierra; clic dentro del panel mantiene el foco en el buscador
    modal.addEventListener('mousedown', (e) => {
      if (e.target === modal) {
        closePalette();
        return;
      }
      if (e.target !== inp && !e.target.closest('#btnCloseCommandPalette') && !e.target.closest('[data-cmd-idx]')) {
        setTimeout(() => { if (isOpen) inp.focus(); }, 0);
      }
    });

    // Delegación única sobre resultados: sin destruir DOM al pasar el mouse y ejecución fiable en mousedown
    if (listEl) {
      listEl.addEventListener('mousemove', (e) => {
        const btn = e.target && e.target.closest ? e.target.closest('[data-cmd-idx]') : null;
        if (!btn) return;
        const idx = Number(btn.dataset.cmdIdx);
        if (!Number.isNaN(idx) && idx !== selectedIdx) {
          selectedIdx = idx;
          updateActiveRow(false);
        }
      });
      listEl.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        const btn = e.target && e.target.closest ? e.target.closest('[data-cmd-idx]') : null;
        if (!btn) return;
        e.preventDefault();
        e.stopPropagation();
        const idx = Number(btn.dataset.cmdIdx);
        if (!Number.isNaN(idx)) executeItem(idx);
      });
    }

    let ftsReqSeq = 0;
    inp.addEventListener('input', () => {
      selectedIdx = 0;
      const qVal = inp.value;
      results = buildResults(qVal);
      render();
      const trimmed = String(qVal || '').trim();
      if (trimmed.length >= 2) {
        const seq = ++ftsReqSeq;
        searchFtsBackend(trimmed, null, 12).then((ftsRows) => {
          if (!isOpen || seq !== ftsReqSeq || !Array.isArray(ftsRows) || !ftsRows.length) return;
          const merged = mergeFtsIntoResults(results, ftsRows);
          if (merged.length !== results.length) {
            results = merged;
            if (selectedIdx >= results.length) selectedIdx = 0;
            render();
          }
        }).catch(() => {});
      }
    });

    // Captura global de teclado mientras la paleta esté abierta: nunca deja de responder aunque se pierda el foco del input
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') {
        e.preventDefault();
        e.stopPropagation();
        if (isOpen) closePalette();
        else openPalette();
        return;
      }
      if (!isOpen) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closePalette();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        if (results.length) {
          selectedIdx = (selectedIdx + 1) % results.length;
          updateActiveRow(true);
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        if (results.length) {
          selectedIdx = (selectedIdx - 1 + results.length) % results.length;
          updateActiveRow(true);
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        executeItem(selectedIdx);
      } else if (
        document.activeElement !== inp &&
        !e.ctrlKey && !e.metaKey && !e.altKey &&
        e.key && e.key.length === 1
      ) {
        inp.focus();
      }
    }, true);
  }

  async function searchFtsBackend(query, scope, limit) {
    try {
      const res = await fetch('/api/search/fts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: String(query || '').trim(),
          scope: scope || null,
          limit: limit || 24
        })
      });
      if (!res || !res.ok) return [];
      const data = await res.json();
      return Array.isArray(data && data.results) ? data.results : [];
    } catch (_) {
      return [];
    }
  }

  function mergeFtsIntoResults(current, ftsRows) {
    const out = current.slice();
    const seen = new Set(out.map((r) => `${r.group}|${r.title}`.toLowerCase()));
    const state = getAppState();
    for (const row of ftsRows) {
      if (out.length >= 22) break;
      const et = String(row.entity_type || '');
      const eid = String(row.entity_id || '');
      if (et === 'property') {
        const p = state && Array.isArray(state.properties)
          ? state.properties.find((x) => x.code === eid || x.id === eid)
          : null;
        const title = p ? `${p.code || ''} · ${p.title || p.address || 'Propiedad'}` : (row.title || eid);
        const key = `Propiedades|${title}`.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          group: 'Propiedades',
          icon: '🏠',
          title,
          sub: row.snippet || row.subtitle || 'Coincidencia en ficha',
          run: () => {
            window.HadronApp?.switchMainTab('propiedades');
            if (p && window.HadronApp?.selectProperty) window.HadronApp.selectProperty(p.id);
          }
        });
      } else if (et === 'client') {
        const title = row.title || 'Cliente';
        const key = `Clientes|${title}`.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          group: 'Clientes',
          icon: '👤',
          title,
          sub: row.snippet || row.subtitle || 'Cliente CRM',
          run: () => {
            document.querySelector('[data-main-tab="crm"]')?.click();
            document.querySelector('[data-crm-tab="clientes"]')?.click();
          }
        });
      } else if (et === 'note') {
        const title = row.title || eid || 'Nota';
        const key = `Notas|${title}`.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          group: 'Notas',
          icon: '📝',
          title,
          sub: row.snippet || row.subtitle || 'Nota Markdown',
          run: () => {
            const notesList = window.HadronNotes && Array.isArray(window.HadronNotes.notes) ? window.HadronNotes.notes : [];
            const found = notesList.find((n) => n.filename === eid || n.title === title);
            if (found && window.HadronNotes && window.HadronNotes.jumpToNote) {
              window.HadronNotes.jumpToNote(found.id);
            } else {
              window.HadronApp?.switchMainTab('notas');
            }
          }
        });
      }
    }
    return out;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.HadronSearchFTS = searchFtsBackend;
  window.HadronCommandPalette = { open: openPalette, close: closePalette, searchFTS: searchFtsBackend };
})();
