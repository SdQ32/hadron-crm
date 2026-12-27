/**
 * src-web/js/hadron_v120_sig_map.js
 * HADRON v1.3.0-nightly.7 (Sprint AA):
 *  - Factores técnicos en Datos: Apto Crédito, Acepta Permuta, Estado, Antigüedad, Orientación y Barrio/Zona (con inferencia automática).
 *  - SIG / Mapa Interactivo (Leaflet + OpenStreetMap) con inicialización segura cuando la pestaña está visible,
 *    recentrado forzado al cambiar de propiedad o abrir Publicación, y geocodificación multi-proveedor
 *    (Photon CORS-friendly + fallback Nominatim + centroides de localidades de Santa Fe).
 *  - Generador de imagen estática PNG para PDF Compartido.
 */
(function () {
  'use strict';

  let leafletLoaded = false;
  let leafletLoadingPromise = null;
  let mapInstance = null;
  let markerInstance = null;
  let currentPropId = null;
  const geocodeCache = new Map();
  const lastGeoSigByProp = new Map();

  // Centroides de respaldo para localidades de Santa Fe y Gran Rosario
  const LOCALITY_CENTROIDS = [
    { keys: ['granadero baigorria', 'baigorria'], lat: -32.8587, lng: -60.7061 },
    { keys: ['capitan bermudez', 'bermudez'], lat: -32.8206, lng: -60.7155 },
    { keys: ['fray luis beltran'], lat: -32.7905, lng: -60.7277 },
    { keys: ['san lorenzo'], lat: -32.7495, lng: -60.7336 },
    { keys: ['puerto general san martin', 'puerto san martin', 'pgsm'], lat: -32.7145, lng: -60.7327 },
    { keys: ['carcarana'], lat: -32.8555, lng: -61.1536 },
    { keys: ['funes'], lat: -32.9154, lng: -60.8117 },
    { keys: ['roldan'], lat: -32.9006, lng: -60.9061 },
    { keys: ['villa gobernador galvez', 'vgg'], lat: -33.0258, lng: -60.6355 },
    { keys: ['perez'], lat: -32.9990, lng: -60.7664 },
    { keys: ['pueblo esther'], lat: -33.0686, lng: -60.5764 },
    { keys: ['arroyo seco'], lat: -33.1544, lng: -60.5086 },
    { keys: ['ibarlucea'], lat: -32.8475, lng: -60.7850 },
    { keys: ['soldini'], lat: -33.0205, lng: -60.7322 },
    { keys: ['zavalla'], lat: -33.0225, lng: -60.8842 },
    { keys: ['alvear'], lat: -33.0650, lng: -60.6190 },
    { keys: ['casilda'], lat: -33.0442, lng: -61.1681 },
    { keys: ['canada de gomez'], lat: -32.8161, lng: -61.3944 },
    { keys: ['villa constitucion'], lat: -33.2286, lng: -60.3264 },
    { keys: ['venado tuerto'], lat: -33.7456, lng: -61.9688 },
    { keys: ['rafaela'], lat: -31.2503, lng: -61.4867 },
    { keys: ['santa fe capital', 'ciudad de santa fe'], lat: -31.6333, lng: -60.7000 },
    { keys: ['rosario'], lat: -32.9468, lng: -60.6393 }
  ];

  const BARRIO_RULES = [
    { keys: ['puerto norte', 'ciudad ribera', 'condominios del alto', 'dolphins', 'forum puerto norte'], name: 'Puerto Norte' },
    { keys: ['pichincha', 'alberto olmedo'], name: 'Pichincha' },
    { keys: ['lourdes', 'barrio lourdes'], name: 'Lourdes' },
    { keys: ['echesortu'], name: 'Echesortu' },
    { keys: ['microcentro'], name: 'Microcentro' },
    { keys: ['barrio martin', 'parque urquiza'], name: 'Barrio Martin' },
    { keys: ['abasto'], name: 'Abasto' },
    { keys: ['republica de la sexta', 'la sexta', 'siberia'], name: 'República de la Sexta' },
    { keys: ['fisherton', 'aldrea', 'palos verdes', 'san eduardo'], name: 'Fisherton' },
    { keys: ['la florida', 'costa alta'], name: 'La Florida' },
    { keys: ['alberdi'], name: 'Alberdi' },
    { keys: ['arroyito'], name: 'Arroyito' },
    { keys: ['refineria'], name: 'Refinería' },
    { keys: ['bella vista'], name: 'Bella Vista' },
    { keys: ['cinco esquinas', '5 esquinas'], name: 'Cinco Esquinas' },
    { keys: ['azcuenaga'], name: 'Azcuénaga' },
    { keys: ['barrio belgrano'], name: 'Belgrano' },
    { keys: ['parque espana'], name: 'Parque España' },
    { keys: ['parque independencia'], name: 'Parque Independencia' },
    { keys: ['espana y hospitales', 'barrio hospitales'], name: 'Hospitales' },
    { keys: ['tablada'], name: 'Tablada' },
    { keys: ['saladillo'], name: 'Saladillo' },
    { keys: ['las delicias'], name: 'Las Delicias' },
    { keys: ['remedios de escalada'], name: 'Remedios de Escalada' },
    { keys: ['funes hills', 'miraflores', 'cadaques', 'san marino'], name: 'Funes Hills' },
    { keys: ['funes town'], name: 'Funes Town' },
    { keys: ['kentucky'], name: 'Kentucky' },
    { keys: ['tierra de suenos'], name: 'Tierra de Sueños' },
    { keys: ['san sebastian'], name: 'San Sebastián' },
    { keys: ['zona norte'], name: 'Zona Norte' },
    { keys: ['zona sur'], name: 'Zona Sur' },
    { keys: ['zona oeste'], name: 'Zona Oeste' }
  ];

  function foldAccents(s) {
    return String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function inferNeighborhoodFromProp(p) {
    if (!p) return '';
    const combined = foldAccents(`${p.address || ''} ${p.location || ''} ${p.description || ''} ${p.features || ''}`);
    for (const rule of BARRIO_RULES) {
      if (rule.keys.some((k) => combined.includes(k))) return rule.name;
    }
    const addrNorm = foldAccents(p.address || '');
    const centroStreets = [
      'bv. orono', 'bulevar orono', 'orono ', 'cordoba ', 'santa fe ', 'san lorenzo ',
      'rioja ', 'san luis ', 'mendoza ', 'pellegrini ', 'corrientes ', 'entre rios ',
      'mitre ', 'sarmiento ', 'san martin ', 'maipu ', 'laprida ', 'buenos aires '
    ];
    if (centroStreets.some((st) => addrNorm.includes(st)) && (combined.includes('rosario') || addrNorm.includes('orono') || addrNorm.includes('pellegrini'))) {
      const m = addrNorm.match(/\b(\d{2,4})\b/);
      if (m && Number(m[1]) <= 2000) return 'Centro';
    }
    if (combined.includes('centro')) return 'Centro';
    return '';
  }

  function resolveLocalityCentroid(p) {
    const norm = foldAccents(`${p.location || ''} ${p.address || ''}`);
    for (const item of LOCALITY_CENTROIDS) {
      if (item.keys.some((k) => norm.includes(k))) {
        return { lat: item.lat, lng: item.lng, approx: true };
      }
    }
    return null;
  }

  function resolvePropCoords(p) {
    if (!p) return { lat: NaN, lng: NaN, hasCoords: false };
    const rawLat = p.latitude ?? p.lat ?? (p.geo && p.geo.lat);
    const rawLng = p.longitude ?? p.lng ?? (p.geo && p.geo.lng);
    const lat = (typeof rawLat === 'number') ? rawLat : parseFloat(rawLat);
    const lng = (typeof rawLng === 'number') ? rawLng : parseFloat(rawLng);
    const isDefaultBase = Number.isFinite(lat) && Number.isFinite(lng)
      && Math.abs(lat - (-32.948898)) < 0.00045 && Math.abs(lng - (-60.632396)) < 0.00045;
    const hasCoords = !isDefaultBase && Number.isFinite(lat) && Number.isFinite(lng) && (Math.abs(lat) > 0.001 || Math.abs(lng) > 0.001);
    return { lat, lng, hasCoords };
  }

  // v1.3.5: Prorrateo y normalización de nombres oficiales de calles de Rosario / Gran Rosario
  const ROSARIO_STREET_ALIASES = [
    [/^fraga\b/i, 'Rosendo María Fraga'],
    [/^(?:bv\.?|bulevar)?\s*oro[ñn]o\b/i, 'Bv. Nicasio Oroño'],
    [/^(?:av\.?|avenida)?\s*pellegrini\b/i, 'Av. Carlos Pellegrini'],
    [/^(?:bv\.?|bulevar)?\s*27\s+de\s+febrero\b/i, 'Bv. 27 de Febrero'],
    [/^(?:bv\.?|bulevar)?\s*segu[ií]\b/i, 'Bv. Seguí'],
    [/^(?:av\.?|avenida)?\s*rondeau\b/i, 'Av. José Rondeau'],
    [/^(?:bv\.?|bulevar)?\s*avellaneda\b/i, 'Bv. Nicolás Avellaneda'],
    [/^(?:av\.?|avenida)?\s*alberdi\b/i, 'Av. Juan Bautista Alberdi'],
    [/^(?:av\.?|avenida)?\s*francia\b/i, 'Av. Francia'],
    [/^(?:av\.?|avenida)?\s*ovidio\s+lagos\b|^lagos\b/i, 'Av. Ovidio Lagos'],
    [/^(?:av\.?|avenida)?\s*uriburu\b/i, 'Av. José Félix Uriburu'],
    [/^(?:av\.?|avenida)?\s*eva\s+per[oó]n\b|^c[oó]rdoba\s+(?=[5-9]\d{3})/i, 'Av. Eva Perón'],
    [/^(?:av\.?|avenida)?\s*per[oó]n\b/i, 'Av. Presidente Perón'],
    [/^(?:av\.?|avenida)?\s*sab[ií]n\b|^traves[ií]a\b/i, 'Av. José Sabin'],
    [/^(?:av\.?|avenida)?\s*mendoza\b/i, 'Mendoza'],
    [/^entre\s+r[ií]os\b/i, 'Entre Ríos']
  ];

  function normalizeRosarioStreetAlias(addr) {
    let out = String(addr || '').trim();
    for (const [rx, official] of ROSARIO_STREET_ALIASES) {
      if (rx.test(out)) {
        out = out.replace(rx, official);
        break;
      }
    }
    return out;
  }

  function cleanAddressForGeocode(rawAddr) {
    const cleaned = String(rawAddr || '')
      .replace(/\bN[°º]\s*/gi, '')
      .replace(/\bal\s+(?=\d)/gi, '')
      .replace(/\b(?:piso|p\.?|dpto\.?|depto\.?|dto\.?|of\.?|uf|unidad)\s*[\w°º-]+/gi, '')
      .replace(/\b\d+\s*[°º]\s*[a-z]?\b/gi, '')
      .replace(/\b(?:pb|planta\s+baja)\b/gi, '')
      .replace(/\bentre\s+.*$/i, '')
      .replace(/\s*\([^)]*\)/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[,;.-]+$/, '')
      .trim();
    return normalizeRosarioStreetAlias(cleaned);
  }

  function extractAddressHintsFromCard(p) {
    const hints = [];
    const addr = cleanAddressForGeocode(p.address || '');
    if (addr) hints.push(addr);
    const desc = String(p.description || '');
    const mAl = desc.match(/(?:sobre|ubicad[oa]\s+en|emplazad[oa]\s+sobre|calle)\s+([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑa-záéíóúñ]+){0,3})\s+(?:al\s+)?(\d{2,5})/i);
    if (mAl) {
      hints.push(cleanAddressForGeocode(`${mAl[1]} ${mAl[2]}`));
    }
    const between = String(p.betweenStreets || '').trim();
    if (addr && between) {
      const streetOnly = addr.replace(/\s+\d+.*$/, '').trim();
      const firstCross = between.split(/\s+y\s+|\s*-\s*|,/i)[0].trim();
      if (streetOnly && firstCross) hints.push(`${streetOnly} y ${firstCross}`);
    }
    return [...new Set(hints.filter(Boolean))];
  }

  function buildGeocodeQueries(p) {
    const addrHints = extractAddressHintsFromCard(p);
    const rawLoc = String(p.location || '').trim();
    const lowLoc = foldAccents(rawLoc);
    const nb = String(p.neighborhood || '').trim();
    const effectiveLoc = (!rawLoc || lowLoc === 'santa fe' || lowLoc === 'santa fe, argentina' || lowLoc === 'argentina')
      ? 'Rosario, Santa Fe, Argentina'
      : (lowLoc.includes('argentina') ? rawLoc : `${rawLoc}, Argentina`);

    const queries = [];
    for (const h of addrHints) {
      queries.push(`${h}, ${effectiveLoc}`);
      if (nb && !foldAccents(effectiveLoc).includes(foldAccents(nb))) {
        queries.push(`${h}, ${nb}, ${effectiveLoc}`);
      }
      const streetOnly = h.replace(/\s+\d+.*$/, '').trim();
      if (streetOnly && streetOnly.length >= 4 && streetOnly !== h) {
        queries.push(`${streetOnly}, ${effectiveLoc}`);
      }
      if (!foldAccents(effectiveLoc).includes('rosario') && !foldAccents(h).includes(',')) {
        queries.push(`${h}, Rosario, Santa Fe, Argentina`);
      }
    }
    if (!queries.length && nb) queries.push(`${nb}, ${effectiveLoc}`);
    if (!queries.length && rawLoc) queries.push(effectiveLoc);
    return [...new Set(queries)];
  }

  function isValidArgentinaCoord(lat, lng) {
    return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -55.5 && lat <= -21.0 && lng >= -74.0 && lng <= -53.0;
  }

  async function queryGeocoders(query) {
    // 1. API oficial Georef Argentina (datos.gob.ar): máxima precisión para calles y alturas argentinas
    try {
      const parts = String(query || '').split(',').map((s) => s.trim()).filter(Boolean);
      const streetPart = normalizeRosarioStreetAlias(parts[0] || '');
      const fullLow = foldAccents(query);
      const cityPart = fullLow.includes('rosario') ? 'Rosario'
        : (fullLow.includes('funes') ? 'Funes'
        : (fullLow.includes('roldan') ? 'Roldán'
        : (fullLow.includes('baigorria') ? 'Granadero Baigorria'
        : (parts[1] || 'Rosario'))));
      const deptParam = cityPart === 'Rosario' ? '&departamento=Rosario' : '';
      if (streetPart && /\d/.test(streetPart)) {
        const gUrl = `https://apis.datos.gob.ar/georef/api/direcciones?direccion=${encodeURIComponent(streetPart)}&localidad=${encodeURIComponent(cityPart)}${deptParam}&provincia=Santa%20Fe&max=5`;
        const rg = await fetch(gUrl);
        if (rg && rg.ok) {
          const gd = await rg.json();
          const dirs = Array.isArray(gd && gd.direcciones) ? gd.direcciones : [];
          const hit = dirs.find((d) => d && d.ubicacion && d.altura && d.altura.valor && isValidArgentinaCoord(Number(d.ubicacion.lat), Number(d.ubicacion.lon)))
            || dirs.find((d) => d && d.ubicacion && isValidArgentinaCoord(Number(d.ubicacion.lat), Number(d.ubicacion.lon)));
          if (hit) {
            const hLat = Number(hit.ubicacion.lat);
            const hLng = Number(hit.ubicacion.lon);
            const nearHipodromo = Math.abs(hLat - (-32.9574)) < 0.0022 && Math.abs(hLng - (-60.6602)) < 0.0022;
            if (!nearHipodromo || fullLow.includes('independencia') || fullLow.includes('moreno') || fullLow.includes('orono')) {
              return { lat: hLat, lng: hLng, provider: 'Georef AR' };
            }
          }
        }
      }
    } catch (_) {}

    // 2. Photon (Komoot/OSM): CORS libre, rápido y sesgado a Rosario/Santa Fe
    try {
      const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=4&lat=-32.9468&lon=-60.6393`);
      if (r.ok) {
        const data = await r.json();
        const feats = Array.isArray(data && data.features) ? data.features : [];
        const arFeat = feats.find((f) => {
          const cc = String(f && f.properties && f.properties.countrycode || '').toUpperCase();
          const coords = f && f.geometry && f.geometry.coordinates;
          return (!cc || cc === 'AR') && Array.isArray(coords) && isValidArgentinaCoord(Number(coords[1]), Number(coords[0]));
        });
        if (arFeat) {
          const lng = Number(arFeat.geometry.coordinates[0]);
          const lat = Number(arFeat.geometry.coordinates[1]);
          return { lat, lng, provider: 'Photon' };
        }
      }
    } catch (_) {}

    // 3. Nominatim fallback (restringido a Argentina)
    try {
      const r2 = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=2&countrycodes=ar&q=${encodeURIComponent(query)}`);
      if (r2.ok) {
        const arr = await r2.json();
        if (Array.isArray(arr) && arr.length > 0) {
          const lat = parseFloat(arr[0].lat);
          const lng = parseFloat(arr[0].lon);
          if (isValidArgentinaCoord(lat, lng)) {
            return { lat, lng, provider: 'OSM' };
          }
        }
      }
    } catch (_) {}

    return null;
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

    const applyResult = (lat, lng, labelNote) => {
      p.latitude = Number(lat.toFixed(6));
      p.longitude = Number(lng.toFixed(6));
      p.geoPrecision = isAuto ? 'geocoded_auto' : 'geocoded';
      if (currentPropId === reqPropId) {
        if (latInp) latInp.value = p.latitude.toFixed(6);
        if (lngInp) lngInp.value = p.longitude.toFixed(6);
        if (st) st.textContent = `${labelNote}: ${p.latitude.toFixed(6)}, ${p.longitude.toFixed(6)} (arrastrá el pin para ajustar)`;
        updateLeafletPosition(p.latitude, p.longitude, true);
      }
      markDirtyAndSave(false);
      return true;
    };

    for (const q of queries) {
      const key = q.toLowerCase();
      if (geocodeCache.has(key)) {
        const cached = geocodeCache.get(key);
        if (cached) return applyResult(cached.lat, cached.lng, isAuto ? 'Precargado desde dirección' : 'Ubicado');
        continue;
      }
      if (currentPropId === reqPropId && st) {
        st.textContent = isAuto
          ? 'Precargando ubicación en el mapa desde la dirección...'
          : 'Buscando coordenadas en el mapa...';
      }
      const hit = await queryGeocoders(q);
      if (hit) {
        geocodeCache.set(key, hit);
        return applyResult(hit.lat, hit.lng, isAuto ? 'Precargado desde dirección' : 'Ubicado');
      }
      geocodeCache.set(key, null);
    }

    // Respaldo final: centroide de localidad si la calle no existe en OSM
    const centroid = resolveLocalityCentroid(p);
    if (centroid) {
      return applyResult(centroid.lat, centroid.lng, 'Ubicado por localidad (ajustá el pin)');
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

    // 2. Condiciones clave + Factores técnicos (Estado, Antigüedad, Orientación, Barrio/Zona) en pestaña Datos (#tabData)
    const tabData = document.getElementById('tabDatos') || document.getElementById('tabData');
    if (tabData && !document.getElementById('hadronRelevanciaFlags')) {
      const flagsBox = document.createElement('div');
      flagsBox.id = 'hadronRelevanciaFlags';
      flagsBox.className = 'cu-elevated p-3 rounded-xl space-y-2.5 border border-white/10';
      flagsBox.innerHTML = `
        <div class="flex flex-wrap items-center gap-4">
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
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 border-t border-white/5">
          <div>
            <label for="fCondition" class="block text-[10px] text-[#98989d] mb-0.5">Estado</label>
            <select id="fCondition" class="cu-input w-full px-2 py-1 text-xs">
              <option value="">Sin especificar</option>
              <option value="A estrenar">A estrenar</option>
              <option value="En construcción">En construcción</option>
              <option value="Excelente">Excelente</option>
              <option value="Muy bueno">Muy bueno</option>
              <option value="Bueno">Bueno</option>
              <option value="A reciclar">A reciclar</option>
              <option value="Regular">Regular</option>
            </select>
          </div>
          <div>
            <label for="fAntiquity" class="block text-[10px] text-[#98989d] mb-0.5">Antigüedad</label>
            <input id="fAntiquity" type="text" placeholder="Ej. 10 años, A estrenar" class="cu-input w-full px-2 py-1 text-xs" />
          </div>
          <div>
            <label for="fOrientation" class="block text-[10px] text-[#98989d] mb-0.5">Orientación</label>
            <select id="fOrientation" class="cu-input w-full px-2 py-1 text-xs">
              <option value="">Sin especificar</option>
              <option value="Norte">Norte</option>
              <option value="Sur">Sur</option>
              <option value="Este">Este</option>
              <option value="Oeste">Oeste</option>
              <option value="Noreste">Noreste</option>
              <option value="Noroeste">Noroeste</option>
              <option value="Sureste">Sureste</option>
              <option value="Suroeste">Suroeste</option>
              <option value="Frente">Frente</option>
              <option value="Contrafrente">Contrafrente</option>
            </select>
          </div>
          <div>
            <label for="fNeighborhood" class="block text-[10px] text-[#98989d] mb-0.5">Barrio / Zona</label>
            <div class="flex items-center gap-1">
              <input id="fNeighborhood" type="text" placeholder="Ej. Pichincha, Centro..." class="cu-input w-full px-2 py-1 text-xs" />
              <button id="btnInferNeighborhood" type="button" class="cu-btn-secondary px-1.5 py-1 text-[11px] shrink-0" title="Detectar barrio/zona desde la dirección y descripción">🔍</button>
            </div>
          </div>
        </div>
      `;
      const surfEl = document.getElementById('fSurfaces') || document.getElementById('fFeatures');
      const surfRow = surfEl ? surfEl.closest('.grid') : null;
      if (surfRow && surfRow.parentElement === tabData) {
        surfRow.insertAdjacentElement('afterend', flagsBox);
      } else {
        const srvEl = document.getElementById('fServices');
        const srvWrap = srvEl ? srvEl.parentElement : null;
        if (srvWrap && srvWrap.parentElement === tabData) {
          tabData.insertBefore(flagsBox, srvWrap);
        } else {
          tabData.appendChild(flagsBox);
        }
      }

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
      document.getElementById('fCondition').addEventListener('change', (e) => {
        const p = getSelectedProp();
        if (!p) return;
        p.condition = e.target.value;
        markDirtyAndSave(false);
      });
      document.getElementById('fAntiquity').addEventListener('input', (e) => {
        const p = getSelectedProp();
        if (!p) return;
        p.antiquity = e.target.value;
        markDirtyAndSave(false);
      });
      document.getElementById('fOrientation').addEventListener('change', (e) => {
        const p = getSelectedProp();
        if (!p) return;
        p.orientation = e.target.value;
        markDirtyAndSave(false);
      });
      document.getElementById('fNeighborhood').addEventListener('input', (e) => {
        const p = getSelectedProp();
        if (!p) return;
        p.neighborhood = e.target.value;
        markDirtyAndSave(false);
      });
      document.getElementById('btnInferNeighborhood').addEventListener('click', () => {
        const p = getSelectedProp();
        if (!p) return;
        const found = inferNeighborhoodFromProp(p);
        const inp = document.getElementById('fNeighborhood');
        if (found) {
          p.neighborhood = found;
          if (inp) inp.value = found;
          markDirtyAndSave(false);
          if (window.HadronV5 && window.HadronV5.app && window.HadronV5.app.toast) {
            window.HadronV5.app.toast(`Barrio/Zona detectado: ${found}`, 'success');
          }
        } else if (window.HadronV5 && window.HadronV5.app && window.HadronV5.app.toast) {
          window.HadronV5.app.toast('No se pudo inferir el barrio automáticamente. Podés escribirlo manualmente.', 'info');
        }
      });
    }

    // 3. Bloque SIG Mapa integrado en pestaña Datos (#tabDatos) justo debajo de Dirección y Localidad
    const tabMapHost = document.getElementById('tabDatos') || document.getElementById('tabMarketplace');
    if (tabMapHost && !document.getElementById('hadronSigMapBox')) {
      const mapBox = document.createElement('div');
      mapBox.id = 'hadronSigMapBox';
      mapBox.className = 'cu-elevated p-3.5 rounded-xl space-y-2.5 border border-white/10';
      mapBox.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0">
            <button id="btnToggleSigMap" type="button" class="w-6 h-6 rounded-lg bg-white/5 hover:bg-white/15 text-[#d1d1d6] flex items-center justify-center text-xs transition shrink-0" title="Expandir o contraer Mapa SIG">▾</button>
            <div class="min-w-0">
              <div class="text-xs font-bold text-white">🗺️ Mapa SIG y Georreferenciación</div>
              <div class="text-[11px] text-[#98989d] truncate">Arrastrá el marcador o hacé clic en el mapa para corregir la ubicación exacta.</div>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <button id="btnSigGeocode" type="button" class="cu-btn-secondary px-2.5 py-1 text-[11px] font-semibold">📍 Ubicar por dirección</button>
            <button id="btnSigSaveCoords" type="button" class="cu-btn-green px-2.5 py-1 text-[11px] font-semibold">💾 Guardar ubicación</button>
          </div>
        </div>
        <div id="hadronSigMapBody" class="space-y-2.5">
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
          <div id="hadronLeafletMap" style="height:240px;width:100%;border-radius:12px;overflow:hidden;border:1px solid rgba(255,255,255,0.12);background:#141416;z-index:1;"></div>
        </div>
      `;
      const addrInput = document.getElementById('fAddress');
      const addrRow = addrInput ? addrInput.closest('.grid') : null;
      if (addrRow && addrRow.parentElement === tabMapHost) {
        addrRow.insertAdjacentElement('afterend', mapBox);
      } else {
        tabMapHost.appendChild(mapBox);
      }
      const toggleBtn = document.getElementById('btnToggleSigMap');
      const mapBody = document.getElementById('hadronSigMapBody');
      if (toggleBtn && mapBody) {
        toggleBtn.addEventListener('click', () => {
          const collapsed = mapBody.classList.toggle('hidden');
          toggleBtn.textContent = collapsed ? '▸' : '▾';
          if (!collapsed) setTimeout(() => syncFieldsFromSelectedProp(true), 70);
        });
      }

      const latInp = document.getElementById('fLat');
      const lngInp = document.getElementById('fLng');
      const syncManualCoords = () => {
        const p = getSelectedProp();
        if (!p) return;
        const lat = parseFloat(latInp.value);
        const lng = parseFloat(lngInp.value);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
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
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          p.latitude = lat;
          p.longitude = lng;
          p.geoPrecision = 'manual';
        }
        markDirtyAndSave(true);
        const st = document.getElementById('sigStatusText');
        if (st && Number.isFinite(p.latitude) && Number.isFinite(p.longitude)) {
          st.textContent = `Ubicación guardada: ${p.latitude.toFixed(6)}, ${p.longitude.toFixed(6)}`;
        }
      });

      document.getElementById('btnSigGeocode').addEventListener('click', async () => {
        const p = getSelectedProp();
        if (!p) return;
        buildGeocodeQueries(p).forEach((q) => geocodeCache.delete(q.toLowerCase()));
        lastGeoSigByProp.delete(p.id);
        await geocodePropertyByAddress(p, false);
      });
    }
  }

  let mapInitPromise = null;
  let mapResizeObs = null;

  function ensureMapResizeObserver(el) {
    if (!el || mapResizeObs || typeof ResizeObserver !== 'function') return;
    let rzTimer = null;
    mapResizeObs = new ResizeObserver(() => {
      clearTimeout(rzTimer);
      rzTimer = setTimeout(() => {
        try {
          if (mapInstance && el.offsetWidth > 0 && el.offsetHeight > 0) {
            mapInstance.invalidateSize({ animate: false });
          }
        } catch (_) {}
      }, 70);
    });
    mapResizeObs.observe(el);
  }

  async function updateLeafletPosition(lat, lng, recenter) {
    if (mapInitPromise) {
      await mapInitPromise.catch(() => {});
    }
    const el = document.getElementById('hadronLeafletMap');
    if (!el) return;
    // Evitar inicializar Leaflet mientras el contenedor está oculto (0x0 px)
    if (el.offsetWidth === 0 || el.offsetHeight === 0) return;

    let releaseLock;
    mapInitPromise = new Promise((res) => { releaseLock = res; });
    try {
      const ok = await ensureLeaflet();
      if (!ok || !window.L) return;

      const SIG_CFG = (window.HADRON_CONSTANTS && window.HADRON_CONSTANTS.SIG_MAP) || { DEFAULT_LAT: -32.94682, DEFAULT_LNG: -60.63932, ZOOM_PIN: 16, ZOOM_CITY: 13 };
      const hasPoint = (typeof lat === 'number' && Number.isFinite(lat) && Math.abs(lat) > 0.001)
        && (typeof lng === 'number' && Number.isFinite(lng) && Math.abs(lng) > 0.001);
      const useLat = hasPoint ? lat : SIG_CFG.DEFAULT_LAT;
      const useLng = hasPoint ? lng : SIG_CFG.DEFAULT_LNG;
      const targetZoom = hasPoint ? (SIG_CFG.ZOOM_PIN || 16) : (SIG_CFG.ZOOM_CITY || 13);

      // Si el contenedor perdió su instancia válida pero conservó _leaflet_id, resetear limpio
      if (mapInstance && mapInstance.getContainer && mapInstance.getContainer() !== el) {
        try { mapInstance.remove(); } catch (_) {}
        mapInstance = null;
        markerInstance = null;
      }
      if (!mapInstance && el._leaflet_id) {
        try { delete el._leaflet_id; } catch (_) { el._leaflet_id = undefined; }
        el.innerHTML = '';
      }

      if (!mapInstance) {
        mapInstance = window.L.map(el, { zoomControl: true }).setView([useLat, useLng], targetZoom);
        ensureMapResizeObserver(el);
      window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, keepBuffer: 1, updateWhenIdle: true,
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
      if (recenter) {
        mapInstance.invalidateSize(true);
        mapInstance.setView([useLat, useLng], targetZoom, { animate: false });
      }
    }

    // Reconfirmar tamaño y centro tras el repintado del DOM
      setTimeout(() => {
        try {
          if (!mapInstance) return;
          mapInstance.invalidateSize(true);
          if (recenter) {
            markerInstance.setLatLng([useLat, useLng]);
            mapInstance.setView([useLat, useLng], targetZoom, { animate: false });
          }
        } catch (_) {}
      }, 120);
    } finally {
      if (releaseLock) releaseLock();
      mapInitPromise = null;
    }
  }

  function syncFieldsFromSelectedProp(forceRecenter = false) {
    const p = getSelectedProp();
    if (!p) return;
    injectNewPropertyFields();

    const saleInp = document.getElementById('mpSaleTitle');
    if (saleInp && document.activeElement !== saleInp) saleInp.value = p.saleTitle || p.mpTitle || '';

    const aptEl = document.getElementById('fAptCredit');
    if (aptEl) aptEl.checked = Boolean(p.aptCredit);

    const swapEl = document.getElementById('fAcceptsSwap');
    if (swapEl) swapEl.checked = Boolean(p.acceptsSwap);

    const condEl = document.getElementById('fCondition');
    if (condEl && document.activeElement !== condEl) condEl.value = p.condition || '';

    const antEl = document.getElementById('fAntiquity');
    if (antEl && document.activeElement !== antEl) antEl.value = p.antiquity || '';

    const oriEl = document.getElementById('fOrientation');
    if (oriEl && document.activeElement !== oriEl) oriEl.value = p.orientation || '';

    const barrioEl = document.getElementById('fNeighborhood');
    if (barrioEl && document.activeElement !== barrioEl) {
      if (!p.neighborhood) {
        const inferred = inferNeighborhoodFromProp(p);
        if (inferred) p.neighborhood = inferred;
      }
      barrioEl.value = p.neighborhood || '';
    }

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
    const addrSig = `${String(p.address || '').trim()}|${String(p.location || '').trim()}`;
    const shouldRecenter = propChanged || forceRecenter;

    if (propChanged) {
      currentPropId = p.id;
    }

    if (hasCoords) {
      updateLeafletPosition(lat, lng, shouldRecenter);
    } else {
      updateLeafletPosition(null, null, shouldRecenter);
      if ((p.address || p.location) && lastGeoSigByProp.get(p.id) !== addrSig) {
        lastGeoSigByProp.set(p.id, addrSig);
        geocodePropertyByAddress(p, true);
      }
    }
  }

  // Genera una imagen estática PNG (data URL) del mapa OSM con marcador para el PDF Compartido
  async function renderStaticMapDataUrl(lat, lng, label) {
    const nLat = Number(lat);
    const nLng = Number(lng);
    if (!Number.isFinite(nLat) || !Number.isFinite(nLng) || (nLat === 0 && nLng === 0)) return '';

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
    document.addEventListener('click', (e) => {
      if (!e.target || !e.target.closest) return;
      if (e.target.closest('[data-tab="datos"]') || e.target.closest('[data-tab="marketplace"]')) {
        setTimeout(() => syncFieldsFromSelectedProp(true), 80);
      } else if (e.target.closest('#propertyList')) {
        setTimeout(() => syncFieldsFromSelectedProp(true), 80);
      }
    });
    // Si el usuario cambia dirección o localidad y la propiedad no tiene pin manual, re-geocodificar al salir del campo
    ['fAddress', 'fLocation'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', () => {
        const p = getSelectedProp();
        if (!p) return;
        if (!p.neighborhood) {
          const inferred = inferNeighborhoodFromProp(p);
          if (inferred) {
            p.neighborhood = inferred;
            const bEl = document.getElementById('fNeighborhood');
            if (bEl) bEl.value = inferred;
          }
        }
        if (p.geoPrecision !== 'manual') {
          p.latitude = undefined;
          p.longitude = undefined;
          lastGeoSigByProp.delete(p.id);
          syncFieldsFromSelectedProp(true);
        }
      });
    });
    setInterval(() => {
      if (window.HadronApp && window.HadronApp.state && window.HadronApp.state.mainTab !== 'propiedades') return;
      const p = getSelectedProp();
      if (p && p.id !== currentPropId) syncFieldsFromSelectedProp(true);
    }, 450);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // v1.3.5: Precarga automática en segundo plano de coordenadas faltantes o base
  let _preloadRunning = false;
  async function preloadMissingCoords(propsList) {
    if (_preloadRunning || !Array.isArray(propsList) || !propsList.length) return;
    const pending = propsList.filter((p) => {
      if (!p || !(p.address || p.location)) return false;
      const { hasCoords } = resolvePropCoords(p);
      return !hasCoords || p.geoPrecision === 'approx';
    }).slice(0, 15);
    if (!pending.length) return;
    _preloadRunning = true;
    try {
      for (const p of pending) {
        const queries = buildGeocodeQueries(p);
        let found = null;
        for (const q of queries.slice(0, 2)) {
          const cacheKey = q.toLowerCase();
          if (geocodeCache.has(cacheKey)) {
            found = geocodeCache.get(cacheKey);
          } else {
            found = await queryGeocoders(q);
            if (found) geocodeCache.set(cacheKey, found);
          }
          if (found) break;
        }
        if (found && isValidArgentinaCoord(found.lat, found.lng)) {
          p.latitude = Number(found.lat.toFixed(6));
          p.longitude = Number(found.lng.toFixed(6));
          p.geoPrecision = 'exact';
          if (window.HadronApp && typeof window.HadronApp.markDirty === 'function') {
            window.HadronApp.markDirty();
          }
        }
        await new Promise((r) => setTimeout(r, 650));
      }
    } finally {
      _preloadRunning = false;
    }
  }

  window.HadronSIG = { syncFieldsFromSelectedProp, renderStaticMapDataUrl, inferNeighborhoodFromProp, preloadMissingCoords };
})();
