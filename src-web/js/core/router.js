/**
 * HADRON — Fase 2 (SPEC_03): Enrutador de vistas y modales (core/router.js)
 * Centraliza el cambio entre pestañas principales, sub-vistas de CRM, Opciones y Perfiles.
 */
(function () {
  'use strict';

  const HadronCore = (window.HadronCore = window.HadronCore || {});

  function goToMainTab(tabName) {
    const btn = document.querySelector(`[data-main-tab="${tabName}"]`);
    if (btn) btn.click();
  }

  function goToCrmTab(crmTabName) {
    goToMainTab('crm');
    setTimeout(() => {
      const btn = document.querySelector(`[data-nav-crm-tab="${crmTabName}"]`);
      if (btn) btn.click();
    }, 40);
  }

  function openOptions(sectionAnchorId) {
    const btn = document.getElementById('btnOpenOptions');
    if (btn) btn.click();
    if (sectionAnchorId) {
      setTimeout(() => {
        const el = document.getElementById(sectionAnchorId);
        if (el && typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 120);
    }
  }

  function openProfiles() {
    if (window.HadronProfiles && typeof window.HadronProfiles.open === 'function') {
      window.HadronProfiles.open();
    }
  }

  HadronCore.router = {
    goToMainTab,
    goToCrmTab,
    openOptions,
    openProfiles
  };
})();
