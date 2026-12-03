/**
 * src-web/js/hadron_api_bridge.js
 * HADRON v1.0.0 — Puente Transparente de Transporte (Tauri 2.0 Rust invoke / FastAPI local).
 * Cuando corre dentro de Tauri 2.0 (Windows, macOS o Android), intercepta automáticamente
 * todas las llamadas fetch('/api/...') y las encamina a comandos Rust #[tauri::command]
 * devolviendo un objeto Response estándar para que las pantallas funcionen sin cambios.
 */
(function () {
  'use strict';

  function detectRuntime() {
    if (typeof window !== 'undefined' && window.__TAURI__ && window.__TAURI__.core && typeof window.__TAURI__.core.invoke === 'function') {
      return 'tauri';
    }
    if (typeof window !== 'undefined' && window.pywebview) {
      return 'pywebview';
    }
    return 'web';
  }

  function makeJsonResponse(data, status) {
    const code = status || 200;
    const ok = code >= 200 && code < 300;
    return {
      ok,
      status: code,
      json: async () => data,
      text: async () => JSON.stringify(data)
    };
  }

  function resolveTauriRoute(method, rawUrl, bodyObj) {
    const m = String(method || 'GET').toUpperCase();
    const url = String(rawUrl || '').split('?')[0];

    if (url === '/api/state' && m === 'GET') return { cmd: 'cmd_load_state', args: {} };
    if (url === '/api/save' && m === 'POST') return { cmd: 'cmd_save_state', args: { payload: bodyObj || {} } };
    if (url === '/api/property/create' && m === 'POST') return { cmd: 'cmd_create_property', args: { payload: bodyObj || {} } };
    if (url === '/api/next-code' && m === 'GET') return { cmd: 'cmd_next_code', args: {} };
    if (url === '/api/config' && m === 'POST') return { cmd: 'cmd_save_config', args: { payload: bodyObj || {} } };
    if (url === '/api/logs' && m === 'GET') return { cmd: 'cmd_get_logs', args: {} };
    if (url === '/api/logs/client' && m === 'POST') return { cmd: 'cmd_log_client', args: { payload: bodyObj || {} } };
    if (url === '/api/logs/export' && m === 'POST') return { cmd: 'cmd_export_logs', args: {} };
    if (url === '/api/notifications/due' && m === 'GET') return { cmd: 'cmd_notifications_due', args: {} };
    if (url === '/api/backup/export' && m === 'POST') return { cmd: 'cmd_backup_export', args: {} };
    if (url === '/api/backup/restore' && m === 'POST') return { cmd: 'cmd_backup_restore', args: {} };
    if (url === '/api/storage/optimize' && m === 'POST') return { cmd: 'cmd_optimize_storage', args: {} };
    if (url === '/api/open-path' && m === 'POST') return { cmd: 'cmd_open_path', args: { path: (bodyObj && bodyObj.path) || '' } };
    if (url === '/api/pick-folder' && m === 'POST') return { cmd: 'cmd_pick_folder', args: {} };
    if (url === '/api/dollar-official' && m === 'GET') return { cmd: 'cmd_dollar_official', args: {} };

    // Excel exports
    if (url === '/api/export/excel' && m === 'POST') return { cmd: 'cmd_export_excel', args: { kind: 'executive', code: '' } };
    if (url === '/api/export/excel-calendar' && m === 'POST') return { cmd: 'cmd_export_excel', args: { kind: 'calendar', code: '' } };
    if (url === '/api/export/excel-clients' && m === 'POST') return { cmd: 'cmd_export_excel', args: { kind: 'clients', code: '' } };
    if (url === '/api/export/excel-inquiries' && m === 'POST') return { cmd: 'cmd_export_excel', args: { kind: 'inquiries', code: '' } };
    if (url === '/api/export/excel-agenda' && m === 'POST') return { cmd: 'cmd_export_excel', args: { kind: 'agenda', code: '' } };
    if (url === '/api/export/excel-sold' && m === 'POST') return { cmd: 'cmd_export_excel', args: { kind: 'sold', code: '' } };

    const clientExcelMatch = url.match(/^\/api\/export\/client-excel\/(.+)$/);
    if (clientExcelMatch && m === 'POST') {
      return { cmd: 'cmd_export_excel', args: { kind: 'client', code: decodeURIComponent(clientExcelMatch[1]) } };
    }

    return null;
  }

  // Install transparent fetch interceptor when running inside Tauri 2.0
  if (typeof window !== 'undefined' && typeof window.fetch === 'function') {
    const nativeFetch = window.fetch.bind(window);
    window.fetch = async function (input, init) {
      const urlStr = typeof input === 'string' ? input : (input && input.url ? input.url : '');
      if (detectRuntime() === 'tauri' && urlStr.startsWith('/api/')) {
        const method = (init && init.method) || 'GET';
        let bodyObj = {};
        if (init && typeof init.body === 'string') {
          try { bodyObj = JSON.parse(init.body); } catch (_) {}
        }
        const route = resolveTauriRoute(method, urlStr, bodyObj);
        if (route) {
          try {
            const res = await window.__TAURI__.core.invoke(route.cmd, route.args);
            return makeJsonResponse(res, 200);
          } catch (err) {
            return makeJsonResponse({ detail: String(err || 'Error interno Rust') }, 400);
          }
        }
        return makeJsonResponse({ detail: `Ruta no implementada en Tauri: ${urlStr}` }, 501);
      }
      return nativeFetch(input, init);
    };
  }

  window.HadronApi = {
    detectRuntime,
    resolveTauriRoute,
    isDesktopNative: () => {
      const rt = detectRuntime();
      return rt === 'tauri' || rt === 'pywebview';
    }
  };
})();
