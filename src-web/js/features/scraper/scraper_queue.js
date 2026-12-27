/**
 * src-web/js/hadron_v160_scraper_queue.js
 * HADRON v1.6.0-nightly.1 — Cola Multi-URL 1 a 1 + Progreso en Vivo para Scraper WebView Nativo (Sprint B · T-06).
 * Solo escritorio (Windows/macOS/Linux). En móvil se oculta automáticamente.
 */
(function () {
  'use strict';

  const MODAL_ID = 'hadronScraperQueueModal';
  let listenersBound = false;
  let lastQueueSnapshot = null;

  function isDesktopTauri() {
    if (typeof window === 'undefined') return false;
    const isTauri = Boolean(window.__TAURI__ && window.__TAURI__.core && typeof window.__TAURI__.core.invoke === 'function');
    if (!isTauri) return false;
    const isMobileViewport = document.documentElement.getAttribute('data-viewport') === 'mobile';
    const hasAndroidBridge = Boolean(window.HadronNativeFiles && typeof window.HadronNativeFiles.hasAndroidBridge === 'function' && window.HadronNativeFiles.hasAndroidBridge());
    return !isMobileViewport && !hasAndroidBridge;
  }

  function detectPortal(url) {
    const u = String(url || '').toLowerCase();
    if (u.includes('zonaprop.')) return { name: 'ZonaProp', color: '#ff9f0a' };
    if (u.includes('argenprop.')) return { name: 'ArgenProp', color: '#30d158' };
    if (u.includes('mercadolibre.')) return { name: 'MercadoLibre', color: '#ffd60a' };
    if (u.includes('propia.')) return { name: 'Propia', color: '#bf5af2' };
    if (u.includes('adinco.')) return { name: 'Adinco', color: '#64d2ff' };
    return { name: 'Web', color: '#0a84ff' };
  }

  function extractUrlsFromText(raw) {
    const lines = String(raw || '').split(/[\r\n\s,]+/);
    const out = [];
    const seen = new Set();
    const httpPrefix = ['http', '://'].join('');
    const httpsPrefix = ['https', '://'].join('');
    for (const part of lines) {
      let s = part.trim();
      if (!s) continue;
      if (s.startsWith('www.')) s = httpsPrefix + s;
      if (!(s.startsWith(httpPrefix) || s.startsWith(httpsPrefix))) continue;
      const key = s.replace(/\/+$/, '').toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(s);
      }
    }
    return out;
  }

  function getExistingUrlMap() {
    const map = new Map();
    try {
      const props = (typeof state !== 'undefined' && state && Array.isArray(state.properties)) ? state.properties : [];
      for (const p of props) {
        if (p && p.url) {
          const key = String(p.url).trim().replace(/\/+$/, '').toLowerCase();
          if (key) map.set(key, p.code || 'Existente');
        }
      }
    } catch (_) {}
    return map;
  }

  function notifyUser(msg, type) {
    if (typeof showToast === 'function') {
      showToast(msg, type || 'info');
    } else if (typeof window.showToast === 'function') {
      window.showToast(msg, type || 'info');
    }
  }

  async function hotRefreshPortfolio(captured) {
    try {
      if (window.HadronApp && typeof window.HadronApp.hotRefreshFromDisk === 'function') {
        await window.HadronApp.hotRefreshFromDisk();
        if (captured && captured.id && window.HadronApp.state) {
          window.HadronApp.state.selectedId = captured.id;
          if (typeof window.HadronApp.renderAll === 'function') window.HadronApp.renderAll();
        }
        return;
      }
      const stRes = await fetch('/api/state');
      if (!stRes.ok) return;
      const fresh = await stRes.json();
      if (window.HadronApp && window.HadronApp.state) {
        window.HadronApp.state.properties = fresh.properties || [];
        if (fresh.next_raiz_code) window.HadronApp.state.nextRaizCode = fresh.next_raiz_code;
        if (captured && captured.id) window.HadronApp.state.selectedId = captured.id;
        if (typeof window.HadronApp.renderAll === 'function') window.HadronApp.renderAll();
      }
    } catch (_) {}
  }

  function goToLocalPortfolio() {
    const modal = document.getElementById(MODAL_ID);
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }
    if (window.HadronApp && typeof window.HadronApp.switchMainTab === 'function') {
      window.HadronApp.switchMainTab('propiedades');
    } else {
      const propBtn = document.querySelector('.main-tab-btn[data-main-tab="propiedades"]');
      if (propBtn) propBtn.click();
    }
  }

  function ensureModal() {
    let modal = document.getElementById(MODAL_ID);
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = MODAL_ID;
    modal.className = 'fixed inset-0 bg-black/75 backdrop-blur-md z-[65] hidden items-center justify-center p-4';
    modal.innerHTML = `
      <div class="cu-card shadow-2xl max-w-2xl w-full p-6 space-y-4 border border-white/15">
        <div class="flex items-center justify-between border-b border-white/10 pb-3">
          <div>
            <div class="text-[10.5px] font-bold uppercase tracking-wider text-[#64d2ff]">Captura Directa desde Portales · Escritorio</div>
            <h3 class="text-base font-semibold text-white mt-0.5">Cola Multi-URL 1 a 1 (ZonaProp, ArgenProp, MercadoLibre, Propia)</h3>
          </div>
          <button id="btnCloseScraperModal" type="button" class="text-[#98989d] hover:text-white text-xl font-bold px-2">×</button>
        </div>

        <div id="scraperInputBlock" class="space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <label for="scraperUrlsTextarea" class="block text-xs text-[#d1d1d6]">
              Pegá las publicaciones que querés importar (una URL por línea). Se abrirá una ventana aislada con la barra flotante <strong>Capturar y Siguiente</strong>.
            </label>
            <button id="btnScraperClearUrls" type="button" class="cu-btn-secondary px-2.5 py-1 text-[11px] font-medium shrink-0" title="Borrar todas las URLs pegadas">Limpiar URLs</button>
          </div>
          <textarea id="scraperUrlsTextarea" rows="5" class="cu-input w-full px-3 py-2 text-xs font-mono-code" placeholder="Pegá una o varias URLs de ZonaProp, ArgenProp, MercadoLibre, Adinco o Propia (una por línea)..."></textarea>
          <div id="scraperPreviewList" class="max-h-40 overflow-y-auto space-y-1.5"></div>
        </div>

        <div id="scraperLiveBlock" class="hidden space-y-2.5">
          <div class="flex items-center justify-between text-xs">
            <span id="scraperLiveSummary" class="font-semibold text-white">Cola activa...</span>
            <span id="scraperLiveCounter" class="font-mono-code text-[#64d2ff]">0 / 0</span>
          </div>
          <div class="w-full h-2 bg-black/50 rounded-full overflow-hidden">
            <div id="scraperLiveBar" class="h-full bg-[#30d158] transition-all duration-300" style="width: 0%"></div>
          </div>
          <div id="scraperLiveItems" class="max-h-52 overflow-y-auto space-y-1.5"></div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
          <span class="text-[11px] text-[#98989d]">Cada ficha y sus fotos HD se guardan directo en tu cartera local sin reiniciar.</span>
          <div class="flex items-center gap-2">
            <button id="btnScraperStopActive" type="button" class="hidden cu-btn-danger px-3.5 py-2 text-xs font-semibold">Cerrar ventana de captura</button>
            <button id="btnScraperCancel" type="button" class="cu-btn-secondary px-4 py-2 text-xs font-medium">Cerrar</button>
            <button id="btnScraperStart" type="button" class="cu-btn-green px-4 py-2 text-xs font-semibold">Iniciar captura 1 a 1 ▶</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    const ta = modal.querySelector('#scraperUrlsTextarea');
    const preview = modal.querySelector('#scraperPreviewList');
    const btnStart = modal.querySelector('#btnScraperStart');
    const btnStop = modal.querySelector('#btnScraperStopActive');
    const btnClear = modal.querySelector('#btnScraperClearUrls');
    const closeFn = () => {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    };

    modal.querySelector('#btnCloseScraperModal').addEventListener('click', closeFn);
    modal.querySelector('#btnScraperCancel').addEventListener('click', closeFn);
    if (btnClear) {
      btnClear.addEventListener('click', () => {
        ta.value = '';
        renderPreview();
        ta.focus();
      });
    }
    let pointerDownOnBackdrop = false;
    modal.addEventListener('pointerdown', (e) => {
      pointerDownOnBackdrop = (e.target === modal);
    });
    modal.addEventListener('click', (e) => {
      if (pointerDownOnBackdrop && e.target === modal) closeFn();
      pointerDownOnBackdrop = false;
    });

    function renderPreview() {
      const urls = extractUrlsFromText(ta.value);
      const existing = getExistingUrlMap();
      preview.textContent = '';
      if (!urls.length) {
        const emptyEl = document.createElement('div');
        emptyEl.className = 'text-[11px] text-[#8e8e93]';
        emptyEl.textContent = 'Todavía no hay URLs válidas detectadas.';
        preview.appendChild(emptyEl);
        btnStart.disabled = true;
        return;
      }
      btnStart.disabled = false;
      const frag = document.createDocumentFragment();
      urls.forEach((u, idx) => {
        const portal = detectPortal(u);
        const dupKey = u.replace(/\/+$/, '').toLowerCase();
        const dupCode = existing.get(dupKey);

        const row = document.createElement('div');
        row.className = 'flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/10 text-[11px]';

        const num = document.createElement('span');
        num.className = 'font-mono-code text-[#8e8e93] shrink-0';
        num.textContent = `${idx + 1}.`;
        row.appendChild(num);

        const badge = document.createElement('span');
        badge.className = 'px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0';
        badge.style.background = `${portal.color}22`;
        badge.style.color = portal.color;
        badge.style.border = `1px solid ${portal.color}55`;
        badge.textContent = portal.name;
        row.appendChild(badge);

        const urlSpan = document.createElement('span');
        urlSpan.className = 'truncate text-[#d1d1d6] flex-1';
        urlSpan.title = u;
        urlSpan.textContent = u;
        row.appendChild(urlSpan);

        if (dupCode) {
          const dup = document.createElement('span');
          dup.className = 'px-1.5 py-0.5 rounded bg-[#ff9f0a]/20 text-[#ff9f0a] text-[10px] font-semibold shrink-0';
          dup.textContent = `Ya en cartera (${dupCode})`;
          row.appendChild(dup);
        }

        frag.appendChild(row);
      });
      preview.appendChild(frag);
    }

    ta.addEventListener('input', renderPreview);
    renderPreview();

    btnStart.addEventListener('click', async () => {
      const urls = extractUrlsFromText(ta.value);
      if (!urls.length) {
        notifyUser('Pegá al menos una URL válida para iniciar la captura.', 'warning');
        return;
      }
      btnStart.disabled = true;
      btnStart.textContent = 'Abriendo ventana...';
      try {
        const res = await fetch('/api/scraper/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ urls })
        });
        const data = await res.json();
        if (!res.ok || data.status !== 'ok') {
          throw new Error(data.error || 'No se pudo iniciar la cola de captura.');
        }
        renderQueueStatus(data);
        notifyUser(`Ventana de captura abierta con ${urls.length} publicación(es).`, 'success');
      } catch (err) {
        notifyUser(String(err && err.message ? err.message : err), 'error');
      } finally {
        btnStart.disabled = false;
        btnStart.textContent = 'Iniciar captura 1 a 1 ▶';
      }
    });

    btnStop.addEventListener('click', async () => {
      try {
        const res = await fetch('/api/scraper/close', { method: 'POST' });
        const data = await res.json();
        renderQueueStatus(data);
        notifyUser('Ventana de captura cerrada.', 'info');
      } catch (_) {}
    });

    return modal;
  }

  function renderQueueStatus(snap) {
    lastQueueSnapshot = snap;
    const modal = document.getElementById(MODAL_ID);
    if (!modal || !snap) return;

    const liveBlock = modal.querySelector('#scraperLiveBlock');
    const summaryEl = modal.querySelector('#scraperLiveSummary');
    const counterEl = modal.querySelector('#scraperLiveCounter');
    const barEl = modal.querySelector('#scraperLiveBar');
    const itemsEl = modal.querySelector('#scraperLiveItems');
    const btnStop = modal.querySelector('#btnScraperStopActive');

    const items = Array.isArray(snap.items) ? snap.items : [];
    if (!items.length) {
      liveBlock.classList.add('hidden');
      btnStop.classList.add('hidden');
      return;
    }

    liveBlock.classList.remove('hidden');
    if (snap.active) btnStop.classList.remove('hidden');
    else btnStop.classList.add('hidden');

    const total = items.length;
    const done = items.filter((i) => i.status === 'captured' || i.status === 'skipped').length;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    barEl.style.width = pct + '%';
    counterEl.textContent = `${done} / ${total} (${pct}%)`;
    summaryEl.textContent = snap.active
      ? `Capturando en ventana aislada (${snap.captured_count || 0} guardadas)`
      : `Cola finalizada: ${snap.captured_count || 0} guardadas · ${snap.skipped_count || 0} saltadas`;

    itemsEl.innerHTML = items.map((it) => {
      let badge = '<span class="px-1.5 py-0.5 rounded bg-white/10 text-[#aeaeb2] text-[10px]">Pendiente</span>';
      if (it.status === 'active') badge = '<span class="px-1.5 py-0.5 rounded bg-[#0a84ff]/20 text-[#64d2ff] text-[10px] font-bold">En pantalla</span>';
      else if (it.status === 'captured') badge = `<span class="px-1.5 py-0.5 rounded bg-[#30d158]/20 text-[#30d158] text-[10px] font-bold">Guardada ${it.code || ''} (${it.photos_count || 0} fotos)</span>`;
      else if (it.status === 'skipped') badge = '<span class="px-1.5 py-0.5 rounded bg-[#ff9f0a]/20 text-[#ff9f0a] text-[10px]">Saltada</span>';
      else if (it.status === 'error') badge = '<span class="px-1.5 py-0.5 rounded bg-[#ff453a]/20 text-[#ff6961] text-[10px]">Error</span>';

      return `
        <div class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/10 text-[11px]">
          <div class="min-w-0 flex items-center gap-2">
            <span class="font-mono-code text-[#8e8e93]">#${(it.index || 0) + 1}</span>
            <span class="font-semibold text-[#64d2ff] shrink-0">${it.portal || 'Web'}</span>
            <span class="truncate text-[#d1d1d6]">${it.address || it.url}</span>
          </div>
          <div class="shrink-0">${badge}</div>
        </div>
      `;
    }).join('');
  }

  function openScraperModal() {
    if (!isDesktopTauri()) {
      notifyUser('El capturador WebView de portales está disponible solo en HADRON de escritorio.', 'info');
      return;
    }
    const modal = ensureModal();
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    if (lastQueueSnapshot) renderQueueStatus(lastQueueSnapshot);
  }

  function bindTauriEvents() {
    if (listenersBound || !window.__TAURI__ || !window.__TAURI__.event || typeof window.__TAURI__.event.listen !== 'function') {
      return;
    }
    listenersBound = true;

    let wasActive = false;
    window.__TAURI__.event.listen('hadron:scraper-queue-updated', async (ev) => {
      const snap = ev && ev.payload ? ev.payload : null;
      if (!snap) return;
      renderQueueStatus(snap);
      const finishedWithCaptures = wasActive && !snap.active && (snap.captured_count || 0) > 0;
      wasActive = Boolean(snap.active);
      if (finishedWithCaptures) {
        await hotRefreshPortfolio(null);
        goToLocalPortfolio();
        notifyUser(
          `Captura finalizada (${snap.captured_count} propiedad/es en cartelera). Las fotos HD terminan de cargarse en segundo plano.`,
          'success'
        );
      }
    });

    window.__TAURI__.event.listen('hadron:scraper-captured', async (ev) => {
      const cap = ev && ev.payload ? ev.payload : {};
      await hotRefreshPortfolio(cap);
      notifyUser(
        `Propiedad ${cap.code || ''} agregada desde ${cap.portal || 'Portal'}. Descargando fotos en segundo plano...`,
        'success'
      );
    });

    window.__TAURI__.event.listen('hadron:scraper-photos-ready', async (ev) => {
      const info = ev && ev.payload ? ev.payload : {};
      await hotRefreshPortfolio(null);
      if (info.photos_count > 0) {
        notifyUser(
          `Fotos HD listas para ${info.code || 'propiedad'} (${info.photos_count} fotos).`,
          'info'
        );
      }
    });
  }

  function init() {
    const btn = document.getElementById('btnOpenScraperQueue');
    if (btn) {
      if (!isDesktopTauri()) {
        btn.classList.add('hidden');
      } else {
        btn.classList.remove('hidden');
        btn.addEventListener('click', openScraperModal);
      }
    }
    bindTauriEvents();
  }

  if (typeof window !== 'undefined') {
    window.HadronScraperQueue = {
      open: openScraperModal
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
