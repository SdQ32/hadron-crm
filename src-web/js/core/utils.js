/**
 * HADRON — Fase 2 (SPEC_03): Utilidades puras compartidas (core/utils.js)
 * Centraliza formateadores, escape HTML, fechas locales y normalización de modelos Gemini.
 */
(function () {
  'use strict';

  const HadronCore = (window.HadronCore = window.HadronCore || {});

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function todayIsoLocal(offsetDays) {
    const d = new Date();
    if (offsetDays) d.setDate(d.getDate() + Number(offsetDays));
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function debounce(fn, waitMs) {
    let timer = null;
    return function debounced() {
      const ctx = this;
      const args = arguments;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        fn.apply(ctx, args);
      }, waitMs || 180);
    };
  }

  function normalizeGeminiModel(rawModel) {
    const clean = String(rawModel || '').trim();
    if (!clean || /^gemini-2\.(0|5)-/i.test(clean)) return 'gemini-3.8-flash';
    return clean;
  }

  function safeJsonParse(raw, fallback) {
    try {
      const parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch (_) {
      return fallback;
    }
  }

  HadronCore.utils = {
    escapeHtml,
    todayIsoLocal,
    debounce,
    normalizeGeminiModel,
    safeJsonParse
  };
})();
