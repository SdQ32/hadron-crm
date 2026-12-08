/**
 * src-web/js/hadron_loading_fx.js
 * HADRON v1.1.5d — Pantalla de carga con animación de partículas cuánticas (Canvas 60fps)
 * y barra de progreso en tiempo real conectada a eventos Rust `hadron://ingest-progress`.
 */
(function () {
  'use strict';

  let rafId = null;
  let safetyTimer = null;
  let particles = [];
  let minimizedToBg = false;
  let bgActive = false;

  function initParticles(w, h) {
    const colors = ['#0a84ff', '#64d2ff', '#bf5af2', '#30d158', '#ff9f0a'];
    particles = Array.from({ length: 34 }, (_, i) => ({
      angle: (Math.PI * 2 * i) / 34,
      radius: 22 + (i % 5) * 11,
      speed: (i % 2 === 0 ? 1 : -1) * (0.025 + (i % 4) * 0.011),
      size: 1.8 + (i % 3) * 1.1,
      color: colors[i % colors.length],
      phase: Math.random() * Math.PI * 2,
      cx: w / 2,
      cy: h / 2
    }));
  }

  function enhanceLoadingOverlay() {
    const overlay = document.getElementById('loadingOverlay');
    if (!overlay || overlay.dataset.hadronFxEnhanced) return;
    overlay.dataset.hadronFxEnhanced = '1';

    const card = overlay.firstElementChild;
    if (!card) return;

    card.innerHTML = `
      <div class="flex flex-col items-center text-center space-y-3">
        <div class="relative w-full h-28 rounded-xl overflow-hidden bg-black/40 border border-white/10">
          <canvas id="hadronLoadingCanvas" class="w-full h-full block"></canvas>
          <span id="loadingProgressPct" class="absolute top-2 right-2.5 font-mono-code text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#0a84ff]/20 text-[#64d2ff] border border-[#0a84ff]/40">...</span>
        </div>
        <div class="w-full min-w-0 space-y-1">
          <div id="loadingTitle" class="text-sm font-bold text-white truncate">Procesando...</div>
          <div id="loadingSub" class="text-xs text-[#98989d] truncate">Acelerando partículas de datos</div>
        </div>
        <div class="w-full h-2.5 bg-[#2c2c2e] rounded-full overflow-hidden border border-white/10">
          <div id="loadingProgressBar" class="h-full rounded-full transition-all duration-200 animate-indeterminate" style="width:35%;background:linear-gradient(90deg,#0a84ff,#64d2ff,#bf5af2);"></div>
        </div>
        <div id="loadingProgressDetail" class="text-[11px] font-mono-code text-[#8e8e93] truncate w-full min-h-[16px]"></div>
        <button id="btnLoadingEmergencyClose" type="button" class="cu-btn-secondary px-3 py-1 text-[11px] font-semibold">Enviar a segundo plano</button>
      </div>
    `;

    const ensureBgToast = () => {
      const box = document.getElementById('toastBox');
      if (!box) return null;
      let el = document.getElementById('hadronBgProgressToast');
      if (!el) {
        el = document.createElement('div');
        el.id = 'hadronBgProgressToast';
        el.className = 'cu-card border border-[#0a84ff]/50 px-3.5 py-2.5 rounded-xl shadow-2xl space-y-1.5 text-xs';
        el.innerHTML = `
          <div class="flex items-center justify-between gap-2">
            <span class="font-semibold text-white">⚡ Cargando en segundo plano</span>
            <div class="flex items-center gap-1.5">
              <span id="bgToastPct" class="font-mono-code text-[11px] text-[#64d2ff] font-bold">...</span>
              <button id="btnRestoreBgLoading" type="button" class="cu-btn-secondary px-2 py-0.5 text-[10px]">Ver</button>
            </div>
          </div>
          <div class="w-full h-1.5 bg-[#2c2c2e] rounded-full overflow-hidden">
            <div id="bgToastBar" class="h-full rounded-full transition-all duration-200" style="width:20%;background:linear-gradient(90deg,#0a84ff,#64d2ff,#bf5af2);"></div>
          </div>
          <div id="bgToastDetail" class="text-[10.5px] font-mono-code text-[#98989d] truncate">Procesando archivos...</div>
        `;
        box.appendChild(el);
        document.getElementById('btnRestoreBgLoading').addEventListener('click', () => {
          minimizedToBg = false;
          el.remove();
          overlay.classList.remove('hidden');
          overlay.classList.add('flex');
        });
      }
      return el;
    };

    const emergencyBtn = document.getElementById('btnLoadingEmergencyClose');
    if (emergencyBtn) {
      emergencyBtn.addEventListener('click', () => {
        minimizedToBg = true;
        bgActive = true;
        overlay.classList.add('hidden');
        overlay.classList.remove('flex');
        stopAnim();
        ensureBgToast();
      });
    }

    const startAnim = () => {
      const canvas = document.getElementById('hadronLoadingCanvas');
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(240, Math.floor(rect.width || 360));
      const h = Math.max(96, Math.floor(rect.height || 112));
      canvas.width = w;
      canvas.height = h;
      initParticles(w, h);

      if (safetyTimer) clearTimeout(safetyTimer);
      safetyTimer = setTimeout(() => {
        if (!overlay.classList.contains('hidden') && emergencyBtn) {
          emergencyBtn.classList.remove('hidden');
        }
      }, 15000);

      let tick = 0;
      const frame = () => {
        if (overlay.classList.contains('hidden')) {
          stopAnim();
          return;
        }
        tick += 0.04;
        ctx.fillStyle = 'rgba(12, 14, 22, 0.28)';
        ctx.fillRect(0, 0, w, h);

        const cx = w / 2;
        const cy = h / 2;

        // Núcleo hadrónico pulsante
        const coreR = 9 + Math.sin(tick * 2.4) * 2.5;
        const grad = ctx.createRadialGradient(cx, cy, 1, cx, cy, coreR * 2.4);
        grad.addColorStop(0, 'rgba(100, 210, 255, 0.95)');
        grad.addColorStop(0.5, 'rgba(191, 90, 242, 0.45)');
        grad.addColorStop(1, 'rgba(10, 132, 255, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, coreR * 2.4, 0, Math.PI * 2);
        ctx.fill();

        // Órbitas elípticas y partículas
        particles.forEach((p) => {
          p.angle += p.speed;
          const rx = p.radius * 2.15;
          const ry = p.radius * 0.68;
          const x = cx + Math.cos(p.angle) * rx;
          const y = cy + Math.sin(p.angle + Math.sin(tick + p.phase) * 0.25) * ry;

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

    const stopAnim = () => {
      if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
      if (safetyTimer) { clearTimeout(safetyTimer); safetyTimer = null; }
    };

    // Observar cuando #loadingOverlay se muestra u oculta
    const obs = new MutationObserver(() => {
      if (!overlay.classList.contains('hidden')) {
        const bar = document.getElementById('loadingProgressBar');
        const pct = document.getElementById('loadingProgressPct');
        const det = document.getElementById('loadingProgressDetail');
        if (bar && !bar.dataset.liveProgress) {
          bar.classList.add('animate-indeterminate');
          bar.style.width = '35%';
        }
        if (pct && !pct.dataset.liveProgress) pct.textContent = '...';
        if (det && !det.dataset.liveProgress) det.textContent = '';
        startAnim();
      } else {
        const bar = document.getElementById('loadingProgressBar');
        const pct = document.getElementById('loadingProgressPct');
        const det = document.getElementById('loadingProgressDetail');
        if (bar) delete bar.dataset.liveProgress;
        if (pct) delete pct.dataset.liveProgress;
        if (det) delete det.dataset.liveProgress;
        stopAnim();
        if (!minimizedToBg) { const bg = document.getElementById('hadronBgProgressToast'); if (bg) bg.remove(); }
      }
    });
    obs.observe(overlay, { attributes: true, attributeFilter: ['class'] });
  }

  function finishLoading() {
    minimizedToBg = false;
    const bgEl = document.getElementById('hadronBgProgressToast');
    if (bgEl) bgEl.remove();
  }

  function updateProgress(payload) {
    if (!payload) return;
    const overlay = document.getElementById('loadingOverlay');
    const total = Number(payload.total || 0);
    const current = Number(payload.current || 0);
    const pct = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 12;

    if (minimizedToBg) {
      const bgEl = document.getElementById('hadronBgProgressToast');
      if (bgEl) {
        const b = document.getElementById('bgToastBar');
        const p = document.getElementById('bgToastPct');
        const d = document.getElementById('bgToastDetail');
        if (b) b.style.width = `${Math.max(6, pct)}%`;
        if (p) p.textContent = total > 0 ? `${pct}%` : '...';
        if (d) d.textContent = total > 0
          ? `${current}/${total} · +${payload.added || 0} nuevas, ${payload.merged || 0} act.`
          : (payload.phase || 'Procesando...');
        if (total > 0 && current >= total && String(payload.phase || '').toLowerCase().includes('guardando')) {
          setTimeout(finishLoading, 900);
        }
      }
      return;
    }

    if (overlay && overlay.classList.contains('hidden')) {
      overlay.classList.remove('hidden');
      overlay.classList.add('flex');
    }
    const bar = document.getElementById('loadingProgressBar');
    const pctEl = document.getElementById('loadingProgressPct');
    const subEl = document.getElementById('loadingSub');
    const detEl = document.getElementById('loadingProgressDetail');

    if (bar) {
      bar.dataset.liveProgress = '1';
      bar.classList.remove('animate-indeterminate');
      bar.style.width = `${Math.max(5, pct)}%`;
    }
    if (pctEl) {
      pctEl.dataset.liveProgress = '1';
      pctEl.textContent = total > 0 ? `${pct}%` : '...';
    }
    if (subEl && payload.phase) {
      subEl.textContent = payload.phase;
    }
    if (detEl) {
      detEl.dataset.liveProgress = '1';
      const item = payload.item ? String(payload.item) : '';
      const counts = (payload.added !== undefined || payload.merged !== undefined)
        ? ` · +${payload.added || 0} nuevas, ${payload.merged || 0} actualizadas`
        : '';
      detEl.textContent = total > 0
        ? `${current} / ${total}${counts}${item ? ' · ' + item : ''}`
        : item;
    }
  }

  function bindTauriProgressListener() {
    if (window.__TAURI__ && window.__TAURI__.event && typeof window.__TAURI__.event.listen === 'function') {
      window.__TAURI__.event.listen('hadron://ingest-progress', (event) => {
        updateProgress(event && event.payload ? event.payload : null);
      }).catch(() => {});
    }
  }

  function init() {
    enhanceLoadingOverlay();
    bindTauriProgressListener();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.HadronLoadingFX = { finish: finishLoading,  updateProgress };
})();
