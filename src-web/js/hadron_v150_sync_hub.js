/**
 * src-web/js/hadron_v150_sync_hub.js
 * HADRON v1.5.1 — Centro de Sincronización Automática P2P (Iroh QUIC E2E) + Respaldo .ZIP
 */
(function () {
  'use strict';

  const LS_LAST_SYNC = 'hadron_v150_last_sync_at';
  let activePreview = null;
  let lastKnownRemoteSeq = null;
  let globalP2pPollTimer = null;
  let p2pEventBound = false;
  let qrScanStream = null;
  let qrScanTimer = null;

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToastMsg(msg, isErr) {
    if (typeof window.showToast === 'function') {
      window.showToast(msg, isErr ? 'error' : 'success');
      return;
    }
    if (window.HadronApp?.toast) {
      window.HadronApp.toast(msg, isErr ? 'error' : 'success');
    }
  }

  function mountSyncSubtab() {
    const secArchivos = document.getElementById('sectionArchivos');
    if (!secArchivos || document.getElementById('archivosSyncPane')) return;

    const existingChildren = Array.from(secArchivos.children);
    const mainPane = document.createElement('div');
    mainPane.id = 'archivosMainPane';
    mainPane.className = 'space-y-2.5';
    existingChildren.forEach((child) => mainPane.appendChild(child));

    const syncPane = document.createElement('div');
    syncPane.id = 'archivosSyncPane';
    syncPane.className = 'hidden space-y-3';
    syncPane.innerHTML =
      `<div class="flex items-center justify-end px-1 text-[11px] text-[#98989d]"><span id="syncLastStamp"></span></div>` +
      buildSyncPaneHtml();

    secArchivos.appendChild(mainPane);
    secArchivos.appendChild(syncPane);

    const switchArchSubtab = (target) => {
      const mode = target === 'sync' ? 'sync' : 'files';
      mainPane.classList.toggle('hidden', mode !== 'files');
      syncPane.classList.toggle('hidden', mode !== 'sync');
      document.querySelectorAll('[data-nav-arch-view]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-nav-arch-view') === mode);
      });
      if (mode === 'sync') {
        refreshSyncUiState();
        refreshP2pStatus();
      }
      if (window.HadronMobileShell?.syncChrome) setTimeout(() => window.HadronMobileShell.syncChrome(), 20);
    };
    window._hadronSwitchArchivosSubtab = switchArchSubtab;

    document.querySelectorAll('[data-nav-arch-view]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const mode = btn.getAttribute('data-nav-arch-view');
        if (typeof window.switchMainTab === 'function') window.switchMainTab('archivos');
        else document.querySelector('[data-main-tab="archivos"]')?.click();
        switchArchSubtab(mode);
        document.getElementById('navArchivosDropdown')?.classList.remove('open');
      });
    });

    wireSyncPaneEvents(syncPane);
    refreshSyncUiState();
    startGlobalP2pWatcher();
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      try { window.lucide.createIcons(); } catch (_) {}
    }
  }

  function buildSyncPaneHtml() {
    return `
      <!-- BLOQUE 1: Sincronización Automática P2P (Wi-Fi e Internet) -->
      <div id="hadronP2pSyncCard" class="cu-card p-5 space-y-4 border border-[#0a84ff]/25">
        <div class="flex items-center justify-between gap-3 flex-wrap">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-xl bg-[#0a84ff]/15 text-[#64d2ff] flex items-center justify-center shrink-0">
              <i data-lucide="refresh-cw" class="w-4 h-4"></i>
            </div>
            <div>
              <h2 class="text-sm font-semibold text-white">Sincronización Automática (Wi-Fi e Internet)</h2>
              <div class="text-[11px] text-[#98989d]">Directo entre tus dispositivos con cifrado de extremo a extremo, sin servidores de datos ni apps externas.</div>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <span id="p2pStatusPill" class="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white/10 text-[#aeaeb2] border border-white/15 shrink-0">
              Iniciando...
            </span>
          </div>
        </div>

        <div class="flex items-center justify-between gap-3 flex-wrap rounded-xl bg-white/[0.03] border border-white/10 px-3.5 py-2.5">
          <label class="flex items-center gap-2.5 text-xs text-[#e5e5ea] cursor-pointer select-none">
            <input id="p2pAutoSyncToggle" type="checkbox" checked class="accent-[#30d158] w-4 h-4" />
            <span><strong>Sincronizar automáticamente</strong> al abrir HADRON y al guardar cambios</span>
          </label>
          <button id="btnP2pSyncNow" type="button" class="cu-btn-primary px-3.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5">
            <i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i><span>Sincronizar ahora</span>
          </button>
        </div>

        <div id="p2pStatusMsg" class="hidden text-[11px] px-3 py-2 rounded-lg bg-black/35 border border-white/10 text-[#64d2ff]"></div>

        <!-- Dispositivos vinculados -->
        <div class="space-y-2">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-[#98989d]">Dispositivos vinculados</div>
          <div id="p2pPeersList" class="space-y-2 text-xs text-[#98989d]"></div>
        </div>

        <!-- Vinculación en 1 paso -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-1">
          <div class="cu-elevated p-4 space-y-3 border border-white/10 flex flex-col justify-between">
            <div class="space-y-1">
              <div class="text-[11px] font-semibold uppercase tracking-wider text-[#98989d]">1. Generar código en este equipo</div>
              <div class="text-[11px] text-[#aeaeb2]">Tocá el botón y pasá el código al otro dispositivo (PC o Android) para vincularlos de forma permanente.</div>
            </div>
            <div class="flex items-center gap-2">
              <input id="p2pDeviceNameInput" type="text" placeholder="Nombre de este equipo" class="cu-input flex-1 px-2.5 py-1.5 text-xs" />
              <button id="btnP2pCreateTicket" type="button" class="cu-btn-secondary px-3 py-1.5 text-xs font-semibold shrink-0 inline-flex items-center gap-1.5">
                <i data-lucide="key-round" class="w-3.5 h-3.5"></i><span>Generar código</span>
              </button>
            </div>
            <div id="p2pTicketBox" class="hidden rounded-xl bg-black/40 border border-[#30d158]/35 p-3 space-y-2.5">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[11px] font-semibold text-[#30d158]">Código y QR válidos por 15 min</span>
                <button id="btnP2pCopyTicket" type="button" class="cu-btn-primary px-2.5 py-1 text-[11px] font-semibold">Copiar código</button>
              </div>
              <div id="p2pTicketQrWrap" class="hidden flex flex-col items-center gap-1.5 py-1">
                <div id="p2pTicketQrSvg" class="p-2 rounded-xl bg-white shadow-lg inline-flex items-center justify-center"></div>
                <span class="text-[10px] text-[#98989d]">Escaneá este QR desde tu otro dispositivo con HADRON</span>
              </div>
              <textarea id="p2pTicketOutput" readonly rows="3" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" data-no-spellcheck="true" class="w-full bg-black/50 text-[#64d2ff] font-mono-code text-[10.5px] p-2 rounded-lg border border-white/10 resize-none focus:outline-none"></textarea>
            </div>
          </div>

          <div class="cu-elevated p-4 space-y-3 border border-white/10 flex flex-col justify-between">
            <div class="space-y-1">
              <div class="flex items-center justify-between gap-2">
                <div class="text-[11px] font-semibold uppercase tracking-wider text-[#98989d]">2. Vincular con otro equipo</div>
                <button id="btnP2pScanQr" type="button" class="cu-btn-secondary px-2.5 py-1 text-[11px] font-semibold inline-flex items-center gap-1.5">
                  <i data-lucide="qr-code" class="w-3.5 h-3.5"></i><span>Escanear QR</span>
                </button>
              </div>
              <div class="text-[11px] text-[#aeaeb2]">Escaneá el QR o pegá el código generado en tu otro dispositivo. Solo se hace una vez.</div>
            </div>
            <div id="p2pQrScannerBox" class="hidden rounded-xl bg-black/60 border border-[#0a84ff]/40 p-2.5 space-y-2">
              <div class="flex items-center justify-between text-[11px] text-[#64d2ff]">
                <span>Apuntá la cámara al código QR de HADRON</span>
                <button id="btnP2pCloseQrScan" type="button" class="text-xs px-2 py-0.5 rounded bg-white/10 text-white">Cerrar</button>
              </div>
              <video id="p2pQrVideo" playsinline muted class="w-full max-h-56 rounded-lg bg-black object-cover"></video>
            </div>
            <textarea id="p2pTicketInput" rows="3" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" data-no-spellcheck="true" placeholder="Pegá aquí el código hadron-p2p:v1:..." class="cu-input w-full px-2.5 py-2 text-[11px] font-mono-code resize-none"></textarea>
            <button id="btnP2pPairSubmit" type="button" class="cu-btn-green w-full py-2.5 px-4 text-xs font-semibold min-h-[40px] inline-flex items-center justify-center gap-2">
              <i data-lucide="link" class="w-4 h-4"></i><span>Vincular y sincronizar</span>
            </button>
          </div>
        </div>
      </div>

      <!-- BLOQUE 2: Respaldo Manual Offline (.ZIP) -->
      <details class="cu-card p-4 space-y-3">
        <summary class="flex items-center justify-between gap-2 cursor-pointer list-none select-none">
          <div class="flex items-center gap-2">
            <div class="w-7 h-7 rounded-lg bg-white/10 text-[#aeaeb2] flex items-center justify-center shrink-0">
              <i data-lucide="archive" class="w-3.5 h-3.5"></i>
            </div>
            <span class="text-xs font-semibold text-[#e5e5ea]">Respaldo manual offline (.ZIP)</span>
          </div>
          <span class="text-[11px] text-[#8e8e93]">Exportar / Restaurar archivo</span>
        </summary>
        <div class="pt-2 space-y-2">
          <div class="flex items-center gap-2">
            <span class="text-[11px] text-[#98989d] shrink-0">Clave opcional (.ZIP):</span>
            <input id="migBackupPasswordInput" type="password" autocomplete="new-password" placeholder="Vacío = sin cifrar" class="cu-input w-48 sm:w-56 text-xs py-1.5 px-2.5" />
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button id="btnMigDownloadZip" type="button" class="cu-btn-secondary py-2.5 px-4 text-xs font-semibold flex items-center justify-center gap-2 min-h-[42px]">
              <i data-lucide="download" class="w-4 h-4"></i>
              <span>Exportar respaldo (.ZIP)</span>
            </button>
            <button id="btnMigRestoreZip" type="button" class="cu-btn-secondary py-2.5 px-4 text-xs font-semibold flex items-center justify-center gap-2 min-h-[42px]">
              <i data-lucide="upload" class="w-4 h-4"></i>
              <span>Importar / Restaurar (.ZIP)</span>
            </button>
          </div>
        </div>
      </details>

      <!-- Diff Preview de 3 vías (para importación manual) -->
      <div id="syncDiffPreviewCard" class="hidden cu-card p-5 border border-[#0a84ff]/35 space-y-3">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <h3 class="text-sm font-semibold text-white">Vista previa antes de aplicar (Diff de 3 vías)</h3>
          <span id="syncPreviewMeta" class="text-[11px] font-mono-code text-[#64d2ff]"></span>
        </div>
        <div id="syncPreviewCounts" class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs"></div>
        <div class="space-y-1.5">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-[#98989d]">Módulos a incluir</div>
          <div id="syncModulesChecklist" class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs"></div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
          <label class="flex items-start gap-2 p-2.5 rounded-xl bg-white/[0.04] border border-white/10 cursor-pointer">
            <input type="radio" name="syncApplyStrategy" value="smart_merge" checked class="mt-0.5 accent-[#30d158]" />
            <span class="text-xs"><strong class="text-white">Fusión Inteligente</strong><br><span class="text-[10.5px] text-[#98989d]">Conserva siempre el registro más reciente.</span></span>
          </label>
          <label class="flex items-start gap-2 p-2.5 rounded-xl bg-white/[0.04] border border-white/10 cursor-pointer">
            <input type="radio" name="syncApplyStrategy" value="replace" class="mt-0.5 accent-[#ff9f0a]" />
            <span class="text-xs"><strong class="text-white">Reemplazar módulos</strong><br><span class="text-[10.5px] text-[#98989d]">Sobrescribe los módulos seleccionados.</span></span>
          </label>
        </div>
        <div class="flex items-center justify-end gap-2 pt-2 border-t border-white/10 flex-wrap">
          <button id="btnSyncCancelPreview" type="button" class="cu-btn-secondary px-4 py-2 text-xs font-semibold">Cancelar</button>
          <button id="btnSyncApply" type="button" class="cu-btn-primary px-5 py-2 text-xs font-semibold">Aplicar sincronización</button>
        </div>
      </div>
    `;
  }

  function setP2pMsg(msg, mode) {
    const box = document.getElementById('p2pStatusMsg');
    if (!box) return;
    if (!msg) {
      box.classList.add('hidden');
      return;
    }
    box.classList.remove('hidden');
    if (mode === true || mode === 'error') {
      box.style.color = '#ff6961';
    } else if (mode === 'offline' || mode === 'warn') {
      box.style.color = '#ff9f0a';
    } else {
      box.style.color = '#64d2ff';
    }
    box.textContent = msg;
  }

  function refreshSyncUiState() {
    const stamp = document.getElementById('syncLastStamp');
    if (stamp) {
      let last = '';
      try { last = localStorage.getItem(LS_LAST_SYNC) || ''; } catch (_) {}
      stamp.textContent = last ? `Última sincronización: ${last}` : '';
    }
  }

  function renderPairedPeers(peers, offlinePeers) {
    const listEl = document.getElementById('p2pPeersList');
    if (!listEl) return;
    if (!Array.isArray(peers) || !peers.length) {
      listEl.innerHTML = '<div class="rounded-xl bg-white/[0.03] border border-dashed border-white/15 px-3.5 py-3 text-[11.5px] text-[#8e8e93]">Todavía no hay dispositivos vinculados. Generá un código abajo y pegalo en tu otro equipo.</div>';
      return;
    }
    const offlineSet = new Set(Array.isArray(offlinePeers) ? offlinePeers : []);
    listEl.innerHTML = peers.map((p) => {
      const isOffline = offlineSet.has(p.device_name);
      const stateBadge = isOffline
        ? '<span class="ml-1.5 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-[#ff9f0a]/15 text-[#ff9f0a] border border-[#ff9f0a]/30">App cerrada / En espera</span>'
        : '';
      return `
      <div class="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/10">
        <div class="min-w-0">
          <div class="text-xs font-semibold text-white truncate flex items-center flex-wrap"><span>${escHtml(p.device_name || 'HADRON')}</span>${stateBadge}</div>
          <div class="text-[10.5px] text-[#8e8e93] font-mono-code truncate">ID ${escHtml(String(p.endpoint_id || '').slice(0, 14))}… · ${p.last_sync_at ? `Sync: ${escHtml(p.last_sync_at)}` : `Vinculado: ${escHtml(p.added_at || 'Hoy')}`}</div>
        </div>
        <button type="button" class="p2p-unpair-btn cu-btn-danger px-2.5 py-1 text-[11px] font-semibold shrink-0" data-eid="${escHtml(p.endpoint_id)}">Desvincular</button>
      </div>`;
    }).join('');

    listEl.querySelectorAll('.p2p-unpair-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const eid = btn.getAttribute('data-eid');
        if (!eid) return;
        btn.disabled = true;
        try {
          const res = await fetch('/api/p2p/unpair', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpointId: eid })
          });
          const data = await res.json();
          if (data.status === 'ok') {
            showToastMsg('Dispositivo desvinculado.');
            refreshP2pStatus();
          }
        } catch (err) {
          showToastMsg(`Error desvinculando: ${err}`, true);
        }
      });
    });
  }

  async function refreshP2pStatus() {
    try {
      const res = await fetch('/api/p2p/status');
      const data = await res.json();
      if (!data) return;

      const seq = Number(data.remote_update_seq || 0);
      if (lastKnownRemoteSeq === null) {
        lastKnownRemoteSeq = seq;
      } else if (seq > lastKnownRemoteSeq) {
        lastKnownRemoteSeq = seq;
        const nowStr = data.last_sync_at || new Date().toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });
        try { localStorage.setItem(LS_LAST_SYNC, nowStr); } catch (_) {}
        if (typeof window.HadronHotRefreshFromDisk === 'function') {
          window.HadronHotRefreshFromDisk({ silent: true });
        }
        showToastMsg('Cartera actualizada automáticamente desde otro dispositivo ✓');
      }

      const pill = document.getElementById('p2pStatusPill');
      if (pill) {
        if (data.syncing) {
          pill.textContent = 'Sincronizando...';
          pill.className = 'text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#0a84ff]/20 text-[#64d2ff] border border-[#0a84ff]/40 shrink-0';
        } else if (data.online) {
          pill.textContent = 'En línea · P2P';
          pill.className = 'text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#30d158]/15 text-[#30d158] border border-[#30d158]/35 shrink-0';
        } else {
          pill.textContent = 'Modo local / Conectando';
          pill.className = 'text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white/10 text-[#aeaeb2] border border-white/15 shrink-0';
        }
      }

      const nameIn = document.getElementById('p2pDeviceNameInput');
      if (nameIn && !nameIn.value && data.device_name) {
        nameIn.value = data.device_name;
      }
      const toggle = document.getElementById('p2pAutoSyncToggle');
      if (toggle && typeof data.auto_sync === 'boolean') {
        toggle.checked = data.auto_sync;
      }
      if (data.last_sync_at) {
        try { localStorage.setItem(LS_LAST_SYNC, data.last_sync_at); } catch (_) {}
        refreshSyncUiState();
      }
      const offlinePeers = Array.isArray(data.offline_peers) ? data.offline_peers : [];
      if (data.last_error) {
        setP2pMsg(data.last_error, 'error');
      } else if (offlinePeers.length) {
        setP2pMsg(`${offlinePeers.join(', ')} no tiene HADRON abierto en este momento. Se sincronizará automáticamente al volver a abrirse.`, 'offline');
      } else {
        setP2pMsg('', false);
      }
      renderPairedPeers(data.paired_peers || [], offlinePeers);
    } catch (_) {}
  }

  function startGlobalP2pWatcher() {
    if (!p2pEventBound && window.__TAURI__?.event?.listen) {
      p2pEventBound = true;
      window.__TAURI__.event.listen('hadron:p2p-changed', (ev) => {
        refreshP2pStatus();
        const kind = ev?.payload?.kind || '';
        if (kind === 'paired' && ev?.payload?.device_name) {
          showToastMsg(`Dispositivo vinculado: ${ev.payload.device_name} ✓`);
        } else if (kind === 'synced_applied' && typeof window.HadronHotRefreshFromDisk === 'function') {
          window.HadronHotRefreshFromDisk({ silent: true, force: true });
        }
      }).catch(() => {});
    }
    if (globalP2pPollTimer) return;
    refreshP2pStatus();
    globalP2pPollTimer = setInterval(refreshP2pStatus, 8000);
  }

  function stopQrScanner() {
    if (qrScanTimer) { clearInterval(qrScanTimer); qrScanTimer = null; }
    if (qrScanStream) {
      try { qrScanStream.getTracks().forEach((t) => t.stop()); } catch (_) {}
      qrScanStream = null;
    }
    const box = document.getElementById('p2pQrScannerBox');
    if (box) box.classList.add('hidden');
    const video = document.getElementById('p2pQrVideo');
    if (video) video.srcObject = null;
  }

  async function startQrScanner() {
    stopQrScanner();
    if (typeof window.BarcodeDetector === 'undefined') {
      setP2pMsg('Este dispositivo no soporta lectura nativa de QR en WebView. Copiá y pegá el código manualmente.', 'warn');
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setP2pMsg('No se pudo acceder a la cámara en este equipo.', 'error');
      return;
    }
    const box = document.getElementById('p2pQrScannerBox');
    const video = document.getElementById('p2pQrVideo');
    if (!box || !video) return;
    try {
      if (window.HadronAndroidBridge && typeof window.HadronAndroidBridge.hasCameraPermission === 'function') {
        if (!window.HadronAndroidBridge.hasCameraPermission()) {
          window.HadronAndroidBridge.requestCameraPermission();
          setP2pMsg('Aceptá el permiso de cámara en Android y volvé a tocar Escanear QR.', 'warn');
          return;
        }
      }
      qrScanStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false
      });
      video.srcObject = qrScanStream;
      await video.play();
      box.classList.remove('hidden');
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      qrScanTimer = setInterval(async () => {
        if (!video || video.readyState < 2) return;
        try {
          const codes = await detector.detect(video);
          const hit = (codes || []).find((c) => String(c.rawValue || '').trim().startsWith('hadron-p2p:v1:'));
          if (hit) {
            const ticketVal = String(hit.rawValue || '').trim();
            stopQrScanner();
            const input = document.getElementById('p2pTicketInput');
            if (input) input.value = ticketVal;
            showToastMsg('QR de HADRON detectado ✓ Vinculando...');
            document.getElementById('btnP2pPairSubmit')?.click();
          }
        } catch (_) {}
      }, 350);
    } catch (err) {
      stopQrScanner();
      setP2pMsg(`No se pudo abrir la cámara para escanear QR: ${err}`, 'error');
    }
  }

  function wireSyncPaneEvents(syncPane) {
    syncPane.querySelector('#p2pAutoSyncToggle')?.addEventListener('change', async (e) => {
      const enabled = Boolean(e.target && e.target.checked);
      try {
        await fetch('/api/p2p/auto-sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled })
        });
        showToastMsg(enabled ? 'Sincronización automática activada ✓' : 'Sincronización automática pausada');
      } catch (_) {}
    });

    syncPane.querySelector('#btnP2pCreateTicket')?.addEventListener('click', async () => {
      const btn = syncPane.querySelector('#btnP2pCreateTicket');
      const nameVal = (document.getElementById('p2pDeviceNameInput')?.value || '').trim();
      if (btn) btn.disabled = true;
      setP2pMsg('Generando código seguro P2P...', false);
      try {
        const res = await fetch('/api/p2p/ticket', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deviceName: nameVal || null })
        });
        const data = await res.json();
        if (data.detail || data.status !== 'ok') {
          setP2pMsg(data.detail || 'No se pudo generar el código', true);
          return;
        }
        const box = document.getElementById('p2pTicketBox');
        const out = document.getElementById('p2pTicketOutput');
        const qrWrap = document.getElementById('p2pTicketQrWrap');
        const qrSvg = document.getElementById('p2pTicketQrSvg');
        if (out) out.value = data.ticket || '';
        if (qrWrap && qrSvg && data.ticket && window.HadronQR?.renderSvg) {
          try {
            qrSvg.innerHTML = window.HadronQR.renderSvg(data.ticket, 200);
            qrWrap.classList.remove('hidden');
          } catch (_) {
            qrWrap.classList.add('hidden');
          }
        }
        if (box) box.classList.remove('hidden');
        setP2pMsg('Código y QR listos. Escaneá el QR o pegá el código en tu otro dispositivo con HADRON abierto.', false);
      } catch (err) {
        setP2pMsg(`Error generando código: ${err}`, true);
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    syncPane.querySelector('#btnP2pCopyTicket')?.addEventListener('click', async () => {
      const txt = document.getElementById('p2pTicketOutput')?.value || '';
      if (!txt) return;
      try {
        await navigator.clipboard.writeText(txt);
        showToastMsg('Código de vinculación copiado ✓');
      } catch (_) {
        const out = document.getElementById('p2pTicketOutput');
        if (out) { out.select(); document.execCommand('copy'); }
        showToastMsg('Código copiado ✓');
      }
    });

    syncPane.querySelector('#btnP2pScanQr')?.addEventListener('click', () => startQrScanner());
    syncPane.querySelector('#btnP2pCloseQrScan')?.addEventListener('click', () => stopQrScanner());

    syncPane.querySelector('#btnP2pPairSubmit')?.addEventListener('click', async () => {
      stopQrScanner();
      const input = document.getElementById('p2pTicketInput');
      const ticket = (input?.value || '').trim();
      if (!ticket) {
        setP2pMsg('Escaneá el QR o pegá primero el código generado en tu otro dispositivo.', true);
        return;
      }
      const btn = syncPane.querySelector('#btnP2pPairSubmit');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Vinculando y sincronizando...';
      }
      setP2pMsg('Estableciendo conexión cifrada P2P e igualando estado inicial...', false);
      try {
        const res = await fetch('/api/p2p/pair', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ticket })
        });
        const data = await res.json();
        if (data.detail || data.status !== 'ok') {
          setP2pMsg(data.detail || 'No se pudo vincular el dispositivo.', true);
          return;
        }
        if (input) input.value = '';
        const peerName = data.peer?.device_name || 'Dispositivo';
        if (Array.isArray(data.paired_peers)) {
          renderPairedPeers(data.paired_peers, []);
        }
        if (data.initial_synced) {
          setP2pMsg(`Vinculado con ${peerName} ✓ Ambos dispositivos quedaron igualados.`, false);
        } else if (data.initial_sync_started) {
          setP2pMsg(`Vinculado con ${peerName} ✓ Sincronizando datos en segundo plano...`, false);
        } else if (data.initial_sync_error) {
          setP2pMsg(`Vinculado con ${peerName}, pero la sincronización inicial demoró: ${data.initial_sync_error}. Tocá "Sincronizar ahora".`, 'warn');
        } else {
          setP2pMsg(`Vinculado con ${peerName} ✓`, false);
        }
        showToastMsg(`Vinculado con ${peerName} ✓`);
        await refreshP2pStatus();
        if (data.initial_synced && typeof window.HadronHotRefreshFromDisk === 'function') {
          window.HadronHotRefreshFromDisk({ silent: true, force: true });
        }
      } catch (err) {
        setP2pMsg(`Error al vincular: ${err}`, true);
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = '<i data-lucide="link" class="w-4 h-4"></i><span>Vincular y sincronizar</span>';
          if (window.lucide?.createIcons) try { window.lucide.createIcons(); } catch (_) {}
        }
      }
    });

    syncPane.querySelector('#btnP2pSyncNow')?.addEventListener('click', async () => {
      const btn = syncPane.querySelector('#btnP2pSyncNow');
      if (btn) btn.disabled = true;
      setP2pMsg('Sincronizando con dispositivos vinculados...', false);
      try {
        if (typeof window.HadronSyncLocalMetaBeforeBackup === 'function') {
          await window.HadronSyncLocalMetaBeforeBackup();
        }
        const res = await fetch('/api/p2p/sync-now', { method: 'POST' });
        const data = await res.json();
        if (data.detail) {
          setP2pMsg(data.detail, true);
          return;
        }
        if ((data.total_peers || 0) === 0) {
          setP2pMsg('Vinculá al menos un dispositivo primero.', false);
          return;
        }
        if ((data.synced_peers || 0) > 0) {
          setP2pMsg(`Sincronizado con ${data.synced_peers} dispositivo(s) ✓`, false);
          showToastMsg('Sincronización completada ✓');
          refreshP2pStatus();
          if (data.changed && typeof window.HadronHotRefreshFromDisk === 'function') {
            window.HadronHotRefreshFromDisk({ silent: true, force: true });
          }
        } else if (Array.isArray(data.errors) && data.errors.length) {
          setP2pMsg(data.errors[0], 'error');
        } else if (Array.isArray(data.offline_peers) && data.offline_peers.length) {
          setP2pMsg(`${data.offline_peers.join(', ')} tiene HADRON cerrado o sin conexión en este momento. Se sincronizará automáticamente cuando vuelva a estar activo.`, 'offline');
        } else {
          setP2pMsg('El otro equipo no tiene HADRON abierto en este momento.', 'offline');
        }
      } catch (err) {
        setP2pMsg(`Error al sincronizar: ${err}`, true);
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    // Respaldo manual offline (.ZIP) con cifrado opcional por contraseña
    syncPane.querySelector('#btnMigDownloadZip')?.addEventListener('click', async () => {
      const pwdEl = syncPane.querySelector('#migBackupPasswordInput');
      const pwd = pwdEl ? String(pwdEl.value || '').trim() : '';
      if (pwd && pwd.length < 4) {
        showToastMsg('La contraseña de cifrado debe tener al menos 4 caracteres.', true);
        return;
      }
      if (!pwd && typeof window.HadronExportBackupZip === 'function') {
        window.HadronExportBackupZip();
        return;
      }
      if (typeof window.HadronSyncLocalMetaBeforeBackup === 'function') {
        await window.HadronSyncLocalMetaBeforeBackup();
      }
      fetch('/api/backup/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: pwd || null })
      })
        .then((r) => r.json())
        .then((d) => {
          if (d && d.cancelled) return;
          if (d && d.detail) { showToastMsg(d.detail, true); return; }
          if (pwdEl) pwdEl.value = '';
          const tag = d && d.encrypted ? ' (cifrado 🔒)' : '';
          showToastMsg(d && d.filename ? `Respaldo creado${tag}: ${d.filename}` : `Respaldo generado${tag} ✓`);
        })
        .catch((e) => showToastMsg(`Error al generar respaldo: ${e}`, true));
    });

    syncPane.querySelector('#btnMigRestoreZip')?.addEventListener('click', () => {
      if (typeof window.HadronOpenSelectiveRestore === 'function') {
        window.HadronOpenSelectiveRestore();
      }
    });

    syncPane.querySelector('#btnSyncCancelPreview')?.addEventListener('click', () => {
      activePreview = null;
      document.getElementById('syncDiffPreviewCard')?.classList.add('hidden');
    });

    syncPane.querySelector('#btnSyncApply')?.addEventListener('click', async () => {
      if (!activePreview) return;
      const selectedModules = Array.from(syncPane.querySelectorAll('.sync-mod-chk:checked')).map((c) => c.value);
      if (!selectedModules.length) {
        showToastMsg('Seleccioná al menos un módulo para sincronizar.', true);
        return;
      }
      const strategy = syncPane.querySelector('input[name="syncApplyStrategy"]:checked')?.value || 'smart_merge';
      const applyBtn = syncPane.querySelector('#btnSyncApply');
      if (applyBtn) { applyBtn.disabled = true; applyBtn.textContent = 'Aplicando...'; }
      try {
        const resp = await fetch('/api/sync/apply-zip', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ zipPath: activePreview.zip_path || '', modules: selectedModules, mode: strategy })
        });
        const out = await resp.json();
        if (out.detail || out.status !== 'ok') {
          showToastMsg(out.detail || 'Error al aplicar el respaldo', true);
          return;
        }
        if (Array.isArray(out.spell_custom_dict) && window.HadronSpellcheck?.importCustomDict) {
          window.HadronSpellcheck.importCustomDict(out.spell_custom_dict, true);
        }
        activePreview = null;
        document.getElementById('syncDiffPreviewCard')?.classList.add('hidden');
        showToastMsg('Respaldo aplicado con éxito ✓ Recargando...');
        setTimeout(() => window.location.reload(), 900);
      } catch (err) {
        showToastMsg(`Error aplicando respaldo: ${err}`, true);
      } finally {
        if (applyBtn) { applyBtn.disabled = false; applyBtn.textContent = 'Aplicar sincronización'; }
      }
    });
  }

  window._hadronRefreshP2pStatus = refreshP2pStatus;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountSyncSubtab);
  } else {
    mountSyncSubtab();
  }
})();
