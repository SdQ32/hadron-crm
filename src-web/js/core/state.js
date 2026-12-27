/**
 * HADRON — Fase 2 (SPEC_03): Fachada de estado compartido (core/state.js)
 * Desacopla módulos por dominio (`features/*`) del archivo monolítico `hadron_core_app.js`.
 */
(function () {
  'use strict';

  const HadronCore = (window.HadronCore = window.HadronCore || {});
  const listeners = new Map();

  function getApp() {
    return window.HadronApp || null;
  }

  function getState() {
    const app = getApp();
    return (app && app.state) || window.state || {};
  }

  function getConfig() {
    return getState().config || {};
  }

  function getProperties() {
    const list = getState().properties;
    return Array.isArray(list) ? list : [];
  }

  function getSelectedProperty() {
    const st = getState();
    if (!st.selectedId) return null;
    return getProperties().find((p) => p && p.id === st.selectedId) || null;
  }

  function markDirty() {
    const app = getApp();
    if (app && typeof app.markDirty === 'function') app.markDirty();
  }

  function on(eventName, handler) {
    if (!listeners.has(eventName)) listeners.set(eventName, new Set());
    listeners.get(eventName).add(handler);
    return () => {
      const set = listeners.get(eventName);
      if (set) set.delete(handler);
    };
  }

  function emit(eventName, payload) {
    const set = listeners.get(eventName);
    if (!set) return;
    set.forEach((fn) => {
      try {
        fn(payload);
      } catch (err) {
        console.error('[HadronCore.state]', eventName, err);
      }
    });
  }

  HadronCore.state = {
    getState,
    getConfig,
    getProperties,
    getSelectedProperty,
    markDirty,
    on,
    emit
  };
})();
