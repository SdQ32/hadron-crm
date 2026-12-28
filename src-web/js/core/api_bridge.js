/**
 * src-web/js/hadron_api_bridge.js
 * HADRON v1.1.1 — Puente Transparente de Transporte (Paridad Total Tauri 2.0 + Auditor de Contratos).
 */
(function () {
  'use strict';

  let firstRunPromptShown = false;

  let profilePromptShown = false;

  function showBrokerProfileSetupModal(cfg) {
    if (profilePromptShown || typeof document === 'undefined') return;
    profilePromptShown = true;

    const overlay = document.createElement('div');
    overlay.id = 'hadronBrokerProfileModal';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(10,12,18,0.88);backdrop-filter:blur(8px);z-index:2147483646;display:flex;align-items:center;justify-content:center;padding:20px;';
    overlay.innerHTML = `
      <div style="background:var(--bg-surface,#1c1c1e);color:var(--text-primary,#f5f5f7);max-width:520px;width:100%;border-radius:20px;padding:26px;border:1px solid var(--border-hairline,rgba(255,255,255,0.14));box-shadow:0 28px 70px rgba(0,0,0,0.55);font-family:var(--font-ui,system-ui,sans-serif);">
        <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:var(--accent-blue,#0a84ff);margin-bottom:6px;">Perfil Profesional Local</div>
        <h2 style="margin:0 0 8px 0;font-size:20px;font-weight:700;">Configurá los datos de tu Inmobiliaria</h2>
        <p style="margin:0 0 16px 0;font-size:13px;line-height:1.5;color:var(--text-secondary,#98989d);">
          Estos datos se guardan únicamente en tu dispositivo para completar tus fichas PDF y enlaces web. Podés editarlos en cualquier momento desde Opciones.
        </p>
        <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:18px;">
          <div>
            <label style="display:block;font-size:11px;margin-bottom:4px;color:var(--text-secondary,#98989d);">Nombre de la Inmobiliaria / Estudio</label>
            <input id="wizBrokerAgency" type="text" placeholder="Ej.: Tu Inmobiliaria Servicios Inmobiliarios" value="${String((cfg && cfg.broker_agency) || '')}" class="cu-input w-full px-3 py-2 text-xs" />
          </div>
          <div>
            <label style="display:block;font-size:11px;margin-bottom:4px;color:var(--text-secondary,#98989d);">Corredor / Matrícula profesional</label>
            <input id="wizBrokerCredential" type="text" placeholder="Ej.: Nombre Apellido · Matrícula CCI N° XXXX" value="${String((cfg && cfg.broker_credential) || '')}" class="cu-input w-full px-3 py-2 text-xs" />
          </div>
          <div>
            <label style="display:block;font-size:11px;margin-bottom:4px;color:var(--text-secondary,#98989d);">Sitio Web propio (opcional)</label>
            <input id="wizBaseUrl" type="url" placeholder="Ej.: https://www.tuinmobiliaria.com/" value="${String((cfg && cfg.base_url) || '')}" class="cu-input w-full px-3 py-2 text-xs" />
          </div>
        </div>
        <div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;">
          <button id="wizSkipProfile" type="button" class="cu-btn-secondary px-4 py-2 text-xs font-semibold">Omitir por ahora</button>
          <button id="wizSaveProfile" type="button" class="cu-btn-primary px-4 py-2 text-xs font-semibold">Guardar perfil</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const finish = async (saveValues) => {
      const agency = saveValues ? (document.getElementById('wizBrokerAgency').value || '').trim() : '';
      const cred = saveValues ? (document.getElementById('wizBrokerCredential').value || '').trim() : '';
      const url = saveValues ? (document.getElementById('wizBaseUrl').value || '').trim() : '';
      try {
        localStorage.setItem('hadron_pdf_broker_agency', agency);
        localStorage.setItem('hadron_pdf_broker_credential', cred);
        await window.__TAURI__.core.invoke('cmd_save_config', {
          payload: {
            broker_agency: agency,
            broker_credential: cred,
            base_url: url,
            profile_configured: true
          }
        });
      } catch (_) {}
      overlay.remove();
      if (saveValues) window.location.reload();
    };

    document.getElementById('wizSkipProfile').addEventListener('click', () => finish(false));
    document.getElementById('wizSaveProfile').addEventListener('click', () => finish(true));
  }

  const MAX_PHOTO_CACHE_ENTRIES = 36;
  const photoDataUrlCache = new Map();

  function detectRuntime() {
    if (typeof window !== 'undefined' && window.__TAURI__ && window.__TAURI__.core && typeof window.__TAURI__.core.invoke === 'function') {
      return 'tauri';
    }
    if (typeof window !== 'undefined' && window.pywebview) {
      return 'pywebview';
    }
    return 'web';
  }

  function makeJsonResponse(data, status) {
    const code = status || 200;
    const ok = code >= 200 && code < 300;
    return {
      ok,
      status: code,
      json: async () => data,
      text: async () => JSON.stringify(data)
    };
  }

  function base64ToUint8Array(b64) {
    const bin = atob(b64);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  async function formDataToUploadedPayloads(fd) {
    const out = [];
    if (!fd || typeof fd.forEach !== 'function') return out;
    const files = [];
    fd.forEach((val) => {
      if (val && typeof val.arrayBuffer === 'function') files.push(val);
    });
    for (const f of files) {
      const buf = await f.arrayBuffer();
      out.push({ name: f.name || 'archivo', base64: arrayBufferToBase64(buf) });
    }
    return out;
  }

  function logContractAudit(action, expected, actual, status) {
    if (detectRuntime() !== 'tauri') return;
    try {
      window.__TAURI__.core.invoke('cmd_log_client', {
        payload: { action, expected, actual, status: status || 'OK' }
      }).catch(() => {});
    } catch (_) {}
  }

  // Hidrata automáticamente cualquier <img src="/api/photo/folder/file"> usando Rust
  async function resolvePhotoDataUrl(folderName, fileName) {
    const key = `${folderName}::${fileName}`;
    if (photoDataUrlCache.has(key)) {
      const cached = photoDataUrlCache.get(key);
      photoDataUrlCache.delete(key);
      photoDataUrlCache.set(key, cached);
      return cached;
    }
    try {
      const res = await window.__TAURI__.core.invoke('cmd_read_photo_data_url', {
        folderName,
        fileName
      });
      if (res && res.data_url) {
        photoDataUrlCache.set(key, res.data_url);
        while (photoDataUrlCache.size > MAX_PHOTO_CACHE_ENTRIES) {
          const oldestKey = photoDataUrlCache.keys().next().value;
          if (oldestKey === undefined) break;
          photoDataUrlCache.delete(oldestKey);
        }
        return res.data_url;
      }
    } catch (_) {}
    return '';
  }

  function hydratePhotoImages(rootNode) {
    if (detectRuntime() !== 'tauri' || !rootNode || !rootNode.querySelectorAll) return;
    const imgs = rootNode.tagName === 'IMG' ? [rootNode] : Array.from(rootNode.querySelectorAll('img[src^="/api/photo/"]'));
    imgs.forEach(async (img) => {
      img.loading = 'lazy';
      img.decoding = 'async';
      const src = img.getAttribute('src') || '';
      const m = src.match(/^\/api\/photo\/([^/?#]+)\/([^?#]+)/);
      if (!m || img.dataset.hadronPhotoHydrated === src) return;
      img.dataset.hadronPhotoHydrated = src;
      const dataUrl = await resolvePhotoDataUrl(decodeURIComponent(m[1]), decodeURIComponent(m[2]));
      if (dataUrl) img.src = dataUrl;
    });
  }

  function startPhotoObserver() {
    if (detectRuntime() !== 'tauri' || typeof MutationObserver === 'undefined' || !document.body) return;
    hydratePhotoImages(document.body);
    const obs = new MutationObserver((muts) => {
      for (const m of muts) {
        m.addedNodes.forEach((n) => {
          if (n.nodeType === 1) hydratePhotoImages(n);
        });
      }
    });
    obs.observe(document.body, { childList: true, subtree: true });
  }

  async function fetchLiveDollarOfficial(nativeFetch) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const r = await nativeFetch('https://dolarapi.com/v1/dolares/oficial', { signal: controller.signal });
      clearTimeout(timer);
      if (r && r.ok) {
        const d = await r.json();
        const buy = Number(d.compra) || 0;
        const sell = Number(d.venta) || 0;
        const avg = (buy > 0 && sell > 0) ? Math.round((buy + sell) / 2) : (sell || buy);
        if (avg > 0) {
          const payload = {
            status: 'ok',
            avg,
            buy,
            sell,
            source: 'DolarAPI Oficial',
            updated_at: d.fechaActualizacion || new Date().toISOString()
          };
          const needsSetup = Boolean(window.state && window.state.config && window.state.config.needs_workspace_setup);
          if (!needsSetup) {
            window.__TAURI__.core.invoke('cmd_save_config', { payload: { dollar_cache: payload } }).catch(() => {});
          }
          logContractAudit('DOLLAR_OFFICIAL', 'Obtener cotización oficial > 0 y guardar caché', `avg=${avg} (compra=${buy}, venta=${sell})`, 'OK');
          return payload;
        }
      }
    } catch (_) {
      clearTimeout(timer);
    }
    const cached = await window.__TAURI__.core.invoke('cmd_dollar_official', {});
    return cached;
  }

  async function callGeminiWithFallback(nativeFetch, apiKey, preferredModel, prompt, allowSearch) {
    const rawPref = String(preferredModel || '').trim();
    const isRetired = !rawPref || /^gemini-2\.0-/i.test(rawPref);
    const cleanPref = isRetired ? 'gemini-3.8-flash' : rawPref;
    const baseModels = [
      cleanPref,
      'gemini-3.8-flash',
      'gemini-3.6-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite'
    ].filter((m, idx, arr) => m && arr.indexOf(m) === idx);

    const attempts = [];
    if (allowSearch) {
      attempts.push({ model: baseModels[0], useSearch: true });
      if (baseModels[0] !== 'gemini-3.8-flash') {
        attempts.push({ model: 'gemini-3.8-flash', useSearch: true });
      }
    }
    for (const m of baseModels) {
      attempts.push({ model: m, useSearch: false });
    }

    let lastErr = 'Error consultando API I.A.';
    const totalAttempts = attempts.length;
    for (let attIdx = 0; attIdx < totalAttempts; attIdx++) {
      const att = attempts[attIdx];
      const basePct = Math.min(84, Math.round(10 + (attIdx / Math.max(1, totalAttempts)) * 74));
      const maxPctForAttempt = Math.min(94, Math.round(10 + ((attIdx + 1) / Math.max(1, totalAttempts)) * 82));
      const isFallback = attIdx > 0 && att.model !== baseModels[0];
      const baseStepMsg = isFallback
        ? `Probando modelo alternativo: ${att.model} (${attIdx + 1}/${totalAttempts})`
        : `Consultando ${att.model}${att.useSearch ? ' + búsqueda web' : ''} (${attIdx + 1}/${totalAttempts})`;
      const updateFx = (p, msg) => {
        if (typeof window !== 'undefined' && window.HadronLoadingFx && typeof window.HadronLoadingFx.update === 'function') {
          try { window.HadronLoadingFx.update(p, msg); } catch (_) {}
        }
      };
      updateFx(basePct, `${baseStepMsg}...`);
      if (isFallback && typeof window !== 'undefined' && window.HadronApp && typeof window.HadronApp.toast === 'function') {
        try { window.HadronApp.toast(`Modelo anterior sin respuesta o saturado. Probando con ${att.model}...`, 'warn'); } catch (_) {}
      }
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(att.model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const bodyObj = { contents: [{ parts: [{ text: prompt }] }] };
      if (att.useSearch) {
        bodyObj.tools = [{ google_search: {} }];
      }
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 28000) : null;
      const startedAt = Date.now();
      const liveTicker = setInterval(() => {
        const secs = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
        const creep = Math.min(maxPctForAttempt, Math.round(basePct + (maxPctForAttempt - basePct) * (1 - Math.exp(-secs / 7))));
        updateFx(creep, `${baseStepMsg}... (${secs}s)`);
      }, 700);
      let r;
      let d = null;
      try {
        r = await nativeFetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(bodyObj),
          signal: ctrl ? ctrl.signal : undefined
        });
        updateFx(Math.min(97, maxPctForAttempt + 2), `Procesando respuesta de ${att.model}...`);
        const rawText = await r.text();
        try {
          d = rawText ? JSON.parse(rawText) : {};
        } catch (_) {
          d = { error: { message: rawText ? rawText.slice(0, 180) : `HTTP ${r.status}` } };
        }
      } catch (netErr) {
        const isAbort = netErr && (netErr.name === 'AbortError' || /abort/i.test(String(netErr.message || '')));
        lastErr = isAbort
          ? `Tiempo agotado esperando respuesta de ${att.model}.`
          : String((netErr && netErr.message) || netErr || 'Error de conexión con API I.A.');
        continue;
      } finally {
        clearInterval(liveTicker);
        if (timer) clearTimeout(timer);
      }

      if (r.ok && d && d.candidates && d.candidates[0]) {
        const cand = d.candidates[0];
        const text = (cand && cand.content && cand.content.parts ? cand.content.parts : [])
          .map((pt) => pt.text || '')
          .join('\n')
          .trim();
        const chunks = (cand && cand.groundingMetadata && cand.groundingMetadata.groundingChunks) || [];
        const webSources = chunks
          .map((c) => (c && c.web && (c.web.title || c.web.uri)) || '')
          .filter(Boolean)
          .filter((v, i, arr) => arr.indexOf(v) === i)
          .slice(0, 3);
        if (text) {
          return { text, webSources, modelUsed: att.model, usedSearch: att.useSearch, usedFallback: att.model !== baseModels[0] };
        }
      }
      const msg = (d && d.error && d.error.message) || `HTTP ${r.status}`;
      lastErr = msg;
      const retryable =
        r.status === 429 ||
        r.status === 503 ||
        r.status === 500 ||
        r.status === 502 ||
        r.status === 504 ||
        r.status === 404 ||
        r.status === 400 ||
        r.status === 403 ||
        /quota|rate|not found|unsupported|high demand|overloaded|unavailable|temporarily|try again/i.test(msg);
      if (!retryable) {
        throw new Error(msg);
      }
      if (r.status === 503 || r.status === 429 || /high demand|overloaded|rate/i.test(msg)) {
        await new Promise((resolve) => setTimeout(resolve, 450));
      }
    }
    throw new Error(lastErr);
  }

  async function refinePropertyWithGemini(nativeFetch, code) {
    const state = await window.__TAURI__.core.invoke('cmd_load_state', {});
    const cfg = (state && state.config) || {};
    const apiKey = (cfg.gemini_api_key || '').trim();
    const model = (cfg.gemini_model || 'gemini-3.8-flash').trim();
    if (!apiKey) {
      throw new Error('Configurá tu Clave de API I.A. en Opciones para depurar fichas con IA.');
    }
    const prop = (state.properties || []).find((p) => p.code === code);
    if (!prop) throw new Error(`Propiedad ${code} no encontrada.`);

    const prompt = [
      'Reescribí y depurá ÚNICAMENTE la ficha comercial lista para publicar de esta propiedad inmobiliaria en español rioplatense profesional y claro.',
      'REGLAS ESTRICTAS:',
      '- Respondé DIRECTAMENTE con el texto de la propiedad. NO escribas saludos, introducciones ni frases como "Aquí tenés una propuesta...".',
      '- NO uses líneas separadoras como "---" ni comentarios meta.',
      '- NO incluyas códigos internos, referencias de sistema, teléfonos, WhatsApp ni emails de contacto.',
      '- NO repitas en la descripción narrativa datos que ya estén en el bloque técnico.',
      '',
      `Título sugerido: ${prop.saleTitle || prop.mpTitle || ''}`,
      `Tipología y operación: ${prop.propertyType || ''} · ${prop.operationType || ''}`,
      `Dirección: ${prop.address || ''} ${prop.neighborhood ? '(' + prop.neighborhood + ')' : ''} - ${prop.location || ''}`,
      `Valor: ${prop.price || ''}`,
      `Superficies: ${prop.surfaces || ''}`,
      `Características: ${prop.features || ''}`,
      `Servicios: ${prop.services || ''}`,
      `Descripción original: ${prop.description || ''}`
    ].join('\n');

    const res = await callGeminiWithFallback(nativeFetch, apiKey, model, prompt, false);
    let postText = res.text || '';
    postText = postText
      .replace(/^(?:aqu[ií]\s+ten[eé]s|claro|por\s+supuesto|a\s+continuaci[oó]n|te\s+dejo|propuesta\s+de)[^\n]*\n+/i, '')
      .replace(/^[-*_]{3,}\s*\n+/gm, '')
      .replace(/\n+[-*_]{3,}\s*$/g, '')
      .replace(/^\s*(?:C[oó]digo|Ref\.?|Contacto|WhatsApp)\s*:[^\n]*\n?/gim, '')
      .trim();
    if (!postText) throw new Error('API I.A. no devolvió texto.');
    logContractAudit('AI_REFINE', 'Depurar texto comercial con API I.A.', `Generados ${postText.length} caracteres para ${code} (${res.modelUsed})`, 'OK');
    return { status: 'ok', postText, modelUsed: res.modelUsed, usedFallback: !!res.usedFallback };
  }

  async function analyzeValuationStrategyWithGemini(nativeFetch, code) {
    const state = await window.__TAURI__.core.invoke('cmd_load_state', {});
    const cfg = (state && state.config) || {};
    const apiKey = (cfg.gemini_api_key || '').trim();
    const model = (cfg.gemini_model || 'gemini-3.8-flash').trim();
    if (!apiKey) {
      throw new Error('Configurá tu Clave de API I.A. en Opciones para analizar estrategias con IA.');
    }
    const prop = (state.properties || []).find((p) => String(p.code || '').toUpperCase() === String(code || '').toUpperCase());
    if (!prop) throw new Error('Propiedad no encontrada.');

    const propInqs = (state.inquiries || []).filter((q) => {
      const single = String(q.propertyCode || '').toUpperCase() === String(code || '').toUpperCase();
      const multi = Array.isArray(q.propertyCodes) && q.propertyCodes.some((c) => String(c || '').toUpperCase() === String(code || '').toUpperCase());
      return single || multi;
    });
    const byChannel = {};
    propInqs.forEach((q) => {
      const ch = q.channel || 'Otro';
      byChannel[ch] = (byChannel[ch] || 0) + 1;
    });
    const tr = prop.tracking || {};
    const visitPeriods = Array.isArray(tr.visitPeriods) ? tr.visitPeriods : [];
    const visitsBySource = {};
    let totalVisits = 0;
    visitPeriods.forEach((vp) => {
      const c = Number(vp.count) || Number(vp.visits) || Number(vp.clicks) || 0;
      totalVisits += c;
      const src = vp.source || 'General';
      visitsBySource[src] = (visitsBySource[src] || 0) + c;
    });
    const visitsSummary = Object.entries(visitsBySource).map(([k, v]) => `${k}: ${v}`).join(', ') || 'Sin visitas cargadas';
    const trChannels = (tr.channels && typeof tr.channels === 'object') ? tr.channels : {};
    const portalInqsSummary = Object.entries(trChannels)
      .map(([k, v]) => {
        const inq = typeof v === 'object' && v ? (Number(v.inquiries) || Number(v.consultas) || Number(v.count) || 0) : Number(v || 0);
        return inq > 0 ? `${k}: ${inq}` : '';
      })
      .filter(Boolean)
      .join(', ');
    const channelSummary = Object.entries(byChannel).map(([k, v]) => `${k}: ${v}`).join(', ') || 'Sin consultas CRM';
    const propTasks = (state.tasks || []).filter((t) => String(t.linkedProperties || '').toUpperCase().includes(String(code || '').toUpperCase()));
    const showings = propTasks.filter((t) => /muestra|visita/i.test(String(t.title || ''))).length;

    const prompt = [
      'Actuá como analista inmobiliario senior en Argentina redactando la sección de Observaciones del Informe de Exposición Comercial.',
      'Redactá un análisis OBJETIVO DE INFORME (en tercera persona o impersonal) de EXACTAMENTE 2 a 3 oraciones concisas.',
      'REGLAS ESTRICTAS:',
      '- PROHIBIDO saludar o hablarle al propietario: NO escribas "Estimado propietario", "Hola", "Estimado", ni cartas en segunda persona.',
      '- Usá concretamente las visitas web por portal, las consultas por medio/canal y las consultas de CRM vinculadas.',
      '- Tomá las consultas por "Cartel" como llamadas o contactos telefónicos/WhatsApp originados por el número del cartel colocado en el inmueble.',
      '- Cerrá con una recomendación concreta y realista (mantener valor, ajustar precio en rango estimado o reforzar difusión) en base a la conversión actual.',
      '- NO uses markdown (**negritas**, # títulos ni viñetas). Texto plano limpio listo para imprimir en PDF.',
      '',
      `Tipología y operación: ${prop.propertyType || ''} · ${prop.operationType || ''}`,
      `Ubicación: ${prop.address || ''} ${prop.betweenStreets ? '(entre ' + prop.betweenStreets + ')' : ''} - ${prop.neighborhood || ''} ${prop.location || ''}`,
      `Valor publicado: ${prop.price || ''} (USD: ${prop.priceUsd || 0} / ARS: ${prop.priceArs || 0})`,
      `Expensas: ${prop.expensesAmount ? (prop.expensesCurrency || 'ARS') + ' ' + prop.expensesAmount : 'No informadas'}`,
      `Superficies: ${prop.surfaces || 'No informadas'}`,
      `Visitas web acumuladas: ${totalVisits} (${visitsSummary})`,
      `Consultas por medio/canal en seguimiento: ${portalInqsSummary || 'Sin desglose manual'} | Consultas vinculadas en CRM: ${propInqs.length} (${channelSummary}) | Visitas/muestras presenciales: ${showings}`,
      `Cartel colocado: ${tr.signPlaced || 'No informado'} | Estado: ${tr.marketStatus || 'Activa'} | Publicación: ${prop.mpStatus || 'Pendiente'} (${prop.mpDate || 'sin fecha'})`,
      `Notas previas: ${prop.valuationNotes || 'Ninguna'}`,
      `Descripción: ${(prop.description || '').slice(0, 500)}`
    ].join('\n');

    const res = await callGeminiWithFallback(nativeFetch, apiKey, model, prompt, true);
    let strategyText = (res.text || '')
      .replace(/^(?:aqu[ií]\s+ten[eé]s|claro|por\s+supuesto|a\s+continuaci[oó]n)[^\n]*\n+/i, '')
      .replace(/^(?:estimad[oa]\s+propietari[oa][^\n,.:]*[,.:]?\s*)/i, '')
      .replace(/\*\*/g, '')
      .trim();
    if (res.webSources.length && !/fuentes\s+consultadas/i.test(strategyText)) {
      strategyText += `\nFuentes consultadas: ${res.webSources.join(' · ')}`;
    }
    if (!strategyText) throw new Error('API I.A. no devolvió análisis.');
    logContractAudit(
      'AI_STRATEGY',
      'Analizar estrategia comercial con API I.A.',
      `Generados ${strategyText.length} caracteres para ${code} (${res.modelUsed}${res.usedSearch ? ' + Web' : ' · local'})`,
      'OK'
    );
    return { status: 'ok', strategyText, sources: res.webSources, modelUsed: res.modelUsed, usedSearch: res.usedSearch, usedFallback: !!res.usedFallback };
  }

  async function shareOrDownloadZip(filename, zipBase64) {
    try {
      const bytes = base64ToUint8Array(zipBase64);
      const blob = new Blob([bytes], { type: 'application/zip' });
      const file = new File([blob], filename || 'BACKUP_HADRON.zip', { type: 'application/zip' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: 'Backup HADRON',
          text: 'Respaldo local de cartera HADRON',
          files: [file]
        });
        return 'shared';
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename || 'BACKUP_HADRON.zip';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 2000);
      return 'downloaded';
    } catch (_) {
      return 'local_only';
    }
  }

  function pickFilesViaInput(accept, multiple) {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = accept || '*/*';
      input.multiple = Boolean(multiple);
      input.style.display = 'none';
      document.body.appendChild(input);

      let settled = false;
      let graceTimer = null;
      const cleanup = () => {
        if (graceTimer) { clearTimeout(graceTimer); graceTimer = null; }
        window.removeEventListener('focus', onReturn);
        document.removeEventListener('visibilitychange', onVisibility);
        try { input.remove(); } catch (_) {}
      };
      const done = (files) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(files || []);
      };
      const scheduleEmptyResolve = () => {
        if (settled) return;
        if (graceTimer) clearTimeout(graceTimer);
        graceTimer = setTimeout(() => {
          if (!settled && (!input.files || !input.files.length)) done([]);
        }, 900);
      };
      const onReturn = () => scheduleEmptyResolve();
      const onVisibility = () => {
        if (document.visibilityState === 'visible') scheduleEmptyResolve();
      };

      input.addEventListener('change', () => done(Array.from(input.files || [])));
      input.addEventListener('cancel', () => done([]));
      window.addEventListener('focus', onReturn);
      document.addEventListener('visibilitychange', onVisibility);

      input.click();
    });
  }

  async function pickZipAndRestoreSelectiveViaBytes(modules, mode) {
    const files = await pickFilesViaInput('.zip,application/zip', false);
    if (!files.length) return { status: 'cancelled' };
    try {
      const file = files[0];
      const mb = (file.size / (1024 * 1024)).toFixed(1);
      if (window.HadronSetLoading) {
        window.HadronSetLoading(true, `Leyendo ${file.name || 'backup.zip'}...`, `Cargando paquete (${mb} MB) en memoria`, 32, 'Paso 2 de 4 · Leyendo archivo .ZIP');
      }
      const buf = await file.arrayBuffer();
      if (window.HadronSetLoading) {
        window.HadronSetLoading(true, 'Restaurando módulos seleccionados...', 'Verificando SHA-256 y aplicando cambios en SQLite', 62, 'Paso 3 de 4 · Escribiendo en base de datos');
      }
      const b64 = arrayBufferToBase64(buf);
      const fname = file.name || 'backup.zip';
      let res = await window.__TAURI__.core.invoke('cmd_backup_restore_selective_bytes', {
        filename: fname,
        zipBase64: b64,
        modules: Array.isArray(modules) ? modules : [],
        mode: mode || 'merge',
        password: null
      });
      if (res && res.status === 'password_required') {
        const pwd = await promptBackupPasswordInApp(file.name || 'respaldo.zip');
        if (!pwd) return { status: 'cancelled' };
        res = await window.__TAURI__.core.invoke('cmd_backup_restore_selective_bytes', {
          filename: fname,
          zipBase64: b64,
          modules: Array.isArray(modules) ? modules : [],
          mode: mode || 'merge',
          password: pwd
        });
      }
      return res;
    } catch (err) {
      return { detail: String(err || 'Error en recuperación selectiva') };
    }
  }

  async function pickZipAndRestoreViaBytes() {
    const files = await pickFilesViaInput('.zip,application/zip', false);
    if (!files.length) return { status: 'cancelled' };
    try {
      const file = files[0];
      const mb = (file.size / (1024 * 1024)).toFixed(1);
      if (window.HadronSetLoading) {
        window.HadronSetLoading(true, `Leyendo ${file.name || 'backup.zip'}...`, `Cargando paquete (${mb} MB) en memoria`, 32, 'Paso 2 de 4 · Leyendo archivo .ZIP');
      }
      const buf = await file.arrayBuffer();
      if (window.HadronSetLoading) {
        window.HadronSetLoading(true, 'Restaurando respaldo completo...', 'Verificando SHA-256 y restaurando SQLite, fotos, notas, inmobiliaria y diccionario', 64, 'Paso 3 de 4 · Desempaquetando y migrando datos');
      }
      const b64 = arrayBufferToBase64(buf);
      const fname = file.name || 'backup.zip';
      let res = await window.__TAURI__.core.invoke('cmd_backup_restore_bytes', {
        filename: fname,
        zipBase64: b64,
        password: null
      });
      if (res && res.status === 'password_required') {
        const pwd = await promptBackupPasswordInApp(file.name || 'respaldo.zip');
        if (!pwd) return { status: 'cancelled' };
        res = await window.__TAURI__.core.invoke('cmd_backup_restore_bytes', {
          filename: fname,
          zipBase64: b64,
          password: pwd
        });
      }
      return res;
    } catch (err) {
      return { detail: String(err || 'Error restaurando ZIP en Android') };
    }
  }

  async function pickFilesAndIngestViaBytes(accept) {
    try {
      const files = await pickFilesViaInput(accept || '.pdf,.html,.htm,.txt,.zip,.7z,.rar', true);
      if (!files.length) return { status: 'cancelled' };
      const payloads = [];
      for (const f of files) {
        const buf = await f.arrayBuffer();
        payloads.push({ name: f.name || 'archivo', base64: arrayBufferToBase64(buf) });
      }
      return await window.__TAURI__.core.invoke('cmd_ingest_files_bytes', { files: payloads });
    } catch (err) {
      return { status: 'error', detail: String(err || 'Error leyendo archivos seleccionados') };
    }
  }

  function showFirstRunWorkspaceModal(defaultDir) {
    if (firstRunPromptShown || typeof document === 'undefined') return;
    firstRunPromptShown = true;

    const overlay = document.createElement('div');
    overlay.id = 'hadronFirstRunWorkspaceModal';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(10,12,18,0.94);backdrop-filter:blur(10px);z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:24px;';
    overlay.innerHTML = `
      <div style="background:#1c1c1e;color:#f5f5f7;max-width:540px;width:100%;border-radius:20px;padding:28px;border:1px solid rgba(255,255,255,0.14);box-shadow:0 30px 80px rgba(0,0,0,0.65);font-family:system-ui,-apple-system,sans-serif;">
        <div style="font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#0a84ff;margin-bottom:6px;">Configuración inicial de HADRON</div>
        <h2 style="margin:0 0 10px 0;font-size:21px;font-weight:700;color:#ffffff;">¿Dónde querés guardar tu carpeta de datos?</h2>
        <p style="margin:0 0 16px 0;font-size:13.5px;line-height:1.55;color:#aeaeb2;">
          Todavía no se creó ninguna carpeta en tu PC. Elegí dónde guardar tus propiedades, clientes, tareas y backups locales (podés usar cualquier carpeta o un pendrive).
        </p>
        <div style="background:#2c2c2e;border:1px solid rgba(255,255,255,0.1);border-radius:12px;padding:12px 14px;font-size:12px;color:#d1d1d6;margin-bottom:20px;word-break:break-all;">
          <strong style="color:#ffffff;">Opción rápida (Documentos):</strong><br>${String(defaultDir || '')}
        </div>
        <div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;">
          <button id="hadronBtnUseDefaultWs" style="padding:10px 16px;border-radius:10px;border:1px solid rgba(255,255,255,0.18);background:#2c2c2e;color:#ffffff;font-weight:600;cursor:pointer;">
            Usar Documentos
          </button>
          <button id="hadronBtnPickCustomWs" style="padding:10px 18px;border-radius:10px;border:none;background:#0a84ff;color:#ffffff;font-weight:600;cursor:pointer;">
            Elegir carpeta...
          </button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    document.getElementById('hadronBtnUseDefaultWs').addEventListener('click', async () => {
      try {
        await window.__TAURI__.core.invoke('cmd_save_config', {
          payload: { workspace_dir: defaultDir || '', first_run_configured: true }
        });
        overlay.remove();
        window.location.reload();
      } catch (err) {
        window.HadronApp?.toast?.('No se pudo inicializar la carpeta: ' + String(err), 'error');
      }
    });

    document.getElementById('hadronBtnPickCustomWs').addEventListener('click', async () => {
      try {
        const picked = await window.__TAURI__.core.invoke('cmd_pick_folder', {});
        if (picked && picked.status === 'ok' && picked.path) {
          overlay.remove();
          window.location.reload();
        }
      } catch (err) {
        window.HadronApp?.toast?.('No se pudo abrir el selector de carpetas: ' + String(err), 'error');
      }
    });
  }

  function resolveTauriRoute(method, rawUrl, bodyObj) {
    const m = String(method || 'GET').toUpperCase();
    const url = String(rawUrl || '').split('?')[0];

    if (url === '/api/state' && m === 'GET') return { cmd: 'cmd_load_state', args: {} };
    if (url === '/api/save' && m === 'POST') return { cmd: 'cmd_save_state', args: { payload: bodyObj || {} } };
    if (url === '/api/property/create' && m === 'POST') return { cmd: 'cmd_create_property', args: { payload: bodyObj || {} } };
    if (url === '/api/next-code' && m === 'GET') return { cmd: 'cmd_next_code', args: {} };
    if (url === '/api/config' && m === 'POST') return { cmd: 'cmd_save_config', args: { payload: bodyObj || {} } };
    if (url === '/api/logs' && m === 'GET') {
      const rawStr = String(rawUrl || '');
      const qs = rawStr.includes('?') ? new URLSearchParams(rawStr.split('?')[1]) : null;
      const lvl = qs ? (qs.get('level') || '') : '';
      const lim = qs && qs.get('limit') ? Number(qs.get('limit')) : 200;
      return { cmd: 'cmd_get_logs', args: { level: lvl, limit: Number.isFinite(lim) && lim > 0 ? lim : 200 } };
    }
    if (url === '/api/logs/client' && m === 'POST') return { cmd: 'cmd_log_client', args: { payload: bodyObj || {} } };
    if (url === '/api/logs/export' && m === 'POST') return { cmd: 'cmd_export_logs', args: {} };
    if (url === '/api/notifications/due' && m === 'GET') return { cmd: 'cmd_notifications_due', args: {} };
    if (url === '/api/notifications/send' && m === 'POST') return { cmd: 'cmd_send_native_notification', args: { title: (bodyObj && bodyObj.title) || '', body: (bodyObj && bodyObj.body) || '' } };
    if (url === '/api/backup/export' && m === 'POST') return {
      cmd: 'cmd_backup_export',
      args: { password: (bodyObj && bodyObj.password) ? String(bodyObj.password) : null }
    };
    if (url === '/api/backup/restore' && m === 'POST') return {
      cmd: 'cmd_backup_restore',
      args: {
        password: (bodyObj && bodyObj.password) ? String(bodyObj.password) : null,
        zipPath: (bodyObj && bodyObj.zipPath) ? String(bodyObj.zipPath) : null
      }
    };
    if (url === '/api/sync/preview' && m === 'POST') return { cmd: 'cmd_sync_preview_zip', args: {} };
    if (url === '/api/sync/preview-bytes' && m === 'POST') return {
      cmd: 'cmd_sync_preview_bytes',
      args: {
        filename: (bodyObj && bodyObj.filename) || 'sync_package.zip',
        zipBase64: (bodyObj && bodyObj.zipBase64) || ''
      }
    };
    if (url === '/api/sync/apply-zip' && m === 'POST') return {
      cmd: 'cmd_sync_apply_zip',
      args: {
        zipPath: (bodyObj && bodyObj.zipPath) || '',
        modules: (bodyObj && Array.isArray(bodyObj.modules)) ? bodyObj.modules : [],
        mode: (bodyObj && bodyObj.mode) || 'smart_merge'
      }
    };
    if (url === '/api/sync/apply-bytes' && m === 'POST') return {
      cmd: 'cmd_backup_restore_selective_bytes',
      args: {
        filename: (bodyObj && bodyObj.filename) || 'sync_package.zip',
        zipBase64: (bodyObj && bodyObj.zipBase64) || '',
        modules: (bodyObj && Array.isArray(bodyObj.modules)) ? bodyObj.modules : [],
        mode: (bodyObj && bodyObj.mode) || 'smart_merge',
        password: (bodyObj && bodyObj.password) ? String(bodyObj.password) : null
      }
    };
    if (url === '/api/backup/restore-selective' && m === 'POST') return {
      cmd: 'cmd_backup_restore_selective',
      args: {
        modules: Array.isArray(bodyObj && bodyObj.modules) ? bodyObj.modules : [],
        mode: (bodyObj && bodyObj.mode) || 'merge',
        password: (bodyObj && bodyObj.password) ? String(bodyObj.password) : null,
        zipPath: (bodyObj && bodyObj.zipPath) ? String(bodyObj.zipPath) : null
      }
    };
    if (url === '/api/storage/optimize' && m === 'POST') return { cmd: 'cmd_optimize_storage', args: {} };
    if (url === '/api/storage/revert' && m === 'POST') return { cmd: 'cmd_revert_optimization', args: {} };
    if (url === '/api/storage/cleanup-texts' && m === 'POST') return { cmd: 'cmd_cleanup_portfolio_texts', args: {} };
    if (url === '/api/open-path' && m === 'POST') return {
      cmd: 'cmd_open_path',
      args: { path: (bodyObj && bodyObj.path) || '', reveal: Boolean(bodyObj && bodyObj.reveal) }
    };
    if (url === '/api/open-url' && m === 'POST') return {
      cmd: 'cmd_open_url',
      args: { url: (bodyObj && bodyObj.url) || '' }
    };
    if (url === '/api/pick-folder' && m === 'POST') return { cmd: 'cmd_pick_folder', args: {} };
    if (url === '/api/dollar-official' && m === 'GET') return { cmd: 'cmd_dollar_official', args: {} };

    // Notas Markdown (.md) interconectadas (Sprint Z)
    if (url === '/api/notes' && m === 'GET') return { cmd: 'cmd_notes_list', args: {} };
    if (url === '/api/notes/export' && m === 'POST') return { cmd: 'cmd_export_notes', args: {} };
    if (url === '/api/notes/save' && m === 'POST') return { cmd: 'cmd_notes_save', args: { payload: bodyObj || {} } };
    if (url === '/api/notes/delete' && m === 'POST') return {
      cmd: 'cmd_notes_delete',
      args: { filename: (bodyObj && bodyObj.filename) || '' }
    };
    if (url === '/api/notes/categories' && m === 'POST') return {
      cmd: 'cmd_notes_save_categories',
      args: { categories: (bodyObj && bodyObj.categories) || [] }
    };
    if (url === '/api/notes/categories/delete' && m === 'POST') return {
      cmd: 'cmd_notes_delete_category',
      args: {
        name: (bodyObj && bodyObj.name) || '',
        mode: (bodyObj && bodyObj.mode) || 'move',
        targetCategory: (bodyObj && (bodyObj.targetCategory || bodyObj.target_category)) || 'General'
      }
    };

    // Ingesta / Carga de archivos y carpetas
    if (url === '/api/jobs/start-folder' && m === 'POST') return { cmd: 'cmd_ingest_pick_folder', args: {} };
    if (url === '/api/jobs/start-zip' && m === 'POST') return { cmd: 'cmd_ingest_pick_zip', args: {} };
    if (url === '/api/ingest-system-files' && m === 'POST') return { cmd: 'cmd_ingest_pick_files', args: {} };
    if (url === '/api/ingest' && m === 'POST') return { cmd: '__FORM_INGEST__', args: {} };
    if (url === '/api/ingest-paths' && m === 'POST') return { cmd: 'cmd_ingest_paths', args: { paths: (bodyObj && bodyObj.paths) || [] } };

    // Gestión física de carpetas y fotos de propiedades (v1.4.1)
    if (url === '/api/properties/delete-folders' && m === 'POST') {
      return {
        cmd: 'cmd_delete_property_folders',
        args: { folders: Array.isArray(bodyObj && bodyObj.folders) ? bodyObj.folders : [] }
      };
    }
    if (url === '/api/properties/move-photo' && m === 'POST') {
      return {
        cmd: 'cmd_move_property_photo',
        args: {
          folderName: (bodyObj && (bodyObj.folderName || bodyObj.folder_name)) || '',
          currentFile: (bodyObj && (bodyObj.currentFile || bodyObj.current_file)) || '',
          targetCategory: (bodyObj && (bodyObj.targetCategory || bodyObj.target_category)) || 'General',
          included: Boolean(bodyObj && bodyObj.included)
        }
      };
    }

    // Fotos de propiedad
    const photosSyncMatch = url.match(/^\/api\/property\/([^/]+)\/sync-photos$/);
    if (photosSyncMatch && m === 'POST') {
      return { cmd: 'cmd_sync_property_photos', args: { code: decodeURIComponent(photosSyncMatch[1]) } };
    }
    const photosUploadMatch = url.match(/^\/api\/property\/([^/]+)\/photos$/);
    if (photosUploadMatch && m === 'POST') {
      return { cmd: '__FORM_PHOTOS__', args: { code: decodeURIComponent(photosUploadMatch[1]) } };
    }
    const openPhotosMatch = url.match(/^\/api\/property\/([^/]+)\/open-photos-folder$/);
    if (openPhotosMatch && m === 'POST') {
      return { cmd: 'cmd_open_property_photos_folder', args: { code: decodeURIComponent(openPhotosMatch[1]) } };
    }

    // Gemini refine & valuation strategy
    const geminiMatch = url.match(/^\/api\/gemini\/refine\/([^/]+)$/);
    if (geminiMatch && m === 'POST') {
      return { cmd: '__GEMINI_REFINE__', args: { code: decodeURIComponent(geminiMatch[1]) } };
    }
    const geminiStratMatch = url.match(/^\/api\/gemini\/valuation-strategy\/([^/]+)$/);
    if (geminiStratMatch && m === 'POST') {
      return { cmd: '__GEMINI_VALUATION_STRATEGY__', args: { code: decodeURIComponent(geminiStratMatch[1]) } };
    }

    // Excel exports
    if (url === '/api/export/excel' && m === 'POST') return { cmd: 'cmd_export_excel', args: { kind: 'executive', code: '' } };
    if (url === '/api/export/excel-global' && m === 'POST') return { cmd: 'cmd_export_excel', args: { kind: 'global', code: '' } };
    if (url === '/api/exports/history' && m === 'GET') return { cmd: 'cmd_list_exports', args: {} };

    // Servidor Local LAN (v1.5.1 Sprint 5)
    if (url === '/api/lan/start' && m === 'POST') return { cmd: 'cmd_lan_start', args: { deviceName: (bodyObj && bodyObj.deviceName) || null } };
    if (url === '/api/lan/stop' && m === 'POST') return { cmd: 'cmd_lan_stop', args: {} };
    if (url === '/api/lan/status' && m === 'GET') return { cmd: 'cmd_lan_status', args: {} };
    if (url === '/api/lan/discover' && m === 'POST') return { cmd: 'cmd_lan_discover', args: {} };
    if (url === '/api/lan/push' && m === 'POST') {
      return {
        cmd: 'cmd_lan_push',
        args: {
          targetIp: String((bodyObj && bodyObj.targetIp) || ''),
          targetPort: Number((bodyObj && bodyObj.targetPort) || 0),
          pin: String((bodyObj && bodyObj.pin) || ''),
          senderName: (bodyObj && bodyObj.senderName) || null
        }
      };
    }
    if (url === '/api/lan/accept' && m === 'POST') return { cmd: 'cmd_lan_accept_transfer', args: { transferId: String((bodyObj && bodyObj.transferId) || '') } };
    if (url === '/api/lan/reject' && m === 'POST') return { cmd: 'cmd_lan_reject_transfer', args: { transferId: String((bodyObj && bodyObj.transferId) || '') } };
    // Sincronización P2P automática con Iroh (v1.5.1-nightly.14)
    if (url === '/api/p2p/status' && m === 'GET') return { cmd: 'cmd_p2p_status', args: {} };
    if (url === '/api/p2p/ticket' && m === 'POST') return { cmd: 'cmd_p2p_create_ticket', args: { deviceName: (bodyObj && bodyObj.deviceName) || null } };
    if (url === '/api/p2p/pair' && m === 'POST') return { cmd: 'cmd_p2p_pair_ticket', args: { ticket: String((bodyObj && bodyObj.ticket) || '') } };
    if (url === '/api/p2p/sync-now' && m === 'POST') return { cmd: 'cmd_p2p_sync_now', args: {} };
    if (url === '/api/p2p/unpair' && m === 'POST') return { cmd: 'cmd_p2p_unpair', args: { endpointId: String((bodyObj && bodyObj.endpointId) || '') } };
    if (url === '/api/p2p/auto-sync' && m === 'POST') return { cmd: 'cmd_p2p_set_auto_sync', args: { enabled: Boolean(bodyObj && bodyObj.enabled) } };
    if (url === '/api/export/excel-calendar' && m === 'POST') return { cmd: 'cmd_export_excel', args: { kind: 'calendar', code: '' } };
    if (url === '/api/export/excel-clients' && m === 'POST') return { cmd: 'cmd_export_excel', args: { kind: 'clients', code: '' } };
    if (url === '/api/export/excel-inquiries' && m === 'POST') return { cmd: 'cmd_export_excel', args: { kind: 'inquiries', code: '' } };
    if (url === '/api/export/excel-agenda' && m === 'POST') return { cmd: 'cmd_export_excel', args: { kind: 'agenda', code: '' } };
    if (url === '/api/export/excel-sold' && m === 'POST') return { cmd: 'cmd_export_excel', args: { kind: 'sold', code: '' } };

    const clientExcelMatch = url.match(/^\/api\/export\/client-excel\/(.+)$/);
    if (clientExcelMatch && m === 'POST') {
      return { cmd: 'cmd_export_excel', args: { kind: 'client', code: decodeURIComponent(clientExcelMatch[1]) } };
    }
    const pdfCommercialMatch = url.match(/^\/api\/export\/pdf-commercial\/(.+)$/);
    if (pdfCommercialMatch && m === 'POST') {
      return {
        cmd: 'cmd_export_pdf',
        args: {
          kind: 'commercial',
          code: decodeURIComponent(pdfCommercialMatch[1]),
          includeBroker: typeof (bodyObj && bodyObj.includeBroker) === 'boolean' ? bodyObj.includeBroker : null,
          theme: readActivePdfTheme(),
          mapImageBase64: (bodyObj && typeof bodyObj.mapImageBase64 === 'string' && bodyObj.mapImageBase64.trim()) ? bodyObj.mapImageBase64.trim() : null
        }
      };
    }
    const pdfExposureMatch = url.match(/^\/api\/export\/pdf-exposure\/(.+)$/);
    if (pdfExposureMatch && m === 'POST') {
      return {
        cmd: 'cmd_export_pdf',
        args: {
          kind: 'exposure',
          code: decodeURIComponent(pdfExposureMatch[1]),
          includeBroker: null,
          theme: readActivePdfTheme(),
          mapImageBase64: null
        }
      };
    }

    // Scraper WebView nativo aislado (Sprint B · T-05/T-06)
    if (url === '/api/scraper/start' && m === 'POST') {
      return {
        cmd: 'cmd_scraper_start_queue',
        args: { urls: Array.isArray(bodyObj && bodyObj.urls) ? bodyObj.urls : [] }
      };
    }
    if (url === '/api/scraper/status' && m === 'GET') {
      return { cmd: 'cmd_scraper_status', args: {} };
    }
    if (url === '/api/scraper/close' && m === 'POST') {
      return { cmd: 'cmd_scraper_close', args: {} };
    }

    // Ventana secundaria persistente para CRMs externos (v1.6.1-nightly.1)
    if (url === '/api/external-crm/open' && m === 'POST') {
      return {
        cmd: 'cmd_open_external_crm',
        args: {
          url: String((bodyObj && bodyObj.url) || '').trim(),
          title: (bodyObj && bodyObj.title) ? String(bodyObj.title).trim() : null
        }
      };
    }
    if (url === '/api/external-crm/close' && m === 'POST') {
      return { cmd: 'cmd_close_external_crm', args: {} };
    }

    // Asistente Human-in-the-Loop para Facebook Marketplace (v1.6.1-nightly.3)
    if (url === '/api/fb-marketplace/open' && m === 'POST') {
      return {
        cmd: 'cmd_open_fb_marketplace',
        args: {
          url: (bodyObj && bodyObj.url) ? String(bodyObj.url).trim() : null,
          payload: (bodyObj && bodyObj.payload) ? bodyObj.payload : null
        }
      };
    }
    if (url === '/api/fb-marketplace/close' && m === 'POST') {
      return { cmd: 'cmd_close_fb_marketplace', args: {} };
    }

    // Selector de Perfiles, Separación Config/Datos y Cifrado (v1.7.0)
    if (url === '/api/profiles/list' && m === 'GET') {
      return { cmd: 'cmd_profiles_list', args: {} };
    }
    if (url === '/api/profiles/create' && m === 'POST') {
      return {
        cmd: 'cmd_profiles_create',
        args: {
          name: String((bodyObj && bodyObj.name) || '').trim(),
          color: (bodyObj && bodyObj.color) ? String(bodyObj.color) : null,
          icon: (bodyObj && bodyObj.icon) ? String(bodyObj.icon) : null,
          password: (bodyObj && bodyObj.password) ? String(bodyObj.password) : null,
          agencyOverride: (bodyObj && bodyObj.agency_override) ? String(bodyObj.agency_override) : null,
          credentialOverride: (bodyObj && bodyObj.credential_override) ? String(bodyObj.credential_override) : null
        }
      };
    }
    if (url === '/api/profiles/select' && m === 'POST') {
      return {
        cmd: 'cmd_profiles_select',
        args: {
          profileId: String((bodyObj && bodyObj.profile_id) || '').trim(),
          password: (bodyObj && bodyObj.password) ? String(bodyObj.password) : null
        }
      };
    }
    if (url === '/api/profiles/lock' && m === 'POST') {
      return { cmd: 'cmd_profiles_lock', args: {} };
    }
    if (url === '/api/profiles/update' && m === 'POST') {
      return {
        cmd: 'cmd_profiles_update_meta',
        args: {
          profileId: String((bodyObj && bodyObj.profile_id) || '').trim(),
          name: (bodyObj && bodyObj.name != null) ? String(bodyObj.name) : null,
          color: (bodyObj && bodyObj.color != null) ? String(bodyObj.color) : null,
          icon: (bodyObj && bodyObj.icon != null) ? String(bodyObj.icon) : null,
          agencyOverride: (bodyObj && bodyObj.agency_override != null) ? String(bodyObj.agency_override) : null,
          credentialOverride: (bodyObj && bodyObj.credential_override != null) ? String(bodyObj.credential_override) : null,
          autoLockMinutes: (bodyObj && bodyObj.auto_lock_minutes != null) ? Number(bodyObj.auto_lock_minutes) : null
        }
      };
    }
    if (url === '/api/profiles/password' && m === 'POST') {
      return {
        cmd: 'cmd_profiles_set_password',
        args: {
          profileId: String((bodyObj && bodyObj.profile_id) || '').trim(),
          currentPassword: (bodyObj && bodyObj.current_password) ? String(bodyObj.current_password) : null,
          newPassword: (bodyObj && bodyObj.new_password) ? String(bodyObj.new_password) : null
        }
      };
    }
    if (url === '/api/profiles/delete' && m === 'POST') {
      return {
        cmd: 'cmd_profiles_delete',
        args: {
          profileId: String((bodyObj && bodyObj.profile_id) || '').trim(),
          confirmName: String((bodyObj && bodyObj.confirm_name) || '').trim()
        }
      };
    }
    if (url === '/api/profiles/backups' && m === 'GET') {
      return { cmd: 'cmd_profiles_backup_history', args: {} };
    }

    // Búsqueda instantánea SQLite FTS5 por perfil (SPEC_01 v1.6.2)
    if (url === '/api/search/fts' && m === 'POST') {
      return {
        cmd: 'cmd_search_fts',
        args: {
          query: String((bodyObj && bodyObj.query) || '').trim(),
          scope: (bodyObj && bodyObj.scope) ? String(bodyObj.scope).trim() : null,
          limit: (bodyObj && bodyObj.limit != null) ? Number(bodyObj.limit) : 24
        }
      };
    }

    return null;
  }

  function cssColorToHex(raw, fallback) {
    const s = String(raw || '').trim();
    if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toUpperCase();
    if (/^#[0-9a-fA-F]{3}$/.test(s)) {
      return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toUpperCase();
    }
    const m = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (m) {
      const hex = [m[1], m[2], m[3]]
        .map(v => Math.max(0, Math.min(255, Number(v) || 0)).toString(16).padStart(2, '0'))
        .join('');
      return '#' + hex.toUpperCase();
    }
    return fallback;
  }

  function readActivePdfTheme() {
    try {
      if (typeof document === 'undefined' || !document.documentElement) return null;
      const cs = getComputedStyle(document.documentElement);
      const primary = cssColorToHex(cs.getPropertyValue('--bg-surface') || cs.getPropertyValue('--bg-base'), '#1C1C1E');
      const accent = cssColorToHex(cs.getPropertyValue('--accent-blue'), '#0A84FF');
      const secondary = cssColorToHex(cs.getPropertyValue('--accent-green'), '#248A3D');
      return {
        primary_hex: primary,
        accent_hex: accent,
        secondary_hex: secondary,
        danger_hex: '#E5484D',
        surface_hex: '#F5F6FA',
        text_hex: '#1B1D24',
        muted_hex: '#636875'
      };
    } catch (_) {
      return null;
    }
  }

  function hasAndroidNativeBridge() {
    return typeof window !== 'undefined'
      && window.HadronAndroidBridge
      && typeof window.HadronAndroidBridge.openFile === 'function';
  }

  function openAndroidNativeFile(path, mime, mode, title) {
    if (!hasAndroidNativeBridge() || !path) return { ok: false, reason: 'no_bridge' };
    try {
      const raw = mode === 'share' && typeof window.HadronAndroidBridge.shareFile === 'function'
        ? window.HadronAndroidBridge.shareFile(String(path), String(mime || '*/*'), String(title || 'Compartir archivo'))
        : window.HadronAndroidBridge.openFile(String(path), String(mime || '*/*'));
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return { ok: Boolean(parsed && parsed.status === 'ok'), result: parsed };
    } catch (err) {
      return { ok: false, reason: String(err && err.message ? err.message : err) };
    }
  }

  function promptBackupPasswordInApp(filename) {
    return new Promise((resolve) => {
      if (typeof document === 'undefined' || !document.body) {
        resolve(window.prompt('Este respaldo .ZIP está cifrado. Ingresá la contraseña:') || '');
        return;
      }
      const prev = document.getElementById('hadronBackupPwdModal');
      if (prev) prev.remove();
      const overlay = document.createElement('div');
      overlay.id = 'hadronBackupPwdModal';
      overlay.style.cssText = 'position:fixed;inset:0;background:rgba(10,12,18,0.82);backdrop-filter:blur(8px);z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:18px;';
      const safeName = String(filename || 'respaldo.zip').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      overlay.innerHTML = `
        <form id="hadronBackupPwdForm" style="background:var(--bg-surface,#1c1c1e);color:var(--text-primary,#f5f5f7);max-width:380px;width:100%;border-radius:18px;padding:20px;border:1px solid var(--border-hairline,rgba(255,255,255,0.14));box-shadow:0 24px 60px rgba(0,0,0,0.55);font-family:var(--font-ui,system-ui,sans-serif);">
          <div style="font-size:10.5px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:var(--accent-blue,#0a84ff);margin-bottom:4px;">Respaldo Cifrado</div>
          <h3 style="margin:0 0 6px 0;font-size:15px;font-weight:700;">Ingresá la contraseña</h3>
          <p style="margin:0 0 12px 0;font-size:12px;color:var(--text-secondary,#98989d);word-break:break-all;">${safeName}</p>
          <div style="display:flex;gap:6px;align-items:center;margin-bottom:14px;">
            <input id="hadronBackupPwdField" type="password" autocomplete="current-password" placeholder="Contraseña del .ZIP" class="cu-input" style="flex:1;padding:8px 10px;font-size:12.5px;" />
            <button id="hadronBackupPwdToggle" type="button" class="cu-btn-secondary" style="padding:8px 10px;font-size:11px;">Ver</button>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:8px;">
            <button id="hadronBackupPwdCancel" type="button" class="cu-btn-secondary" style="padding:7px 12px;font-size:12px;">Cancelar</button>
            <button type="submit" class="cu-btn-primary" style="padding:7px 14px;font-size:12px;font-weight:600;">Descifrar</button>
          </div>
        </form>
      `;
      document.body.appendChild(overlay);
      const input = overlay.querySelector('#hadronBackupPwdField');
      const toggle = overlay.querySelector('#hadronBackupPwdToggle');
      const form = overlay.querySelector('#hadronBackupPwdForm');
      const cancel = overlay.querySelector('#hadronBackupPwdCancel');
      const finish = (val) => {
        document.removeEventListener('keydown', onKey);
        overlay.remove();
        resolve(val || '');
      };
      const onKey = (ev) => { if (ev.key === 'Escape') finish(''); };
      document.addEventListener('keydown', onKey);
      toggle.addEventListener('click', () => {
        const isPwd = input.type === 'password';
        input.type = isPwd ? 'text' : 'password';
        toggle.textContent = isPwd ? 'Ocultar' : 'Ver';
        input.focus();
      });
      cancel.addEventListener('click', () => finish(''));
      overlay.addEventListener('click', (ev) => { if (ev.target === overlay) finish(''); });
      form.addEventListener('submit', (ev) => { ev.preventDefault(); finish(input.value || ''); });
      setTimeout(() => { try { input.focus(); } catch (_) {} }, 40);
    });
  }

  if (typeof window !== 'undefined') {
    window.HadronNativeFiles = {
      hasAndroidBridge: hasAndroidNativeBridge,
      openFile: (path, mime, title) => openAndroidNativeFile(path, mime, 'view', title),
      shareFile: (path, mime, title) => openAndroidNativeFile(path, mime, 'share', title)
    };
    window.HadronPromptBackupPassword = promptBackupPasswordInApp;
  }

  if (typeof window !== 'undefined' && typeof window.fetch === 'function') {
    const nativeFetch = window.fetch.bind(window);
    window.fetch = async function (input, init) {
      const urlStr = typeof input === 'string' ? input : (input && input.url ? input.url : '');
      if (detectRuntime() === 'tauri' && urlStr.startsWith('/api/')) {
        const method = (init && init.method) || 'GET';
        let bodyObj = {};
        if (init && typeof init.body === 'string') {
          try { bodyObj = JSON.parse(init.body); } catch (_) {}
        }
        const route = resolveTauriRoute(method, urlStr, bodyObj);
        if (route) {
          try {
            if (route.cmd === 'cmd_dollar_official') {
              return makeJsonResponse(await fetchLiveDollarOfficial(nativeFetch), 200);
            }
            if (route.cmd === '__GEMINI_REFINE__') {
              return makeJsonResponse(await refinePropertyWithGemini(nativeFetch, route.args.code), 200);
            }
            if (route.cmd === '__GEMINI_VALUATION_STRATEGY__') {
              return makeJsonResponse(await analyzeValuationStrategyWithGemini(nativeFetch, route.args.code), 200);
            }
            if (route.cmd === '__FORM_PHOTOS__') {
              const files = await formDataToUploadedPayloads(init && init.body);
              const res = await window.__TAURI__.core.invoke('cmd_upload_property_photos', {
                code: route.args.code,
                files
              });
              return makeJsonResponse(res, 200);
            }
            if (route.cmd === '__FORM_INGEST__') {
              const files = await formDataToUploadedPayloads(init && init.body);
              const res = await window.__TAURI__.core.invoke('cmd_ingest_files_bytes', { files });
              return makeJsonResponse(res, 200);
            }

            let res = await window.__TAURI__.core.invoke(route.cmd, route.args);

            if (route.cmd === 'cmd_load_state' && res && res.config) {
              if (res.config.broker_agency !== undefined) {
                try {
                  localStorage.setItem('hadron_pdf_broker_agency', res.config.broker_agency || '');
                  localStorage.setItem('hadron_pdf_broker_credential', res.config.broker_credential || '');
                } catch (_) {}
              }
              if (res.config.needs_workspace_setup && !res.config.is_mobile) {
                window.__HADRON_PENDING_ONBOARDING__ = { cfg: res.config, step: 'welcome' };
                if (window.HadronProfiles && typeof window.HadronProfiles.openOnboarding === 'function') {
                  window.__HADRON_PENDING_ONBOARDING__ = null;
                  window.HadronProfiles.openOnboarding(res.config, 'welcome');
                } else {
                  setTimeout(() => {
                    if (window.__HADRON_PENDING_ONBOARDING__ && window.HadronProfiles && typeof window.HadronProfiles.openOnboarding === 'function') {
                      const pend = window.__HADRON_PENDING_ONBOARDING__;
                      window.__HADRON_PENDING_ONBOARDING__ = null;
                      window.HadronProfiles.openOnboarding(pend.cfg, pend.step);
                    }
                  }, 120);
                }
              } else if (res.config.needs_profile_setup) {
                window.__HADRON_PENDING_ONBOARDING__ = { cfg: res.config, step: 'identity' };
                setTimeout(() => {
                  if (window.HadronProfiles && typeof window.HadronProfiles.openOnboarding === 'function') {
                    window.__HADRON_PENDING_ONBOARDING__ = null;
                    window.HadronProfiles.openOnboarding(res.config, 'identity');
                  } else {
                    showBrokerProfileSetupModal(res.config);
                  }
                }, 150);
              }
            }

            if (route.cmd === 'cmd_backup_export' && res && res.zip_base64) {
              const shareMode = await shareOrDownloadZip(res.filename, res.zip_base64);
              res = Object.assign({}, res, { share_mode: shareMode });
              delete res.zip_base64;
            }

            if (route.cmd === 'cmd_open_path' && res && res.mobile_local_path) {
              const nativeAttempt = openAndroidNativeFile(
                res.mobile_local_path,
                res.mime || '*/*',
                res.action || 'view',
                ''
              );
              res = Object.assign({}, res, { android_native_opened: nativeAttempt.ok });
            }

            if (route.cmd === 'cmd_export_excel' && res && (res.xlsx_base64 || res.path)) {
              const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
              if (hasAndroidNativeBridge() && res.path) {
                await new Promise(r => setTimeout(r, 60));
              }
              const openedNative = hasAndroidNativeBridge() && res.path
                ? openAndroidNativeFile(res.path, mime, 'view', res.filename || 'Excel').ok
                : false;
              if (!openedNative && res.xlsx_base64) {
                try {
                  const bytes = base64ToUint8Array(res.xlsx_base64);
                  const blob = new Blob([bytes], { type: mime });
                  const file = new File([blob], res.filename || 'Exportacion.xlsx', { type: mime });
                  if (navigator.canShare && navigator.canShare({ files: [file] })) {
                    await navigator.share({ title: res.filename || 'Excel', files: [file] });
                  } else {
                    const dlUrl = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = dlUrl;
                    a.download = res.filename || 'Exportacion.xlsx';
                    document.body.appendChild(a);
                    a.click();
                    setTimeout(() => { a.remove(); URL.revokeObjectURL(dlUrl); }, 2500);
                  }
                } catch (_) {}
              }
              if (openedNative) res = Object.assign({}, res, { android_native_opened: true });
              delete res.xlsx_base64;
            }

            if (route.cmd === 'cmd_export_pdf' && res && (res.pdf_base64 || res.path)) {
              const mime = 'application/pdf';
              if (hasAndroidNativeBridge() && res.path) {
                await new Promise(r => setTimeout(r, 60));
              }
              const openedNative = hasAndroidNativeBridge() && res.path
                ? openAndroidNativeFile(res.path, mime, 'view', res.filename || 'Documento PDF').ok
                : false;
              if (!openedNative && res.pdf_base64) {
                try {
                  const bytes = base64ToUint8Array(res.pdf_base64);
                  const blob = new Blob([bytes], { type: mime });
                  const fname = res.filename || 'HADRON.pdf';
                  const file = new File([blob], fname, { type: mime });
                  if (navigator.canShare && navigator.canShare({ files: [file] })) {
                    await navigator.share({ title: fname, files: [file] });
                  } else {
                    const dlUrl = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = dlUrl;
                    a.download = fname;
                    document.body.appendChild(a);
                    a.click();
                    setTimeout(() => { a.remove(); URL.revokeObjectURL(dlUrl); }, 2500);
                  }
                } catch (_) {}
              }
              if (openedNative) {
                res = Object.assign({}, res, { android_native_opened: true });
              }
              delete res.pdf_base64;
            }

            if (
              ['cmd_backup_restore', 'cmd_backup_restore_selective', 'cmd_backup_restore_bytes', 'cmd_backup_restore_selective_bytes'].includes(route.cmd) &&
              res && res.status === 'password_required'
            ) {
              const enteredPass = await promptBackupPasswordInApp(res.filename || 'respaldo.zip');
              if (!enteredPass) return makeJsonResponse({ status: 'cancelled' }, 200);
              const retryArgs = Object.assign({}, route.args, { password: enteredPass });
              if (res.zip_path) retryArgs.zipPath = res.zip_path;
              res = await window.__TAURI__.core.invoke(route.cmd, retryArgs);
            }

            if (route.cmd === 'cmd_backup_restore' && res && res.status === 'use_file_picker') {
              const restored = await pickZipAndRestoreViaBytes();
              return makeJsonResponse(restored, restored && restored.detail ? 400 : 200);
            }
            if (route.cmd === 'cmd_sync_preview_zip' && res && res.status === 'use_file_picker') {
              const files = await pickFilesViaInput('.zip,application/zip', false);
              if (!files.length) return makeJsonResponse({ status: 'cancelled' }, 200);
              const buf = await files[0].arrayBuffer();
              const b64 = arrayBufferToBase64(buf);
              const prev = await window.__TAURI__.core.invoke('cmd_sync_preview_bytes', {
                filename: files[0].name || 'sync_package.zip',
                zipBase64: b64
              });
              const mergedPrev = Object.assign({}, prev, { _mobile_zip_base64: b64, _mobile_filename: files[0].name || 'sync_package.zip' });
              return makeJsonResponse(mergedPrev, mergedPrev && mergedPrev.detail ? 400 : 200);
            }
            if (route.cmd === 'cmd_backup_restore_selective' && res && res.status === 'use_file_picker') {
              const restored = await pickZipAndRestoreSelectiveViaBytes(route.args.modules, route.args.mode);
              return makeJsonResponse(restored, restored && restored.detail ? 400 : 200);
            }

            if (
              ['cmd_ingest_pick_folder', 'cmd_ingest_pick_files', 'cmd_ingest_pick_zip'].includes(route.cmd) &&
              res &&
              res.status === 'use_file_picker'
            ) {
              const ingested = await pickFilesAndIngestViaBytes(res.accept);
              return makeJsonResponse(ingested, ingested && ingested.detail ? 400 : 200);
            }

            return makeJsonResponse(res, 200);
          } catch (err) {
            logContractAudit(route.cmd.toUpperCase(), 'Ejecución exitosa', String(err || 'Error interno'), 'ERROR');
            return makeJsonResponse({ detail: String(err || 'Error interno Rust') }, 400);
          }
        }
        return makeJsonResponse({ detail: `Ruta no implementada en Tauri: ${urlStr}` }, 501);
      }
      return nativeFetch(input, init);
    };
  }

  // Interceptar clic en #btnOpenWeb para abrir en navegador del sistema con dominio base si prop.url está vacío
  function wireExternalWebLink() {
    if (detectRuntime() !== 'tauri') return;
    document.addEventListener('click', async (e) => {
      const a = e.target && e.target.closest ? e.target.closest('#btnOpenWeb') : null;
      if (!a) return;
      e.preventDefault();
      e.stopPropagation();
      let href = (a.dataset.extUrl || a.getAttribute('href') || '').trim();
      if (!href || href === '#') {
        const base = (document.getElementById('cfgBaseUrl')?.value || '').trim();
        const code = (document.getElementById('inspCode')?.textContent || '').trim();
        if (base) {
          const cleanBase = base.endsWith('/') ? base : base + '/';
          href = code ? `${cleanBase}?s=${encodeURIComponent(code)}` : cleanBase;
        }
      }
      if (href && href !== '#') {
        try {
          await window.__TAURI__.core.invoke('cmd_open_url', { url: href });
        } catch (_) {}
      }
    }, true);
  }

  function startMeteredNetworkMonitor() {
    if (detectRuntime() !== 'tauri') return;
    let lastMetered = null;
    const report = () => {
      try {
        let metered = false;
        if (window.HadronAndroidBridge && typeof window.HadronAndroidBridge.isMeteredNetwork === 'function') {
          metered = Boolean(window.HadronAndroidBridge.isMeteredNetwork());
        } else if (navigator.connection) {
          const t = String(navigator.connection.type || '').toLowerCase();
          metered = t === 'cellular' || Boolean(navigator.connection.saveData);
        }
        if (metered !== lastMetered) {
          lastMetered = metered;
          window.__TAURI__.core.invoke('cmd_p2p_set_metered', { metered }).catch(() => {});
        }
      } catch (_) {}
    };
    report();
    window.addEventListener('online', report);
    if (navigator.connection && typeof navigator.connection.addEventListener === 'function') {
      navigator.connection.addEventListener('change', report);
    }
    setInterval(report, 30000);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => {
        startPhotoObserver();
        wireExternalWebLink();
        startMeteredNetworkMonitor();
      });
    } else {
      startPhotoObserver();
      wireExternalWebLink();
      startMeteredNetworkMonitor();
    }
  }

  function clearPhotoCache(folderName) {
    if (!folderName) {
      photoDataUrlCache.clear();
      return;
    }
    const prefix = `${folderName}::`;
    for (const k of Array.from(photoDataUrlCache.keys())) {
      if (k.startsWith(prefix)) photoDataUrlCache.delete(k);
    }
  }

  window.HadronApi = {
    detectRuntime,
    resolveTauriRoute,
    resolvePhotoDataUrl,
    clearPhotoCache,
    logContractAudit,
    isDesktopNative: () => {
      const rt = detectRuntime();
      return rt === 'tauri' || rt === 'pywebview';
    }
  };
})();
