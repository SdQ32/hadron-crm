/**
 * src-web/js/hadron_v120_sig_map.js
 * HADRON v1.2.0-nightly.3 (Sprint R):
 *  - T-08: Campos nuevos en UI: Título de venta (Publicación), Apto Crédito y Acepta Permuta (Datos)
 *  - T-10: SIG / Mapa Interactivo (Leaflet + OpenStreetMap) con zoom, geocodificación por dirección,
 *          marcador arrastrable y guardado de latitud/longitud en SQLite + generador de imagen estática PNG para PDF Compartido.
 */
(function () {
  'use strict';

  let leafletLoaded = false;
  let leafletLoadingPromise = null;
  let mapInstance = null;
  let markerInstance = null;
  let currentPropId = null;
  const geocodeCache = new Map();
  const autoAttemptedIds = new Set();

  function resolvePropCoords(p) {
    if (!p) return { lat: NaN, lng: NaN, hasCoords: false };
    const rawLat = p.latitude ?? p.lat ?? (p.geo && p.geo.lat);
    const rawLng = p.longitude ?? p.lng ?? (p.geo && p.geo.lng);
    const lat = (typeof rawLat === 'number') ? rawLat : parseFloat(rawLat);
    const lng = (typeof rawLng === 'number') ? rawLng : parseFloat(rawLng);
    const hasCoords = Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0);
    return { lat, lng, hasCoords };
  }

  function buildGeocodeQueries(p) {
    const cleanAddr = String(p.address || '')
      .replace(/\bN[°º]\s*/gi, '')
      .replace(/\bal\s+(?=\d)/gi, '')
      .trim();
    const loc = String(p.location || '').trim();
    const queries = [];
    if (cleanAddr) {
      const baseLoc = loc || 'Rosario, Santa Fe, Argentina';
      const q1 = baseLoc.toLowerCase().includes('argentina')
        ? `${cleanAddr}, ${baseLoc}`
        : `${cleanAddr}, ${baseLoc}, Argentina`;
      queries.push(q1);
      if (loc && !loc.toLowerCase().includes('rosario')) {
        queries.push(`${cleanAddr}, Rosario, Santa Fe, Argentina`);
      }
    }
    return queries;
  }

  async function geocodePropertyByAddress(p, isAuto) {
    if (!p) return false;
    const reqPropId = p.id;
    const queries = buildGeocodeQueries(p);
    const st = document.getElementById('sigStatusText');
    const latInp = document.getElementById('fLat');
    const lngInp = document.getElementById('fLng');

    if (!queries.length) {
      if (!isAuto && st) st.textContent = 'Ingresá una dirección o hacé clic en el mapa para ubicar la propiedad.';
      return false;
    }

    const applyResult = (lat, lng, fromCache) => {
      p.latitude = Number(lat.toFixed(6));
      p.longitude = Number(lng.toFixed(6));
      p.geoPrecision = isAuto ? 'geocoded_auto' : 'geocoded';
      if (currentPropId === reqPropId) {
        if (latInp) latInp.value = p.latitude.toFixed(6);
        if (lngInp) lngInp.value = p.longitude.toFixed(6);
        if (st) {
          st.textContent = isAuto
            ? `Precargado desde dirección: ${p.latitude.toFixed(6)}, ${p.longitude.toFixed(6)} (arrastrá el pin para ajustar)`
            : `Ubicado: ${p.latitude.toFixed(6)}, ${p.longitude.toFixed(6)} (arrastrá el pin para ajustar)`;
        }
        updateLeafletPosition(p.latitude, p.longitude, true);
      }
      if (!fromCache || !isAuto) markDirtyAndSave(false);
      else markDirtyAndSave(false);
      return true;
    };

    for (const q of queries) {
      const key = q.toLowerCase();
      if (geocodeCache.has(key)) {
        const cached = geocodeCache.get(key);
        if (cached) return applyResult(cached.lat, cached.lng, true);
        continue;
      }
      if (currentPropId === reqPropId && st) {
        st.textContent = isAuto
          ? 'Precargando ubicación en el mapa desde la dirección...'
          : 'Buscando coordenadas en OpenStreetMap...';
      }
      try {
        const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`);
        const arr = await r.json();
        if (Array.isArray(arr) && arr.length > 0) {
          const lat = parseFloat(arr[0].lat);
          const lng = parseFloat(arr[0].lon);
          if (Number.isFinite(lat) && Number.isFinite(lng)) {
            geocodeCache.set(key, { lat, lng });
            return applyResult(lat, lng, false);
          }
        }
        geocodeCache.set(key, null);
      } catch (_) {
        if (currentPropId === reqPropId && st) {
          st.textContent = 'Sin conexión para geocodificar. Podés ubicar el pin manualmente o ingresar Lat/Lng.';
        }
        return false;
      }
    }

    if (currentPropId === reqPropId && st) {
      st.textContent = 'No se encontró la dirección exacta. Hacé clic en el mapa para ubicarla manualmente.';
    }
    return false;
  }

  function ensureLeaflet() {
    if (leafletLoaded && window.L) return Promise.resolve(true);
    if (leafletLoadingPromise) return leafletLoadingPromise;
    leafletLoadingPromise = new Promise((resolve) => {
      if (!document.getElementById('leafletCssCdn')) {
        const link = document.createElement('link');
        link.id = 'leafletCssCdn';
        link.rel = 'stylesheet';
        link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
        document.head.appendChild(link);
      }
      if (window.L) {
        leafletLoaded = true;
        resolve(true);
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      script.onload = () => { leafletLoaded = true; resolve(true); };
      script.onerror = () => resolve(false);
      document.head.appendChild(script);
    });
    return leafletLoadingPromise;
  }

  function getSelectedProp() {
    const app = window.HadronV5 && window.HadronV5.app ? window.HadronV5.app : null;
    if (!app || !app.state || !Array.isArray(app.state.properties)) return null;
    return app.state.properties.find((p) => p.id === app.state.selectedId) || null;
  }

  function markDirtyAndSave(immediate) {
    const app = window.HadronV5 && window.HadronV5.app ? window.HadronV5.app : null;
    if (!app) return;
    if (typeof app.markDirty === 'function') app.markDirty();
    if (immediate) {
      const saveBtn = document.getElementById('btnSaveNow');
      if (saveBtn) saveBtn.click();
    }
  }

  function injectNewPropertyFields() {
    // 1. Título de venta en pestaña Publicación (#tabMarketplace)
    const mpTitleEl = document.getElementById('mpTitle');
    if (mpTitleEl && !document.getElementById('mpSaleTitle')) {
      const block = document.createElement('div');
      block.className = 'space-y-1';
      block.innerHTML = `
        <label for="mpSaleTitle" class="block text-[11px] font-semibold text-[#98989d]">🏷️ Título de venta (destacado en portales y fichas)</label>
        <input id="mpSaleTitle" type="text" placeholder="Ej.: VENTA DEPARTAMENTO DE 3 DORMITORIOS CON BALCÓN" class="cu-input w-full px-2.5 py-1.5 text-xs font-semibold uppercase" />
      `;
      const parentBox = mpTitleEl.parentElement;
      if (parentBox && parentBox.parentElement) {
        parentBox.parentElement.insertBefore(block, parentBox);
      }
      const inp = document.getElementById('mpSaleTitle');
      inp.addEventListener('input', () => {
        const p = getSelectedProp();
        if (!p) return;
        p.saleTitle = inp.value;
        markDirtyAndSave(false);
      });
    }

    // 2. Switches Apto Crédito y Acepta Permuta + Bloque SIG Mapa en pestaña Datos (#tabData)
    const tabData = document.getElementById('tabData');
    if (tabData && !document.getElementById('hadronRelevanciaFlags')) {
      const flagsBox = document.createElement('div');
      flagsBox.id = 'hadronRelevanciaFlags';
      flagsBox.className = 'cu-elevated p-3 rounded-xl flex flex-wrap items-center gap-4 border border-white/10';
      flagsBox.innerHTML = `
        <span class="text-[11px] font-bold uppercase tracking-wider text-[#98989d]">Condiciones clave:</span>
        <label class="inline-flex items-center gap-2 text-xs font-semibold text-white cursor-pointer">
          <input id="fAptCredit" type="checkbox" class="accent-[#30d158] w-4 h-4" />
          <span>🏦 Apto Crédito</span>
        </label>
        <label class="inline-flex items-center gap-2 text-xs font-semibold text-white cursor-pointer">
          <input id="fAcceptsSwap" type="checkbox" class="accent-[#0a84ff] w-4 h-4" />
          <span>🔄 Acepta Permuta</span>
        </label>
        <span id="fSourcePortalBadge" class="ml-auto text-[10px] font-mono-code px-2 py-0.5 rounded bg-white/10 text-[#64d2ff]"></span>
      `;
      tabData.insertBefore(flagsBox, tabData.firstChild);

      document.getElementById('fAptCredit').addEventListener('change', (e) => {
        const p = getSelectedProp();
        if (!p) return;
        p.aptCredit = Boolean(e.target.checked);
        markDirtyAndSave(false);
      });
      document.getElementById('fAcceptsSwap').addEventListener('change', (e) => {
        const p = getSelectedProp();
        if (!p) return;
        p.acceptsSwap = Boolean(e.target.checked);
        markDirtyAndSave(false);
      });
    }

    const tabPub = document.getElementById('tabMarketplace');
    if (tabPub && !document.getElementById('hadronSigMapBox')) {
      const mapBox = document.createElement('div');
      mapBox.id = 'hadronSigMapBox';
      mapBox.className = 'cu-elevated p-3.5 rounded-xl space-y-2.5 border border-white/10';
      mapBox.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div class="text-xs font-bold text-white">🗺️ Mapa SIG y Georreferenciación</div>
            <div class="text-[11px] text-[#98989d]">Arrastrá el marcador o hacé clic en el mapa para corregir la ubicación exacta.</div>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <button id="btnSigGeocode" type="button" class="cu-btn-secondary px-2.5 py-1 text-[11px] font-semibold">📍 Ubicar por dirección</button>
            <button id="btnSigSaveCoords" type="button" class="cu-btn-green px-2.5 py-1 text-[11px] font-semibold">💾 Guardar ubicación</button>
          </div>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div>
            <label class="block text-[10px] text-[#98989d] mb-0.5">Latitud</label>
            <input id="fLat" type="number" step="0.000001" placeholder="-32.947716" class="cu-input w-full px-2 py-1 text-xs font-mono-code" />
          </div>
          <div>
            <label class="block text-[10px] text-[#98989d] mb-0.5">Longitud</label>
            <input id="fLng" type="number" step="0.000001" placeholder="-60.640858" class="cu-input w-full px-2 py-1 text-xs font-mono-code" />
          </div>
          <div class="col-span-2 flex items-end">
            <span id="sigStatusText" class="text-[11px] text-[#64d2ff] truncate">Sin coordenadas asignadas</span>
          </div>
        </div>
        <div id="hadronLeafletMap" style="height:260px;width:100%;border-radius:12px;overflow:hidden;border:1px solid rgba(255,255,255,0.12);background:#141416;z-index:1;"></div>
      `;
      tabPub.appendChild(mapBox);

      const latInp = document.getElementById('fLat');
      const lngInp = document.getElementById('fLng');
      const syncManualCoords = () => {
        const p = getSelectedProp();
        if (!p) return;
        const lat = parseFloat(latInp.value);
        const lng = parseFloat(lngInp.value);
        if (!isNaN(lat) && !isNaN(lng)) {
          p.latitude = lat;
          p.longitude = lng;
          p.geoPrecision = 'manual';
          markDirtyAndSave(false);
          updateLeafletPosition(lat, lng, true);
        }
      };
      latInp.addEventListener('change', syncManualCoords);
      lngInp.addEventListener('change', syncManualCoords);

      document.getElementById('btnSigSaveCoords').addEventListener('click', () => {
        const p = getSelectedProp();
        if (!p) return;
        const lat = parseFloat(latInp.value);
        const lng = parseFloat(lngInp.value);
        if (!isNaN(lat) && !isNaN(lng)) {
          p.latitude = lat;
          p.longitude = lng;
          p.geoPrecision = 'manual';
        }
        markDirtyAndSave(true);
        const st = document.getElementById('sigStatusText');
        if (st) st.textContent = `Ubicación guardada: ${p.latitude?.toFixed(6)}, ${p.longitude?.toFixed(6)}`;
      });

      document.getElementById('btnSigGeocode').addEventListener('click', async () => {
        const p = getSelectedProp();
        if (!p) return;
        // Forzar consulta fresca al pulsar manualmente
        buildGeocodeQueries(p).forEach((q) => geocodeCache.delete(q.toLowerCase()));
        await geocodePropertyByAddress(p, false);
      });
    }
  }

  async function updateLeafletPosition(lat, lng, recenter) {
    const ok = await ensureLeaflet();
    const el = document.getElementById('hadronLeafletMap');
    if (!ok || !window.L || !el) return;

    const SIG_CFG = (window.HADRON_CONSTANTS && window.HADRON_CONSTANTS.SIG_MAP) || { DEFAULT_LAT: -32.94682, DEFAULT_LNG: -60.63932, ZOOM_PIN: 16, ZOOM_CITY: 13 };
    const useLat = (typeof lat === 'number' && !isNaN(lat) && lat !== 0) ? lat : SIG_CFG.DEFAULT_LAT;
    const useLng = (typeof lng === 'number' && !isNaN(lng) && lng !== 0) ? lng : SIG_CFG.DEFAULT_LNG;
    const hasPoint = (typeof lat === 'number' && !isNaN(lat) && lat !== 0);

    if (!mapInstance) {
      mapInstance = window.L.map(el, { zoomControl: true }).setView([useLat, useLng], hasPoint ? 16 : 13);
      window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap'
      }).addTo(mapInstance);

      markerInstance = window.L.marker([useLat, useLng], { draggable: true }).addTo(mapInstance);

      const applyPoint = (nLat, nLng) => {
        const p = getSelectedProp();
        if (!p) return;
        p.latitude = Number(nLat.toFixed(6));
        p.longitude = Number(nLng.toFixed(6));
        p.geoPrecision = 'manual';
        const latInp = document.getElementById('fLat');
        const lngInp = document.getElementById('fLng');
        if (latInp) latInp.value = p.latitude.toFixed(6);
        if (lngInp) lngInp.value = p.longitude.toFixed(6);
        const st = document.getElementById('sigStatusText');
        if (st) st.textContent = `Punto ajustado: ${p.latitude.toFixed(6)}, ${p.longitude.toFixed(6)} (recordá guardar)`;
        markDirtyAndSave(false);
      };

      markerInstance.on('dragend', () => {
        const pos = markerInstance.getLatLng();
        applyPoint(pos.lat, pos.lng);
      });
      mapInstance.on('click', (ev) => {
        markerInstance.setLatLng(ev.latlng);
        applyPoint(ev.latlng.lat, ev.latlng.lng);
      });
    } else {
      markerInstance.setLatLng([useLat, useLng]);
      if (recenter) mapInstance.setView([useLat, useLng], hasPoint ? 16 : 13);
      setTimeout(() => { try { mapInstance.invalidateSize(); } catch (_) {} }, 120);
    }
  }

  function syncFieldsFromSelectedProp() {
    const p = getSelectedProp();
    if (!p) return;
    injectNewPropertyFields();

    const saleInp = document.getElementById('mpSaleTitle');
    if (saleInp && document.activeElement !== saleInp) saleInp.value = p.saleTitle || p.mpTitle || '';

    const aptEl = document.getElementById('fAptCredit');
    if (aptEl) aptEl.checked = Boolean(p.aptCredit);

    const swapEl = document.getElementById('fAcceptsSwap');
    if (swapEl) swapEl.checked = Boolean(p.acceptsSwap);

    const portalBadge = document.getElementById('fSourcePortalBadge');
    if (portalBadge) portalBadge.textContent = p.sourcePortal ? `Portal: ${p.sourcePortal}` : (p.sourceType || '');

    const { lat, lng, hasCoords } = resolvePropCoords(p);
    if (hasCoords && (p.latitude === undefined || p.longitude === undefined)) {
      p.latitude = lat;
      p.longitude = lng;
    }

    const latInp = document.getElementById('fLat');
    const lngInp = document.getElementById('fLng');
    if (latInp && document.activeElement !== latInp) latInp.value = hasCoords ? lat.toFixed(6) : '';
    if (lngInp && document.activeElement !== lngInp) lngInp.value = hasCoords ? lng.toFixed(6) : '';

    const st = document.getElementById('sigStatusText');
    if (st) {
      st.textContent = hasCoords
        ? `Georreferenciada: ${lat.toFixed(6)}, ${lng.toFixed(6)}`
        : 'Precargando ubicación desde la dirección...';
    }

    const propChanged = currentPropId !== p.id;
    if (propChanged) {
      currentPropId = p.id;
      updateLeafletPosition(hasCoords ? lat : null, hasCoords ? lng : null, true);
      if (!hasCoords && p.address && !autoAttemptedIds.has(p.id)) {
        autoAttemptedIds.add(p.id);
        geocodePropertyByAddress(p, true);
      }
    } else if (mapInstance) {
      if (hasCoords) {
        updateLeafletPosition(lat, lng, false);
      }
      setTimeout(() => { try { mapInstance.invalidateSize(); } catch (_) {} }, 100);
    }
  }

  // Genera una imagen estática PNG (data URL) del mapa OSM con marcador para el PDF Compartido
  async function renderStaticMapDataUrl(lat, lng, label) {
    const nLat = Number(lat);
    const nLng = Number(lng);
    if (isNaN(nLat) || isNaN(nLng) || (nLat === 0 && nLng === 0)) return '';

    const zoom = 16;
    const n = Math.pow(2, zoom);
    const xTileFloat = ((nLng + 180) / 360) * n;
    const latRad = (nLat * Math.PI) / 180;
    const yTileFloat = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
    const cxTile = Math.floor(xTileFloat);
    const cyTile = Math.floor(yTileFloat);
    const pxOffX = (xTileFloat - cxTile) * 256;
    const pxOffY = (yTileFloat - cyTile) * 256;

    const canvas = document.createElement('canvas');
    const W = 640;
    const H = 280;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#e5e7eb';
    ctx.fillRect(0, 0, W, H);

    const loadTile = (dx, dy) => new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve({ img, dx, dy });
      img.onerror = () => resolve(null);
      img.src = `https://tile.openstreetmap.org/${zoom}/${cxTile + dx}/${cyTile + dy}.png`;
    });

    const jobs = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        jobs.push(loadTile(dx, dy));
      }
    }
    const tiles = await Promise.all(jobs);
    let drawn = 0;
    const originX = W / 2 - pxOffX;
    const originY = H / 2 - pxOffY;
    tiles.forEach((t) => {
      if (!t) return;
      ctx.drawImage(t.img, originX + t.dx * 256, originY + t.dy * 256, 256, 256);
      drawn++;
    });

    if (drawn === 0) return '';

    // Marcador central nítido
    const mx = W / 2;
    const my = H / 2;
    ctx.beginPath();
    ctx.arc(mx, my, 16, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(10, 132, 255, 0.25)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(mx, my, 8, 0, Math.PI * 2);
    ctx.fillStyle = '#d70015';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    // Etiqueta inferior
    if (label) {
      ctx.fillStyle = 'rgba(28, 28, 30, 0.86)';
      ctx.fillRect(10, H - 30, Math.min(W - 20, 420), 22);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText(`📍 ${String(label).slice(0, 62)}`, 18, H - 15);
    }

    try {
      return canvas.toDataURL('image/png');
    } catch (_) {
      return '';
    }
  }

  function init() {
    injectNewPropertyFields();
    // Observar cambios de pestaña y selección de propiedad
    document.addEventListener('click', (e) => {
      if (e.target && e.target.closest && (e.target.closest('#propertyList') || e.target.closest('[data-tab="data"]') || e.target.closest('[data-tab="marketplace"]'))) {
        setTimeout(syncFieldsFromSelectedProp, 60);
      }
    });
    setInterval(() => {
      const p = getSelectedProp();
      if (p && p.id !== currentPropId) syncFieldsFromSelectedProp();
    }, 500);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.HadronSIG = { syncFieldsFromSelectedProp, renderStaticMapDataUrl };
})();
