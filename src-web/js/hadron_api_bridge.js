/**
 * src-web/js/hadron_api_bridge.js
 * HADRON v1.0.2 — Puente Transparente de Transporte + Auditor de Contratos (Realizado vs. Esperado).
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

  function logContractAudit(action, expected, actual, status) {
    if (detectRuntime() !== 'tauri') return;
    try {
      window.__TAURI__.core.invoke('cmd_log_client', {
        payload: { action, expected, actual, status: status || 'OK' }
      }).catch(() => {});
    } catch (_) {}
  }

  async function fetchLiveDollarOfficial(nativeFetch) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const r = await nativeFetch('https://dolarapi.com/v1/dolares/oficial', { signal: controller.signal });
      clearTimeout(timer);
      if (r && r.ok) {
        const d = await r.json();
        const buy = Number(d.compra) || 0;
        const sell = Number(d.venta) || 0;
        const avg = (buy > 0 && sell > 0) ? Math.round((buy + sell) / 2) : (sell || buy);
        if (avg > 0) {
          const payload = {
            status: 'ok',
            avg,
            buy,
            sell,
            source: 'DolarAPI Oficial',
            updated_at: d.fechaActualizacion || new Date().toISOString()
          };
          // Persistir caché local para uso offline
          window.__TAURI__.core.invoke('cmd_save_config', { payload: { dollar_cache: payload } }).catch(() => {});
          logContractAudit('DOLLAR_OFFICIAL', 'Obtener cotización oficial > 0 y guardar caché', `avg=${avg} (compra=${buy}, venta=${sell})`, 'OK');
          return payload;
        }
      }
    } catch (_) {
      clearTimeout(timer);
    }
    // Fallback a caché local guardada en Rust
    const cached = await window.__TAURI__.core.invoke('cmd_dollar_official', {});
    logContractAudit('DOLLAR_OFFICIAL', 'Cotización en vivo o caché local > 0', `Usando caché local: avg=${cached && cached.avg}`, (cached && Number(cached.avg) > 0) ? 'WARNING' : 'CONTRACT_MISMATCH');
    return cached;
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
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(10,12,18,0.94);backdrop-filter:blur(10px);z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:24px;';
    overlay.innerHTML = `
      <div style="background:#1c1c1e;color:#f5f5f7;max-width:540px;width:100%;border-radius:20px;padding:28px;border:1px solid rgba(255,255,255,0.14);box-shadow:0 30px 80px rgba(0,0,0,0.65);font-family:system-ui,-apple-system,sans-serif;">
        <div style="font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#0a84ff;margin-bottom:6px;">Configuración inicial de HADRON</div>
        <h2 style="margin:0 0 10px 0;font-size:21px;font-weight:700;color:#ffffff;">¿Dónde querés guardar tu carpeta de datos?</h2>
        <p style="margin:0 0 16px 0;font-size:13.5px;line-height:1.55;color:#aeaeb2;">
          Todavía no se creó ninguna carpeta en tu PC. Elegí dónde guardar tus propiedades, clientes, tareas y backups locales (podés usar cualquier carpeta o un pendrive).
        </p>
        <div style="background:#2c2c2e;border:1px solid rgba(255,255,255,0.1);border-radius:12px;padding:12px 14px;font-size:12px;color:#d1d1d6;margin-bottom:20px;word-break:break-all;">
          <strong style="color:#ffffff;">Opción rápida (Documentos):</strong><br>${String(defaultDir || '')}
        </div>
        <div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;">
          <button id="hadronBtnUseDefaultWs" style="padding:10px 16px;border-radius:10px;border:1px solid rgba(255,255,255,0.18);background:#2c2c2e;color:#ffffff;font-weight:600;cursor:pointer;">
            Usar Documentos
          </button>
          <button id="hadronBtnPickCustomWs" style="padding:10px 18px;border-radius:10px;border:none;background:#0a84ff;color:#ffffff;font-weight:600;cursor:pointer;">
            Elegir carpeta...
          </button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const saveDefaultAndReload = async () => {
      try {
        await window.__TAURI__.core.invoke('cmd_save_config', {
          payload: { workspace_dir: defaultDir || '', first_run_configured: true }
        });
        overlay.remove();
        window.location.reload();
      } catch (err) {
        alert('No se pudo inicializar la carpeta: ' + String(err));
      }
    };

    document.getElementById('hadronBtnUseDefaultWs').addEventListener('click', saveDefaultAndReload);

    document.getElementById('hadronBtnPickCustomWs').addEventListener('click', async () => {
      try {
        // cmd_pick_folder ya persiste workspace_dir y crea la carpeta elegida
        const picked = await window.__TAURI__.core.invoke('cmd_pick_folder', {});
        if (picked && picked.status === 'ok' && picked.path) {
          overlay.remove();
          window.location.reload();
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
    if (url === '/api/open-path' && m === 'POST') return {
      cmd: 'cmd_open_path',
      args: {
        path: (bodyObj && bodyObj.path) || '',
        reveal: Boolean(bodyObj && bodyObj.reveal)
      }
    };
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
            // Dólar oficial en vivo con caché local
            if (route.cmd === 'cmd_dollar_official') {
              const rateData = await fetchLiveDollarOfficial(nativeFetch);
              return makeJsonResponse(rateData, 200);
            }

            let res = await window.__TAURI__.core.invoke(route.cmd, route.args);

            // Verificación de contratos en tiempo real
            if (route.cmd === 'cmd_create_property') {
              const okContract = res && res.property && Array.isArray(res.properties);
              if (!okContract) {
                logContractAudit('CREATE_PROPERTY', 'Respuesta con property y array properties', 'Falta properties en respuesta', 'CONTRACT_MISMATCH');
              }
            }

            if (route.cmd === 'cmd_open_path') {
              const expected = route.args.reveal ? 'Abrir carpeta en Explorador con archivo seleccionado' : 'Abrir archivo con app predeterminada';
              logContractAudit('OPEN_PATH', expected, `path=${route.args.path} reveal=${route.args.reveal}`, 'OK');
            }

            // Desktop first-run: pantalla bloqueante ANTES de crear Documentos
            if (route.cmd === 'cmd_load_state' && res && res.config && res.config.needs_workspace_setup && !res.config.is_mobile) {
              showFirstRunWorkspaceModal(res.config.default_workspace_dir || res.config.workspace_dir);
            }

            // Android backup export: guardar local + abrir ventana compartir / descargar .ZIP
            if (route.cmd === 'cmd_backup_export' && res && res.zip_base64) {
              const shareMode = await shareOrDownloadZip(res.filename, res.zip_base64);
              res = Object.assign({}, res, { share_mode: shareMode });
              delete res.zip_base64;
            }

            // Android backup restore: selector nativo + bytes a Rust
            if (route.cmd === 'cmd_backup_restore' && res && res.status === 'use_file_picker') {
              const restored = await pickZipAndRestoreViaBytes();
              if (restored && restored.detail) {
                return makeJsonResponse(restored, 400);
              }
              return makeJsonResponse(restored, 200);
            }

            return makeJsonResponse(res, 200);
          } catch (err) {
            logContractAudit(route.cmd.toUpperCase(), 'Ejecución exitosa del comando Rust', String(err || 'Error interno Rust'), 'ERROR');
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
    logContractAudit,
    isDesktopNative: () => {
      const rt = detectRuntime();
      return rt === 'tauri' || rt === 'pywebview';
    }
  };
})();
