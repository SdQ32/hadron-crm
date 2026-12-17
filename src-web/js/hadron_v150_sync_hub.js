/**
 * src-web/js/hadron_v150_sync_hub.js
 * HADRON v1.5.0 (Sprint 6) — Centro de Sincronización Híbrida On-Demand (PC ↔ Android)
 *
 * Funcionalidades:
 *  - Subpestaña "🔄 Sincronización" dentro de "Archivos y Exportaciones" (#sectionArchivos).
 *  - Modo Híbrido (Paquete .ZIP / Nube Personal + Carpeta Compartida / LAN Wi-Fi).
 *  - Política móvil de fotos: "Solo Wi-Fi" (default) vs "Wi-Fi + Datos móviles"
 *    (los datos livianos SQLite/CRM/Notas siempre se sincronizan incluso con datos móviles).
 *  - Push (.ZIP firmado SHA-256) y Pull con Diff Preview de 3 vías (sin modificar disco
 *    hasta confirmar) + Fusión Inteligente (smart_merge) que protege registros locales más nuevos.
 */
(function () {
  'use strict';

  const LS_PHOTO_POLICY = 'hadron_v150_sync_photo_policy'; // 'wifi_only' | 'wifi_and_cellular'
  const LS_SYNC_MODE = 'hadron_v150_sync_hybrid_mode';     // 'cloud_zip' | 'lan_folder'
  const LS_LAST_SYNC = 'hadron_v150_last_sync_at';

  let activePreview = null; // Último Diff Preview recibido (incluye zip_path o _mobile_zip_base64)

  function getPhotoPolicy() {
    try {
      return localStorage.getItem(LS_PHOTO_POLICY) || 'wifi_only';
    } catch (_) {
      return 'wifi_only';
    }
  }

  function setPhotoPolicy(val) {
    try { localStorage.setItem(LS_PHOTO_POLICY, val); } catch (_) {}
  }

  function getSyncMode() {
    try {
      return localStorage.getItem(LS_SYNC_MODE) || 'cloud_zip';
    } catch (_) {
      return 'cloud_zip';
    }
  }

  function setSyncMode(val) {
    try { localStorage.setItem(LS_SYNC_MODE, val); } catch (_) {}
  }

  function getNetworkInfo() {
    if (window.HadronAndroidNative && typeof window.HadronAndroidNative.getNetworkStatus === 'function') {
      return window.HadronAndroidNative.getNetworkStatus();
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { mode: 'offline', label: 'Sin conexión' };
    }
    return { mode: 'wifi', label: 'En línea' };
  }

  function shouldSkipPhotosByPolicy() {
    const policy = getPhotoPolicy();
    if (policy !== 'wifi_only') return false;
    const net = getNetworkInfo();
    return net.mode === 'cellular';
  }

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
    const statusEl = document.getElementById('syncStatusBanner');
    if (statusEl) {
      statusEl.classList.remove('hidden');
      statusEl.textContent = msg;
    }
  }

  // =========================================================================
  // 1. INYECCIÓN DE SUBPESTAÑAS DENTRO DE #sectionArchivos
  // =========================================================================
  function mountSyncSubtab() {
    const secArchivos = document.getElementById('sectionArchivos');
    if (!secArchivos || document.getElementById('archivosSubtabBar')) return;

    // Agrupar el contenido existente de #sectionArchivos dentro de #archivosMainPane
    const existingChildren = Array.from(secArchivos.children).filter(
      (el) => el.id !== 'hadronAndroidStorageCard'
    );
    const mainPane = document.createElement('div');
    mainPane.id = 'archivosMainPane';
    mainPane.className = 'space-y-2.5';
    existingChildren.forEach((child) => mainPane.appendChild(child));

    // Panel de Sincronización y Backups (el selector vive en el desplegable superior de Archivos y Exportaciones)
    const syncPane = document.createElement('div');
    syncPane.id = 'archivosSyncPane';
    syncPane.className = 'hidden space-y-3';
    syncPane.innerHTML = `<div class="flex items-center justify-end px-1 text-[11px] text-[#98989d]"><span id="syncLastStamp"></span></div>` + buildSyncPaneHtml();

    secArchivos.appendChild(mainPane);
    secArchivos.appendChild(syncPane);

    // Switch de subpestañas
        const switchArchSubtab = (target) => {
      const mode = target === 'sync' ? 'sync' : 'files';
      mainPane.classList.toggle('hidden', mode !== 'files');
      syncPane.classList.toggle('hidden', mode !== 'sync');
      document.querySelectorAll('[data-nav-arch-view]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-nav-arch-view') === mode);
      });
      if (mode === 'sync') { refreshSyncUiState(); if (typeof window._hadronRefreshLanStatus === 'function') window._hadronRefreshLanStatus(); }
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
  }

  function buildSyncPaneHtml() {
    return `
      <!-- BLOQUE 1: Paquete de Migración Completo y Backups (.ZIP) -->
      <div class="cu-card p-5 space-y-4">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="space-y-1">
            <div class="flex items-center gap-2 flex-wrap">
              <h2 class="text-base font-semibold text-white">Paquete de Migración Completo y Backups (.ZIP)</h2>
              <span class="text-[10px] font-mono-code px-2 py-0.5 rounded-full bg-[#30d158]/15 text-[#30d158] border border-[#30d158]/30">Estado 100% Completo</span>
            </div>
            <p class="text-xs text-[#98989d] leading-relaxed">
              Respaldá o migrá el estado completo del programa a otro equipo: base de datos SQLite (propiedades, clientes, consultas, agenda, tareas, calendario y metas), datos de la inmobiliaria y matrícula, diccionario personal, notas <code>.md</code> y fotografías.
            </p>
          </div>
          <span class="text-[10.5px] font-medium px-2.5 py-1 rounded-full bg-[#30d158]/12 text-[#30d158] border border-[#30d158]/30 shrink-0">
            🗜️ Compresión en frío automática activa
          </span>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <button id="btnMigDownloadZip" type="button" class="cu-btn-primary py-3 px-4 text-xs font-semibold flex items-center justify-center gap-2 min-h-[46px]">
            <span>⬇️</span><span>Bajar paquete de migración (.ZIP)</span>
          </button>
          <button id="btnMigUploadZip" type="button" class="cu-btn-secondary py-3 px-4 text-xs font-semibold flex items-center justify-center gap-2 min-h-[46px]">
            <span>⬆️</span><span>Subir paquete de migración (.ZIP)</span>
          </button>
          <button id="btnMigSelectiveRestore" type="button" class="cu-btn-secondary py-3 px-4 text-xs font-semibold flex items-center justify-center gap-2 min-h-[46px] text-[#64d2ff]">
            <span>🧩</span><span>Recuperación selectiva por módulo</span>
          </button>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
          <div class="rounded-xl border border-[#ff9f0a]/30 bg-[#ff9f0a]/10 px-3.5 py-2.5 text-[11px] leading-relaxed text-[#ffd699]">
            <strong>Recomendación:</strong> guardá tus paquetes de migración fuera de la carpeta de datos (Escritorio, Documentos o nube) para mantener un respaldo independiente ante reinstalaciones.
          </div>
          <div class="rounded-xl border border-[#30d158]/25 bg-[#30d158]/8 px-3.5 py-2.5 text-[11px] leading-relaxed text-[#b9f6ca]">
            <strong>Ahorro automático de espacio:</strong> al descartar fotos o marcar una propiedad como <em>Vendida</em>, los originales pesados se archivan en un <code>.zip</code> ultra comprimido dentro de <code>archivo_frio/</code> dejando miniaturas livianas visibles en la galería. Si volvés a activarlas, el original HD se restaura solo.
          </div>
        </div>
      </div>

      <!-- BLOQUE 2: Servidor Local LAN — Envío Directo por Wi-Fi (PC ↔ Android) -->
      <div id="hadronLanSyncCard" class="cu-card p-5 space-y-4 border border-[#64d2ff]/25">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="space-y-1">
            <div class="flex items-center gap-2 flex-wrap">
              <h2 class="text-base font-semibold text-white">Servidor Local LAN — Envío Directo por Wi-Fi</h2>
              <span class="text-[10px] font-mono-code px-2 py-0.5 rounded-full bg-[#64d2ff]/15 text-[#64d2ff] border border-[#64d2ff]/30">Estilo LocalSend / Blip</span>
            </div>
            <p class="text-xs text-[#98989d] leading-relaxed">
              Enviá tu cartera directamente entre PC y Android en la misma red Wi-Fi sin pasar por internet. Protegido con <strong>PIN efímero por sesión</strong>, <strong>filtro exclusivo de red privada</strong>, <strong>SHA-256</strong> y <strong>confirmación manual con Diff Preview</strong>.
            </p>
          </div>
          <span id="lanServerStatusPill" class="text-[10.5px] font-semibold px-2.5 py-1 rounded-full bg-white/10 text-[#aeaeb2] border border-white/15 shrink-0">
            Receptor apagado
          </span>
        </div>

        <!-- Transferencias entrantes pendientes de confirmación manual -->
        <div id="lanPendingWrap" class="hidden space-y-2"></div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <!-- Columna Izquierda: Recibir en este dispositivo -->
          <div class="cu-elevated p-4 space-y-3 border border-white/10">
            <div class="flex items-center justify-between gap-2">
              <div class="text-[11px] font-semibold uppercase tracking-wider text-[#98989d]">1. Recibir en este dispositivo</div>
              <span class="text-[10px] text-[#30d158]">Apagado automático 15 min</span>
            </div>

            <div class="flex flex-wrap gap-2">
              <button id="btnLanStart" type="button" class="cu-btn-primary flex-1 py-2.5 px-3 text-xs font-semibold min-h-[42px]">
                📡 Activar Receptor LAN
              </button>
              <button id="btnLanStop" type="button" class="hidden cu-btn-secondary flex-1 py-2.5 px-3 text-xs font-semibold min-h-[42px] text-[#ff453a]">
                ⏹️ Detener Receptor
              </button>
            </div>

            <div id="lanReceiverInfoBox" class="hidden rounded-xl bg-black/35 border border-[#30d158]/35 p-3 space-y-2">
              <div class="flex items-center justify-between gap-2 text-xs">
                <span class="text-[#98989d]">Dirección local:</span>
                <span id="lanReceiverAddr" class="font-mono-code font-bold text-[#64d2ff]">—</span>
              </div>
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs text-[#98989d]">PIN de sesión (6 dígitos):</span>
                <span id="lanReceiverPin" class="font-mono-code text-lg font-extrabold tracking-[0.2em] text-[#30d158] bg-[#30d158]/10 px-3 py-0.5 rounded-lg border border-[#30d158]/30">------</span>
              </div>
              <div class="text-[10.5px] text-[#aeaeb2] leading-snug">
                🔒 Solo acepta conexiones de tu Wi-Fi local (RFC1918), bloquea tras 5 intentos fallidos y nunca modifica tu base sin que confirmes el Diff Preview.
              </div>
            </div>
          </div>

          <!-- Columna Derecha: Descubrir y Enviar a otro dispositivo -->
          <div class="cu-elevated p-4 space-y-3 border border-white/10">
            <div class="flex items-center justify-between gap-2">
              <div class="text-[11px] font-semibold uppercase tracking-wider text-[#98989d]">2. Enviar a otro dispositivo HADRON</div>
              <button id="btnLanDiscover" type="button" class="cu-btn-secondary px-2.5 py-1 text-[11px] font-semibold">
                🔍 Buscar en Wi-Fi
              </button>
            </div>

            <div id="lanPeersList" class="space-y-1.5 text-xs text-[#98989d]">
              <div class="text-[11px] text-[#8e8e93]">Tocá <strong>Buscar en Wi-Fi</strong> para detectar dispositivos con Receptor LAN activo, o ingresá la IP y puerto manualmente.</div>
            </div>

            <div class="grid grid-cols-12 gap-2">
              <input id="lanTargetIp" type="text" placeholder="IP local (ej. 192.168.1.25)" class="cu-input col-span-6 px-2.5 py-2 text-xs font-mono-code" />
              <input id="lanTargetPort" type="number" placeholder="Puerto" class="cu-input col-span-3 px-2.5 py-2 text-xs font-mono-code" />
              <input id="lanTargetPin" type="text" maxlength="6" inputmode="numeric" placeholder="PIN 6 díg." class="cu-input col-span-3 px-2.5 py-2 text-xs font-mono-code text-center" />
            </div>

            <button id="btnLanPushNow" type="button" class="cu-btn-green w-full py-2.5 px-4 text-xs font-semibold min-h-[42px]">
              ⚡ Enviar cartera ahora por Wi-Fi (Push LAN)
            </button>
            <div id="lanStatusMsg" class="hidden text-[11px] px-3 py-2 rounded-lg bg-black/35 border border-white/10 text-[#64d2ff]"></div>
          </div>
        </div>
      </div>

      <!-- BLOQUE 3: Sincronización Híbrida On-Demand (PC ↔ Android) -->
      <div class="cu-card p-5 space-y-4">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="space-y-1">
            <div class="flex items-center gap-2">
              <h2 class="text-base font-semibold text-white">Sincronización Híbrida On-Demand (PC ↔ Android)</h2>
              <span class="text-[10px] font-mono-code px-2 py-0.5 rounded-full bg-[#0a84ff]/15 text-[#64d2ff] border border-[#0a84ff]/30">Push &amp; Pull</span>
            </div>
            <p class="text-xs text-[#98989d] leading-relaxed">
              Sincronizá tus dispositivos cuando lo necesites con <strong>vista previa de diferencias (Diff Preview)</strong> antes de aplicar cambios, evitando conflictos y protegiendo siempre los registros más nuevos.
            </p>
          </div>
          <span class="hm-net-badge" data-hm-net-badge="1">En línea</span>
        </div>

        <!-- Selector de Modo Híbrido + Política de Fotos en Teléfono -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div class="cu-elevated p-3.5 space-y-2.5 border border-white/10">
            <div class="text-[11px] font-semibold uppercase tracking-wider text-[#98989d]">Canal de intercambio (Modo Híbrido)</div>
            <div class="grid grid-cols-2 gap-2">
              <button type="button" data-sync-mode="cloud_zip" class="sync-mode-btn px-3 py-2.5 rounded-xl border text-left text-xs transition">
                <div class="font-semibold text-white">☁️ Paquete / Nube</div>
                <div class="text-[10.5px] text-[#98989d] mt-0.5">Drive, OneDrive, WhatsApp o pendrive</div>
              </button>
              <button type="button" data-sync-mode="lan_folder" class="sync-mode-btn px-3 py-2.5 rounded-xl border text-left text-xs transition">
                <div class="font-semibold text-white">📡 Carpeta / LAN Wi-Fi</div>
                <div class="text-[10.5px] text-[#98989d] mt-0.5">Syncthing, Drive Desktop o red local</div>
              </button>
            </div>
            <p id="syncModeHint" class="text-[11px] text-[#aeaeb2] leading-relaxed"></p>
          </div>

          <div class="cu-elevated p-3.5 space-y-2.5 border border-white/10">
            <div class="flex items-center justify-between gap-2">
              <span class="text-[11px] font-semibold uppercase tracking-wider text-[#98989d]">Descarga de fotos en teléfono</span>
              <span class="text-[10px] text-[#30d158] font-medium">Datos livianos siempre activos</span>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <button type="button" data-photo-policy="wifi_only" class="sync-policy-btn px-3 py-2.5 rounded-xl border text-left text-xs transition">
                <div class="font-semibold text-white">📶 Solo Wi-Fi</div>
                <div class="text-[10.5px] text-[#98989d] mt-0.5">Ahorra datos móviles en fotos</div>
              </button>
              <button type="button" data-photo-policy="wifi_and_cellular" class="sync-policy-btn px-3 py-2.5 rounded-xl border text-left text-xs transition">
                <div class="font-semibold text-white">🌐 Wi-Fi + Datos</div>
                <div class="text-[10.5px] text-[#98989d] mt-0.5">Descarga fotos también en 4G/5G</div>
              </button>
            </div>
            <p class="text-[11px] text-[#aeaeb2] leading-relaxed">
              Propiedades (texto y precios), Clientes, Consultas, Agenda, Tareas y Notas <code>.md</code> se sincronizan siempre con cualquier conexión.
            </p>
          </div>
        </div>

        <!-- Acciones Push & Pull -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <button id="btnSyncPush" type="button" class="cu-btn-primary py-3 px-4 text-xs font-semibold flex items-center justify-center gap-2 min-h-[48px]">
            <span>⬆️</span><span>Push: Exportar paquete de sincronización (.ZIP)</span>
          </button>
          <button id="btnSyncPullPreview" type="button" class="cu-btn-green py-3 px-4 text-xs font-semibold flex items-center justify-center gap-2 min-h-[48px]">
            <span>⬇️</span><span>Pull: Analizar paquete (.ZIP) con Diff Preview</span>
          </button>
        </div>

        <div id="syncStatusBanner" class="hidden text-xs px-3.5 py-2.5 rounded-xl bg-[#0a84ff]/15 border border-[#0a84ff]/35 text-[#64d2ff]"></div>
      </div>

      <!-- Panel de Diff Preview (3 vías) — oculto hasta analizar un paquete entrante -->
      <div id="syncDiffPreviewCard" class="hidden cu-card p-5 space-y-4 border border-[#0a84ff]/40">
        <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
          <div>
            <h3 class="text-sm font-bold text-white">Vista Previa de Sincronización (Diff Preview)</h3>
            <div id="syncDiffMeta" class="text-[11px] text-[#98989d] font-mono-code mt-0.5"></div>
          </div>
          <div class="flex items-center gap-2">
            <span id="syncShaBadge" class="text-[11px] font-semibold px-2.5 py-1 rounded-full"></span>
            <button id="btnSyncCancelPreview" type="button" class="cu-btn-secondary px-3 py-1.5 text-xs">Cancelar</button>
          </div>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-xs text-left border-collapse">
            <thead class="text-[#98989d] border-b border-white/10 text-[11px]">
              <tr>
                <th class="py-2 px-2">Sincronizar</th>
                <th class="py-2 px-2 text-center">Local</th>
                <th class="py-2 px-2 text-center">Entrante</th>
                <th class="py-2 px-2 text-center text-[#30d158]">+ Nuevos</th>
                <th class="py-2 px-2 text-center text-[#64d2ff]">↑ Entrante más nuevo</th>
                <th class="py-2 px-2 text-center text-[#ff9f0a]">🛡️ Local protegido</th>
              </tr>
            </thead>
            <tbody id="syncDiffTableBody" class="divide-y divide-white/5"></tbody>
          </table>
        </div>

        <!-- Control de fotos y estrategia de resolución -->
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-white/10">
          <label class="cu-elevated p-3 flex items-start gap-2.5 cursor-pointer border border-white/10">
            <input id="chkSyncIncludePhotos" type="checkbox" class="accent-[#0a84ff] mt-0.5" checked />
            <div class="text-xs">
              <div class="font-semibold text-white">Incluir fotografías de propiedades (<span id="syncDiffPhotosLabel">0 fotos</span>)</div>
              <div id="syncPhotosPolicyNote" class="text-[11px] text-[#98989d] mt-0.5"></div>
            </div>
          </label>

          <div class="cu-elevated p-3 space-y-1.5 border border-white/10">
            <label for="syncMergeStrategy" class="block text-[11px] font-semibold text-[#98989d]">Resolución de conflictos</label>
            <select id="syncMergeStrategy" class="cu-input w-full px-2.5 py-1.5 text-xs">
              <option value="smart_merge" selected>🛡️ Fusión Inteligente (gana el más reciente, protege datos locales más nuevos)</option>
              <option value="merge">🔄 Fusión Estándar (sobrescribe coincidencias con el paquete entrante)</option>
              <option value="replace">⚠️ Reemplazar completamente los módulos marcados</option>
            </select>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button id="btnSyncApplyNow" type="button" class="cu-btn-primary px-5 py-2.5 text-xs font-bold min-h-[44px]">
            ✅ Aplicar Sincronización seleccionada
          </button>
        </div>
      </div>
    `;
  }

  function refreshSyncUiState() {
    const mode = getSyncMode();
    const policy = getPhotoPolicy();

    document.querySelectorAll('.sync-mode-btn').forEach((btn) => {
      const active = btn.getAttribute('data-sync-mode') === mode;
      btn.style.borderColor = active ? 'rgba(10, 132, 255, 0.7)' : 'rgba(255, 255, 255, 0.1)';
      btn.style.background = active ? 'rgba(10, 132, 255, 0.16)' : 'rgba(255, 255, 255, 0.03)';
    });

    document.querySelectorAll('.sync-policy-btn').forEach((btn) => {
      const active = btn.getAttribute('data-photo-policy') === policy;
      btn.style.borderColor = active ? 'rgba(48, 209, 88, 0.65)' : 'rgba(255, 255, 255, 0.1)';
      btn.style.background = active ? 'rgba(48, 209, 88, 0.14)' : 'rgba(255, 255, 255, 0.03)';
    });

    const hintEl = document.getElementById('syncModeHint');
    if (hintEl) {
      hintEl.textContent = mode === 'cloud_zip'
        ? 'Flujo recomendado multi-red: tocá Push para generar un paquete .ZIP firmado (SHA-256), subilo a tu Drive/OneDrive o envialo a tu teléfono, y tocá Pull en el otro dispositivo para revisar la preview y fusionar.'
        : 'Flujo red local / carpeta compartida: guardá el paquete .ZIP en tu carpeta sincronizada (Google Drive Desktop, OneDrive o Syncthing en tu Wi-Fi local) y ejecutá Pull con Diff Preview en el otro equipo.';
    }

    const stampEl = document.getElementById('syncLastStamp');
    if (stampEl) {
      try {
        const last = localStorage.getItem(LS_LAST_SYNC);
        stampEl.textContent = last ? `Última sincronización: ${last}` : 'Sin sincronizaciones previas';
      } catch (_) {}
    }

    if (window.HadronAndroidNative && typeof window.HadronAndroidNative.updateNetworkBadges === 'function') {
      window.HadronAndroidNative.updateNetworkBadges();
    }
  }

  function renderDiffPreview(data) {
    activePreview = data;
    const card = document.getElementById('syncDiffPreviewCard');
    const metaEl = document.getElementById('syncDiffMeta');
    const shaEl = document.getElementById('syncShaBadge');
    const tbody = document.getElementById('syncDiffTableBody');
    const photosLabel = document.getElementById('syncDiffPhotosLabel');
    const chkPhotos = document.getElementById('chkSyncIncludePhotos');
    const photoNote = document.getElementById('syncPhotosPolicyNote');
    if (!card || !tbody) return;

    const shaOk = data.sha256_valid !== false;
    shaEl.textContent = shaOk ? 'SHA-256 Verificado ✓' : '⚠️ SHA-256 No coincide';
    shaEl.className = shaOk
      ? 'text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#30d158]/15 text-[#30d158] border border-[#30d158]/35'
      : 'text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#ff453a]/15 text-[#ff453a] border border-[#ff453a]/35';

    const expAt = data.exported_at ? ` · Exportado: ${data.exported_at}` : '';
    metaEl.textContent = `${data.source || 'paquete.zip'} · Versión origen: v${data.source_version || '?'}${expAt}`;

    const mods = Array.isArray(data.modules) ? data.modules : [];
    tbody.innerHTML = mods.map((m) => {
      const hasChanges = (m.new_items || 0) > 0 || (m.newer_incoming || 0) > 0;
      return `
        <tr class="hover:bg-white/[0.03]">
          <td class="py-2.5 px-2">
            <label class="inline-flex items-center gap-2 cursor-pointer font-medium text-white">
              <input type="checkbox" class="sync-mod-chk accent-[#0a84ff]" value="${escHtml(m.key)}" ${hasChanges ? 'checked' : ''} />
              <span>${escHtml(m.label)}</span>
            </label>
          </td>
          <td class="py-2.5 px-2 text-center font-mono-code text-[#aeaeb2]">${m.local_count || 0}</td>
          <td class="py-2.5 px-2 text-center font-mono-code text-[#d1d1d6]">${m.incoming_count || 0}</td>
          <td class="py-2.5 px-2 text-center font-mono-code font-bold text-[#30d158]">+${m.new_items || 0}</td>
          <td class="py-2.5 px-2 text-center font-mono-code font-bold text-[#64d2ff]">${m.newer_incoming || 0}</td>
          <td class="py-2.5 px-2 text-center font-mono-code font-bold text-[#ff9f0a]">${m.protected_local || 0}</td>
        </tr>
      `;
    }).join('');

    const photoCount = data.photo_count || 0;
    const photoMb = data.photo_mb != null ? data.photo_mb : 0;
    photosLabel.textContent = `${photoCount} fotos · ${photoMb} MB`;

    const skipByWifi = shouldSkipPhotosByPolicy();
    chkPhotos.checked = !skipByWifi && photoCount > 0;
    photoNote.textContent = skipByWifi
      ? 'Desactivado automáticamente porque estás con datos móviles y tu política es "Solo Wi-Fi". Podés tildarlo si querés descargarlas igual.'
      : 'Se copiarán únicamente las fotografías incluidas en el paquete al aplicar Propiedades.';

    card.classList.remove('hidden');
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function wireSyncPaneEvents(syncPane) {
    syncPane.querySelectorAll('.sync-mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        setSyncMode(btn.getAttribute('data-sync-mode'));
        refreshSyncUiState();
      });
    });

    syncPane.querySelectorAll('.sync-policy-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        setPhotoPolicy(btn.getAttribute('data-photo-policy'));
        refreshSyncUiState();
        if (activePreview) renderDiffPreview(activePreview);
      });
    });

    // PAQUETE DE MIGRACIÓN Y BACKUPS (.ZIP)
    syncPane.querySelector('#btnMigDownloadZip')?.addEventListener('click', () => {
      if (typeof window.HadronExportBackupZip === 'function') {
        window.HadronExportBackupZip();
      } else {
        fetch('/api/backup/export', { method: 'POST' })
          .then((r) => r.json())
          .then((d) => showToastMsg(d.filename ? `Paquete de migración creado: ${d.filename}` : 'Paquete de migración generado ✓'))
          .catch((e) => showToastMsg(`Error al generar paquete: ${e}`, true));
      }
    });

    syncPane.querySelector('#btnMigUploadZip')?.addEventListener('click', () => {
      if (typeof window.HadronOpenFullRestoreWarn === 'function') {
        window.HadronOpenFullRestoreWarn();
      } else if (typeof window.HadronOpenSelectiveRestore === 'function') {
        window.HadronOpenSelectiveRestore();
      }
    });

    syncPane.querySelector('#btnMigSelectiveRestore')?.addEventListener('click', () => {
      if (typeof window.HadronOpenSelectiveRestore === 'function') {
        window.HadronOpenSelectiveRestore();
      }
    });

    // PUSH: reutiliza el motor atómico SHA-256 de exportación de backup
    syncPane.querySelector('#btnSyncPush').addEventListener('click', () => {
      if (typeof window.HadronExportBackupZip === 'function') {
        window.HadronExportBackupZip();
      } else {
        fetch('/api/backup/export', { method: 'POST' })
          .then((r) => r.json())
          .then((d) => showToastMsg(d.filename ? `Paquete de sincronización creado: ${d.filename}` : 'Paquete generado ✓'))
          .catch((e) => showToastMsg(`Error en Push: ${e}`, true));
      }
    });

    // PULL PREVIEW: lee y compara sin modificar disco
    syncPane.querySelector('#btnSyncPullPreview').addEventListener('click', async () => {
      const banner = document.getElementById('syncStatusBanner');
      if (banner) {
        banner.classList.remove('hidden');
        banner.textContent = 'Analizando paquete .ZIP entrante y comparando fechas contra tu base local...';
      }
      try {
        const res = await fetch('/api/sync/preview', { method: 'POST' });
        const data = await res.json();
        if (data.status === 'cancelled') {
          if (banner) banner.classList.add('hidden');
          return;
        }
        if (data.detail || data.status !== 'ok') {
          showToastMsg(data.detail || 'No se pudo analizar el paquete .ZIP', true);
          return;
        }
        if (banner) banner.classList.add('hidden');
        renderDiffPreview(data);
      } catch (err) {
        showToastMsg(`Error analizando paquete: ${err}`, true);
      }
    });

    // Cancelar Preview
    syncPane.querySelector('#btnSyncCancelPreview').addEventListener('click', () => {
      activePreview = null;
      const card = document.getElementById('syncDiffPreviewCard');
      if (card) card.classList.add('hidden');
    });

    // Aplicar Sincronización tras Diff Preview
    syncPane.querySelector('#btnSyncApplyNow').addEventListener('click', async () => {
      if (!activePreview) return;
      const selectedModules = Array.from(document.querySelectorAll('.sync-mod-chk:checked')).map((el) => el.value);
      if (!selectedModules.length) {
        showToastMsg('Seleccioná al menos un módulo para sincronizar.', true);
        return;
      }

      const includePhotos = Boolean(document.getElementById('chkSyncIncludePhotos')?.checked);
      if (!includePhotos) {
        selectedModules.push('no_photos');
      }

      const strategy = document.getElementById('syncMergeStrategy')?.value || 'smart_merge';
      const applyBtn = document.getElementById('btnSyncApplyNow');
      if (applyBtn) {
        applyBtn.disabled = true;
        applyBtn.textContent = 'Aplicando fusión segura...';
      }

      try {
        let resp;
        if (activePreview._mobile_zip_base64) {
          resp = await fetch('/api/sync/apply-bytes', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              filename: activePreview._mobile_filename || 'sync_package.zip',
              zipBase64: activePreview._mobile_zip_base64,
              modules: selectedModules,
              mode: strategy
            })
          });
        } else {
          resp = await fetch('/api/sync/apply-zip', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              zipPath: activePreview.zip_path || '',
              modules: selectedModules,
              mode: strategy
            })
          });
        }
        const out = await resp.json();
        if (out.detail || out.status !== 'ok') {
          showToastMsg(out.detail || 'Error al aplicar la sincronización', true);
          return;
        }
        try {
          const nowStr = new Date().toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });
          localStorage.setItem(LS_LAST_SYNC, nowStr);
        } catch (_) {}

        activePreview = null;
        document.getElementById('syncDiffPreviewCard')?.classList.add('hidden');
        refreshSyncUiState();
        showToastMsg('Sincronización aplicada con éxito ✓ Recargando cartera...');
        setTimeout(() => window.location.reload(), 900);
      } catch (err) {
        showToastMsg(`Error aplicando sincronización: ${err}`, true);
      } finally {
        if (applyBtn) {
          applyBtn.disabled = false;
          applyBtn.textContent = '✅ Aplicar Sincronización seleccionada';
        }
      }
    });

    // =========================================================================
    // SERVIDOR LOCAL LAN (v1.5.1 Sprint 5)
    // =========================================================================
    let lanPollTimer = null;

    const setLanMsg = (msg, isErr) => {
      const box = document.getElementById('lanStatusMsg');
      if (!box) return;
      if (!msg) {
        box.classList.add('hidden');
        return;
      }
      box.classList.remove('hidden');
      box.style.color = isErr ? '#ff6961' : '#64d2ff';
      box.textContent = msg;
    };

    const renderLanPeers = (peers) => {
      const listEl = document.getElementById('lanPeersList');
      if (!listEl) return;
      if (!Array.isArray(peers) || !peers.length) {
        listEl.innerHTML = '<div class="text-[11px] text-[#8e8e93]">No se detectaron otros receptores HADRON en esta Wi-Fi todavía. Activá el receptor en el otro equipo y tocá <strong>Buscar en Wi-Fi</strong>.</div>';
        return;
      }
      listEl.innerHTML = peers.map((p) => `
        <button type="button" class="lan-peer-pick w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-[#0a84ff]/15 border border-white/10 text-left transition" data-ip="${escHtml(p.ip)}" data-port="${escHtml(p.port)}">
          <div>
            <div class="text-xs font-semibold text-white">📱 ${escHtml(p.device_name || 'HADRON LAN')}</div>
            <div class="text-[10.5px] font-mono-code text-[#64d2ff]">${escHtml(p.ip)}:${escHtml(p.port)} · v${escHtml(p.app_version || '?')}</div>
          </div>
          <span class="text-[10.5px] font-semibold text-[#30d158]">Seleccionar →</span>
        </button>
      `).join('');

      listEl.querySelectorAll('.lan-peer-pick').forEach((btn) => {
        btn.addEventListener('click', () => {
          const ipIn = document.getElementById('lanTargetIp');
          const portIn = document.getElementById('lanTargetPort');
          const pinIn = document.getElementById('lanTargetPin');
          if (ipIn) ipIn.value = btn.getAttribute('data-ip') || '';
          if (portIn) portIn.value = btn.getAttribute('data-port') || '';
          if (pinIn) pinIn.focus();
          setLanMsg(`Dispositivo seleccionado (${btn.getAttribute('data-ip')}:${btn.getAttribute('data-port')}). Ingresá el PIN de 6 dígitos y enviá.`);
        });
      });
    };

    const renderPendingLanTransfers = (list) => {
      const wrap = document.getElementById('lanPendingWrap');
      if (!wrap) return;
      if (!Array.isArray(list) || !list.length) {
        wrap.classList.add('hidden');
        wrap.innerHTML = '';
        return;
      }
      wrap.classList.remove('hidden');
      wrap.innerHTML = list.map((tr) => {
        const mb = ((tr.size_bytes || 0) / (1024 * 1024)).toFixed(2);
        return `
          <div class="rounded-xl border border-[#30d158]/45 bg-[#30d158]/10 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div class="space-y-0.5">
              <div class="text-xs font-bold text-white">📥 Paquete entrante por Wi-Fi de ${escHtml(tr.sender_name)} (${escHtml(tr.sender_ip)})</div>
              <div class="text-[11px] font-mono-code text-[#b9f6ca]">${escHtml(tr.filename)} · ${mb} MB · SHA-256 verificado ✓ · ${escHtml(tr.received_at || '')}</div>
            </div>
            <div class="flex items-center gap-2">
              <button type="button" class="lan-accept-btn cu-btn-primary px-3 py-1.5 text-xs font-semibold" data-tid="${escHtml(tr.id)}">✅ Aceptar y ver Diff Preview</button>
              <button type="button" class="lan-reject-btn cu-btn-secondary px-3 py-1.5 text-xs font-semibold text-[#ff453a]" data-tid="${escHtml(tr.id)}">✕ Rechazar</button>
            </div>
          </div>
        `;
      }).join('');

      wrap.querySelectorAll('.lan-accept-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const tid = btn.getAttribute('data-tid');
          btn.disabled = true;
          btn.textContent = 'Analizando...';
          try {
            const res = await fetch('/api/lan/accept', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ transferId: tid })
            });
            const data = await res.json();
            if (data.detail || data.status !== 'ok') {
              showToastMsg(data.detail || 'No se pudo analizar la transferencia LAN', true);
            } else {
              renderDiffPreview(data);
              showToastMsg('Transferencia LAN aceptada. Revisá el Diff Preview para aplicar los cambios.');
            }
            refreshLanStatus();
          } catch (err) {
            showToastMsg(`Error aceptando paquete LAN: ${err}`, true);
          }
        });
      });

      wrap.querySelectorAll('.lan-reject-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const tid = btn.getAttribute('data-tid');
          try {
            await fetch('/api/lan/reject', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ transferId: tid })
            });
            showToastMsg('Transferencia LAN rechazada y eliminada.');
            refreshLanStatus();
          } catch (_) {}
        });
      });
    };

    const refreshLanStatus = async () => {
      try {
        const res = await fetch('/api/lan/status');
        const data = await res.json();
        const running = Boolean(data && data.running);
        const pill = document.getElementById('lanServerStatusPill');
        const infoBox = document.getElementById('lanReceiverInfoBox');
        const btnStart = document.getElementById('btnLanStart');
        const btnStop = document.getElementById('btnLanStop');
        if (pill) {
          pill.textContent = running ? `🟢 Escuchando en ${data.ip}:${data.port}` : 'Receptor apagado';
          pill.className = running
            ? 'text-[10.5px] font-semibold px-2.5 py-1 rounded-full bg-[#30d158]/15 text-[#30d158] border border-[#30d158]/35 shrink-0'
            : 'text-[10.5px] font-semibold px-2.5 py-1 rounded-full bg-white/10 text-[#aeaeb2] border border-white/15 shrink-0';
        }
        if (infoBox) infoBox.classList.toggle('hidden', !running);
        if (btnStart) btnStart.classList.toggle('hidden', running);
        if (btnStop) btnStop.classList.toggle('hidden', !running);
        if (running) {
          const addrEl = document.getElementById('lanReceiverAddr');
          const pinEl = document.getElementById('lanReceiverPin');
          if (addrEl) addrEl.textContent = `${data.ip}:${data.port}`;
          if (pinEl) pinEl.textContent = data.pin || '------';
        }
        if (Array.isArray(data.peers) && data.peers.length) {
          renderLanPeers(data.peers);
        }
        renderPendingLanTransfers(data.pending_transfers || []);

        if (running && !lanPollTimer) {
          lanPollTimer = setInterval(refreshLanStatus, 2500);
        } else if (!running && lanPollTimer) {
          clearInterval(lanPollTimer);
          lanPollTimer = null;
        }
      } catch (_) {}
    };

    syncPane.querySelector('#btnLanStart')?.addEventListener('click', async () => {
      try {
        const res = await fetch('/api/lan/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({})
        });
        const data = await res.json();
        if (data.detail) {
          showToastMsg(data.detail, true);
          return;
        }
        showToastMsg(`Receptor LAN activo en ${data.ip}:${data.port} (PIN: ${data.pin})`);
        refreshLanStatus();
      } catch (err) {
        showToastMsg(`Error iniciando receptor LAN: ${err}`, true);
      }
    });

    syncPane.querySelector('#btnLanStop')?.addEventListener('click', async () => {
      try {
        await fetch('/api/lan/stop', { method: 'POST' });
        showToastMsg('Receptor LAN detenido.');
        refreshLanStatus();
      } catch (_) {}
    });

    syncPane.querySelector('#btnLanDiscover')?.addEventListener('click', async () => {
      const btn = document.getElementById('btnLanDiscover');
      if (btn) { btn.disabled = true; btn.textContent = 'Buscando...'; }
      setLanMsg('Escaneando red Wi-Fi local en busca de receptores HADRON...');
      try {
        const res = await fetch('/api/lan/discover', { method: 'POST' });
        const data = await res.json();
        const peers = Array.isArray(data.peers) ? data.peers : [];
        renderLanPeers(peers);
        setLanMsg(peers.length ? `Se encontraron ${peers.length} dispositivo(s) HADRON en tu Wi-Fi.` : 'Sin dispositivos detectados. Verificá que el Receptor LAN esté activo en el otro equipo.');
      } catch (err) {
        setLanMsg(`Error en búsqueda LAN: ${err}`, true);
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = '🔍 Buscar en Wi-Fi'; }
      }
    });

    syncPane.querySelector('#btnLanPushNow')?.addEventListener('click', async () => {
      const targetIp = (document.getElementById('lanTargetIp')?.value || '').trim();
      const targetPort = Number(document.getElementById('lanTargetPort')?.value || 0);
      const pin = (document.getElementById('lanTargetPin')?.value || '').trim();
      if (!targetIp || !targetPort || pin.length !== 6) {
        setLanMsg('Completá IP local, Puerto y PIN de 6 dígitos del dispositivo receptor.', true);
        return;
      }
      const btn = document.getElementById('btnLanPushNow');
      if (btn) { btn.disabled = true; btn.textContent = 'Empaquetando y enviando por Wi-Fi...'; }
      setLanMsg(`Conectando con ${targetIp}:${targetPort} y enviando paquete verificado con SHA-256...`);
      try {
        const res = await fetch('/api/lan/push', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetIp, targetPort, pin })
        });
        const data = await res.json();
        if (data.detail || data.status !== 'ok') {
          setLanMsg(data.detail || 'No se pudo completar el envío por LAN.', true);
          showToastMsg(data.detail || 'Error en envío LAN', true);
          return;
        }
        setLanMsg(data.message || 'Paquete enviado con éxito ✓');
        showToastMsg(data.message || 'Paquete enviado por Wi-Fi ✓');
      } catch (err) {
        setLanMsg(`Error enviando por Wi-Fi: ${err}`, true);
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = '⚡ Enviar cartera ahora por Wi-Fi (Push LAN)'; }
      }
    });

    window._hadronRefreshLanStatus = refreshLanStatus;
  }

  function initSyncHub() {
    mountSyncSubtab();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSyncHub);
  } else {
    initSyncHub();
  }

  window.HadronSyncHub = {
    getPhotoPolicy,
    setPhotoPolicy,
    getSyncMode,
    setSyncMode,
    refresh: refreshSyncUiState
  };
})();
