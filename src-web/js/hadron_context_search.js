/**
 * src-web/js/hadron_context_search.js
 * HADRON v1.3.0-nightly.3 (Sprint Y) — Motor Contextual de Texto Local-First (Calidad > Velocidad)
 *
 * Arquitectura de 4 capas en español (100% local, cero dependencias externas):
 *  1. Normalización + accent folding (`á→a`, `ñ→n`) + eliminación de stopwords.
 *  2. Stemming morfológico ligero en español + diccionario de sinónimos inmobiliarios (Argentina/Rosario)
 *     + expansión geográfica de barrios y arterias de Rosario / Gran Rosario.
 *  3. Tolerancia a errores tipográficos por token mediante distancia Damerau-Levenshtein
 *     (hasta 1 edición en tokens de 4–6 letras y hasta 2 ediciones en tokens de 7+ letras).
 *  4. Ranking BM25 ponderado por campo (`k1 = 1.2`, `b = 0.75`) con bonus por frase exacta y prefijo.
 *
 * API pública: `window.HadronContextSearch`
 */
(function () {
  'use strict';

  const STOP_WORDS = new Set([
    'de', 'del', 'la', 'las', 'el', 'los', 'en', 'con', 'sin', 'por', 'para',
    'un', 'una', 'unos', 'unas', 'y', 'e', 'o', 'u', 'a', 'al', 'que', 'se',
    'su', 'sus', 'mi', 'mis', 'tu', 'tus', 'es', 'son', 'muy', 'mas', 'como',
    'este', 'esta', 'estos', 'estas', 'ese', 'esa', 'hay', 'tiene', 'tienen'
  ]);

  const SYNONYM_GROUPS = [
    ['departamento', 'depto', 'dpto', 'depa', 'piso', 'semipiso', 'unidad'],
    ['casa', 'vivienda', 'chalet', 'residencia', 'hogar', 'duplex', 'triplex', 'ph'],
    ['terreno', 'lote', 'parcela', 'fraccion', 'campo', 'tierra'],
    ['local', 'comercio', 'comercial', 'negocio', 'salon', 'vidriera'],
    ['oficina', 'estudio', 'consultorio', 'despacho', 'profesional'],
    ['galpon', 'deposito', 'nave', 'industrial', 'taller'],
    ['cochera', 'coch', 'garage', 'garaje', 'estacionamiento', 'auto', 'vehiculo'],
    ['pileta', 'piscina', 'natatorio', 'jacuzzi', 'hidromasaje'],
    ['patio', 'jardin', 'parque', 'verde', 'fondo', 'espacio libre'],
    ['parrilla', 'parrillero', 'asador', 'quincho', 'fogon'],
    ['balcon', 'terraza', 'galeria', 'solarium', 'deck'],
    ['monoambiente', 'mono', 'loft', 'estudio'],
    ['dormitorio', 'dorm', 'habitacion', 'hab', 'cuarto', 'pieza', 'suite'],
    ['bano', 'toilette', 'sanitario', 'antebano'],
    ['ambiente', 'amb'],
    ['cocina', 'kitchinette', 'kitchenette', 'comedor diario'],
    ['living', 'estar', 'comedor', 'recepcion'],
    ['lavadero', 'laundry'],
    ['credito', 'hipotecario', 'financiacion', 'financiado', 'permuta', 'apto'],
    ['alquiler', 'alquilar', 'renta', 'locacion', 'inquilino', 'locador'],
    ['venta', 'vender', 'comprar', 'compra', 'comprador', 'vendedor', 'inversion'],
    ['temporario', 'temporal', 'amoblado', 'amueblado', 'equipado'],
    ['estrenar', 'nuevo', 'pozo', 'construccion', 'preventa'],
    ['reciclado', 'renovado', 'refaccionado', 'impecable', 'moderno'],
    ['gas', 'gas natural', 'red'],
    ['agua', 'cloacas', 'luz', 'electricidad', 'energia', 'pavimento', 'asfalto'],
    ['seguridad', 'vigilancia', 'porteria', '24hs', 'cerrado', 'country', 'barrio privado'],
    ['usd', 'u$s', 'u$d', 'dolar', 'dolares'],
    ['ars', 'peso', 'pesos'],
    ['whatsapp', 'wsp', 'wa', 'mensaje', 'chat'],
    ['llamada', 'telefono', 'tel', 'cel', 'celular'],
    ['email', 'mail', 'correo'],
    ['tasacion', 'tasar', 'valuacion', 'valor', 'precio', 'presupuesto'],
    ['visita', 'muestra', 'recorrido', 'reunion', 'cita']
  ];

  const ROSARIO_GEO = {
    'centro': ['cordoba', 'santa fe', 'san lorenzo', 'san luis', 'rioja', 'sarmiento', 'mitre', 'entre rios', 'corrientes', 'paraguay', 'maipu', 'laprida', 'urquiza', 'tucuman', 'catamarca', 'peatonal', 'microcentro', 'macrocentro', 'ricardone'],
    'pichincha': ['salta', 'jujuy', 'brown', 'guemes', 'rivadavia', 'ricchieri', 'ovidio lagos', 'callao', 'pueyrredon', 'santiago', 'almafuerte', 'orono'],
    'abasto': ['pellegrini', 'montevideo', 'zeballos', '9 de julio', '3 de febrero', 'mendoza', 'espana', 'italia', 'dorrego', 'moreno', 'balcarce'],
    'lourdes': ['alberdi', 'francia', 'vera mujica', 'crespo', 'san juan', 'lavalle', 'alsina'],
    'martin': ['libertad', 'alem', 'ayacucho', 'chacabuco', 'necochea', 'colon', 'belgrano', 'monumento'],
    'puerto norte': ['caseros', 'carballo', 'madres de plaza', 'rawson', 'rivera', 'parana', 'rio'],
    'fisherton': ['eva peron', 'morrison', 'wilde', 'benteveo', 'donovan', 'brassey', 'aldea', 'aeropuerto'],
    'alberdi': ['rondeau', 'superi', 'baigorria', 'sorrento', 'gallo', 'costanera', 'florida'],
    'echesortu': ['mendoza', 'castellanos', 'iriondo', 'cafferata', 'constitucion', 'san nicolas', 'lima'],
    'sexta': ['beruti', 'riobamba', 'la paz', 'avellaneda', 'cerrito', 'ituzaingo', 'siberia'],
    'arroyito': ['avellaneda', 'genova', 'cordiviola', 'alberdi', 'central', 'gigante'],
    'refineria': ['velez sarsfield', 'junin', 'scalabrini ortiz', 'alto rosario'],
    'funes': ['san sebastian', 'kentucky', 'fincas', 'miraflores', 'vida', 'roldan', 'garita'],
    'roldan': ['tierra de suenos', 'las acequias', 'punta chacra', 'funes'],
    'baigorria': ['granadero baigorria', 'san lorenzo', 'bermudez', 'alberdi'],
    'vgg': ['villa gobernador galvez', 'pueblo nuevo', 'alvear']
  };

  function normalize(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9$\s\.\-\/]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function stemEs(tok) {
    if (!tok || tok.length < 4) return tok;
    let s = tok;
    if (s.length > 6 && (s.endsWith('iones') || s.endsWith('mente'))) {
      s = s.slice(0, -5);
    } else if (s.length > 5 && (s.endsWith('es') && !s.endsWith('les') && !s.endsWith('res'))) {
      s = s.slice(0, -2);
    } else if (s.length > 4 && s.endsWith('s') && !s.endsWith('us') && !s.endsWith('is')) {
      s = s.slice(0, -1);
    }
    if (s.length > 5 && (s.endsWith('o') || s.endsWith('a'))) {
      s = s.slice(0, -1);
    }
    return s;
  }

  function tokenize(str, keepStopwords = false) {
    const clean = normalize(str);
    if (!clean) return [];
    const raw = clean.split(/[\s\/\-]+/).filter(Boolean);
    if (keepStopwords) return raw;
    const filtered = raw.filter(t => t.length >= 2 && !STOP_WORDS.has(t));
    return filtered.length ? filtered : raw.filter(t => t.length >= 1);
  }

  // Índices rápidos de sinónimos (normalizados y por raíz)
  const TOKEN_TO_SYN_GROUPS = new Map();
  SYNONYM_GROUPS.forEach((grp, idx) => {
    const normGrp = grp.map(normalize);
    normGrp.forEach(term => {
      const addKey = (k) => {
        if (!k) return;
        const arr = TOKEN_TO_SYN_GROUPS.get(k) || [];
        if (!arr.includes(idx)) arr.push(idx);
        TOKEN_TO_SYN_GROUPS.set(k, arr);
      };
      addKey(term);
      if (!term.includes(' ')) addKey(stemEs(term));
    });
  });

  function expandToken(tok) {
    const t = normalize(tok);
    const out = new Set([t, stemEs(t)]);
    const groups = new Set([
      ...(TOKEN_TO_SYN_GROUPS.get(t) || []),
      ...(TOKEN_TO_SYN_GROUPS.get(stemEs(t)) || [])
    ]);
    // Calidad > Velocidad: si el token tiene un tipeo leve (dist 1) respecto a un sinónimo clave, expandirlo igual
    if (groups.size === 0 && t.length >= 5 && !/^\d+$/.test(t)) {
      for (const [synKey, gList] of TOKEN_TO_SYN_GROUPS.entries()) {
        if (synKey.length >= 4 && !synKey.includes(' ') && damerauLevenshtein(t, synKey, 1) <= 1) {
          gList.forEach(gIdx => groups.add(gIdx));
        }
      }
    }
    groups.forEach(gIdx => {
      SYNONYM_GROUPS[gIdx].forEach(term => {
        const nt = normalize(term);
        out.add(nt);
        if (!nt.includes(' ')) out.add(stemEs(nt));
      });
    });
    if (ROSARIO_GEO[t]) {
      ROSARIO_GEO[t].forEach(st => out.add(normalize(st)));
    }
    return Array.from(out).filter(Boolean);
  }

  /**
   * Distancia Damerau-Levenshtein (permite transposiciones de letras adyacentes).
   * Corta rápido si la diferencia de longitud supera maxDist.
   */
  function damerauLevenshtein(a, b, maxDist = 2) {
    if (a === b) return 0;
    const la = a.length;
    const lb = b.length;
    if (Math.abs(la - lb) > maxDist) return maxDist + 1;
    if (la === 0) return lb;
    if (lb === 0) return la;

    const d = Array.from({ length: la + 1 }, () => new Array(lb + 1).fill(0));
    for (let i = 0; i <= la; i++) d[i][0] = i;
    for (let j = 0; j <= lb; j++) d[0][j] = j;

    for (let i = 1; i <= la; i++) {
      let rowMin = maxDist + 1;
      for (let j = 1; j <= lb; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        let val = Math.min(
          d[i - 1][j] + 1,
          d[i][j - 1] + 1,
          d[i - 1][j - 1] + cost
        );
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          val = Math.min(val, d[i - 2][j - 2] + 1);
        }
        d[i][j] = val;
        if (val < rowMin) rowMin = val;
      }
      if (rowMin > maxDist) return maxDist + 1;
    }
    return d[la][lb];
  }

  /**
   * Evalúa cuánto coincide un token de consulta (y sus sinónimos/raíz) contra un campo tokenizado.
   * Devuelve `{ tf, quality }` donde `quality` va de 0 a 1.0 (exacto=1.0, prefijo=0.92, sinónimo=0.82, fuzzy1=0.68, fuzzy2=0.48).
   */
  function matchTokenAgainstField(qTok, qStem, qExpansions, fieldNorm, fieldTokens, fieldStems) {
    let bestQuality = 0;
    let tf = 0;

    // 1. Coincidencia exacta o por raíz
    for (let i = 0; i < fieldTokens.length; i++) {
      const ft = fieldTokens[i];
      if (ft === qTok) {
        tf += 1;
        if (bestQuality < 1.0) bestQuality = 1.0;
      } else if (qTok.length >= 3 && ft.startsWith(qTok)) {
        tf += 0.9;
        if (bestQuality < 0.92) bestQuality = 0.92;
      } else if (qStem.length >= 4 && fieldStems[i] === qStem) {
        tf += 0.88;
        if (bestQuality < 0.90) bestQuality = 0.90;
      }
    }

    // 2. Expansión de sinónimos / barrios (incluyendo frases de 2 palabras)
    if (bestQuality < 0.82 && qExpansions.length > 1) {
      for (let e = 0; e < qExpansions.length; e++) {
        const syn = qExpansions[e];
        if (syn === qTok || syn === qStem) continue;
        if (syn.includes(' ')) {
          if (fieldNorm.includes(syn)) {
            tf += 0.85;
            bestQuality = 0.82;
            break;
          }
        } else {
          for (let i = 0; i < fieldTokens.length; i++) {
            if (fieldTokens[i] === syn || (syn.length >= 4 && fieldStems[i] === syn)) {
              tf += 0.8;
              bestQuality = 0.82;
              break;
            }
          }
          if (bestQuality >= 0.82) break;
        }
      }
    }

    // 3. Tolerancia a errores tipográficos (Damerau-Levenshtein) solo si todavía no hubo match fuerte
    if (bestQuality < 0.68 && qTok.length >= 4 && !/^\d+$/.test(qTok)) {
      const maxEdit = qTok.length >= 7 ? 2 : 1;
      for (let i = 0; i < fieldTokens.length; i++) {
        const ft = fieldTokens[i];
        if (ft.length < 3 || /^\d+$/.test(ft)) continue;
        const dist = damerauLevenshtein(qTok, ft, maxEdit);
        if (dist <= maxEdit) {
          const q = dist === 1 ? 0.68 : 0.48;
          if (q > bestQuality) bestQuality = q;
          tf += q;
        }
      }
    }

    // 4. Substring numérico o código (ej. "0012" en "RAIZ-0012" o "155" en teléfono)
    if (bestQuality === 0 && qTok.length >= 3 && fieldNorm.includes(qTok)) {
      bestQuality = 0.75;
      tf = 0.75;
    }

    return { tf, quality: bestQuality };
  }

  /**
   * Motor principal de búsqueda contextual con ranking BM25 ponderado por campo.
   *
   * @param {Array<Object>} items - Lista de registros a buscar.
   * @param {string} query - Consulta natural del usuario.
   * @param {Array<{ get: (item: any) => string, weight?: number }>} fieldSpecs - Extractores de campos y pesos.
   * @param {Object} [opts]
   * @param {number} [opts.minCoverage] - Proporción mínima de tokens coincidentes (default: 1.0 si <=2 tokens, 0.65 si >=3).
   * @param {boolean} [opts.withScores] - Si es true, devuelve `[{ item, score, coverage }]`.
   */
  function search(items, query, fieldSpecs, opts = {}) {
    const list = Array.isArray(items) ? items : [];
    const qNorm = normalize(query);
    if (!qNorm) return opts.withScores ? list.map(item => ({ item, score: 1, coverage: 1 })) : list;

    const qTokens = tokenize(qNorm);
    if (!qTokens.length) return opts.withScores ? list.map(item => ({ item, score: 1, coverage: 1 })) : list;

    const preparedQuery = qTokens.map(tok => ({
      tok,
      stem: stemEs(tok),
      expansions: expandToken(tok)
    }));

    // Preprocesar corpus para calcular longitud promedio y DF real (BM25 k1=1.2, b=0.75)
    const docs = list.map(item => {
      const fields = fieldSpecs.map(spec => {
        const raw = typeof spec.get === 'function' ? spec.get(item) : (item && item[spec.key]);
        const fNorm = normalize(raw);
        const fTokens = tokenize(fNorm, true);
        const fStems = fTokens.map(stemEs);
        return {
          weight: Number(spec.weight) || 1.0,
          norm: fNorm,
          tokens: fTokens,
          stems: fStems,
          len: fTokens.length
        };
      });
      const totalLen = fields.reduce((acc, f) => acc + f.len, 0) || 1;
      const fullNorm = fields.map(f => f.norm).filter(Boolean).join(' ');
      return { item, fields, totalLen, fullNorm };
    });

    const N = Math.max(1, docs.length);
    const avgLen = docs.reduce((acc, d) => acc + d.totalLen, 0) / N || 1;
    const k1 = 1.2;
    const b = 0.75;

    // Document frequency aproximada por token para IDF
    const dfCounts = preparedQuery.map(pq => {
      let df = 0;
      for (let d = 0; d < docs.length; d++) {
        if (docs[d].fullNorm.includes(pq.tok) || docs[d].fullNorm.includes(pq.stem)) {
          df++;
        }
      }
      return df;
    });

    const minCoverage = typeof opts.minCoverage === 'number'
      ? opts.minCoverage
      : (preparedQuery.length <= 2 ? 1.0 : 0.65);

    const scored = [];
    for (let d = 0; d < docs.length; d++) {
      const doc = docs[d];
      let totalScore = 0;
      let matchedTokens = 0;

      for (let qi = 0; qi < preparedQuery.length; qi++) {
        const pq = preparedQuery[qi];
        const idf = Math.log((N - dfCounts[qi] + 0.5) / (dfCounts[qi] + 0.5) + 1.0);
        let bestTokenScore = 0;
        let tokenMatched = false;

        for (let fi = 0; fi < doc.fields.length; fi++) {
          const fld = doc.fields[fi];
          if (!fld.len) continue;
          const m = matchTokenAgainstField(pq.tok, pq.stem, pq.expansions, fld.norm, fld.tokens, fld.stems);
          if (m.quality > 0) {
            tokenMatched = true;
            const bm25Tf = (m.tf * (k1 + 1)) / (m.tf + k1 * (1 - b + b * (doc.totalLen / avgLen)));
            const fieldScore = idf * bm25Tf * m.quality * fld.weight;
            if (fieldScore > bestTokenScore) bestTokenScore = fieldScore;
          }
        }

        if (tokenMatched) {
          matchedTokens++;
          totalScore += bestTokenScore;
        }
      }

      const coverage = matchedTokens / preparedQuery.length;
      if (coverage < minCoverage) continue;

      // Bonus por coincidencia de frase exacta
      if (qNorm.length >= 3 && doc.fullNorm.includes(qNorm)) {
        totalScore += 3.5;
      }

      scored.push({ item: doc.item, score: totalScore, coverage });
    }

    scored.sort((a, b) => (b.coverage - a.coverage) || (b.score - a.score));
    return opts.withScores ? scored : scored.map(x => x.item);
  }

  /**
   * Evalúa y ordena propiedades activas compatibles con una Consulta / Búsqueda,
   * combinando presupuesto/moneda + tipo de operación + afinidad contextual BM25 de los requerimientos.
   */
  function matchPropertiesForInquiry(inquiry, properties, resolvePriceFn, clients) {
    if (!inquiry || !Array.isArray(properties)) return [];
    const budget = Number(inquiry.budget) || 0;
    const excluded = new Set((inquiry.excludedMatches || []).map(x => String(x).toUpperCase()));

    // Excluir propiedades propias del consultante (si es cliente vendedor/locador en la cartera)
    const inqNameNorm = normalize(inquiry.name || '');
    const clientList = Array.isArray(clients) ? clients : ((typeof window !== 'undefined' && window.state && Array.isArray(window.state.clients)) ? window.state.clients : []);
    clientList.forEach((cl) => {
      if (!cl) return;
      const sameId = inquiry.clientId && String(cl.id) === String(inquiry.clientId);
      const sameName = inqNameNorm.length >= 4 && normalize(cl.name || '') === inqNameNorm;
      if (sameId || sameName) {
        if (Array.isArray(cl.linkedProperties)) {
          cl.linkedProperties.forEach((c) => excluded.add(String(c || '').toUpperCase()));
        }
        if (cl.linkedProperty) excluded.add(String(cl.linkedProperty).toUpperCase());
      }
    });

    // Remover tokens del nombre del consultante del texto de búsqueda para evitar falsos matches por homonimia
    const nameTokens = new Set(inqNameNorm.split(/\s+/).filter((t) => t.length >= 3));
    const rawQuery = [inquiry.notes || '', inquiry.propertyCode || ''].join(' ').trim();
    const queryText = rawQuery
      .split(/\s+/)
      .filter((w) => !nameTokens.has(normalize(w)))
      .join(' ')
      .trim();
    const bizNorm = normalize(inquiry.businessType || '');
    const wantsRent = bizNorm.includes('alquiler');
    const wantsBuy = bizNorm.includes('compra') || bizNorm.includes('inversion');

    const candidates = properties.filter(p => {
      const codeUp = String(p.code || '').toUpperCase();
      if (excluded.has(codeUp)) return false;
      const active = ((p.tracking && p.tracking.marketStatus) || 'Activa') === 'Activa';
      if (!active) return false;
      if (budget > 0 && typeof resolvePriceFn === 'function') {
        const eff = resolvePriceFn(p);
        const val = inquiry.currency === 'ARS' ? eff.ars : eff.usd;
        if (val <= 0 || val > budget * 1.15) return false;
      }
      if (wantsRent || wantsBuy) {
        const opNorm = normalize(p.operationType || p.type || '');
        if (wantsRent && opNorm && !opNorm.includes('alquiler') && opNorm.includes('venta')) return false;
        if (wantsBuy && opNorm && opNorm.includes('alquiler') && !opNorm.includes('venta')) return false;
      }
      return true;
    });

    if (!candidates.length) return [];

    // Si no hay presupuesto ni notas de búsqueda, no devolver toda la cartera sin criterio
    if (budget <= 0 && !queryText) return [];

    if (!queryText) {
      return candidates.map(p => Object.assign({}, p, { _matchAffinity: 100 }));
    }

    const fieldSpecs = [
      { get: p => `${p.code || ''} ${p.address || ''} ${p.mpTitle || ''}`, weight: 3.0 },
      { get: p => `${p.propertyType || ''} ${p.operationType || ''} ${p.location || ''} ${p.betweenStreets || ''}`, weight: 2.4 },
      { get: p => `${p.surfaces || ''} ${p.features || ''} ${p.services || ''}`, weight: 1.8 },
      { get: p => `${p.description || ''} ${p.postText || ''}`, weight: 1.0 }
    ];

    const ranked = search(candidates, queryText, fieldSpecs, { minCoverage: budget > 0 ? 0.25 : 0.5, withScores: true });
    if (ranked.length) {
      const maxS = Math.max(...ranked.map(r => r.score), 1);
      return ranked.map(r => {
        const affinity = Math.min(99, Math.max(40, Math.round((r.coverage * 0.6 + (r.score / maxS) * 0.4) * 100)));
        return Object.assign({}, r.item, { _matchAffinity: affinity });
      });
    }

    // Fallback si había presupuesto pero las notas eran muy específicas (ej. comentarios internos del cliente)
    if (budget > 0) {
      return candidates.map(p => Object.assign({}, p, { _matchAffinity: 60 }));
    }
    return [];
  }

  window.HadronContextSearch = {
    normalize,
    stemEs,
    tokenize,
    expandToken,
    damerauLevenshtein,
    search,
    matchPropertiesForInquiry,
    SYNONYM_GROUPS,
    ROSARIO_GEO
  };
})();
