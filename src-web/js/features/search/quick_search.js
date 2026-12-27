/**
 * static/js/hadron_v8_search.js
 * HADRON v0.8.0 — Motor de Búsqueda Interpretativo para Cartera Local (100% local, 0ms):
 * - Lee toda la metadata de cada propiedad (dirección, barrio, localidad, tipología, operación,
 *   superficies, dormitorios, baños, cochera, servicios, descripción, postText, propietario, notas, precios).
 * - Correlaciona sinónimos inmobiliarios de Rosario/Santa Fe (depto/departamento, pileta/piscina,
 *   cochera/garage, patio/jardín, parrilla/asador/quincho, etc.).
 * - Integra el mapa de barrios/calles de Rosario y localidades cercanas de Santa Fe.
 * - Interpreta intención de precio/moneda ("hasta 120000 usd", "120k", "pesos/ars") y tolera tipeos leves.
 */
(function () {
  'use strict';

  const SYNONYM_GROUPS = [
    ['departamento', 'depto', 'dpto', 'depa', 'piso', 'semipiso'],
    ['casa', 'vivienda', 'chalet', 'residencia', 'hogar'],
    ['terreno', 'lote', 'parcela', 'fraccion', 'campo'],
    ['local', 'comercio', 'comercial', 'negocio', 'salon'],
    ['oficina', 'estudio', 'consultorio', 'despacho'],
    ['galpon', 'deposito', 'nave', 'industrial'],
    ['cochera', 'garage', 'garaje', 'estacionamiento', 'auto', 'vehiculo'],
    ['pileta', 'piscina', 'natatorio', 'jacuzzi'],
    ['patio', 'jardin', 'parque', 'verde', 'fondo', 'terreno libre'],
    ['parrilla', 'parrillero', 'asador', 'quincho', 'fogon'],
    ['balcon', 'terraza', 'galeria', 'solarium'],
    ['monoambiente', 'mono', '1 ambiente', 'un ambiente'],
    ['dormitorio', 'dormitorios', 'dorm', 'habitacion', 'habitaciones', 'cuarto', 'cuartos', 'pieza'],
    ['bano', 'banos', 'toilette', 'sanitario'],
    ['cocina', 'kitchinette', 'kitchenette'],
    ['living', 'estar', 'comedor'],
    ['lavadero', 'laundry'],
    ['credito', 'hipotecario', 'apto credito', 'financiacion', 'financiado', 'permuta'],
    ['alquiler', 'alquilar', 'renta', 'locacion'],
    ['venta', 'vender', 'comprar', 'compra'],
    ['temporario', 'temporal', 'amoblado', 'amueblado'],
    ['estrenar', 'nuevo', 'nueva', 'pozo', 'construccion'],
    ['reciclado', 'reciclada', 'renovado', 'refaccionado', 'impecable'],
    ['gas', 'gas natural', 'agua', 'agua corriente', 'cloacas', 'luz', 'energia', 'pavimento', 'asfalto'],
    ['seguridad', 'vigilancia', 'porteria', '24hs', 'cerrado', 'barrio cerrado', 'country']
  ];

  // Reverse lookup: token -> canonical group index
  const TOKEN_TO_GROUP = new Map();
  SYNONYM_GROUPS.forEach((grp, idx) => {
    grp.forEach(term => TOKEN_TO_GROUP.set(term, idx));
  });

  const ROSARIO_GEO = {
    'centro': ['cordoba', 'santa fe', 'san lorenzo', 'san luis', 'rioja', 'sarmiento', 'mitre', 'entre rios', 'corrientes', 'paraguay', 'maipu', 'laprida', 'urquiza', 'tucuman', 'catamarca', 'peatonal', 'microcentro'],
    'pichincha': ['salta', 'jujuy', 'brown', 'guemes', 'rivadavia', 'ricchieri', 'ovidio lagos', 'callao', 'pueyrredon', 'santiago', 'almafuerte', 'orono'],
    'abasto': ['pellegrini', 'montevideo', 'zeballos', '9 de julio', '3 de febrero', 'mendoza', 'espana', 'italia', 'dorrego', 'moreno', 'balcarce'],
    'lourdes': ['alberdi', 'francia', 'vera mujica', 'crespo', 'san juan', 'lavalle', 'alsina'],
    'martin': ['libertad', 'alem', 'ayacucho', 'chacabuco', 'necochea', 'colon', 'belgrano', 'monumento'],
    'puerto norte': ['caseros', 'carballo', 'madres de plaza', 'rawson', 'rivera', 'parana', 'rio'],
    'fisherton': ['eva peron', 'morrison', 'wilde', 'benteveo', 'donovan', 'brassey', 'aldea', 'aeropuerto'],
    'alberdi': ['rondeau', 'superi', 'baigorria', 'sorrento', 'gallo', 'costanera', 'florida'],
    'echesortu': ['mendoza', 'castellanos', 'iriondo', 'cafferata', 'constitucion', 'san nicolas', 'lima'],
    'republica de la sexta': ['beruti', 'riobamba', 'la paz', 'vellaneda', 'cerrito', 'ituzaingo', 'siberia'],
    'arroyito': ['avellaneda', 'genova', 'cordiviola', 'alberdi', 'central', 'gigante'],
    'refineria': ['velez sarsfield', 'junin', 'the dy', 'scalabrini ortiz', 'alto rosario'],
    'funes': ['san sebastian', 'kentucky', 'fincas', 'miraflores', 'vida', 'roldan'],
    'roldan': ['tierra de suenos', 'las acequias', 'punta chacra', 'funes'],
    'baigorria': ['granadero baigorria', 'san lorenzo', 'bermudez', 'alberdi'],
    'villa gobernador galvez': ['vgg', 'pueblo nuevo', 'alear', 'alvear']
  };

  const STOP_WORDS = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'en', 'con', 'sin', 'por', 'para', 'un', 'una', 'unos', 'unas', 'y', 'o', 'a', 'al', 'que', 'se', 'su', 'sus']);

  function norm(s) {
    return String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s\.\-\/]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function levenshtein1(a, b) {
    if (a === b) return 0;
    const la = a.length, lb = b.length;
    if (Math.abs(la - lb) > 1) return 2;
    let i = 0, j = 0, edits = 0;
    while (i < la && j < lb) {
      if (a[i] === b[j]) { i++; j++; }
      else {
        edits++;
        if (edits > 1) return 2;
        if (la > lb) i++;
        else if (lb > la) j++;
        else { i++; j++; }
      }
    }
    if (i < la || j < lb) edits++;
    return edits;
  }

  function expandToken(tok) {
    const out = new Set([tok]);
    const gIdx = TOKEN_TO_GROUP.get(tok);
    if (gIdx !== undefined) {
      SYNONYM_GROUPS[gIdx].forEach(s => out.add(s));
    }
    // Geo expansion: if user searches a barrio, include its streets; if a street, include its barrio
    Object.keys(ROSARIO_GEO).forEach(barrio => {
      const streets = ROSARIO_GEO[barrio];
      if (barrio === tok || barrio.includes(tok)) {
        out.add(barrio);
        streets.forEach(st => out.add(st));
      } else if (streets.some(st => st === tok || (tok.length >= 4 && st.includes(tok)))) {
        out.add(barrio);
      }
    });
    return Array.from(out);
  }

  function parseQueryIntent(rawQuery) {
    let q = norm(rawQuery);
    const intent = {
      currency: null, // 'USD' | 'ARS'
      maxPrice: null,
      minPrice: null,
      tokens: []
    };

    if (/\b(usd|u\$d|dolar|dolares|verdes)\b/.test(q)) {
      intent.currency = 'USD';
      q = q.replace(/\b(usd|u\$d|dolar|dolares|verdes)\b/g, ' ');
    } else if (/\b(ars|pesos|peso)\b/.test(q)) {
      intent.currency = 'ARS';
      q = q.replace(/\b(ars|pesos|peso)\b/g, ' ');
    }

    const parseNum = (numStr, kFlag) => {
      const cleaned = numStr.replace(/\./g, '');
      let v = parseFloat(cleaned);
      if (isNaN(v)) return null;
      if (kFlag) v *= 1000;
      return v;
    };

    // "hasta 120000" / "max 120k" / "menos de 90000"
    q = q.replace(/\b(?:hasta|max|maximo|menos de)\s+(\d+(?:\.\d{3})*)(k)?\b/g, (_, n, k) => {
      intent.maxPrice = parseNum(n, k);
      return ' ';
    });
    // "desde 80000" / "min 80k" / "mas de 80000"
    q = q.replace(/\b(?:desde|min|minimo|mas de)\s+(\d+(?:\.\d{3})*)(k)?\b/g, (_, n, k) => {
      intent.minPrice = parseNum(n, k);
      return ' ';
    });

    intent.tokens = q
      .split(/\s+/)
      .map(t => t.trim())
      .filter(t => t.length > 0 && !STOP_WORDS.has(t));

    return intent;
  }

  function buildPropertyDoc(p) {
    const tr = p.tracking || {};
    const primary = norm([
      p.address,
      p.location,
      p.propertyType,
      p.operationType,
      p.type,
      p.code,
      tr.owner
    ].join(' '));

    const secondary = norm([
      p.services,
      p.features,
      p.description,
      p.postText,
      p.expenses,
      p.price,
      p.mpStatus,
      tr.marketStatus,
      tr.notes,
      tr.observations
    ].join(' '));

    const allText = `${primary} ${secondary}`.trim();
    const words = Array.from(new Set(allText.split(/\s+/).filter(Boolean)));
    return { primary, secondary, allText, words };
  }

  function resolvePrice(p) {
    if (window.HadronV5 && typeof window.HadronV5.resolveEffectivePrice === 'function') {
      return window.HadronV5.resolveEffectivePrice(p);
    }
    const usd = Number(p.priceUsd || 0) || 0;
    const ars = Number(p.priceArs || 0) || 0;
    return { usd, ars };
  }

  function searchProperties(properties, rawQuery) {
    const list = Array.isArray(properties) ? properties : [];
    const trimmed = String(rawQuery || '').trim();
    if (!trimmed) return list;

    // Limpiar anotaciones previas de distancia
    list.forEach(p => { if (p) { delete p._geoDistKm; delete p._geoAnchorLabel; } });

    // Sprint AG: Búsqueda Geo-Espacial Avanzada ("casa a 5 kilometros de tiro suizo", "cerca de pichincha")
    const geoIntent = window.HadronGeoSearch ? window.HadronGeoSearch.parseGeoQuery(trimmed) : null;
    const effectiveQuery = geoIntent ? (geoIntent.residual || '') : trimmed;
    const intent = parseQueryIntent(effectiveQuery);

    if (window.HadronContextSearch) {
      let basePool = list.filter(p => {
        const eff = resolvePrice(p);
        if (intent.currency === 'USD' && eff.usd <= 0) return false;
        if (intent.currency === 'ARS' && eff.ars <= 0) return false;
        const activePrice = intent.currency === 'ARS'
          ? eff.ars
          : (intent.currency === 'USD' ? eff.usd : (eff.usd > 0 ? eff.usd : eff.ars));
        if (intent.maxPrice !== null && (activePrice <= 0 || activePrice > intent.maxPrice * 1.05)) return false;
        if (intent.minPrice !== null && (activePrice <= 0 || activePrice < intent.minPrice * 0.95)) return false;
        return true;
      });

      if (geoIntent && window.HadronGeoSearch) {
        const geoRes = window.HadronGeoSearch.filterByRadius(basePool, geoIntent, () => {
          document.getElementById('searchInput')?.dispatchEvent(new Event('input', { bubbles: true }));
        });
        if (geoRes) {
          basePool = geoRes.properties;
        }
      }

      const textQuery = intent.tokens.join(' ').trim();
      if (!textQuery) return basePool;
      const fieldSpecs = [
        { get: p => `${p.code || ''} ${p.address || ''} ${p.mpTitle || ''}`, weight: 3.2 },
        { get: p => `${p.neighborhood || ''} ${p.location || ''} ${p.betweenStreets || ''} ${p.propertyType || ''} ${p.operationType || ''} ${p.type || ''}`, weight: 2.5 },
        { get: p => `${p.surfaces || ''} ${p.features || ''} ${p.services || ''} ${(p.tracking && p.tracking.owner) || ''}`, weight: 1.8 },
        { get: p => `${p.description || ''} ${p.postText || ''} ${(p.tracking && p.tracking.notes) || ''} ${(p.tracking && p.tracking.observations) || ''} ${p.price || ''}`, weight: 1.0 }
      ];
      const ranked = window.HadronContextSearch.search(basePool, textQuery, fieldSpecs);
      if (geoIntent) {
        ranked.sort((a, b) => (a._geoDistKm ?? 9999) - (b._geoDistKm ?? 9999));
      }
      return ranked;
    }

    const scored = [];

    for (let idx = 0; idx < list.length; idx++) {
      const p = list[idx];
      const eff = resolvePrice(p);

      // Currency filter if explicitly mentioned
      if (intent.currency === 'USD' && eff.usd <= 0) continue;
      if (intent.currency === 'ARS' && eff.ars <= 0) continue;

      // Price bounds if explicitly mentioned
      const activePrice = intent.currency === 'ARS'
        ? eff.ars
        : (intent.currency === 'USD' ? eff.usd : (eff.usd > 0 ? eff.usd : eff.ars));
      if (intent.maxPrice !== null && (activePrice <= 0 || activePrice > intent.maxPrice * 1.05)) continue;
      if (intent.minPrice !== null && (activePrice <= 0 || activePrice < intent.minPrice * 0.95)) continue;

      if (!intent.tokens.length) {
        scored.push({ prop: p, score: 10 });
        continue;
      }

      const doc = buildPropertyDoc(p);
      let totalScore = 0;
      let matchedTokens = 0;

      for (const tok of intent.tokens) {
        // 1. Direct match in primary fields (address, barrio, type, code)
        if (doc.primary.includes(tok)) {
          totalScore += 30;
          matchedTokens++;
          continue;
        }
        // 2. Direct match in secondary fields (services, features, description, notes)
        if (doc.secondary.includes(tok)) {
          totalScore += 18;
          matchedTokens++;
          continue;
        }
        // 3. Synonym & Geo expansion match
        const expanded = expandToken(tok);
        let expHit = false;
        for (const alt of expanded) {
          if (alt === tok) continue;
          if (doc.primary.includes(alt)) {
            totalScore += 20;
            matchedTokens++;
            expHit = true;
            break;
          }
          if (doc.secondary.includes(alt)) {
            totalScore += 12;
            matchedTokens++;
            expHit = true;
            break;
          }
        }
        if (expHit) continue;

        // 4. Lightweight fuzzy typo tolerance (Levenshtein <= 1 on tokens >= 4 chars)
        if (tok.length >= 4) {
          const fuzzyHit = doc.words.some(w => w.length >= 4 && levenshtein1(tok, w) <= 1);
          if (fuzzyHit) {
            totalScore += 8;
            matchedTokens++;
          }
        }
      }

      // Require all intent tokens to match (strict AND across concepts, generous OR across synonyms/fuzzy)
      if (matchedTokens === intent.tokens.length && totalScore > 0) {
        // Slight boost for active market properties
        if (((p.tracking && p.tracking.marketStatus) || 'Activa') === 'Activa') totalScore += 3;
        scored.push({ prop: p, score: totalScore });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.map(x => x.prop);
  }

  window.HadronV8Search = {
    searchProperties,
    parseQueryIntent,
    expandToken,
    init(app) {
      this.app = app;
      const inp = document.getElementById('searchInput');
      const clr = document.getElementById('btnClearPropSearch');
      if (inp && clr) {
        const syncClear = () => clr.classList.toggle('hidden', !inp.value.trim());
        inp.addEventListener('input', syncClear);
        clr.addEventListener('click', () => {
          inp.value = '';
          syncClear();
          if (window.HadronV66 && window.HadronV66.renderQueueWithPhotos) {
            window.HadronV66.renderQueueWithPhotos();
          }
          inp.focus();
        });
      }
    }
  };
})();
