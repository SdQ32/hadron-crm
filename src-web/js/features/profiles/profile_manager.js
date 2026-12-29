/**
 * HADRON — Selector de Perfiles, Logos Constelación, Onboarding Guiado y Seguridad
 * Ubicación modular por dominio según SPEC_02 y SPEC_03: src-web/js/features/profiles/profile_manager.js
 */
(function () {
  'use strict';

  const PALETTE = [
    '#38bdf8', '#34d399', '#fb923c', '#a78bfa', '#f472b6', '#22d3ee', '#fbbf24', '#60a5fa'
  ];

  const state = {
    profiles: [],
    activeProfile: null,
    locked: false,
    autoLockMinutes: 0,
    lastActivityAt: Date.now(),
    overlayEl: null,
    selectedForUnlock: null,
    viewMode: 'grid', // 'grid' | 'create' | 'manage' | 'recovery' | 'delete_confirm' | 'onboarding_welcome' | 'onboarding_identity'
    manageTargetId: null,
    deleteTargetId: null,
    recoveryCode: '',
    backupHistory: [],
    onboardingCfg: null
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function hashSeed(input) {
    let h = Number(input) || 0;
    if (!h && typeof input === 'string') {
      for (let i = 0; i < input.length; i++) {
        h = ((h << 5) - h + input.charCodeAt(i)) | 0;
      }
    }
    return Math.abs(h) || 101;
  }

  function seededRand(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  /**
   * Genera un logo estilo constelación HADRON único y determinista por perfil.
   */
  function renderHadronProfileLogo(seedVal, accentColor, bgColor, sizePx, encrypted) {
    const seed = hashSeed(seedVal);
    const rnd = seededRand(seed);
    const fg = accentColor || '#38bdf8';
    const bg = bgColor || '#0f172a';
    const size = sizePx || 36;
    const nodeColors = [fg, '#ffffff', '#64d2ff', '#30d158', '#d8b4fe', '#fbbf24'];
    const nodeCount = 6 + (seed % 2); // 6 o 7 nodos como el logo HADRON original

    let lines = '';
    let dots = '';
    for (let i = 0; i < nodeCount; i++) {
      const baseAngle = (Math.PI * 2 * i) / nodeCount;
      const angle = baseAngle + (rnd() - 0.5) * 0.42;
      const dist = 8.2 + rnd() * 3.6;
      const x = (16 + Math.cos(angle) * dist).toFixed(1);
      const y = (16 + Math.sin(angle) * dist).toFixed(1);
      const r = (1.6 + rnd() * 0.7).toFixed(1);
      const col = i === 0 ? fg : nodeColors[Math.floor(rnd() * nodeColors.length)];
      lines += `<line x1="16" y1="16" x2="${x}" y2="${y}" stroke="rgba(255,255,255,0.72)" stroke-width="1.45"/>`;
      dots += `<circle cx="${x}" cy="${y}" r="${r}" fill="${col}"/>`;
    }

    const lockBadge = encrypted
      ? `<g transform="translate(21.5,21.5)">
           <circle cx="4.5" cy="4.5" r="5" fill="#1c1c1e" stroke="${esc(fg)}" stroke-width="1"/>
           <rect x="2.6" y="4.2" width="3.8" height="3" rx="0.8" fill="#ffd60a"/>
           <path d="M3.4 4.2V3.3a1.1 1.1 0 0 1 2.2 0v0.9" fill="none" stroke="#ffd60a" stroke-width="0.9"/>
         </g>`
      : '';

    return `
      <svg viewBox="0 0 32 32" width="${size}" height="${size}" class="block rounded-xl shrink-0" style="background:${esc(bg)};box-shadow:inset 0 0 0 1px rgba(255,255,255,0.12);" aria-hidden="true">
        <defs>
          <radialGradient id="hg_${seed}_${size}" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="${esc(fg)}" stop-opacity="0.35"/>
            <stop offset="100%" stop-color="${esc(bg)}" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <rect width="32" height="32" fill="url(#hg_${seed}_${size})"/>
        ${lines}
        ${dots}
        <circle cx="16" cy="16" r="4.1" fill="#ffffff"/>
        <circle cx="16" cy="16" r="1.9" fill="${esc(fg)}"/>
        ${lockBadge}
      </svg>
    `;
  }

  function notify(msg, isError) {
    if (window.HadronApp && typeof window.HadronApp.toast === 'function') {
      window.HadronApp.toast(msg, isError ? 'error' : 'success');
    } else {
      console.log('[Perfiles]', msg);
    }
  }

  function setBlockingLoader(show, title, sub, pct, allowBackground) {
    if (window.HadronLoadingFx) {
      if (show) {
        window.HadronLoadingFx.show(
          title || 'Procesando...',
          sub || '',
          pct !== undefined ? pct : null,
          '',
          { allowBackground: allowBackground !== false }
        );
      } else {
        window.HadronLoadingFx.hide();
      }
      return;
    }
    const ov = document.getElementById('loadingOverlay');
    if (ov) {
      ov.classList.toggle('hidden', !show);
      ov.classList.toggle('flex', show);
    }
  }

  async function apiJson(url, method, body) {
    const opts = { method: method || 'GET', headers: { 'Content-Type': 'application/json' } };
    if (body !== undefined) opts.body = JSON.stringify(body);
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      throw new Error(data.error || data.message || 'No se pudo completar la operación.');
    }
    return data;
  }

  function updateTopChip() {
    const btn = document.getElementById('btnProfileSwitcher');
    const logoWrap = document.getElementById('profileChipLogo');
    const active = state.activeProfile;
    if (!active) return;
    const seed = active.logo_seed || hashSeed(active.id || active.name);
    if (logoWrap) {
      logoWrap.innerHTML = renderHadronProfileLogo(seed, active.color, active.bg_color, 30, active.encrypted);
    }
    if (btn) {
      btn.title = `Perfil activo: ${active.name || 'Principal'}${active.encrypted ? ' (Protegido)' : ''} — Clic para cambiar o bloquear (Ctrl+L)`;
    }
  }

  function ensureOverlay() {
    if (state.overlayEl) return state.overlayEl;
    const div = document.createElement('div');
    div.id = 'hadronProfOverlay';
    div.className = 'fixed inset-0 z-[90] hidden items-center justify-center p-4 bg-black/75 backdrop-blur-xl overflow-y-auto';
    document.body.appendChild(div);
    state.overlayEl = div;
    return div;
  }

  function hideOverlay() {
    if (state.locked) return;
    if (state.overlayEl) {
      state.overlayEl.classList.add('hidden');
      state.overlayEl.classList.remove('flex');
    }
  }

  function openOverlay(mode) {
    state.viewMode = mode || 'grid';
    state.selectedForUnlock = null;
    const el = ensureOverlay();
    el.classList.remove('hidden');
    el.classList.add('flex');
    renderOverlay();
  }

  function renderGridView() {
    const activeId = state.activeProfile ? state.activeProfile.id : '';
    const cardsHtml = state.profiles.map((p) => {
      const isActive = p.id === activeId;
      const isUnlocking = state.selectedForUnlock === p.id;
      const countText = p.properties_count >= 0
        ? `${p.properties_count} ${p.properties_count === 1 ? 'propiedad' : 'propiedades'}`
        : 'Bóveda cifrada';
      const logoSvg = renderHadronProfileLogo(p.logo_seed || hashSeed(p.id), p.color, p.bg_color, 44, p.encrypted);

      return `
        <div class="rounded-2xl border ${isActive ? 'border-[#0a84ff]/70 bg-[#0a84ff]/[0.08]' : 'border-white/10 bg-white/[0.04] hover:bg-white/[0.07]'} p-4 transition-all flex flex-col justify-between gap-3">
          <div class="flex items-start justify-between gap-2">
            <div class="flex items-center gap-3 min-w-0">
              ${logoSvg}
              <div class="min-w-0">
                <div class="flex items-center gap-1.5">
                  <span class="text-sm font-semibold text-white truncate">${esc(p.name)}</span>
                </div>
                <div class="text-[11px] text-[#98989d]">${esc(countText)}${isActive && !state.locked ? ' · Activo' : ''}</div>
              </div>
            </div>
            <button type="button" data-prof-manage="${esc(p.id)}" class="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] text-[11px] text-[#d1d1d6]" title="Configurar perfil">⚙</button>
          </div>

          ${isUnlocking ? `
            <form data-prof-unlock-form="${esc(p.id)}" class="space-y-2 pt-1">
              <input type="password" id="hadronProfUnlockInput" autocomplete="current-password" placeholder="Contraseña o código HADRON-XXXX..." class="cu-input w-full px-3 py-1.5 text-xs" required />
              <div class="flex gap-1.5">
                <button type="submit" class="cu-btn-primary flex-1 py-1.5 text-xs font-semibold">Desbloquear</button>
                <button type="button" data-prof-cancel-unlock="1" class="cu-btn-secondary px-3 py-1.5 text-xs">Cancelar</button>
              </div>
            </form>
          ` : `
            <button type="button" data-prof-open="${esc(p.id)}" class="${isActive && !state.locked ? 'cu-btn-secondary' : 'cu-btn-primary'} w-full py-1.5 text-xs font-semibold">
              ${isActive && !state.locked ? 'Continuar en este perfil' : (p.encrypted ? 'Desbloquear y entrar' : 'Entrar a este perfil')}
            </button>
          `}
        </div>
      `;
    }).join('');

    const canLockNow = !state.locked && state.activeProfile && state.activeProfile.encrypted;
    const helpTooltip = 'Cada perfil tiene su propia base de datos, fotos, notas y sesiones. La configuración global (tema, API I.A. y CRMs) se mantiene.';

    return `
      <div class="cu-card shadow-2xl max-w-2xl w-full p-6 space-y-5 border border-white/15">
        <div class="flex items-center justify-between gap-3 border-b border-white/10 pb-3.5">
          <div class="flex items-center gap-2">
            <h2 class="text-base font-semibold text-white">${state.locked ? 'Perfil protegido — Desbloquear HADRON' : 'Selector de Perfiles'}</h2>
            <div class="relative group inline-flex items-center">
              <button type="button" class="cu-help-btn w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-bold text-[#d1d1d6] flex items-center justify-center transition-colors" aria-label="Ayuda sobre perfiles">?</button>
              <div class="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 absolute left-0 top-7 z-50 w-72 p-3 rounded-xl bg-[#1c1c1e] border border-white/15 shadow-2xl text-[11px] leading-relaxed text-[#e5e5ea]">
                ${esc(helpTooltip)}
              </div>
            </div>
          </div>
          ${state.locked ? '' : '<button type="button" id="hadronProfCloseBtn" class="text-[#98989d] hover:text-white text-xl font-bold px-2">×</button>'}
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          ${cardsHtml}
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/10">
          <div class="flex items-center gap-2">
            <button type="button" id="hadronProfNewBtn" class="cu-btn-primary px-3.5 py-1.5 text-xs font-semibold">+ Nuevo perfil</button>
            ${canLockNow ? '<button type="button" id="hadronProfLockNowBtn" class="cu-btn-secondary px-3 py-1.5 text-xs text-[#ffd60a]">🔒 Bloquear ahora (Ctrl+L)</button>' : ''}
          </div>
        </div>
      </div>
    `;
  }

  function renderCreateView() {
    const swatches = PALETTE.map((c, i) => `
      <label class="cursor-pointer">
        <input type="radio" name="profColor" value="${c}" ${i === 1 ? 'checked' : ''} class="sr-only peer" />
        <span class="block w-6 h-6 rounded-full border-2 border-transparent peer-checked:border-white peer-checked:scale-110 transition-transform" style="background:${c}"></span>
      </label>
    `).join('');

    return `
      <form id="hadronProfCreateForm" class="cu-card shadow-2xl max-w-lg w-full p-6 space-y-4 border border-white/15">
        <div class="flex items-center justify-between border-b border-white/10 pb-3">
          <h3 class="text-sm font-semibold text-white">Crear nuevo perfil</h3>
          <button type="button" id="hadronProfBackGrid" class="text-xs text-[#98989d] hover:text-white">← Volver</button>
        </div>
        <div class="space-y-3">
          <div>
            <label class="block text-[11px] text-[#98989d] mb-1">Nombre del perfil *</label>
            <input id="hadronProfNewName" type="text" required placeholder="Ej.: Sucursal Norte, Alquileres, Pruebas..." class="cu-input w-full px-3 py-2 text-xs" />
          </div>
          <div>
            <label class="block text-[11px] text-[#98989d] mb-1.5">Color del logo constelación</label>
            <div class="flex flex-wrap gap-2">${swatches}</div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label class="block text-[11px] text-[#98989d] mb-1">Inmobiliaria propia (opcional)</label>
              <input id="hadronProfNewAgency" type="text" placeholder="Hereda la global si queda vacío" class="cu-input w-full px-3 py-1.5 text-xs" />
            </div>
            <div>
              <label class="block text-[11px] text-[#98989d] mb-1">Matrícula propia (opcional)</label>
              <input id="hadronProfNewCred" type="text" placeholder="Hereda la global si queda vacío" class="cu-input w-full px-3 py-1.5 text-xs" />
            </div>
          </div>
          <div class="cu-elevated p-3 space-y-2">
            <label class="block text-[11px] font-semibold text-white">Contraseña de cifrado (opcional)</label>
            <input id="hadronProfNewPass" type="password" autocomplete="new-password" placeholder="Dejar vacío para perfil abierto (mín. 4 caracteres si usás clave)" class="cu-input w-full px-3 py-1.5 text-xs" />
            <p class="text-[10.5px] text-[#98989d]">Si ponés contraseña, la base de datos, fotos, notas y backups de este perfil quedan cifrados. Te daremos un código de recuperación único por si la olvidás.</p>
          </div>
        </div>
        <div class="flex justify-end gap-2 pt-2 border-t border-white/10">
          <button type="button" id="hadronProfCancelCreate" class="cu-btn-secondary px-4 py-1.5 text-xs">Cancelar</button>
          <button type="submit" class="cu-btn-primary px-4 py-1.5 text-xs font-semibold">Crear perfil</button>
        </div>
      </form>
    `;
  }

  function renderRecoveryView() {
    return `
      <div class="cu-card shadow-2xl max-w-md w-full p-6 space-y-4 border border-[#ffd60a]/40">
        <div class="space-y-1">
          <div class="text-xs font-semibold uppercase tracking-wider text-[#ffd60a]">Guardá tu código de recuperación</div>
          <h3 class="text-sm font-semibold text-white">Se muestra una sola vez</h3>
          <p class="text-xs text-[#98989d]">Si alguna vez olvidás la contraseña de este perfil, este código es la única forma de desbloquear tus datos.</p>
        </div>
        <div class="bg-black/50 border border-white/15 rounded-xl p-3.5 text-center font-mono-code text-base font-bold tracking-widest text-[#64d2ff] select-all">
          ${esc(state.recoveryCode)}
        </div>
        <div class="flex gap-2">
          <button type="button" id="hadronProfCopyRecovery" class="cu-btn-secondary flex-1 py-2 text-xs font-semibold">Copiar código</button>
          <button type="button" id="hadronProfDoneRecovery" class="cu-btn-primary flex-1 py-2 text-xs font-semibold">Ya lo guardé</button>
        </div>
      </div>
    `;
  }

  function renderDeleteConfirmView() {
    const p = state.profiles.find((x) => x.id === state.deleteTargetId);
    if (!p) return renderGridView();
    return `
      <form id="hadronProfDeleteConfirmForm" class="cu-card shadow-2xl max-w-md w-full p-6 space-y-4 border border-[#ff453a]/40">
        <div class="space-y-1">
          <div class="text-xs font-semibold uppercase tracking-wider text-[#ff6961]">Confirmar eliminación definitiva</div>
          <h3 class="text-sm font-semibold text-white">Eliminar perfil "${esc(p.name)}"</h3>
          <p class="text-xs text-[#98989d]">Se borrarán permanentemente su base de datos, fotos, notas y sesiones guardadas en disco. Esta acción no se puede deshacer.</p>
        </div>
        <div>
          <label class="block text-[11px] text-[#98989d] mb-1">Escribí exactamente <strong class="text-white">${esc(p.name)}</strong> para confirmar:</label>
          <input id="hadronProfDeleteConfirmInput" type="text" autocomplete="off" required placeholder="${esc(p.name)}" class="cu-input w-full px-3 py-2 text-xs" />
        </div>
        <div class="flex justify-end gap-2 pt-2 border-t border-white/10">
          <button type="button" id="hadronProfCancelDelete" class="cu-btn-secondary px-4 py-1.5 text-xs">Cancelar</button>
          <button type="submit" class="px-4 py-1.5 rounded-lg bg-[#ff453a] hover:bg-[#ff5a50] text-white text-xs font-semibold transition">Eliminar definitivamente</button>
        </div>
      </form>
    `;
  }

  function renderManageView() {
    const p = state.profiles.find((x) => x.id === state.manageTargetId);
    if (!p) return renderGridView();
    const swatches = PALETTE.map((c) => `
      <label class="cursor-pointer">
        <input type="radio" name="editProfColor" value="${c}" ${p.color === c ? 'checked' : ''} class="sr-only peer" />
        <span class="block w-6 h-6 rounded-full border-2 border-transparent peer-checked:border-white peer-checked:scale-110 transition-transform" style="background:${c}"></span>
      </label>
    `).join('');

    const recentBackups = state.backupHistory
      .filter((b) => b.profile_id === p.id)
      .slice(0, 4)
      .map((b) => `
        <button type="button" data-open-backup-path="${esc(b.path || '')}" class="w-full text-left px-2 py-1.5 rounded-lg hover:bg-white/[0.08] transition-colors text-[10.5px] text-[#aeaeb2] hover:text-white flex items-center justify-between gap-2" title="Abrir ubicación del backup en el Explorador">
          <span class="truncate">${b.encrypted ? '🔒 ' : '📦 '}${esc(b.filename)}</span>
          <span class="shrink-0 font-mono-code text-[#8e8e93]">${esc(b.created_at)}</span>
        </button>
      `).join('') || '<div class="text-[11px] text-[#8e8e93]">Todavía no hay backups registrados para este perfil.</div>';

    return `
      <div class="cu-card shadow-2xl max-w-xl w-full p-6 space-y-4 border border-white/15">
        <div class="flex items-center justify-between border-b border-white/10 pb-3">
          <div class="flex items-center gap-2.5 min-w-0">
            ${renderHadronProfileLogo(p.logo_seed || hashSeed(p.id), p.color, p.bg_color, 30, p.encrypted)}
            <h3 class="text-sm font-semibold text-white truncate">Configurar perfil: ${esc(p.name)}</h3>
          </div>
          <button type="button" id="hadronProfBackGrid" class="text-xs text-[#98989d] hover:text-white shrink-0">← Volver</button>
        </div>

        <form id="hadronProfEditMetaForm" class="space-y-3">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label class="block text-[11px] text-[#98989d] mb-1">Nombre</label>
              <input id="hadronProfEditName" type="text" value="${esc(p.name)}" required class="cu-input w-full px-3 py-1.5 text-xs" />
            </div>
            <div>
              <label class="block text-[11px] text-[#98989d] mb-1">Bloqueo por inactividad</label>
              <select id="hadronProfAutoLock" class="cu-input w-full px-3 py-1.5 text-xs">
                <option value="0" ${state.autoLockMinutes === 0 ? 'selected' : ''}>Desactivado</option>
                <option value="5" ${state.autoLockMinutes === 5 ? 'selected' : ''}>5 minutos</option>
                <option value="15" ${state.autoLockMinutes === 15 ? 'selected' : ''}>15 minutos</option>
                <option value="30" ${state.autoLockMinutes === 30 ? 'selected' : ''}>30 minutos</option>
              </select>
            </div>
          </div>
          <div>
            <label class="block text-[11px] text-[#98989d] mb-1.5">Color del logo</label>
            <div class="flex flex-wrap gap-2">${swatches}</div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label class="block text-[11px] text-[#98989d] mb-1">Inmobiliaria del perfil (opcional)</label>
              <input id="hadronProfEditAgency" type="text" value="${esc(p.agency_override || '')}" placeholder="Vacío = usa datos globales" class="cu-input w-full px-3 py-1.5 text-xs" />
            </div>
            <div>
              <label class="block text-[11px] text-[#98989d] mb-1">Matrícula del perfil (opcional)</label>
              <input id="hadronProfEditCred" type="text" value="${esc(p.credential_override || '')}" placeholder="Vacío = usa datos globales" class="cu-input w-full px-3 py-1.5 text-xs" />
            </div>
          </div>
          <button type="submit" class="cu-btn-primary px-4 py-1.5 text-xs font-semibold">Guardar datos del perfil</button>
        </form>

        <form id="hadronProfPassForm" class="cu-elevated p-3.5 space-y-2.5">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-[#ffd60a]">
            ${p.encrypted ? '🔒 Perfil cifrado — Cambiar o quitar contraseña' : '🔓 Perfil abierto — Activar contraseña y cifrado'}
          </div>
          ${p.encrypted ? '<input id="hadronProfCurPass" type="password" placeholder="Contraseña actual o código de recuperación" required class="cu-input w-full px-3 py-1.5 text-xs" />' : ''}
          <input id="hadronProfSetNewPass" type="password" placeholder="${p.encrypted ? 'Nueva contraseña (dejar vacío para quitar cifrado)' : 'Nueva contraseña (mínimo 4 caracteres)'}" class="cu-input w-full px-3 py-1.5 text-xs" />
          <button type="submit" class="cu-btn-secondary px-3.5 py-1.5 text-xs font-semibold">
            ${p.encrypted ? 'Actualizar / Quitar contraseña' : 'Activar cifrado en este perfil'}
          </button>
        </form>

        <div class="cu-elevated p-3 space-y-1">
          <div class="text-[10.5px] font-semibold uppercase tracking-wider text-[#98989d] px-1">Últimos backups de este perfil (clic para abrir carpeta)</div>
          ${recentBackups}
        </div>

        ${!p.is_legacy_root && state.profiles.length > 1 ? `
          <div class="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
            <span class="text-[11px] text-[#ff6961]">Zona de eliminación irreversible</span>
            <button type="button" id="hadronProfDeleteBtn" class="px-3 py-1.5 rounded-lg bg-[#ff453a]/15 hover:bg-[#ff453a]/25 text-[#ff6961] text-xs font-semibold">Eliminar perfil</button>
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderOnboardingWelcomeView() {
    const defDir = (state.onboardingCfg && (state.onboardingCfg.default_workspace_dir || state.onboardingCfg.workspace_dir)) || '';
    return `
      <div class="relative w-full max-w-3xl mx-auto">
        <div class="pointer-events-none absolute -inset-6 rounded-[36px] opacity-60 blur-3xl" style="background: radial-gradient(circle at 20% 15%, rgba(10,132,255,0.28), transparent 55%), radial-gradient(circle at 85% 80%, rgba(191,90,242,0.22), transparent 55%);"></div>
        <div class="relative cu-card shadow-2xl w-full p-7 sm:p-9 space-y-6 border border-white/15 bg-[#16181f]/95 backdrop-blur-2xl rounded-3xl">
          <!-- Encabezado tipo inicio de sesión -->
          <div class="flex flex-col items-center text-center space-y-3 pb-4 border-b border-white/10">
            <div class="w-16 h-16 rounded-2xl flex items-center justify-center border border-white/15 shadow-lg shadow-blue-500/20 shrink-0" style="background: radial-gradient(circle at 50% 45%, rgba(56,189,248,0.28), #0f172a 72%);">
              <svg width="40" height="40" viewBox="0 0 32 32" fill="none" class="block" aria-hidden="true">
                <line x1="16" y1="16" x2="27" y2="16" stroke="rgba(255,255,255,0.78)" stroke-width="1.5"/>
                <line x1="16" y1="16" x2="24" y2="7" stroke="rgba(255,255,255,0.78)" stroke-width="1.5"/>
                <line x1="16" y1="16" x2="15" y2="5" stroke="rgba(255,255,255,0.78)" stroke-width="1.5"/>
                <line x1="16" y1="16" x2="6" y2="10" stroke="rgba(255,255,255,0.78)" stroke-width="1.5"/>
                <line x1="16" y1="16" x2="5" y2="21" stroke="rgba(255,255,255,0.78)" stroke-width="1.5"/>
                <line x1="16" y1="16" x2="14" y2="27" stroke="rgba(255,255,255,0.78)" stroke-width="1.5"/>
                <line x1="16" y1="16" x2="25" y2="24" stroke="rgba(255,255,255,0.78)" stroke-width="1.5"/>
                <circle cx="27" cy="16" r="2.2" fill="#64d2ff"/>
                <circle cx="24" cy="7" r="1.9" fill="#ffffff"/>
                <circle cx="15" cy="5" r="2.1" fill="#30d158"/>
                <circle cx="6" cy="10" r="1.9" fill="#d8b4fe"/>
                <circle cx="5" cy="21" r="2.1" fill="#64d2ff"/>
                <circle cx="14" cy="27" r="1.9" fill="#fbbf24"/>
                <circle cx="25" cy="24" r="2.1" fill="#30d158"/>
                <circle cx="16" cy="16" r="4.3" fill="#ffffff"/>
                <circle cx="16" cy="16" r="2.0" fill="#38bdf8"/>
              </svg>
            </div>
            <div class="space-y-1">
              <div class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#0a84ff]/15 border border-[#0a84ff]/30 text-[10px] font-bold uppercase tracking-widest text-[#64d2ff]">
                HADRON · CRM Inmobiliario Local
              </div>
              <h2 class="text-2xl font-bold tracking-tight text-white">Bienvenido a HADRON</h2>
              <p class="text-xs sm:text-sm text-[#aeaeb2] max-w-lg mx-auto leading-relaxed">
                Tus datos viven 100% en tu computadora. Elegí cómo querés iniciar tu espacio de trabajo:
              </p>
            </div>
          </div>

          <!-- 3 caminos principales de acceso -->
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <button type="button" id="hadronOnbOpenExisting" class="group text-left rounded-2xl border border-white/15 bg-white/[0.03] hover:bg-[#0a84ff]/[0.12] hover:border-[#0a84ff]/70 p-5 flex flex-col justify-between gap-4 transition-all duration-200 hover:-translate-y-0.5 cursor-pointer">
              <div class="space-y-2.5">
                <div class="w-10 h-10 rounded-xl bg-[#0a84ff]/15 border border-[#0a84ff]/30 flex items-center justify-center text-lg">📂</div>
                <div class="text-sm font-semibold text-white group-hover:text-[#64d2ff] transition-colors">Abrir carpeta existente</div>
                <p class="text-[11.5px] text-[#aeaeb2] leading-relaxed">
                  Vinculá una carpeta ya creada (<code class="font-mono-code text-[#64d2ff]">GestionInmobiliaria_Datos</code>) para entrar directo con tus perfiles, cartera y API I.A.
                </p>
              </div>
              <div class="text-[11px] font-semibold text-[#64d2ff] flex items-center gap-1 pt-1">Seleccionar carpeta →</div>
            </button>

            <button type="button" id="hadronOnbCreateNew" class="group text-left rounded-2xl border border-white/15 bg-white/[0.03] hover:bg-[#30d158]/[0.12] hover:border-[#30d158]/70 p-5 flex flex-col justify-between gap-4 transition-all duration-200 hover:-translate-y-0.5 cursor-pointer">
              <div class="space-y-2.5">
                <div class="w-10 h-10 rounded-xl bg-[#30d158]/15 border border-[#30d158]/30 flex items-center justify-center text-lg">✨</div>
                <div class="text-sm font-semibold text-white group-hover:text-[#30d158] transition-colors">Empezar desde cero</div>
                <p class="text-[11.5px] text-[#aeaeb2] leading-relaxed">
                  Elegí en qué carpeta nueva guardar tus datos (o un pendrive) y configurá tu primer perfil.
                </p>
              </div>
              <div class="text-[11px] font-semibold text-[#30d158] flex items-center gap-1 pt-1">Elegir ubicación nueva →</div>
            </button>

            <button type="button" id="hadronOnbFromBackup" class="group text-left rounded-2xl border border-white/15 bg-white/[0.03] hover:bg-[#bf5af2]/[0.12] hover:border-[#bf5af2]/70 p-5 flex flex-col justify-between gap-4 transition-all duration-200 hover:-translate-y-0.5 cursor-pointer">
              <div class="space-y-2.5">
                <div class="w-10 h-10 rounded-xl bg-[#bf5af2]/15 border border-[#bf5af2]/30 flex items-center justify-center text-lg">📦</div>
                <div class="text-sm font-semibold text-white group-hover:text-[#d8b4fe] transition-colors">Restaurar desde backup</div>
                <p class="text-[11.5px] text-[#aeaeb2] leading-relaxed">
                  Elegí dónde crear la carpeta e importá un respaldo <code class="font-mono-code text-[#d8b4fe]">.zip</code> con todas tus propiedades, fotos y notas.
                </p>
              </div>
              <div class="text-[11px] font-semibold text-[#d8b4fe] flex items-center gap-1 pt-1">Elegir carpeta y .zip →</div>
            </button>
          </div>

          ${defDir ? `
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl bg-white/[0.03] px-4 py-3.5 border border-white/10">
              <div class="min-w-0 flex-1 space-y-0.5">
                <div class="text-[11px] font-semibold text-white">Acceso rápido en Documentos</div>
                <div class="truncate font-mono-code text-[10.5px] text-[#8e8e93]" title="${esc(defDir)}">${esc(defDir)}</div>
              </div>
              <button type="button" id="hadronOnbUseDefault" class="cu-btn-primary px-4 py-2 text-xs font-semibold shrink-0">Usar Documentos →</button>
            </div>
          ` : ''}
        </div>
      </div>
    `;
  }

  function renderOnboardingIdentityView() {
    const cfg = state.onboardingCfg || {};
    // Al restaurar backup usar el nombre del perfil original del backup, nunca el nombre de la inmobiliaria
    const defaultName = (cfg.__restoredProfileName || '').trim();
    const backupLoaded = Boolean(cfg.__fromBackup);
    const bkStats = cfg.__backupStats || null;
    const backupSummaryBanner = (backupLoaded && bkStats)
      ? `<div class="rounded-xl border border-[#30d158]/35 bg-[#30d158]/10 px-3 py-2 text-[11px] text-[#86efac] flex items-center justify-between gap-2">
          <span>✓ Respaldo precargado: <b>${bkStats.properties}</b> propiedades · <b>${bkStats.clients}</b> clientes · <b>${bkStats.notes}</b> notas</span>
          <span class="text-[#30d158] font-semibold shrink-0">Listo</span>
        </div>`
      : '';
    return `
      <form id="hadronOnbIdentityForm" class="cu-card shadow-2xl max-w-xl w-full p-6 space-y-4 border border-white/15">
        <div class="flex items-center justify-between gap-3 border-b border-white/10 pb-3.5">
          <div class="flex items-center gap-3 min-w-0">
            ${renderHadronProfileLogo(202, '#34d399', '#06281e', 38, false)}
            <div class="min-w-0">
              <h2 class="text-base font-semibold text-white truncate">${backupLoaded ? 'Respaldo cargado — Confirmá tu perfil' : 'Configurá tu perfil inicial'}</h2>
              <p class="text-xs text-[#98989d]">El nombre del perfil es obligatorio. El resto podés completarlo ahora o después en Opciones.</p>
            </div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button type="button" id="onbBtnBackWelcome" class="cu-btn-secondary px-2.5 py-1.5 text-[11px]" title="Volver a opciones de bienvenida">← Volver</button>
            <button type="button" id="onbBtnImportBackup" class="cu-btn-secondary px-2.5 py-1.5 text-[11px]" title="Cargar datos, identidad y clave de API I.A. desde un backup .zip">📦 Backup</button>
          </div>
        </div>
        ${backupSummaryBanner}

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-[11px] text-white font-medium mb-1">Nombre del perfil *</label>
            <input id="onbProfileName" type="text" value="${esc(defaultName)}" required placeholder="Ej.: Principal, Tu Inmobiliaria..." class="cu-input w-full px-3 py-1.5 text-xs" />
          </div>
          <div>
            <label class="block text-[11px] text-[#98989d] mb-1">Contraseña del perfil (opcional)</label>
            <input id="onbProfilePass" type="password" autocomplete="new-password" placeholder="Vacío = abierto (mín. 4 caracteres)" class="cu-input w-full px-3 py-1.5 text-xs" />
          </div>
          <div>
            <label class="block text-[11px] text-[#98989d] mb-1">Inmobiliaria (opcional)</label>
            <input id="onbBrokerAgency" type="text" value="${esc(cfg.broker_agency || '')}" placeholder="Ej.: Tu Inmobiliaria" class="cu-input w-full px-3 py-1.5 text-xs" />
          </div>
          <div>
            <label class="block text-[11px] text-[#98989d] mb-1">Corredor y Matrícula (opcional)</label>
            <input id="onbBrokerCred" type="text" value="${esc(cfg.broker_credential || '')}" placeholder="Ej.: Corredor Mat. N° XXXX" class="cu-input w-full px-3 py-1.5 text-xs" />
          </div>
          <div class="sm:col-span-2">
            <label class="block text-[11px] text-[#98989d] mb-1">Clave de API I.A. (opcional)</label>
            <input id="onbGeminiKey" type="password" value="${esc(cfg.gemini_api_key || '')}" placeholder="AIzaSy... (para depurar textos y estrategias con API I.A.)" class="cu-input w-full px-3 py-1.5 text-xs font-mono-code" />
          </div>
        </div>

        <div id="onbBackupPassWrap" class="hidden cu-elevated p-3 space-y-2 border border-[#ffd60a]/40">
          <div class="text-[11px] font-semibold text-[#ffd60a]">Este backup está cifrado</div>
          <div class="flex gap-2">
            <input id="onbBackupPassInput" type="password" placeholder="Ingresá la contraseña del backup .zip" class="cu-input flex-1 px-3 py-1.5 text-xs" />
            <button type="button" id="onbBackupPassRetry" class="cu-btn-primary px-3 py-1.5 text-xs font-semibold">Restaurar</button>
          </div>
        </div>

        <div class="cu-elevated p-3 space-y-2">
          <div class="text-[11px] font-semibold text-[#d1d1d6]">Sesiones rápidas (opcional)</div>
          <div class="flex flex-wrap gap-2">
            <button type="button" id="onbBtnLoginExtCrm" class="cu-btn-secondary px-3 py-1.5 text-[11px] font-medium">🌐 Iniciar sesión en CRM Externo</button>
            <button type="button" id="onbBtnLoginFb" class="cu-btn-secondary px-3 py-1.5 text-[11px] font-medium">📘 Iniciar sesión en Facebook Marketplace</button>
          </div>
        </div>

        <div class="flex justify-end gap-2 pt-2 border-t border-white/10">
          <button type="button" id="onbBtnSkipIdentity" class="cu-btn-secondary px-4 py-1.5 text-xs">Más tarde</button>
          <button id="onbBtnSaveIdentity" type="submit" class="cu-btn-primary px-4 py-1.5 text-xs font-semibold transition-opacity ${defaultName ? '' : 'opacity-45 cursor-not-allowed'}" ${defaultName ? '' : 'disabled'}>Guardar y entrar</button>
        </div>
      </form>
    `;
  }

  function renderOverlay() {
    const el = ensureOverlay();
    if (state.viewMode === 'create') el.innerHTML = renderCreateView();
    else if (state.viewMode === 'manage') el.innerHTML = renderManageView();
    else if (state.viewMode === 'recovery') el.innerHTML = renderRecoveryView();
    else if (state.viewMode === 'delete_confirm') el.innerHTML = renderDeleteConfirmView();
    else if (state.viewMode === 'onboarding_welcome') el.innerHTML = renderOnboardingWelcomeView();
    else if (state.viewMode === 'onboarding_identity') el.innerHTML = renderOnboardingIdentityView();
    else el.innerHTML = renderGridView();
    bindOverlayEvents();
  }

  async function applySelectedWorkspaceDir(chosenDir, mode) {
    setBlockingLoader(true, 'Preparando espacio de trabajo', 'Vinculando carpeta local...');
    try {
      await apiJson('/api/config', 'POST', { workspace_dir: chosenDir, first_run_configured: true });
      const loaded = await apiJson('/api/state', 'GET').catch(() => null);
      const cfg = (loaded && loaded.config) || {};
      const hasIdentity = Boolean((cfg.broker_agency || '').trim() || (cfg.gemini_api_key || '').trim() || cfg.profile_configured);
      const hasData = Boolean(
        (Array.isArray(loaded && loaded.properties) && loaded.properties.length > 0) ||
        (Array.isArray(loaded && loaded.clients) && loaded.clients.length > 0)
      );
      setBlockingLoader(false);
      if (mode === 'backup') {
        state.onboardingCfg = cfg;
        state.viewMode = 'onboarding_identity';
        renderOverlay();
        await triggerOnboardingBackupRestore(null, null);
      } else if (mode === 'existing' && (hasIdentity || hasData)) {
        await apiJson('/api/config', 'POST', { first_run_configured: true, profile_configured: true }).catch(() => {});
        await refreshProfiles();
        if (state.profiles.length > 1 || state.locked) {
          notify('Carpeta vinculada. Elegí tu perfil para ingresar.');
          state.viewMode = 'grid';
          renderOverlay();
        } else {
          notify('Carpeta vinculada con tus datos y configuración.');
          window.location.reload();
        }
      } else {
        state.onboardingCfg = cfg;
        state.viewMode = 'onboarding_identity';
        renderOverlay();
      }
    } catch (err) {
      setBlockingLoader(false);
      notify(err.message, true);
    }
  }

  async function triggerOnboardingBackupRestore(passwordOpt, zipPathOpt) {
    setBlockingLoader(true, 'Importando respaldo', 'Restaurando propiedades, fotos y notas...');
    try {
      const body = { password: passwordOpt || null };
      const targetZip = zipPathOpt || state.pendingBackupZipPath || null;
      if (targetZip) body.zip_path = targetZip;
      const res = await apiJson('/api/backup/restore', 'POST', body);
      setBlockingLoader(false);
      if (!res || res.cancelled || res.status === 'cancelled') return;
      if (res.status === 'password_required') {
        state.pendingBackupZipPath = res.zip_path || null;
        const wrap = state.overlayEl && state.overlayEl.querySelector('#onbBackupPassWrap');
        if (wrap) wrap.classList.remove('hidden');
        const inp = state.overlayEl && state.overlayEl.querySelector('#onbBackupPassInput');
        if (inp) inp.focus();
        notify('Ese backup está cifrado. Ingresá su contraseña para restaurarlo.', true);
        return;
      }
      state.pendingBackupZipPath = null;
      const loaded = await apiJson('/api/state', 'GET').catch(() => null);
      const propsCount = Array.isArray(loaded && loaded.properties) ? loaded.properties.length : Number(res.count || 0);
      const clientsCount = Array.isArray(loaded && loaded.clients) ? loaded.clients.length : 0;
      const notesCount = Number(res.restored_notes || 0);
      const restoredProfName = String(res.restored_profile_name || '').trim();
      const cfg = Object.assign({}, (loaded && loaded.config) || state.onboardingCfg || {}, {
        __fromBackup: true,
        __restoredProfileName: restoredProfName,
        __backupStats: { properties: propsCount, clients: clientsCount, notes: notesCount }
      });
      state.onboardingCfg = cfg;
      notify(`Respaldo restaurado (${propsCount} propiedades). ${restoredProfName ? 'Perfil detectado: ' + restoredProfName + '.' : 'Elegí un nombre para tu perfil y guardá.'}`);
      renderOverlay();
    } catch (err) {
      setBlockingLoader(false);
      const msg = String((err && err.message) || err || '');
      if (/contrase|cifrad|password|decrypt/i.test(msg)) {
        const wrap = state.overlayEl && state.overlayEl.querySelector('#onbBackupPassWrap');
        if (wrap) wrap.classList.remove('hidden');
        notify('Contraseña incorrecta o backup cifrado. Revisá la clave e intentá de nuevo.', true);
      } else {
        notify(msg || 'No se pudo importar el backup.', true);
      }
    }
  }

  function bindOverlayEvents() {
    const el = state.overlayEl;
    if (!el) return;

    const closeBtn = el.querySelector('#hadronProfCloseBtn');
    if (closeBtn) closeBtn.addEventListener('click', hideOverlay);

    const newBtn = el.querySelector('#hadronProfNewBtn');
    if (newBtn) newBtn.addEventListener('click', () => { state.viewMode = 'create'; renderOverlay(); });

    const backBtn = el.querySelector('#hadronProfBackGrid');
    if (backBtn) backBtn.addEventListener('click', () => { state.viewMode = 'grid'; renderOverlay(); });

    const cancelCreate = el.querySelector('#hadronProfCancelCreate');
    if (cancelCreate) cancelCreate.addEventListener('click', () => { state.viewMode = 'grid'; renderOverlay(); });

    const lockNow = el.querySelector('#hadronProfLockNowBtn');
    if (lockNow) lockNow.addEventListener('click', lockCurrentProfile);

    const copyRec = el.querySelector('#hadronProfCopyRecovery');
    if (copyRec) {
      copyRec.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(state.recoveryCode);
          notify('Código de recuperación copiado al portapapeles.');
        } catch (_) {
          notify('Seleccioná y copiá el código manualmente.', true);
        }
      });
    }

    const doneRec = el.querySelector('#hadronProfDoneRecovery');
    if (doneRec) {
      doneRec.addEventListener('click', async () => {
        state.recoveryCode = '';
        if (state.reloadAfterRecovery) {
          state.reloadAfterRecovery = false;
          window.location.reload();
          return;
        }
        await refreshProfiles();
        state.viewMode = 'grid';
        renderOverlay();
      });
    }

    el.querySelectorAll('[data-prof-open]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-prof-open');
        const target = state.profiles.find((p) => p.id === id);
        if (!target) return;
        if (state.activeProfile && target.id === state.activeProfile.id && !state.locked) {
          hideOverlay();
          return;
        }
        if (target.encrypted) {
          state.selectedForUnlock = id;
          renderOverlay();
          const inp = el.querySelector('#hadronProfUnlockInput');
          if (inp) inp.focus();
          return;
        }
        await switchProfile(id, null);
      });
    });

    el.querySelectorAll('[data-prof-cancel-unlock]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedForUnlock = null;
        renderOverlay();
      });
    });

    el.querySelectorAll('[data-prof-unlock-form]').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = form.getAttribute('data-prof-unlock-form');
        const inp = form.querySelector('#hadronProfUnlockInput');
        const pass = inp ? inp.value : '';
        await switchProfile(id, pass);
      });
    });

    el.querySelectorAll('[data-prof-manage]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        state.manageTargetId = btn.getAttribute('data-prof-manage');
        try {
          const hist = await apiJson('/api/profiles/backups', 'GET');
          state.backupHistory = Array.isArray(hist.history) ? hist.history : [];
        } catch (_) {
          state.backupHistory = [];
        }
        state.viewMode = 'manage';
        renderOverlay();
      });
    });

    el.querySelectorAll('[data-open-backup-path]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const path = btn.getAttribute('data-open-backup-path') || '';
        if (!path) return;
        try {
          await apiJson('/api/open-path', 'POST', { path, reveal: true });
        } catch (err) {
          notify('No se pudo abrir la carpeta del backup: ' + err.message, true);
        }
      });
    });

    const createForm = el.querySelector('#hadronProfCreateForm');
    if (createForm) {
      createForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = (el.querySelector('#hadronProfNewName') || {}).value || '';
        const colorEl = createForm.querySelector('input[name="profColor"]:checked');
        const color = colorEl ? colorEl.value : '';
        const agency = (el.querySelector('#hadronProfNewAgency') || {}).value || '';
        const cred = (el.querySelector('#hadronProfNewCred') || {}).value || '';
        const password = (el.querySelector('#hadronProfNewPass') || {}).value || '';
        try {
          const res = await apiJson('/api/profiles/create', 'POST', {
            name,
            color: color || null,
            agency_override: agency,
            credential_override: cred,
            password: password || null
          });
          notify(`Perfil "${name}" creado correctamente.`);
          if (res.recovery_code) {
            state.recoveryCode = res.recovery_code;
            state.viewMode = 'recovery';
            renderOverlay();
          } else {
            await refreshProfiles();
            state.viewMode = 'grid';
            renderOverlay();
          }
        } catch (err) {
          notify(err.message, true);
        }
      });
    }

    const editForm = el.querySelector('#hadronProfEditMetaForm');
    if (editForm) {
      editForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = (el.querySelector('#hadronProfEditName') || {}).value || '';
        const colorEl = editForm.querySelector('input[name="editProfColor"]:checked');
        const color = colorEl ? colorEl.value : '#38bdf8';
        const agency = (el.querySelector('#hadronProfEditAgency') || {}).value || '';
        const cred = (el.querySelector('#hadronProfEditCred') || {}).value || '';
        const autoLock = Number((el.querySelector('#hadronProfAutoLock') || {}).value || 0);
        try {
          await apiJson('/api/profiles/update', 'POST', {
            profile_id: state.manageTargetId,
            name,
            color,
            agency_override: agency,
            credential_override: cred,
            auto_lock_minutes: autoLock
          });
          notify('Perfil actualizado.');
          await refreshProfiles();
          state.viewMode = 'grid';
          renderOverlay();
        } catch (err) {
          notify(err.message, true);
        }
      });
    }

    const passForm = el.querySelector('#hadronProfPassForm');
    if (passForm) {
      passForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const curPass = (el.querySelector('#hadronProfCurPass') || {}).value || '';
        const newPass = (el.querySelector('#hadronProfSetNewPass') || {}).value || '';
        try {
          const res = await apiJson('/api/profiles/password', 'POST', {
            profile_id: state.manageTargetId,
            current_password: curPass || null,
            new_password: newPass || null
          });
          if (res.recovery_code) {
            state.recoveryCode = res.recovery_code;
            state.viewMode = 'recovery';
            renderOverlay();
          } else {
            notify('Seguridad del perfil actualizada.');
            await refreshProfiles();
            state.viewMode = 'grid';
            renderOverlay();
          }
        } catch (err) {
          notify(err.message, true);
        }
      });
    }

    const delBtn = el.querySelector('#hadronProfDeleteBtn');
    if (delBtn) {
      delBtn.addEventListener('click', () => {
        state.deleteTargetId = state.manageTargetId;
        state.viewMode = 'delete_confirm';
        renderOverlay();
        const inp = el.querySelector('#hadronProfDeleteConfirmInput');
        if (inp) inp.focus();
      });
    }

    const cancelDelBtn = el.querySelector('#hadronProfCancelDelete');
    if (cancelDelBtn) {
      cancelDelBtn.addEventListener('click', () => {
        state.deleteTargetId = null;
        state.viewMode = 'manage';
        renderOverlay();
      });
    }

    const delConfirmForm = el.querySelector('#hadronProfDeleteConfirmForm');
    if (delConfirmForm) {
      delConfirmForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const p = state.profiles.find((x) => x.id === state.deleteTargetId);
        if (!p) return;
        const typed = (el.querySelector('#hadronProfDeleteConfirmInput') || {}).value || '';
        setBlockingLoader(true, `Eliminando perfil "${p.name}"...`);
        try {
          await apiJson('/api/profiles/delete', 'POST', {
            profile_id: p.id,
            confirm_name: typed
          });
          notify(`Perfil "${p.name}" y todos sus archivos eliminados.`);
          window.location.reload();
        } catch (err) {
          setBlockingLoader(false);
          notify(err.message, true);
        }
      });
    }

    // Onboarding Step 1
    const onbExisting = el.querySelector('#hadronOnbOpenExisting');
    if (onbExisting) {
      onbExisting.addEventListener('click', async () => {
        try {
          const picked = await apiJson('/api/pick-folder', 'POST', {});
          if (picked && picked.path) await applySelectedWorkspaceDir(picked.path, 'existing');
        } catch (err) {
          notify(err.message, true);
        }
      });
    }

    const onbCreateNew = el.querySelector('#hadronOnbCreateNew');
    if (onbCreateNew) {
      onbCreateNew.addEventListener('click', async () => {
        try {
          const picked = await apiJson('/api/pick-folder', 'POST', {});
          if (picked && picked.path) await applySelectedWorkspaceDir(picked.path, 'new');
        } catch (err) {
          notify(err.message, true);
        }
      });
    }

    const onbFromBackup = el.querySelector('#hadronOnbFromBackup');
    if (onbFromBackup) {
      onbFromBackup.addEventListener('click', async () => {
        try {
          const picked = await apiJson('/api/pick-folder', 'POST', {});
          if (picked && picked.path) {
            await applySelectedWorkspaceDir(picked.path, 'backup');
          }
        } catch (err) {
          notify(err.message, true);
        }
      });
    }

    const onbDefault = el.querySelector('#hadronOnbUseDefault');
    if (onbDefault) {
      onbDefault.addEventListener('click', async () => {
        const defDir = (state.onboardingCfg && (state.onboardingCfg.default_workspace_dir || state.onboardingCfg.workspace_dir)) || '';
        if (defDir) await applySelectedWorkspaceDir(defDir, 'existing');
      });
    }

    // Onboarding Step 2
    const onbBackWelcome = el.querySelector('#onbBtnBackWelcome');
    if (onbBackWelcome) {
      onbBackWelcome.addEventListener('click', () => {
        state.viewMode = 'onboarding_welcome';
        renderOverlay();
      });
    }
    const onbNameInp = el.querySelector('#onbProfileName');
    const onbSaveBtn = el.querySelector('#onbBtnSaveIdentity');
    if (onbNameInp && onbSaveBtn) {
      const syncSaveBtn = () => {
        const ok = onbNameInp.value.trim().length > 0;
        onbSaveBtn.disabled = !ok;
        onbSaveBtn.classList.toggle('opacity-45', !ok);
        onbSaveBtn.classList.toggle('cursor-not-allowed', !ok);
      };
      onbNameInp.addEventListener('input', syncSaveBtn);
      syncSaveBtn();
    }

    const onbImportBtn = el.querySelector('#onbBtnImportBackup');
    if (onbImportBtn) {
      onbImportBtn.addEventListener('click', () => {
        state.pendingBackupZipPath = null;
        triggerOnboardingBackupRestore(null, null);
      });
    }
    const onbBackupRetry = el.querySelector('#onbBackupPassRetry');
    if (onbBackupRetry) {
      onbBackupRetry.addEventListener('click', () => {
        const p = ((el.querySelector('#onbBackupPassInput') || {}).value || '').trim();
        triggerOnboardingBackupRestore(p || null, state.pendingBackupZipPath || null);
      });
    }

    const onbExtCrm = el.querySelector('#onbBtnLoginExtCrm');
    if (onbExtCrm) {
      onbExtCrm.addEventListener('click', () => {
        if (window.HadronExternalCrm && typeof window.HadronExternalCrm.open === 'function') {
          window.HadronExternalCrm.open('https://www.adinco.net/', 'CRM Externo');
        }
      });
    }

    const onbFb = el.querySelector('#onbBtnLoginFb');
    if (onbFb) {
      onbFb.addEventListener('click', () => {
        if (window.HadronFbAssistant && typeof window.HadronFbAssistant.open === 'function') {
          window.HadronFbAssistant.open();
        }
      });
    }

    const onbSkip = el.querySelector('#onbBtnSkipIdentity');
    if (onbSkip) {
      onbSkip.addEventListener('click', async () => {
        try {
          await apiJson('/api/config', 'POST', { first_run_configured: true, profile_configured: true });
        } catch (_) {}
        window.location.reload();
      });
    }

    const onbIdentityForm = el.querySelector('#hadronOnbIdentityForm');
    if (onbIdentityForm) {
      onbIdentityForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const prevCfg = state.onboardingCfg || {};
        const rawTypedName = ((el.querySelector('#onbProfileName') || {}).value || '').trim();
        const agency = ((el.querySelector('#onbBrokerAgency') || {}).value || '').trim();
        const profName = rawTypedName || (prevCfg.__restoredProfileName || '').trim();
        if (!profName) {
          notify('Ingresá un nombre para tu perfil.', true);
          return;
        }
        const profPass = ((el.querySelector('#onbProfilePass') || {}).value || '').trim();
        const cred = ((el.querySelector('#onbBrokerCred') || {}).value || '').trim();
        const apiKey = ((el.querySelector('#onbGeminiKey') || {}).value || '').trim();
        try {
          await apiJson('/api/config', 'POST', {
            broker_agency: agency || (prevCfg.__fromBackup ? (prevCfg.broker_agency || '') : ''),
            broker_credential: cred || (prevCfg.__fromBackup ? (prevCfg.broker_credential || '') : ''),
            gemini_api_key: apiKey || (prevCfg.__fromBackup ? (prevCfg.gemini_api_key || '') : ''),
            gemini_model: prevCfg.gemini_model || 'gemini-3.8-flash',
            first_run_configured: true,
            profile_configured: true
          });
          await apiJson('/api/profiles/update', 'POST', {
            profile_id: 'principal',
            name: profName
          }).catch(() => {});
          if (profPass.length >= 4) {
            const pwRes = await apiJson('/api/profiles/password', 'POST', {
              profile_id: 'principal',
              current_password: null,
              new_password: profPass
            });
            if (pwRes && pwRes.recovery_code) {
              state.recoveryCode = pwRes.recovery_code;
              state.reloadAfterRecovery = true;
              state.viewMode = 'recovery';
              renderOverlay();
              return;
            }
          }
          notify('Perfil configurado. Cargando tu cartera...');
          window.location.reload();
        } catch (err) {
          notify(err.message, true);
        }
      });
    }
  }

  async function switchProfile(profileId, password) {
    setBlockingLoader(true, 'Abriendo perfil', 'Cargando base de datos y configuración...');
    try {
      await apiJson('/api/profiles/select', 'POST', {
        profile_id: profileId,
        password: password || null
      });
      state.locked = false;
      window.location.reload();
    } catch (err) {
      setBlockingLoader(false);
      notify(err.message, true);
    }
  }

  async function lockCurrentProfile() {
    setBlockingLoader(true, 'Bloqueando perfil', 'Cerrando ventanas y cifrando datos...', 5, false);
    if (state.overlayEl) {
      state.overlayEl.classList.add('hidden');
      state.overlayEl.classList.remove('flex');
    }
    try {
      await apiJson('/api/profiles/lock', 'POST', {});
      state.locked = true;
      await refreshProfiles();
      setBlockingLoader(false);
      openOverlay('grid');
      notify('Perfil bloqueado y cifrado en disco.');
    } catch (err) {
      setBlockingLoader(false);
      notify(err.message, true);
    }
  }

  async function refreshProfiles() {
    try {
      const data = await apiJson('/api/profiles/list', 'GET');
      state.profiles = Array.isArray(data.profiles) ? data.profiles : [];
      state.activeProfile = data.active_profile || null;
      state.locked = !!data.profile_locked;
      state.autoLockMinutes = Number(data.auto_lock_minutes || 0);
      updateTopChip();
    } catch (_) {
      // Silencioso en modo demo/browser sin backend
    }
  }

  function setupAutoLockAndShortcuts() {
    const touch = () => { state.lastActivityAt = Date.now(); };
    ['mousemove', 'keydown', 'click', 'touchstart'].forEach((ev) => {
      window.addEventListener(ev, touch, { passive: true });
    });

    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'l') {
        if (state.activeProfile && state.activeProfile.encrypted && !state.locked) {
          e.preventDefault();
          lockCurrentProfile();
        }
      }
    });

    window.setInterval(() => {
      if (state.locked || !state.activeProfile || !state.activeProfile.encrypted) return;
      if (!state.autoLockMinutes || state.autoLockMinutes <= 0) return;
      const idleMs = Date.now() - state.lastActivityAt;
      if (idleMs >= state.autoLockMinutes * 60 * 1000) {
        lockCurrentProfile();
      }
    }, 15000);
  }

  async function init() {
    const btn = document.getElementById('btnProfileSwitcher');
    if (btn) {
      btn.addEventListener('click', async () => {
        await refreshProfiles();
        openOverlay('grid');
      });
    }
    setupAutoLockAndShortcuts();
    await refreshProfiles();
    if (window.__HADRON_PENDING_ONBOARDING__) {
      const pend = window.__HADRON_PENDING_ONBOARDING__;
      window.__HADRON_PENDING_ONBOARDING__ = null;
      state.onboardingCfg = pend.cfg || {};
      openOverlay(pend.step === 'identity' ? 'onboarding_identity' : 'onboarding_welcome');
      return;
    }
    if (state.locked) {
      openOverlay('grid');
    }
  }

  window.HadronProfiles = {
    open: () => openOverlay('grid'),
    lock: lockCurrentProfile,
    refresh: refreshProfiles,
    openOnboarding: (cfg, step) => {
      state.onboardingCfg = cfg || {};
      openOverlay(step === 'identity' ? 'onboarding_identity' : 'onboarding_welcome');
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
