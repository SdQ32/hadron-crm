/**
 * src-web/js/hadron_v150_mobile_shell.js
 * HADRON v1.5.0-nightly.1 (Sprint 1) — Motor de Viewport y Navegación Mobile
 *
 * Responsabilidades:
 *  1. Detección automática de plataforma y viewport:
 *     - html[data-platform="android|ios|desktop"]
 *     - html[data-viewport="mobile|desktop"] (< 1024px)
 *     - Sincronización limpia con body.hadron-mobile
 *  2. Compact Top App Bar (píldora interactiva Sección · Sub-vista).
 *  3. Fixed Bottom Tab Bar (5 destinos principales en zona del pulgar, >= 48px).
 *  4. Tactile Bottom Sheet (Uber / Airbnb) con swipe-down para sub-vistas:
 *     - Propiedades: Fichas | Base de Datos | + Nueva Propiedad
 *     - CRM: Clientes (Fichas / Base) | Consultas (Fichas / Base) | Agenda Semanal | Ventas | Speech
 *  5. Delegación 100% compatible con los handlers existentes de escritorio (cero duplicación de lógica).
 */
(function () {
  'use strict';

  const MOBILE_BREAKPOINT = 1023;
  const mqMobile = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT}px)`);

  let currentSheetType = null;

  // =========================================================================
  // 1. PLATFORM & VIEWPORT ENGINE
  // =========================================================================
  function detectPlatform() {
    const ua = navigator.userAgent || '';
    if (/Android/i.test(ua)) return 'android';
    if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
    return 'desktop';
  }

  function detectViewport(platform) {
    const isNarrow = mqMobile.matches || window.innerWidth <= MOBILE_BREAKPOINT;
    if (isNarrow) return 'mobile';
    // Teléfonos Android en horizontal angosto (< 1024) ya entran por isNarrow;
    // tablets grandes o pantallas >= 1024 usan layout desktop completo.
    return 'desktop';
  }

  function probeSafeAreaInsets() {
    let probe = document.getElementById('hadronSafeAreaProbe');
    if (!probe && document.body) {
      probe = document.createElement('div');
      probe.id = 'hadronSafeAreaProbe';
      probe.setAttribute('aria-hidden', 'true');
      probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);';
      document.body.appendChild(probe);
    }
    if (!probe) return { top: 0, bottom: 0 };
    const cs = window.getComputedStyle(probe);
    return {
      top: parseFloat(cs.paddingTop) || 0,
      bottom: parseFloat(cs.paddingBottom) || 0
    };
  }

  function updateViewportMetrics(platform, viewport) {
    const root = document.documentElement;
    const vv = window.visualViewport;
    const vw = Math.round((vv && vv.width) ? vv.width : window.innerWidth);
    const vh = Math.round((vv && vv.height) ? vv.height : window.innerHeight);
    const orientation = vw > vh ? 'landscape' : 'portrait';
    let screenClass = 'desktop';
    if (viewport === 'mobile') {
      if (vw <= 360) screenClass = 'compact';
      else if (vw <= 430) screenClass = 'normal';
      else if (vw <= 767) screenClass = 'large';
      else screenClass = 'tablet';
    }

    const safe = probeSafeAreaInsets();
    const safeTop = (platform === 'android' && viewport === 'mobile' && safe.top < 4) ? 28 : Math.round(safe.top);
    const safeBottom = Math.round(safe.bottom);

    const headerEl = document.querySelector('header.cu-glass');
    const bottomNavEl = document.getElementById('hadronMobileBottomNav');
    const headerH = headerEl ? Math.round(headerEl.getBoundingClientRect().height) : 56;
    const bottomNavH = (viewport === 'mobile' && bottomNavEl && window.getComputedStyle(bottomNavEl).display !== 'none')
      ? Math.round(bottomNavEl.getBoundingClientRect().height)
      : 0;
    const usableH = Math.max(240, vh - headerH - bottomNavH);

    root.setAttribute('data-screen-class', screenClass);
    root.setAttribute('data-orientation', orientation);
    root.style.setProperty('--hadron-vw', `${vw}px`);
    root.style.setProperty('--hadron-vh', `${vh}px`);
    root.style.setProperty('--hadron-safe-top', `${safeTop}px`);
    root.style.setProperty('--hadron-safe-bottom', `${safeBottom}px`);
    root.style.setProperty('--hadron-header-h', `${headerH}px`);
    root.style.setProperty('--hadron-bottom-nav-h', `${bottomNavH}px`);
    root.style.setProperty('--hadron-usable-h', `${usableH}px`);
  }

  function syncViewportAttributes() {
    const root = document.documentElement;
    const platform = detectPlatform();
    const viewport = detectViewport(platform);
    const prevViewport = root.getAttribute('data-viewport');

    root.setAttribute('data-platform', platform);
    root.setAttribute('data-viewport', viewport);

    if (viewport === 'mobile') {
      document.body.classList.add('hadron-mobile');
    } else {
      document.body.classList.remove('hadron-mobile', 'mobile-prop-detail-open', 'mobile-client-detail-open', 'mobile-inquiry-detail-open', 'mobile-note-detail-open', 'mobile-tasks-sheet-open');
      closeBottomSheet();
    }

    updateViewportMetrics(platform, viewport);

    if (prevViewport !== viewport) {
      document.dispatchEvent(new CustomEvent('hadron:viewport-change', {
        detail: { platform, viewport }
      }));
    }
    syncMobileChromeState();
  }

  // =========================================================================
  // 2. ESTADO ACTUAL DE NAVEGACIÓN (SINGLE SOURCE OF TRUTH DESDE EL DOM)
  // =========================================================================
  function getActiveMainTab() {
    const btn = document.querySelector('.main-tab-btn.active');
    return btn ? (btn.getAttribute('data-main-tab') || 'propiedades') : 'propiedades';
  }

  function getActivePropView() {
    const btn = document.querySelector('.view-mode-btn.active');
    return btn ? (btn.getAttribute('data-view-mode') || 'split') : 'split';
  }

  function getActiveCrmTab() {
    const btn = document.querySelector('.crm-tab-btn.active');
    return btn ? (btn.getAttribute('data-crm-tab') || 'clientes') : 'clientes';
  }

  function getActiveClientsView() {
    if (window.HadronClientsWorkspace && typeof window.HadronClientsWorkspace.getViewMode === 'function') {
      return window.HadronClientsWorkspace.getViewMode() || 'table';
    }
    return 'table';
  }

  function getActiveInquiriesView() {
    if (window.HadronInquiriesWorkspace && typeof window.HadronInquiriesWorkspace.getViewMode === 'function') {
      return window.HadronInquiriesWorkspace.getViewMode() || 'table';
    }
    return 'table';
  }

  // =========================================================================
  // 3. ACCIONES DE NAVEGACIÓN (DELEGAN EN LOS HANDLERS EXISTENTES)
  // =========================================================================
  function navigateToMainTab(tabKey) {
    document.body.classList.remove('mobile-prop-detail-open', 'mobile-client-detail-open', 'mobile-inquiry-detail-open', 'mobile-tasks-sheet-open');
    const targetBtn = document.querySelector(`.main-tab-btn[data-main-tab="${tabKey}"]`);
    if (targetBtn) targetBtn.click();
    setTimeout(syncMobileChromeState, 20);
  }

  function navigateToPropView(viewMode) {
    navigateToMainTab('propiedades');
    const modeBtn = document.querySelector(`.view-mode-btn[data-view-mode="${viewMode}"]`);
    if (modeBtn) modeBtn.click();
    setTimeout(syncMobileChromeState, 30);
  }

  function navigateToCrmSection(crmTabKey, subViewMode) {
    navigateToMainTab('crm');
    const crmBtn = document.querySelector(`.crm-tab-btn[data-crm-tab="${crmTabKey}"]`);
    if (crmBtn) crmBtn.click();

    if (crmTabKey === 'clientes' && subViewMode && window.HadronClientsWorkspace && typeof window.HadronClientsWorkspace.setViewMode === 'function') {
      window.HadronClientsWorkspace.setViewMode(subViewMode);
    } else if (crmTabKey === 'consultas' && subViewMode && window.HadronInquiriesWorkspace && typeof window.HadronInquiriesWorkspace.setViewMode === 'function') {
      window.HadronInquiriesWorkspace.setViewMode(subViewMode);
    }
    setTimeout(syncMobileChromeState, 40);
  }

  // =========================================================================
  // 4. INYECCIÓN DEL COMPACT TOP PILL, BOTTOM TAB BAR Y BOTTOM SHEET
  // =========================================================================
  function injectMobileShellChrome() {
    // A. Píldora interactiva en el header (entre la marca y los botones Buscar/Opciones)
    const headerRow = document.querySelector('header.cu-glass > div');
    const brandNode = document.getElementById('brandStatusTooltip');
    if (headerRow && brandNode && !document.getElementById('hadronMobileTopPill')) {
      const pill = document.createElement('button');
      pill.id = 'hadronMobileTopPill';
      pill.type = 'button';
      pill.setAttribute('aria-label', 'Cambiar sub-vista actual');
      pill.innerHTML = `
        <span class="hm-pill-section" id="hmPillSection">Propiedades</span>
        <span class="hm-pill-sep" id="hmPillSep">·</span>
        <span class="hm-pill-sub" id="hmPillSub">Fichas</span>
        <span class="hm-pill-caret" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="6 9 12 15 18 9"></polyline>
          </svg>
        </span>
      `;
      brandNode.insertAdjacentElement('afterend', pill);
      pill.addEventListener('click', () => {
        const activeTab = getActiveMainTab();
        if (activeTab === 'propiedades') openBottomSheet('propiedades');
        else if (activeTab === 'crm') openBottomSheet('crm');
        else if (activeTab === 'archivos' && typeof window._hadronSwitchArchivosSubtab === 'function') {
          const syncVisible = !document.getElementById('archivosSyncPane')?.classList.contains('hidden');
          window._hadronSwitchArchivosSubtab(syncVisible ? 'files' : 'sync');
        }
        else if (activeTab === 'notas' && window.HadronMobileWorkspace) {
          if (document.body.classList.contains('mobile-note-detail-open')) {
            window.HadronMobileWorkspace.closeNoteDetail(false);
          } else {
            window.HadronMobileWorkspace.openNoteDetail();
          }
          setTimeout(syncMobileChromeState, 30);
        }
      });
    }

    // B. Bottom Tab Bar fija (5 destinos principales en zona del pulgar)
    if (!document.getElementById('hadronMobileBottomNav')) {
      const nav = document.createElement('nav');
      nav.id = 'hadronMobileBottomNav';
      nav.setAttribute('aria-label', 'Navegación principal móvil');
      nav.innerHTML = `
        <button type="button" class="hm-tab-btn active" data-mobile-tab="propiedades" aria-label="Propiedades">
          <span class="hm-tab-subdot" aria-hidden="true"></span>
          <span class="hm-tab-pill">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"></path>
              <path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"></path>
              <path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"></path>
              <path d="M10 6h4"></path><path d="M10 10h4"></path><path d="M10 14h4"></path><path d="M10 18h4"></path>
            </svg>
          </span>
          <span class="hm-tab-label">Propiedades</span>
        </button>

        <button type="button" class="hm-tab-btn" data-mobile-tab="crm" aria-label="CRM">
          <span class="hm-tab-subdot" aria-hidden="true"></span>
          <span class="hm-tab-pill">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path>
              <circle cx="9" cy="7" r="4"></circle>
              <path d="M22 21v-2a4 4 0 0 0-3-3.87"></path>
              <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
            </svg>
          </span>
          <span class="hm-tab-label">CRM</span>
        </button>

        <button type="button" class="hm-tab-btn" data-mobile-tab="calendario" aria-label="Calendario">
          <span class="hm-tab-pill">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect width="18" height="18" x="3" y="4" rx="2" ry="2"></rect>
              <line x1="16" x2="16" y1="2" y2="6"></line>
              <line x1="8" x2="8" y1="2" y2="6"></line>
              <line x1="3" x2="21" y1="10" y2="10"></line>
            </svg>
          </span>
          <span class="hm-tab-label">Calendario</span>
        </button>

        <button type="button" class="hm-tab-btn" data-mobile-tab="notas" aria-label="Notas">
          <span class="hm-tab-pill">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"></path>
              <polyline points="14 2 14 8 20 8"></polyline>
              <line x1="16" x2="8" y1="13" y2="13"></line>
              <line x1="16" x2="8" y1="17" y2="17"></line>
            </svg>
          </span>
          <span class="hm-tab-label">Notas</span>
        </button>

        <button type="button" class="hm-tab-btn" data-mobile-tab="archivos" aria-label="Archivos y Exportaciones">
          <span class="hm-tab-pill">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"></path>
            </svg>
          </span>
          <span class="hm-tab-label">Archivos</span>
        </button>
      `;
      document.body.appendChild(nav);

      nav.querySelectorAll('[data-mobile-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tab = btn.getAttribute('data-mobile-tab');
          const current = getActiveMainTab();

          if (tab === 'propiedades') {
            if (current === 'propiedades') {
              openBottomSheet('propiedades');
            } else {
              closeBottomSheet();
              navigateToMainTab('propiedades');
            }
          } else if (tab === 'crm') {
            if (current !== 'crm') {
              navigateToMainTab('crm');
            }
            openBottomSheet('crm');
          } else {
            closeBottomSheet();
            navigateToMainTab(tab);
          }
        });
      });
    }

    // C. Bottom Sheet Táctil (Backdrop + Contenedor deslizante con swipe-down)
    if (!document.getElementById('hadronMobileSheetBackdrop')) {
      const backdrop = document.createElement('div');
      backdrop.id = 'hadronMobileSheetBackdrop';
      document.body.appendChild(backdrop);

      const sheet = document.createElement('div');
      sheet.id = 'hadronMobileBottomSheet';
      sheet.setAttribute('role', 'dialog');
      sheet.setAttribute('aria-modal', 'true');
      sheet.setAttribute('aria-hidden', 'true');
      sheet.innerHTML = `
        <div class="hm-sheet-handle-zone" id="hmSheetHandleZone" aria-label="Deslizá hacia abajo para cerrar">
          <div class="hm-sheet-handle"></div>
        </div>
        <div class="hm-sheet-header">
          <div>
            <div class="hm-sheet-title" id="hmSheetTitle">Opciones</div>
            <div class="hm-sheet-subtitle" id="hmSheetSubtitle">Seleccioná una vista</div>
          </div>
          <button type="button" class="hm-sheet-close" id="hmSheetCloseBtn" aria-label="Cerrar panel">✕</button>
        </div>
        <div class="hm-sheet-body" id="hmSheetBody"></div>
      `;
      document.body.appendChild(sheet);

      backdrop.addEventListener('click', closeBottomSheet);
      document.getElementById('hmSheetCloseBtn').addEventListener('click', closeBottomSheet);
      wireSheetSwipeToDismiss(sheet);
    }
  }

  // =========================================================================
  // 5. GESTOS TÁCTILES DE DESLIZAR PARA CERRAR EL BOTTOM SHEET (UBER STYLE)
  // =========================================================================
  function wireSheetSwipeToDismiss(sheet) {
    const handle = sheet.querySelector('#hmSheetHandleZone');
    const header = sheet.querySelector('.hm-sheet-header');
    let startY = 0;
    let deltaY = 0;
    let dragging = false;

    const onStart = (ev) => {
      if (!sheet.classList.contains('open') || !ev.touches || ev.touches.length !== 1) return;
      dragging = true;
      startY = ev.touches[0].clientY;
      deltaY = 0;
      sheet.classList.add('dragging');
    };

    const onMove = (ev) => {
      if (!dragging || !ev.touches || ev.touches.length !== 1) return;
      deltaY = Math.max(0, ev.touches[0].clientY - startY);
      if (deltaY > 0) {
        sheet.style.transform = `translateY(${deltaY}px)`;
      }
    };

    const onEnd = () => {
      if (!dragging) return;
      dragging = false;
      sheet.classList.remove('dragging');
      sheet.style.transform = '';
      if (deltaY > 85) {
        closeBottomSheet();
      }
    };

    [handle, header].forEach((zone) => {
      if (!zone) return;
      zone.addEventListener('touchstart', onStart, { passive: true });
      zone.addEventListener('touchmove', onMove, { passive: true });
      zone.addEventListener('touchend', onEnd, { passive: true });
      zone.addEventListener('touchcancel', onEnd, { passive: true });
    });
  }

  // =========================================================================
  // 6. CONTENIDO CONTEXTUAL DEL BOTTOM SHEET (PROPIEDADES Y CRM)
  // =========================================================================
  function renderPropiedadesSheet(bodyEl) {
    const viewMode = getActivePropView();
    const isSplit = viewMode !== 'table';
    bodyEl.innerHTML = `
      <div class="hm-sheet-group-label">Vista de cartera</div>
      <button type="button" class="hm-sheet-item ${isSplit ? 'active' : ''}" data-sheet-prop-view="split">
        <span class="hm-sheet-item-icon">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect width="18" height="18" x="3" y="3" rx="2"></rect><path d="M9 3v18"></path>
          </svg>
        </span>
        <span class="hm-sheet-item-text">
          <span class="hm-sheet-item-title">Fichas de Propiedades</span>
          <span class="hm-sheet-item-desc">Cartera local, galería, precios y texto comercial</span>
        </span>
        ${isSplit ? '<span class="hm-sheet-item-check">✓</span>' : ''}
      </button>

      <button type="button" class="hm-sheet-item ${!isSplit ? 'active' : ''}" data-sheet-prop-view="table">
        <span class="hm-sheet-item-icon">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 3v18"></path><rect width="18" height="18" x="3" y="3" rx="2"></rect><path d="M3 9h18"></path><path d="M3 15h18"></path>
          </svg>
        </span>
        <span class="hm-sheet-item-text">
          <span class="hm-sheet-item-title">Base de Datos</span>
          <span class="hm-sheet-item-desc">Tabla filtrable, selección por lote y Excel</span>
        </span>
        ${!isSplit ? '<span class="hm-sheet-item-check">✓</span>' : ''}
      </button>

      <div class="hm-sheet-group-label">Acción rápida</div>
      <button type="button" class="hm-sheet-item hm-sheet-cta" data-sheet-action="new-prop">
        <span class="hm-sheet-item-icon">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
            <line x1="12" x2="12" y1="5" y2="19"></line><line x1="5" x2="19" y1="12" y2="12"></line>
          </svg>
        </span>
        <span class="hm-sheet-item-text">
          <span class="hm-sheet-item-title">+ Nueva Propiedad</span>
          <span class="hm-sheet-item-desc">Cargar una propiedad manualmente en la cartera</span>
        </span>
      </button>
    `;

    bodyEl.querySelectorAll('[data-sheet-prop-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-sheet-prop-view');
        closeBottomSheet();
        navigateToPropView(mode);
      });
    });

    const newPropBtn = bodyEl.querySelector('[data-sheet-action="new-prop"]');
    if (newPropBtn) {
      newPropBtn.addEventListener('click', () => {
        closeBottomSheet();
        navigateToMainTab('propiedades');
        setTimeout(() => {
          const trigger = document.getElementById('btnOpenNewProp');
          if (trigger) trigger.click();
        }, 50);
      });
    }
  }

  function renderCrmSheet(bodyEl) {
    const activeMain = getActiveMainTab();
    const activeCrm = activeMain === 'crm' ? getActiveCrmTab() : '';
    const clView = getActiveClientsView();
    const inqView = getActiveInquiriesView();

    bodyEl.innerHTML = `
      <div class="hm-sheet-group-label">Clientes</div>
      <div class="hm-sheet-split-row">
        <button type="button" class="hm-sheet-item ${activeCrm === 'clientes' && clView === 'cards' ? 'active' : ''}" data-sheet-crm="clientes" data-sheet-subview="cards">
          <span class="hm-sheet-item-text">
            <span class="hm-sheet-item-title">👥 Fichas</span>
            <span class="hm-sheet-item-desc">Perfil y WhatsApp</span>
          </span>
          ${activeCrm === 'clientes' && clView === 'cards' ? '<span class="hm-sheet-item-check">✓</span>' : ''}
        </button>
        <button type="button" class="hm-sheet-item ${activeCrm === 'clientes' && clView !== 'cards' ? 'active' : ''}" data-sheet-crm="clientes" data-sheet-subview="table">
          <span class="hm-sheet-item-text">
            <span class="hm-sheet-item-title">📋 Base Clientes</span>
            <span class="hm-sheet-item-desc">Lista y Excel</span>
          </span>
          ${activeCrm === 'clientes' && clView !== 'cards' ? '<span class="hm-sheet-item-check">✓</span>' : ''}
        </button>
      </div>

      <div class="hm-sheet-group-label">Consultas y Búsquedas</div>
      <div class="hm-sheet-split-row">
        <button type="button" class="hm-sheet-item ${activeCrm === 'consultas' && inqView === 'cards' ? 'active' : ''}" data-sheet-crm="consultas" data-sheet-subview="cards">
          <span class="hm-sheet-item-text">
            <span class="hm-sheet-item-title">💬 Fichas</span>
            <span class="hm-sheet-item-desc">Cruces automáticos</span>
          </span>
          ${activeCrm === 'consultas' && inqView === 'cards' ? '<span class="hm-sheet-item-check">✓</span>' : ''}
        </button>
        <button type="button" class="hm-sheet-item ${activeCrm === 'consultas' && inqView !== 'cards' ? 'active' : ''}" data-sheet-crm="consultas" data-sheet-subview="table">
          <span class="hm-sheet-item-text">
            <span class="hm-sheet-item-title">📊 Base Consultas</span>
            <span class="hm-sheet-item-desc">Tabla y filtros</span>
          </span>
          ${activeCrm === 'consultas' && inqView !== 'cards' ? '<span class="hm-sheet-item-check">✓</span>' : ''}
        </button>
      </div>

      <div class="hm-sheet-group-label">Seguimiento comercial</div>
      <button type="button" class="hm-sheet-item ${activeCrm === 'agenda' ? 'active' : ''}" data-sheet-crm="agenda">
        <span class="hm-sheet-item-icon">📆</span>
        <span class="hm-sheet-item-text">
          <span class="hm-sheet-item-title">Agenda Semanal</span>
          <span class="hm-sheet-item-desc">Contactación, seguimientos y gráficos</span>
        </span>
        ${activeCrm === 'agenda' ? '<span class="hm-sheet-item-check">✓</span>' : ''}
      </button>

      <button type="button" class="hm-sheet-item ${activeCrm === 'vendido' ? 'active' : ''}" data-sheet-crm="vendido">
        <span class="hm-sheet-item-icon">🏆</span>
        <span class="hm-sheet-item-text">
          <span class="hm-sheet-item-title">Ventas y Cierres</span>
          <span class="hm-sheet-item-desc">Historial de operaciones cerradas</span>
        </span>
        ${activeCrm === 'vendido' ? '<span class="hm-sheet-item-check">✓</span>' : ''}
      </button>

      <button type="button" class="hm-sheet-item ${activeCrm === 'speech' ? 'active' : ''}" data-sheet-crm="speech">
        <span class="hm-sheet-item-icon">✉️</span>
        <span class="hm-sheet-item-text">
          <span class="hm-sheet-item-title">Speech y Mensajería</span>
          <span class="hm-sheet-item-desc">Plantillas rápidas de WhatsApp y correo</span>
        </span>
        ${activeCrm === 'speech' ? '<span class="hm-sheet-item-check">✓</span>' : ''}
      </button>
    `;

    bodyEl.querySelectorAll('[data-sheet-crm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const crmKey = btn.getAttribute('data-sheet-crm');
        const subView = btn.getAttribute('data-sheet-subview') || null;
        closeBottomSheet();
        navigateToCrmSection(crmKey, subView);
      });
    });
  }

  function openBottomSheet(type) {
    if (document.documentElement.getAttribute('data-viewport') !== 'mobile') return;
    const backdrop = document.getElementById('hadronMobileSheetBackdrop');
    const sheet = document.getElementById('hadronMobileBottomSheet');
    const titleEl = document.getElementById('hmSheetTitle');
    const subEl = document.getElementById('hmSheetSubtitle');
    const bodyEl = document.getElementById('hmSheetBody');
    if (!backdrop || !sheet || !bodyEl) return;

    currentSheetType = type;
    if (type === 'propiedades') {
      titleEl.textContent = 'Propiedades';
      subEl.textContent = 'Elegí cómo explorar tu cartera local';
      renderPropiedadesSheet(bodyEl);
    } else if (type === 'crm') {
      titleEl.textContent = 'CRM Inmobiliario';
      subEl.textContent = 'Saltá directo a cualquier módulo comercial';
      renderCrmSheet(bodyEl);
    } else {
      return;
    }

    backdrop.classList.add('open');
    sheet.classList.add('open');
    sheet.setAttribute('aria-hidden', 'false');
  }

  function closeBottomSheet() {
    currentSheetType = null;
    const backdrop = document.getElementById('hadronMobileSheetBackdrop');
    const sheet = document.getElementById('hadronMobileBottomSheet');
    if (backdrop) backdrop.classList.remove('open');
    if (sheet) {
      sheet.classList.remove('open', 'dragging');
      sheet.style.transform = '';
      sheet.setAttribute('aria-hidden', 'true');
    }
  }

  // =========================================================================
  // 7. SINCRONIZACIÓN VISUAL DE LA TOP PILL Y LA BOTTOM TAB BAR
  // =========================================================================
  function syncMobileChromeState() {
    const activeMain = getActiveMainTab();
    if (document.body) {
      document.body.classList.toggle('hadron-view-calendario', activeMain === 'calendario');
    }
    updateViewportMetrics(
      document.documentElement.getAttribute('data-platform') || detectPlatform(),
      document.documentElement.getAttribute('data-viewport') || 'desktop'
    );

    // Sincronizar Bottom Tab Bar
    const bottomNav = document.getElementById('hadronMobileBottomNav');
    if (bottomNav) {
      bottomNav.querySelectorAll('[data-mobile-tab]').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-mobile-tab') === activeMain);
      });
    }

    // Sincronizar Top Pill contextual
    const pill = document.getElementById('hadronMobileTopPill');
    const secEl = document.getElementById('hmPillSection');
    const sepEl = document.getElementById('hmPillSep');
    const subEl = document.getElementById('hmPillSub');
    if (!pill || !secEl || !sepEl || !subEl) return;

    let sectionTitle = 'Propiedades';
    let subTitle = '';
    let hasSheet = false;

    if (activeMain === 'propiedades') {
      sectionTitle = 'Propiedades';
      subTitle = getActivePropView() === 'table' ? 'Base de Datos' : 'Fichas';
      hasSheet = true;
    } else if (activeMain === 'crm') {
      const crmKey = getActiveCrmTab();
      const crmLabels = {
        clientes: 'Clientes',
        consultas: 'Consultas',
        agenda: 'Agenda Semanal',
        vendido: 'Ventas',
        speech: 'Speech'
      };
      sectionTitle = 'CRM';
      subTitle = crmLabels[crmKey] || 'Clientes';
      if (crmKey === 'clientes') {
        subTitle += getActiveClientsView() === 'cards' ? ' · Fichas' : ' · Base';
      } else if (crmKey === 'consultas') {
        subTitle += getActiveInquiriesView() === 'cards' ? ' · Fichas' : ' · Base';
      }
      hasSheet = true;
    } else if (activeMain === 'calendario') {
      sectionTitle = 'Calendario';
    } else if (activeMain === 'notas') {
      sectionTitle = 'Notas';
      const noteOpen = document.body.classList.contains('mobile-note-detail-open');
      subTitle = noteOpen ? 'Panel de Notas' : 'Ver Nota';
      hasSheet = true;
    } else if (activeMain === 'archivos') {
      sectionTitle = 'Archivos';
      const syncVisible = !document.getElementById('archivosSyncPane')?.classList.contains('hidden');
      subTitle = syncVisible ? 'Sincronización y Backups' : 'Importación y Excel';
      hasSheet = true;
    }

    secEl.textContent = sectionTitle;
    sepEl.style.display = subTitle ? '' : 'none';
    subEl.style.display = subTitle ? '' : 'none';
    subEl.textContent = subTitle;
    pill.setAttribute('data-has-sheet', hasSheet ? 'true' : 'false');
  }

  // =========================================================================
  // 8. OBSERVADORES Y EVENTOS GLOBALES
  // =========================================================================
  function wireGlobalSyncListeners() {
    // Reaccionar a cambios de pestaña hechos desde cualquier script o atajo
    document.addEventListener('click', (ev) => {
      const target = ev.target && ev.target.closest
        ? ev.target.closest('.main-tab-btn, .crm-tab-btn, .view-mode-btn, [data-nav-prop-view], [data-nav-cl-view], [data-nav-inq-view]')
        : null;
      if (target) {
        setTimeout(syncMobileChromeState, 35);
      }
    }, true);

    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && currentSheetType) {
        closeBottomSheet();
      }
    });

    if (typeof mqMobile.addEventListener === 'function') {
      mqMobile.addEventListener('change', syncViewportAttributes);
    } else if (typeof mqMobile.addListener === 'function') {
      mqMobile.addListener(syncViewportAttributes);
    }
    window.addEventListener('resize', syncViewportAttributes, { passive: true });
    window.addEventListener('orientationchange', () => setTimeout(syncViewportAttributes, 120), { passive: true });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', syncViewportAttributes, { passive: true });
    }
    if (typeof ResizeObserver !== 'undefined') {
      const hdr = document.querySelector('header.cu-glass');
      if (hdr) {
        new ResizeObserver(() => {
          updateViewportMetrics(
            document.documentElement.getAttribute('data-platform') || detectPlatform(),
            document.documentElement.getAttribute('data-viewport') || 'desktop'
          );
        }).observe(hdr);
      }
    }
  }

  function initMobileShell() {
    injectMobileShellChrome();
    syncViewportAttributes();
    wireGlobalSyncListeners();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initMobileShell);
  } else {
    initMobileShell();
  }

  // API pública limpia para próximos sprints (Master->Detail, Sincronización, etc.)
  window.HadronMobileShell = {
    syncViewport: syncViewportAttributes,
    syncChrome: syncMobileChromeState,
    openSheet: openBottomSheet,
    closeSheet: closeBottomSheet,
    getViewport: () => document.documentElement.getAttribute('data-viewport') || 'desktop',
    getPlatform: () => document.documentElement.getAttribute('data-platform') || 'desktop'
  };
})();
