/**
 * src-web/js/hadron_spellcheck.js
 * HADRON v1.3.0-nightly.13 — Corrector Ortográfico Offline (Español + Inglés)
 * Actúa en Notas y campos de texto largo (descripciones, observaciones, speech).
 * Incluye subrayado rojo ondulado, popover al pasar el mouse con sugerencias
 * (Damerau-Levenshtein) y diccionario personal reiniciable desde Opciones → General.
 */
(function () {
  'use strict';

  const DICT_KEY = 'hadron_spell_custom_dict_v1';
  const ENABLED_KEY = 'hadron_spell_enabled_v1';

  // Léxico base offline ES (general + rioplatense + inmobiliario) + EN (frecuencia alta + negocio)
  const BASE_WORDS_RAW = `
    a al algo algun alguna algunas alguno algunos alla alli ante antes aquel aquella aquellas aquello aquellos aqui asi aun aunque
    bajo bien bueno buena buenos buenas cada casi como con contra cual cuales cuando cuanto cuanta cuantos cuantas de del desde donde dos
    el ella ellas ello ellos en entre era eran es esa esas ese eso esos esta estaba estaban estado estamos estan estar este esto estos
    fue fueron ha habia han has hasta hay hemos la las le les lo los mas me menos mi mis mismo misma mismos mismas mucho mucha muchos muchas
    muy nada nadie ni no nos nosotros nuestra nuestras nuestro nuestros nunca o otra otras otro otros para pero poco poca pocos pocas poder
    por porque primero primera puede pueden puedo pues que quien quienes se sea sean segun ser sera si sido siempre sin sino sobre solo
    somos son soy su sus tambien tampoco tan tanto tanta tantos tantas te tengo tener tiene tienen tipo toda todas todo todos tu tus un una
    unas uno unos usted ustedes va vamos van ver vez vos voy y ya yo
    casa casas depto departamento departamentos ph terreno lote lotes local locales oficina oficinas cochera cocheras galpon galpones
    campo campos quinta quintas duplex triplex monoambiente semipiso piso pisos edificio torre complejo barrio zona localidad ciudad provincia
    venta alquiler temporario permuta inversion oportunidad exclusivo exclusiva reserva reservado reservada vendido vendida alquilado alquilada
    precio valor dolar dolares peso pesos expensas moneda presupuesto oferta contraoferta comision honorarios seña sena boleto escritura
    escriturado escriturada posesion entrega inmediata pozo construccion estrenar reciclado reciclada refaccionar excelente bueno regular malo
    apto apta credito hipotecario bancario financiacion cuotas anticipo saldo gastos escribania impuesto impuestos inmobiliario api tgi aguas
    superficie total cubierta semicubierta descubierta terreno frente fondo metros cuadrados ambiente ambientes dormitorio dormitorios baño baños
    toilette cocina comedor living estar lavadero balcon terraza patio jardin pileta piscina quincho parrillero asador parrilla gimnasio sum
    seguridad portero ascensor ascensores baulera vestidor placard placares aire acondicionado calefaccion radiadores caldera losa radiante
    gas natural agua corriente cloacas luz electricidad energia pavimento asfalto internet fibra optica cable telefono
    orientacion norte sur este oeste noreste noroeste sureste suroeste contrafrente interno externo esquina luminoso luminosa ventilacion
    antiguedad nuevo nueva usado usada años año mes meses dia dias semana semanas hora horas hoy mañana ayer lunes martes miercoles jueves viernes sabado domingo
    cliente clientes propietario propietarios compradora comprador compradores inquilino inquilinos inversor inversores colega colegas interesado interesada
    consulta consultas busqueda busquedas visita visitas entrevista entrevistas reunion reuniones tasacion tasaciones informe informes reporte reportes
    seguimiento contactacion comercializacion publicacion publicaciones portal portales fotos foto video plano planos mapa ubicacion direccion calle avenida bulevar
    nota notas archivo archivos documento documentos carpeta copia respaldo backup historial agenda calendario tarea tareas evento eventos recordatorio
    llamar llamado llamada mensaje whatsapp correo email enviar enviado enviada recibir recibido recibida confirmar confirmado confirmada cancelar cancelado
    coordinar coordinado revisar revisado actualizar actualizado guardar guardado eliminar eliminado crear creado editar editado mostrar ocultar buscar
    necesita necesita buscan busca quiere quieren solicita solicitan ofrece ofrecen cuenta cuentan dispone disponen incluye incluyen posee poseen
    ideal excelente ubicacion zona centrica residencial comercial tranquila acceso rapido cerca proximo frente plaza parque rio avenida transporte
    disponible consultar detalle detalles observacion observaciones comentario comentarios caracteristica caracteristicas servicio servicios
    contrato contratos renovacion garantia garantias recibo sueldo seguro caucion propietario garantia propietaria deposito llave llaves
    rosario funes roldan baigorria san lorenzo carcarana casilda perez soldini alvear arroyo seco pueblo esther santa fe argentina
    pichincha centro macrocentro microcentro echesortu alberdi arroyito fisherton lourdes abasto sexta martin tablada saladillo tiro suizo
    hola buenas tardes dias noches gracias saludos cordiales atento atenta quedo quedamos disposicion cualquier duda consulta favor escribir
    the be to of and a in that have i it for not on with he as you do at this but his by from they we say her she or an will my one all would there their what
    so up out if about who get which go me when make can like time no just him know take people into year your good some could them see other than then now look
    only come its over think also back after use two how our work first well way even new want because any these give day most us
    house apartment property real estate sale rent lease price offer client owner buyer tenant agent broker meeting visit call email message note notes task tasks
    calendar schedule follow up search location address map street avenue neighborhood city area square meters bedroom bedrooms bathroom bathrooms kitchen living room
    balcony terrace garden pool garage parking floor building new modern bright quiet excellent condition available contact details update save delete edit create
    hello hi thanks thank you please regards best morning afternoon evening confirm confirmed pending completed active draft report document file backup
  `;

  // Tabla de correcciones frecuentes (errores típicos de tipeo en ES/EN)
  const COMMON_TYPOS = {
    'habia': 'había', 'tambien': 'también', 'mas': 'más', 'asi': 'así', 'aca': 'acá', 'alla': 'allá',
    'inmoviliaria': 'inmobiliaria', 'inmobilaria': 'inmobiliaria', 'propieda': 'propiedad', 'propiedadd': 'propiedad',
    'departameto': 'departamento', 'departament': 'departamento', 'deprtamento': 'departamento',
    'alquilar': 'alquiler', 'alquler': 'alquiler', 'vnta': 'venta', 'preico': 'precio', 'presio': 'precio',
    'expensa': 'expensas', 'cochra': 'cochera', 'dormitoro': 'dormitorio', 'dorimtorio': 'dormitorio',
    'supreficie': 'superficie', 'superfice': 'superficie', 'ubicacion': 'ubicación', 'direcion': 'dirección',
    'bario': 'barrio', 'cliete': 'cliente', 'clinte': 'cliente', 'propetario': 'propietario',
    'tasasion': 'tasación', 'tazasión': 'tasación', 'escritra': 'escritura', 'hipotca': 'hipoteca',
    'reunon': 'reunión', 'visitta': 'visita', 'llamdada': 'llamada', 'mensje': 'mensaje',
    'infomre': 'informe', 'seguimeinto': 'seguimiento', 'comercialisacion': 'comercialización',
    'contactaccion': 'contactación', 'caracteristica': 'característica', 'antiguedad': 'antigüedad',
    'orientacion': 'orientación', 'credito': 'crédito', 'balcon': 'balcón', 'jardin': 'jardín',
    'teh': 'the', 'recieve': 'receive', 'seperate': 'separate', 'occured': 'occurred', 'untill': 'until',
    'definately': 'definitely', 'accomodation': 'accommodation', 'adress': 'address', 'apartament': 'apartment',
    'proprty': 'property', 'clinet': 'client', 'meating': 'meeting', 'schedual': 'schedule'
  };

  function stripAccents(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  const BASE_SET = new Set();
  const BASE_LIST = [];
  BASE_WORDS_RAW.split(/\s+/).forEach(w => {
    const clean = w.trim().toLowerCase();
    if (!clean) return;
    if (!BASE_SET.has(clean)) {
      BASE_SET.add(clean);
      BASE_LIST.push(clean);
    }
    const noAcc = stripAccents(clean);
    if (!BASE_SET.has(noAcc)) BASE_SET.add(noAcc);
  });

  function isEnabled() {
    try {
      const v = localStorage.getItem(ENABLED_KEY);
      return v === null ? true : v === '1';
    } catch (_) {
      return true;
    }
  }

  function setEnabled(flag) {
    try { localStorage.setItem(ENABLED_KEY, flag ? '1' : '0'); } catch (_) {}
    document.dispatchEvent(new CustomEvent('hadron:spellcheck-updated'));
  }

  function getCustomDict() {
    try {
      const arr = JSON.parse(localStorage.getItem(DICT_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function addCustomWord(word) {
    const w = String(word || '').trim().toLowerCase();
    if (!w) return;
    const list = getCustomDict();
    if (!list.includes(w)) {
      list.push(w);
      try { localStorage.setItem(DICT_KEY, JSON.stringify(list)); } catch (_) {}
    }
    updateDictCountBadge();
    document.dispatchEvent(new CustomEvent('hadron:spellcheck-updated'));
  }

  function resetCustomDict() {
    try { localStorage.removeItem(DICT_KEY); } catch (_) {}
    updateDictCountBadge();
    document.dispatchEvent(new CustomEvent('hadron:spellcheck-updated'));
  }

  function updateDictCountBadge() {
    const el = document.getElementById('spellCustomDictCount');
    if (el) el.textContent = String(getCustomDict().length);
  }

  function isKnownWord(word) {
    if (!word || word.length <= 2) return true;
    if (/^\d+$/.test(word)) return true;
    // Ignorar siglas/códigos en mayúsculas o nombres propios capitalizados (ej. Rosario, Oroño, RAIZ)
    if (/^[A-ZÁÉÍÓÚÑ]{2,}$/.test(word)) return true;
    if (/^[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+$/.test(word)) return true;

    const low = word.toLowerCase();
    if (COMMON_TYPOS[low]) return false;

    const custom = getCustomDict();
    if (custom.includes(low)) return true;

    const noAcc = stripAccents(low);
    if (BASE_SET.has(low) || BASE_SET.has(noAcc)) return true;

    // Reglas morfológicas simples ES/EN para evitar falsos positivos en plurales y conjugaciones
    const suffixes = [
      'es', 's', 'ando', 'iendo', 'ado', 'ada', 'ados', 'adas', 'ido', 'ida', 'idos', 'idas',
      'mente', 'cion', 'siones', 'ing', 'ed', 'er', 'ly', 'ar', 'er', 'ir'
    ];
    for (const suf of suffixes) {
      if (noAcc.length > suf.length + 3 && noAcc.endsWith(suf)) {
        const stem = noAcc.slice(0, -suf.length);
        if (BASE_SET.has(stem) || BASE_SET.has(stem + 'e') || BASE_SET.has(stem + 'a') || BASE_SET.has(stem + 'o') || BASE_SET.has(stem + 'ar')) {
          return true;
        }
      }
    }
    return false;
  }

  function damerau(a, b) {
    const la = a.length, lb = b.length;
    if (Math.abs(la - lb) > 2) return 99;
    const dp = Array.from({ length: la + 1 }, () => new Array(lb + 1).fill(0));
    for (let i = 0; i <= la; i++) dp[i][0] = i;
    for (let j = 0; j <= lb; j++) dp[0][j] = j;
    for (let i = 1; i <= la; i++) {
      for (let j = 1; j <= lb; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
        }
      }
    }
    return dp[la][lb];
  }

  function getSuggestions(word) {
    const low = String(word || '').toLowerCase();
    const out = [];
    if (COMMON_TYPOS[low]) out.push(COMMON_TYPOS[low]);

    const q = stripAccents(low);
    const candidates = [];
    const pool = [...BASE_LIST, ...getCustomDict()];
    for (const cand of pool) {
      if (cand === low || out.includes(cand)) continue;
      if (Math.abs(cand.length - q.length) > 2) continue;
      const d = damerau(q, stripAccents(cand));
      if (d <= 2) candidates.push({ word: cand, dist: d });
    }
    candidates.sort((a, b) => a.dist - b.dist || a.word.length - b.word.length);
    for (const c of candidates) {
      if (!out.includes(c.word)) out.push(c.word);
      if (out.length >= 5) break;
    }
    return out;
  }

  function escHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Anota HTML ya renderizado (ej. líneas de Notas) envolviendo palabras mal escritas con subrayado rojo ondulado
  function annotateHtml(html) {
    if (!isEnabled() || !html) return html;
    // Procesar solo segmentos fuera de etiquetas HTML (<...>) y fuera de entidades (&...;)
    return String(html).replace(/(<[^>]+>|&[a-zA-Z0-9#]+;)|([A-Za-zÁÉÍÓÚáéíóúÑñÜü]{3,})/g, (match, tagOrEnt, word) => {
      if (tagOrEnt) return tagOrEnt;
      if (!word || isKnownWord(word)) return match;
      return `<span class="hadron-misspelled" data-spell-word="${escHtml(word)}">${match}</span>`;
    });
  }

  function findMisspelledInText(text) {
    if (!isEnabled() || !text) return [];
    const found = [];
    const seen = new Set();
    const re = /[A-Za-zÁÉÍÓÚáéíóúÑñÜü]{3,}/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      const w = m[0];
      const low = w.toLowerCase();
      if (!seen.has(low) && !isKnownWord(w)) {
        seen.add(low);
        found.push(w);
        if (found.length >= 12) break;
      }
    }
    return found;
  }

  // Popover flotante único que aparece al pasar el mouse sobre cualquier palabra subrayada en rojo
  let popoverEl = null;
  let hideTimer = null;
  let activeReplaceCb = null;

  function ensurePopover() {
    if (popoverEl) return popoverEl;
    popoverEl = document.createElement('div');
    popoverEl.id = 'hadronSpellPopover';
    popoverEl.className = 'hidden fixed z-[80] min-w-[185px] max-w-[260px] rounded-xl bg-[#242426] border border-white/15 shadow-2xl p-1.5 text-xs';
    popoverEl.addEventListener('mouseenter', () => clearTimeout(hideTimer));
    popoverEl.addEventListener('mouseleave', () => scheduleHide());
    document.body.appendChild(popoverEl);
    return popoverEl;
  }

  function scheduleHide() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (popoverEl) popoverEl.classList.add('hidden');
    }, 220);
  }

  function showPopoverForElement(targetEl, word, onReplace) {
    clearTimeout(hideTimer);
    const pop = ensurePopover();
    activeReplaceCb = onReplace;
    const suggs = getSuggestions(word);

    pop.innerHTML = `
      <div class="px-2 py-1 text-[10px] uppercase tracking-wider text-[#8e8e93] border-b border-white/10 mb-1 flex items-center justify-between gap-2">
        <span>Ortografía (ES/EN)</span>
        <span class="font-mono-code text-[#ff6961] truncate max-w-[90px]">${escHtml(word)}</span>
      </div>
      <div class="space-y-0.5">
        ${suggs.length ? suggs.map(s => `
          <button type="button" data-spell-fix="${escHtml(s)}" class="w-full text-left px-2 py-1.5 rounded-lg text-white hover:bg-[#0a84ff]/30 font-medium transition">${escHtml(s)}</button>
        `).join('') : '<div class="px-2 py-1.5 text-[11px] text-[#98989d]">Sin sugerencias cercanas</div>'}
      </div>
      <div class="border-t border-white/10 mt-1 pt-1">
        <button type="button" data-spell-add="${escHtml(word)}" class="w-full text-left px-2 py-1.5 rounded-lg text-[11px] text-[#64d2ff] hover:bg-white/10 transition">+ Agregar al diccionario</button>
      </div>
    `;

    pop.querySelectorAll('[data-spell-fix]').forEach(btn => {
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const fix = btn.dataset.spellFix;
        if (typeof activeReplaceCb === 'function') activeReplaceCb(word, fix);
        pop.classList.add('hidden');
      });
    });
    pop.querySelector('[data-spell-add]')?.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      addCustomWord(word);
      pop.classList.add('hidden');
      window.HadronApp?.toast?.(`"${word}" agregada al diccionario personal`, 'info');
    });

    const rect = targetEl.getBoundingClientRect();
    pop.classList.remove('hidden');
    const popW = pop.offsetWidth || 210;
    const popH = pop.offsetHeight || 160;
    let left = rect.left;
    let top = rect.bottom + 6;
    if (left + popW > window.innerWidth - 12) left = Math.max(12, window.innerWidth - popW - 12);
    if (top + popH > window.innerHeight - 12) top = Math.max(12, rect.top - popH - 6);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }

  // Campos de texto largo donde actúa el corrector (D-01: excluye direcciones, nombres de clientes y códigos cortos)
  const LONG_TEXTAREA_IDS = new Set([
    'mpDesc', 'mpPostText', 'fTrackingNotes', 'fObservations', 'fDescription',
    'speechBody', 'edInqNotes', 'inqNotes', 'edClNotes', 'clNotes',
    'mtDesc', 'mtNotes', 'nqcClientNotes', 'edWkNotes'
  ]);

  function bindLongTextareas() {
    document.querySelectorAll('textarea').forEach((ta) => {
      if (ta.dataset.hadronSpellBound) return;
      if (ta.id === 'noteBodyInput') return; // Notas usa su propio renderizado línea por línea
      if (ta.id && !LONG_TEXTAREA_IDS.has(ta.id) && (Number(ta.rows) || 2) < 2) return;
      ta.dataset.hadronSpellBound = '1';

      const bar = document.createElement('div');
      bar.className = 'hadron-spell-bar hidden mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#98989d]';
      ta.insertAdjacentElement('afterend', bar);

      const updateBar = () => {
        if (!isEnabled()) { bar.classList.add('hidden'); bar.innerHTML = ''; return; }
        const wrong = findMisspelledInText(ta.value);
        if (!wrong.length) { bar.classList.add('hidden'); bar.innerHTML = ''; return; }
        bar.classList.remove('hidden');
        bar.innerHTML = `<span class="text-[10px] text-[#8e8e93]">Ortografía:</span>` +
          wrong.map(w => `<span class="hadron-misspelled px-1 rounded bg-[#ff453a]/10 text-[#ffb3ae]" data-spell-word="${escHtml(w)}">${escHtml(w)}</span>`).join('');
        bar.querySelectorAll('.hadron-misspelled').forEach(sp => {
          sp.addEventListener('mouseenter', () => {
            showPopoverForElement(sp, sp.dataset.spellWord, (oldW, newW) => {
              const escaped = oldW.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
              ta.value = ta.value.replace(new RegExp(`\\b${escaped}\\b`, 'i'), newW);
              ta.dispatchEvent(new Event('input', { bubbles: true }));
              ta.dispatchEvent(new Event('change', { bubbles: true }));
              updateBar();
            });
          });
          sp.addEventListener('mouseleave', () => scheduleHide());
        });
      };

      let deb = null;
      ta.addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(updateBar, 320); });
      ta.addEventListener('blur', updateBar);
      document.addEventListener('hadron:spellcheck-updated', updateBar);
    });
  }

  function bindGlobalNoteHover() {
    document.addEventListener('mouseover', (e) => {
      const sp = e.target && e.target.closest ? e.target.closest('#noteLiveLines .hadron-misspelled, #notePreviewPane .hadron-misspelled') : null;
      if (!sp) return;
      const word = sp.dataset.spellWord;
      if (!word) return;
      showPopoverForElement(sp, word, (oldW, newW) => {
        if (window.HadronNotes && typeof window.HadronNotes.replaceMisspelledWord === 'function') {
          window.HadronNotes.replaceMisspelledWord(oldW, newW);
        }
      });
    });
    document.addEventListener('mouseout', (e) => {
      const sp = e.target && e.target.closest ? e.target.closest('#noteLiveLines .hadron-misspelled, #notePreviewPane .hadron-misspelled') : null;
      if (sp) scheduleHide();
    });
  }

  function bindOptionsControls() {
    const chk = document.getElementById('optSpellcheckEnabled');
    const resetBtn = document.getElementById('btnResetSpellDict');
    if (chk) {
      chk.checked = isEnabled();
      chk.addEventListener('change', () => {
        setEnabled(chk.checked);
        if (window.HadronNotes) window.HadronNotes.renderEditor?.();
      });
    }
    if (resetBtn) {
      resetBtn.addEventListener('click', async () => {
        const count = getCustomDict().length;
        if (!count) {
          window.HadronApp?.toast?.('El diccionario personal ya está vacío.', 'info');
          return;
        }
        const ok = window.HadronConfirm
          ? await window.HadronConfirm('Reiniciar diccionario ortográfico', `¿Eliminar las ${count} palabra(s) agregadas manualmente a tu diccionario personal?`, 'Reiniciar diccionario', true)
          : true;
        if (!ok) return;
        resetCustomDict();
        if (window.HadronNotes) window.HadronNotes.renderEditor?.();
        window.HadronApp?.toast?.('Diccionario ortográfico reiniciado.', 'success');
      });
    }
    updateDictCountBadge();
  }

  function init() {
    bindLongTextareas();
    bindGlobalNoteHover();
    bindOptionsControls();
    document.addEventListener('hadron:spellcheck-updated', () => {
      if (window.HadronNotes && window.HadronNotes.renderEditor) window.HadronNotes.renderEditor();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 120));
  } else {
    setTimeout(init, 120);
  }

  window.HadronSpellcheck = {
    isEnabled,
    setEnabled,
    getCustomDict,
    addCustomWord,
    resetCustomDict,
    isKnownWord,
    getSuggestions,
    annotateHtml,
    findMisspelledInText
  };
})();
