/**
 * src-web/js/hadron_api_bridge.js
 * HADRON v1.0.1 — Puente Transparente de Transporte (Tauri 2.0 Rust invoke / FastAPI local).
 * - Windows / macOS: intercepta fetch('/api/...') hacia Rust y muestra selector inicial de carpeta de datos.
 * - Android: guarda backups locales + abre hoja nativa de compartir/descargar .ZIP y restaura vía selector de archivos por bytes.
 */
(function () {
  'use strict';

  let firstRunPromptShown = false;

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

  function base64ToUint8Array(b64) {
    const bin = atob(b64);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  async function shareOrDownloadZip(filename, zipBase64) {
    try {
      const bytes = base64ToUint8Array(zipBase64);
      const blob = new Blob([bytes], { type: 'application/zip' });
      const file = new File([blob], filename || 'BACKUP_HADRON.zip', { type: 'application/zip' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: 'Backup HADRON',
          text: 'Respaldo local de cartera HADRON',
          files: [file]
        });
        return 'shared';
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename || 'BACKUP_HADRON.zip';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        a.remove();
        URL.revokeObjectURL(url);
      }, 2000);
      return 'downloaded';
    } catch (e) {
      return 'local_only';
    }
  }

  function pickZipAndRestoreViaBytes() {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.zip,application/zip';
      input.style.display = 'none';
      document.body.appendChild(input);

      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        input.remove();
        resolve(val);
      };

      input.addEventListener('change', async () => {
        const file = input.files && input.files[0];
        if (!file) {
          done({ status: 'cancelled' });
          return;
        }
        try {
          const buf = await file.arrayBuffer();
          const b64 = arrayBufferToBase64(buf);
          const res = await window.__TAURI__.core.invoke('cmd_backup_restore_bytes', {
            filename: file.name || 'backup.zip',
            zipBase64: b64
          });
          done(res);
        } catch (err) {
          done({ detail: String(err || 'Error restaurando ZIP en Android') });
        }
      });

      window.addEventListener('focus', () => {
        setTimeout(() => {
          if (!settled && (!input.files || !input.files.length)) {
            done({ status: 'cancelled' });
          }
        }, 600);
      }, { once: true });

      input.click();
    });
  }

  function showFirstRunWorkspaceModal(defaultDir) {
    if (firstRunPromptShown || typeof document === 'undefined') return;
    firstRunPromptShown = true;

    const overlay = document.createElement('div');
    overlay.id = 'hadronFirstRunWorkspaceModal';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,0.72);backdrop-filter:blur(6px);z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px;';
    overlay.innerHTML = `
      <div style="background:#ffffff;color:#0f172a;max-width:520px;width:100%;border-radius:16px;padding:24px;box-shadow:0 24px 60px rgba(0,0,0,0.35);font-family:system-ui,-apple-system,sans-serif;">
        <h2 style="margin:0 0 8px 0;font-size:20px;font-weight:700;">Elegí dónde guardar tus datos de HADRON</h2>
        <p style="margin:0 0 14px 0;font-size:14px;line-height:1.5;color:#475569;">
          Tus propiedades, clientes, tareas y backups se guardan 100% en tu computadora. Podés elegir cualquier carpeta (o un pendrive) o usar la carpeta recomendada en Documentos.
        </p>
        <div style="background:#f1f5f9;border:1px solid #cbd5e1;border-radius:10px;padding:10px 12px;font-size:12px;color:#334155;margin-bottom:18px;word-break:break-all;">
          <strong>Carpeta por defecto:</strong><br>${String(defaultDir || '')}
        </div>
        <div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;">
          <button id="hadronBtnUseDefaultWs" style="padding:10px 16px;border-radius:10px;border:1px solid #cbd5e1;background:#f8fafc;color:#0f172a;font-weight:600;cursor:pointer;">
            Usar Documentos
          </button>
          <button id="hadronBtnPickCustomWs" style="padding:10px 18px;border-radius:10px;border:none;background:#2563eb;color:#ffffff;font-weight:600;cursor:pointer;">
            Elegir otra carpeta...
          </button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const saveAndClose = async (chosenPath) => {
      try {
        await window.__TAURI__.core.invoke('cmd_save_config', {
          payload: { workspace_dir: chosenPath, first_run_configured: true }
        });
        overlay.remove();
        window.location.reload();
      } catch (err) {
        alert('No se pudo guardar la carpeta elegida: ' + String(err));
      }
    };

    document.getElementById('hadronBtnUseDefaultWs').addEventListener('click', () => {
      saveAndClose(defaultDir || '');
    });

    document.getElementById('hadronBtnPickCustomWs').addEventListener('click', async () => {
      try {
        const picked = await window.__TAURI__.core.invoke('cmd_pick_folder', {});
        if (picked && picked.status === 'ok' && picked.path) {
          await saveAndClose(picked.path);
        }
      } catch (err) {
        alert('No se pudo abrir el selector de carpetas: ' + String(err));
      }
    });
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
            let res = await window.__TAURI__.core.invoke(route.cmd, route.args);

            // Desktop first-run: preguntar dónde guardar la carpeta de datos
            if (route.cmd === 'cmd_load_state' && res && res.config && res.config.needs_workspace_setup && !res.config.is_mobile) {
              setTimeout(() => showFirstRunWorkspaceModal(res.config.default_workspace_dir || res.config.workspace_dir), 350);
            }

            // Android backup export: guardar local + abrir ventana compartir / descargar .ZIP
            if (route.cmd === 'cmd_backup_export' && res && res.zip_base64) {
              const shareMode = await shareOrDownloadZip(res.filename, res.zip_base64);
              res = Object.assign({}, res, { share_mode: shareMode });
              delete res.zip_base64;
            }

            // Android backup restore: usar selector de archivos del teléfono y enviar bytes a Rust
            if (route.cmd === 'cmd_backup_restore' && res && res.status === 'use_file_picker') {
              const restored = await pickZipAndRestoreViaBytes();
              if (restored && restored.detail) {
                return makeJsonResponse(restored, 400);
              }
              return makeJsonResponse(restored, 200);
            }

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
