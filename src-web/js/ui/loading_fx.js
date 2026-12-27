/**
 * src-web/js/hadron_loading_fx.js
 * HADRON — Pantalla de carga unificada con animación fluida, barra de progreso real
 * y opción de enviar a segundo plano (en todas las cargas excepto el bloqueo de perfil).
 */
(function () {
  'use strict';

  let rafId = null;
  let particles = [];
  let inBackground = false;
  let currentAllowBg = true;
  let lastState = { title: 'Procesando...', sub: '', pct: null, detail: '' };

  function initParticles() {
    const colors = ['#0a84ff', '#64d2ff', '#bf5af2', '#30d158', '#ff9f0a'];
    particles = Array.from({ length: 30 }, (_, i) => ({
      angle: (Math.PI * 2 * i) / 30,
      radius: 20 + (i % 5) * 10,
      speed: (i % 2 === 0 ? 1 : -1) * (0.022 + (i % 4) * 0.009),
      size: 1.7 + (i % 3) * 1.0,
      color: colors[i % colors.length],
      phase: Math.random() * Math.PI * 2
    }));
  }

  function ensureBgToast() {
    let toast = document.getElementById('hadronBgProgressToast');
    if (toast) return toast;
    toast = document.createElement('div');
    toast.id = 'hadronBgProgressToast';
    toast.className = 'hidden fixed bottom-4 right-4 z-[95] items-center gap-3 px-3.5 py-2.5 rounded-2xl bg-[#1c1c1e]/95 border border-[#0a84ff]/45 shadow-2xl backdrop-blur-md text-xs text-white max-w-xs';
    toast.innerHTML = `
      <span class="w-2 h-2 rounded-full bg-[#64d2ff] animate-pulse shrink-0"></span>
      <div class="min-w-0 flex-1">
        <div id="hadronBgToastTitle" class="font-semibold text-white truncate">Procesando...</div>
        <div id="hadronBgToastSub" class="text-[10.5px] text-[#98989d] truncate">En segundo plano</div>
      </div>
      <span id="hadronBgToastPct" class="font-mono-code text-[10.5px] text-[#64d2ff] font-bold shrink-0"></span>
      <button type="button" id="hadronBgToastShowBtn" class="px-2.5 py-1 rounded-lg bg-[#0a84ff]/20 hover:bg-[#0a84ff]/35 text-[#64d2ff] font-semibold text-[11px] shrink-0">Ver</button>
    `;
    document.body.appendChild(toast);
    const btn = toast.querySelector('#hadronBgToastShowBtn');
    if (btn) {
      btn.addEventListener('click', () => {
        inBackground = false;
        toast.classList.add('hidden');
        toast.classList.remove('flex');
        const overlay = document.getElementById('loadingOverlay');
        if (overlay) {
          overlay.classList.remove('hidden');
          overlay.classList.add('flex');
        }
      });
    }
    return toast;
  }

  function syncBgButtonVisibility() {
    const btn = document.getElementById('btnLoadingBackground');
    if (!btn) return;
    if (currentAllowBg) {
      btn.classList.remove('hidden');
    } else {
      btn.classList.add('hidden');
      inBackground = false;
      const toast = document.getElementById('hadronBgProgressToast');
      if (toast) {
        toast.classList.add('hidden');
        toast.classList.remove('flex');
      }
    }
  }

  function syncBgToastContent() {
    const toast = document.getElementById('hadronBgProgressToast');
    if (!toast) return;
    const tEl = document.getElementById('hadronBgToastTitle');
    const sEl = document.getElementById('hadronBgToastSub');
    const pEl = document.getElementById('hadronBgToastPct');
    if (tEl) tEl.textContent = lastState.title || 'Procesando...';
    if (sEl) sEl.textContent = lastState.detail || lastState.sub || 'En segundo plano';
    if (pEl) pEl.textContent = typeof lastState.pct === 'number' ? `${Math.round(lastState.pct)}%` : '';
  }

  function sendToBackground() {
    if (!currentAllowBg) return;
    inBackground = true;
    const overlay = document.getElementById('loadingOverlay');
    if (overlay) {
      overlay.classList.add('hidden');
      overlay.classList.remove('flex');
    }
    const toast = ensureBgToast();
    syncBgToastContent();
    toast.classList.remove('hidden');
    toast.classList.add('flex');
  }

  function setOverlayText(title, sub, pct, detail) {
    const tEl = document.getElementById('loadingTitle');
    const sEl = document.getElementById('loadingSub');
    const pEl = document.getElementById('loadingProgressPct');
    const bEl = document.getElementById('loadingProgressBar');
    const dEl = document.getElementById('loadingProgressDetail');

    if (title !== undefined) {
      lastState.title = title || 'Procesando...';
      if (tEl) tEl.textContent = lastState.title;
    }
    if (sub !== undefined) {
      lastState.sub = sub || '';
      if (sEl) sEl.textContent = lastState.sub;
    }
    if (detail !== undefined) {
      lastState.detail = detail || '';
      if (dEl) dEl.textContent = lastState.detail;
    }

    if (typeof pct === 'number' && !Number.isNaN(pct)) {
      const clamped = Math.max(0, Math.min(100, Math.round(pct)));
      lastState.pct = clamped;
      if (bEl) {
        bEl.dataset.liveProgress = '1';
        bEl.classList.remove('animate-indeterminate');
        bEl.style.width = `${Math.max(4, clamped)}%`;
      }
      if (pEl) {
        pEl.dataset.liveProgress = '1';
        pEl.classList.remove('hidden');
        pEl.textContent = `${clamped}%`;
      }
    } else if (pct === null) {
      lastState.pct = null;
      if (bEl) {
        delete bEl.dataset.liveProgress;
        bEl.classList.add('animate-indeterminate');
        bEl.style.width = '35%';
      }
      if (pEl) {
        delete pEl.dataset.liveProgress;
        pEl.textContent = '...';
      }
    }

    if (inBackground) syncBgToastContent();
  }

  function enhanceLoadingOverlay() {
    const overlay = document.getElementById('loadingOverlay');
    if (!overlay || overlay.dataset.hadronFxEnhanced) return;
    overlay.dataset.hadronFxEnhanced = '1';

    const card = overlay.firstElementChild;
    if (!card) return;

    card.innerHTML = `
      <div class="flex flex-col items-center text-center space-y-3.5">
        <div class="relative w-full h-24 rounded-xl overflow-hidden bg-black/45 border border-white/10">
          <canvas id="hadronLoadingCanvas" class="w-full h-full block"></canvas>
          <span id="loadingProgressPct" class="absolute top-2 right-2.5 font-mono-code text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#0a84ff]/20 text-[#64d2ff] border border-[#0a84ff]/40">...</span>
        </div>
        <div class="w-full min-w-0 space-y-1">
          <div id="loadingTitle" class="text-sm font-bold text-white truncate">Procesando...</div>
          <div id="loadingSub" class="text-xs text-[#98989d] truncate">Preparando...</div>
        </div>
        <div class="w-full h-2 bg-[#2c2c2e] rounded-full overflow-hidden border border-white/10">
          <div id="loadingProgressBar" class="h-full rounded-full transition-all duration-200 animate-indeterminate" style="width:35%;background:linear-gradient(90deg,#0a84ff,#64d2ff,#30d158);"></div>
        </div>
        <div id="loadingProgressDetail" class="text-[11px] font-mono-code text-[#8e8e93] truncate w-full min-h-[16px]"></div>
        <button type="button" id="btnLoadingBackground" class="cu-btn-secondary px-3 py-1.5 text-[11px] text-[#d1d1d6] hover:text-white">Enviar a segundo plano</button>
      </div>
    `;

    const bgBtn = document.getElementById('btnLoadingBackground');
    if (bgBtn) {
      bgBtn.addEventListener('click', sendToBackground);
    }

    const stopAnim = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const startAnim = () => {
      const canvas = document.getElementById('hadronLoadingCanvas');
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(240, Math.floor(rect.width || 360));
      const h = Math.max(88, Math.floor(rect.height || 96));
      canvas.width = w;
      canvas.height = h;
      initParticles();

      let tick = 0;
      const frame = () => {
        if (overlay.classList.contains('hidden')) {
          stopAnim();
          return;
        }
        tick += 0.038;
        ctx.fillStyle = 'rgba(12, 14, 22, 0.28)';
        ctx.fillRect(0, 0, w, h);

        const cx = w / 2;
        const cy = h / 2;
        const coreR = 8 + Math.sin(tick * 2.2) * 2.2;
        const grad = ctx.createRadialGradient(cx, cy, 1, cx, cy, coreR * 2.3);
        grad.addColorStop(0, 'rgba(100, 210, 255, 0.92)');
        grad.addColorStop(0.5, 'rgba(191, 90, 242, 0.42)');
        grad.addColorStop(1, 'rgba(10, 132, 255, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, coreR * 2.3, 0, Math.PI * 2);
        ctx.fill();

        particles.forEach((p) => {
          p.angle += p.speed;
          const rx = p.radius * 2.1;
          const ry = p.radius * 0.62;
          const x = cx + Math.cos(p.angle) * rx;
          const y = cy + Math.sin(p.angle + Math.sin(tick + p.phase) * 0.22) * ry;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(x, y, p.size, 0, Math.PI * 2);
          ctx.fill();
        });

        rafId = requestAnimationFrame(frame);
      };
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(frame);
    };

    const obs = new MutationObserver(() => {
      if (!overlay.classList.contains('hidden')) {
        syncBgButtonVisibility();
        startAnim();
      } else {
        stopAnim();
        if (!inBackground) {
          const bar = document.getElementById('loadingProgressBar');
          const pct = document.getElementById('loadingProgressPct');
          const det = document.getElementById('loadingProgressDetail');
          if (bar) delete bar.dataset.liveProgress;
          if (pct) delete pct.dataset.liveProgress;
          if (det) delete det.dataset.liveProgress;
        }
      }
    });
    obs.observe(overlay, { attributes: true, attributeFilter: ['class'] });
  }

  function updateIngestProgress(payload) {
    if (!payload) return;
    currentAllowBg = true;
    syncBgButtonVisibility();
    const overlay = document.getElementById('loadingOverlay');
    const total = Number(payload.total || 0);
    const current = Number(payload.current || 0);
    const pct = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : null;

    if (!inBackground && overlay && overlay.classList.contains('hidden')) {
      overlay.classList.remove('hidden');
      overlay.classList.add('flex');
    }
    const item = payload.item ? String(payload.item) : '';
    const counts = (payload.added !== undefined || payload.merged !== undefined)
      ? ` · +${payload.added || 0} nuevas, ${payload.merged || 0} actualizadas`
      : '';
    const detail = total > 0 ? `${current}/${total}${item ? ' · ' + item : ''}${counts}` : item;
    setOverlayText(undefined, payload.phase || 'Procesando...', pct, detail);
  }

  function updateProfileLockProgress(payload) {
    if (!payload) return;
    currentAllowBg = false;
    inBackground = false;
    syncBgButtonVisibility();
    const done = Number(payload.done || 0);
    const total = Number(payload.total || 1);
    const pct = typeof payload.pct === 'number' ? payload.pct : Math.round((done / Math.max(1, total)) * 100);
    const stage = payload.stage || 'Cifrando y cerrando perfil...';
    const detail = total > 1 ? `${done}/${total} archivos protegidos` : '';
    setOverlayText('Bloqueando perfil', stage, pct, detail);
  }

  function bindTauriEvents() {
    const listen = window.__TAURI__ && window.__TAURI__.event && window.__TAURI__.event.listen;
    if (typeof listen !== 'function') return;
    listen('hadron://ingest-progress', (ev) => updateIngestProgress(ev && ev.payload));
    listen('hadron://profile-lock-progress', (ev) => updateProfileLockProgress(ev && ev.payload));
  }

  function hideAll() {
    inBackground = false;
    currentAllowBg = true;
    const overlay = document.getElementById('loadingOverlay');
    if (overlay) {
      overlay.classList.add('hidden');
      overlay.classList.remove('flex');
    }
    const toast = document.getElementById('hadronBgProgressToast');
    if (toast) {
      toast.classList.add('hidden');
      toast.classList.remove('flex');
    }
    setOverlayText('Procesando...', '', null, '');
  }

  const api = {
    show(title, sub, pct, detail, opts) {
      enhanceLoadingOverlay();
      inBackground = false;
      currentAllowBg = !(opts && opts.allowBackground === false);
      syncBgButtonVisibility();
      const overlay = document.getElementById('loadingOverlay');
      setOverlayText(title || 'Procesando...', sub || '', pct !== undefined ? pct : null, detail || '');
      if (overlay) {
        overlay.classList.remove('hidden');
        overlay.classList.add('flex');
      }
    },
    setProgress(pct, sub, detail) {
      setOverlayText(undefined, sub, pct, detail);
    },
    setAllowBackground(allow) {
      currentAllowBg = Boolean(allow);
      syncBgButtonVisibility();
    },
    sendToBackground,
    hide: hideAll,
    finish: hideAll
  };

  window.HadronLoadingFx = api;
  window.HadronLoadingFX = api;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      enhanceLoadingOverlay();
      bindTauriEvents();
    });
  } else {
    enhanceLoadingOverlay();
    bindTauriEvents();
  }
})();
