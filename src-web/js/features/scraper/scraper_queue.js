/**
 * src-web/js/hadron_v160_scraper_queue.js
 * HADRON v1.6.0-nightly.1 — Cola Multi-URL 1 a 1 + Progreso en Vivo para Scraper WebView Nativo (Sprint B · T-06).
 * Solo escritorio (Windows/macOS/Linux). En móvil se oculta automáticamente.
 */
(function () {
  'use strict';

  const MODAL_ID = 'hadronScraperQueueModal';
  const DOCK_ID = 'hadronScraperDownloadDock';
  let listenersBound = false;
  let lastQueueSnapshot = null;
  let dockCollapsed = false;
  let dockDismissed = false;

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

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

  function goToLocalPortfolio(code) {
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
    if (code && window.HadronApp && window.HadronApp.state && Array.isArray(window.HadronApp.state.properties)) {
      const target = window.HadronApp.state.properties.find(
        (p) => p && String(p.code || '').toUpperCase() === String(code).toUpperCase()
      );
      if (target && target.id) {
        window.HadronApp.state.selectedId = target.id;
        if (typeof window.HadronApp.renderAll === 'function') window.HadronApp.renderAll();
      }
    }
  }

  function buildItemStatusBadge(it) {
    const code = escapeHtml(it.code || '');
    const photosCount = Number(it.photos_count || 0);
    const photosTotal = Number(it.photos_total || 0);
    const photosStatus = String(it.photos_status || '');

    if (it.status === 'active') {
      return '<span class="px-1.5 py-0.5 rounded bg-[#0a84ff]/20 text-[#64d2ff] text-[10px] font-bold">En pantalla</span>';
    }
    if (it.status === 'captured') {
      if (photosStatus === 'downloading') {
        const ratio = photosTotal > 0 ? `${photosCount}/${photosTotal}` : `${photosCount}`;
        return `<span class="px-1.5 py-0.5 rounded bg-[#0a84ff]/20 text-[#64d2ff] text-[10px] font-bold inline-flex items-center gap-1"><span class="inline-block w-1.5 h-1.5 rounded-full bg-[#64d2ff] animate-pulse"></span>${code ? code + ' · ' : ''}Descargando fotos (${ratio})</span>`;
      }
      const photoTxt = photosCount > 0 ? `${photosCount} fotos` : 'sin fotos';
      return `<span class="px-1.5 py-0.5 rounded bg-[#30d158]/20 text-[#30d158] text-[10px] font-bold">✓ Lista ${code ? code + ' · ' : ''}(${photoTxt})</span>`;
    }
    if (it.status === 'skipped') {
      return '<span class="px-1.5 py-0.5 rounded bg-[#ff9f0a]/20 text-[#ff9f0a] text-[10px]">Saltada</span>';
    }
    if (it.status === 'error') {
      return '<span class="px-1.5 py-0.5 rounded bg-[#ff453a]/20 text-[#ff6961] text-[10px]">Error</span>';
    }
    return '<span class="px-1.5 py-0.5 rounded bg-white/10 text-[#aeaeb2] text-[10px]">Pendiente</span>';
  }

  function ensureDownloadDock() {
    let dock = document.getElementById(DOCK_ID);
    if (dock) return dock;

    dock = document.createElement('aside');
    dock.id = DOCK_ID;
    dock.className = 'fixed bottom-4 right-4 z-[58] w-[360px] max-w-[calc(100vw-2rem)] hidden rounded-2xl border border-white/15 bg-[#1c1c1e]/95 backdrop-blur-xl shadow-2xl text-white overflow-hidden';
    dock.innerHTML = `
      <div class="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-white/[0.04] border-b border-white/10">
        <div class="min-w-0 flex items-center gap-2">
          <span id="dockScraperDot" class="w-2 h-2 rounded-full bg-[#30d158] shrink-0"></span>
          <span id="dockScraperTitle" class="text-xs font-semibold truncate">Cola de Descarga Web</span>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <button id="btnDockOpenModal" type="button" class="px-2 py-0.5 rounded text-[10px] font-medium bg-white/10 hover:bg-white/15 text-[#d1d1d6]" title="Abrir ventana de cola">Ver cola</button>
          <button id="btnDockToggle" type="button" class="px-1.5 py-0.5 rounded text-xs text-[#aeaeb2] hover:text-white" title="Minimizar / expandir">▾</button>
          <button id="btnDockDismiss" type="button" class="px-1.5 py-0.5 rounded text-xs text-[#aeaeb2] hover:text-white" title="Ocultar panel">×</button>
        </div>
      </div>
      <div id="dockScraperBody" class="p-3 space-y-2">
        <div class="flex items-center justify-between text-[11px] text-[#aeaeb2]">
          <span id="dockScraperSub" class="truncate">Preparando...</span>
          <span id="dockScraperPct" class="font-mono-code text-[#64d2ff] shrink-0 ml-2">0%</span>
        </div>
        <div class="w-full h-1.5 bg-black/50 rounded-full overflow-hidden">
          <div id="dockScraperBar" class="h-full bg-[#30d158] transition-all duration-300" style="width: 0%"></div>
        </div>
        <div id="dockScraperItems" class="max-h-48 overflow-y-auto space-y-1.5 pr-0.5"></div>
      </div>
    `;
    document.body.appendChild(dock);

    dock.querySelector('#btnDockOpenModal').addEventListener('click', openScraperModal);
    dock.querySelector('#btnDockToggle').addEventListener('click', () => {
      dockCollapsed = !dockCollapsed;
      const body = dock.querySelector('#dockScraperBody');
      const btn = dock.querySelector('#btnDockToggle');
      if (body) body.classList.toggle('hidden', dockCollapsed);
      if (btn) btn.textContent = dockCollapsed ? '▴' : '▾';
    });
    dock.querySelector('#btnDockDismiss').addEventListener('click', () => {
      dockDismissed = true;
      dock.classList.add('hidden');
    });

    return dock;
  }

  function renderDownloadDock(snap) {
    if (!isDesktopTauri() || !snap) return;
    const items = Array.isArray(snap.items) ? snap.items : [];
    const dock = ensureDownloadDock();
    if (!items.length) {
      dock.classList.add('hidden');
      return;
    }
    const downloading = Number(snap.downloading_photos_count || 0) || items.filter((i) => i.photos_status === 'downloading').length;
    const isBusy = Boolean(snap.active) || downloading > 0;
    if (isBusy) dockDismissed = false;
    if (dockDismissed && !isBusy) {
      dock.classList.add('hidden');
      return;
    }

    dock.classList.remove('hidden');

    const total = items.length;
    const captured = items.filter((i) => i.status === 'captured').length;
    const finished = items.filter((i) =>
      (i.status === 'captured' && i.photos_status !== 'downloading') || i.status === 'skipped' || i.status === 'error'
    ).length;
    const pct = total > 0 ? Math.round((finished / total) * 100) : 0;

    const dotEl = dock.querySelector('#dockScraperDot');
    const titleEl = dock.querySelector('#dockScraperTitle');
    const subEl = dock.querySelector('#dockScraperSub');
    const pctEl = dock.querySelector('#dockScraperPct');
    const barEl = dock.querySelector('#dockScraperBar');
    const listEl = dock.querySelector('#dockScraperItems');

    if (dotEl) {
      dotEl.className = isBusy
        ? 'w-2 h-2 rounded-full bg-[#0a84ff] animate-pulse shrink-0'
        : 'w-2 h-2 rounded-full bg-[#30d158] shrink-0';
    }
    if (titleEl) {
      titleEl.textContent = isBusy
        ? (downloading > 0 ? `Descargando fotos HD (${downloading} en curso)` : 'Captura web en progreso')
        : `Descarga completa (${captured} lista${captured === 1 ? '' : 's'})`;
    }
    if (subEl) {
      subEl.textContent = isBusy
        ? `${finished} de ${total} listas · podés seguir trabajando`
        : `Todas las fichas y fotos HD terminaron de cargarse`;
    }
    if (pctEl) pctEl.textContent = `${finished}/${total}`;
    if (barEl) {
      barEl.style.width = `${pct}%`;
      barEl.className = isBusy
        ? 'h-full bg-[#0a84ff] transition-all duration-300'
        : 'h-full bg-[#30d158] transition-all duration-300';
    }

    if (listEl) {
      listEl.innerHTML = items.map((it) => {
        const canOpen = it.status === 'captured' && it.code;
        const label = escapeHtml(it.address || it.url || '');
        const portal = escapeHtml(it.portal || 'Web');
        const codeAttr = canOpen ? ` data-open-code="${escapeHtml(it.code)}"` : '';
        const hoverCls = canOpen ? ' cursor-pointer hover:bg-white/[0.08] hover:border-white/20 transition-colors' : '';
        return `
          <div class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/10 text-[11px]${hoverCls}"${codeAttr} title="${canOpen ? 'Abrir ficha en cartera' : label}">
            <div class="min-w-0 flex items-center gap-1.5">
              <span class="font-mono-code text-[#8e8e93] shrink-0">#${(it.index || 0) + 1}</span>
              <span class="font-semibold text-[#64d2ff] shrink-0">${portal}</span>
              <span class="truncate text-[#d1d1d6]">${label}</span>
            </div>
            <div class="shrink-0">${buildItemStatusBadge(it)}</div>
          </div>
        `;
      }).join('');

      listEl.querySelectorAll('[data-open-code]').forEach((row) => {
        row.addEventListener('click', () => {
          const code = row.getAttribute('data-open-code');
          if (code) goToLocalPortfolio(code);
        });
      });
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
            <h3 class="text-base font-semibold text-white mt-0.5">Cola Multi-URL 1 a 1 (ZonaProp, ArgenProp, Adinco, MercadoLibre, Propia)</h3>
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
        dockDismissed = false;
        dockCollapsed = false;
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
    renderDownloadDock(snap);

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
    const downloading = Number(snap.downloading_photos_count || 0) || items.filter((i) => i.photos_status === 'downloading').length;
    const done = items.filter((i) =>
      (i.status === 'captured' && i.photos_status !== 'downloading') || i.status === 'skipped' || i.status === 'error'
    ).length;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    barEl.style.width = pct + '%';
    counterEl.textContent = `${done} / ${total} (${pct}%)`;
    if (snap.active) {
      summaryEl.textContent = `Capturando en ventana aislada (${snap.captured_count || 0} guardadas${downloading > 0 ? ` · ${downloading} bajando fotos` : ''})`;
    } else if (downloading > 0) {
      summaryEl.textContent = `Descargando fotos HD en segundo plano (${downloading} pendiente${downloading === 1 ? '' : 's'})...`;
    } else {
      summaryEl.textContent = `Cola finalizada: ${snap.captured_count || 0} listas · ${snap.skipped_count || 0} saltadas`;
    }

    itemsEl.innerHTML = items.map((it) => {
      const canOpen = it.status === 'captured' && it.code;
      const codeAttr = canOpen ? ` data-open-code="${escapeHtml(it.code)}"` : '';
      const hoverCls = canOpen ? ' cursor-pointer hover:bg-white/[0.08]' : '';
      return `
        <div class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/10 text-[11px]${hoverCls}"${codeAttr}>
          <div class="min-w-0 flex items-center gap-2">
            <span class="font-mono-code text-[#8e8e93]">#${(it.index || 0) + 1}</span>
            <span class="font-semibold text-[#64d2ff] shrink-0">${escapeHtml(it.portal || 'Web')}</span>
            <span class="truncate text-[#d1d1d6]">${escapeHtml(it.address || it.url)}</span>
          </div>
          <div class="shrink-0">${buildItemStatusBadge(it)}</div>
        </div>
      `;
    }).join('');

    itemsEl.querySelectorAll('[data-open-code]').forEach((row) => {
      row.addEventListener('click', () => {
        const code = row.getAttribute('data-open-code');
        if (code) goToLocalPortfolio(code);
      });
    });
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
        const downloading = Number(snap.downloading_photos_count || 0);
        notifyUser(
          downloading > 0
            ? `Captura finalizada (${snap.captured_count} propiedad/es). Podés seguir el progreso de las fotos HD en la cola inferior derecha.`
            : `Captura finalizada (${snap.captured_count} propiedad/es listas en cartera).`,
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
    if (isDesktopTauri()) {
      fetch('/api/scraper/status')
        .then((r) => (r.ok ? r.json() : null))
        .then((snap) => {
          if (snap && Array.isArray(snap.items) && snap.items.length > 0 && (snap.active || snap.downloading_photos_count > 0)) {
            renderQueueStatus(snap);
          }
        })
        .catch(() => {});
    }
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
