/**
 * src-web/js/hadron_android_ux.js
 * HADRON v1.1.0 — Controlador Adaptativo UX/UI para Android.
 * Detecta Android/móvil sin duplicar la lógica de escritorio y aplica:
 *  - Botón superior derecho (3 rayitas) con Modal Navigation Drawer (Propiedades, Calendario, CRM, Archivos y Opciones).
 *  - Propiedades Master-Detail: Cartera Local primero, KPIs abajo, edición superpuesta con flecha atrás arriba a la derecha.
 *  - Calendario Split 50/50 con Cronología scrolleable.
 *  - FAB inferior derecho para abrir Proyectos (1/3) + Tareas y Eventos (2/3).
 *  - Opciones adaptadas a almacenamiento local móvil y backups compartibles.
 */
(function () {
  'use strict';

  function isAndroidOrCompact() {
    const ua = navigator.userAgent || '';
    const isMobileUA = /Android|Mobile|iPhone|iPad/i.test(ua);
    const isNarrow = window.innerWidth <= 1023;
    return isMobileUA || isNarrow;
  }

  function applyMobileClass() {
    if (isAndroidOrCompact()) {
      document.body.classList.add('hadron-mobile');
    } else {
      document.body.classList.remove('hadron-mobile', 'mobile-prop-detail-open', 'mobile-tasks-sheet-open');
    }
  }

  function tagSemanticContainers() {
    // 1. Propiedades: identificar topbar, KPIs, botones de vista, grilla, cartera e inspector
    const secProp = document.getElementById('sectionPropiedades');
    if (secProp) {
      const topBar = secProp.firstElementChild;
      if (topBar) {
        topBar.classList.add('hadron-prop-topbar');
        if (topBar.children[0]) topBar.children[0].classList.add('hadron-prop-kpis');
        if (topBar.children[1]) topBar.children[1].classList.add('hadron-prop-actions');
      }
      const propList = document.getElementById('propertyList');
      const queueAside = propList ? propList.closest('aside') : null;
      if (queueAside) {
        queueAside.classList.add('hadron-prop-queue');
        if (queueAside.parentElement) queueAside.parentElement.classList.add('hadron-prop-grid');
      }
      const inspContent = document.getElementById('inspectorContent');
      const inspSection = inspContent ? inspContent.closest('section') : null;
      if (inspSection) {
        inspSection.classList.add('hadron-prop-inspector');
        // Agregar barra superior con flecha atrás arriba a la derecha
        if (!document.getElementById('mobilePropBackBar')) {
          const backBar = document.createElement('div');
          backBar.id = 'mobilePropBackBar';
          backBar.innerHTML = `
            <span class="text-xs font-semibold text-[#98989d]">Detalle de Propiedad</span>
            <button id="mobilePropBackBtn" type="button" aria-label="Volver a Cartera Local">
              <span>← Volver a Cartera</span>
            </button>
          `;
          inspSection.insertBefore(backBar, inspSection.firstChild);
          document.getElementById('mobilePropBackBtn').addEventListener('click', () => {
            document.body.classList.remove('mobile-prop-detail-open');
          });
        }
      }
    }

    // 2. Calendario: identificar split 50/50
    const calBody = document.getElementById('calendarGridBody');
    const chronoList = document.getElementById('calendarChronoList');
    if (calBody && chronoList) {
      const chronoBox = chronoList.closest('aside');
      const splitParent = chronoBox ? chronoBox.parentElement : null;
      if (splitParent) {
        splitParent.classList.add('hadron-cal-split');
        if (splitParent.children[0]) splitParent.children[0].classList.add('hadron-cal-month-box');
        chronoBox.classList.add('hadron-cal-chrono-box');
      }
    }

    // 3. Rail derecho (Proyectos 1/3 + Tareas 2/3)
    const rail = document.getElementById('rightRailColumn');
    if (rail) {
      const goalsBody = document.getElementById('railGoalsBody');
      const tasksList = document.getElementById('railTasksList');
      const goalsCard = goalsBody ? goalsBody.closest('.cu-card') : rail.children[0];
      const tasksCard = tasksList ? tasksList.closest('.cu-card') : rail.children[1];
      if (goalsCard) goalsCard.classList.add('hadron-rail-goals');
      if (tasksCard) tasksCard.classList.add('hadron-rail-tasks');

      if (!document.getElementById('mobileTasksSheetCloseBar')) {
        const bar = document.createElement('div');
        bar.id = 'mobileTasksSheetCloseBar';
        bar.innerHTML = `
          <span class="text-sm font-bold text-white">Proyecto de Negocios y Tareas</span>
          <button id="btnCloseMobileTasksSheet" type="button" class="cu-btn-secondary px-3 py-1.5 text-xs font-semibold">Cerrar ✕</button>
        `;
        rail.insertBefore(bar, rail.firstChild);
        document.getElementById('btnCloseMobileTasksSheet').addEventListener('click', () => {
          document.body.classList.remove('mobile-tasks-sheet-open');
        });
      }
    }

    // 4. Banner informativo en Opciones para Android
    const wsLabel = document.getElementById('workspacePathLabel');
    if (wsLabel && wsLabel.parentElement && !document.getElementById('mobileAndroidStorageBanner')) {
      const banner = document.createElement('div');
      banner.id = 'mobileAndroidStorageBanner';
      banner.className = 'text-[11px] text-[#64d2ff] bg-[#0a84ff]/10 border border-[#0a84ff]/30 rounded-lg p-2.5 mt-2 leading-relaxed';
      banner.textContent = 'Modo Android activo: tus datos se guardan 100% en el almacenamiento privado seguro del teléfono. Usá Exportar Backup para compartir el .ZIP por WhatsApp/Drive o Restaurar Backup para importar desde tu PC.';
      wsLabel.parentElement.parentElement.appendChild(banner);
    }
  }

  function injectMobileNavigationChrome() {
    // Botón de 3 rayitas en la zona superior derecha del header
    const headerRow = document.querySelector('header.cu-glass > div');
    if (headerRow && !document.getElementById('mobileDrawerToggleBtn')) {
      const btn = document.createElement('button');
      btn.id = 'mobileDrawerToggleBtn';
      btn.type = 'button';
      btn.setAttribute('aria-label', 'Abrir menú de navegación');
      btn.innerHTML = `
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
          <line x1="4" y1="6" x2="20" y2="6"></line>
          <line x1="4" y1="12" x2="20" y2="12"></line>
          <line x1="4" y1="18" x2="20" y2="18"></line>
        </svg>
      `;
      headerRow.appendChild(btn);
    }

    // Drawer modal (Backdrop + Panel derecho)
    if (!document.getElementById('mobileDrawerBackdrop')) {
      const backdrop = document.createElement('div');
      backdrop.id = 'mobileDrawerBackdrop';
      document.body.appendChild(backdrop);

      const panel = document.createElement('nav');
      panel.id = 'mobileDrawerPanel';
      panel.innerHTML = `
        <div class="flex items-center justify-between pb-3 mb-2 border-b border-white/10">
          <span class="text-sm font-bold text-white">HADRON · Menú</span>
          <button id="btnCloseMobileDrawer" type="button" class="cu-btn-secondary px-2.5 py-1 text-xs">✕</button>
        </div>
        <button type="button" class="hadron-drawer-item active" data-drawer-tab="propiedades">🏢 <span>Propiedades</span></button>
        <button type="button" class="hadron-drawer-item" data-drawer-tab="calendario">📅 <span>Calendario</span></button>
        <button type="button" class="hadron-drawer-item" data-drawer-tab="crm">👥 <span>CRM</span></button>
        <button type="button" class="hadron-drawer-item" data-drawer-tab="archivos">📂 <span>Archivos y Exportaciones</span></button>
        <div class="my-2 border-t border-white/10"></div>
        <button type="button" class="hadron-drawer-item" data-drawer-action="options">⚙️ <span>Configuración y Temas</span></button>
      `;
      document.body.appendChild(panel);

      const closeDrawer = () => {
        backdrop.classList.remove('open');
        panel.classList.remove('open');
      };
      const openDrawer = () => {
        // Sincronizar pestaña activa
        const activeDesk = document.querySelector('.main-tab-btn.active');
        const activeKey = activeDesk ? activeDesk.getAttribute('data-main-tab') : 'propiedades';
        panel.querySelectorAll('[data-drawer-tab]').forEach((b) => {
          b.classList.toggle('active', b.getAttribute('data-drawer-tab') === activeKey);
        });
        backdrop.classList.add('open');
        panel.classList.add('open');
      };

      document.getElementById('mobileDrawerToggleBtn').addEventListener('click', openDrawer);
      document.getElementById('btnCloseMobileDrawer').addEventListener('click', closeDrawer);
      backdrop.addEventListener('click', closeDrawer);

      panel.querySelectorAll('[data-drawer-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tab = btn.getAttribute('data-drawer-tab');
          document.body.classList.remove('mobile-prop-detail-open', 'mobile-tasks-sheet-open');
          const desktopTabBtn = document.querySelector(`.main-tab-btn[data-main-tab="${tab}"]`);
          if (desktopTabBtn) desktopTabBtn.click();
          closeDrawer();
        });
      });

      panel.querySelector('[data-drawer-action="options"]').addEventListener('click', () => {
        closeDrawer();
        const optBtn = document.getElementById('btnOpenOptions');
        if (optBtn) optBtn.click();
      });
    }

    // FAB abajo a la derecha para Tareas y Proyecto de Negocios
    if (!document.getElementById('mobileTasksFabBtn')) {
      const fab = document.createElement('button');
      fab.id = 'mobileTasksFabBtn';
      fab.type = 'button';
      fab.setAttribute('aria-label', 'Abrir Tareas y Proyecto de Negocios');
      fab.innerHTML = `
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M9 11l3 3L22 4"></path>
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path>
        </svg>
        <span>Tareas</span>
      `;
      document.body.appendChild(fab);
      fab.addEventListener('click', () => {
        document.body.classList.add('mobile-tasks-sheet-open');
      });
    }

    // Delegación en Cartera Local (fase capture para disparar antes del re-render de innerHTML)
    const propList = document.getElementById('propertyList');
    if (propList && !propList.dataset.mobileDetailWired) {
      propList.dataset.mobileDetailWired = '1';
      propList.addEventListener('click', (e) => {
        if (!document.body.classList.contains('hadron-mobile')) return;
        const cardBtn = e.target && e.target.closest ? e.target.closest('button') : null;
        if (cardBtn && propList.contains(cardBtn)) {
          openPropertyDetail();
        }
      }, true);
    }
  }

  function initAndroidUX() {
    applyMobileClass();
    tagSemanticContainers();
    injectMobileNavigationChrome();
    window.addEventListener('resize', applyMobileClass);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAndroidUX);
  } else {
    initAndroidUX();
  }

  function openPropertyDetail() {
    if (!document.body.classList.contains('hadron-mobile')) return;
    document.body.classList.add('mobile-prop-detail-open');
    const insp = document.querySelector('.hadron-prop-inspector');
    if (insp) insp.scrollTop = 0;
  }

  function closePropertyDetail() {
    document.body.classList.remove('mobile-prop-detail-open');
  }

  window.HadronAndroidUX = { applyMobileClass, isAndroidOrCompact, openPropertyDetail, closePropertyDetail };
})();
