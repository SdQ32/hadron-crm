/**
 * static/js/hadron_v66_geo_ux.js
 * HADRON v0.6.6 — Fases 1, 3 y 4:
 * - T-01: Delegación de eventos permanente en #railTasksList (0ms para clickear y editar tareas)
 * - T-02: Motor inteligente de extracción de palabras clave en Consultas + Mapa geográfico
 *         interno de Barrios de Rosario (por calles) y Localidades/Comunas de Santa Fe con cercanías
 * - T-03: Formato global de fechas "MesAbrev Día Año" sin coma (ej. "Nov 30 2026")
 * - T-04: Selector semanal tipo calendario mensual agrupado por filas-semana (Lunes a Domingo)
 * - T-05: Listado de Cartera Local con foto miniatura de la propiedad y nombre más grande
 */
(function () {
  'use strict';

  const MONTHS_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const WEEKDAYS_ES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

  // ---------- T-03: FORMATO UNIFICADO DE FECHAS CON DÍA "Dic 9 miércoles 2026 10:00" (SIN COMA) ----------
  function fmtHadronDate(raw) {
    if (!raw) return '—';
    const s = String(raw).trim();
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}:\d{2}))?/);
    if (!m) return s;
    const yr = parseInt(m[1], 10), mo = parseInt(m[2], 10) - 1, dy = parseInt(m[3], 10);
    if (mo < 0 || mo > 11 || isNaN(dy) || isNaN(yr)) return s;
    const wd = WEEKDAYS_ES[new Date(yr, mo, dy).getDay()] || '';
    const base = `${MONTHS_SHORT[mo]} ${dy} ${wd} ${yr}`;
    return m[4] ? `${base} ${m[4]}` : base;
  }
  window.fmtHadronDate = fmtHadronDate;

  // ---------- T-02: MAPA GEOGRÁFICO INTERNO ROSARIO (BARRIOS/CALLES) Y SANTA FE (LOCALIDADES/CERCANÍAS) ----------
  function normText(s) {
    return String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }

  // Barrios de Rosario -> calles características y barrios linderos
  const ROSARIO_BARRIOS = {
    'centro': {
      streets: ['cordoba', 'santa fe', 'san lorenzo', 'san luis', 'rioja', 'sarmiento', 'mitre', 'entre rios', 'corrientes', 'paraguay', 'maipu', 'laprida', 'buenos aires', 'urquiza', 'tucuman', 'catamarca', 'peatonal'],
      nearby: ['pichincha', 'abasto', 'lourdes', 'martin', 'microcentro', 'puerto norte', 'rosario']
    },
    'pichincha': {
      streets: ['salta', 'jujuy', 'brown', 'guemes', 'rivadavia', 'ricchieri', 'ovidio lagos', 'callao', 'pueyrredon', 'santiago', 'almafuerte', 'oroño', 'orono'],
      nearby: ['centro', 'lourdes', 'alberto olmedo', 'puerto norte', 'echesortu', 'rosario']
    },
    'lourdes': {
      streets: ['orono', 'oroño', 'balcarce', 'moreno', 'dorrego', 'italia', 'españa', 'espana', 'montevideo', 'zeballos', 'mendoza', 'alear', 'alvear'],
      nearby: ['centro', 'pichincha', 'abasto', 'echesortu', 'parque independencia', 'rosario']
    },
    'abasto': {
      streets: ['pellegrini', 'cochabamba', 'pasco', 'ituzaingo', 'cerrito', 'riobamba', 'la paz', '27 de febrero', 'presidente roca'],
      nearby: ['centro', 'lourdes', 'republica de la sexta', 'martin', 'parque independencia', 'rosario']
    },
    'martin': {
      streets: ['alem', 'ayacucho', 'colon', 'necochea', 'chacabuco', 'libertad', 'urquiza', 'parque urquiza', 'belgrano'],
      nearby: ['centro', 'abasto', 'republica de la sexta', 'rosario']
    },
    'republica de la sexta': {
      streets: ['beruti', 'esmeralda', 'riobamba', 'cerrito', 'ituzaingo', 'vuelta de obligado', 'siberia', 'ciudad universitaria'],
      nearby: ['martin', 'abasto', 'tablada', 'rosario']
    },
    'echesortu': {
      streets: ['mendoza', 'san juan', '3 de febrero', '9 de julio', 'avellaneda', 'francia', 'vera mujica', 'cafferata', 'iriondo', 'constitucion', 'castellanos', 'alsina', 'lavalle'],
      nearby: ['pichincha', 'lourdes', 'remedios de escalada', 'belgrano', 'rosario']
    },
    'fisherton': {
      streets: ['eva peron', 'morrison', 'wilde', 'benteveo', 'donovan', 'calasanz', 'brassey', 'alvarez condarco', 'real', 'aeropuerto', 'jockey'],
      nearby: ['funes', 'aldea', 'hostal del sol', 'belgrano', 'nuevo alberdi', 'rosario']
    },
    'alberdi': {
      streets: ['ronda', 'rondeau', 'superi', 'baigorria', 'maciel', 'gallo', 'costanera', 'la florida', 'colombres', 'puccio'],
      nearby: ['arroyito', 'la florida', 'granadero baigorria', 'sarmiento', 'rosario']
    },
    'arroyito': {
      streets: ['alberdi', 'avellaneda', 'genova', 'cordiviola', 'reconquista', 'ferreyra', 'gigante'],
      nearby: ['alberdi', 'lisandro de la torre', 'puerto norte', 'refineria', 'rosario']
    },
    'puerto norte': {
      streets: ['carballo', 'caseros', 'the dyke', 'ciudad ribera', 'forum', 'dolphins', 'condominios del alto'],
      nearby: ['pichincha', 'refineria', 'arroyito', 'centro', 'rosario']
    },
    'zona sur': {
      streets: ['san martin', 'uriburu', 'aseguradores', 'battle y ordonez', 'ayacucho', 'grandoli', 'lamadrid', 'seguí', 'segui', 'amengual'],
      nearby: ['villa gobernador galvez', 'tablada', 'tiro suizo', 'saladillo', 'rosario']
    }
  };

  // Localidades / Comunas / Regiones de Santa Fe y sus pueblos/ciudades cercanas
  const SANTA_FE_ZONES = {
    'rosario': ['funes', 'roldan', 'granadero baigorria', 'villa gobernador galvez', 'perez', 'soldini', 'ibarlucea', 'alvarez', 'piñero', 'pinero', 'centro', 'pichincha', 'abasto', 'lourdes', 'echesortu', 'fisherton', 'alberdi', 'arroyito', 'martin', 'puerto norte'],
    'carcarana': ['roldan', 'funes', 'san jeronimo sud', 'correa', 'casilda', 'lucio v lopez', 'pujato', 'armstrong', 'canada de gomez', 'meyer'],
    'funes': ['roldan', 'rosario', 'fisherton', 'ibarlucea', 'perez', 'san jeronimo sud'],
    'roldan': ['funes', 'san jeronimo sud', 'carcarana', 'ibarlucea', 'ricardone', 'rosario', 'pujato'],
    'san jeronimo sud': ['roldan', 'carcarana', 'funes', 'pujato', 'lucio v lopez'],
    'correa': ['carcarana', 'canada de gomez', 'bustinza', 'casilda'],
    'canada de gomez': ['correa', 'armstrong', 'carcarana', 'las parejas', 'totoras'],
    'casilda': ['pujato', 'carcarana', 'fuentes', 'sanford', 'arequito', 'chabas'],
    'pujato': ['casilda', 'zavalla', 'san jeronimo sud', 'roldan', 'carcarana'],
    'zavalla': ['perez', 'pujato', 'soldini', 'alvarez', 'rosario'],
    'perez': ['rosario', 'soldini', 'zavalla', 'funes', 'cabina 9'],
    'soldini': ['perez', 'rosario', 'alvarez', 'piñero', 'pinero', 'zavalla'],
    'granadero baigorria': ['rosario', 'alberdi', 'capitan bermudez', 'ibarlucea', 'fray luis beltran'],
    'capitan bermudez': ['granadero baigorria', 'fray luis beltran', 'san lorenzo', 'ricardone'],
    'san lorenzo': ['fray luis beltran', 'puerto general san martin', 'ricardone', 'capitan bermudez', 'aldaco', 'timbues'],
    'puerto general san martin': ['san lorenzo', 'timbues', 'aldaco', 'oliveros'],
    'villa gobernador galvez': ['rosario', 'zona sur', 'alvear', 'pueblo esther', 'general lagos'],
    'pueblo esther': ['alvear', 'general lagos', 'villa gobernador galvez', 'arroyo seco', 'figuiera'],
    'arroyo seco': ['general lagos', 'pueblo esther', 'fighiera', 'villa constitucion'],
    'ibarlucea': ['granadero baigorria', 'rosario', 'funes', 'roldan', 'ricardone', 'luis palacios'],
    'alvarez': ['piñero', 'pinero', 'soldini', 'acebal', 'pueblo muñoz'],
    'santa fe': ['santo tome', 'sauce viejo', 'rincon', 'san jose del rincon', 'recreo', 'monte vera', 'esperanza'],
    'santo tome': ['santa fe', 'sauce viejo', 'recreo'],
    'rafaela': ['sunchales', 'susana', 'lehmann', 'bella italia'],
    'venado tuerto': ['murphy', 'maggiolo', 'san eduardo', 'carmen', 'firmat']
  };

  function inferPropertyGeoTags(prop) {
    const rawAddr = normText(prop.address || '');
    const rawLoc = normText(prop.location || '');
    const rawBetween = normText(prop.betweenStreets || '');
    const combined = `${rawAddr} ${rawLoc} ${rawBetween}`;
    const tags = new Set();

    // Detect Rosario barrio by street or explicit barrio name
    Object.entries(ROSARIO_BARRIOS).forEach(([barrio, info]) => {
      if (combined.includes(barrio) || info.streets.some(st => combined.includes(st))) {
        tags.add(barrio);
        tags.add('rosario');
      }
    });

    // Detect Santa Fe locality
    Object.keys(SANTA_FE_ZONES).forEach(loc => {
      if (combined.includes(loc)) tags.add(loc);
    });

    // Add raw words from location
    rawLoc.split(/[\s,/\-·]+/).filter(w => w.length >= 3).forEach(w => tags.add(w));
    return Array.from(tags);
  }

  function expandZoneWithNearby(zone) {
    const z = normText(zone);
    const out = new Set([z]);
    if (ROSARIO_BARRIOS[z]) {
      ROSARIO_BARRIOS[z].nearby.forEach(n => out.add(normText(n)));
    }
    if (SANTA_FE_ZONES[z]) {
      SANTA_FE_ZONES[z].forEach(n => out.add(normText(n)));
    }
    // Reverse lookup: if z is in someone's nearby list, include that hub too
    Object.entries(SANTA_FE_ZONES).forEach(([hub, list]) => {
      if (list.includes(z)) out.add(hub);
    });
    return out;
  }

  function extractInquiryCriteria(inq) {
    const text = normText(`${inq.notes || ''} ${inq.propertyCode || ''} ${inq.businessType || ''}`);
    const criteria = {
      propTypes: [],
      budget: Number(inq.budget) || 0,
      currency: inq.currency || 'USD',
      zones: []
    };

    // 1. Extract Property Type keywords from notes
    const typeMap = [
      ['terreno', 'Terreno'], ['lote', 'Terreno'], ['loteo', 'Terreno'],
      ['casa quinta', 'Quinta'], ['quinta', 'Quinta'],
      ['tipo casa', 'Tipo casa PH'], [' ph ', 'Tipo casa PH'], ['pasillo', 'Tipo casa PH'],
      ['departamento', 'Departamento'], ['depto', 'Departamento'], ['dpto', 'Departamento'], ['monoambiente', 'Departamento'],
      ['casa', 'Casa'], ['duplex', 'Casa'],
      ['cochera', 'Cochera'], ['local', 'Local'], ['oficina', 'Oficina'],
      ['galpon', 'Galpón'], ['campo', 'Campo'], ['edificio', 'Edificio'],
      ['emprendimiento', 'Emprendimiento'], ['fondo de comercio', 'Fondo de Comercio']
    ];
    const padded = ` ${text} `;
    typeMap.forEach(([kw, canonical]) => {
      if (padded.includes(kw) && !criteria.propTypes.includes(canonical)) {
        criteria.propTypes.push(canonical);
      }
    });

    // 2. Extract Budget & Currency from notes if inquiry.budget is 0
    if (!criteria.budget && inq.notes) {
      const mUsd = String(inq.notes).match(/(?:u\$d|usd|us\$)\s*([\d.,]+)|([\d.,]+)\s*(?:u\$d|usd|dolares|dólares)/i);
      const mArs = String(inq.notes).match(/(?:ars|ar\$|\$)\s*([\d.,]+)|([\d.,]+)\s*(?:pesos|ars)/i);
      if (mUsd) {
        const raw = (mUsd[1] || mUsd[2] || '').replace(/[,.]\d{1,2}$/, '').replace(/[^\d]/g, '');
        if (raw) { criteria.budget = parseInt(raw, 10); criteria.currency = 'USD'; }
      } else if (mArs) {
        const raw = (mArs[1] || mArs[2] || '').replace(/[,.]\d{1,2}$/, '').replace(/[^\d]/g, '');
        if (raw) { criteria.budget = parseInt(raw, 10); criteria.currency = 'ARS'; }
      }
    }

    // 3. Extract Zones (Rosario barrios + Santa Fe localities) from notes
    Object.keys(ROSARIO_BARRIOS).forEach(b => { if (text.includes(b)) criteria.zones.push(b); });
    Object.keys(SANTA_FE_ZONES).forEach(loc => { if (text.includes(loc)) criteria.zones.push(loc); });
    // Also detect street names in Rosario mentioned in notes
    Object.entries(ROSARIO_BARRIOS).forEach(([barrio, info]) => {
      if (info.streets.some(st => st.length >= 5 && text.includes(st)) && !criteria.zones.includes(barrio)) {
        criteria.zones.push(barrio);
      }
    });

    return criteria;
  }

  window.HadronV66 = {
    fmtHadronDate,
    inferPropertyGeoTags,
    extractInquiryCriteria,
    expandZoneWithNearby,

    init(app) {
      this.app = app;
      this.fixT01TaskClickDelegation();
      this.installT02SmartGeoMatching();
      this.installT03DateFormatting();
      this.installT04CalendarStyleWeekPicker();
      this.installT05QueueThumbnailsAndLargerTitles();
      // Immediate refresh so all v0.6.6 UI upgrades render right away
      app.renderAll();
    },

    // ---------- T-01: DELEGACIÓN PERMANENTE EN #railTasksList (0ms SIEMPRE CLICKEABLE) ----------
    fixT01TaskClickDelegation() {
      const listEl = document.getElementById('railTasksList');
      if (!listEl || listEl.dataset.v66Delegated) return;
      listEl.dataset.v66Delegated = '1';

      listEl.addEventListener('click', (ev) => {
        if (ev.target.closest('input, button')) return;
        const card = ev.target.closest('div.rounded-xl');
        if (!card) return;
        const cb = card.querySelector('[data-task-toggle]');
        if (cb && cb.dataset.taskToggle && window.HadronV65 && window.HadronV65.openTaskEditor) {
          window.HadronV65.openTaskEditor(cb.dataset.taskToggle);
        }
      });

      // Ensure cursor-pointer is always present right after renderFilteredTasks
      if (window.HadronV6 && window.HadronV6.renderFilteredTasks) {
        const origFilt = window.HadronV6.renderFilteredTasks.bind(window.HadronV6);
        window.HadronV6.renderFilteredTasks = function () {
          origFilt();
          listEl.querySelectorAll('div.rounded-xl').forEach(c => {
            c.classList.add('cursor-pointer', 'hover:border-[#0a84ff]/50');
          });
          // Apply T-03 date formatting on task deadline badges
          listEl.querySelectorAll('span.font-mono-code').forEach(sp => {
            const txt = sp.textContent.trim();
            if (/^\d{4}-\d{2}-\d{2}/.test(txt)) sp.textContent = fmtHadronDate(txt);
          });
        };
      }
    },

    // ---------- T-02: MATCHING INTELIGENTE POR KEYWORDS EN NOTAS + MAPA ROSARIO/SANTA FE ----------
    installT02SmartGeoMatching() {
      if (!window.HadronV65) return;
      const self = this;

      window.HadronV65.getMatchingPropertiesForInquiry = function (inq) {
        const excluded = new Set((inq.excludedMatches || []).map(x => String(x).toUpperCase()));
        const crit = extractInquiryCriteria(inq);
        if (!crit.budget && !crit.propTypes.length && !crit.zones.length) return [];

        const expandedZones = new Set();
        crit.zones.forEach(z => expandZoneWithNearby(z).forEach(n => expandedZones.add(n)));

        const scored = [];
        (self.app.state.properties || []).forEach(p => {
          const codeUp = String(p.code || '').toUpperCase();
          if (excluded.has(codeUp)) return;
          const active = ((p.tracking && p.tracking.marketStatus) || 'Activa') === 'Activa';
          if (!active) return;

          // 1. Property type filter (if specified in notes)
          if (crit.propTypes.length) {
            const pt = p.propertyType || '';
            const rawT = normText(`${pt} ${p.type || ''}`);
            const okType = crit.propTypes.some(t => pt === t || rawT.includes(normText(t)));
            if (!okType) return;
          }

          // 2. Price filter (allow ±20% tolerance around target budget)
          const eff = window.HadronV5.resolveEffectivePrice(p);
          let priceScore = 0;
          if (crit.budget > 0) {
            const val = crit.currency === 'ARS' ? eff.ars : eff.usd;
            if (val <= 0 || val > crit.budget * 1.2) return;
            priceScore = val <= crit.budget ? 30 : 15;
          }

          // 3. Location / Barrio / Nearby Santa Fe town filter
          const propTags = inferPropertyGeoTags(p);
          let geoMatchLabel = '';
          let geoScore = 0;
          if (crit.zones.length) {
            const exact = crit.zones.find(z => propTags.includes(z) || normText(`${p.address} ${p.location}`).includes(z));
            if (exact) {
              geoScore = 50;
              geoMatchLabel = `Zona exacta (${exact})`;
            } else {
              const near = propTags.find(t => expandedZones.has(t));
              if (!near) return;
              geoScore = 25;
              geoMatchLabel = `Cercanía (${near})`;
            }
          }

          scored.push({ prop: p, score: priceScore + geoScore, geoMatchLabel });
        });

        scored.sort((a, b) => b.score - a.score);
        return scored.map(x => ({ ...x.prop, _matchReason: x.geoMatchLabel }));
      };

      // Enhance Inquiry Detail Modal matches rendering to display extracted keywords & match reason
      const origRenderBox = window.HadronV65.renderInquiryMatchesBox.bind(window.HadronV65);
      window.HadronV65.renderInquiryMatchesBox = function (inqId) {
        origRenderBox(inqId);
        const box = document.getElementById('edInqMatchesBox');
        const inq = (self.app.state.inquiries || []).find(x => x.id === inqId);
        if (!box || !inq) return;
        const crit = extractInquiryCriteria(inq);
        const chips = [];
        if (crit.propTypes.length) chips.push(`Tipo: ${crit.propTypes.join(', ')}`);
        if (crit.budget > 0) chips.push(`Hasta ${crit.currency === 'ARS' ? '$ ' : 'U$D '}${crit.budget.toLocaleString('es-AR')}`);
        if (crit.zones.length) chips.push(`Zona/Cercanías: ${crit.zones.join(', ')}`);
        if (chips.length) {
          const banner = document.createElement('div');
          banner.className = 'text-[10px] text-[#64d2ff] bg-[#0a84ff]/10 border border-[#0a84ff]/25 rounded-lg px-2.5 py-1.5 mb-2';
          banner.textContent = 'Criterios detectados: ' + chips.join(' · ');
          box.prepend(banner);
        }
      };
    },

    // ---------- T-03: FORMATO DE FECHAS "Nov 30 2026" EN TODA LA APP ----------
    installT03DateFormatting() {
      const self = this;
      const formatDatesInNode = (root) => {
        if (!root) return;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          if (node.parentElement && ['INPUT', 'TEXTAREA', 'OPTION', 'SCRIPT', 'STYLE'].includes(node.parentElement.tagName)) continue;
          const v = node.nodeValue;
          if (v && /\b\d{4}-\d{2}-\d{2}\b/.test(v)) {
            node.nodeValue = v.replace(/\b(\d{4}-\d{2}-\d{2})(?:[T\s](\d{2}:\d{2}))?\b/g, (full) => fmtHadronDate(full));
          }
        }
      };

      // Hook into renderAll, renderCrm, renderCalendar, and renderWeeklyAgenda
      const app = this.app;
      const origRenderAll = app.renderAll;
      app.renderAll = function () {
        origRenderAll();
        formatDatesInNode(document.getElementById('vpList'));
        formatDatesInNode(document.getElementById('propLinkedInqList'));
        formatDatesInNode(document.getElementById('inquiriesTableBody'));
        formatDatesInNode(document.getElementById('railTasksList'));
        self.renderQueueWithPhotos();
      };

      if (window.HadronV6 && window.HadronV6.renderCalendar) {
        const origCal = window.HadronV6.renderCalendar.bind(window.HadronV6);
        window.HadronV6.renderCalendar = function () {
          origCal();
          formatDatesInNode(document.getElementById('calendarChronoList'));
          const hdr = document.getElementById('calendarChronoTitle');
          if (hdr && /\d{4}-\d{2}-\d{2}/.test(hdr.textContent)) {
            hdr.textContent = hdr.textContent.replace(/\d{4}-\d{2}-\d{2}/g, (m) => fmtHadronDate(m));
          }
        };
      }

      if (window.HadronV5 && window.HadronV5.renderWeeklyAgenda) {
        const origWk = window.HadronV5.renderWeeklyAgenda.bind(window.HadronV5);
        window.HadronV5.renderWeeklyAgenda = function () {
          origWk();
          ['wkColContactacion', 'wkColSeguimientos', 'wkColComercializacion'].forEach(id => {
            formatDatesInNode(document.getElementById(id));
          });
        };
      }
    },

    // ---------- T-04: AGENDA SEMANAL EN FORMATO MINI-CALENDARIO POR FILAS-SEMANA ----------
    installT04CalendarStyleWeekPicker() {
      if (!window.HadronV65) return;
      const self = this;

      window.HadronV65.renderWeeklyMonthSelector = function () {
        const box = document.getElementById('wkWeekButtons');
        const hiddenDate = document.getElementById('wkCalendarPick');
        const lbl = document.getElementById('wkComputedLabel');
        if (!box) return;

        const year = this.agendaYear;
        const month = this.agendaMonth;
        const first = new Date(year, month, 1, 12, 0, 0);
        const last = new Date(year, month + 1, 0, 12, 0, 0);
        const cur = new Date(first);
        const dow = cur.getDay();
        cur.setDate(cur.getDate() - (dow === 0 ? 6 : dow - 1));

        const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const weeks = [];
        let num = 1;
        while (cur <= last) {
          const days = [];
          const mon = new Date(cur);
          for (let i = 0; i < 7; i++) {
            const d = new Date(mon);
            d.setDate(mon.getDate() + i);
            days.push({ dayNum: d.getDate(), inMonth: d.getMonth() === month, iso: iso(d) });
          }
          const sun = new Date(mon); sun.setDate(mon.getDate() + 6);
          weeks.push({
            num,
            weekStart: iso(mon),
            weekEnd: iso(sun),
            days,
            label: `${fmtHadronDate(iso(mon))} — ${fmtHadronDate(iso(sun))}`
          });
          cur.setDate(cur.getDate() + 7);
          num++;
        }

        const today = iso(new Date());
        if (!this.agendaSelectedWeek || !weeks.some(w => w.weekStart === this.agendaSelectedWeek)) {
          const curW = weeks.find(w => today >= w.weekStart && today <= w.weekEnd) || weeks[0];
          this.agendaSelectedWeek = curW.weekStart;
        }
        const activeW = weeks.find(w => w.weekStart === this.agendaSelectedWeek) || weeks[0];
        if (!this.agendaSelectedDay || this.agendaSelectedDay < activeW.weekStart || this.agendaSelectedDay > activeW.weekEnd) {
          this.agendaSelectedDay = (today >= activeW.weekStart && today <= activeW.weekEnd) ? today : activeW.weekStart;
        }
        if (hiddenDate) hiddenDate.value = this.agendaSelectedDay;
        if (lbl) lbl.textContent = `${activeW.label} · Día: ${fmtHadronDate(this.agendaSelectedDay)}`;

        // Render compact Cupertino Month Calendar grouped by selectable Week Rows with inline clickable Day selector
        const wkActivities = self.app.state.weekly_activity || [];
        const inquiries = self.app.state.inquiries || [];

        box.className = 'w-full mt-2 bg-[#141416] border border-white/10 rounded-xl p-3 space-y-2';
        box.innerHTML = `
          <div class="grid grid-cols-9 gap-1.5 items-center text-[10px] font-bold tracking-wider uppercase text-center pb-2 border-b border-white/15">
            <div class="text-[#64d2ff] border-r border-white/15 pr-1.5">SEM</div>
            <div class="text-[#98989d]">L</div><div class="text-[#98989d]">M</div><div class="text-[#98989d]">X</div><div class="text-[#98989d]">J</div><div class="text-[#98989d]">V</div><div class="text-[#98989d]">S</div><div class="text-[#98989d]">D</div>
            <div class="text-[#30d158] border-l border-white/15 pl-1.5">ACT.</div>
          </div>
          ${weeks.map(w => {
            const isSel = w.weekStart === activeW.weekStart;
            const wkObj = wkActivities.find(x => x.weekStart === w.weekStart);
            const actCnt = (wkObj && Array.isArray(wkObj.actions) ? wkObj.actions.length : 0) +
              inquiries.filter(i => { const d = String(i.date || '').slice(0, 10); return d >= w.weekStart && d <= w.weekEnd; }).length;
            return `
              <div data-wk-row="${w.weekStart}" class="w-full grid grid-cols-9 gap-1.5 items-center py-1.5 px-1.5 rounded-xl text-xs font-mono-code transition-all cursor-pointer ${isSel ? 'bg-[#0a84ff]/18 border border-[#0a84ff]/70 text-white shadow-sm' : 'hover:bg-white/[0.07] border border-white/[0.04] bg-white/[0.015] text-[#d1d1d6]'}">
                <div class="border-r border-white/10 pr-1.5 flex items-center justify-center">
                  <span class="px-1.5 py-1 rounded-md text-[10.5px] font-bold tracking-tight ${isSel ? 'bg-[#0a84ff]/30 text-[#64d2ff]' : 'bg-white/[0.06] text-[#98989d]'}">S${w.num}</span>
                </div>
                ${w.days.map(d => {
                  const isDaySel = d.iso === this.agendaSelectedDay;
                  const isDayToday = d.iso === today;
                  const cls = isDaySel
                    ? 'bg-[#0a84ff] text-white font-bold shadow-md ring-1 ring-[#64d2ff]/60'
                    : (isDayToday ? 'bg-[#30d158]/25 text-[#30d158] font-bold hover:bg-[#30d158]/40 ring-1 ring-[#30d158]/40' : 'hover:bg-white/15 text-[#e5e5ea]');
                  return `<button type="button" data-wk-day="${d.iso}" data-wk-parent="${w.weekStart}" title="Clic: seleccionar ${fmtHadronDate(d.iso)} · Doble clic: registrar acción" class="py-2 rounded-lg text-xs text-center transition ${cls} ${d.inMonth ? '' : 'opacity-30'}">${d.dayNum}</button>`;
                }).join('')}
                <div class="border-l border-white/10 pl-1.5 flex items-center justify-center">
                  <span class="min-w-[24px] py-1 px-1.5 rounded-md text-[10.5px] font-bold text-center ${actCnt > 0 ? 'bg-[#30d158]/20 text-[#30d158] border border-[#30d158]/35' : 'bg-white/[0.04] text-[#6e6e73]'}">${actCnt}</span>
                </div>
              </div>`;
          }).join('')}`;

        box.querySelectorAll('[data-wk-day]').forEach(btn => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.agendaSelectedWeek = btn.dataset.wkParent;
            this.agendaSelectedDay = btn.dataset.wkDay;
            this.renderWeeklyMonthSelector();
            if (window.HadronV5) window.HadronV5.renderWeeklyAgenda();
          });
          btn.addEventListener('dblclick', (e) => {
            e.stopPropagation();
            this.agendaSelectedWeek = btn.dataset.wkParent;
            this.agendaSelectedDay = btn.dataset.wkDay;
            this.renderWeeklyMonthSelector();
            if (window.HadronV5) window.HadronV5.renderWeeklyAgenda();
            if (typeof window.HadronOpenWeekActionModal === 'function') {
              window.HadronOpenWeekActionModal(btn.dataset.wkDay, fmtHadronDate(btn.dataset.wkDay));
            }
          });
        });
        box.querySelectorAll('[data-wk-row]').forEach(row => row.addEventListener('click', () => {
          this.agendaSelectedWeek = row.dataset.wkRow;
          this.agendaSelectedDay = row.dataset.wkRow;
          this.renderWeeklyMonthSelector();
          if (window.HadronV5) window.HadronV5.renderWeeklyAgenda();
        }));
      };
      // Render inmediato en el arranque (T-01 v0.6.7: sin esperar interacción)
      if (typeof window.HadronV65.renderWeeklyMonthSelector === 'function') {
        window.HadronV65.renderWeeklyMonthSelector();
      }
    },

    // ---------- T-05 (v0.6.7): PORTADA INTELIGENTE (SIN FOTO INSTITUCIONAL) + CARGA 0ms ----------
    _computeSharedInstitutionalHashes() {
      const props = (this.app && this.app.state && this.app.state.properties) || [];
      const counts = new Map();
      props.forEach(p => {
        const seen = new Set();
        (p.photos || []).forEach(ph => {
          if (!ph.included || !ph.hash || ph.hash.length < 16) return;
          if (!seen.has(ph.hash)) {
            seen.add(ph.hash);
            counts.set(ph.hash, (counts.get(ph.hash) || 0) + 1);
          }
        });
      });
      const shared = new Set();
      counts.forEach((cnt, h) => { if (cnt >= 2) shared.add(h); });
      return shared;
    },

    getBestCoverPhoto(prop) {
      const photos = (prop && prop.photos) || [];
      const included = photos.filter(ph => ph.included && ph.file);
      if (!included.length) return null;
      const shared = this._computeSharedInstitutionalHashes();
      const isInst = (ph) => !!(
        ph.isInstitutional ||
        (ph.hash && shared.has(ph.hash)) ||
        /(institucional|inmobiliaria|brochure|membrete|flyer|banner|logo)/i.test(String(ph.name || ''))
      );
      const realPhotos = included.filter(ph => !isInst(ph));
      const pool = realPhotos.length ? realPhotos : included;
      return pool.slice().sort((a, b) => {
        const ra = Number(a.relevanceScore || 0);
        const rb = Number(b.relevanceScore || 0);
        if (ra !== rb) return rb - ra;
        return ((b.width || 0) * (b.height || 0)) - ((a.width || 0) * (a.height || 0));
      })[0] || included[0];
    },

    orderPropertyPhotosSmart(prop) {
      if (!prop || !Array.isArray(prop.photos) || prop.photos.length < 2) return;
      const shared = this._computeSharedInstitutionalHashes();
      prop.photos.forEach(ph => {
        if (ph.included && ph.hash && shared.has(ph.hash)) {
          ph.isInstitutional = true;
          if (!ph.reason) ph.reason = 'Institucional (al final)';
        }
      });
      prop.photos.sort((a, b) => {
        const ia = a.included ? 0 : 1, ib = b.included ? 0 : 1;
        if (ia !== ib) return ia - ib;
        const sa = a.isInstitutional ? 1 : 0, sb = b.isInstitutional ? 1 : 0;
        if (sa !== sb) return sa - sb;
        const ra = a.rescuedLowQuality ? 1 : 0, rb = b.rescuedLowQuality ? 1 : 0;
        if (ra !== rb) return ra - rb;
        const scoreDiff = Number(b.relevanceScore || 0) - Number(a.relevanceScore || 0);
        if (scoreDiff !== 0) return scoreDiff;
        return ((b.width || 0) * (b.height || 0)) - ((a.width || 0) * (a.height || 0));
      });
    },

    installT05QueueThumbnailsAndLargerTitles() {
      // Ya se delega síncronamente en renderQueue() desde el frame 0 (T-01 v0.6.7)
      // y reordenamos fotos institucionales al final en cada renderAll.
      if (this.app && typeof this.app.renderAll === 'function' && !this._v67WrappedRender) {
        this._v67WrappedRender = true;
        const origRenderAll = this.app.renderAll;
        const self = this;
        this.app.renderAll = function () {
          (self.app.state.properties || []).forEach(p => self.orderPropertyPhotosSmart(p));
          origRenderAll.apply(this, arguments);
          if (window.HadronV65 && window.HadronV65.renderWeeklyMonthSelector && document.getElementById('wkWeekButtons')) {
            window.HadronV65.renderWeeklyMonthSelector();
          }
        };
      }
    },

    renderQueueWithPhotos() {
      const app = this.app;
      const { esc } = app;
      const listEl = document.getElementById('propertyList');
      if (!listEl) return;

      const rawQ = (document.getElementById('searchInput')?.value || '').trim();
      const filtered = (window.HadronV8Search && typeof window.HadronV8Search.searchProperties === 'function')
        ? window.HadronV8Search.searchProperties(app.state.properties || [], rawQ)
        : (app.state.properties || []).filter(p => {
            if (!rawQ) return true;
            return `${p.code} ${p.address} ${p.location} ${p.type} ${p.services} ${p.features} ${p.description} ${(p.tracking && p.tracking.owner) || ''}`.toLowerCase().includes(rawQ.toLowerCase());
          });

      const qCnt = document.getElementById('queueCount');
      if (qCnt) qCnt.textContent = `${filtered.length}/${(app.state.properties || []).length}`;

      // Mostrar criterios detectados para el filtrado debajo de la búsqueda de Cartera local
      const critBar = document.getElementById('propSearchCriteriaBar');
      if (critBar) {
        if (!rawQ) {
          critBar.classList.add('hidden');
          critBar.innerHTML = '';
        } else {
          const chips = [];
          const intent = (window.HadronV8Search && typeof window.HadronV8Search.parseQueryIntent === 'function')
            ? window.HadronV8Search.parseQueryIntent(rawQ)
            : { tokens: rawQ.split(/\s+/).filter(Boolean) };
          if (intent.currency) chips.push({ k: 'Moneda', v: intent.currency, cls: 'bg-[#30d158]/15 text-[#30d158] border-[#30d158]/30' });
          if (intent.minPrice) chips.push({ k: 'Desde', v: Number(intent.minPrice).toLocaleString('es-AR'), cls: 'bg-[#0a84ff]/15 text-[#64d2ff] border-[#0a84ff]/30' });
          if (intent.maxPrice) chips.push({ k: 'Hasta', v: Number(intent.maxPrice).toLocaleString('es-AR'), cls: 'bg-[#0a84ff]/15 text-[#64d2ff] border-[#0a84ff]/30' });
          (intent.tokens || []).slice(0, 8).forEach(tok => {
            chips.push({ k: '', v: tok, cls: 'bg-white/10 text-[#d1d1d6] border-white/15' });
          });
          if (chips.length) {
            critBar.classList.remove('hidden');
            critBar.innerHTML = `<span class="text-[10px] text-[#8e8e93] mr-0.5">Filtros:</span>` + chips.map(c =>
              `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-medium ${c.cls}">${c.k ? `<span class="opacity-70">${esc(c.k)}:</span>` : ''}${esc(c.v)}</span>`
            ).join('');
          } else {
            critBar.classList.add('hidden');
            critBar.innerHTML = '';
          }
        }
      }

      if (!filtered.length) {
        listEl.innerHTML = '<p class="p-6 text-xs text-[#98989d] text-center">Sin coincidencias.</p>';
        return;
      }

      const frag = document.createDocumentFragment();
      filtered.forEach(p => {
        const m = app.computeMetrics(p);
        const eff = window.HadronV5.resolveEffectivePrice(p);
        const priceParts = [];
        if (eff.usd > 0) priceParts.push('U$D ' + eff.usd.toLocaleString('es-AR'));
        if (eff.ars > 0) priceParts.push('$ ' + eff.ars.toLocaleString('es-AR'));
        const priceTxt = priceParts.length ? priceParts.join(' · ') : (p.price || 'Consultar');

        const cover = this.getBestCoverPhoto(p);
        const imgHtml = (cover && p.folderName)
          ? `<img src="/api/photo/${encodeURIComponent(p.folderName)}/${encodeURIComponent(cover.file || cover.name || '')}" class="w-14 h-14 rounded-xl object-cover bg-black border border-white/10 shrink-0" loading="lazy" />`
          : `<div class="w-14 h-14 rounded-xl bg-[#2c2c2e] border border-white/10 flex items-center justify-center shrink-0 text-[#6e6e73] text-lg font-bold">🏠</div>`;

        const active = p.id === app.state.selectedId;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `w-full text-left px-3.5 py-3 flex items-center gap-3 transition-colors ${active ? 'bg-[#0a84ff]/15 border-l-4 border-[#0a84ff]' : 'hover:bg-white/5 border-l-4 border-transparent'}`;
        b.innerHTML = `
          ${imgHtml}
          <div class="min-w-0 flex-1">
            <div class="text-[14px] font-bold text-white leading-tight truncate">${esc(p.address || p.code)}</div>
            <div class="flex items-center gap-1.5 mt-1 flex-wrap">
              <span class="font-mono-code text-[10.5px] font-semibold text-[#64d2ff]">${esc(p.code)}</span>
              <span class="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-[#d1d1d6]">${esc(p.propertyType || 'Casa')}</span>
              <span class="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-[#aeaeb2]">${esc(p.mpStatus)}</span>
            </div>
            <div class="text-[11px] text-[#30d158] font-mono-code font-semibold truncate mt-0.5">${esc(priceTxt)} <span class="text-[#8e8e93] font-sans font-normal">· ${esc(p.location || '')}</span></div>
          </div>
          <div class="text-right shrink-0 space-y-0.5">
            <span class="block text-[10px] font-mono-code text-[#30d158] font-semibold">${m.totalInq} cons.</span>
            <span class="block text-[10px] text-[#98989d]">${(p.photos || []).filter(x => x.included).length} fotos</span>
          </div>`;
        b.addEventListener('click', () => {
          if (window.HadronPropTabs) { window.HadronPropTabs.open(p.id); return; } app.state.selectedId = p.id;
          document.getElementById('deleteConfirmBar')?.classList.add('hidden');
          app.renderAll();
          if (window.HadronAndroidUX && typeof window.HadronAndroidUX.openPropertyDetail === 'function') {
            window.HadronAndroidUX.openPropertyDetail();
          }
        });
        frag.appendChild(b);
      });
      listEl.innerHTML = '';
      listEl.appendChild(frag);
    }
  };
})();
