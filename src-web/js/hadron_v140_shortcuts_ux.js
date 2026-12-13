/**
 * HADRON v1.4.0-nightly.4 — Keybinds globales, cierre de pestañas con ruedita/Ctrl+W,
 * menús desplegables de navegación (Propiedades y CRM) y transiciones fluidas.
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

  function closeActiveTabInCurrentSection() {
    const main = getActiveMainSection();

    if (main === 'propiedades') {
      const bar = document.getElementById('propTabsBar');
      const activeClose = bar?.querySelector('.hadron-entity-tab.active [data-close-tab], .hadron-entity-tab.active button');
      if (activeClose) {
        activeClose.click();
        return true;
      }
      return false;
    }

    if (main === 'crm') {
      if (isVisible(document.getElementById('crmClientes'))) {
        const bar = document.getElementById('clientTabsBar');
        const activeClose = bar?.querySelector('.hadron-entity-tab.active button');
        if (activeClose) {
          activeClose.click();
          return true;
        }
      }
      if (isVisible(document.getElementById('crmConsultas'))) {
        const bar = document.getElementById('inqTabsBar');
        const activeClose = bar?.querySelector('.hadron-entity-tab.active button');
        if (activeClose) {
          activeClose.click();
          return true;
        }
      }
      return false;
    }

    if (main === 'notas') {
      const bar = document.getElementById('notesTabBar');
      const activeClose = bar?.querySelector('.hadron-note-tab.active [data-note-tab-close], .hadron-note-tab.active button');
      if (activeClose) {
        activeClose.click();
        return true;
      }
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
      else if (isVisible(document.getElementById('crmConsultas'))) bar = document.getElementById('inqTabsBar');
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
        const nameEl = document.getElementById('clName');
        if (nameEl) {
          nameEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          nameEl.focus();
          return true;
        }
      }
      if (isVisible(document.getElementById('crmConsultas'))) {
        const nameEl = document.getElementById('inqClientName');
        if (nameEl) {
          nameEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          nameEl.focus();
          return true;
        }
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
      // Evitar el autoscroll nativo del navegador al hacer clic con la ruedita
      e.preventDefault();
    });

    document.addEventListener('auxclick', (e) => {
      if (e.button !== 1) return;
      const tab = e.target.closest('.hadron-entity-tab, .hadron-note-tab');
      if (!tab) return;
      e.preventDefault();
      e.stopPropagation();
      const closeBtn = tab.querySelector('[data-close-tab], [data-note-tab-close], .hadron-tab-close, button');
      if (closeBtn) {
        closeBtn.click();
      }
    });
  }

  // =========================================================================
  // 2. KEYBINDS DE PRODUCTIVIDAD
  // =========================================================================
  function bindGlobalKeybinds() {
    document.addEventListener('keydown', (e) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = String(e.key || '').toLowerCase();

      // Ctrl + W -> Cerrar pestaña abierta en Propiedades / Clientes / Consultas / Notas
      if (mod && !e.shiftKey && !e.altKey && key === 'w') {
        e.preventDefault();
        e.stopPropagation();
        closeActiveTabInCurrentSection();
        return;
      }

      // Ctrl + S -> Guardar cambios inmediatamente
      if (mod && !e.shiftKey && !e.altKey && key === 's') {
        e.preventDefault();
        if (getActiveMainSection() === 'notas' && window.HadronNotes?.saveActiveNote) {
          window.HadronNotes.saveActiveNote(true);
        } else {
          document.getElementById('btnSaveNow')?.click();
        }
        return;
      }

      // Ctrl + B -> Mostrar / Ocultar panel lateral derecho (si no estamos editando markdown en Notas)
      if (mod && !e.shiftKey && !e.altKey && key === 'b') {
        const active = document.activeElement;
        const inEditable = active && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT' || active.isContentEditable);
        if (!inEditable) {
          e.preventDefault();
          document.getElementById('btnToggleRightRail')?.click();
          return;
        }
      }

      // Ctrl + Tab / Ctrl + Shift + Tab -> Alternar entre pestañas abiertas
      if (e.ctrlKey && !e.altKey && key === 'tab') {
        if (cycleActiveTabs(e.shiftKey ? -1 : 1)) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }

      // Alt + 1..5 -> Cambiar pestaña principal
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

      // Alt + N -> Nuevo elemento en la sección activa
      if (e.altKey && !mod && !e.shiftKey && key === 'n') {
        if (triggerNewItemInActiveSection()) {
          e.preventDefault();
        }
        return;
      }

      // Escape -> Cerrar menús desplegables de la barra superior
      if (key === 'escape') {
        closeAllNavDropdowns();
      }
    }, true);
  }

  // =========================================================================
  // 3. MENÚS DESPLEGABLES DE LA BARRA SUPERIOR (PROPIEDADES Y CRM)
  // =========================================================================
  function closeAllNavDropdowns() {
    document.querySelectorAll('.hadron-nav-dropdown.open').forEach(dd => dd.classList.remove('open'));
  }

  function syncDropdownActiveStates() {
    // Propiedades (Fichas / Base de Datos)
    const activePropBtn = document.querySelector('.view-mode-btn.active');
    const propMode = activePropBtn?.dataset.viewMode || 'split';
    document.querySelectorAll('#navPropDropdown [data-nav-prop-view]').forEach(item => {
      const isAct = item.dataset.navPropView === propMode;
      item.classList.toggle('active', isAct);
    });

    // CRM (5 subsecciones)
    const activeCrmBtn = document.querySelector('.crm-tab-btn.active');
    const crmTab = activeCrmBtn?.dataset.crmTab || 'clientes';
    document.querySelectorAll('#navCrmDropdown [data-nav-crm-tab]').forEach(item => {
      const isAct = item.dataset.navCrmTab === crmTab;
      item.classList.toggle('active', isAct);
    });
  }

  function bindNavDropdown(wrapperId, dropdownId, mainTabKey) {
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

    // También abrir/alternar si se hace clic en la flechita o en la pestaña activa
    const triggerBtn = wrap.querySelector(`.main-tab-btn[data-main-tab="${mainTabKey}"]`);
    if (triggerBtn) {
      triggerBtn.addEventListener('click', () => {
        syncDropdownActiveStates();
      });
    }
  }

  function bindNavDropdownActions() {
    // Propiedades -> Fichas / Base de Datos
    document.querySelectorAll('#navPropDropdown [data-nav-prop-view]').forEach(item => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        const mode = item.dataset.navPropView;
        const mainBtn = document.querySelector('.main-tab-btn[data-main-tab="propiedades"]');
        if (mainBtn && !mainBtn.classList.contains('active')) {
          mainBtn.click();
        }
        const hiddenViewBtn = document.querySelector(`.view-mode-btn[data-view-mode="${mode}"]`);
        if (hiddenViewBtn) hiddenViewBtn.click();
        animateView(mode === 'table'
          ? document.getElementById('workspaceTable')
          : document.getElementById('workspaceSplit'));
        syncDropdownActiveStates();
        closeAllNavDropdowns();
      });
    });

    // CRM -> 5 sub-pestañas
    document.querySelectorAll('#navCrmDropdown [data-nav-crm-tab]').forEach(item => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        const tabKey = item.dataset.navCrmTab;
        const mainBtn = document.querySelector('.main-tab-btn[data-main-tab="crm"]');
        if (mainBtn && !mainBtn.classList.contains('active')) {
          mainBtn.click();
        }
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
        closeAllNavDropdowns();
      });
    });

    // Cerrar al hacer clic fuera
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.hadron-nav-dd-wrap')) {
        closeAllNavDropdowns();
      }
    });

    // Animar cambios de pestaña principal y switches de vista
    document.querySelectorAll('.main-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const map = {
          propiedades: 'sectionPropiedades',
          calendario: 'sectionCalendario',
          crm: 'sectionCrm',
          notas: 'sectionNotas',
          archivos: 'sectionArchivos',
        };
        const target = document.getElementById(map[btn.dataset.mainTab]);
        setTimeout(() => animateView(target), 10);
      });
    });

    // Animar switches Fichas <-> Base de Datos en Clientes y Consultas
    document.addEventListener('click', (e) => {
      const clBtn = e.target.closest('[data-cl-view-mode]');
      if (clBtn) {
        const mode = clBtn.dataset.clViewMode;
        setTimeout(() => animateView(document.getElementById(mode === 'cards' ? 'crmClientsCardsView' : 'crmClientsTableView')), 10);
      }
      const inqBtn = e.target.closest('[data-inq-view-mode]');
      if (inqBtn) {
        const mode = inqBtn.dataset.inqViewMode;
        setTimeout(() => animateView(document.getElementById(mode === 'cards' ? 'crmInqCardsView' : 'crmInqTableView')), 10);
      }
    });
  }

  function init() {
    bindMiddleClickTabClose();
    bindGlobalKeybinds();
    bindNavDropdown('navPropWrap', 'navPropDropdown', 'propiedades');
    bindNavDropdown('navCrmWrap', 'navCrmDropdown', 'crm');
    bindNavDropdownActions();
    syncDropdownActiveStates();
  }

  window.HadronShortcutsUX = {
    init,
    animateView,
    syncDropdownActiveStates,
    closeActiveTabInCurrentSection,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
