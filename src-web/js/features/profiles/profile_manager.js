/**
 * HADRON — Selector de Perfiles, Cambio Rápido y Seguridad (Estética Cupertino)
 * Ubicación modular por dominio según SPEC_02 y SPEC_03: src-web/js/features/profiles/profile_manager.js
 */
(function () {
  'use strict';

  const PALETTE = [
    '#0a84ff', '#30d158', '#ff9f0a', '#bf5af2', '#ff375f', '#64d2ff', '#ffd60a', '#5e5ce6'
  ];

  const state = {
    profiles: [],
    activeProfile: null,
    locked: false,
    autoLockMinutes: 0,
    lastActivityAt: Date.now(),
    overlayEl: null,
    selectedForUnlock: null,
    viewMode: 'grid', // 'grid' | 'create' | 'manage' | 'recovery'
    manageTargetId: null,
    recoveryCode: '',
    backupHistory: []
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function initials(name) {
    const parts = String(name || 'P').trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return String(name || 'P').trim().slice(0, 2).toUpperCase() || 'P';
  }

  function notify(msg, isError) {
    if (window.HadronApp && typeof window.HadronApp.toast === 'function') {
      window.HadronApp.toast(msg, isError ? 'error' : 'success');
    } else {
      console.log('[Perfiles]', msg);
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
    const dot = document.getElementById('profileChipDot');
    const nameEl = document.getElementById('profileChipName');
    const lockEl = document.getElementById('profileChipLock');
    const active = state.activeProfile;
    if (!active) return;
    if (dot) dot.style.backgroundColor = active.color || '#0a84ff';
    if (nameEl) nameEl.textContent = active.name || 'Principal';
    if (lockEl) lockEl.classList.toggle('hidden', !active.encrypted);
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
    if (state.locked) return; // No se puede cerrar si el perfil activo está bloqueado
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
      return `
        <div class="rounded-2xl border ${isActive ? 'border-[#0a84ff]/70 bg-[#0a84ff]/[0.08]' : 'border-white/10 bg-white/[0.04] hover:bg-white/[0.07]'} p-4 transition-all flex flex-col justify-between gap-3">
          <div class="flex items-start justify-between gap-2">
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-11 h-11 rounded-2xl flex items-center justify-center text-sm font-bold text-white shrink-0 shadow-md" style="background:${esc(p.color || '#0a84ff')}">
                ${esc(initials(p.name))}
              </div>
              <div class="min-w-0">
                <div class="flex items-center gap-1.5">
                  <span class="text-sm font-semibold text-white truncate">${esc(p.name)}</span>
                  ${p.encrypted ? '<span class="text-xs text-[#ffd60a]" title="Protegido con contraseña">🔒</span>' : ''}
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

    return `
      <div class="cu-card shadow-2xl max-w-2xl w-full p-6 space-y-5 border border-white/15">
        <div class="flex items-start justify-between gap-3 border-b border-white/10 pb-3.5">
          <div>
            <h2 class="text-base font-semibold text-white">${state.locked ? 'Perfil protegido — Desbloquear HADRON' : 'Selector de Perfiles'}</h2>
            <p class="text-xs text-[#98989d] mt-0.5">Cada perfil tiene su propia base de datos, fotos, notas y sesiones. La configuración global (tema, Gemini y CRMs) se mantiene.</p>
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
          <span class="text-[11px] text-[#8e8e93]">Cifrado local HENC1 · 100% offline</span>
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
            <label class="block text-[11px] text-[#98989d] mb-1.5">Color identificador</label>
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
          <p class="text-xs text-[#98989d]">Como HADRON es 100% local, si alguna vez olvidás la contraseña de este perfil, este código es la única forma de desbloquear tus datos.</p>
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
      .map((b) => `<div class="text-[10.5px] text-[#aeaeb2] flex items-center justify-between gap-2">
        <span class="truncate">${b.encrypted ? '🔒 ' : ''}${esc(b.filename)}</span>
        <span class="shrink-0 font-mono-code text-[#8e8e93]">${esc(b.created_at)}</span>
      </div>`).join('') || '<div class="text-[11px] text-[#8e8e93]">Todavía no hay backups registrados para este perfil.</div>';

    return `
      <div class="cu-card shadow-2xl max-w-xl w-full p-6 space-y-4 border border-white/15">
        <div class="flex items-center justify-between border-b border-white/10 pb-3">
          <h3 class="text-sm font-semibold text-white">Configurar perfil: ${esc(p.name)}</h3>
          <button type="button" id="hadronProfBackGrid" class="text-xs text-[#98989d] hover:text-white">← Volver</button>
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
            <label class="block text-[11px] text-[#98989d] mb-1.5">Color</label>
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

        <div class="cu-elevated p-3 space-y-1.5">
          <div class="text-[10.5px] font-semibold uppercase tracking-wider text-[#98989d]">Últimos backups de este perfil</div>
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

  function renderOverlay() {
    const el = ensureOverlay();
    if (state.viewMode === 'create') el.innerHTML = renderCreateView();
    else if (state.viewMode === 'manage') el.innerHTML = renderManageView();
    else if (state.viewMode === 'recovery') el.innerHTML = renderRecoveryView();
    else el.innerHTML = renderGridView();
    bindOverlayEvents();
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

    const createForm = el.querySelector('#hadronProfCreateForm');
    if (createForm) {
      createForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = (el.querySelector('#hadronProfNewName') || {}).value || '';
        const colorEl = createForm.querySelector('input[name="profColor"]:checked');
        const color = colorEl ? colorEl.value : '#30d158';
        const agency = (el.querySelector('#hadronProfNewAgency') || {}).value || '';
        const cred = (el.querySelector('#hadronProfNewCred') || {}).value || '';
        const password = (el.querySelector('#hadronProfNewPass') || {}).value || '';
        try {
          const res = await apiJson('/api/profiles/create', 'POST', {
            name,
            color,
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
        const color = colorEl ? colorEl.value : '#0a84ff';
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
      delBtn.addEventListener('click', async () => {
        const p = state.profiles.find((x) => x.id === state.manageTargetId);
        if (!p) return;
        const typed = window.prompt(`Para eliminar definitivamente "${p.name}" y su base local, escribí exactamente su nombre:`);
        if (!typed) return;
        try {
          await apiJson('/api/profiles/delete', 'POST', {
            profile_id: p.id,
            confirm_name: typed
          });
          notify(`Perfil "${p.name}" eliminado.`);
          window.location.reload();
        } catch (err) {
          notify(err.message, true);
        }
      });
    }
  }

  async function switchProfile(profileId, password) {
    try {
      await apiJson('/api/profiles/select', 'POST', {
        profile_id: profileId,
        password: password || null
      });
      state.locked = false;
      notify('Cambiando de perfil...');
      window.location.reload();
    } catch (err) {
      notify(err.message, true);
    }
  }

  async function lockCurrentProfile() {
    try {
      await apiJson('/api/profiles/lock', 'POST', {});
      state.locked = true;
      await refreshProfiles();
      openOverlay('grid');
      notify('Perfil bloqueado y cifrado en disco.');
    } catch (err) {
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
    if (state.locked) {
      openOverlay('grid');
    }
  }

  window.HadronProfiles = {
    open: () => openOverlay('grid'),
    lock: lockCurrentProfile,
    refresh: refreshProfiles
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
