/**
 * src-web/js/hadron_geo_search.js
 * HADRON v1.3.0-nightly.13 — Motor de Búsqueda Geo-Espacial Avanzada (3 Capas)
 * Capa 1: Parser de intención espacial ("casa a 5 kilometros de tiro suizo", "a 8 cuadras de pichincha", "cerca de funes")
 * Capa 2: Índice local offline de ~75 barrios de Rosario, hitos y localidades de Santa Fe + cálculo exacto Haversine (km)
 * Capa 3: Fallback híbrido Photon/Nominatim con caché persistente en localStorage
 */
(function () {
  'use strict';

  const CACHE_KEY = 'hadron_geo_place_cache_v1';
  const inflight = new Set();

  function norm(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Índice geográfico local offline: barrios de Rosario, hitos urbanos y localidades de Santa Fe
  const LOCAL_PLACES = [
    // Barrios y zonas de Rosario
    { name: 'Centro', aliases: ['microcentro', 'macrocentro', 'rosario centro'], lat: -32.9468, lng: -60.6393 },
    { name: 'Pichincha', aliases: ['alberto olmedo', 'barrio pichincha'], lat: -32.9374, lng: -60.6596 },
    { name: 'Lourdes', aliases: ['barrio lourdes'], lat: -32.9462, lng: -60.6602 },
    { name: 'Abasto', aliases: ['barrio abasto'], lat: -32.9590, lng: -60.6485 },
    { name: 'República de la Sexta', aliases: ['la sexta', 'sexta', 'republica de la sexta', 'siberia'], lat: -32.9615, lng: -60.6320 },
    { name: 'Martin', aliases: ['barrio martin'], lat: -32.9536, lng: -60.6295 },
    { name: 'Echesortu', aliases: ['barrio echesortu'], lat: -32.9482, lng: -60.6745 },
    { name: 'Puerto Norte', aliases: ['ciudad ribera', 'forum puerto norte'], lat: -32.9278, lng: -60.6572 },
    { name: 'Refinería', aliases: ['refineria', 'alto rosario'], lat: -32.9275, lng: -60.6668 },
    { name: 'Arroyito', aliases: ['lisandro de la torre', 'gigante de arroyito'], lat: -32.9128, lng: -60.6775 },
    { name: 'Alberdi', aliases: ['barrio alberdi', 'bajada puccio'], lat: -32.8935, lng: -60.6865 },
    { name: 'La Florida', aliases: ['florida', 'balneario la florida'], lat: -32.8780, lng: -60.6870 },
    { name: 'Fisherton', aliases: ['barrio fisherton', 'aeropuerto rosario'], lat: -32.9285, lng: -60.7395 },
    { name: 'Aldea', aliases: ['la aldea', 'aldea fisherton'], lat: -32.9145, lng: -60.7535 },
    { name: 'Belgrano', aliases: ['barrio belgrano'], lat: -32.9395, lng: -60.7060 },
    { name: 'Azcuénaga', aliases: ['azcuenaga'], lat: -32.9480, lng: -60.6945 },
    { name: 'Cinco Esquinas', aliases: ['5 esquinas'], lat: -32.9565, lng: -60.6765 },
    { name: 'Remedios de Escalada', aliases: ['escalada'], lat: -32.9420, lng: -60.6840 },
    { name: 'Bella Vista', aliases: ['barrio bella vista'], lat: -32.9625, lng: -60.6795 },
    { name: 'Ludueña', aliases: ['luduena'], lat: -32.9265, lng: -60.6935 },
    { name: 'Empalme Graneros', aliases: ['empalme'], lat: -32.9160, lng: -60.7045 },
    { name: 'Nuevo Alberdi', aliases: ['zona cero'], lat: -32.8850, lng: -60.7220 },
    { name: 'Sarmiento', aliases: ['barrio sarmiento', 'parque alem'], lat: -32.9055, lng: -60.6875 },
    { name: 'Parque Field', aliases: ['field'], lat: -32.8905, lng: -60.7080 },
    { name: 'Parque Casado', aliases: ['casado'], lat: -32.9765, lng: -60.6590 },
    { name: 'Tiro Suizo', aliases: ['barrio tiro suizo'], lat: -32.9905, lng: -60.6515 },
    { name: 'Tablada', aliases: ['barrio tablada'], lat: -32.9780, lng: -60.6340 },
    { name: 'Saladillo', aliases: ['barrio saladillo', 'parque sur'], lat: -32.9975, lng: -60.6375 },
    { name: 'Las Delicias', aliases: ['delicias'], lat: -33.0010, lng: -60.6575 },
    { name: 'Roque Sáenz Peña', aliases: ['saenz pena', 'roque saenz pena'], lat: -32.9900, lng: -60.6400 },
    { name: 'Matheu', aliases: ['barrio matheu'], lat: -32.9825, lng: -60.6550 },
    { name: 'España y Hospitales', aliases: ['hospitales', 'espana y hospitales'], lat: -32.9695, lng: -60.6515 },
    { name: 'Alvear (Rosario)', aliases: ['barrio alvear'], lat: -32.9760, lng: -60.6730 },
    { name: 'Triángulo y Moderno', aliases: ['triangulo', 'moderno'], lat: -32.9690, lng: -60.6950 },
    { name: 'Godoy', aliases: ['barrio godoy'], lat: -32.9570, lng: -60.7130 },
    { name: 'Las Flores', aliases: ['barrio las flores'], lat: -33.0155, lng: -60.6530 },
    { name: 'San Martín Sur', aliases: ['san martin sur'], lat: -33.0095, lng: -60.6440 },
    { name: 'Parque Independencia', aliases: ['independencia', 'newells', 'hipodromo'], lat: -32.9592, lng: -60.6595 },
    { name: 'Monumento a la Bandera', aliases: ['monumento', 'parque nacional a la bandera'], lat: -32.9477, lng: -60.6305 },
    { name: 'Parque España', aliases: ['parque espana'], lat: -32.9412, lng: -60.6345 },
    { name: 'Bv. Oroño', aliases: ['bulevar orono', 'orono', 'boulevard orono'], lat: -32.9475, lng: -60.6535 },
    { name: 'Av. Pellegrini', aliases: ['pellegrini'], lat: -32.9565, lng: -60.6470 },
    { name: 'Terminal de Ómnibus', aliases: ['terminal mariano moreno', 'terminal'], lat: -32.9396, lng: -60.6710 },
    // Localidades del Gran Rosario y Provincia de Santa Fe
    { name: 'Rosario', aliases: ['ciudad de rosario'], lat: -32.9468, lng: -60.6393 },
    { name: 'Funes', aliases: ['funes hills', 'san sebastian funes', 'kentucky funes'], lat: -32.9175, lng: -60.8115 },
    { name: 'Roldán', aliases: ['roldan', 'tierra de suenos'], lat: -32.8990, lng: -60.9065 },
    { name: 'Villa Gobernador Gálvez', aliases: ['vgg', 'villa gobernador galvez'], lat: -33.0255, lng: -60.6335 },
    { name: 'Granadero Baigorria', aliases: ['baigorria'], lat: -32.8595, lng: -60.7030 },
    { name: 'Capitán Bermúdez', aliases: ['capitan bermudez', 'bermudez'], lat: -32.8235, lng: -60.7180 },
    { name: 'Fray Luis Beltrán', aliases: ['fray luis beltran', 'beltran'], lat: -32.7905, lng: -60.7280 },
    { name: 'San Lorenzo', aliases: ['ciudad de san lorenzo'], lat: -32.7475, lng: -60.7335 },
    { name: 'Puerto General San Martín', aliases: ['pgsm', 'puerto san martin'], lat: -32.7120, lng: -60.7330 },
    { name: 'Ibarlucea', aliases: ['ibarlucea'], lat: -32.8515, lng: -60.7850 },
    { name: 'Pérez', aliases: ['perez'], lat: -32.9985, lng: -60.7685 },
    { name: 'Soldini', aliases: ['soldini'], lat: -33.0185, lng: -60.7335 },
    { name: 'Pueblo Esther', aliases: ['pueblo esther'], lat: -33.0650, lng: -60.5765 },
    { name: 'General Lagos', aliases: ['general lagos', 'lagos'], lat: -33.1005, lng: -60.5625 },
    { name: 'Arroyo Seco', aliases: ['arroyo seco'], lat: -33.1550, lng: -60.5085 },
    { name: 'Fighiera', aliases: ['fighiera'], lat: -33.2180, lng: -60.4530 },
    { name: 'Alvear (Santa Fe)', aliases: ['pueblo alvear'], lat: -33.0630, lng: -60.6190 },
    { name: 'Zavalla', aliases: ['zavalla'], lat: -33.0180, lng: -60.8840 },
    { name: 'Carcarañá', aliases: ['carcarana'], lat: -32.8560, lng: -61.1520 },
    { name: 'Casilda', aliases: ['casilda'], lat: -33.0440, lng: -61.1680 },
    { name: 'Cañada de Gómez', aliases: ['canada de gomez'], lat: -32.8165, lng: -61.3950 },
    { name: 'Venado Tuerto', aliases: ['venado tuerto'], lat: -33.7455, lng: -61.9685 },
    { name: 'Villa Constitución', aliases: ['villa constitucion'], lat: -33.2280, lng: -60.3305 },
    { name: 'Santa Fe Capital', aliases: ['santa fe', 'ciudad de santa fe'], lat: -31.6333, lng: -60.7000 },
    { name: 'Santo Tomé', aliases: ['santo tome'], lat: -31.6625, lng: -60.7650 },
    { name: 'Rafaela', aliases: ['rafaela'], lat: -31.2503, lng: -61.4867 },
    { name: 'Reconquista', aliases: ['reconquista'], lat: -29.1500, lng: -59.6500 },
    { name: 'Esperanza', aliases: ['esperanza'], lat: -31.4488, lng: -60.9317 },
    { name: 'San Nicolás', aliases: ['san nicolas'], lat: -33.3350, lng: -60.2250 }
  ];

  function loadCache() {
    try {
      return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') || {};
    } catch (_) {
      return {};
    }
  }

  function saveCache(cache) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
    } catch (_) {}
  }

  // Fórmula exacta de Haversine (km) — radio medio WGS84 6371.0088 km
  function haversineKm(lat1, lng1, lat2, lng2) {
    const R = 6371.0088;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function lookupLocalPlace(placeText) {
    const q = norm(placeText);
    if (!q) return null;

    // 1. Coincidencia exacta o por alias en índice local
    for (const p of LOCAL_PLACES) {
      if (norm(p.name) === q) return { name: p.name, lat: p.lat, lng: p.lng, source: 'local' };
      if (p.aliases && p.aliases.some(a => norm(a) === q)) return { name: p.name, lat: p.lat, lng: p.lng, source: 'local' };
    }
    // 2. Coincidencia parcial (contiene)
    for (const p of LOCAL_PLACES) {
      const pn = norm(p.name);
      if (pn.length >= 4 && (q.includes(pn) || pn.includes(q))) {
        return { name: p.name, lat: p.lat, lng: p.lng, source: 'local' };
      }
      if (p.aliases) {
        for (const a of p.aliases) {
          const an = norm(a);
          if (an.length >= 4 && (q.includes(an) || an.includes(q))) {
            return { name: p.name, lat: p.lat, lng: p.lng, source: 'local' };
          }
        }
      }
    }
    // 3. Caché persistente de búsquedas externas previas
    const cache = loadCache();
    if (cache[q]) return { ...cache[q], source: 'cache' };
    return null;
  }

  async function resolveExternalPlace(placeText, onResolved) {
    const q = norm(placeText);
    if (!q || inflight.has(q)) return null;
    inflight.add(q);
    try {
      const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(placeText + ', Santa Fe, Argentina')}&lat=-32.9468&lon=-60.6393&limit=1`;
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        const feat = data && data.features && data.features[0];
        if (feat && feat.geometry && Array.isArray(feat.geometry.coordinates)) {
          const [lng, lat] = feat.geometry.coordinates;
          if (Number.isFinite(lat) && Number.isFinite(lng)) {
            const found = {
              name: (feat.properties && feat.properties.name) || placeText,
              lat,
              lng,
              source: 'photon'
            };
            const cache = loadCache();
            cache[q] = found;
            saveCache(cache);
            if (typeof onResolved === 'function') onResolved(found);
            return found;
          }
        }
      }
    } catch (_) {
      // Sin conexión: continúa en modo offline silenciosamente
    } finally {
      inflight.delete(q);
    }
    return null;
  }

  // Capa 1: Parser de intención espacial en lenguaje natural
  function parseGeoQuery(rawQuery) {
    const str = String(rawQuery || '').trim();
    if (!str) return null;

    // Patrón A: "a [menos de] X km / kilometros / mts / cuadras de <lugar>"
    const reRadius = /(?:^|\s)(?:a\s+)?(?:menos\s+de\s+|hasta\s+|dentro\s+de\s+)?(\d+(?:[.,]\d+)?)\s*(km|kms|kilometros|kilómetros|kilometro|kilómetro|cuadras|cuadra|metros|metro|mts|m)\s+(?:de|del|de\s+la|de\s+los|de\s+las)\s+([^,;]+)$/i;
    const mRad = str.match(reRadius);
    if (mRad) {
      const num = parseFloat(mRad[1].replace(',', '.'));
      const unit = mRad[2].toLowerCase();
      let radiusKm = num;
      if (unit.startsWith('cuadra')) radiusKm = num * 0.1;
      else if (unit === 'm' || unit.startsWith('metr') || unit === 'mts') radiusKm = num / 1000;
      const place = mRad[3].trim();
      const residual = str.slice(0, mRad.index).trim();
      if (place && Number.isFinite(radiusKm) && radiusKm > 0) {
        return { place, radiusKm, residual, rawMatch: mRad[0].trim() };
      }
    }

    // Patrón B: "cerca de <lugar>" / "proximo a <lugar>" / "alrededor de <lugar>" (radio por defecto 2 km)
    const reNear = /(?:^|\s)(?:cerca\s+de|cerca\s+del|cerca\s+de\s+la|pr[oó]ximo\s+a|alrededor\s+de)\s+([^,;]+)$/i;
    const mNear = str.match(reNear);
    if (mNear) {
      const place = mNear[1].trim();
      const residual = str.slice(0, mNear.index).trim();
      if (place) {
        return { place, radiusKm: 2.0, residual, rawMatch: mNear[0].trim() };
      }
    }

    return null;
  }

  function getPropertyCoords(p) {
    const lat = Number(p.latitude);
    const lng = Number(p.longitude);
    if (Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)) {
      return { lat, lng, exact: true };
    }
    // Fallback al centroide del barrio o localidad de la propiedad
    const candidates = [p.neighborhood, p.location, p.address];
    for (const c of candidates) {
      if (!c) continue;
      const hit = lookupLocalPlace(c);
      if (hit) return { lat: hit.lat, lng: hit.lng, exact: false };
    }
    return null;
  }

  function inferNeighborhoodByCoords(lat, lng) {
    const nLat = Number(lat), nLng = Number(lng);
    if (!Number.isFinite(nLat) || !Number.isFinite(nLng) || (nLat === 0 && nLng === 0)) return '';
    let best = null;
    let bestDist = Infinity;
    for (const p of LOCAL_PLACES) {
      const d = haversineKm(nLat, nLng, p.lat, p.lng);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return (best && bestDist <= 4.5) ? best.name : '';
  }

  function filterByRadius(properties, geoIntent, onAsyncResolve) {
    if (!geoIntent || !geoIntent.place) return null;
    const anchor = lookupLocalPlace(geoIntent.place);
    if (!anchor) {
      // Dispara geocodificación externa una vez y re-ejecuta búsqueda cuando resuelve
      resolveExternalPlace(geoIntent.place, onAsyncResolve);
      return null;
    }

    const matches = [];
    for (const p of (properties || [])) {
      const coords = getPropertyCoords(p);
      if (!coords) continue;
      const dist = haversineKm(anchor.lat, anchor.lng, coords.lat, coords.lng);
      if (dist <= geoIntent.radiusKm) {
        p._geoDistKm = Math.round(dist * 10) / 10;
        p._geoAnchorLabel = anchor.name;
        matches.push({ prop: p, dist });
      }
    }
    matches.sort((a, b) => a.dist - b.dist);
    return {
      anchor,
      radiusKm: geoIntent.radiusKm,
      properties: matches.map(m => m.prop)
    };
  }

  window.HadronGeoSearch = {
    LOCAL_PLACES,
    haversineKm,
    parseGeoQuery,
    lookupLocalPlace,
    resolveExternalPlace,
    getPropertyCoords,
    inferNeighborhoodByCoords,
    filterByRadius
  };
})();
