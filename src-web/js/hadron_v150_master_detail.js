/**
 * src-web/js/hadron_v150_master_detail.js
 * HADRON v1.5.0-nightly.3 (Sprint 3) — Flujo Master → Detail Mobile y Tarjetas Táctiles 1-Toque
 *
 * Responsabilidades (solo activas cuando html[data-viewport="mobile"]):
 *  1. Flujo Master → Detail pantalla completa con barra fija "← Volver" en:
 *     - Propiedades (.hadron-prop-inspector)
 *     - Clientes (#clientsWorkspaceSplit > section)
 *     - Consultas (#inquiriesWorkspaceSplit > section)
 *  2. Acciones táctiles 1-toque (WhatsApp y Llamar) tanto en la barra superior de la ficha
 *     como directamente en las tarjetas de Clientes y Consultas (sin depender de :hover ni Ctrl+W).
 *  3. Soporte nativo del gesto/botón Atrás de Android (History API popstate) para volver
 *     de la ficha a la lista en lugar de cerrar la app.
 */
(function () {
  'use strict';

  const DETAIL_CLASSES = [
    'mobile-prop-detail-open',
    'mobile-client-detail-open',
    'mobile-inquiry-detail-open'
  ];

  let activeDetailKind = null; // 'prop' | 'client' | 'inquiry' | null
  let isHandlingPopState = false;
  let pendingReturnView = null; // { kind: 'client'|'inquiry', mode: 'table' }

  function isMobileViewport() {
    return document.documentElement.getAttribute('data-viewport') === 'mobile';
  }

  // =========================================================================
  // 1. UTILIDADES DE CONTACTO 1-TOQUE (WHATSAPP Y LLAMAR)
  // =========================================================================
  function normalizePhoneDigits(raw) {
    return String(raw || '').replace(/\D+/g, '');
  }

  function normalizeWhatsAppDigits(raw) {
    let digits = normalizePhoneDigits(raw);
    if (!digits) return '';
    // Quitar 0 inicial local (ej. 0341... -> 341...)
    if (digits.startsWith('0')) digits = digits.replace(/^0+/, '');
    // Números argentinos de 10 dígitos sin código país -> anteponer 549
    if (digits.length === 10) {
      digits = '549' + digits;
    } else if (digits.length === 11 && digits.startsWith('15')) {
      digits = '549' + digits.slice(2);
    }
    return digits;
  }

  async function openWhatsApp(rawPhone, prefillText) {
    const digits = normalizeWhatsAppDigits(rawPhone);
    if (!digits) return;
    const qs = prefillText ? `?text=${encodeURIComponent(prefillText)}` : '';
    const url = `https://wa.me/${digits}${qs}`;
    try {
      if (window.__TAURI__ && window.__TAURI__.core && typeof window.__TAURI__.core.invoke === 'function') {
        await window.__TAURI__.core.invoke('cmd_open_url', { url });
        return;
      }
    } catch (_) {
      // Fallback estándar
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  async function openPhoneCall(rawPhone) {
    const digits = normalizePhoneDigits(rawPhone);
    if (!digits) return;
    const url = `tel:${digits}`;
    try {
      if (window.__TAURI__ && window.__TAURI__.core && typeof window.__TAURI__.core.invoke === 'function') {
        await window.__TAURI__.core.invoke('cmd_open_url', { url });
        return;
      }
    } catch (_) {
      // Fallback directo
    }
    window.location.href = url;
  }

  function buildQuickButtonsHtml(phone, labelCompact) {
    const digits = normalizePhoneDigits(phone);
    if (!digits || digits.length < 6) return '';
    const safePhone = String(phone).replace(/"/g, '&quot;');
    const waLabel = labelCompact ? '' : '<span>WhatsApp</span>';
    const callLabel = labelCompact ? '' : '<span>Llamar</span>';
    return `
      <span role="button" tabindex="0" class="hm-quick-btn hm-quick-btn-wa" data-hm-wa="${safePhone}" title="Enviar WhatsApp" aria-label="Enviar WhatsApp">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path>
        </svg>
        ${waLabel}
      </span>
      <span role="button" tabindex="0" class="hm-quick-btn hm-quick-btn-call" data-hm-call="${safePhone}" title="Llamar por teléfono" aria-label="Llamar por teléfono">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path>
        </svg>
        ${callLabel}
      </span>
    `;
  }

  // =========================================================================
  // 2. INYECCIÓN DE BARRAS SUPERIORES "← VOLVER" EN CLIENTES, CONSULTAS Y PROPIEDADES
  // =========================================================================
  function createBackBarElement(id, defaultTitle, onBack) {
    const bar = document.createElement('div');
    bar.id = id;
    bar.innerHTML = `
      <button type="button" class="hm-detail-back-btn" data-hm-back-trigger="1" aria-label="Volver al listado">
        <span>← Volver</span>
      </button>
      <span class="hm-detail-bar-title" data-hm-bar-title="1">${defaultTitle}</span>
      <div class="hm-detail-bar-actions" data-hm-bar-actions="1"></div>
    `;
    bar.querySelector('[data-hm-back-trigger]').addEventListener('click', onBack);
    return bar;
  }

  function ensureDetailBackBars() {
    // A. Clientes
    const clSection = document.querySelector('#clientsWorkspaceSplit > section');
    if (clSection && !document.getElementById('mobileClientBackBar')) {
      const bar = createBackBarElement('mobileClientBackBar', 'Ficha de Cliente', () => closeDetail());
      clSection.insertBefore(bar, clSection.firstChild);
    }

    // B. Consultas
    const inqSection = document.querySelector('#inquiriesWorkspaceSplit > section');
    if (inqSection && !document.getElementById('mobileInquiryBackBar')) {
      const bar = createBackBarElement('mobileInquiryBackBar', 'Detalle de Consulta', () => closeDetail());
      inqSection.insertBefore(bar, inqSection.firstChild);
    }

    // C. Propiedades (modernizar la barra heredada de v1.1.0 para unificar diseño)
    const propBackBar = document.getElementById('mobilePropBackBar');
    if (propBackBar && !propBackBar.dataset.v150Upgraded) {
      propBackBar.dataset.v150Upgraded = '1';
      propBackBar.innerHTML = `
        <button id="mobilePropBackBtn" type="button" class="hm-detail-back-btn" aria-label="Volver a Cartera">
          <span>← Volver</span>
        </button>
        <span class="hm-detail-bar-title" data-hm-bar-title="1">Ficha de Propiedad</span>
        <div class="hm-detail-bar-actions" data-hm-bar-actions="1"></div>
      `;
      document.getElementById('mobilePropBackBtn').addEventListener('click', () => closeDetail());
    }
  }

  function updateBackBarMeta(kind, title, phone) {
    const barId = kind === 'client'
      ? 'mobileClientBackBar'
      : (kind === 'inquiry' ? 'mobileInquiryBackBar' : 'mobilePropBackBar');
    const bar = document.getElementById(barId);
    if (!bar) return;
    const titleEl = bar.querySelector('[data-hm-bar-title]');
    const actionsEl = bar.querySelector('[data-hm-bar-actions]');
    if (titleEl && title) titleEl.textContent = title;
    if (actionsEl) {
      actionsEl.innerHTML = phone ? buildQuickButtonsHtml(phone, true) : '';
    }
  }

  // =========================================================================
  // 3. CONTROLADOR DE APERTURA / CIERRE MASTER -> DETAIL + BOTÓN ATRÁS ANDROID
  // =========================================================================
  function openDetail(kind, meta) {
    if (!isMobileViewport()) return;
    ensureDetailBackBars();

    DETAIL_CLASSES.forEach((cls) => document.body.classList.remove(cls));
    const targetClass = kind === 'client'
      ? 'mobile-client-detail-open'
      : (kind === 'inquiry' ? 'mobile-inquiry-detail-open' : 'mobile-prop-detail-open');

    document.body.classList.add(targetClass);
    activeDetailKind = kind;

    if (meta) {
      updateBackBarMeta(kind, meta.title, meta.phone);
    }

    // Scroll al inicio del panel detalle
    const panel = kind === 'client'
      ? document.querySelector('#clientsWorkspaceSplit > section')
      : (kind === 'inquiry'
        ? document.querySelector('#inquiriesWorkspaceSplit > section')
        : document.querySelector('.hadron-prop-inspector'));
    if (panel) panel.scrollTop = 0;

    // Registrar estado en History para que el botón/gesto Atrás de Android cierre el detalle
    if (!isHandlingPopState) {
      try {
        if (!window.history.state || window.history.state.hadronMobileDetail !== kind) {
          window.history.pushState({ hadronMobileDetail: kind }, '');
        }
      } catch (_) {}
    }
  }

  function closeDetail(fromPopState) {
    const wasOpen = activeDetailKind !== null || DETAIL_CLASSES.some((c) => document.body.classList.contains(c));
    DETAIL_CLASSES.forEach((cls) => document.body.classList.remove(cls));
    activeDetailKind = null;

    // Si la ficha se abrió desde Base de Datos, restaurar la vista Base de Datos limpiamente
    if (pendingReturnView) {
      const ret = pendingReturnView;
      pendingReturnView = null;
      if (ret.kind === 'client' && ret.mode === 'table' && window.HadronClientsWorkspace?.setViewMode) {
        window.HadronClientsWorkspace.setViewMode('table');
      } else if (ret.kind === 'inquiry' && ret.mode === 'table' && window.HadronInquiriesWorkspace?.setViewMode) {
        window.HadronInquiriesWorkspace.setViewMode('table');
      }
    }
    if (window.HadronMobileShell?.syncChrome) {
      setTimeout(() => window.HadronMobileShell.syncChrome(), 25);
    }

    // Sincronizar historial si el usuario tocó el botón visual "← Volver"
    if (wasOpen && !fromPopState && window.history.state && window.history.state.hadronMobileDetail) {
      try {
        window.history.back();
      } catch (_) {}
    }
  }

  // =========================================================================
  // 4. DECORACIÓN DE TARJETAS CON ACCIONES RÁPIDAS 1-TOQUE (WHATSAPP / LLAMAR)
  // =========================================================================
  function findClientById(id) {
    const list = (window.state && Array.isArray(window.state.clients)) ? window.state.clients : [];
    return list.find((c) => String(c.id) === String(id)) || null;
  }

  function findInquiryById(id) {
    const list = (window.state && Array.isArray(window.state.inquiries)) ? window.state.inquiries : [];
    return list.find((q) => String(q.id) === String(id)) || null;
  }

  function decorateClientsCards() {
    if (!isMobileViewport()) return;
    const listEl = document.getElementById('clientsCardList');
    if (!listEl) return;
    listEl.querySelectorAll('button[data-cl-card]').forEach((btn) => {
      if (btn.querySelector('.hm-card-quick-actions')) return;
      const cl = findClientById(btn.getAttribute('data-cl-card'));
      if (!cl || !normalizePhoneDigits(cl.phone)) return;
      const bar = document.createElement('div');
      bar.className = 'hm-card-quick-actions';
      bar.innerHTML = buildQuickButtonsHtml(cl.phone, false);
      btn.appendChild(bar);
    });
  }

  function decorateInquiriesCards() {
    if (!isMobileViewport()) return;
    const listEl = document.getElementById('inquiriesCardList');
    if (!listEl) return;
    listEl.querySelectorAll('button[data-inq-card]').forEach((btn) => {
      if (btn.querySelector('.hm-card-quick-actions')) return;
      const inq = findInquiryById(btn.getAttribute('data-inq-card'));
      if (!inq) return;
      let phone = inq.phone || '';
      if (!normalizePhoneDigits(phone) && inq.name) {
        const list = (window.state && Array.isArray(window.state.clients)) ? window.state.clients : [];
        const matchCl = list.find((c) => String(c.name || '').trim().toLowerCase() === String(inq.name || '').trim().toLowerCase());
        if (matchCl && matchCl.phone) phone = matchCl.phone;
      }
      if (!normalizePhoneDigits(phone)) return;
      const bar = document.createElement('div');
      bar.className = 'hm-card-quick-actions';
      bar.innerHTML = buildQuickButtonsHtml(phone, false);
      btn.appendChild(bar);
    });
  }

  // =========================================================================
  // 5. ENLACE CON WORKSPACES DE PROPIEDADES, CLIENTES Y CONSULTAS
  // =========================================================================
  function wireWorkspaces() {
    // A. Envolver openClientTab para que abrir un cliente (desde tarjeta, tabla o link) abra el detalle móvil sin bloque negro
    if (window.HadronClientsWorkspace && typeof window.HadronClientsWorkspace.openClientTab === 'function' && !window.HadronClientsWorkspace.__hmWrapped) {
      const origOpenClient = window.HadronClientsWorkspace.openClientTab;
      window.HadronClientsWorkspace.__hmWrapped = true;
      window.HadronClientsWorkspace.openClientTab = function (clientId, switchToCards) {
        const wasTable = isMobileViewport() && !document.getElementById('clientsTableWrap')?.classList.contains('hidden');
        if (wasTable) pendingReturnView = { kind: 'client', mode: 'table' };
        const forceCards = isMobileViewport() ? true : switchToCards;
        const res = origOpenClient.call(this, clientId, forceCards);
        if (isMobileViewport()) {
          const cl = findClientById(clientId);
          openDetail('client', {
            title: (cl && cl.name) ? cl.name : 'Ficha de Cliente',
            phone: cl ? cl.phone : ''
          });
          if (window.HadronMobileShell?.syncChrome) setTimeout(() => window.HadronMobileShell.syncChrome(), 25);
        }
        return res;
      };
    }

    // B. Envolver openInquiryTab para que abrir una consulta abra el detalle móvil sin bloque negro
    if (window.HadronInquiriesWorkspace && typeof window.HadronInquiriesWorkspace.openInquiryTab === 'function' && !window.HadronInquiriesWorkspace.__hmWrapped) {
      const origOpenInq = window.HadronInquiriesWorkspace.openInquiryTab;
      window.HadronInquiriesWorkspace.__hmWrapped = true;
      window.HadronInquiriesWorkspace.openInquiryTab = function (inqId, switchToCards) {
        const wasTable = isMobileViewport() && !document.getElementById('inquiriesTableWrap')?.classList.contains('hidden');
        if (wasTable) pendingReturnView = { kind: 'inquiry', mode: 'table' };
        const forceCards = isMobileViewport() ? true : switchToCards;
        const res = origOpenInq.call(this, inqId, forceCards);
        if (isMobileViewport()) {
          const inq = findInquiryById(inqId);
          openDetail('inquiry', {
            title: (inq && (inq.searchTitle || inq.name)) ? (inq.searchTitle || inq.name) : 'Detalle de Consulta',
            phone: inq ? inq.phone : ''
          });
          if (window.HadronMobileShell?.syncChrome) setTimeout(() => window.HadronMobileShell.syncChrome(), 25);
        }
        return res;
      };
    }

    // B2. Envolver HadronPropTabs.open para que interconexiones (desde Clientes/Consultas/Ctrl+K) abran la ficha en móvil
    if (window.HadronPropTabs && typeof window.HadronPropTabs.open === 'function' && !window.HadronPropTabs.__hmWrapped) {
      const origOpenProp = window.HadronPropTabs.open;
      window.HadronPropTabs.__hmWrapped = true;
      window.HadronPropTabs.open = function (propId, opts) {
        const res = origOpenProp.apply(this, arguments);
        if (isMobileViewport()) {
          setTimeout(() => {
            const list = (window.state && Array.isArray(window.state.properties)) ? window.state.properties : [];
            const prop = list.find((p) => String(p.id) === String(propId));
            const label = (prop && (prop.code || prop.address || prop.title)) || 'Ficha de Propiedad';
            openDetail('prop', { title: String(label).trim(), phone: '' });
            if (window.HadronMobileShell?.syncChrome) window.HadronMobileShell.syncChrome();
          }, 40);
        }
        return res;
      };
    }

    // C. Delegación global para botones táctiles WhatsApp / Llamar (evita abrir la ficha al tocar la acción rápida)
    document.addEventListener('click', (ev) => {
      const waBtn = ev.target && ev.target.closest ? ev.target.closest('[data-hm-wa]') : null;
      if (waBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        openWhatsApp(waBtn.getAttribute('data-hm-wa'));
        return;
      }
      const callBtn = ev.target && ev.target.closest ? ev.target.closest('[data-hm-call]') : null;
      if (callBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        openPhoneCall(callBtn.getAttribute('data-hm-call'));
      }
    }, true);

    // D. Actualizar título dinámico al tocar una propiedad en Cartera Local
    const propList = document.getElementById('propertyList');
    if (propList && !propList.dataset.hmV150Wired) {
      propList.dataset.hmV150Wired = '1';
      propList.addEventListener('click', (ev) => {
        if (!isMobileViewport()) return;
        const cardBtn = ev.target && ev.target.closest ? ev.target.closest('button') : null;
        if (!cardBtn || !propList.contains(cardBtn)) return;
        setTimeout(() => {
          const codeEl = document.getElementById('fCode') || document.getElementById('inspectorCode');
          const titleEl = document.getElementById('fTitle') || document.getElementById('inspectorTitle');
          const label = (codeEl && (codeEl.value || codeEl.textContent))
            || (titleEl && (titleEl.value || titleEl.textContent))
            || 'Ficha de Propiedad';
          openDetail('prop', { title: String(label).trim(), phone: '' });
        }, 30);
      }, true);
    }

    // E. Observadores ligeros para inyectar botones WhatsApp / Llamar al re-renderizar listas
    const clList = document.getElementById('clientsCardList');
    if (clList && typeof MutationObserver !== 'undefined') {
      new MutationObserver(() => decorateClientsCards()).observe(clList, { childList: true });
    }
    const inqList = document.getElementById('inquiriesCardList');
    if (inqList && typeof MutationObserver !== 'undefined') {
      new MutationObserver(() => decorateInquiriesCards()).observe(inqList, { childList: true });
    }

    // F. Soporte botón/gesto Atrás de Android (popstate)
    window.addEventListener('popstate', () => {
      if (!isMobileViewport()) return;
      isHandlingPopState = true;
      try {
        const sheet = document.getElementById('hadronMobileBottomSheet');
        if (sheet && sheet.classList.contains('open') && window.HadronMobileShell) {
          window.HadronMobileShell.closeSheet();
        } else if (activeDetailKind || DETAIL_CLASSES.some((c) => document.body.classList.contains(c))) {
          closeDetail(true);
        }
      } finally {
        isHandlingPopState = false;
      }
    });

    // G. Limpiar estados al cambiar entre desktop y mobile
    document.addEventListener('hadron:viewport-change', (ev) => {
      const vp = ev && ev.detail ? ev.detail.viewport : 'desktop';
      if (vp === 'mobile') {
        ensureDetailBackBars();
        decorateClientsCards();
        decorateInquiriesCards();
      } else {
        closeDetail(true);
      }
    });
  }

  function initMasterDetail() {
    ensureDetailBackBars();
    wireWorkspaces();
    decorateClientsCards();
    decorateInquiriesCards();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initMasterDetail);
  } else {
    initMasterDetail();
  }

  window.HadronMobileMasterDetail = {
    openDetail,
    closeDetail,
    openWhatsApp,
    openPhoneCall,
    decorateAll: () => {
      decorateClientsCards();
      decorateInquiriesCards();
    }
  };
})();
