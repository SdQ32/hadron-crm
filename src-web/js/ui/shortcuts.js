/**
 * HADRON v1.4.0-nightly.5 — Keybinds globales, cierre de pestañas con ruedita/Ctrl+W,
 * barra superior deslizable Principal <-> CRM, desplegables glass (Propiedades, Clientes, Consultas)
 * y transiciones fluidas 60fps.
 */
(function () {
  'use strict';

  function animateView(el) {
    if (!el) return;
    el.classList.remove('hadron-view-enter');
    void el.offsetWidth;
    el.classList.add('hadron-view-enter');
  }
  window.HadronAnimateView = animateView;

  function isVisible(el) {
    return !!(el && !el.classList.contains('hidden') && el.offsetParent !== null);
  }

  function getActiveMainSection() {
    const sections = [
      { key: 'propiedades', id: 'sectionPropiedades' },
      { key: 'calendario', id: 'sectionCalendario' },
      { key: 'crm', id: 'sectionCrm' },
      { key: 'notas', id: 'sectionNotas' },
      { key: 'archivos', id: 'sectionArchivos' },
    ];
    for (const s of sections) {
      if (isVisible(document.getElementById(s.id))) return s.key;
    }
    return 'propiedades';
  }

  function updateCrmNavUnderline() {
    const track = document.getElementById('navTrackCrm');
    const line = document.getElementById('crmNavUnderline');
    if (!track || !line) return;
    const activeBtn = track.querySelector('.hadron-crm-nav-btn.active');
    if (!activeBtn) { line.style.width = '0px'; return; }
    const tr = track.getBoundingClientRect();
    const br = activeBtn.getBoundingClientRect();
    if (br.width <= 0) return;
    line.style.width = `${Math.round(br.width)}px`;
    line.style.transform = `translate3d(${Math.round(br.left - tr.left)}px, 0, 0)`;
  }

  function setCrmNavMode(active) {
    const nav = document.getElementById('mainNavBar');
    if (!nav) return;
    nav.classList.toggle('crm-nav-active', !!active);
    closeAllNavDropdowns();
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      try { window.lucide.createIcons(); } catch (_) {}
    }
    if (active) {
      requestAnimationFrame(() => updateCrmNavUnderline());
      setTimeout(() => updateCrmNavUnderline(), 180);
    }
  }

  function closeActiveTabInCurrentSection() {
    const main = getActiveMainSection();

    if (main === 'propiedades') {
      const bar = document.getElementById('propTabsBar');
      const activeClose = bar?.querySelector('.hadron-entity-tab.active [data-prop-tab-close], .hadron-entity-tab.active button');
      if (activeClose) { activeClose.click(); return true; }
      return false;
    }

    if (main === 'crm') {
      if (isVisible(document.getElementById('crmClientes'))) {
        const bar = document.getElementById('clientTabsBar');
        const activeClose = bar?.querySelector('.hadron-entity-tab.active button');
        if (activeClose) { activeClose.click(); return true; }
      }
      if (isVisible(document.getElementById('crmConsultas'))) {
        const bar = document.getElementById('inquiryTabsBar');
        const activeClose = bar?.querySelector('.hadron-entity-tab.active button');
        if (activeClose) { activeClose.click(); return true; }
      }
      return false;
    }

    if (main === 'notas') {
      const bar = document.getElementById('notesTabBar');
      const activeClose = bar?.querySelector('.hadron-note-tab.active [data-note-tab-close], .hadron-note-tab.active button');
      if (activeClose) { activeClose.click(); return true; }
      return false;
    }

    return false;
  }

  function cycleActiveTabs(direction) {
    const main = getActiveMainSection();
    let bar = null;
    let sel = '.hadron-entity-tab';

    if (main === 'propiedades') {
      bar = document.getElementById('propTabsBar');
    } else if (main === 'crm') {
      if (isVisible(document.getElementById('crmClientes'))) bar = document.getElementById('clientTabsBar');
      else if (isVisible(document.getElementById('crmConsultas'))) bar = document.getElementById('inquiryTabsBar');
    } else if (main === 'notas') {
      bar = document.getElementById('notesTabBar');
      sel = '.hadron-note-tab';
    }

    if (!bar || bar.classList.contains('hidden')) return false;
    const tabs = Array.from(bar.querySelectorAll(sel));
    if (tabs.length < 2) return false;
    const curIdx = tabs.findIndex(t => t.classList.contains('active'));
    const nextIdx = (curIdx === -1 ? 0 : (curIdx + direction + tabs.length) % tabs.length);
    tabs[nextIdx]?.click();
    return true;
  }

  function triggerNewItemInActiveSection() {
    const main = getActiveMainSection();
    if (main === 'propiedades') {
      document.getElementById('btnOpenNewProp')?.click();
      return true;
    }
    if (main === 'crm') {
      if (isVisible(document.getElementById('crmClientes'))) {
        document.getElementById('btnOpenModalAddClient')?.click();
        return true;
      }
      if (isVisible(document.getElementById('crmConsultas'))) {
        document.getElementById('btnOpenModalAddInquiry')?.click();
        return true;
      }
      return false;
    }
    if (main === 'notas') {
      document.getElementById('btnNewNote')?.click();
      return true;
    }
    return false;
  }

  // =========================================================================
  // 1. CIERRE DE PESTAÑAS CON RUEDITA DEL MOUSE (MIDDLE-CLICK)
  // =========================================================================
  function bindMiddleClickTabClose() {
    document.addEventListener('mousedown', (e) => {
      if (e.button !== 1) return;
      const tab = e.target.closest('.hadron-entity-tab, .hadron-note-tab');
      if (!tab) return;
      e.preventDefault();
    });

    document.addEventListener('auxclick', (e) => {
      if (e.button !== 1) return;
      const tab = e.target.closest('.hadron-entity-tab, .hadron-note-tab');
      if (!tab) return;
      e.preventDefault();
      e.stopPropagation();
      const closeBtn = tab.querySelector('[data-prop-tab-close], [data-cl-tab-close], [data-inq-tab-close], [data-note-tab-close], .hadron-entity-tab-close, button');
      if (closeBtn) closeBtn.click();
    });
  }

  // =========================================================================
  // 2. KEYBINDS DE PRODUCTIVIDAD
  // =========================================================================
  function bindGlobalKeybinds() {
    document.addEventListener('keydown', (e) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = String(e.key || '').toLowerCase();

      if (mod && !e.shiftKey && !e.altKey && key === 'w') {
        e.preventDefault();
        e.stopPropagation();
        closeActiveTabInCurrentSection();
        return;
      }

      if (mod && !e.shiftKey && !e.altKey && key === 's') {
        e.preventDefault();
        if (getActiveMainSection() === 'notas' && window.HadronNotes?.saveActiveNote) {
          window.HadronNotes.saveActiveNote(true);
        } else {
          document.getElementById('btnSaveNow')?.click();
        }
        return;
      }

      if (mod && !e.shiftKey && !e.altKey && key === 'b') {
        const active = document.activeElement;
        const inEditable = active && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT' || active.isContentEditable);
        if (!inEditable) {
          e.preventDefault();
          document.getElementById('btnToggleRightRail')?.click();
          return;
        }
      }

      if (e.ctrlKey && !e.altKey && key === 'tab') {
        if (cycleActiveTabs(e.shiftKey ? -1 : 1)) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }

      if (e.altKey && !mod && !e.shiftKey && ['1', '2', '3', '4', '5'].includes(key)) {
        const tabs = ['propiedades', 'calendario', 'crm', 'notas', 'archivos'];
        const target = tabs[Number(key) - 1];
        const btn = document.querySelector(`.main-tab-btn[data-main-tab="${target}"]`);
        if (btn) {
          e.preventDefault();
          btn.click();
        }
        return;
      }

      if (e.altKey && !mod && !e.shiftKey && key === 'n') {
        if (triggerNewItemInActiveSection()) {
          e.preventDefault();
        }
        return;
      }

      if (key === 'escape') {
        closeAllNavDropdowns();
      }
    }, true);
  }

  // =========================================================================
  // 3. MENÚS DESPLEGABLES + BARRA DESLIZABLE PRINCIPAL <-> CRM
  // =========================================================================
  function closeAllNavDropdowns() {
    document.querySelectorAll('.hadron-nav-dropdown.open').forEach(dd => dd.classList.remove('open'));
  }

  function syncDropdownActiveStates() {
    // Propiedades (Fichas / Base de Datos)
    const activePropBtn = document.querySelector('.view-mode-btn.active');
    const propMode = activePropBtn?.dataset.viewMode || 'split';
    document.querySelectorAll('#navPropDropdown [data-nav-prop-view]').forEach(item => {
      item.classList.toggle('active', item.dataset.navPropView === propMode);
    });

    // CRM sub-tab activa en Track 2
    const activeCrmBtn = document.querySelector('.crm-tab-btn.active');
    const crmTab = activeCrmBtn?.dataset.crmTab || 'clientes';
    document.querySelectorAll('#navTrackCrm [data-nav-crm-tab]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.navCrmTab === crmTab);
    });

    // Clientes (Fichas / Base de Datos)
    const clMode = window.HadronClientsWorkspace?.getViewMode?.() || 'table';
    document.querySelectorAll('#navClientsDropdown [data-nav-cl-view]').forEach(item => {
      item.classList.toggle('active', item.dataset.navClView === clMode);
    });

    // Consultas (Fichas / Base de Datos)
    const inqMode = window.HadronInquiriesWorkspace?.getViewMode?.() || 'table';
    document.querySelectorAll('#navInqDropdown [data-nav-inq-view]').forEach(item => {
      item.classList.toggle('active', item.dataset.navInqView === inqMode);
    });

    // Archivos y Exportaciones (Importación / Sincronización)
    const syncPane = document.getElementById('archivosSyncPane');
    const archMode = (syncPane && !syncPane.classList.contains('hidden')) ? 'sync' : 'files';
    document.querySelectorAll('#navArchivosDropdown [data-nav-arch-view]').forEach(item => {
      item.classList.toggle('active', item.dataset.navArchView === archMode);
    });

    requestAnimationFrame(() => updateCrmNavUnderline());
  }

  function bindNavDropdown(wrapperId, dropdownId) {
    const wrap = document.getElementById(wrapperId);
    const dd = document.getElementById(dropdownId);
    if (!wrap || !dd) return;

    let closeTimer = null;
    const openDd = () => {
      if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
      closeAllNavDropdowns();
      syncDropdownActiveStates();
      dd.classList.add('open');
    };
    const scheduleClose = () => {
      if (closeTimer) clearTimeout(closeTimer);
      closeTimer = setTimeout(() => { dd.classList.remove('open'); }, 170);
    };

    wrap.addEventListener('mouseenter', openDd);
    wrap.addEventListener('mouseleave', scheduleClose);
    dd.addEventListener('mouseenter', () => {
      if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
    });
    dd.addEventListener('mouseleave', scheduleClose);
  }

  function bindNavAndToolbars() {
    // 1. Track principal -> CRM desliza la barra hacia arriba y sube las 5 pestañas de CRM
    document.querySelectorAll('.main-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.mainTab;
        if (tab === 'crm') {
          setCrmNavMode(true);
        } else {
          setCrmNavMode(false);
        }
        const map = {
          propiedades: 'sectionPropiedades',
          calendario: 'sectionCalendario',
          crm: 'sectionCrm',
          notas: 'sectionNotas',
          archivos: 'sectionArchivos',
        };
        const target = document.getElementById(map[tab]);
        setTimeout(() => {
          animateView(target);
          syncDropdownActiveStates();
        }, 10);
      });
    });

    // Flecha arriba (izquierda de la barra CRM) -> vuelve a mostrar las pestañas principales
    document.getElementById('btnNavCrmBack')?.addEventListener('click', () => {
      setCrmNavMode(false);
    });

    // 2. Track CRM -> botones Clientes, Consultas, Agenda, Ventas, Speech
    document.querySelectorAll('#navTrackCrm [data-nav-crm-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        const tabKey = btn.dataset.navCrmTab;
        const hiddenCrmBtn = document.querySelector(`.crm-tab-btn[data-crm-tab="${tabKey}"]`);
        if (hiddenCrmBtn) hiddenCrmBtn.click();
        const panelMap = {
          clientes: 'crmClientes',
          consultas: 'crmConsultas',
          agenda: 'crmAgenda',
          vendido: 'crmVendido',
          speech: 'crmSpeech',
        };
        animateView(document.getElementById(panelMap[tabKey]));
        syncDropdownActiveStates();
      });
    });

    // 3. Propiedades dropdown -> Fichas / Base de Datos
    document.querySelectorAll('#navPropDropdown [data-nav-prop-view]').forEach(item => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        const mode = item.dataset.navPropView;
        const mainBtn = document.querySelector('.main-tab-btn[data-main-tab="propiedades"]');
        if (mainBtn && !mainBtn.classList.contains('active')) mainBtn.click();
        document.querySelector(`.view-mode-btn[data-view-mode="${mode}"]`)?.click();
        animateView(document.getElementById(mode === 'table' ? 'workspaceTable' : 'workspaceSplit'));
        syncDropdownActiveStates();
        closeAllNavDropdowns();
      });
    });

    // 4. Clientes dropdown -> Fichas / Base de Datos
    document.querySelectorAll('#navClientsDropdown [data-nav-cl-view]').forEach(item => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        const mode = item.dataset.navClView;
        document.querySelector('.crm-tab-btn[data-crm-tab="clientes"]')?.click();
        window.HadronClientsWorkspace?.setViewMode?.(mode);
        animateView(document.getElementById(mode === 'cards' ? 'clientsWorkspaceSplit' : 'clientsTableWrap'));
        syncDropdownActiveStates();
        closeAllNavDropdowns();
      });
    });

    // 5. Consultas dropdown -> Fichas / Base de Datos
    document.querySelectorAll('#navInqDropdown [data-nav-inq-view]').forEach(item => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        const mode = item.dataset.navInqView;
        document.querySelector('.crm-tab-btn[data-crm-tab="consultas"]')?.click();
        window.HadronInquiriesWorkspace?.setViewMode?.(mode);
        animateView(document.getElementById(mode === 'cards' ? 'inquiriesWorkspaceSplit' : 'inquiriesTableWrap'));
        syncDropdownActiveStates();
        closeAllNavDropdowns();
      });
    });

    // 6. Botones de Exportar Excel y + Nuevo/Nueva en Clientes y Consultas
    document.getElementById('btnClientsExportExcel')?.addEventListener('click', () => {
      document.getElementById('btnExpClients')?.click();
    });
    document.getElementById('btnInqExportExcel')?.addEventListener('click', () => {
      document.getElementById('btnExpInq')?.click();
    });
    document.getElementById('btnCardsAddClient')?.addEventListener('click', () => {
      document.getElementById('btnOpenModalAddClient')?.click();
    });
    document.getElementById('btnCardsAddInquiry')?.addEventListener('click', () => {
      document.getElementById('btnOpenModalAddInquiry')?.click();
    });

    // Cerrar dropdowns al hacer clic fuera
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.hadron-nav-dd-wrap')) {
        closeAllNavDropdowns();
      }
    });
  }

  function init() {
    window.addEventListener('resize', updateCrmNavUnderline);
    bindMiddleClickTabClose();
    bindGlobalKeybinds();
    bindNavDropdown('navPropWrap', 'navPropDropdown');
    bindNavDropdown('navArchivosWrap', 'navArchivosDropdown');
    bindNavDropdown('navClientsWrap', 'navClientsDropdown');
    bindNavDropdown('navInqWrap', 'navInqDropdown');
    bindNavAndToolbars();
    syncDropdownActiveStates();
  }

  window.HadronShortcutsUX = {
    init,
    animateView,
    setCrmNavMode,
    syncDropdownActiveStates,
    closeActiveTabInCurrentSection,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
