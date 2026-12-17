/**
 * src-web/js/hadron_v150_sync_hub.js
 * HADRON v1.5.1 — Centro de Sincronización y Backups (Minimalista: Paquete .ZIP + LAN Wi-Fi)
 */
(function () {
  'use strict';

  const LS_LAST_SYNC = 'hadron_v150_last_sync_at';
  let activePreview = null;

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
        if (typeof window._hadronRefreshLanStatus === 'function') window._hadronRefreshLanStatus();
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
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      try { window.lucide.createIcons(); } catch (_) {}
    }
  }

  function buildSyncPaneHtml() {
    return `
      <!-- BLOQUE 1: Paquete de Migración (.ZIP) -->
      <div class="cu-card p-5 space-y-4">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <div class="w-8 h-8 rounded-xl bg-[#0a84ff]/15 text-[#0a84ff] flex items-center justify-center shrink-0">
              <i data-lucide="archive" class="w-4 h-4"></i>
            </div>
            <h2 class="text-sm font-semibold text-white">Paquete de Migración (.ZIP)</h2>
            <button type="button" class="cu-help-btn" tabindex="0" aria-label="Ayuda" data-help="Respalda o migra el estado completo de HADRON: base SQLite, CRM, calendario, notas .md, diccionario personal, configuración y fotos (con compresión en frío automática para propiedades vendidas o fotos descartadas). Guardá el archivo fuera de la carpeta de datos como respaldo independiente. Al importar, todos los módulos vienen marcados por defecto y podés destildar los que no quieras modificar.">?</button>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button id="btnMigDownloadZip" type="button" class="cu-btn-primary py-3 px-4 text-xs font-semibold flex items-center justify-center gap-2 min-h-[46px]">
            <i data-lucide="download" class="w-4 h-4"></i>
            <span>Exportar paquete (.ZIP)</span>
          </button>
          <button id="btnMigRestoreZip" type="button" class="cu-btn-green py-3 px-4 text-xs font-semibold flex items-center justify-center gap-2 min-h-[46px]">
            <i data-lucide="upload" class="w-4 h-4"></i>
            <span>Importar / Restaurar (.ZIP)</span>
          </button>
        </div>
      </div>

      <!-- BLOQUE 2: Transferencia Local por Wi-Fi (LAN) -->
      <div id="hadronLanSyncCard" class="cu-card p-5 space-y-4 border border-[#64d2ff]/20">
        <div class="flex items-center justify-between gap-3 flex-wrap">
          <div class="flex items-center gap-2">
            <div class="w-8 h-8 rounded-xl bg-[#64d2ff]/15 text-[#64d2ff] flex items-center justify-center shrink-0">
              <i data-lucide="wifi" class="w-4 h-4"></i>
            </div>
            <h2 class="text-sm font-semibold text-white">Transferencia Local por Wi-Fi</h2>
            <button type="button" class="cu-help-btn" tabindex="0" aria-label="Ayuda" data-help="Envía tu cartera directamente entre PC y celular en la misma red Wi-Fi sin pasar por internet. Protegido con PIN efímero de 6 dígitos, verificación SHA-256, filtro de red privada, apagado automático a los 15 min y confirmación manual con Diff Preview. Si Windows pide permiso de Firewall, elegí Red Privada y Permitir acceso.">?</button>
          </div>
          <span id="lanServerStatusPill" class="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white/10 text-[#aeaeb2] border border-white/15 shrink-0">
            Apagado
          </span>
        </div>

        <div id="lanPendingWrap" class="hidden space-y-2"></div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div class="cu-elevated p-4 space-y-3 border border-white/10 flex flex-col justify-between">
            <div class="flex items-center justify-between gap-2">
              <span class="text-[11px] font-semibold uppercase tracking-wider text-[#98989d]">Recibir</span>
              <button id="btnLanStart" type="button" class="cu-btn-primary px-3.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5">
                <i data-lucide="radio" class="w-3.5 h-3.5"></i><span>Activar receptor</span>
              </button>
              <button id="btnLanStop" type="button" class="hidden cu-btn-danger px-3.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5">
                <i data-lucide="square" class="w-3.5 h-3.5"></i><span>Detener</span>
              </button>
            </div>

            <div id="lanReceiverInfoBox" class="hidden rounded-xl bg-black/35 border border-[#30d158]/35 p-3 space-y-2.5">
              <div class="flex items-center justify-between gap-2 text-xs">
                <span class="text-[#98989d]">IP y Puerto</span>
                <div class="flex items-center gap-1.5">
                  <span id="lanReceiverAddr" class="font-mono-code font-bold text-[#64d2ff]">—</span>
                  <button id="btnLanCopyAddr" type="button" class="cu-btn-secondary px-2 py-0.5 text-[10px]" title="Copiar IP y puerto">Copiar</button>
                </div>
              </div>
              <div id="lanReceiverAltIps" class="hidden text-[10.5px] font-mono-code text-[#8e8e93] text-right"></div>
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs text-[#98989d]">PIN</span>
                <span id="lanReceiverPin" class="font-mono-code text-xl font-extrabold tracking-[0.22em] text-[#30d158] bg-[#30d158]/10 px-3.5 py-1 rounded-lg border border-[#30d158]/30">------</span>
              </div>
            </div>
          </div>

          <div class="cu-elevated p-4 space-y-3 border border-white/10">
            <div class="flex items-center justify-between gap-2">
              <span class="text-[11px] font-semibold uppercase tracking-wider text-[#98989d]">Enviar</span>
              <button id="btnLanDiscover" type="button" class="cu-btn-secondary px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5">
                <i data-lucide="search" class="w-3.5 h-3.5"></i><span>Buscar en Wi-Fi</span>
              </button>
            </div>

            <div id="lanPeersList" class="space-y-1.5 text-xs text-[#98989d]"></div>

            <div class="grid grid-cols-12 gap-2">
              <input id="lanTargetIp" type="text" placeholder="IP (ej. 192.168.1.25)" class="cu-input col-span-6 px-2.5 py-2 text-xs font-mono-code" />
              <input id="lanTargetPort" type="number" placeholder="45892" value="45892" class="cu-input col-span-3 px-2.5 py-2 text-xs font-mono-code" />
              <input id="lanTargetPin" type="text" maxlength="6" inputmode="numeric" placeholder="PIN" class="cu-input col-span-3 px-2.5 py-2 text-xs font-mono-code text-center" />
            </div>

            <button id="btnLanPushNow" type="button" class="cu-btn-green w-full py-2.5 px-4 text-xs font-semibold min-h-[42px] inline-flex items-center justify-center gap-2">
              <i data-lucide="send" class="w-4 h-4"></i><span>Enviar por Wi-Fi</span>
            </button>
            <div id="lanStatusMsg" class="hidden text-[11px] px-3 py-2 rounded-lg bg-black/35 border border-white/10 text-[#64d2ff]"></div>
          </div>
        </div>
      </div>

      <!-- Diff Preview de 3 vías (se abre al aceptar un paquete LAN entrante) -->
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

  function refreshSyncUiState() {
    const stamp = document.getElementById('syncLastStamp');
    if (stamp) {
      let last = '';
      try { last = localStorage.getItem(LS_LAST_SYNC) || ''; } catch (_) {}
      stamp.textContent = last ? `Última sincronización: ${last}` : '';
    }
  }

  function renderDiffPreview(preview) {
    activePreview = preview;
    const card = document.getElementById('syncDiffPreviewCard');
    const meta = document.getElementById('syncPreviewMeta');
    const counts = document.getElementById('syncPreviewCounts');
    const checklist = document.getElementById('syncModulesChecklist');
    if (!card || !counts || !checklist) return;

    const pDiff = preview.properties_diff || {};
    const inc = preview.incoming_counts || {};

    if (meta) {
      const shaShort = (preview.sha256 || '').slice(0, 12);
      meta.textContent = `${preview.filename || 'backup.zip'}${shaShort ? ` · SHA-256 ${shaShort}…` : ''}`;
    }

    counts.innerHTML = `
      <div class="rounded-xl bg-[#30d158]/10 border border-[#30d158]/30 p-2.5">
        <div class="text-[10px] uppercase text-[#30d158] font-semibold">Nuevas</div>
        <div class="text-lg font-bold text-white">${pDiff.to_add || 0}</div>
      </div>
      <div class="rounded-xl bg-[#0a84ff]/10 border border-[#0a84ff]/30 p-2.5">
        <div class="text-[10px] uppercase text-[#64d2ff] font-semibold">Más nuevas</div>
        <div class="text-lg font-bold text-white">${pDiff.to_update_newer || 0}</div>
      </div>
      <div class="rounded-xl bg-[#ff9f0a]/10 border border-[#ff9f0a]/30 p-2.5">
        <div class="text-[10px] uppercase text-[#ff9f0a] font-semibold">Protegidas</div>
        <div class="text-lg font-bold text-white">${pDiff.local_newer_protected || 0}</div>
      </div>
      <div class="rounded-xl bg-white/[0.04] border border-white/10 p-2.5">
        <div class="text-[10px] uppercase text-[#98989d] font-semibold">Sin cambios</div>
        <div class="text-lg font-bold text-white">${pDiff.unchanged || 0}</div>
      </div>
    `;

    const modulesDef = [
      { key: 'properties', label: `Propiedades (${inc.properties || 0})` },
      { key: 'clients', label: `Clientes (${inc.clients || 0})` },
      { key: 'inquiries', label: `Consultas (${inc.inquiries || 0})` },
      { key: 'calendar', label: `Calendario (${inc.tasks || 0})` },
      { key: 'weekly_activity', label: `Agenda (${inc.weekly_activity || 0})` },
      { key: 'sold_records', label: `Vendido (${inc.sold_records || 0})` },
      { key: 'notes', label: `Notas (${inc.notes || 0})` },
      { key: 'spell_custom_dict', label: `Diccionario (${inc.spell_custom_dict || 0})` }
    ];

    checklist.innerHTML = modulesDef.map((m) => `
      <label class="flex items-center gap-2 p-2 rounded-lg bg-white/[0.04] border border-white/10 cursor-pointer">
        <input type="checkbox" class="sync-mod-chk accent-[#0a84ff]" value="${m.key}" checked />
        <span class="text-[#d1d1d6] truncate">${escHtml(m.label)}</span>
      </label>
    `).join('');

    card.classList.remove('hidden');
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function wireSyncPaneEvents(syncPane) {
    syncPane.querySelector('#btnMigDownloadZip')?.addEventListener('click', async () => {
      if (typeof window.HadronExportBackupZip === 'function') {
        window.HadronExportBackupZip();
      } else {
        if (typeof window.HadronSyncLocalMetaBeforeBackup === 'function') {
          await window.HadronSyncLocalMetaBeforeBackup();
        }
        fetch('/api/backup/export', { method: 'POST' })
          .then((r) => r.json())
          .then((d) => showToastMsg(d.filename ? `Paquete creado: ${d.filename}` : 'Paquete generado ✓'))
          .catch((e) => showToastMsg(`Error al generar paquete: ${e}`, true));
      }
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
      if (applyBtn) {
        applyBtn.disabled = true;
        applyBtn.textContent = 'Aplicando...';
      }
      try {
        const resp = await fetch('/api/sync/apply-zip', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            zipPath: activePreview.zip_path || '',
            modules: selectedModules,
            mode: strategy
          })
        });
        const out = await resp.json();
        if (out.detail || out.status !== 'ok') {
          showToastMsg(out.detail || 'Error al aplicar la sincronización', true);
          return;
        }
        if (Array.isArray(out.spell_custom_dict) && window.HadronSpellcheck?.importCustomDict) {
          window.HadronSpellcheck.importCustomDict(out.spell_custom_dict, true);
        }
        try {
          const nowStr = new Date().toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });
          localStorage.setItem(LS_LAST_SYNC, nowStr);
        } catch (_) {}

        activePreview = null;
        document.getElementById('syncDiffPreviewCard')?.classList.add('hidden');
        refreshSyncUiState();
        showToastMsg('Sincronización aplicada con éxito ✓ Recargando...');
        setTimeout(() => window.location.reload(), 900);
      } catch (err) {
        showToastMsg(`Error aplicando sincronización: ${err}`, true);
      } finally {
        if (applyBtn) {
          applyBtn.disabled = false;
          applyBtn.textContent = 'Aplicar sincronización';
        }
      }
    });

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
        listEl.innerHTML = '<div class="text-[11px] text-[#8e8e93]">Sin equipos detectados. Activá el receptor en el otro equipo o ingresá IP y PIN.</div>';
        return;
      }
      listEl.innerHTML = peers.map((p) => `
        <button type="button" class="lan-peer-pick w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-[#0a84ff]/20 border border-white/10 text-left transition" data-ip="${escHtml(p.ip)}" data-port="${escHtml(p.port)}">
          <div>
            <div class="text-xs font-semibold text-white">${escHtml(p.device_name || 'HADRON LAN')}</div>
            <div class="text-[10.5px] font-mono-code text-[#64d2ff]">${escHtml(p.ip)}:${escHtml(p.port)}</div>
          </div>
          <span class="text-[10.5px] font-semibold text-[#30d158]">Elegir →</span>
        </button>
      `).join('');

      listEl.querySelectorAll('.lan-peer-pick').forEach((btn) => {
        btn.addEventListener('click', () => {
          const ipIn = document.getElementById('lanTargetIp');
          const portIn = document.getElementById('lanTargetPort');
          const pinIn = document.getElementById('lanTargetPin');
          if (ipIn) ipIn.value = btn.getAttribute('data-ip') || '';
          if (portIn) portIn.value = btn.getAttribute('data-port') || '45892';
          if (pinIn) pinIn.focus();
          setLanMsg(`Listo para enviar a ${btn.getAttribute('data-ip')}:${btn.getAttribute('data-port')}. Ingresá el PIN.`);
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
          <div class="rounded-xl border border-[#30d158]/45 bg-[#30d158]/10 p-3 flex flex-wrap items-center justify-between gap-3">
            <div class="space-y-0.5">
              <div class="text-xs font-bold text-white">Paquete entrante de ${escHtml(tr.sender_name)} (${escHtml(tr.sender_ip)})</div>
              <div class="text-[11px] font-mono-code text-[#b9f6ca]">${escHtml(tr.filename)} · ${mb} MB · SHA-256 ✓</div>
            </div>
            <div class="flex items-center gap-2">
              <button type="button" class="lan-accept-btn cu-btn-primary px-3 py-1.5 text-xs font-semibold" data-tid="${escHtml(tr.id)}">Aceptar y revisar</button>
              <button type="button" class="lan-reject-btn cu-btn-danger px-3 py-1.5 text-xs font-semibold" data-tid="${escHtml(tr.id)}">Rechazar</button>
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
              showToastMsg('Transferencia aceptada. Revisá los cambios para aplicar.');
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
            showToastMsg('Transferencia rechazada.');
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
          pill.textContent = running ? `Activo · ${data.ip}:${data.port}` : 'Apagado';
          pill.className = running
            ? 'text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#30d158]/15 text-[#30d158] border border-[#30d158]/35 shrink-0'
            : 'text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white/10 text-[#aeaeb2] border border-white/15 shrink-0';
        }
        if (infoBox) infoBox.classList.toggle('hidden', !running);
        if (btnStart) btnStart.classList.toggle('hidden', running);
        if (btnStop) btnStop.classList.toggle('hidden', !running);
        if (running) {
          const addrEl = document.getElementById('lanReceiverAddr');
          const pinEl = document.getElementById('lanReceiverPin');
          const altEl = document.getElementById('lanReceiverAltIps');
          if (addrEl) addrEl.textContent = `${data.ip}:${data.port}`;
          if (pinEl) pinEl.textContent = data.pin || '------';
          if (altEl) {
            const alts = Array.isArray(data.all_ips) ? data.all_ips.filter((x) => x && x !== data.ip) : [];
            if (alts.length) {
              altEl.textContent = `Alternativas: ${alts.map((x) => `${x}:${data.port}`).join(' · ')}`;
              altEl.classList.remove('hidden');
            } else {
              altEl.classList.add('hidden');
            }
          }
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
    window._hadronRefreshLanStatus = refreshLanStatus;

    syncPane.querySelector('#btnLanCopyAddr')?.addEventListener('click', async () => {
      const txt = document.getElementById('lanReceiverAddr')?.textContent || '';
      if (!txt || txt === '—') return;
      try {
        await navigator.clipboard.writeText(txt);
        showToastMsg(`Copiado: ${txt}`);
      } catch (_) {}
    });

    syncPane.querySelector('#btnLanStart')?.addEventListener('click', async () => {
      try {
        const res = await fetch('/api/lan/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({})
        });
        const data = await res.json();
        if (data.detail || !data.running) {
          showToastMsg(data.detail || 'No se pudo iniciar el receptor LAN', true);
          return;
        }
        showToastMsg(`Receptor activo en ${data.ip}:${data.port}`);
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
      setLanMsg('Escaneando red Wi-Fi...');
      try {
        const res = await fetch('/api/lan/discover', { method: 'POST' });
        const data = await res.json();
        const peers = Array.isArray(data.peers) ? data.peers : [];
        renderLanPeers(peers);
        setLanMsg(
          peers.length
            ? `${peers.length} equipo(s) encontrado(s).`
            : 'No se encontraron equipos. Verificá que el otro receptor esté activo y que el Firewall de Windows permita red privada.',
          peers.length === 0
        );
      } catch (err) {
        setLanMsg(`Error buscando en Wi-Fi: ${err}`, true);
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Buscar en Wi-Fi'; }
      }
    });

    syncPane.querySelector('#btnLanPushNow')?.addEventListener('click', async () => {
      const ip = (document.getElementById('lanTargetIp')?.value || '').trim();
      const port = parseInt(document.getElementById('lanTargetPort')?.value || '45892', 10);
      const pin = (document.getElementById('lanTargetPin')?.value || '').trim();
      if (!ip || !port || pin.length !== 6) {
        setLanMsg('Completá IP local, puerto y PIN de 6 dígitos.', true);
        return;
      }
      const btn = document.getElementById('btnLanPushNow');
      if (btn) { btn.disabled = true; btn.textContent = 'Enviando...'; }
      setLanMsg(`Enviando a ${ip}:${port}...`);
      try {
        if (typeof window.HadronSyncLocalMetaBeforeBackup === 'function') {
          await window.HadronSyncLocalMetaBeforeBackup();
        }
        const res = await fetch('/api/lan/push', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetIp: ip, targetPort: port, pin })
        });
        const data = await res.json();
        if (data.detail || data.status !== 'ok') {
          setLanMsg(data.detail || 'No se pudo enviar el paquete por Wi-Fi.', true);
          return;
        }
        setLanMsg(`Enviado a ${data.target_device || ip}. Confirmá en el dispositivo receptor.`);
        showToastMsg('Paquete enviado por Wi-Fi ✓');
      } catch (err) {
        setLanMsg(`Error enviando por Wi-Fi: ${err}`, true);
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Enviar por Wi-Fi'; }
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountSyncSubtab);
  } else {
    mountSyncSubtab();
  }
})();
