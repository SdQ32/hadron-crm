/**
 * static/js/hadron_v8_shared_pdf.js
 * HADRON v0.8.0 — Generador de PDF Compartido multipágina para colegas de Rosario (Ley 13.154 Santa Fe / COCIR):
 * - Diferenciado del PDF Exposición de Seguimiento (que es interno para el propietario).
 * - Excluye por completo: código interno (RAIZ-xxxx), propietario, documentación/papeles y seguimiento.
 * - Página 1: Dirección + Precio destacados, 1 foto principal limpia, ficha técnica veraz y descripción comercial.
 * - Página 2+: Encabezado compacto repitiendo Dirección + Precio, resumen acotado y collage ordenado de fotos (6 por pág.).
 * - Pie normativo configurable por el usuario desde Opciones o asistente inicial.
 */
(function () {
  'use strict';

  const DEFAULT_BROKER_AGENCY = '';
  const DEFAULT_BROKER_CREDENTIAL = '';

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatSharedPrice(prop) {
    let usd = 0, ars = 0;
    if (window.HadronV5 && typeof window.HadronV5.resolveEffectivePrice === 'function') {
      const eff = window.HadronV5.resolveEffectivePrice(prop);
      usd = eff.usd || 0;
      ars = eff.ars || 0;
    } else {
      usd = Number(prop.priceUsd || 0) || 0;
      ars = Number(prop.priceArs || 0) || 0;
    }
    const parts = [];
    if (usd > 0) parts.push('U$D ' + usd.toLocaleString('es-AR'));
    if (ars > 0) parts.push('$ ' + ars.toLocaleString('es-AR'));
    if (parts.length) return parts.join('  ·  ');
    return String(prop.price || 'Consultar').trim() || 'Consultar';
  }

  function extractSpecs(prop) {
    const specs = [];
    const add = (label, val) => {
      const v = String(val || '').trim();
      if (v && v !== '—' && v !== '-') specs.push({ label, value: v });
    };
    add('Tipología', prop.propertyType || prop.type || '');
    add('Operación', prop.operationType || '');
    add('Ubicación / Zona', prop.location || '');
    if (prop.aptCredit) add('Apto Crédito', 'Sí — Apto crédito hipotecario');
    if (prop.acceptsSwap) add('Acepta Permuta', 'Sí — Evalúa permuta');
    if (prop.expenses && String(prop.expenses).trim()) add('Expensas', prop.expenses);

    // Parse key:value pairs or bullet lines from features & services
    const rawFeat = String(prop.features || '').trim();
    if (rawFeat) {
      rawFeat.split(/\r?\n|·|\|/).forEach(line => {
        const clean = line.replace(/^[\s•\-\*]+/, '').trim();
        if (!clean) return;
        const m = clean.match(/^([^:]{2,32}):\s*(.+)$/);
        if (m) {
          const k = m[1].trim();
          // Exclude any internal code or owner leaked into features
          if (/c[oó]digo|raiz|propietario|due[ñn]o|escritura|papeles|comisi[oó]n/i.test(k)) return;
          add(k, m[2].trim());
        } else if (clean.length <= 60 && !/raiz-|cod-/i.test(clean)) {
          add('Característica', clean);
        }
      });
    }

    const rawServ = String(prop.services || '').trim();
    if (rawServ) {
      add('Servicios', rawServ.replace(/\r?\n/g, ' · '));
    }

    return specs;
  }

  function sanitizeCommercialText(text) {
    if (!text) return '';
    return String(text)
      .replace(/\b(?:RAIZ|COD)[-\s]?\d{3,6}\b/gi, '')
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function estimateVisualLines(text, charsPerLine) {
    if (!text) return 0;
    const cpl = Math.max(40, charsPerLine || 86);
    let lines = 0;
    for (const rawLine of String(text).split('\n')) {
      const len = rawLine.trim().length;
      lines += len === 0 ? 0.65 : Math.max(1, Math.ceil(len / cpl));
    }
    return lines;
  }

  function splitByVisualLines(text, maxLines, charsPerLine) {
    const clean = String(text || '').trim();
    if (!clean) return { head: '', tail: '' };
    const totalLines = estimateVisualLines(clean, charsPerLine);
    if (totalLines <= maxLines) return { head: clean, tail: '' };

    const paragraphs = clean.split('\n');
    const headParts = [];
    let used = 0;
    let idx = 0;
    for (; idx < paragraphs.length; idx++) {
      const p = paragraphs[idx];
      const pLines = p.trim().length === 0 ? 0.65 : Math.max(1, Math.ceil(p.trim().length / charsPerLine));
      if (used + pLines <= maxLines) {
        headParts.push(p);
        used += pLines;
      } else {
        // Si todavía queda espacio razonable en el bloque, partir el párrafo por oración o espacio
        const remLines = maxLines - used;
        if (remLines >= 2 && p.trim().length > 80) {
          const maxChars = Math.floor(remLines * charsPerLine);
          let cut = p.lastIndexOf('. ', maxChars);
          if (cut < maxChars * 0.5) cut = p.lastIndexOf(' ', maxChars);
          if (cut >= 60) {
            headParts.push(p.slice(0, cut + 1).trim());
            const restOfP = p.slice(cut + 1).trim();
            const tailParts = restOfP ? [restOfP, ...paragraphs.slice(idx + 1)] : paragraphs.slice(idx + 1);
            return { head: headParts.join('\n').trim(), tail: tailParts.join('\n').trim() };
          }
        }
        break;
      }
    }
    if (!headParts.length) {
      const fallbackChars = Math.max(260, Math.floor(maxLines * charsPerLine));
      let cut = clean.lastIndexOf('. ', fallbackChars);
      if (cut < fallbackChars * 0.5) cut = clean.lastIndexOf(' ', fallbackChars);
      if (cut < 120) cut = fallbackChars;
      return { head: clean.slice(0, cut + 1).trim(), tail: clean.slice(cut + 1).trim() };
    }
    return { head: headParts.join('\n').trim(), tail: paragraphs.slice(idx).join('\n').trim() };
  }

  function getCleanPhotos(prop) {
    const photos = Array.isArray(prop.photos) ? prop.photos : [];
    const included = photos.filter(ph => ph && ph.included && ph.file);
    if (!included.length) return [];

    // Filter out institutional plaques / flyers
    const isInst = (ph) => !!(
      ph.isInstitutional ||
      /(institucional|inmobiliaria|brochure|membrete|flyer|banner|logo)/i.test(String(ph.name || ''))
    );
    const clean = included.filter(ph => !isInst(ph));
    const pool = clean.length ? clean : included;

    // Place cover photo first if HadronV66 is available
    let cover = null;
    if (window.HadronV66 && typeof window.HadronV66.getBestCoverPhoto === 'function') {
      cover = window.HadronV66.getBestCoverPhoto(prop);
    }
    if (cover) {
      const rest = pool.filter(ph => ph.file !== cover.file);
      return [cover, ...rest];
    }
    return pool;
  }

  function getBrokerSettings() {
    const cfg = (window.HadronApp && window.HadronApp.state && window.HadronApp.state.config) || {};
    const include = localStorage.getItem('hadron_pdf_include_broker');
    const agency = localStorage.getItem('hadron_pdf_broker_agency') || cfg.broker_agency || DEFAULT_BROKER_AGENCY;
    const cred = localStorage.getItem('hadron_pdf_broker_credential') || cfg.broker_credential || DEFAULT_BROKER_CREDENTIAL;
    const incBool = include !== null ? (include === 'true') : (typeof cfg.pdf_include_broker === 'boolean' ? cfg.pdf_include_broker : true);
    return {
      includeBroker: incBool,
      brokerAgency: String(agency || '').trim() || DEFAULT_BROKER_AGENCY,
      brokerCredential: String(cred || '').trim() || DEFAULT_BROKER_CREDENTIAL
    };
  }

  function buildSharedPdfHtml(prop, opts) {
    const cfg = Object.assign(getBrokerSettings(), opts || {});
    const address = String(prop.address || 'Propiedad').trim();
    const location = String(prop.location || '').trim();
    const priceTxt = formatSharedPrice(prop);
    const propType = String(prop.propertyType || prop.type || 'Inmueble').trim();
    const opType = String(prop.operationType || '').trim();
    const typePill = opType ? `${propType} · ${opType}` : propType;

    const specs = extractSpecs(prop);
    // Priorizar descripción comercial depurada con Gemini (postText) cuando exista
    const rawPreferredDesc = String(prop.postText || '').trim() || String(prop.description || '').trim();
    const desc = sanitizeCommercialText(rawPreferredDesc);
    const hasMap = Boolean(opts && opts.staticMapDataUrl);
    // Opción A (v1.3.5): Flujo dinámico adaptativo según cantidad real de specs, mapa y líneas visuales
    const shownSpecsCount = Math.min(specs.length, 12);
    const specRows = Math.ceil(shownSpecsCount / 3);
    const extraSpecLines = Math.max(0, 4 - specRows) * 2.2;
    const baseLinesP1 = (hasMap ? 10.5 : 18.5) + extraSpecLines;
    const charsPerLineP1 = 88;
    const totalDescLines = estimateVisualLines(desc, charsPerLineP1);

    let descPage1 = desc;
    let descOverflow = '';
    let descFontPx = '10.6px';
    if (totalDescLines > baseLinesP1) {
      // Si el excedente es pequeño (<= 3 líneas), absorberlo en Página 1 bajando levemente la tipografía para evitar huérfanas
      if (totalDescLines <= baseLinesP1 + 3.2) {
        descPage1 = desc;
        descOverflow = '';
        descFontPx = '9.4px';
      } else {
        const split = splitByVisualLines(desc, baseLinesP1 + 1.0, charsPerLineP1);
        descPage1 = split.head;
        descOverflow = split.tail;
        // Evitar página 2 casi vacía por pocas palabras sobrantes
        if (descOverflow && estimateVisualLines(descOverflow, charsPerLineP1) <= 2.2 && descOverflow.length <= 160) {
          descPage1 = desc;
          descOverflow = '';
          descFontPx = '9.3px';
        } else {
          descFontPx = estimateVisualLines(descPage1, charsPerLineP1) > baseLinesP1 - 1 ? '9.7px' : '10.2px';
        }
      }
    } else if (totalDescLines > baseLinesP1 * 0.72) {
      descFontPx = '10.1px';
    }
    const photos = getCleanPhotos(prop);
    const folder = prop.folderName || '';
    const photoUrl = (ph) => folder
      ? `/api/photo/${encodeURIComponent(folder)}/${encodeURIComponent(ph.file)}`
      : '';

    const heroPhoto = photos[0] || null;
    const galleryPhotos = photos.slice(1);
    // Split gallery into pages of up to 6 photos each (2 columns x 3 rows)
    const galleryPages = [];
    for (let i = 0; i < galleryPhotos.length; i += 6) {
      galleryPages.push(galleryPhotos.slice(i, i + 6));
    }
    // Always generate at least page 2 if there is at least 1 photo (or show hero if only 1 photo)
    if (!galleryPages.length && heroPhoto) {
      galleryPages.push([heroPhoto]);
    }

    // Si la descripción excede la página 1, generar página(s) dedicadas de texto sin recortes
    const descOverflowPages = [];
    if (descOverflow) {
      let rem = descOverflow;
      const chunkMax = 2100;
      while (rem.length > chunkMax) {
        let cut = rem.lastIndexOf('\n', chunkMax);
        if (cut < chunkMax * 0.5) cut = rem.lastIndexOf('. ', chunkMax);
        if (cut < chunkMax * 0.5) cut = rem.lastIndexOf(' ', chunkMax);
        if (cut < 200) cut = chunkMax;
        descOverflowPages.push(rem.slice(0, cut + 1).trim());
        rem = rem.slice(cut + 1).trim();
      }
      if (rem) descOverflowPages.push(rem);
    }
    const totalPages = 1 + descOverflowPages.length + galleryPages.length;
    const compactSpecs = specs.slice(0, 6);

    const footerHtml = (pageNum) => `
      <footer class="pdf-footer">
        <div class="footer-left">
          ${cfg.includeBroker
            ? `<div class="broker-agency">${escHtml(cfg.brokerAgency)}</div><div class="broker-cred">${escHtml(cfg.brokerCredential)}</div>`
            : `<div class="broker-agency">Ficha Comercial Compartida</div>`}
          <div class="legal-note">Información comercial veraz (Ley Prov. 13.154). Las medidas, superficies y expensas son aproximadas y sujetas a verificación documental y disponibilidad.</div>
        </div>
        <div class="footer-page">Página ${pageNum} de ${totalPages}</div>
      </footer>`;

    const page1Html = `
      <section class="pdf-page">
        <header class="p1-header">
          <div class="p1-title-wrap">
            <div class="type-pill">${escHtml(typePill)}</div>
            <h1 class="prop-address">${escHtml(address)}</h1>
            ${location ? `<div class="prop-location">${escHtml(location)}</div>` : ''}
          </div>
          <div class="price-box">
            <div class="price-label">Valor</div>
            <div class="price-value">${escHtml(priceTxt)}</div>
          </div>
        </header>

        ${heroPhoto
          ? `<div class="hero-wrap"><img src="${photoUrl(heroPhoto)}" alt="Foto principal" class="hero-img" /></div>`
          : `<div class="hero-empty">Sin fotografía principal cargada</div>`}

        <div class="section-title">Características y Especificaciones</div>
        <div class="specs-grid">
          ${specs.slice(0, 12).map(s => `
            <div class="spec-item">
              <div class="spec-label">${escHtml(s.label)}</div>
              <div class="spec-value">${escHtml(s.value)}</div>
            </div>`).join('')}
        </div>

        ${hasMap ? `<div class="section-title">Ubicación en Mapa</div><div class="map-wrap"><img src="${opts.staticMapDataUrl}" alt="Mapa de ubicación" class="map-img" /></div>` : ''}
        ${descPage1 ? `
          <div class="section-title">Descripción de la Propiedad</div>
          <div class="desc-box" style="font-size:${descFontPx};">${escHtml(descPage1).replace(/\n/g, '<br/>')}${descOverflow ? '<div class="desc-cont-note">Continúa en la página siguiente →</div>' : ''}</div>` : ''}

        ${footerHtml(1)}
      </section>`;

    const descPagesHtml = descOverflowPages.map((chunkText, idx) => {
      const pageNum = idx + 2;
      return `
        <section class="pdf-page">
          <header class="p2-header">
            <div class="p2-addr-wrap">
              <div class="p2-kicker">Descripción Completa · ${escHtml(typePill)}</div>
              <div class="p2-address">${escHtml(address)}${location ? ` · ${escHtml(location)}` : ''}</div>
            </div>
            <div class="p2-price">${escHtml(priceTxt)}</div>
          </header>
          <div class="section-title" style="margin-top:0;">Descripción (continuación)</div>
          <div class="desc-box-cont">${escHtml(chunkText).replace(/\n/g, '<br/>')}</div>
          ${footerHtml(pageNum)}
        </section>`;
    }).join('');

    const galleryPagesHtml = descPagesHtml + galleryPages.map((chunk, idx) => {
      const pageNum = idx + 2 + descOverflowPages.length;
      const gridCols = chunk.length === 1 ? 'grid-1' : (chunk.length <= 4 ? 'grid-2x2' : 'grid-2x3');
      return `
        <section class="pdf-page">
          <header class="p2-header">
            <div class="p2-addr-wrap">
              <div class="p2-kicker">Galería Fotográfica · ${escHtml(typePill)}</div>
              <div class="p2-address">${escHtml(address)}${location ? ` · ${escHtml(location)}` : ''}</div>
            </div>
            <div class="p2-price">${escHtml(priceTxt)}</div>
          </header>
          <div class="compact-strip">
            ${compactSpecs.map(s => `
              <div class="compact-pill">
                <span class="cp-k">${escHtml(s.label)}:</span>
                <span class="cp-v">${escHtml(s.value)}</span>
              </div>`).join('')}
          </div>

          <div class="collage ${gridCols}">
            ${chunk.map((ph, j) => `
              <div class="collage-card">
                <img src="${photoUrl(ph)}" alt="Foto ${j + 1}" />
              </div>`).join('')}
          </div>

          ${footerHtml(pageNum)}
        </section>`;
    }).join('');

    return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>${escHtml(address)}</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: #1c1c1e;
      background: #e5e5ea;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .toolbar {
      position: sticky; top: 0; z-index: 20;
      background: #1c1c1e; color: #f5f5f7;
      padding: 10px 18px; display: flex; align-items: center; justify-content: space-between;
      font-size: 12px; border-bottom: 1px solid rgba(255,255,255,0.12);
    }
    .toolbar button {
      background: #0a84ff; color: #fff; border: none; border-radius: 8px;
      padding: 7px 14px; font-weight: 600; font-size: 12px; cursor: pointer;
    }
    .toolbar button:hover { background: #0071e3; }
    .pdf-page {
      width: 210mm; height: 296mm; max-height: 296mm;
      overflow: hidden;
      margin: 14px auto; padding: 11mm 12mm;
      background: #ffffff;
      box-shadow: 0 8px 28px rgba(0,0,0,0.14);
      display: flex; flex-direction: column;
      page-break-after: always;
      break-after: page;
    }
    .pdf-page:last-child { page-break-after: auto; }
    .p1-header {
      display: flex; justify-content: space-between; align-items: flex-start; gap: 14px;
      border-bottom: 2px solid #1c1c1e; padding-bottom: 10px; margin-bottom: 12px;
    }
    .type-pill {
      display: inline-block; font-size: 10px; font-weight: 700; text-transform: uppercase;
      letter-spacing: 0.06em; color: #0a84ff; background: #eaf4ff;
      padding: 3px 8px; border-radius: 999px; margin-bottom: 5px;
    }
    .prop-address { font-size: 20px; font-weight: 800; color: #111113; line-height: 1.2; }
    .prop-location { font-size: 12px; color: #636366; margin-top: 2px; }
    .price-box {
      background: #1c1c1e; color: #ffffff; border-radius: 10px;
      padding: 8px 14px; text-align: right; flex-shrink: 0;
    }
    .price-label { font-size: 9px; text-transform: uppercase; letter-spacing: 0.08em; color: #aeaeb2; }
    .price-value { font-size: 17px; font-weight: 800; color: #30d158; margin-top: 1px; white-space: nowrap; }
    .hero-wrap {
      width: 100%; height: ${hasMap ? '64mm' : '80mm'}; flex-shrink: 0; border-radius: 10px; overflow: hidden;
      background: #f2f2f7; border: 1px solid #e5e5ea; margin-bottom: 9px;
    }
    .map-wrap {
      width: 100%; height: 34mm; flex-shrink: 0; border-radius: 9px; overflow: hidden;
      border: 1px solid #d1d1d6; margin-bottom: 8px;
    }
    .map-img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .hero-img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .hero-empty {
      width: 100%; height: 55mm; border-radius: 10px; background: #f2f2f7;
      display: flex; align-items: center; justify-content: center;
      color: #8e8e93; font-size: 12px; margin-bottom: 12px;
    }
    .section-title {
      font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em;
      color: #3a3a3c; margin: 6px 0 7px 0; border-left: 3px solid #0a84ff; padding-left: 7px;
    }
    .specs-grid {
      display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-bottom: 10px;
    }
    .spec-item {
      background: #f7f7f9; border: 1px solid #e5e5ea; border-radius: 7px; padding: 6px 8px;
    }
    .spec-label { font-size: 9px; font-weight: 600; text-transform: uppercase; color: #8e8e93; }
    .spec-value { font-size: 11px; font-weight: 600; color: #1c1c1e; margin-top: 2px; line-height: 1.25; }
    .desc-box {
      font-size: 10.4px; line-height: 1.40; color: #2c2c2e;
      background: #fafafa; border: 1px solid #ececef; border-radius: 8px;
      padding: 8px 11px; flex: 0 1 auto; min-height: 0; overflow: hidden;
    }
    .desc-cont-note {
      margin-top: 5px; font-size: 9px; font-weight: 700; color: #0a84ff; text-align: right;
    }
    .desc-box-cont {
      font-size: 10.5px; line-height: 1.48; color: #2c2c2e;
      background: #fafafa; border: 1px solid #ececef; border-radius: 8px;
      padding: 12px 14px; margin-bottom: 10px;
      flex: 0 1 auto; overflow: visible; white-space: normal; word-break: break-word;
    }
    .p2-header {
      display: flex; justify-content: space-between; align-items: center; gap: 12px;
      border-bottom: 2px solid #1c1c1e; padding-bottom: 8px; margin-bottom: 9px;
    }
    .p2-kicker { font-size: 9.5px; font-weight: 700; text-transform: uppercase; color: #0a84ff; letter-spacing: 0.05em; }
    .p2-address { font-size: 15px; font-weight: 800; color: #111113; margin-top: 1px; }
    .p2-price {
      background: #1c1c1e; color: #30d158; font-size: 14px; font-weight: 800;
      padding: 6px 12px; border-radius: 8px; white-space: nowrap; flex-shrink: 0;
    }
    .compact-strip {
      display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px;
      background: #f5f5f7; border: 1px solid #e5e5ea; border-radius: 8px; padding: 6px 9px;
    }
    .compact-pill { font-size: 10px; color: #1c1c1e; }
    .cp-k { font-weight: 700; color: #636366; }
    .cp-v { font-weight: 600; }
    .collage { display: grid; gap: 10px; padding: 2mm 0; flex: 1; align-content: start; box-sizing: border-box; }
    .collage.grid-1 { grid-template-columns: 1fr; }
    .collage.grid-2x2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .collage.grid-2x3 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .collage-card {
      border-radius: 8px; overflow: hidden; border: 1px solid #e5e5ea; background: #f5f5f7;
      height: 62mm; display: flex; align-items: center; justify-content: center;
      box-sizing: border-box; page-break-inside: avoid; break-inside: avoid;
    }
    .collage.grid-1 .collage-card { height: 145mm; }
    .collage.grid-2x2 .collage-card { height: 88mm; }
    .collage-card img { width: 100%; height: 100%; object-fit: cover; object-position: center; display: block; }
    .pdf-footer {
      margin-top: auto; padding-top: 8px; border-top: 1px solid #d1d1d6;
      display: flex; justify-content: space-between; align-items: flex-end; gap: 10px;
    }
    .broker-agency { font-size: 10px; font-weight: 800; color: #1c1c1e; letter-spacing: 0.03em; }
    .broker-cred { font-size: 9.5px; font-weight: 700; color: #0a84ff; margin-top: 1px; }
    .legal-note { font-size: 8px; color: #636366; margin-top: 3px; line-height: 1.3; max-width: 155mm; }
    .footer-page { font-size: 9px; font-weight: 600; color: #8e8e93; white-space: nowrap; }
    @media print {
      html, body { width: 210mm; background: #ffffff; margin: 0; padding: 0; }
      .toolbar { display: none !important; }
      .pdf-page {
        margin: 0 !important;
        width: 210mm !important;
        height: 296mm !important;
        max-height: 296mm !important;
        padding: 11mm 12mm !important;
        box-shadow: none !important;
        overflow: hidden !important;
        page-break-after: always;
        break-after: page;
      }
      .pdf-page:last-child { page-break-after: auto; break-after: auto; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <span><strong>Ficha Compartida (Ley 13.154)</strong> — ${escHtml(address)} · ${totalPages} páginas</span>
    <button type="button" onclick="window.print()">Guardar / Imprimir PDF</button>
  </div>
  ${page1Html}
  ${galleryPagesHtml}
</body>
</html>`;
  }

  async function hydrateHtmlPhotosForPdf(html) {
    if (!window.HadronApi || !window.HadronApi.resolvePhotoDataUrl) return html;
    const matches = Array.from(html.matchAll(/\/api\/photo\/([^/"'?#]+)\/([^/"'?#]+)/g));
    let out = html;
    for (const mm of matches) {
      const full = mm[0];
      const dataUrl = await window.HadronApi.resolvePhotoDataUrl(decodeURIComponent(mm[1]), decodeURIComponent(mm[2]));
      if (dataUrl) out = out.split(full).join(dataUrl);
    }
    return out;
  }

  async function openSharedPdfPreview(prop) {
    const toastFn = (msg, kind, opts) => {
      if (window.HadronApp && typeof window.HadronApp.toast === 'function') {
        window.HadronApp.toast(msg, kind || 'info', opts || null);
      }
    };
    const cfg = getBrokerSettings();

    // Motor PDF binario real (application/pdf) en Windows, macOS, Linux y Android
    if (typeof window !== 'undefined' && window.__TAURI__ && prop && (prop.code || prop.id)) {
      try {
        let mapImageBase64 = '';
        if (window.HadronSIG && typeof window.HadronSIG.renderStaticMapDataUrl === 'function' && prop.latitude && prop.longitude) {
          try {
            mapImageBase64 = await window.HadronSIG.renderStaticMapDataUrl(
              prop.latitude,
              prop.longitude,
              prop.address || prop.location || ''
            );
          } catch (_) {}
        }
        const key = encodeURIComponent(prop.code || prop.id);
        const resp = await fetch(`/api/export/pdf-commercial/${key}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            includeBroker: cfg.includeBroker,
            mapImageBase64: mapImageBase64 || null
          })
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || data.status !== 'ok') {
          throw new Error(data.detail || data.message || 'No se pudo generar el PDF comercial.');
        }
        if (typeof window.HadronRefreshExportsHistory === 'function') {
          window.HadronRefreshExportsHistory();
        }
        const isMobile = document.documentElement.dataset.viewport === 'mobile' || document.body.classList.contains('hadron-mobile');
        if (isMobile) {
          toastFn(`PDF comercial listo (${data.pages || 1} pág.): ${data.filename || 'Ficha.pdf'}`, 'success');
        } else {
          if (data.path) {
            try {
              await fetch('/api/open-path', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ path: data.path, reveal: false })
              });
            } catch (_) {}
          }
          const pdfPath = data.path || '';
          toastFn(
            `PDF compartido guardado (${data.filename || 'Ficha.pdf'}).`,
            'success',
            pdfPath ? {
              actionLabel: '📂 Abrir carpeta',
              onAction: () => fetch('/api/open-path', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ path: pdfPath, reveal: true })
              }).catch(() => {})
            } : null
          );
        }
        return;
      } catch (err) {
        toastFn('Error generando PDF comercial: ' + String(err && err.message ? err.message : err), 'error');
        return;
      }
    }

    // Fallback de vista previa/impresión únicamente para modo navegador fuera de Tauri
    let staticMapDataUrl = '';
    if (window.HadronSIG && typeof window.HadronSIG.renderStaticMapDataUrl === 'function' && prop && prop.latitude && prop.longitude) {
      try {
        staticMapDataUrl = await window.HadronSIG.renderStaticMapDataUrl(prop.latitude, prop.longitude, prop.address || prop.location || '');
      } catch (_) {}
    }
    const rawHtml = buildSharedPdfHtml(prop, { staticMapDataUrl });
    const html = await hydrateHtmlPhotosForPdf(rawHtml);

    const prev = document.getElementById('hadronSharedPdfPrintFrame');
    if (prev) prev.remove();
    const iframe = document.createElement('iframe');
    iframe.id = 'hadronSharedPdfPrintFrame';
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument || iframe.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } catch (err) {
        toastFn('No se pudo abrir el diálogo de impresión: ' + String(err), 'error');
      }
    }, 350);
  }

  window.HadronV8SharedPdf = {
    DEFAULT_BROKER_AGENCY,
    DEFAULT_BROKER_CREDENTIAL,
    buildSharedPdfHtml,
    openSharedPdfPreview,
    getBrokerSettings,
    init(app) {
      this.app = app;
      const btn = document.getElementById('btnSharedPdf');
      if (btn) {
        btn.addEventListener('click', () => {
          const p = (app.state.properties || []).find(x => x.id === app.state.selectedId);
          if (!p) return app.toast('Seleccioná una propiedad primero.', 'warn');
          openSharedPdfPreview(p);
        });
      }

      // Bind Options broker preferences (configured manually by user)
      const cb = document.getElementById('cfgPdfIncludeBroker');
      const ag = document.getElementById('cfgBrokerAgency');
      const cr = document.getElementById('cfgBrokerCredential');
      const cur = getBrokerSettings();
      if (cb) cb.checked = cur.includeBroker;
      if (ag) ag.value = cur.brokerAgency;
      if (cr) cr.value = cur.brokerCredential;

      const saveBroker = () => {
        const incVal = cb ? Boolean(cb.checked) : true;
        const agVal = ag ? ag.value.trim() : '';
        const crVal = cr ? cr.value.trim() : '';
        if (cb) localStorage.setItem('hadron_pdf_include_broker', incVal ? 'true' : 'false');
        if (ag) localStorage.setItem('hadron_pdf_broker_agency', agVal || DEFAULT_BROKER_AGENCY);
        if (cr) localStorage.setItem('hadron_pdf_broker_credential', crVal || DEFAULT_BROKER_CREDENTIAL);
        fetch('/api/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            broker_agency: agVal,
            broker_credential: crVal,
            pdf_include_broker: incVal
          })
        }).catch(() => {});
      };
      cb?.addEventListener('change', saveBroker);
      document.getElementById('btnSaveConfig')?.addEventListener('click', saveBroker);
    }
  };
})();
