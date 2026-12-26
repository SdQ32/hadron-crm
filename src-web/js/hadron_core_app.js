/**
 * static/js/hadron_core_app.js — HADRON v0.9.0 Core Application Controller
 */
(function () {
      'use strict';

      // Global JS Error Capture -> Backend Diagnostic Log
      function reportClientError(source, message, detail) {
        try {
          fetch('/api/logs/client', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ level: 'ERROR', source, message: String(message || 'Error JS'), detail: String(detail || '') })
          }).catch(() => {});
        } catch (_) {}
      }
      window.addEventListener('error', (e) => reportClientError('window.onerror', e.message, `${e.filename}:${e.lineno}:${e.colno}`));
      window.addEventListener('unhandledrejection', (e) => reportClientError('unhandledrejection', e.reason?.message || String(e.reason), e.reason?.stack || ''));

      const CHANNELS = [
        { key: 'red_coincidencias', label: 'Coincidencias en la Red Inmobiliaria.' },
        { key: 'red_agentes', label: 'Consultas de la Red de Colegas.' },
        { key: 'otras_inmob', label: 'Consultas de otras inmobiliarias.' },
        { key: 'redes_email', label: 'E-mail, newsletter y redes sociales.' },
        { key: 'web', label: 'Consultas de la Web.' },
        { key: 'cartel', label: 'Consultas por cartel.' },
        { key: 'propios', label: 'Clientes propios.' }
      ];

      const state = {
        version: '1.0.0',
        tasks: [],
        business_goals: [],
        rigidPropertyTypes: ['Casa','Departamento','Terreno','Tipo casa PH','Quinta','Campo','Cochera','Local','Oficina','Galpón','Edificio','Emprendimiento','Fondo de Comercio','Hotel','Isla','Negocio Especial'],
        rigidOperationTypes: ['Venta','Alquiler','Alquiler Temporario','Remate'],
        nextRaizCode: 'RAIZ-0001',
        properties: [],
        clients: [],
        inquiries: [],
        weekly_activity: [],
        sold_records: [],
        speech_templates: [],
        selectedId: null,
        mainTab: 'propiedades',
        crmTab: 'clientes',
        viewMode: 'split',
        activeTab: 'datos',
        showDiscarded: false,
        isDirty: false,
        config: {}
      };
      let chartM = null, chartC = null, autosaveInterval = null, actionSaveTimer = null, activeJobId = null, jobPollTimer = null;
      let lastExportedPath = '';

      function esc(s) {
        return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      }

      function setLoading(show, title, sub, progressPct, stepText) {
        if (!show && window.HadronLoadingFX && typeof window.HadronLoadingFX.finish === 'function') window.HadronLoadingFX.finish();
        const el = document.getElementById('loadingOverlay');
        if (!el) return;
        el.classList.toggle('hidden', !show);
        el.classList.toggle('flex', show);
        if (title) {
          const tEl = document.getElementById('loadingTitle');
          if (tEl) tEl.textContent = title;
        }
        if (sub !== undefined && sub !== null) {
          const sEl = document.getElementById('loadingSub');
          if (sEl) sEl.textContent = sub;
        }
        const bar = document.getElementById('loadingProgressBar');
        const pctEl = document.getElementById('loadingProgressPct');
        const stepEl = document.getElementById('loadingProgressStep');
        if (bar) {
          if (typeof progressPct === 'number' && Number.isFinite(progressPct)) {
            const clamped = Math.max(0, Math.min(100, Math.round(progressPct)));
            bar.classList.remove('animate-indeterminate');
            bar.style.width = `${clamped}%`;
            if (pctEl) {
              pctEl.textContent = `${clamped}%`;
              pctEl.classList.remove('hidden');
            }
          } else {
            bar.classList.add('animate-indeterminate');
            bar.style.width = '';
            if (pctEl) pctEl.classList.add('hidden');
          }
        }
        if (stepEl) {
          if (stepText) {
            stepEl.textContent = stepText;
            stepEl.classList.remove('hidden');
          } else {
            stepEl.textContent = '';
            stepEl.classList.add('hidden');
          }
        }
      }
      window.HadronSetLoading = setLoading;

      function toast(msg, type = 'info') {
        const colors = { info: 'bg-[#2c2c2e] border-white/15 text-white', success: 'bg-[#1c3323] border-[#30d158]/40 text-[#30d158]', warn: 'bg-[#332914] border-[#ff9f0a]/40 text-[#ff9f0a]', error: 'bg-[#3a1917] border-[#ff453a]/40 text-[#ff6961]' };
        const el = document.createElement('div');
        el.className = `${colors[type] || colors.info} border px-4 py-2.5 rounded-xl shadow-2xl text-xs font-medium backdrop-blur-md`;
        el.textContent = msg;
        document.getElementById('toastBox').appendChild(el);
        setTimeout(() => el.remove(), 4200);
      }

      function daysBetween(d1, d2) {
        if (!d1 || !d2) return 0;
        const diff = Math.round((new Date(d2 + 'T00:00:00') - new Date(d1 + 'T00:00:00')) / 86400000);
        return isNaN(diff) ? 0 : Math.max(0, diff);
      }

      function getSplitPrices(p) {
        let usd = Number(p.priceUsd) || 0;
        let ars = Number(p.priceArs) || 0;
        if (!usd && !ars) {
          const raw = String(p.price || '');
          const digits = Number(String(p.mpNumericPrice || raw).replace(/[^\d]/g, '')) || 0;
          const isUsd = /U\$D|USD|US\$/i.test(raw) || String(p.mpCurrency || '').toUpperCase() === 'USD';
          const isArs = /ARS|AR\$/i.test(raw) || (!isUsd && raw.includes('$')) || String(p.mpCurrency || '').toUpperCase() === 'ARS';
          if (isArs && !/U\$D|USD|US\$/i.test(raw)) ars = digits;
          else if (digits) usd = digits;
        }
        return { usd, ars };
      }

      function formatPriceSummary(p) {
        const eff = window.HadronV5 ? window.HadronV5.resolveEffectivePrice(p) : { ...getSplitPrices(p), separateExpenses: 0, expCur: 'ARS' };
        const parts = [];
        if (eff.usd > 0) parts.push('U$D ' + eff.usd.toLocaleString('es-AR'));
        if (eff.ars > 0) parts.push('$ ' + eff.ars.toLocaleString('es-AR') + ' ARS');
        if (eff.separateExpenses > 0) parts.push(`+ Exp. ${eff.expCur === 'USD' ? 'U$D ' : '$ '}${eff.separateExpenses.toLocaleString('es-AR')}`);
        return parts.length ? parts.join(' · ') : (p.price || 'Consultar');
      }

      function matchesPriceFilter(p, cur, minStr, maxStr) {
        const { usd, ars } = getSplitPrices(p);
        const minV = minStr !== '' ? Number(minStr) : null;
        const maxV = maxStr !== '' ? Number(maxStr) : null;
        if (cur === 'USD') {
          if (usd <= 0) return false;
          if (minV !== null && !Number.isNaN(minV) && usd < minV) return false;
          if (maxV !== null && !Number.isNaN(maxV) && usd > maxV) return false;
          return true;
        }
        if (cur === 'ARS') {
          if (ars <= 0) return false;
          if (minV !== null && !Number.isNaN(minV) && ars < minV) return false;
          if (maxV !== null && !Number.isNaN(maxV) && ars > maxV) return false;
          return true;
        }
        if ((minV !== null && !Number.isNaN(minV)) || (maxV !== null && !Number.isNaN(maxV))) {
          const activeVal = usd > 0 ? usd : ars;
          if (activeVal <= 0) return false;
          if (minV !== null && !Number.isNaN(minV) && activeVal < minV) return false;
          if (maxV !== null && !Number.isNaN(maxV) && activeVal > maxV) return false;
        }
        return true;
      }

      function computeMetrics(prop) {
        const t = prop.tracking || {};
        if (Array.isArray(t.visitPeriods)) {
          t.visitPeriods.sort((a, b) => String(a.from || '9999-99-99').localeCompare(String(b.from || '9999-99-99')) || String(a.to || '9999-99-99').localeCompare(String(b.to || '9999-99-99')));
        }
        const vps = (t.visitPeriods || []).map((vp, i, arr) => {
          const days = daysBetween(vp.from, vp.to);
          const count = Number(vp.count) || 0;
          const prev = i > 0 ? (Number(arr[i - 1].count) || 0) : null;
          const source = String(vp.source || 'General').trim() || 'General';
          return { from: vp.from, to: vp.to, source, days, count, delta: prev !== null ? count - prev : null };
        });
        const vpBySource = {};
        const vpMonthMap = {};
        vps.forEach((vp) => {
          vpBySource[vp.source] = (vpBySource[vp.source] || 0) + vp.count;
          const ym = String(vp.from || vp.to || '').slice(0, 7);
          if (/^\d{4}-\d{2}$/.test(ym)) {
            if (!vpMonthMap[ym]) vpMonthMap[ym] = { ym, total: 0, bySource: {} };
            vpMonthMap[ym].total += vp.count;
            vpMonthMap[ym].bySource[vp.source] = (vpMonthMap[ym].bySource[vp.source] || 0) + vp.count;
          }
        });
        const vpMonthlyCompare = Object.values(vpMonthMap)
          .sort((a, b) => a.ym.localeCompare(b.ym))
          .map((row, idx, arr) => {
            const prevTotal = idx > 0 ? arr[idx - 1].total : null;
            const delta = prevTotal !== null ? row.total - prevTotal : null;
            const pct = (prevTotal !== null && prevTotal > 0) ? ((delta / prevTotal) * 100) : null;
            return { ...row, prevTotal, delta, pct };
          });
        let totalDays = vps.reduce((a, b) => a + b.days, 0);
        if (!totalDays && t.startDate) totalDays = Math.max(1, daysBetween(t.startDate, new Date().toISOString().slice(0, 10)));
        const lastVisits = vps.length ? vps[vps.length - 1].count : 0;
        const prevVisits = vps.length > 1 ? vps.slice(0, -1).reduce((a, b) => a + b.count, 0) : 0;
        const totalVisits = lastVisits + prevVisits;

        const chMap = t.channels || {};
        let totLm = 0, totPa = 0;
        const chRows = CHANNELS.map(c => {
          const lm = Number(chMap[c.key]?.lastMonth) || 0;
          const pa = Number(chMap[c.key]?.prevAccum) || 0;
          totLm += lm; totPa += pa;
          return { key: c.key, label: c.label, lm, pa, total: lm + pa };
        });
        const totalInq = totLm + totPa;
        chRows.forEach(r => r.pct = totalInq > 0 ? (r.total / totalInq) * 100 : 0);
        const monthly = t.monthly || [];
        const totalShowings = monthly.reduce((a, b) => a + (Number(b.showings) || 0), 0);
        const appP = Number(t.appraisedPrice) || 0;
        const pubP = Number(t.publishedPrice) || 0;
        const excedido = (appP > 0 && pubP > 0) ? ((pubP - appP) / appP) * 100 : 0;
        return { vps, vpBySource, vpMonthlyCompare, totalDays, lastVisits, prevVisits, totalVisits, clicksDay: totalDays > 0 ? totalVisits / totalDays : 0, chRows, totLm, totPa, totalInq, monthly, totalShowings, excedido };
      }

      let hudFadeTimer = null;
      function showStatusHud(fadeAfterMs) {
        const hud = document.getElementById('hadronStatusHud');
        if (!hud) return;
        clearTimeout(hudFadeTimer);
        hud.classList.remove('hud-faded');
        if (fadeAfterMs > 0) {
          hudFadeTimer = setTimeout(() => hud.classList.add('hud-faded'), fadeAfterMs);
        }
      }

      function markDirty() {
        state.isDirty = true;
        showStatusHud(0);
        document.getElementById('saveDot').className = 'w-1.5 h-1.5 rounded-full bg-[#ff9f0a] animate-pulse';
        document.getElementById('saveText').textContent = 'Guardando...';
        clearTimeout(actionSaveTimer);
        actionSaveTimer = setTimeout(() => saveStateToDisk(false), 600);
      }

      async function saveStateToDisk(createBackup) {
        try {
          const r = await fetch('/api/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              properties: state.properties,
              clients: state.clients,
              inquiries: state.inquiries,
              weekly_activity: state.weekly_activity,
              sold_records: state.sold_records,
              speech_templates: state.speech_templates,
              tasks: state.tasks,
              business_goals: state.business_goals,
              spell_custom_dict: (window.HadronSpellcheck && typeof window.HadronSpellcheck.getCustomDict === 'function')
                ? window.HadronSpellcheck.getCustomDict()
                : (Array.isArray(state.spell_custom_dict) ? state.spell_custom_dict : []),
              create_backup: Boolean(createBackup)
            })
          });
          if (!r.ok) throw new Error('Error guardando en SQLite');
          state.isDirty = false;
          const now = new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
          document.getElementById('saveDot').className = 'w-1.5 h-1.5 rounded-full bg-[#30d158]';
          document.getElementById('saveText').textContent = `Guardado ${now}`;
          showStatusHud(2600);
          if (createBackup) toast('Base de datos y respaldo guardados en disco.', 'success');
        } catch (err) {
          reportClientError('saveStateToDisk', err.message, '');
          toast('Error al guardar: ' + err.message, 'error');
        }
      }

      async function loadFromBackend() {
        setLoading(true, 'Cargando CRM Inmobiliario v4.0...', 'Inicializando base SQLite');
        try {
          const r = await fetch('/api/state');
          const d = await r.json();
          state.version = d.version || '4.0';
          state.config = d.config || {};
          state.properties = d.properties || [];
          state.clients = d.clients || [];
          state.inquiries = d.inquiries || [];
          state.weekly_activity = d.weekly_activity || [];
          state.sold_records = d.sold_records || [];
          state.speech_templates = d.speech_templates || [];
          state.tasks = d.tasks || [];
          state.business_goals = d.business_goals || [];
          if (window.HadronSpellcheck?.importCustomDict) {
            const backendDict = Array.isArray(d.spell_custom_dict) ? d.spell_custom_dict : [];
            const localDict = typeof window.HadronSpellcheck.getCustomDict === 'function' ? window.HadronSpellcheck.getCustomDict() : [];
            if (backendDict.length) {
              window.HadronSpellcheck.importCustomDict(backendDict, false);
            }
            const mergedDict = typeof window.HadronSpellcheck.getCustomDict === 'function' ? window.HadronSpellcheck.getCustomDict() : backendDict;
            state.spell_custom_dict = mergedDict;
            if (localDict.length > backendDict.length) {
              state.isDirty = true;
            }
          } else {
            state.spell_custom_dict = Array.isArray(d.spell_custom_dict) ? d.spell_custom_dict : [];
          }
          if (d.rigid_property_types) state.rigidPropertyTypes = d.rigid_property_types;
          if (d.rigid_operation_types) state.rigidOperationTypes = d.rigid_operation_types;
          if (d.next_raiz_code) state.nextRaizCode = d.next_raiz_code;
          setTimeout(() => window.HadronSIG?.preloadMissingCoords?.(state.properties || []), 1200);
          populateRigidSelects();
          if (window.HadronNotes && typeof window.HadronNotes.loadNotes === 'function') {
            try { await window.HadronNotes.loadNotes(); } catch (_) {}
          }
          document.getElementById('appVersionBadge').textContent = 'v' + state.version;
          document.getElementById('brandStatusTooltip').title = `Proyecto: hadron (RAÍZ) v${state.version} · ${d.workspace_dir || ''}`;
          document.getElementById('workspacePathLabel').textContent = d.workspace_dir || '';
          const applyConfigToUi = (cfg) => {
            const c = cfg || {};
            const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val ?? ''; };
            setVal('cfgBaseUrl', c.base_url || '');
            setVal('cfgAgencyPrefix', c.agency_code_prefix || '');
            setVal('cfgApiKey', c.gemini_api_key || '');
            setVal('cfgModel', (c.gemini_model && c.gemini_model !== 'gemini-3.5-flash-lite') ? c.gemini_model : 'gemini-2.5-flash');
            setVal('cfgAutosave', c.autosave_seconds || 30);
            if (c.broker_agency !== undefined && c.broker_agency !== null && String(c.broker_agency).trim()) {
              setVal('cfgBrokerAgency', c.broker_agency);
              localStorage.setItem('hadron_pdf_broker_agency', String(c.broker_agency).trim());
            }
            if (c.broker_credential !== undefined && c.broker_credential !== null && String(c.broker_credential).trim()) {
              setVal('cfgBrokerCredential', c.broker_credential);
              localStorage.setItem('hadron_pdf_broker_credential', String(c.broker_credential).trim());
            }
            if (typeof c.pdf_include_broker === 'boolean') {
              const cb = document.getElementById('cfgPdfIncludeBroker');
              if (cb) cb.checked = c.pdf_include_broker;
              localStorage.setItem('hadron_pdf_include_broker', c.pdf_include_broker ? 'true' : 'false');
            }
            if (window.HadronExternalCrm && typeof window.HadronExternalCrm.syncFromConfig === 'function') {
              window.HadronExternalCrm.syncFromConfig(c.external_crms || []);
            }
          };
          window.HadronApplyConfigToUi = applyConfigToUi;
          applyConfigToUi(state.config);
      window.HadronResolvePropertyOrigin = (prop) => {
        if (!prop) return 'Vendedor directo';
        const prefRaw = String((state.config && state.config.agency_code_prefix) || '').trim().toUpperCase();
        const prefBase = prefRaw.replace(/-+$/, '');
        const codeUp = String(prop.code || '').trim().toUpperCase();
        if (prefBase && (codeUp.startsWith(prefBase + '-') || codeUp.startsWith(prefRaw) || codeUp === prefBase)) {
          return 'Inmobiliaria propia';
        }
        if (prop.propertyOrigin && prop.propertyOrigin !== 'Vendedor directo' && prop.propertyOrigin !== 'Inmobiliaria propia') return prop.propertyOrigin;
        const pLow = String(prop.sourcePortal || '').toLowerCase();
        const uLow = String(prop.url || '').toLowerCase();
        if (/(zonaprop|adinco|argenprop|propia|inmobiliaria)/i.test(pLow + ' ' + uLow)) return 'Red de corredores';
        return 'Vendedor directo';
      };

          document.getElementById('cfgApiKey').value = state.config.gemini_api_key || '';
          document.getElementById('cfgModel').value = (state.config.gemini_model && state.config.gemini_model !== 'gemini-3.5-flash-lite') ? state.config.gemini_model : 'gemini-2.5-flash';
          document.getElementById('cfgAutosave').value = state.config.autosave_seconds || 30;
          if (!state.selectedId && state.properties.length) state.selectedId = state.properties[0].id;
          clearInterval(autosaveInterval);
          autosaveInterval = setInterval(() => { if (state.isDirty) saveStateToDisk(false); }, Math.max(10, Number(state.config.autosave_seconds) || 30) * 1000);
          renderAll();
        } catch (err) {
          toast('Error cargando estado: ' + err.message, 'error');
        } finally {
          setLoading(false);
        }
      }

      // ---------- MAIN NAVIGATION ----------
      function updateMainNavUnderline() {
        const nav = document.getElementById('mainNavBar');
        const line = document.getElementById('mainNavUnderline');
        const activeBtn = nav ? nav.querySelector('.main-tab-btn.active') : null;
        if (!nav || !line || !activeBtn) return;
        const navRect = nav.getBoundingClientRect();
        const btnRect = activeBtn.getBoundingClientRect();
        line.style.width = `${btnRect.width}px`;
        line.style.transform = `translateX(${btnRect.left - navRect.left}px)`;
      }
      window.addEventListener('resize', updateMainNavUnderline);
      setTimeout(() => { updateMainNavUnderline(); showStatusHud(3200); }, 180);

      // Columna derecha (Proyecto de Negocios + Tareas): estado global persistente al cambiar de pestañas
      let rightRailHidden = false;
      try { rightRailHidden = localStorage.getItem('hadron_right_rail_hidden') === '1'; } catch (_) {}
      function applyRightRailVisibility() {
        const rail = document.getElementById('rightRailColumn');
        const btn = document.getElementById('btnToggleRightRail');
        if (!rail) return;
        rail.classList.remove('hidden');
        rail.classList.toggle('hadron-rail-collapsed', rightRailHidden);
        if (btn) {
          btn.setAttribute('aria-pressed', String(!rightRailHidden));
          btn.classList.toggle('text-[#0a84ff]', !rightRailHidden);
          btn.classList.toggle('border-[#0a84ff]/40', !rightRailHidden);
        }
      }
      document.getElementById('btnToggleRightRail')?.addEventListener('click', () => {
        rightRailHidden = !rightRailHidden;
        try { localStorage.setItem('hadron_right_rail_hidden', rightRailHidden ? '1' : '0'); } catch (_) {}
        applyRightRailVisibility();
      });

      // Menú contextual (⋮) de acciones secundarias en ficha de propiedad
      const propMoreBtn = document.getElementById('btnPropMoreMenu');
      const propMoreDrop = document.getElementById('propMoreDropdown');
      if (propMoreBtn && propMoreDrop) {
        propMoreBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          propMoreDrop.classList.toggle('hidden');
        });
        propMoreDrop.addEventListener('click', () => propMoreDrop.classList.add('hidden'));
        document.addEventListener('click', (e) => {
          if (!propMoreDrop.classList.contains('hidden') && !propMoreDrop.contains(e.target) && e.target !== propMoreBtn) {
            propMoreDrop.classList.add('hidden');
          }
        });
      }

      function switchMainTab(tab) {
        if (tab === 'subida' || tab === 'exportaciones') tab = 'archivos';
        state.mainTab = tab;
        document.querySelectorAll('.main-tab-btn').forEach(b => b.classList.toggle('active', b.dataset.mainTab === tab));
        requestAnimationFrame(updateMainNavUnderline);
        document.getElementById('sectionPropiedades').classList.toggle('hidden', tab !== 'propiedades');
        document.getElementById('sectionCalendario').classList.toggle('hidden', tab !== 'calendario');
        document.getElementById('sectionCrm').classList.toggle('hidden', tab !== 'crm');
        document.getElementById('sectionArchivos').classList.toggle('hidden', tab !== 'archivos');
        const secNotas = document.getElementById('sectionNotas');
        if (secNotas) secNotas.classList.toggle('hidden', tab !== 'notas');
        applyRightRailVisibility();
        if (tab === 'calendario' && window.HadronV6 && window.HadronV6.renderCalendar) window.HadronV6.renderCalendar();
        if (tab === 'crm') renderCrm();
        if (tab === 'archivos') refreshLogs();
        if (tab === 'propiedades') renderInspector();
        if (tab === 'notas' && window.HadronNotes) window.HadronNotes.refresh();
      }
      applyRightRailVisibility();
      document.querySelectorAll('.main-tab-btn').forEach(b => b.addEventListener('click', () => switchMainTab(b.dataset.mainTab)));

      function switchCrmTab(tab) {
        state.crmTab = tab;
        document.querySelectorAll('.crm-tab-btn').forEach(b => b.classList.toggle('active', b.dataset.crmTab === tab));
        ['clientes', 'consultas', 'agenda', 'vendido', 'speech'].forEach(k => {
          document.getElementById('crm' + k.charAt(0).toUpperCase() + k.slice(1)).classList.toggle('hidden', k !== tab);
        });
        renderCrm();
        if (tab === 'agenda' && window.HadronV65 && window.HadronV65.renderWeeklyMonthSelector) window.HadronV65.renderWeeklyMonthSelector();
      }
      document.querySelectorAll('.crm-tab-btn').forEach(b => b.addEventListener('click', () => switchCrmTab(b.dataset.crmTab)));

      // ---------- RENDER PROPIEDADES ----------
      function populateRigidSelects() {
        const ptOpts = state.rigidPropertyTypes.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
        const opOpts = state.rigidOperationTypes.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
        ['fPropType', 'npPropType'].forEach(id => { const el = document.getElementById(id); if (el) el.innerHTML = ptOpts; });
        ['fOpType', 'npOpType'].forEach(id => { const el = document.getElementById(id); if (el) el.innerHTML = opOpts; });
      }

      function refreshRelationalDatalists() {
        const dlC = document.getElementById('dlClients');
        if (dlC) dlC.innerHTML = state.clients.map(c => `<option value="${esc(c.name)}">${esc(c.rating || 'B')} · ${esc(c.phone || '')}</option>`).join('');
        const dlP = document.getElementById('dlProperties');
        if (dlP) dlP.innerHTML = state.properties.map(p => `<option value="${esc(p.code)}">${esc(p.address)} (${esc(formatPriceSummary(p))})</option>`).join('');
        const dlAvail = document.getElementById('dlAvailableForSale');
        if (dlAvail) {
          const soldCodes = new Set((state.sold_records || []).map(s => String(s.code || '').toUpperCase()));
          dlAvail.innerHTML = state.properties.filter(p => !soldCodes.has(String(p.code || '').toUpperCase()))
            .map(p => `<option value="${esc(p.code)}">${esc(p.address)} (${esc(formatPriceSummary(p))})</option>`).join('');
        }
      }

      // HADRON v1.4.0 — Motor de pestañas múltiples para Fichas de Propiedades (estilo Notas)
      window.HadronPropTabs = (() => {
        const STORE_KEY = 'hadron_prop_open_tabs_v1';
        let openIds = [];
        try {
          const saved = JSON.parse(sessionStorage.getItem(STORE_KEY) || '[]');
          if (Array.isArray(saved)) openIds = saved.map(String);
        } catch (_) {}

        const persist = () => {
          try { sessionStorage.setItem(STORE_KEY, JSON.stringify(openIds)); } catch (_) {}
        };

        const syncAndRender = () => {
          const validIds = new Set((state.properties || []).map(p => String(p.id)));
          openIds = openIds.filter(id => validIds.has(String(id)));
          if (state.selectedId && validIds.has(String(state.selectedId)) && !openIds.includes(String(state.selectedId))) {
            openIds.push(String(state.selectedId));
          }
          persist();
          const bar = document.getElementById('propTabsBar');
          if (!bar) return;
          if (!openIds.length || state.viewMode !== 'split') {
            bar.classList.add('hidden');
            bar.innerHTML = '';
            return;
          }
          bar.classList.remove('hidden');
          bar.innerHTML = openIds.map(id => {
            const p = (state.properties || []).find(x => String(x.id) === String(id));
            if (!p) return '';
            const active = String(state.selectedId) === String(id);
            const label = p.address || p.code || 'Propiedad';
            return `<div class="hadron-entity-tab ${active ? 'active' : ''}" data-prop-tab="${esc(id)}" title="${esc(p.code + ' · ' + label)}">
              <span class="font-mono-code text-[10px] text-[#64d2ff] shrink-0">${esc(p.code || '')}</span>
              <span class="truncate">${esc(label)}</span>
              <button type="button" class="hadron-entity-tab-close" data-prop-tab-close="${esc(id)}" title="Cerrar pestaña">×</button>
            </div>`;
          }).join('');

          bar.querySelectorAll('[data-prop-tab]').forEach(tabEl => {
            tabEl.addEventListener('click', (e) => {
              const insp = document.getElementById('inspectorContent');
              if (insp && !e.target.closest('[data-prop-tab-close]')) {
                insp.classList.remove('hadron-tab-panel-reveal');
                void insp.offsetWidth;
                insp.classList.add('hadron-tab-panel-reveal');
              }
              if (e.target.closest('[data-prop-tab-close]')) return;
              const id = tabEl.dataset.propTab;
              state.selectedId = id;
              document.getElementById('deleteConfirmBar')?.classList.add('hidden');
              renderAll();
            });
          });
          bar.querySelectorAll('[data-prop-tab-close]').forEach(btn => {
            btn.addEventListener('click', (e) => {
              e.stopPropagation();
              close(btn.dataset.propTabClose);
            });
          });
        };

        const open = (propId, opts) => {
          if (!propId) return;
          const sid = String(propId);
          if (!openIds.includes(sid)) openIds.push(sid);
          state.selectedId = sid;
          if (opts && opts.switchToSplit) state.viewMode = 'split';
          document.getElementById('deleteConfirmBar')?.classList.add('hidden');
          persist();
          renderAll();
        };

        const openMany = (propIds) => {
          const list = Array.from(propIds || []).map(String).filter(Boolean);
          if (!list.length) return;
          list.forEach(id => { if (!openIds.includes(id)) openIds.push(id); });
          state.selectedId = list[0];
          state.viewMode = 'split';
          document.getElementById('deleteConfirmBar')?.classList.add('hidden');
          persist();
          renderAll();
        };

        const close = (propId) => {
          const sid = String(propId);
          const idx = openIds.indexOf(sid);
          if (idx === -1) return;
          openIds.splice(idx, 1);
          if (String(state.selectedId) === sid) {
            state.selectedId = openIds[idx] || openIds[idx - 1] || null;
          }
          persist();
          renderAll();
        };

        return { open, openMany, close, syncAndRender, getOpenIds: () => [...openIds] };
      })();

      function renderAll() {
        refreshRelationalDatalists();
        const elStatProps = document.getElementById('statProps');
        if (elStatProps) elStatProps.textContent = String(state.properties.length);
        const elStatPhotos = document.getElementById('statPhotos');
        if (elStatPhotos) elStatPhotos.textContent = String(state.properties.reduce((a, p) => a + (p.photos || []).filter(ph => ph.included).length, 0));
        const elStatInq = document.getElementById('statInquiries');
        if (elStatInq) elStatInq.textContent = String(state.properties.reduce((a, p) => a + computeMetrics(p).totalInq, 0));
        const elStatPub = document.getElementById('statPublished');
        if (elStatPub) elStatPub.textContent = String(state.properties.filter(p => p.mpStatus === 'Publicado').length);

        document.getElementById('workspaceSplit').classList.toggle('hidden', state.viewMode !== 'split');
        document.getElementById('workspaceTable').classList.toggle('hidden', state.viewMode !== 'table');
        document.querySelectorAll('.view-mode-btn').forEach(x => x.classList.toggle('active', x.dataset.viewMode === state.viewMode));
        if (window.HadronShortcutsUX?.syncDropdownActiveStates) window.HadronShortcutsUX.syncDropdownActiveStates();

        if (window.HadronPropTabs) window.HadronPropTabs.syncAndRender();
        renderQueue();
        renderInspector();
        renderDatabaseTable();
        if (state.mainTab === 'crm') renderCrm();
        if (window.HadronV5) window.HadronV5.renderRightRail();
      }

      function renderQueue() {
        if (window.HadronV66 && window.HadronV66.renderQueueWithPhotos) { window.HadronV66.renderQueueWithPhotos(); return; }
        const q = (document.getElementById('searchInput')?.value || '').trim();
        const filtered = (window.HadronV8Search && window.HadronV8Search.searchProperties)
          ? window.HadronV8Search.searchProperties(state.properties, q)
          : state.properties;

        document.getElementById('queueCount').textContent = `${filtered.length}/${state.properties.length}`;
        const listEl = document.getElementById('propertyList');
        listEl.innerHTML = '';
        if (!filtered.length) { listEl.innerHTML = '<p class="p-6 text-xs text-[#98989d] text-center">Sin coincidencias.</p>'; return; }

        filtered.forEach(p => {
          const m = computeMetrics(p);
          const b = document.createElement('button');
          b.type = 'button';
          const active = p.id === state.selectedId;
          b.className = `w-full text-left px-4 py-3 flex items-start justify-between gap-2 transition-colors ${active ? 'bg-[#0a84ff]/15 border-l-4 border-[#0a84ff]' : 'hover:bg-white/5 border-l-4 border-transparent'}`;
          b.innerHTML = `
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="font-mono-code text-[11px] font-bold text-[#64d2ff]">${esc(p.code)}</span>
                <span class="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-[#d1d1d6]">${esc(p.mpStatus)}</span>
              </div>
              <div class="text-xs font-semibold text-white truncate mt-0.5">${esc(p.address)}</div>
              <div class="text-[11px] text-[#98989d] truncate">${esc((p.tracking && p.tracking.owner) || p.type)} · ${esc(formatPriceSummary(p))}</div>
            </div>
            <div class="text-right shrink-0 space-y-0.5">
              <span class="block text-[10px] font-mono-code text-[#30d158] font-semibold">${m.totalInq} cons.</span>
              <span class="block text-[10px] text-[#98989d]">${(p.photos || []).filter(x => x.included).length} fotos</span>
            </div>`;
          b.addEventListener('click', () => { if (window.HadronPropTabs) window.HadronPropTabs.open(p.id); else { state.selectedId = p.id; document.getElementById('deleteConfirmBar').classList.add('hidden'); renderAll(); } });
          listEl.appendChild(b);
        });
      }

      function renderInspector() {
        const prop = state.properties.find(p => p.id === state.selectedId);
        document.getElementById('emptyState').classList.toggle('hidden', !!prop);
        document.getElementById('inspectorContent').classList.toggle('hidden', !prop);
        if (!prop) return;

        const m = computeMetrics(prop);
        const t = prop.tracking || (prop.tracking = { visitPeriods: [], channels: {}, monthly: [] });
        if (!prop.docsChecklist) prop.docsChecklist = { autorizacion: false, escritura: false, dni: false, mensura: false, construccion: false, impuestos: false };

        document.getElementById('inspCode').textContent = prop.code;
        document.getElementById('inspSource').textContent = prop.sourceType || 'Local';
        document.getElementById('inspFolder').textContent = (prop.folderName || '') + '/';
        document.getElementById('inspTitle').textContent = `${prop.type} · ${prop.address}`;
        document.getElementById('btnOpenWeb').href = prop.url || '#';

        // KPIs
        document.getElementById('kpiDays').textContent = String(m.totalDays);
        document.getElementById('kpiVisits').textContent = m.totalVisits.toLocaleString('es-AR');
        document.getElementById('kpiClicksDay').textContent = `${m.clicksDay.toFixed(2)} clics/día`;
        document.getElementById('kpiInq').textContent = String(m.totalInq);
        document.getElementById('kpiShowings').textContent = String(m.totalShowings);
        document.getElementById('kpiExcedido').textContent = `${m.excedido > 0 ? '+' : ''}${m.excedido.toFixed(1)}%`;

        // Tracking inputs
        document.getElementById('trkOwner').value = t.owner || '';
        document.getElementById('trkStart').value = t.startDate || '';
        document.getElementById('trkEnd').value = t.endDate || '';
        document.getElementById('trkAppraised').value = t.appraisedPrice || '';
        document.getElementById('trkPublished').value = t.publishedPrice || '';
        document.getElementById('trkReserves').value = t.reserves || 0;
        document.getElementById('trkAuthType').value = t.authType || 'Exclusiva';
        document.getElementById('trkSign').value = t.signPlaced || 'SI';
        document.getElementById('trkStatus').value = t.marketStatus || 'Activa';

        // Visit periods table (with origin) + monthly comparison
        const vpBody = document.getElementById('vpList');
        vpBody.innerHTML = m.vps.length
          ? m.vps.map((vp, i) => `<tr><td class="py-1.5 px-2 font-mono-code text-white">${esc(vp.from)}</td><td class="py-1.5 px-2 font-mono-code text-white">${esc(vp.to)}</td><td class="py-1.5 px-2"><span class="px-1.5 py-0.5 rounded-md bg-white/[0.06] border border-white/10 text-[10.5px] text-[#e5e5ea]">${esc(vp.source || 'General')}</span></td><td class="py-1.5 px-2 text-right font-mono-code">${vp.days}</td><td class="py-1.5 px-2 text-right font-mono-code font-semibold text-[#64d2ff]">${vp.count}</td><td class="py-1.5 px-2 text-right font-mono-code ${vp.delta < 0 ? 'text-[#ff453a]' : 'text-[#30d158]'}">${vp.delta !== null ? (vp.delta > 0 ? '+' + vp.delta : vp.delta) : '—'}</td><td class="py-1.5 px-2 text-center"><button type="button" data-del-vp="${i}" class="text-[#ff453a] font-bold">×</button></td></tr>`).join('')
          : '<tr><td colspan="7" class="py-3 text-center text-[#98989d]">Sin períodos cargados</td></tr>';
        vpBody.querySelectorAll('[data-del-vp]').forEach(btn => btn.addEventListener('click', () => { t.visitPeriods.splice(Number(btn.dataset.delVp), 1); markDirty(); renderAll(); }));

        const vpSummaryEl = document.getElementById('vpMonthlySummary');
        if (vpSummaryEl) {
          if (!m.vps.length) {
            vpSummaryEl.classList.add('hidden');
            vpSummaryEl.innerHTML = '';
          } else {
            vpSummaryEl.classList.remove('hidden');
            const srcEntries = Object.entries(m.vpBySource || {}).sort((a, b) => b[1] - a[1]);
            const srcChips = srcEntries.map(([src, cnt]) => {
              const share = m.totalVisits > 0 ? Math.round((cnt / m.totalVisits) * 100) : 0;
              return `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white/[0.05] border border-white/10 text-[11px]"><span class="text-[#d1d1d6]">${esc(src)}</span><strong class="font-mono-code text-[#64d2ff]">${cnt}</strong><span class="text-[10px] text-[#8e8e93]">(${share}%)</span></span>`;
            }).join('');
            const monthNames = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
            const monthRows = (m.vpMonthlyCompare || []).map((row) => {
              const [yy, mm] = row.ym.split('-');
              const mLbl = `${monthNames[Math.max(0, (parseInt(mm, 10) || 1) - 1)]} ${yy}`;
              const breakdown = Object.entries(row.bySource || {}).map(([s, c]) => `${esc(s)}: ${c}`).join(' · ');
              let cmpHtml = '<span class="text-[#8e8e93]">Mes base</span>';
              if (row.delta !== null) {
                const sign = row.delta > 0 ? '+' : '';
                const pctTxt = row.pct !== null ? ` (${sign}${row.pct.toFixed(0)}%)` : '';
                const cls = row.delta > 0 ? 'text-[#30d158]' : (row.delta < 0 ? 'text-[#ff453a]' : 'text-[#98989d]');
                cmpHtml = `<span class="font-mono-code font-semibold ${cls}">${sign}${row.delta}${pctTxt} vs mes ant.</span>`;
              }
              return `<div class="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-black/25 border border-white/5 text-[11px]"><div class="flex items-center gap-2"><span class="font-mono-code font-bold text-white">${mLbl}</span><span class="text-[#98989d]">${breakdown}</span></div><div class="flex items-center gap-3"><span class="font-mono-code font-bold text-[#64d2ff]">Total: ${row.total}</span>${cmpHtml}</div></div>`;
            }).join('');
            vpSummaryEl.innerHTML = `
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="text-[11px] font-semibold uppercase tracking-wider text-[#98989d]">Totales por origen</div>
                <div class="text-xs font-mono-code font-bold text-white">Total acumulado: <span class="text-[#64d2ff]">${m.totalVisits.toLocaleString('es-AR')}</span> visitas</div>
              </div>
              <div class="flex flex-wrap gap-1.5">${srcChips}</div>
              ${monthRows ? `<div class="space-y-1 pt-1"><div class="text-[11px] font-semibold uppercase tracking-wider text-[#98989d]">Comparativa mensual (suma de todos los orígenes)</div>${monthRows}</div>` : ''}
            `;
          }
        }

        // Helper local: actualiza KPIs, totales de tabla y gráficos Chart.js sin destruir los <input> enfocados
        const syncTrackingVisualsInPlace = () => {
          const curM = computeMetrics(prop);
          document.getElementById('kpiInq').textContent = String(curM.totalInq);
          document.getElementById('kpiShowings').textContent = String(curM.totalShowings);
          curM.chRows.forEach(r => {
            const totEl = chBody.querySelector(`[data-ch-total="${r.key}"]`);
            const pctEl = chBody.querySelector(`[data-ch-pct="${r.key}"]`);
            if (totEl) totEl.textContent = String(r.total);
            if (pctEl) pctEl.textContent = `${Math.round(r.pct)}%`;
          });
          const totLmEl = chBody.querySelector('[data-ch-sum="lm"]');
          const totPaEl = chBody.querySelector('[data-ch-sum="pa"]');
          const totAllEl = chBody.querySelector('[data-ch-sum="all"]');
          if (totLmEl) totLmEl.textContent = String(curM.totLm);
          if (totPaEl) totPaEl.textContent = String(curM.totPa);
          if (totAllEl) totAllEl.textContent = String(curM.totalInq);
          if (chartM) {
            chartM.data.labels = curM.monthly.map(x => x.month);
            chartM.data.datasets[0].data = curM.monthly.map(x => Number(x.inquiries) || 0);
            chartM.data.datasets[1].data = curM.monthly.map(x => Number(x.showings) || 0);
            chartM.update('none');
          }
          if (chartC) {
            chartC.data.datasets[0].data = curM.chRows.map(r => Math.round(r.pct));
            chartC.update('none');
          }
        };

        // Channels table
        const chBody = document.getElementById('channelsList');
        chBody.innerHTML = m.chRows.map(r => `<tr><td class="py-1.5 px-1 text-[#d1d1d6]">${esc(r.label)}</td><td class="py-1 px-1"><input type="number" min="0" data-ch="${r.key}" data-f="lastMonth" value="${r.lm}" class="cu-input w-12 px-1 py-0.5 text-center font-mono-code text-xs" /></td><td class="py-1 px-1"><input type="number" min="0" data-ch="${r.key}" data-f="prevAccum" value="${r.pa}" class="cu-input w-12 px-1 py-0.5 text-center font-mono-code text-xs" /></td><td data-ch-total="${r.key}" class="py-1.5 px-1 text-right font-mono-code font-semibold text-white">${r.total}</td><td data-ch-pct="${r.key}" class="py-1.5 px-1 text-right font-mono-code text-[#64d2ff]">${Math.round(r.pct)}%</td></tr>`).join('') +
          `<tr class="bg-white/5 font-bold"><td class="py-1.5 px-1 text-white">TOTAL</td><td data-ch-sum="lm" class="py-1.5 px-1 text-center font-mono-code">${m.totLm}</td><td data-ch-sum="pa" class="py-1.5 px-1 text-center font-mono-code">${m.totPa}</td><td data-ch-sum="all" class="py-1.5 px-1 text-right font-mono-code text-[#30d158]">${m.totalInq}</td><td class="py-1.5 px-1 text-right font-mono-code">100%</td></tr>`;
        chBody.querySelectorAll('input').forEach(inp => inp.addEventListener('input', e => {
          t.channels = t.channels || {};
          t.channels[e.target.dataset.ch] = t.channels[e.target.dataset.ch] || { lastMonth: 0, prevAccum: 0 };
          t.channels[e.target.dataset.ch][e.target.dataset.f] = Math.max(0, Number(e.target.value) || 0);
          markDirty();
          syncTrackingVisualsInPlace();
        }));

        // Monthly table (sin re-render destructivo al escribir)
        const moBody = document.getElementById('monthlyList');
        moBody.innerHTML = m.monthly.map((mo, i) => `<tr><td class="py-1 px-1"><input type="text" data-mo="${i}" data-mf="month" value="${esc(mo.month)}" class="cu-input w-full px-1.5 py-0.5 text-xs" /></td><td class="py-1 px-1"><input type="number" min="0" data-mo="${i}" data-mf="inquiries" value="${mo.inquiries || 0}" class="cu-input w-14 px-1 py-0.5 text-center font-mono-code text-xs" /></td><td class="py-1 px-1"><input type="number" min="0" data-mo="${i}" data-mf="showings" value="${mo.showings || 0}" class="cu-input w-14 px-1 py-0.5 text-center font-mono-code text-xs" /></td><td class="py-1 px-1 text-center"><button type="button" data-del-mo="${i}" class="text-[#ff453a] font-bold">×</button></td></tr>`).join('');
        moBody.querySelectorAll('input').forEach(inp => inp.addEventListener('input', e => {
          const idx = Number(e.target.dataset.mo), f = e.target.dataset.mf;
          t.monthly[idx][f] = f === 'month' ? e.target.value : Math.max(0, Number(e.target.value) || 0);
          markDirty();
          syncTrackingVisualsInPlace();
        }));
        moBody.querySelectorAll('[data-del-mo]').forEach(b => b.addEventListener('click', () => { t.monthly.splice(Number(b.dataset.delMo), 1); markDirty(); renderAll(); }));

        // Marketplace fields
        document.getElementById('mpStatus').value = prop.mpStatus || 'Pendiente';
        document.getElementById('mpNumericPrice').value = prop.mpNumericPrice || '';
        document.getElementById('mpDate').value = prop.mpDate || '';
        document.getElementById('mpTitle').value = prop.mpTitle || '';
        document.getElementById('mpPostText').value = prop.postText || '';
        document.getElementById('mpFbLink').value = prop.mpFbLink || '';
        document.getElementById('mpNotes').value = prop.mpNotes || '';

        // Data & Docs fields
        document.getElementById('fCode').value = prop.code || '';
        document.getElementById('fPropType').value = prop.propertyType || 'Casa';
        document.getElementById('fOpType').value = prop.operationType || 'Venta';
        document.getElementById('fPrice').value = prop.price || '';
        const sp = getSplitPrices(prop);
        document.getElementById('fPriceUsd').value = sp.usd > 0 ? sp.usd : '';
        document.getElementById('fPriceArs').value = sp.ars > 0 ? sp.ars : '';
        document.getElementById('fExpensesAmount').value = prop.expensesAmount || '';
        document.getElementById('fExpensesCurrency').value = prop.expensesCurrency || 'ARS';
        const effExp = window.HadronV5 ? window.HadronV5.resolveEffectivePrice(prop) : { expensesAsPrimary: false };
        document.getElementById('expensesRuleHint')?.classList.toggle('hidden', !effExp.expensesAsPrimary);
        const linkedInqs = (state.inquiries || []).filter(i => String(i.propertyCode || '').toUpperCase() === String(prop.code || '').toUpperCase());
        const lCount = document.getElementById('propLinkedInqCount'); if (lCount) lCount.textContent = String(linkedInqs.length);
        const lList = document.getElementById('propLinkedInqList');
        if (lList) lList.innerHTML = linkedInqs.length ? linkedInqs.map(i => `<div class="p-2 rounded-lg bg-black/30 flex justify-between"><span><strong>${esc(i.name)}</strong> · ${esc(i.channel)} (${esc(i.businessType || 'Compra')})</span><span class="font-mono-code text-[#98989d]">${esc(i.date)}</span></div>`).join('') : '<span class="text-[#8e8e93]">Sin consultas CRM vinculadas todavía.</span>';
        document.getElementById('fAddress').value = prop.address || '';
        document.getElementById('fBetween').value = prop.betweenStreets || '';
        document.getElementById('fLocation').value = prop.location || '';
        document.getElementById('fSurfaces').value = prop.surfaces || '';
        document.getElementById('fFeatures').value = prop.features || '';
        document.getElementById('fServices').value = prop.services || '';
        document.getElementById('fUrl').value = prop.url || '';
        document.getElementById('fAgent').value = prop.agent || '';
        const extUrlEl = document.getElementById('fExternalCrmUrl');
        if (extUrlEl) extUrlEl.value = prop.externalCrmUrl || '';
        const extCodeEl = document.getElementById('fExternalCrmCode');
        if (extCodeEl) extCodeEl.value = prop.externalCrmCode || '';
        if (window.HadronExternalCrm && typeof window.HadronExternalCrm.syncPropertyBridge === 'function') {
          window.HadronExternalCrm.syncPropertyBridge(prop);
        }
        if (window.HadronFbAssistant && typeof window.HadronFbAssistant.syncProperty === 'function') {
          window.HadronFbAssistant.syncProperty(prop);
        }
        document.getElementById('fDescription').value = prop.description || '';
        document.getElementById('fValuationNotes').value = prop.valuationNotes || '';
        const segNotesEl = document.getElementById('segValuationNotes');
        if (segNotesEl) {
          segNotesEl.value = prop.valuationNotes || '';
          segNotesEl.disabled = false;
          segNotesEl.classList.remove('opacity-40');
        }

        document.getElementById('servicesPills').innerHTML = (prop.services || '').split(/\s*[-,•|]\s*/).map(s => s.trim()).filter(Boolean)
          .map(s => `<span class="px-2 py-0.5 text-[11px] bg-[#30d158]/15 text-[#30d158] border border-[#30d158]/30 rounded-full">${esc(s)}</span>`).join('');

        let checkedDocs = 0;
        document.querySelectorAll('[data-doc-key]').forEach(cb => {
          const val = Boolean(prop.docsChecklist[cb.dataset.docKey]);
          cb.checked = val;
          if (val) checkedDocs++;
        });
        document.getElementById('docsProgressBadge').textContent = `${checkedDocs}/6`;

        // Photos
        const allPhotos = prop.photos || [];
        const activePhotos = allPhotos.filter(ph => ph.included);
        document.getElementById('photoCountTab').textContent = String(activePhotos.length);
        document.getElementById('discardedCount').textContent = String(allPhotos.length - activePhotos.length);
        const listToShow = state.showDiscarded ? allPhotos : activePhotos;
        const pg = document.getElementById('photoGrid');
        if (!Array.isArray(prop.photoCategories) || !prop.photoCategories.length) {
          prop.photoCategories = ['General', 'Fachada', 'Interiores', 'Diseño / Renders', 'Planos'];
        }
        const cats = prop.photoCategories;
        pg.innerHTML = '';

        // Barra superior de separadores de categoría (permite sumar categorías personalizadas)
        const catToolbar = document.createElement('div');
        catToolbar.className = 'col-span-full flex flex-wrap items-center justify-between gap-2 pb-2 mb-1 border-b border-white/10';
        catToolbar.innerHTML = `
          <div class="text-[11px] text-[#aeaeb2]">Arrastrá las fotos para reordenarlas o asignalas a un separador de categoría (ej. Diseño / Renders).</div>
          <div class="flex items-center gap-1.5">
            <input id="newPhotoCatInput" type="text" placeholder="Nuevo separador (ej. Renders)..." class="cu-input px-2 py-1 text-[11px] w-44" />
            <button id="btnAddPhotoCat" type="button" class="cu-btn-secondary px-2.5 py-1 text-[11px] font-semibold">+ Separador</button>
          </div>`;
        pg.appendChild(catToolbar);
        catToolbar.querySelector('#btnAddPhotoCat')?.addEventListener('click', () => {
          const inp = catToolbar.querySelector('#newPhotoCatInput');
          const name = (inp && inp.value || '').trim();
          if (!name) return;
          if (!prop.photoCategories.includes(name)) {
            prop.photoCategories.push(name);
            markDirty();
            renderAll();
          }
        });

        if (!listToShow.length) {
          const emptyP = document.createElement('p');
          emptyP.className = 'col-span-full text-xs text-[#98989d] py-8 text-center';
          emptyP.textContent = 'Sin fotos cargadas. Usá el botón "Subir fotos a esta propiedad" arriba.';
          pg.appendChild(emptyP);
        } else {
          // Agrupar fotos por categoría respetando el orden de separadores y el orden interno de prop.photos
          const usedCats = [...new Set([...cats, ...listToShow.map(ph => ph.category || 'General')])];
          let suppressPhotoClick = false;
          const allCards = [];

          usedCats.forEach(catName => {
            const itemsInCat = listToShow.filter(ph => (ph.category || 'General') === catName);
            if (!itemsInCat.length && catName !== 'General') return;
            if (!itemsInCat.length && usedCats.some(cn => cn !== 'General' && listToShow.some(ph => (ph.category || 'General') === cn))) return;

            const sep = document.createElement('div');
            sep.className = 'col-span-full flex items-center gap-2 pt-2 pb-1';
            sep.innerHTML = `<span class="text-[11px] font-bold uppercase tracking-wider text-[#64d2ff]">${esc(catName)}</span><span class="text-[10px] text-[#8e8e93] font-mono-code">(${itemsInCat.length})</span><div class="flex-1 h-px bg-white/10"></div>`;
            pg.appendChild(sep);

            itemsInCat.forEach(ph => {
              const globalIdx = allPhotos.indexOf(ph);
              const card = document.createElement('div');
              card.dataset.photoGlobalIdx = String(globalIdx);
              card.className = `rounded-xl overflow-hidden border select-none cursor-grab active:cursor-grabbing transition-all ${ph.included ? 'border-white/15 hover:border-[#0a84ff]' : 'border-[#ff453a]/40 opacity-55'}`;
              card.innerHTML = `
                <div class="relative aspect-[4/3] bg-black">
                  <img src="/api/photo/${encodeURIComponent(prop.folderName)}/${encodeURIComponent(ph.file || ph.name || '')}" class="w-full h-full object-cover pointer-events-none" loading="lazy" decoding="async" />
                  <span class="absolute top-1.5 left-1.5 text-[10px] font-mono-code px-1.5 py-0.5 rounded-md bg-black/70 text-white">#${globalIdx + 1}</span>
                  <button type="button" data-toggle-inc="1" class="absolute top-1.5 right-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-md ${ph.included ? 'bg-[#30d158] text-black' : 'bg-[#ff453a] text-white'}">${ph.included ? 'OK' : 'Desc.'}</button>
                </div>
                <div class="p-1.5 bg-[#2c2c2e] flex items-center justify-between gap-1">
                  <span class="text-[10px] text-[#d1d1d6] truncate font-mono-code">${ph.width || '?'}×${ph.height || '?'}</span>
                  <select data-photo-cat="1" class="bg-black/50 border border-white/10 rounded px-1 py-0.5 text-[10px] text-[#64d2ff] max-w-[115px]">
                    ${prop.photoCategories.map(cn => `<option value="${esc(cn)}" ${(ph.category || 'General') === cn ? 'selected' : ''}>${esc(cn)}</option>`).join('')}
                  </select>
                </div>`;

              const syncPhysicalPhotoFolder = async () => {
                const curFile = ph.file || ph.name || '';
                const folder = prop.folderName || prop.code || '';
                if (!curFile || !folder) return;
                try {
                  const res = await fetch('/api/properties/move-photo', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      folderName: folder,
                      currentFile: curFile,
                      targetCategory: ph.category || 'General',
                      included: Boolean(ph.included)
                    })
                  });
                  if (res.ok) {
                    const data = await res.json();
                    if (data && data.file) {
                      ph.file = data.file;
                      window.HadronApi?.clearPhotoCache?.(folder);
                    }
                    if (data && data.found === false) {
                      toast('No se encontró el archivo físico en disco; probá "Refrescar y ordenar fotos".', 'warn');
                    }
                  }
                } catch (err) {
                  toast('Error al mover foto en disco: ' + String(err && err.message || err), 'error');
                }
              };
              card.querySelector('[data-toggle-inc]')?.addEventListener('click', async (ev) => {
                ev.stopPropagation();
                ph.included = !ph.included;
                await syncPhysicalPhotoFolder();
                markDirty();
                saveStateToDisk(true);
                renderAll();
              });
              const catSel = card.querySelector('[data-photo-cat]');
              catSel?.addEventListener('pointerdown', (ev) => ev.stopPropagation());
              catSel?.addEventListener('click', (ev) => ev.stopPropagation());
              catSel?.addEventListener('change', async (ev) => {
                ev.stopPropagation();
                ph.category = catSel.value;
                await syncPhysicalPhotoFolder();
                markDirty();
                saveStateToDisk(true);
                renderAll();
              });

              // Reordenamiento fluido con Pointer Events (inmune a WebView2)
              card.addEventListener('pointerdown', (e) => {
                if (e.button !== 0) return;
                if (e.target && e.target.closest && e.target.closest('select, button')) return;
                const startX = e.clientX, startY = e.clientY;
                let dragging = false;
                let targetIdx = globalIdx;

                const onMove = (ev) => {
                  if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 8) return;
                  dragging = true;
                  card.classList.add('opacity-50', 'ring-2', 'ring-[#0a84ff]');
                  allCards.forEach(cEl => cEl.classList.remove('ring-2', 'ring-[#30d158]'));
                  const hit = allCards.find(cEl => {
                    const r = cEl.getBoundingClientRect();
                    return ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
                  });
                  if (hit && hit !== card) {
                    targetIdx = Number(hit.dataset.photoGlobalIdx);
                    hit.classList.add('ring-2', 'ring-[#30d158]');
                  }
                };
                const onUp = () => {
                  window.removeEventListener('pointermove', onMove);
                  window.removeEventListener('pointerup', onUp);
                  window.removeEventListener('pointercancel', onUp);
                  card.classList.remove('opacity-50', 'ring-2', 'ring-[#0a84ff]');
                  allCards.forEach(cEl => cEl.classList.remove('ring-2', 'ring-[#30d158]'));
                  if (!dragging) return;
                  suppressPhotoClick = true;
                  setTimeout(() => { suppressPhotoClick = false; }, 100);
                  if (!Number.isNaN(targetIdx) && targetIdx !== globalIdx && targetIdx >= 0 && targetIdx < prop.photos.length) {
                    const [moved] = prop.photos.splice(globalIdx, 1);
                    if (moved) {
                      prop.photos.splice(targetIdx, 0, moved);
                      markDirty();
                      renderAll();
                    }
                  }
                };
                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onUp);
                window.addEventListener('pointercancel', onUp);
              });

              card.addEventListener('click', () => {
                if (suppressPhotoClick) return;
                ph.included = !ph.included;
                markDirty();
                renderAll();
              });

              allCards.push(card);
              pg.appendChild(card);
            });
          });
        }

        // Sub-tab visibility
        document.querySelectorAll('.tab-btn').forEach(b => {
          const act = b.dataset.tab === state.activeTab;
          b.className = `tab-btn px-3 py-1.5 rounded-lg transition-colors ${act ? 'bg-[#0a84ff] text-white font-semibold' : 'text-[#98989d] hover:bg-white/5 hover:text-white'}`;
        });
        document.getElementById('tabSeguimiento').classList.toggle('hidden', state.activeTab !== 'seguimiento');
        document.getElementById('tabMarketplace').classList.toggle('hidden', state.activeTab !== 'marketplace');
        document.getElementById('tabDatos').classList.toggle('hidden', state.activeTab !== 'datos');
        document.getElementById('tabFotos').classList.toggle('hidden', state.activeTab !== 'fotos');

        // Dark-mode Chart.js
        if (window.Chart && state.activeTab === 'seguimiento' && state.mainTab === 'propiedades') {
          const axisColor = '#98989d', gridColor = 'rgba(255,255,255,0.08)';
          if (chartM) chartM.destroy();
          chartM = new window.Chart(document.getElementById('chartMonthly'), {
            type: 'bar',
            data: { labels: m.monthly.map(x => x.month), datasets: [{ label: 'Consultas', data: m.monthly.map(x => Number(x.inquiries) || 0), backgroundColor: '#30d158', borderRadius: 4 }, { label: 'Muestras', data: m.monthly.map(x => Number(x.showings) || 0), backgroundColor: '#ff453a', borderRadius: 4 }] },
            options: { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { position: 'bottom', labels: { color: '#d1d1d6', font: { size: 11 } } } }, scales: { x: { ticks: { color: axisColor }, grid: { color: gridColor } }, y: { beginAtZero: true, ticks: { precision: 0, color: axisColor }, grid: { color: gridColor } } } }
          });
          if (chartC) chartC.destroy();
          chartC = new window.Chart(document.getElementById('chartChannels'), {
            type: 'bar',
            data: { labels: ['Red Coinc.', 'Red Agentes', 'Otras Inmob.', 'Redes/Email', 'Web', 'Cartel', 'Propios'], datasets: [{ label: '%', data: m.chRows.map(r => Math.round(r.pct)), backgroundColor: '#0a84ff', borderRadius: 4 }] },
            options: { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { color: axisColor, font: { size: 10 } }, grid: { color: gridColor } }, y: { beginAtZero: true, max: 100, ticks: { color: axisColor, callback: v => v + '%' }, grid: { color: gridColor } } } }
          });
        }
      }

      function renderDatabaseTable() {
        if (window.HadronV65) { window.HadronV65.renderEnrichedDatabaseTable(); return; }
        const q = (document.getElementById('tableSearch').value || '').trim().toLowerCase();
        const curF = document.getElementById('tableFilterCurrency').value;
        const minF = (document.getElementById('tableFilterMin').value || '').trim();
        const maxF = (document.getElementById('tableFilterMax').value || '').trim();
        const body = document.getElementById('dbTableBody');
        body.innerHTML = '';
        state.properties.filter(p => {
          if (!matchesPriceFilter(p, curF, minF, maxF)) return false;
          if (!q) return true;
          return `${p.code} ${p.address} ${p.location} ${(p.tracking && p.tracking.owner) || ''}`.toLowerCase().includes(q);
        }).forEach(p => {
          const m = computeMetrics(p), sp = getSplitPrices(p);
          const tr = document.createElement('tr');
          tr.className = 'hover:bg-white/5';
          const originLbl = window.HadronResolvePropertyOrigin ? window.HadronResolvePropertyOrigin(p) : (p.propertyOrigin || 'Vendedor directo');
          const originCls = originLbl === 'Inmobiliaria propia' ? 'bg-[#30d158]/20 text-[#30d158]' : (originLbl === 'Red de corredores' ? 'bg-[#0a84ff]/20 text-[#64d2ff]' : 'bg-[#ff9f0a]/20 text-[#ff9f0a]');
          const originShort = originLbl === 'Inmobiliaria propia' ? 'Propia' : (originLbl === 'Red de corredores' ? 'Red' : 'Directo');
          window._hadronSelectedPropIds = window._hadronSelectedPropIds || new Set();
          const isChecked = window._hadronSelectedPropIds.has(p.id);
          tr.innerHTML = `
            <td class="py-2.5 px-2 text-center"><input type="checkbox" data-prop-sel="${esc(p.id)}" class="accent-[#0a84ff]" ${isChecked ? 'checked' : ''} /></td>
            <td class="py-2.5 px-3 font-mono-code font-bold text-[#64d2ff] whitespace-nowrap"><div>${esc(p.code)}</div><span class="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-sans font-semibold ${originCls}">${originShort}</span></td>
            <td class="py-2.5 px-3 text-[#d1d1d6]">${esc((p.tracking && p.tracking.owner) || '—')}</td>
            <td class="py-2.5 px-3"><div class="font-semibold text-white">${esc(p.address)}</div><div class="text-[11px] text-[#98989d]">${esc(p.location)}</div></td>
            <td class="py-2.5 px-3 text-right font-mono-code whitespace-nowrap text-[#30d158] font-semibold">${sp.usd > 0 ? 'U$D ' + sp.usd.toLocaleString('es-AR') : '—'}</td>
            <td class="py-2.5 px-3 text-right font-mono-code whitespace-nowrap text-[#64d2ff] font-semibold">${sp.ars > 0 ? '$ ' + sp.ars.toLocaleString('es-AR') : '—'}</td>
            <td class="py-2.5 px-3"><select data-tbl-mp="${esc(p.id)}" class="cu-input px-2 py-1 text-xs"><option value="Pendiente" ${p.mpStatus==='Pendiente'?'selected':''}>Pendiente</option><option value="Publicado" ${p.mpStatus==='Publicado'?'selected':''}>Publicado</option><option value="Pausado" ${p.mpStatus==='Pausado'?'selected':''}>Pausado</option><option value="Vendido" ${p.mpStatus==='Vendido'?'selected':''}>Vendido</option></select></td>
            <td class="py-2.5 px-3 text-[#d1d1d6]">${esc((p.tracking && p.tracking.marketStatus) || 'Activa')}</td>
            <td class="py-2.5 px-3 text-right font-mono-code">${m.totalDays}</td>
            <td class="py-2.5 px-3 text-right font-mono-code">${m.totalVisits}</td>
            <td class="py-2.5 px-3 text-right font-mono-code font-semibold text-[#30d158]">${m.totalInq}</td>
            <td class="py-2.5 px-3 text-right font-mono-code">${m.totalShowings}</td>
            <td class="py-2.5 px-3 text-center font-mono-code">${(p.photos || []).filter(x => x.included).length}</td>
            <td class="py-2.5 px-3 whitespace-nowrap space-x-2">
              <button type="button" data-open-id="${esc(p.id)}" class="text-[#0a84ff] font-semibold hover:underline">Abrir</button>
              <a href="${esc(p.url || '#')}" target="_blank" rel="noopener noreferrer" class="text-[#98989d] hover:text-white">Web</a>
            </td>`;
          body.appendChild(tr);
        });
        body.querySelectorAll('[data-open-id]').forEach(b => b.addEventListener('click', () => { if (window.HadronPropTabs) window.HadronPropTabs.open(b.dataset.openId, { switchToSplit: true }); else { state.selectedId = b.dataset.openId; state.viewMode = 'split'; renderAll(); } }));
        body.querySelectorAll('[data-tbl-mp]').forEach(sel => sel.addEventListener('change', e => {
          const p = state.properties.find(x => x.id === e.target.dataset.tblMp);
          if (p) { p.mpStatus = e.target.value; markDirty(); renderAll(); }
        }));
      }

      // ---------- RENDER CRM MODULES ----------
      function renderCrm() {
        document.getElementById('crmQuickSummary').textContent = `${state.clients.length} clientes · ${state.inquiries.length} consultas · ${state.weekly_activity.length} semanas · ${state.sold_records.length} vendidos`;

        // 1. Clientes
        // Sincronizar checkboxes de selección múltiple de propiedades
        const refreshPropBulkBar = () => {
          window._hadronSelectedPropIds = window._hadronSelectedPropIds || new Set();
          const bar = document.getElementById('propBulkBar');
          const cnt = document.getElementById('propBulkCount');
          const n = window._hadronSelectedPropIds.size;
          if (bar) bar.classList.toggle('hidden', n === 0);
          if (cnt) cnt.textContent = `${n} seleccionada(s)`;
        };
        document.querySelectorAll('[data-prop-sel]').forEach(cb => {
          cb.addEventListener('change', () => {
            window._hadronSelectedPropIds = window._hadronSelectedPropIds || new Set();
            if (cb.checked) window._hadronSelectedPropIds.add(cb.dataset.propSel);
            else window._hadronSelectedPropIds.delete(cb.dataset.propSel);
            refreshPropBulkBar();
          });
        });
        refreshPropBulkBar();

        const rF = document.getElementById('filterClientRating')?.value || 'ALL';
        const qC = document.getElementById('searchClients').value.trim().toLowerCase();
        const clBody = document.getElementById('clientsTableBody');
        const ratingStyle = { A: 'bg-[#30d158]/20 text-[#30d158]', B: 'bg-[#0a84ff]/20 text-[#64d2ff]', C: 'bg-[#ff9f0a]/20 text-[#ff9f0a]' };
        const clByRating = state.clients.filter(c => rF === 'ALL' || c.rating === rF);
        const clFiltered = (qC && window.HadronContextSearch)
          ? window.HadronContextSearch.search(clByRating, qC, [
              { get: c => `${c.name || ''} ${c.relationship || ''}`, weight: 3.0 },
              { get: c => `${c.phone || ''} ${c.email || ''} ${c.location || ''} ${c.clientType || ''}`, weight: 2.2 },
              { get: c => `${(Array.isArray(c.linkedProperties) ? c.linkedProperties.join(' ') : (c.linkedProperty || ''))} ${c.profession || ''}`, weight: 1.6 },
              { get: c => c.notes || '', weight: 1.0 }
            ])
          : clByRating.filter(c => !qC || `${c.name} ${c.phone} ${c.email} ${c.location} ${c.profession} ${c.notes}`.toLowerCase().includes(qC));
        window._hadronClientSort = window._hadronClientSort || { col: 'rating', dir: 'asc' };
        const cs = window._hadronClientSort;
        const clSorted = [...clFiltered].sort((a, b) => {
          const va = String(a[cs.col] || '').trim();
          const vb = String(b[cs.col] || '').trim();
          const cmp = va.localeCompare(vb, 'es', { sensitivity: 'base', numeric: true });
          return cs.dir === 'asc' ? cmp : -cmp;
        });
        document.querySelectorAll('[data-cl-sort]').forEach(th => {
          const ind = th.querySelector('.cl-sort-ind');
          if (ind) ind.textContent = th.dataset.clSort === cs.col ? (cs.dir === 'asc' ? '▲' : '▼') : '';
        });
        clBody.innerHTML = clSorted.length ? clSorted.map(c => `
          <tr data-open-cl="${esc(c.id)}" class="hover:bg-white/10 cursor-pointer transition-colors">
            <td class="py-2 px-2"><span class="px-2 py-0.5 rounded-full text-[11px] font-bold ${ratingStyle[c.rating] || ratingStyle.B}">${esc(c.rating || 'B')}</span></td>
            <td class="py-2 px-2 font-semibold text-white">${esc(c.name)}<div class="text-[10px] text-[#98989d]">${esc(c.relationship || '')}</div></td>
            <td class="py-2 px-2 text-[#d1d1d6]">${esc((window.HadronClientRoles && window.HadronClientRoles.formatRoles(c)) || c.clientType || '—')}</td>
            <td class="py-2 px-2 font-mono-code text-[11px]">${esc(c.phone || '—')}<div class="text-[#98989d]">${esc(c.email || '')}</div></td>
            <td class="py-2 px-2">${esc(c.location || '—')}<div class="text-[10px] text-[#98989d]">${esc(c.profession || '')}</div></td>
            <td class="py-2 px-2"><div class="flex flex-wrap gap-1 mb-0.5">${((Array.isArray(c.linkedProperties) && c.linkedProperties.length) ? c.linkedProperties : (c.linkedProperty ? [c.linkedProperty] : [])).map(code => `<button type="button" data-jump-prop="${esc(code)}" class="px-1.5 py-0.5 rounded bg-[#0a84ff]/20 text-[#64d2ff] hover:bg-[#0a84ff]/35 font-mono-code text-[10px]">${esc(code)} →</button>`).join('')}${(() => {
              const ids = new Set(Array.isArray(c.linkedInquiryIds) ? c.linkedInquiryIds : []);
              (state.inquiries || []).forEach(q => { if (q.clientId === c.id) ids.add(q.id); });
              return Array.from(ids).map(iid => {
                const q = (state.inquiries || []).find(x => x.id === iid);
                if (!q) return '';
                return `<button type="button" data-open-cl-inq="${esc(q.id)}" class="px-1.5 py-0.5 rounded bg-[#30d158]/20 text-[#30d158] hover:bg-[#30d158]/35 text-[10px]" title="Abrir consulta/búsqueda">💬 ${esc(q.businessType || 'Búsqueda')}${q.propertyCode ? ' · ' + esc(q.propertyCode) : ''}</button>`;
              }).join('');
            })()}</div><div class="text-[11px] text-[#98989d]">${esc(c.notes || '')}</div></td>
            <td class="py-2 px-2 text-center whitespace-nowrap">
              <button type="button" data-note-cl="${esc(c.id)}" class="px-1.5 py-0.5 rounded bg-[#bf5af2]/15 text-[#d8b4fe] hover:bg-[#bf5af2]/30 text-[11px] mr-1" title="Abrir o crear nota de este cliente">📝${(window.HadronNotes && window.HadronNotes.countNotesForEntity) ? (window.HadronNotes.countNotesForEntity('client', c.id) || '') : ''}</button>
              <button type="button" data-del-cl="${esc(c.id)}" class="text-[#ff453a] font-bold px-1">×</button>
            </td>
          </tr>`).join('') : '<tr><td colspan="7" class="py-6 text-center text-[#98989d]">Sin clientes cargados todavía.</td></tr>';
        clBody.querySelectorAll('[data-note-cl]').forEach(b => b.addEventListener('click', (ev) => { ev.stopPropagation(); if (window.HadronNotes && window.HadronNotes.openOrCreateEntityNote) window.HadronNotes.openOrCreateEntityNote('client', b.dataset.noteCl); }));
        clBody.querySelectorAll('[data-del-cl]').forEach(b => b.addEventListener('click', (ev) => { ev.stopPropagation(); state.clients = state.clients.filter(x => x.id !== b.dataset.delCl); markDirty(); renderCrm(); }));
        clBody.querySelectorAll('[data-open-cl]').forEach(tr => tr.addEventListener('click', (ev) => { if (ev.target.closest('button')) return; if (window.HadronClientsWorkspace && window.HadronClientsWorkspace.openClientTab) window.HadronClientsWorkspace.openClientTab(tr.dataset.openCl, true); else if (window.HadronV65) window.HadronV65.openClientEditor(tr.dataset.openCl); }));
        if (window.HadronClientsWorkspace && window.HadronClientsWorkspace.renderWorkspace) window.HadronClientsWorkspace.renderWorkspace();
        clBody.querySelectorAll('[data-open-cl-inq]').forEach(b => b.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (window.HadronV5) window.HadronV5.openInquiryModal(b.dataset.openClInq);
        }));
        clBody.querySelectorAll('[data-jump-prop]').forEach(b => b.addEventListener('click', () => {
          const target = state.properties.find(x => String(x.code || '').toUpperCase() === String(b.dataset.jumpProp || '').toUpperCase());
          if (target) { state.selectedId = target.id; state.viewMode = 'split'; switchMainTab('propiedades'); renderAll(); }
          else toast('Propiedad no encontrada en cartera.', 'warn');
        }));
        const cpSel = document.getElementById('clAddPropSelect');
        if (cpSel) cpSel.innerHTML = '<option value="">Elegir propiedad...</option>' + state.properties.map(p => `<option value="${esc(p.code)}">${esc(p.code)} · ${esc(p.address)}</option>`).join('');

        // 2. Consultas y Búsquedas (con buscador contextual BM25 + ordenamiento por fecha o alfabético por lead)
        const inqBody = document.getElementById('inquiriesTableBody');
        const qInq = (document.getElementById('searchInquiries')?.value || '').trim();
        const baseInquiries = (qInq && window.HadronContextSearch)
          ? window.HadronContextSearch.search(state.inquiries || [], qInq, [
              { get: q => `${q.name || ''} ${q.propertyCode || ''}`, weight: 3.0 },
              { get: q => `${q.phone || ''} ${q.email || ''} ${q.channel || ''} ${q.businessType || ''} ${q.leadTag || ''} ${q.loyaltyStatus || ''}`, weight: 2.0 },
              { get: q => `${q.notes || ''} ${q.date || ''} ${q.budget || ''} ${q.currency || ''}`, weight: 1.2 }
            ])
          : [...(state.inquiries || [])];
        window._hadronInqSort = window._hadronInqSort || { col: 'date', dir: 'desc' };
        const is = window._hadronInqSort;
        const inqMatchCounts = new Map();
        baseInquiries.forEach(q => {
          const m = (window.HadronInquiriesWorkspace && window.HadronInquiriesWorkspace.getMatches) ? window.HadronInquiriesWorkspace.getMatches(q) : (window.HadronV65 ? window.HadronV65.getMatchingPropertiesForInquiry(q) : []);
          inqMatchCounts.set(q.id, m.length);
        });
        const sortedInquiries = qInq ? baseInquiries : [...baseInquiries].sort((a, b) => {
          let cmp = 0;
          if (is.col === 'budget') {
            cmp = (Number(a.budget) || 0) - (Number(b.budget) || 0);
          } else if (is.col === 'matches') {
            cmp = (inqMatchCounts.get(a.id) || 0) - (inqMatchCounts.get(b.id) || 0);
          } else if (is.col === 'channel') {
            cmp = `${a.channel || ''} ${a.leadTag || ''}`.localeCompare(`${b.channel || ''} ${b.leadTag || ''}`, 'es', { sensitivity: 'base' });
          } else if (is.col === 'name') {
            cmp = String(a.name || '').localeCompare(String(b.name || ''), 'es', { sensitivity: 'base' });
          } else {
            cmp = String(a.date || '').localeCompare(String(b.date || ''));
          }
          return is.dir === 'asc' ? cmp : -cmp;
        });
        document.querySelectorAll('[data-inq-sort]').forEach(th => {
          const ind = th.querySelector('.inq-sort-ind');
          if (ind) ind.textContent = th.dataset.inqSort === is.col ? (is.dir === 'asc' ? '▲' : '▼') : '';
        });
        inqBody.innerHTML = sortedInquiries.length ? sortedInquiries.map(inq => {
          const budget = Number(inq.budget) || 0;
          const matches = (window.HadronInquiriesWorkspace && window.HadronInquiriesWorkspace.getMatches) ? window.HadronInquiriesWorkspace.getMatches(inq) : (window.HadronV65 ? window.HadronV65.getMatchingPropertiesForInquiry(inq) : []);
          return `
            <tr data-open-inq="${esc(inq.id)}" class="hover:bg-white/10 cursor-pointer transition-colors">
              <td class="py-2 px-2 font-mono-code text-[#98989d]">${esc(inq.date || '—')}</td>
              <td class="py-2 px-2 font-semibold text-white">${esc(inq.name)}<div class="text-[10px] font-mono-code text-[#98989d]">${esc(inq.phone || '')} ${inq.email ? '· ' + esc(inq.email) : ''}</div></td>
              <td class="py-2 px-2">${window.HadronChannelBadge(inq.channel)} <span class="ml-1 px-1.5 py-0.5 rounded bg-white/10 text-[10px] font-mono-code">${esc(inq.leadTag || 'POT')}</span><div class="text-[10px] text-[#64d2ff]">${esc(inq.businessType || 'Compra')} · ${esc(inq.loyaltyStatus || '')}</div></td>
              <td class="py-2 px-2">${inq.propertyCode ? `<button type="button" data-jump-prop="${esc(inq.propertyCode)}" class="font-mono-code text-[#64d2ff] hover:underline font-semibold">${esc(inq.propertyCode)} →</button>` : '<span class="text-[#98989d]">Búsqueda abierta</span>'}<div class="text-[11px] text-[#aeaeb2] line-clamp-2">${esc(inq.notes || '')}</div></td>
              <td class="py-2 px-2 text-right font-mono-code">${budget > 0 ? (inq.currency === 'ARS' ? '$ ' : 'U$D ') + budget.toLocaleString('es-AR') : '—'}</td>
              <td class="py-2 px-2 whitespace-nowrap min-w-[148px]">${matches.length ? `<span class="inline-flex items-center whitespace-nowrap shrink-0 px-2.5 py-0.5 rounded-full bg-[#30d158]/20 text-[#30d158] text-[11px] font-semibold">${matches.length} coincidencia(s)</span>` : '<span class="text-[#98989d]">—</span>'}</td>
              <td class="py-2 px-2 text-center whitespace-nowrap">
                <button type="button" data-note-inq="${esc(inq.id)}" class="px-1.5 py-0.5 rounded bg-[#bf5af2]/15 text-[#d8b4fe] hover:bg-[#bf5af2]/30 text-[11px] mr-1" title="Abrir o crear nota de esta consulta">📝${(window.HadronNotes && window.HadronNotes.countNotesForEntity) ? (window.HadronNotes.countNotesForEntity('inquiry', inq.id) || '') : ''}</button>
                <button type="button" data-del-inq="${esc(inq.id)}" class="text-[#ff453a] font-bold px-1">×</button>
              </td>
            </tr>`;
        }).join('') : '<tr><td colspan="7" class="py-6 text-center text-[#98989d]">Sin consultas registradas todavía.</td></tr>';
        inqBody.querySelectorAll('[data-note-inq]').forEach(b => b.addEventListener('click', (ev) => { ev.stopPropagation(); if (window.HadronNotes && window.HadronNotes.openOrCreateEntityNote) window.HadronNotes.openOrCreateEntityNote('inquiry', b.dataset.noteInq); }));
        inqBody.querySelectorAll('[data-del-inq]').forEach(b => b.addEventListener('click', (ev) => { ev.stopPropagation(); state.inquiries = state.inquiries.filter(x => x.id !== b.dataset.delInq); markDirty(); renderAll(); }));
        inqBody.querySelectorAll('[data-jump-prop]').forEach(b => b.addEventListener('click', (ev) => { ev.stopPropagation(); if (window.HadronV5) window.HadronV5.jumpToPropertyByCode(b.dataset.jumpProp); }));
        inqBody.querySelectorAll('[data-open-inq]').forEach(tr => tr.addEventListener('click', (ev) => { if (ev.target.closest('button')) return; if (window.HadronInquiriesWorkspace && window.HadronInquiriesWorkspace.openInquiryTab) window.HadronInquiriesWorkspace.openInquiryTab(tr.dataset.openInq, true); else if (window.HadronV5) window.HadronV5.openInquiryModal(tr.dataset.openInq); }));
        if (window.HadronInquiriesWorkspace && window.HadronInquiriesWorkspace.renderWorkspace) window.HadronInquiriesWorkspace.renderWorkspace();

        // 3. Actividad Semanal (v5.0)
        if (window.HadronV5) window.HadronV5.renderWeeklyAgenda();

        // 4. Vendido Acumulado
        let totUsd = 0, totArs = 0, volUsd = 0;
        const yrF = document.getElementById('soldYearFilter')?.value || 'ALL';
        const soldByYear = state.sold_records.filter(s => yrF === 'ALL' || String(s.year) === yrF);
        const qSold = (document.getElementById('searchSold')?.value || '').trim();
        const filteredSold = (qSold && window.HadronContextSearch)
          ? window.HadronContextSearch.search(soldByYear, qSold, [
              { get: s => `${s.code || ''} ${s.address || ''}`, weight: 3.0 },
              { get: s => `${s.propertyType || ''} ${s.year || ''} ${s.currency || ''}`, weight: 2.0 },
              { get: s => `${s.notes || ''} ${s.buyer || ''} ${s.seller || ''}`, weight: 1.0 }
            ])
          : soldByYear;
        const sdBody = document.getElementById('soldTableBody');
        const rateNow = (window.HadronV5 && window.HadronV5.dollarInfo.avg) || 1600;
        let commCombinedUsd = 0;
        sdBody.innerHTML = filteredSold.length ? filteredSold.map(s => {
          const pct = Number(s.commissionPct) || 0;
          const aUsd = Number(s.amountUsd) || (s.currency !== 'ARS' ? Number(s.finalAmount) || 0 : 0);
          const aArs = Number(s.amountArs) || (s.currency === 'ARS' ? Number(s.finalAmount) || 0 : 0);
          const cUsd = (aUsd * pct) / 100;
          const cArs = (aArs * pct) / 100;
          volUsd += aUsd;
          totUsd += cUsd;
          totArs += cArs;
          commCombinedUsd += cUsd > 0 ? cUsd : (cArs > 0 ? cArs / rateNow : 0);
          return `
            <tr class="hover:bg-white/5">
              <td class="py-2 px-2 font-mono-code">${esc(s.year)}</td>
              <td class="py-2 px-2 font-mono-code">${s.code ? `<button type="button" data-jump-prop="${esc(s.code)}" class="text-[#64d2ff] hover:underline font-semibold">${esc(s.code)} →</button>` : '—'}</td>
              <td class="py-2 px-2 font-semibold text-white">${esc(s.address)}<div class="text-[10px] text-[#98989d]">${esc(s.propertyType || 'Casa')}</div></td>
              <td class="py-2 px-2 text-right font-mono-code text-[11px]">${aUsd > 0 ? `<div class="text-white">U$D ${Math.round(aUsd).toLocaleString('es-AR')}</div>` : ''}${aArs > 0 ? `<div class="text-[#64d2ff]">$ ${Math.round(aArs).toLocaleString('es-AR')}</div>` : ''}</td>
              <td class="py-2 px-2 text-right font-mono-code font-semibold text-[11px]"><div class="text-[#30d158]">U$D ${Math.round(cUsd > 0 ? cUsd : cArs / rateNow).toLocaleString('es-AR')} (${pct}%)</div>${cArs > 0 ? `<div class="text-[#98989d]">$ ${Math.round(cArs).toLocaleString('es-AR')}</div>` : ''}</td>
              <td class="py-2 px-2 text-[#98989d]">${esc(s.notes || '—')}</td>
              <td class="py-2 px-2 text-center"><button type="button" data-del-sd="${esc(s.id)}" class="text-[#ff453a] font-bold">×</button></td>
            </tr>`;
        }).join('') : '<tr><td colspan="7" class="py-6 text-center text-[#98989d]">Sin operaciones cerradas registradas todavía.</td></tr>';
        const vEl = document.getElementById('kpiVolUsd'); if (vEl) vEl.textContent = 'U$D ' + Math.round(volUsd).toLocaleString('es-AR');
        const salEl = document.getElementById('kpiAvgSalaryAnalysis'); if (salEl) salEl.textContent = 'U$D ' + Math.round(commCombinedUsd / Math.max(1, new Date().getMonth() + 1)).toLocaleString('es-AR');
        sdBody.querySelectorAll('[data-jump-prop]').forEach(b => b.addEventListener('click', () => window.HadronV5 && window.HadronV5.jumpToPropertyByCode(b.dataset.jumpProp)));
        document.getElementById('kpiSoldUsd').textContent = 'U$D ' + Math.round(totUsd).toLocaleString('es-AR');
        document.getElementById('kpiSoldArs').textContent = '$ ' + Math.round(totArs).toLocaleString('es-AR');
        sdBody.querySelectorAll('[data-del-sd]').forEach(b => b.addEventListener('click', () => {
          const removed = state.sold_records.find(x => x.id === b.dataset.delSd);
          state.sold_records = state.sold_records.filter(x => x.id !== b.dataset.delSd);
          let revertedCode = '';
          if (removed) {
            const rCode = String(removed.code || '').trim().toUpperCase();
            const stillSold = rCode && state.sold_records.some(x => String(x.code || '').trim().toUpperCase() === rCode);
            if (!stillSold) {
              const lp = state.properties.find(p =>
                (rCode && String(p.code || '').trim().toUpperCase() === rCode) ||
                (removed.address && String(p.address || '').trim().toLowerCase() === String(removed.address || '').trim().toLowerCase())
              );
              if (lp) {
                lp.tracking = lp.tracking || {};
                lp.tracking.marketStatus = 'Pendiente';
                lp.mpStatus = 'Pendiente';
                revertedCode = lp.code || lp.address || '';
              }
            }
          }
          markDirty();
          renderAll();
          if (window.HadronV5) window.HadronV5.renderRightRail();
          toast(revertedCode ? `Venta eliminada y ${revertedCode} volvió a estado Pendiente.` : 'Venta eliminada.', 'info');
        }));

        // 5. Speech & Mensajería
        const spSel = document.getElementById('speechPropSelect');
        const prevVal = spSel.value || state.selectedId || (state.properties[0]?.id || '');
        spSel.innerHTML = state.properties.length
          ? state.properties.map(p => `<option value="${esc(p.id)}" ${p.id === prevVal ? 'selected' : ''}>${esc(p.code)} · ${esc(p.address)}</option>`).join('')
          : '<option value="">(Sin propiedades)</option>';
        const scSel = document.getElementById('speechClientSelect');
        if (scSel) {
          const prevC = scSel.value || (state.clients[0]?.id || '');
          scSel.innerHTML = '<option value="">(Sin cliente)</option>' + state.clients.map(c => `<option value="${esc(c.id)}" ${c.id === prevC ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
        }
        if (window.HadronV5) window.HadronV5.renderSpeechSections();
      }

      function renderSpeechCards() {
        const pid = document.getElementById('speechPropSelect').value;
        const prop = state.properties.find(p => p.id === pid) || {};
        const t = prop.tracking || {};
        const m = prop.id ? computeMetrics(prop) : { totalVisits: 0, totalInq: 0 };
        const fillVars = (txt) => String(txt || '')
          .replace(/\{\{CODIGO\}\}/g, prop.code || '—')
          .replace(/\{\{DIRECCION\}\}/g, prop.address || '—')
          .replace(/\{\{LOCALIDAD\}\}/g, prop.location || '—')
          .replace(/\{\{AUTORIZACION\}\}/g, t.authType || 'Exclusiva')
          .replace(/\{\{INICIO\}\}/g, t.startDate || '—')
          .replace(/\{\{FIN\}\}/g, t.endDate || '—')
          .replace(/\{\{TIPO\}\}/g, prop.type || '—')
          .replace(/\{\{CARTEL\}\}/g, t.signPlaced || 'SI')
          .replace(/\{\{TASADO\}\}/g, t.appraisedPrice || '—')
          .replace(/\{\{PUBLICADO\}\}/g, t.publishedPrice || formatPriceSummary(prop))
          .replace(/\{\{PROPIETARIO\}\}/g, t.owner || 'Propietario')
          .replace(/\{\{VISITAS\}\}/g, String(m.totalVisits || 0))
          .replace(/\{\{CONSULTAS\}\}/g, String(m.totalInq || 0));

        const grid = document.getElementById('speechCardsGrid');
        grid.innerHTML = (state.speech_templates || []).map((tpl, i) => {
          const rendered = fillVars(tpl.body);
          return `
            <div class="cu-elevated p-4 flex flex-col justify-between space-y-3">
              <div class="space-y-2">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-xs font-semibold text-white">${esc(tpl.title)}</span>
                  <span class="text-[10px] px-2 py-0.5 rounded-full bg-[#0a84ff]/20 text-[#64d2ff]">${esc(tpl.category || 'Texto')}</span>
                </div>
                <textarea data-sp-idx="${i}" rows="9" class="cu-input w-full p-2.5 text-xs leading-relaxed">${esc(rendered)}</textarea>
              </div>
              <button type="button" data-copy-sp="${i}" class="cu-btn-primary w-full py-1.5 text-xs font-semibold">Copiar mensaje listo</button>
            </div>`;
        }).join('');
        grid.querySelectorAll('[data-copy-sp]').forEach(b => b.addEventListener('click', () => {
          const ta = grid.querySelector(`[data-sp-idx="${b.dataset.copySp}"]`);
          if (ta) navigator.clipboard?.writeText(ta.value).then(() => toast('Mensaje copiado al portapapeles.', 'success'));
        }));
      }
      document.getElementById('speechPropSelect').addEventListener('change', renderSpeechCards);

      // CRM Form Submits
      document.getElementById('formAddClient').addEventListener('submit', (e) => {
        e.preventDefault();
        state.clients.unshift({
          id: 'cl_' + Date.now(),
          name: document.getElementById('clName').value.trim(),
          rating: document.getElementById('clRating').value,
          clientRoles: (window.HadronClientRoles ? window.HadronClientRoles.getSelectedAddRoles() : [document.getElementById('clType').value]),
          clientType: (window.HadronClientRoles ? window.HadronClientRoles.getSelectedAddRoles().join(' · ') : document.getElementById('clType').value),
          phone: document.getElementById('clPhone').value.trim(),
          location: document.getElementById('clLocation').value.trim(),
          email: document.getElementById('clEmail').value.trim(),
          profession: document.getElementById('clProfession').value.trim(),
          relationship: document.getElementById('clRelationship').value.trim(),
          linkedProperties: window.HadronV5 ? [...window.HadronV5.pendingClientProps] : [],
          linkedProperty: (window.HadronV5 && window.HadronV5.pendingClientProps[0]) || '',
          notes: document.getElementById('clNotes').value.trim(),
          activityStatus: 'Contactado'
        });
        if (window.HadronV5) { window.HadronV5.pendingClientProps = []; window.HadronV5.renderPendingClientChips(); }
        e.target.reset(); markDirty(); renderCrm(); toast('Cliente agregado a la cartera.', 'success');
      });

      const pendingInqProps = [];
      const pendingInqClientIds = [];
      const renderPendingInqChips = () => {
        const pBox = document.getElementById('inqPendingPropChips');
        if (pBox) {
          pBox.innerHTML = pendingInqProps.map((code, i) =>
            `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#0a84ff]/15 border border-[#0a84ff]/30 text-[10.5px] font-mono-code text-[#64d2ff]">${esc(code)}<button type="button" data-rm-pend-prop="${i}" class="hover:text-[#ff6961] font-bold">×</button></span>`
          ).join('');
          pBox.querySelectorAll('[data-rm-pend-prop]').forEach(b => b.addEventListener('click', () => {
            pendingInqProps.splice(Number(b.dataset.rmPendProp), 1);
            renderPendingInqChips();
          }));
        }
        const cBox = document.getElementById('inqPendingClientChips');
        if (cBox) {
          cBox.innerHTML = pendingInqClientIds.map((cid, i) => {
            const cl = (state.clients || []).find(x => String(x.id) === String(cid));
            const label = cl ? cl.name : cid;
            return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#30d158]/15 border border-[#30d158]/30 text-[10.5px] text-[#30d158]">${esc(label)}<button type="button" data-rm-pend-cl="${i}" class="hover:text-[#ff6961] font-bold">×</button></span>`;
          }).join('');
          cBox.querySelectorAll('[data-rm-pend-cl]').forEach(b => b.addEventListener('click', () => {
            pendingInqClientIds.splice(Number(b.dataset.rmPendCl), 1);
            renderPendingInqChips();
          }));
        }
      };
      document.getElementById('btnAddInqProp')?.addEventListener('click', () => {
        const inp = document.getElementById('inqPropCode');
        const val = (inp?.value || '').trim().toUpperCase();
        if (!val) return;
        if (!pendingInqProps.includes(val)) pendingInqProps.push(val);
        if (inp) inp.value = '';
        renderPendingInqChips();
      });
      document.getElementById('btnAddInqClient')?.addEventListener('click', () => {
        const inp = document.getElementById('inqClientLinkInput');
        const raw = (inp?.value || '').trim();
        if (!raw) return;
        const match = (state.clients || []).find(c => String(c.name || '').toLowerCase() === raw.toLowerCase() || String(c.id) === raw);
        const val = match ? String(match.id) : raw;
        if (!pendingInqClientIds.includes(val)) pendingInqClientIds.push(val);
        if (inp) inp.value = '';
        renderPendingInqChips();
      });

      document.getElementById('formAddInquiry').addEventListener('submit', (e) => {
        e.preventDefault();
        const leadName = document.getElementById('inqName').value.trim();
        const singleProp = (document.getElementById('inqPropCode')?.value || '').trim().toUpperCase();
        const allProps = pendingInqProps.slice();
        if (singleProp && !allProps.includes(singleProp)) allProps.push(singleProp);

        const allClientIds = pendingInqClientIds.slice();
        const primaryClient = (state.clients || []).find(c => String(c.name || '').toLowerCase() === leadName.toLowerCase());
        if (primaryClient && !allClientIds.includes(String(primaryClient.id))) {
          allClientIds.unshift(String(primaryClient.id));
        }
        const singleClRaw = (document.getElementById('inqClientLinkInput')?.value || '').trim();
        if (singleClRaw) {
          const extraCl = (state.clients || []).find(c => String(c.name || '').toLowerCase() === singleClRaw.toLowerCase());
          if (extraCl && !allClientIds.includes(String(extraCl.id))) allClientIds.push(String(extraCl.id));
        }

        state.inquiries.unshift({
          id: 'inq_' + Date.now(),
          date: document.getElementById('inqDate').value || new Date().toISOString().slice(0, 10),
          name: leadName,
          searchTitle: (document.getElementById('inqSearchTitle')?.value || '').trim(),
          phone: document.getElementById('inqPhone').value.trim(),
          channel: document.getElementById('inqChannel').value,
          propertyCode: allProps[0] || '',
          propertyCodes: allProps,
          clientId: allClientIds[0] || '',
          linkedClientIds: allClientIds,
          businessType: document.getElementById('inqBusinessType')?.value || 'Compra',
          leadTag: document.getElementById('inqTag').value,
          loyaltyStatus: document.getElementById('inqLoyalty').value,
          currency: document.getElementById('inqCurrency').value,
          budget: Number(document.getElementById('inqBudget').value) || 0,
          notes: document.getElementById('inqNotes').value.trim()
        });
        pendingInqProps.length = 0;
        pendingInqClientIds.length = 0;
        renderPendingInqChips();
        e.target.reset(); markDirty(); renderAll(); if (window.HadronV5) { window.HadronV5.renderRightRail(); window.HadronV5.renderWeeklyAgenda(); }
        toast('Consulta registrada.', 'success');
      });

      document.getElementById('formAddSold').addEventListener('submit', (e) => {
        e.preventDefault();
        const code = document.getElementById('sdCode').value.trim().toUpperCase();
        if (code && window.HadronV5 && window.HadronV5.isAlreadySold(code)) {
          toast(`La propiedad ${code} ya está en Vendido Acumulado. Eliminala de esta lista primero si querés volver a cargarla.`, 'warn');
          return;
        }
        const rate = (window.HadronV5 && window.HadronV5.dollarInfo.avg) || 1600;
        let amtUsd = Number(document.getElementById('sdAmountUsd').value) || 0;
        let amtArs = Number(document.getElementById('sdAmountArs').value) || 0;
        if (!amtUsd && !amtArs) { toast('Ingresá el monto en USD o ARS.', 'warn'); return; }
        if (amtUsd > 0 && !amtArs) amtArs = Math.round(amtUsd * rate);
        if (amtArs > 0 && !amtUsd) amtUsd = Math.round(amtArs / rate);
        const pct = Number(document.getElementById('sdPct').value) || 0;
        const linkedProp = state.properties.find(p => String(p.code || '').toUpperCase() === code);
        if (linkedProp) {
          linkedProp.tracking = linkedProp.tracking || {};
          linkedProp.tracking.marketStatus = 'Vendida';
          linkedProp.mpStatus = 'Vendido';
        }
        state.sold_records.unshift({
          id: 'sd_' + Date.now(),
          code,
          address: document.getElementById('sdAddress').value.trim(),
          propertyType: linkedProp?.propertyType || 'Casa',
          operationType: linkedProp?.operationType || 'Venta',
          year: Number(document.getElementById('sdYear').value) || new Date().getFullYear(),
          month: new Date().getMonth() + 1,
          currency: amtUsd > 0 ? 'USD' : 'ARS',
          amountUsd: amtUsd,
          amountArs: amtArs,
          listedAmount: Number(linkedProp?.tracking?.publishedPrice) || amtUsd,
          finalAmount: amtUsd,
          daysOnMarket: linkedProp ? computeMetrics(linkedProp).totalDays : 0,
          commissionPct: pct,
          commissionAmount: (amtUsd * pct) / 100,
          notes: document.getElementById('sdNotes').value.trim()
        });
        const arsEl = document.getElementById('sdAmountArs'); if (arsEl) delete arsEl.dataset.manualOverride;
        e.target.reset(); markDirty(); renderAll(); if (window.HadronV5) window.HadronV5.renderRightRail();
        toast(linkedProp ? `Venta registrada y ${code} marcada como Vendida.` : 'Venta registrada.', 'success');
      });

      document.getElementById('searchClients')?.addEventListener('input', renderCrm);

      // ---------- MANUAL PROPERTY CREATION + MANUAL PHOTO UPLOAD ----------
      function toggleNewPropModal(show) {
        const m = document.getElementById('newPropModal');
        m.classList.toggle('hidden', !show);
        m.classList.toggle('flex', show);
      }
      async function openNewPropWithCode() {
        toggleNewPropModal(true);
        try {
          const r = await fetch('/api/next-code');
          const d = await r.json();
          if (d.code) {
            state.nextRaizCode = d.code;
            document.getElementById('npCode').placeholder = `Auto: ${d.code}`;
            if (!document.getElementById('npCode').value) document.getElementById('npCode').value = d.code;
          }
        } catch (_) {}
      }
      document.getElementById('btnOpenNewProp').addEventListener('click', openNewPropWithCode);
      document.getElementById('btnGoManualFromUpload')?.addEventListener('click', () => { switchMainTab('propiedades'); openNewPropWithCode(); });
      document.getElementById('btnCloseNewProp').addEventListener('click', () => toggleNewPropModal(false));
      document.getElementById('btnCancelNewProp').addEventListener('click', () => toggleNewPropModal(false));

      document.getElementById('formNewProp').addEventListener('submit', async (e) => {
        e.preventDefault();
        setLoading(true, 'Creando propiedad...', 'Guardando ficha en SQLite');
        try {
          const payload = {
            code: document.getElementById('npCode').value.trim(),
            propertyType: document.getElementById('npPropType').value,
            operationType: document.getElementById('npOpType').value,
            owner: document.getElementById('npOwner').value.trim(),
            address: document.getElementById('npAddress').value.trim(),
            location: document.getElementById('npLocation').value.trim(),
            priceUsd: Number(document.getElementById('npPriceUsd').value) || 0,
            priceArs: Number(document.getElementById('npPriceArs').value) || 0,
            expensesAmount: Number(document.getElementById('npExpensesAmount').value) || 0,
            expensesCurrency: document.getElementById('npExpensesCurrency').value || 'ARS',
            authType: document.getElementById('npAuthType').value,
            surfaces: document.getElementById('npSurfaces').value.trim(),
            services: document.getElementById('npServices').value.trim(),
            description: document.getElementById('npDescription').value.trim()
          };
          const r = await fetch('/api/property/create', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
          const d = await r.json();
          if (!r.ok) throw new Error(d.detail || 'No se pudo crear la propiedad');

          // Upload initial photos if attached
          const photoFiles = document.getElementById('npPhotos').files;
          if (photoFiles && photoFiles.length) {
            const fd = new FormData();
            Array.from(photoFiles).forEach(f => fd.append('files', f, f.name));
            const rp = await fetch(`/api/property/${encodeURIComponent(d.property.code)}/photos`, { method: 'POST', body: fd });
            const dp = await rp.json();
            if (rp.ok && dp.properties) d.properties = dp.properties;
          }

          state.properties = d.properties || state.properties;
          state.selectedId = d.property.id;
          e.target.reset();
          toggleNewPropModal(false);
          renderAll();
          toast(`Propiedad ${d.property.code} creada correctamente.`, 'success');
        } catch (err) {
          toast(err.message, 'error');
        } finally {
          setLoading(false);
        }
      });

      document.getElementById('btnManualPhotoUpload').addEventListener('click', () => document.getElementById('manualPhotoInput').click());
      document.getElementById('manualPhotoInput').addEventListener('change', async (e) => {
        const files = Array.from(e.target.files || []);
        const p = state.properties.find(x => x.id === state.selectedId);
        if (!files.length || !p) return;
        setLoading(true, 'Subiendo fotos...', `Guardando ${files.length} imagen(es) en ${p.code}`);
        try {
          const fd = new FormData();
          files.forEach(f => fd.append('files', f, f.name));
          const r = await fetch(`/api/property/${encodeURIComponent(p.code)}/photos`, { method: 'POST', body: fd });
          const d = await r.json();
          if (!r.ok) throw new Error(d.detail || 'Error subiendo fotos');
          state.properties = d.properties || state.properties;
          renderAll();
          toast(`Se agregaron ${d.added} foto(s) a ${p.code}.`, 'success');
        } catch (err) {
          toast(err.message, 'error');
        } finally {
          e.target.value = '';
          setLoading(false);
        }
      });

      // ---------- BATCH UPLOAD & DRAG-AND-DROP ----------
      function startPollingJob(jobId) {
        activeJobId = jobId;
        document.getElementById('batchJobPanel').classList.remove('hidden');
        clearInterval(jobPollTimer);
        jobPollTimer = setInterval(async () => {
          try {
            const r = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`);
            if (!r.ok) return;
            const j = await r.json();
            const pct = j.total > 0 ? Math.min(100, Math.round((j.processed / j.total) * 100)) : 5;
            document.getElementById('batchJobTitle').textContent = j.message || 'Procesando lote...';
            document.getElementById('batchJobBar').style.width = `${pct}%`;
            document.getElementById('batchJobStats').textContent = `${j.processed} / ${j.total} (${pct}%) · +${j.added} nuevas, ${j.merged} actualizadas`;
            document.getElementById('batchJobCurrent').textContent = j.current_item || '';
            if (['done', 'cancelled', 'error'].includes(j.status)) {
              clearInterval(jobPollTimer); activeJobId = null;
              await loadFromBackend();
              toast(j.status === 'done' ? `Lote finalizado: ${j.added} nuevas, ${j.merged} actualizadas.` : (j.message || 'Tarea detenida.'), j.status === 'error' ? 'error' : 'success');
              setTimeout(() => document.getElementById('batchJobPanel').classList.add('hidden'), 4500);
            }
          } catch (_) {}
        }, 550);
      }

      document.getElementById('btnCancelJob').addEventListener('click', async () => { if (activeJobId) await fetch(`/api/jobs/${encodeURIComponent(activeJobId)}/cancel`, { method: 'POST' }); });

      async function triggerJob(endpoint, waitTitle) {
        setLoading(true, waitTitle, 'Esperando selección en el diálogo del sistema');
        try {
          const r = await fetch(endpoint, { method: 'POST' });
          const d = await r.json();
          if (d.status === 'started' && d.job_id) startPollingJob(d.job_id);
          else if (d.status === 'ok') { state.properties = d.properties || []; if (d.last_id) state.selectedId = d.last_id; renderAll(); toast(`${d.detected}: ${d.added} nuevas, ${d.merged} actualizadas.`, 'success'); }
          else if (d.status === 'cancelled') { toast('Selección cancelada.', 'info'); }
          else if (d.detail || d.status === 'error') { toast(d.detail || 'No se pudieron importar los archivos.', 'error'); }
        } catch (err) { toast(err.message || String(err), 'error'); }
        finally { setLoading(false); }
      }
      document.getElementById('btnSystemFolder').addEventListener('click', () => triggerJob('/api/jobs/start-folder', 'Seleccionar carpeta de archivos...'));
      document.getElementById('btnSystemZip')?.addEventListener('click', () => triggerJob('/api/jobs/start-zip', 'Seleccionar archivo comprimido (.ZIP / .7z / .RAR)...'));
      document.getElementById('btnSystemFiles').addEventListener('click', () => triggerJob('/api/ingest-system-files', 'Seleccionar PDF / HTML...'));

      async function collectEntryFiles(entry, prefix = '') {
        if (!entry) return [];
        if (entry.isFile) return new Promise(res => entry.file(f => res([{ file: f, relPath: prefix + f.name }]), () => res([])));
        if (entry.isDirectory) {
          const reader = entry.createReader();
          const all = [];
          const readBatch = () => new Promise(res => reader.readEntries(res, () => res([])));
          while (true) { const batch = await readBatch(); if (!batch.length) break; for (const child of batch) all.push(...await collectEntryFiles(child, prefix + entry.name + '/')); }
          return all;
        }
        return [];
      }

      async function uploadCollectedFiles(entries) {
        if (!entries.length) return;
        setLoading(true, 'Importando archivos arrastrados...', `${entries.length} elemento(s)`);
        try {
          const fd = new FormData();
          entries.forEach(item => { fd.append('files', item.file, item.file.name); fd.append('rel_paths', item.relPath || item.file.name); });
          const r = await fetch('/api/ingest', { method: 'POST', body: fd });
          const d = await r.json();
          if (d.status === 'started' && d.job_id) startPollingJob(d.job_id);
          else { state.properties = d.properties || []; if (d.last_id) state.selectedId = d.last_id; renderAll(); toast(`${d.detected}: ${d.added} nuevas, ${d.merged} actualizadas.`, 'success'); }
        } catch (err) { toast(err.message, 'error'); }
        finally { setLoading(false); }
      }

      const dz = document.getElementById('dropZone');
      ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('drop-active'); }));
      ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('drop-active'); }));
      dz.addEventListener('drop', async e => {
        if (window.__TAURI__ && window.__TAURI__.event) return; // handled natively via tauri://drag-drop
        const items = Array.from(e.dataTransfer?.items || []);
        const handles = items.map(it => (it.webkitGetAsEntry ? it.webkitGetAsEntry() : null)).filter(Boolean);
        if (handles.length) {
          const collected = [];
          for (const h of handles) collected.push(...await collectEntryFiles(h, ''));
          uploadCollectedFiles(collected);
        } else if (e.dataTransfer?.files) {
          uploadCollectedFiles(Array.from(e.dataTransfer.files).map(f => ({ file: f, relPath: f.name })));
        }
      });

      // Native Tauri 2.0 Drag & Drop (soporta carpetas completas, PDFs, HTML + _files, ZIP, 7z y RAR)
      if (window.__TAURI__ && window.__TAURI__.event && typeof window.__TAURI__.event.listen === 'function') {
        window.__TAURI__.event.listen('tauri://drag-enter', () => {
          if (dz) dz.classList.add('drop-active');
        }).catch(() => {});
        window.__TAURI__.event.listen('tauri://drag-leave', () => {
          if (dz) dz.classList.remove('drop-active');
        }).catch(() => {});
        window.__TAURI__.event.listen('tauri://drag-drop', async (event) => {
          if (dz) dz.classList.remove('drop-active');
          const paths = (event && event.payload && Array.isArray(event.payload.paths)) ? event.payload.paths : [];
          if (!paths.length) return;
          setLoading(true, 'Importando archivos y carpetas arrastradas...', `${paths.length} elemento(s)`);
          try {
            const r = await fetch('/api/ingest-paths', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ paths })
            });
            const d = await r.json();
            if (d.status === 'ok') {
              state.properties = d.properties || [];
              if (d.last_id) state.selectedId = d.last_id;
              renderAll();
              toast(`${d.detected}: ${d.added} nuevas, ${d.merged} actualizadas.`, 'success');
            } else if (d.detail) {
              toast(d.detail, 'error');
            }
          } catch (err) {
            toast(err.message || String(err), 'error');
          } finally {
            setLoading(false);
          }
        }).catch(() => {});
      }

      // ---------- EXPORT MODAL, BACKUP & DIAGNOSTIC LOGS ----------
      function showDoneModal(data, label, openBtnText = 'Abrir archivo') {
        lastExportedPath = data.path || '';
        document.getElementById('excelDoneTitle').textContent = `¡${label} listo!`;
        document.getElementById('excelDoneSub').textContent = `Se guardó "${data.filename}" correctamente en tu carpeta de trabajo.`;
        document.getElementById('excelDonePath').textContent = data.path || '';
        document.getElementById('btnExcelOpenFile').textContent = openBtnText;
        const modal = document.getElementById('excelDoneModal');
        modal.classList.remove('hidden'); modal.classList.add('flex');
        if (window.lucide) window.lucide.createIcons();
      }
      document.getElementById('btnExcelCloseModal').addEventListener('click', () => { document.getElementById('excelDoneModal').classList.add('hidden'); document.getElementById('excelDoneModal').classList.remove('flex'); });
      document.getElementById('btnExcelCopyPath').addEventListener('click', () => { if (lastExportedPath) navigator.clipboard?.writeText(lastExportedPath).then(() => toast('Ruta copiada.', 'success')); });
      async function openLocalPath(reveal) {
        if (!lastExportedPath) return;
        const r = await fetch('/api/open-path', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: lastExportedPath, reveal }) });
        if (!r.ok) { const d = await r.json(); toast(d.detail || 'No se pudo abrir', 'error'); }
      }
      document.getElementById('btnExcelOpenFile').addEventListener('click', () => openLocalPath(false));
      document.getElementById('btnExcelOpenFolder').addEventListener('click', () => openLocalPath(true));

      async function syncLocalMetaBeforeBackup() {
        try {
          if (window.HadronSpellcheck && typeof window.HadronSpellcheck.getCustomDict === 'function') {
            state.spell_custom_dict = window.HadronSpellcheck.getCustomDict();
          }
          await saveStateToDisk(false);
        } catch (_) {}
        try {
          const uiAg = document.getElementById('cfgBrokerAgency')?.value?.trim() || '';
          const uiCr = document.getElementById('cfgBrokerCredential')?.value?.trim() || '';
          const uiPref = document.getElementById('cfgAgencyPrefix')?.value?.trim() || '';
          const lsAg = (localStorage.getItem('hadron_pdf_broker_agency') || '').trim();
          const lsCr = (localStorage.getItem('hadron_pdf_broker_credential') || '').trim();
          const lsInc = localStorage.getItem('hadron_pdf_include_broker');
          const effAg = uiAg || (state.config && state.config.broker_agency) || lsAg || '';
          const effCr = uiCr || (state.config && state.config.broker_credential) || lsCr || '';
          const effPref = uiPref || (state.config && state.config.agency_code_prefix) || '';
          const effInc = lsInc !== null ? (lsInc === 'true') : (state.config && typeof state.config.pdf_include_broker === 'boolean' ? state.config.pdf_include_broker : true);
          if (effAg || effCr || effPref) {
            const cfgRes = await fetch('/api/config', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                broker_agency: effAg,
                broker_credential: effCr,
                agency_code_prefix: effPref,
                pdf_include_broker: effInc
              })
            });
            if (cfgRes.ok) {
              const cfgOut = await cfgRes.json();
              if (cfgOut && cfgOut.config) {
                state.config = Object.assign(state.config || {}, cfgOut.config);
              }
            }
          }
        } catch (_) {}
      }

      async function runPostExport(url, label, openBtnText) {
        if (url === '/api/backup/export') {
          setLoading(true, 'Preparando respaldo completo...', 'Guardando diccionario, configuración y base SQLite', 25, 'Paso 1 de 2 · Consolidando datos locales');
          await syncLocalMetaBeforeBackup();
          setLoading(true, `Generando ${label}...`, 'Empaquetando base SQLite, fotos, notas, inmobiliaria y diccionario', 68, 'Paso 2 de 2 · Generando paquete .ZIP firmado (SHA-256)');
        } else {
          if (state.isDirty) { try { await saveStateToDisk(false); } catch (_) {} }
          setLoading(true, `Generando ${label}...`, 'Procesando exportación');
        }
        try {
          const r = await fetch(url, { method: 'POST' });
          const d = await r.json();
          if (!r.ok) throw new Error(d.detail || 'Error en exportación');
          if (d.status === 'cancelled' || d.cancelled) return;
          if (d.inside_workspace_warning) {
            toast('Backup guardado, pero quedó dentro de la carpeta de datos. Movelo a otro lugar: el desinstalador puede borrar esa carpeta.', 'warn');
          }
          showDoneModal(d, label, openBtnText);
          if (url.startsWith('/api/export/excel')) setTimeout(() => { if (window.HadronRefreshExportsHistory) window.HadronRefreshExportsHistory(); }, 250);
        } catch (err) { toast(err.message, 'error'); }
        finally { setLoading(false); }
      }

      document.getElementById('btnExportExcel')?.addEventListener('click', () => runPostExport('/api/export/excel', 'Excel de Cartelera de Propiedades', 'Abrir Excel'));
      document.getElementById('btnExportExcelGlobal')?.addEventListener('click', () => runPostExport('/api/export/excel-global', 'Excel Global (Todas las Bases)', 'Abrir Excel Global'));

      async function refreshExportsHistory() {
        const listEl = document.getElementById('exportsHistoryList');
        const cntEl = document.getElementById('exportsHistoryCount');
        if (!listEl) return;
        try {
          const r = await fetch('/api/exports/history');
          if (!r.ok) return;
          const d = await r.json();
          const items = Array.isArray(d.items) ? d.items : [];
          if (cntEl) cntEl.textContent = `${items.length} ${items.length === 1 ? 'archivo' : 'archivos'}`;
          if (!items.length) {
            listEl.innerHTML = '<div class="text-xs text-[#8e8e93] py-2">Sin exportaciones registradas en <span class="font-mono-code">exportaciones/</span> todavía.</div>';
            return;
          }
          const badgeColors = {
            global: 'bg-[#0a84ff]/20 text-[#64d2ff] border-[#0a84ff]/35',
            executive: 'bg-[#30d158]/20 text-[#30d158] border-[#30d158]/35',
            clients: 'bg-[#30d158]/15 text-[#86efac] border-[#30d158]/25',
            inquiries: 'bg-[#ff9f0a]/20 text-[#ff9f0a] border-[#ff9f0a]/35',
            agenda: 'bg-[#bf5af2]/20 text-[#d8b4fe] border-[#bf5af2]/35',
            sold: 'bg-[#30d158]/20 text-[#30d158] border-[#30d158]/35',
            calendar: 'bg-[#64d2ff]/20 text-[#64d2ff] border-[#64d2ff]/35',
            client: 'bg-white/10 text-[#d1d1d6] border-white/15'
          };
          listEl.innerHTML = items.map((it) => {
            const kb = Math.max(1, Math.round((Number(it.size_bytes) || 0) / 1024));
            const bc = badgeColors[it.kind] || 'bg-white/10 text-[#d1d1d6] border-white/15';
            return `<div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/10 transition">
              <div class="min-w-0 flex-1 flex items-center gap-2 flex-wrap">
                <span class="text-[10px] font-semibold px-2 py-0.5 rounded-md border shrink-0 ${bc}">${esc(it.label || 'Excel')}</span>
                <span class="text-xs font-mono-code text-white truncate">${esc(it.filename)}</span>
                <span class="text-[10.5px] text-[#8e8e93] shrink-0">${esc(it.modified_display || '')} · ${kb} KB</span>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <button type="button" data-exp-open="${esc(it.path)}" class="cu-btn-secondary px-2.5 py-1 text-[11px] font-semibold">Abrir</button>
                <button type="button" data-exp-reveal="${esc(it.path)}" class="cu-btn-secondary px-2 py-1 text-[11px]" title="Mostrar en carpeta">📁</button>
              </div>
            </div>`;
          }).join('');
          listEl.querySelectorAll('[data-exp-open]').forEach((b) => {
            b.addEventListener('click', () => {
              fetch('/api/open-path', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: b.dataset.expOpen, reveal: false }) }).catch(() => {});
            });
          });
          listEl.querySelectorAll('[data-exp-reveal]').forEach((b) => {
            b.addEventListener('click', () => {
              fetch('/api/open-path', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: b.dataset.expReveal, reveal: true }) }).catch(() => {});
            });
          });
        } catch (_) {}
      }
      window.HadronRefreshExportsHistory = refreshExportsHistory;
      document.getElementById('btnRefreshExportsHistory')?.addEventListener('click', () => refreshExportsHistory());
      setTimeout(() => refreshExportsHistory(), 800);

      // Centro de Logs minimizable (contraído por defecto)
      const toggleLogsPanel = () => {
        const body = document.getElementById('logsCollapsibleBody');
        const btn = document.getElementById('btnToggleLogsPanel');
        const chev = document.getElementById('logsToggleChevron') || btn?.querySelector('svg, i');
        if (!body) return;
        const willOpen = body.classList.contains('hidden');
        body.classList.toggle('hidden', !willOpen);
        if (btn) btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
        if (chev) chev.classList.toggle('rotate-180', willOpen);
        if (willOpen) refreshLogs(false);
      };
      document.getElementById('logsCollapsibleHeader')?.addEventListener('click', toggleLogsPanel);
      document.getElementById('btnExpCal')?.addEventListener('click', () => runPostExport('/api/export/excel-calendar', 'Excel Calendario', 'Abrir Excel'));
      document.getElementById('btnExpClients')?.addEventListener('click', () => runPostExport('/api/export/excel-clients', 'Excel Clientes', 'Abrir Excel'));
      document.getElementById('btnExpInq')?.addEventListener('click', () => runPostExport('/api/export/excel-inquiries', 'Excel Consultas', 'Abrir Excel'));
      document.getElementById('btnExpAgenda')?.addEventListener('click', () => runPostExport('/api/export/excel-agenda', 'Excel Agenda Semanal', 'Abrir Excel'));
      document.getElementById('btnExpSold')?.addEventListener('click', () => runPostExport('/api/export/excel-sold', 'Excel Vendido y Gráficas', 'Abrir Excel'));
      document.getElementById('btnExpNotes')?.addEventListener('click', () => runPostExport('/api/notes/export', 'Notas por Categoría (.ZIP)', 'Abrir ZIP de Notas'));
      document.getElementById('btnExportNotesFromTab')?.addEventListener('click', () => {
        document.getElementById('noteContextMenu')?.classList.add('hidden');
        runPostExport('/api/notes/export', 'Notas por Categoría (.ZIP)', 'Abrir ZIP de Notas');
      });
      document.getElementById('btnTableExportExcel').addEventListener('click', () => runPostExport('/api/export/excel', 'Excel Ejecutivo', 'Abrir Excel'));
      document.getElementById('btnClientExcel').addEventListener('click', () => {
        const p = state.properties.find(x => x.id === state.selectedId);
        if (!p) return toast('Seleccioná una propiedad primero.', 'warn');
        runPostExport(`/api/export/client-excel/${encodeURIComponent(p.code)}`, `Excel Exposición ${p.code}`, 'Abrir Excel');
      });
      document.getElementById('btnExportLogs').addEventListener('click', () => runPostExport('/api/logs/export', 'Reporte de Logs Diagnósticos', 'Abrir reporte .txt'));

      async function refreshAllAfterBackupRestore(d) {
        setLoading(true, 'Actualizando interfaz de HADRON...', 'Aplicando configuración, diccionario, fotos y cartera restaurada', 86, 'Paso 4 de 4 · Recargando módulos en memoria');
        if (d && d.config && typeof d.config === 'object') {
          state.config = Object.assign(state.config || {}, d.config);
          try {
            if (d.config.broker_agency) localStorage.setItem('hadron_pdf_broker_agency', String(d.config.broker_agency).trim());
            if (d.config.broker_credential) localStorage.setItem('hadron_pdf_broker_credential', String(d.config.broker_credential).trim());
            if (typeof d.config.pdf_include_broker === 'boolean') {
              localStorage.setItem('hadron_pdf_include_broker', d.config.pdf_include_broker ? 'true' : 'false');
            }
          } catch (_) {}
          if (window.HadronApplyConfigToUi) window.HadronApplyConfigToUi(state.config);
        }
        if (d && Array.isArray(d.spell_custom_dict) && window.HadronSpellcheck?.importCustomDict) {
          window.HadronSpellcheck.importCustomDict(d.spell_custom_dict, true);
        }
        window._hadronMediaEpoch = Date.now();
        try {
          if (window.HadronNotes) window.HadronNotes._loaded = false;
          if (window.HadronPropertiesWorkspace?.closeAllTabs) window.HadronPropertiesWorkspace.closeAllTabs();
          if (window.HadronClientsWorkspace?.closeAllTabs) window.HadronClientsWorkspace.closeAllTabs();
          if (window.HadronInquiriesWorkspace?.closeAllTabs) window.HadronInquiriesWorkspace.closeAllTabs();
        } catch (_) {}

        const stRes = await fetch('/api/state');
        if (stRes.ok) {
          const fresh = await stRes.json();
          state.config = fresh.config || state.config || {};
          state.properties = fresh.properties || [];
          state.clients = fresh.clients || [];
          state.inquiries = fresh.inquiries || [];
          state.weekly_activity = fresh.weekly_activity || [];
          state.sold_records = fresh.sold_records || [];
          state.speech_templates = fresh.speech_templates || [];
          state.tasks = fresh.tasks || [];
          state.business_goals = fresh.business_goals || [];
          state.spell_custom_dict = Array.isArray(fresh.spell_custom_dict) ? fresh.spell_custom_dict : [];
          if (fresh.next_raiz_code) state.nextRaizCode = fresh.next_raiz_code;
          if (window.HadronApplyConfigToUi) window.HadronApplyConfigToUi(state.config);
          if (window.HadronSpellcheck?.importCustomDict) {
            window.HadronSpellcheck.importCustomDict(state.spell_custom_dict, true);
            window.HadronSpellcheck.refreshCounter?.();
          }
        }
        state.selectedId = state.properties[0]?.id || null;
        if (window.HadronNotes && typeof window.HadronNotes.loadNotes === 'function') {
          try { await window.HadronNotes.loadNotes(); } catch (_) {}
        }
        renderAll();
        if (window.HadronApp && window.HadronApp.syncEverything) window.HadronApp.syncEverything();
        if (window.HadronMobileWorkspace?.updateTasksFabBadge) window.HadronMobileWorkspace.updateTasksFabBadge();
        setLoading(true, '¡Backup cargado y detectado!', 'Todos los archivos y datos ya están activos', 100, 'Completado ✓');
        await new Promise((resolve) => setTimeout(resolve, 260));
      }

      let _hotRefreshRunning = false;
      let _hotRefreshDeferTimer = null;
      async function hotRefreshFromDisk(opts) {
        const force = Boolean(opts && opts.force);
        if (_hotRefreshRunning) return false;
        if (!force) {
          const ae = document.activeElement;
          const editingField = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable);
          if (editingField || state.isDirty) {
            if (!_hotRefreshDeferTimer) {
              _hotRefreshDeferTimer = setTimeout(() => {
                _hotRefreshDeferTimer = null;
                hotRefreshFromDisk({ silent: true, force: false });
              }, 3500);
            }
            return false;
          }
        }
        _hotRefreshRunning = true;
        try {
          const prevSelectedId = state.selectedId;
          const stRes = await fetch('/api/state');
          if (!stRes.ok) return false;
          const fresh = await stRes.json();
          state.config = fresh.config || state.config || {};
          state.properties = fresh.properties || [];
          state.clients = fresh.clients || [];
          state.inquiries = fresh.inquiries || [];
          state.weekly_activity = fresh.weekly_activity || [];
          state.sold_records = fresh.sold_records || [];
          state.speech_templates = fresh.speech_templates || [];
          state.tasks = fresh.tasks || [];
          state.business_goals = fresh.business_goals || [];
          state.spell_custom_dict = Array.isArray(fresh.spell_custom_dict) ? fresh.spell_custom_dict : [];
          if (fresh.next_raiz_code) state.nextRaizCode = fresh.next_raiz_code;
          if (prevSelectedId && state.properties.some((p) => p.id === prevSelectedId)) {
            state.selectedId = prevSelectedId;
          } else if (!state.selectedId && state.properties.length) {
            state.selectedId = state.properties[0].id;
          }
          window._hadronMediaEpoch = Date.now();
          if (window.HadronApplyConfigToUi) window.HadronApplyConfigToUi(state.config);
          if (window.HadronSpellcheck?.importCustomDict) {
            window.HadronSpellcheck.importCustomDict(state.spell_custom_dict, true);
          }
          if (window.HadronNotes && typeof window.HadronNotes.loadNotes === 'function') {
            try { await window.HadronNotes.loadNotes(); } catch (_) {}
          }
          renderAll();
          if (window.HadronApp && window.HadronApp.syncEverything) window.HadronApp.syncEverything();
          if (window.HadronMobileWorkspace?.updateTasksFabBadge) window.HadronMobileWorkspace.updateTasksFabBadge();
          return true;
        } catch (_) {
          return false;
        } finally {
          _hotRefreshRunning = false;
        }
      }
      window.HadronHotRefreshFromDisk = hotRefreshFromDisk;

      async function runManualBackupRestore() {
        setLoading(true, 'Esperando selección de Backup (.ZIP)...', 'Restaurará propiedades, CRM, fotos, notas, inmobiliaria y diccionario', 12, 'Paso 1 de 4 · Seleccioná el paquete .ZIP');
        try {
          const r = await fetch('/api/backup/restore', { method: 'POST' });
          const d = await r.json();
          if (!r.ok) throw new Error(d.detail || 'Error al restaurar backup');
          if (d.status === 'cancelled') return;
          await refreshAllAfterBackupRestore(d);
          if (window.HadronV65) window.HadronV65.showRestoreReport(d);
          toast('Backup restaurado y detectado al instante ✓', 'success');
        } catch (err) { toast(err.message, 'error'); }
        finally { setLoading(false); }
      }

      async function refreshLogs(showFeedback) {
        const btn = document.getElementById('btnRefreshLogs');
        const badge = document.getElementById('logsLastUpdated');
        const box = document.getElementById('logViewerBox');
        if (btn) btn.disabled = true;
        try {
          const lvl = document.getElementById('logLevelFilter')?.value || 'ALL';
          const r = await fetch(`/api/logs?level=${encodeURIComponent(lvl)}&limit=200&_t=${Date.now()}`);
          const d = await r.json();
          const logs = Array.isArray(d.logs) ? d.logs : [];
          if (box) {
            box.innerHTML = logs.length ? logs.slice().reverse().map(l => {
              const c = l.level === 'ERROR' ? 'text-[#ff6961]' : (l.level === 'WARNING' ? 'text-[#ff9f0a]' : 'text-[#d1d1d6]');
              return `<div class="${c} break-all">${esc(l.message)}</div>`;
            }).join('') : '<div class="text-[#98989d]">Sin eventos registrados para este filtro.</div>';
            const scrollBottom = () => { box.scrollTop = box.scrollHeight; };
            scrollBottom();
            requestAnimationFrame(scrollBottom);
            setTimeout(scrollBottom, 60);
          }
          if (badge) {
            const now = new Date();
            badge.textContent = `Actualizado ${now.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} (${logs.length})`;
          }
          if (showFeedback) toast(`Logs actualizados (${logs.length} líneas).`, 'info');
        } catch (err) {
          if (box) box.innerHTML = `<div class="text-[#ff6961]">Error cargando logs: ${esc(err && err.message || String(err))}</div>`;
          if (showFeedback) toast('No se pudieron actualizar los logs.', 'error');
        } finally {
          if (btn) btn.disabled = false;
        }
      }
      document.getElementById('btnRefreshLogs')?.addEventListener('click', () => refreshLogs(true));
      document.getElementById('logLevelFilter')?.addEventListener('change', () => refreshLogs(false));

      document.getElementById('btnSyncPropertyPhotos')?.addEventListener('click', async () => {
        const p = state.properties.find(x => x.id === state.selectedId);
        if (!p || !p.code) return;
        const btn = document.getElementById('btnSyncPropertyPhotos');
        if (btn) btn.disabled = true;
        try {
          await saveStateToDisk(true);
          const r = await fetch(`/api/property/${encodeURIComponent(p.code)}/sync-photos`, { method: 'POST' });
          const d = await r.json();
          if (!r.ok) throw new Error(d.detail || 'Error al sincronizar fotos');
          if (d.folder) window.HadronApi?.clearPhotoCache?.(d.folder);
          if (Array.isArray(d.properties)) state.properties = d.properties;
          renderAll();
          toast(`Fotos actualizadas: ${d.moved || 0} organizadas, ${d.discovered || 0} nuevas, ${d.discarded || 0} descartadas.`, 'ok');
        } catch (err) {
          toast(err.message || 'Error al refrescar fotos.', 'error');
        } finally {
          if (btn) btn.disabled = false;
        }
      });

      // ---------- GENERAL EVENT BINDINGS ----------
      // View selector handled by HadronV6.bindViewSelector()
      function toggleOptionsModal(show) {
        const m = document.getElementById('optionsModal');
        m.classList.toggle('hidden', !show);
        m.classList.toggle('flex', show);
        if (show && window.lucide) window.lucide.createIcons();
      }
      document.getElementById('btnOpenOptions').addEventListener('click', () => toggleOptionsModal(true));
      document.getElementById('btnCloseOptions').addEventListener('click', () => toggleOptionsModal(false));
      document.getElementById('btnCloseOptionsBottom').addEventListener('click', () => toggleOptionsModal(false));
      window.bindSafeBackdropClose?.(document.getElementById('optionsModal'), () => toggleOptionsModal(false));
      window.HadronSyncLocalMetaBeforeBackup = syncLocalMetaBeforeBackup;
      window.HadronExportBackupZip = () => {
        toggleOptionsModal(false);
        runPostExport('/api/backup/export', 'Paquete de Migración (.ZIP completo)', 'Abrir .ZIP');
      };
      document.getElementById('btnOptBackupExport')?.addEventListener('click', () => window.HadronExportBackupZip());
      const fullWarnModal = document.getElementById('fullRestoreWarnModal');
      const toggleFullWarnModal = (open) => {
        if (!fullWarnModal) return;
        fullWarnModal.classList.toggle('hidden', !open);
        fullWarnModal.classList.toggle('flex', open);
      };
      window.HadronOpenFullRestoreWarn = () => {
        toggleOptionsModal(false);
        toggleFullWarnModal(true);
      };
      window.HadronOpenSelectiveRestore = () => {
        toggleOptionsModal(false);
        toggleSelRestoreModal(true);
      };
      document.getElementById('btnOptBackupRestore')?.addEventListener('click', () => window.HadronOpenSelectiveRestore());

      // Ordenamiento por clic en encabezados de Clientes y Consultas
      document.querySelectorAll('[data-cl-sort]').forEach(th => {
        th.addEventListener('click', () => {
          window._hadronClientSort = window._hadronClientSort || { col: 'rating', dir: 'asc' };
          const col = th.dataset.clSort;
          if (window._hadronClientSort.col === col) {
            window._hadronClientSort.dir = window._hadronClientSort.dir === 'asc' ? 'desc' : 'asc';
          } else {
            window._hadronClientSort = { col, dir: 'asc' };
          }
          renderCrm();
        });
      });
      document.querySelectorAll('[data-inq-sort]').forEach(th => {
        th.addEventListener('click', () => {
          window._hadronInqSort = window._hadronInqSort || { col: 'date', dir: 'desc' };
          const col = th.dataset.inqSort;
          if (window._hadronInqSort.col === col) {
            window._hadronInqSort.dir = window._hadronInqSort.dir === 'asc' ? 'desc' : 'asc';
          } else {
            window._hadronInqSort = { col, dir: (col === 'budget' || col === 'matches' || col === 'date') ? 'desc' : 'asc' };
          }
          renderCrm();
        });
      });

      // Acciones en lote sobre Propiedades seleccionadas
      const exitPropSelectionMode = () => {
        window._hadronPropSelectionMode = false;
        window._hadronPropLastSelIdx = null;
        window._hadronSelectedPropIds = window._hadronSelectedPropIds || new Set();
        window._hadronSelectedPropIds.clear();
        const chkAll = document.getElementById('chkSelectAllProps');
        if (chkAll) chkAll.checked = false;
        if (typeof window._hadronSyncPropSelectionUi === 'function') {
          window._hadronSyncPropSelectionUi();
        } else {
          document.getElementById('propBulkBar')?.classList.add('hidden');
        }
      };
      document.getElementById('btnTogglePropSelectionMode')?.addEventListener('click', () => {
        window._hadronSelectedPropIds = window._hadronSelectedPropIds || new Set();
        const isActive = Boolean(window._hadronPropSelectionMode || window._hadronSelectedPropIds.size > 0);
        if (isActive) {
          exitPropSelectionMode();
        } else {
          window._hadronPropSelectionMode = true;
          window._hadronPropLastSelIdx = null;
          if (typeof window._hadronSyncPropSelectionUi === 'function') window._hadronSyncPropSelectionUi();
          else document.getElementById('propBulkBar')?.classList.remove('hidden');
          toast('Modo selección activo: hacé clic en las filas o usá Shift+Clic para marcar por tramo.', 'info');
        }
      });
      document.getElementById('btnPropBulkClear')?.addEventListener('click', exitPropSelectionMode);
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && (window._hadronPropSelectionMode || (window._hadronSelectedPropIds && window._hadronSelectedPropIds.size > 0))) {
          const anyModal = document.querySelector('#optionsModal:not(.hidden), .hadron-crm-modal-backdrop.open');
          if (!anyModal) exitPropSelectionMode();
        }
      });
      document.getElementById('chkSelectAllProps')?.addEventListener('change', (e) => {
        window._hadronSelectedPropIds = window._hadronSelectedPropIds || new Set();
        document.querySelectorAll('[data-prop-sel]').forEach(cb => {
          cb.checked = e.target.checked;
          if (e.target.checked) window._hadronSelectedPropIds.add(cb.dataset.propSel);
          else window._hadronSelectedPropIds.delete(cb.dataset.propSel);
        });
        if (typeof window._hadronSyncPropSelectionUi === 'function') {
          window._hadronSyncPropSelectionUi();
        } else {
          const n = window._hadronSelectedPropIds.size;
          document.getElementById('propBulkBar')?.classList.toggle('hidden', n === 0 && !window._hadronPropSelectionMode);
          const cnt = document.getElementById('propBulkCount');
          if (cnt) cnt.textContent = `${n} seleccionada(s)`;
        }
      });
      const syncPropBulkValueControl = () => {
        const field = document.getElementById('propBulkField')?.value || 'mpStatus';
        document.getElementById('propBulkSelectMp')?.classList.toggle('hidden', field !== 'mpStatus');
        document.getElementById('propBulkSelectMarket')?.classList.toggle('hidden', field !== 'marketStatus');
        document.getElementById('propBulkValue')?.classList.toggle('hidden', field !== 'codePrefix');
      };
      document.getElementById('propBulkField')?.addEventListener('change', syncPropBulkValueControl);
      syncPropBulkValueControl();

      document.getElementById('btnPropBulkOpenTabs')?.addEventListener('click', () => {
        const ids = window._hadronSelectedPropIds || new Set();
        if (!ids.size) return;
        if (window.HadronPropTabs) {
          window.HadronPropTabs.openMany(ids);
          toast(`${ids.size} ficha(s) abierta(s) en pestañas.`, 'ok');
        }
      });

      document.getElementById('btnPropBulkApply')?.addEventListener('click', () => {
        const ids = window._hadronSelectedPropIds || new Set();
        if (!ids.size) return;
        const field = document.getElementById('propBulkField')?.value || 'mpStatus';
        let val = '';
        if (field === 'mpStatus') val = (document.getElementById('propBulkSelectMp')?.value || '').trim();
        else if (field === 'marketStatus') val = (document.getElementById('propBulkSelectMarket')?.value || '').trim();
        else val = (document.getElementById('propBulkValue')?.value || '').trim();
        if (!val) { toast('Ingresá o seleccioná el nuevo valor para aplicar en lote.', 'warn'); return; }
        let updated = 0;
        state.properties.forEach(p => {
          if (!ids.has(p.id)) return;
          if (field === 'marketStatus') {
            p.tracking = p.tracking || {};
            p.tracking.marketStatus = val;
          } else if (field === 'mpStatus') {
            p.mpStatus = val;
          } else if (field === 'codePrefix') {
            const cleanPref = val.toUpperCase().replace(/-+$/, '');
            if (!cleanPref) return;
            const curCode = String(p.code || '').trim();
            const mNum = curCode.match(/(\d+\s*)$/);
            const numPart = mNum ? mNum[1].trim() : curCode.replace(/^[A-Za-z]+-?/, '');
            p.code = numPart ? `${cleanPref}-${numPart}` : cleanPref;
            if (window.HadronResolvePropertyOrigin) {
              p.propertyOrigin = window.HadronResolvePropertyOrigin(p);
            }
          }
          updated += 1;
        });
        markDirty();
        renderAll();
        toast(`Actualizadas ${updated} propiedad(es).`, 'ok');
      });
      document.getElementById('btnPropBulkDelete')?.addEventListener('click', async () => {
        const ids = window._hadronSelectedPropIds || new Set();
        if (!ids.size) return;
        const count = ids.size;
        const ok = window.HadronConfirm
          ? await window.HadronConfirm('Eliminar propiedades seleccionadas', `¿Eliminar definitivamente ${count} propiedad(es) seleccionada(s) de la cartera? Esta acción no se puede deshacer.`, 'Sí, eliminar', true)
          : false;
        if (!ok) return;
        const deletedFolders = state.properties
          .filter(p => ids.has(p.id))
          .map(p => p.folderName || p.code)
          .filter(Boolean);
        state.properties = state.properties.filter(p => !ids.has(p.id));
        if (deletedFolders.length) {
          fetch('/api/properties/delete-folders', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ folders: deletedFolders })
          }).catch(() => {});
        }
        ids.clear();
        const chkAll = document.getElementById('chkSelectAllProps');
        if (chkAll) chkAll.checked = false;
        document.getElementById('propBulkBar')?.classList.add('hidden');
        markDirty();
        renderAll();
        toast(`${count} propiedad(es) eliminada(s).`, 'ok');
      });
      document.getElementById('btnCloseFullWarnModal')?.addEventListener('click', () => toggleFullWarnModal(false));
      document.getElementById('btnCancelFullWarnModal')?.addEventListener('click', () => toggleFullWarnModal(false));
      window.bindSafeBackdropClose?.(fullWarnModal, () => toggleFullWarnModal(false));
      document.getElementById('btnSwitchToSelectiveRestore')?.addEventListener('click', () => {
        toggleFullWarnModal(false);
        const modeSel = document.getElementById('selRestoreMode');
        if (modeSel) modeSel.value = 'merge';
        toggleSelRestoreModal(true);
      });
      document.getElementById('btnConfirmFullRestore')?.addEventListener('click', () => {
        toggleFullWarnModal(false);
        runManualBackupRestore();
      });
      document.getElementById('sortInquiriesSelect')?.addEventListener('change', () => renderCrm());
      document.getElementById('searchInquiries')?.addEventListener('input', () => renderCrm());
      document.getElementById('searchSold')?.addEventListener('input', () => renderCrm());
      document.getElementById('searchSpeeches')?.addEventListener('input', () => {
        if (window.HadronV5 && window.HadronV5.renderSpeechCards) window.HadronV5.renderSpeechCards();
        else renderSpeech();
      });

      // Recuperación selectiva de emergencia (.ZIP)
      const selRestoreModal = document.getElementById('selectiveRestoreModal');
      const toggleSelRestoreModal = (open) => {
        if (!selRestoreModal) return;
        if (open) {
          selRestoreModal.querySelectorAll('.sel-restore-mod').forEach(cb => { cb.checked = true; });
        }
        selRestoreModal.classList.toggle('hidden', !open);
        selRestoreModal.classList.toggle('flex', open);
      };
      document.getElementById('btnOptBackupSelective')?.addEventListener('click', () => {
        toggleOptionsModal(false);
        toggleSelRestoreModal(true);
      });
      document.getElementById('btnCloseSelRestoreModal')?.addEventListener('click', () => toggleSelRestoreModal(false));
      document.getElementById('btnCancelSelRestoreModal')?.addEventListener('click', () => toggleSelRestoreModal(false));
      window.bindSafeBackdropClose?.(selRestoreModal, () => toggleSelRestoreModal(false));
      const executeSelectiveRestore = async (mode) => {
        const mods = Array.from(document.querySelectorAll('.sel-restore-mod:checked')).map(el => el.value);
        if (!mods.length) { toast('Marcá al menos un módulo para recuperar.', 'warn'); return; }
        toggleSelRestoreModal(false);
        setLoading(true, 'Esperando selección de Backup (.ZIP)...', 'Recuperación selectiva de módulos elegidos', 15, 'Paso 1 de 4 · Seleccioná el paquete .ZIP');
        try {
          const res = await fetch('/api/backup/restore-selective', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ modules: mods, mode })
          });
          const data = await res.json();
          if (data.status === 'cancelled') return;
          if (!res.ok || data.detail) throw new Error(data.detail || 'Error en recuperación selectiva');
          await refreshAllAfterBackupRestore(data);
          Object.assign(state, {
            properties: state.properties || [],
            clients: state.clients || [],
            inquiries: state.inquiries || [],
            weekly_activity: state.weekly_activity || [],
            sold_records: state.sold_records || [],
            tasks: state.tasks || [],
            goals: state.business_goals || [],
            speeches: state.speech_templates || []
          });
          toast(mode === 'replace' ? 'Módulos reemplazados y actualizados al instante ✓' : 'Módulos fusionados y actualizados al instante ✓', 'success');
        } catch (err) {
          toast(String(err.message || err), 'error');
        } finally {
          setLoading(false);
        }
      };
      document.getElementById('btnRunSelectiveRestore')?.addEventListener('click', () => executeSelectiveRestore('merge'));
      document.getElementById('btnRunSelectiveReplace')?.addEventListener('click', () => executeSelectiveRestore('replace'));
      document.getElementById('btnRunFullWipeRestore')?.addEventListener('click', () => {
        toggleSelRestoreModal(false);
        toggleFullWarnModal(true);
      });

      // Relational Cross-Database Auto-Fill (Clientes <-> Consultas <-> Propiedades <-> Vendidos)
      document.getElementById('inqName').addEventListener('change', e => {
        const cl = state.clients.find(c => c.name.toLowerCase() === e.target.value.trim().toLowerCase());
        if (cl && !document.getElementById('inqPhone').value) document.getElementById('inqPhone').value = cl.phone || '';
      });
      document.getElementById('sdCode').addEventListener('change', e => {
        const pr = state.properties.find(x => x.code.toUpperCase() === e.target.value.trim().toUpperCase());
        if (pr) {
          const sp = getSplitPrices(pr);
          const rate = (window.HadronV5 && window.HadronV5.dollarInfo.avg) || 1600;
          document.getElementById('sdAddress').value = pr.address || '';
          document.getElementById('sdAmountUsd').value = sp.usd > 0 ? sp.usd : (sp.ars > 0 ? Math.round(sp.ars / rate) : '');
          document.getElementById('sdAmountArs').value = sp.ars > 0 ? sp.ars : (sp.usd > 0 ? Math.round(sp.usd * rate) : '');
        }
      });
      document.getElementById('btnSaveNow').addEventListener('click', () => saveStateToDisk(true));
      document.getElementById('btnPickFolder').addEventListener('click', async () => {
        const r = await fetch('/api/pick-folder', { method: 'POST' });
        const d = await r.json();
        if (d.status === 'ok') { await loadFromBackend(); toast('Carpeta de trabajo actualizada.', 'success'); }
      });
      document.getElementById('btnSaveConfig').addEventListener('click', async () => {
        const brokerAgencyVal = (document.getElementById('cfgBrokerAgency')?.value || '').trim();
        const brokerCredVal = (document.getElementById('cfgBrokerCredential')?.value || '').trim();
        const pdfIncEl = document.getElementById('cfgPdfIncludeBroker');
        const pdfIncludeBrokerVal = pdfIncEl ? !!pdfIncEl.checked : true;
        const payload = {
          base_url: document.getElementById('cfgBaseUrl').value.trim(),
          agency_code_prefix: (document.getElementById('cfgAgencyPrefix')?.value || '').trim().toUpperCase(),
          gemini_api_key: document.getElementById('cfgApiKey').value.trim(),
          gemini_model: document.getElementById('cfgModel').value,
          autosave_seconds: Number(document.getElementById('cfgAutosave').value) || 30,
          broker_agency: brokerAgencyVal,
          broker_credential: brokerCredVal,
          pdf_include_broker: pdfIncludeBrokerVal,
          external_crms: (window.HadronExternalCrm && typeof window.HadronExternalCrm.getProfiles === 'function') ? window.HadronExternalCrm.getProfiles() : ((state.config && state.config.external_crms) || [])
        };
        const r = await fetch('/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        if (r.ok) {
          state.config = Object.assign(state.config || {}, payload);
          if (window.HadronResolvePropertyOrigin) {
            (state.properties || []).forEach(p => { p.propertyOrigin = window.HadronResolvePropertyOrigin(p); });
          }
          renderAll();
          toggleOptionsModal(false);
          toast('Configuración guardada.', 'success');
        }
      });

      document.getElementById('searchInput')?.addEventListener('input', renderQueue);
      ['tableSearch', 'tableFilterCurrency', 'tableFilterMin', 'tableFilterMax'].forEach(id => document.getElementById(id).addEventListener('input', renderDatabaseTable));
      document.querySelectorAll('.tab-btn').forEach(b => b.addEventListener('click', () => { state.activeTab = b.dataset.tab; renderInspector(); }));
      document.getElementById('toggleDiscarded').addEventListener('change', e => { state.showDiscarded = e.target.checked; renderInspector(); });

      document.getElementById('btnAskDelete').addEventListener('click', () => document.getElementById('deleteConfirmBar').classList.remove('hidden'));
      document.getElementById('btnCancelDelete').addEventListener('click', () => document.getElementById('deleteConfirmBar').classList.add('hidden'));
      document.getElementById('btnConfirmDelete').addEventListener('click', () => {
        const targetProp = state.properties.find(p => p.id === state.selectedId);
        const delFolder = targetProp ? (targetProp.folderName || targetProp.code) : '';
        state.properties = state.properties.filter(p => p.id !== state.selectedId);
        if (delFolder) {
          fetch('/api/properties/delete-folders', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ folders: [delFolder] })
          }).catch(() => {});
        }
        state.selectedId = state.properties[0]?.id || null;
        document.getElementById('deleteConfirmBar').classList.add('hidden');
        saveStateToDisk(true); renderAll(); toast('Propiedad eliminada y carpeta limpiada.', 'info');
      });

      [['trkOwner','owner'],['trkStart','startDate'],['trkEnd','endDate'],['trkAppraised','appraisedPrice'],['trkPublished','publishedPrice'],['trkReserves','reserves'],['trkAuthType','authType'],['trkSign','signPlaced'],['trkStatus','marketStatus']].forEach(([id, key]) => {
        document.getElementById(id).addEventListener('input', e => {
          const p = state.properties.find(x => x.id === state.selectedId); if (!p) return;
          p.tracking = p.tracking || {};
          p.tracking[key] = ['appraisedPrice','publishedPrice','reserves'].includes(key) ? (Number(e.target.value) || 0) : e.target.value;
          if (key === 'marketStatus' && e.target.value === 'Vendida' && window.HadronV5) {
            p.mpStatus = 'Vendido';
            window.HadronV5.syncPropertyToSold(p);
          }
          markDirty(); renderAll();
        });
      });

      document.getElementById('btnAddVp').addEventListener('click', () => {
        const p = state.properties.find(x => x.id === state.selectedId); if (!p) return;
        const f = document.getElementById('vpFrom').value, t = document.getElementById('vpTo').value, c = parseInt(document.getElementById('vpCount').value, 10);
        const src = (document.getElementById('vpSource')?.value || '').trim() || 'General';
        if (!f || !t || isNaN(c)) { toast('Completá desde, hasta y cantidad.', 'warn'); return; }
        p.tracking = p.tracking || {}; if (!Array.isArray(p.tracking.visitPeriods)) p.tracking.visitPeriods = [];
        p.tracking.visitPeriods.push({ from: f, to: t, source: src, count: Math.max(0, c) });
        p.tracking.visitPeriods.sort((a, b) => String(a.from || '9999-99-99').localeCompare(String(b.from || '9999-99-99')));
        document.getElementById('vpCount').value = ''; markDirty(); renderAll();
      });

      document.getElementById('btnAddMonth').addEventListener('click', () => {
        const p = state.properties.find(x => x.id === state.selectedId); if (!p) return;
        const months = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
        p.tracking.monthly.push({ month: months[p.tracking.monthly.length % 12], inquiries: 0, showings: 0 });
        markDirty(); renderAll();
      });

      [['mpStatus','mpStatus'],['mpNumericPrice','mpNumericPrice'],['mpDate','mpDate'],['mpTitle','mpTitle'],['mpPostText','postText'],['mpFbLink','mpFbLink'],['mpNotes','mpNotes'],
       ['fCode','code'],['fPrice','price'],['fAddress','address'],['fBetween','betweenStreets'],['fLocation','location'],['fSurfaces','surfaces'],['fFeatures','features'],['fServices','services'],['fUrl','url'],['fExternalCrmUrl','externalCrmUrl'],['fExternalCrmCode','externalCrmCode'],['fAgent','agent'],['fDescription','description'],['fValuationNotes','valuationNotes']].forEach(([id, key]) => {
        const fieldEl = document.getElementById(id); if (!fieldEl) return;
        fieldEl.addEventListener('input', e => {
          const p = state.properties.find(x => x.id === state.selectedId); if (!p) return;
          p[key] = e.target.value; markDirty();
          if (key === 'valuationNotes') {
            const segNotesEl = document.getElementById('segValuationNotes');
            if (segNotesEl && segNotesEl.value !== e.target.value) segNotesEl.value = e.target.value;
          }
          if (['mpStatus','code','address','price','services'].includes(key)) renderAll();
        });
      });

      const segNotesTa = document.getElementById('segValuationNotes');
      if (segNotesTa) {
        segNotesTa.addEventListener('input', e => {
          const p = state.properties.find(x => x.id === state.selectedId); if (!p) return;
          p.valuationNotes = e.target.value;
          p.valuationPreset = e.target.value.trim() ? 'custom' : 'none';
          const fValEl = document.getElementById('fValuationNotes');
          if (fValEl && fValEl.value !== e.target.value) fValEl.value = e.target.value;
          markDirty();
        });
      }
      document.getElementById('btnSegCopyValuation')?.addEventListener('click', async () => {
        const p = state.properties.find(x => x.id === state.selectedId); if (!p) return;
        const fValEl = document.getElementById('fValuationNotes');
        const txt = String((fValEl && fValEl.value) || p.valuationNotes || '').trim();
        if (!txt) {
          toast('No hay notas de tasación cargadas en la Ficha Técnica.', true);
          return;
        }
        if (segNotesTa) segNotesTa.value = txt;
        p.valuationNotes = txt;
        p.valuationPreset = 'custom';
        markDirty();
        try {
          if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(txt);
          toast('Notas de tasación copiadas al informe y portapapeles ✓');
        } catch (_) {
          toast('Notas de tasación cargadas en el informe ✓');
        }
      });
      document.getElementById('btnSegGeminiStrategy')?.addEventListener('click', async () => {
        const p = state.properties.find(x => x.id === state.selectedId); if (!p) return;
        const btn = document.getElementById('btnSegGeminiStrategy');
        const origHtml = btn ? btn.innerHTML : '';
        if (btn) { btn.disabled = true; btn.textContent = 'Analizando mercado...'; }
        try {
          if (typeof saveAll === 'function') await saveAll(true);
          const r = await fetch(`/api/gemini/valuation-strategy/${encodeURIComponent(p.code)}`, { method: 'POST' });
          const d = await r.json();
          if (!r.ok || d.detail || !d.strategyText) {
            throw new Error(d.detail || 'No se pudo generar el análisis con Gemini.');
          }
          p.valuationNotes = d.strategyText;
          p.valuationPreset = 'custom';
          if (segNotesTa) segNotesTa.value = d.strategyText;
          const fValEl = document.getElementById('fValuationNotes');
          if (fValEl) fValEl.value = d.strategyText;
          markDirty();
          toast('Propuesta comercial generada con Gemini + búsqueda web ✓');
        } catch (err) {
          toast(String(err.message || err), true);
        } finally {
          if (btn) {
            btn.disabled = false;
            btn.innerHTML = origHtml;
            if (window.lucide?.createIcons) try { window.lucide.createIcons(); } catch (_) {}
          }
        }
      });

      ['fPropType', 'fOpType'].forEach(id => document.getElementById(id).addEventListener('change', () => {
        const p = state.properties.find(x => x.id === state.selectedId); if (!p) return;
        p.propertyType = document.getElementById('fPropType').value;
        p.operationType = document.getElementById('fOpType').value;
        p.type = `${p.propertyType} · ${p.operationType}`;
        markDirty(); renderAll();
      }));

      ['fPriceUsd', 'fPriceArs', 'fExpensesAmount', 'fExpensesCurrency'].forEach(id => document.getElementById(id)?.addEventListener('input', () => {
        const p = state.properties.find(x => x.id === state.selectedId); if (!p) return;
        const usd = Number(document.getElementById('fPriceUsd').value) || 0, ars = Number(document.getElementById('fPriceArs').value) || 0;
        p.priceUsd = usd; p.priceArs = ars;
        p.expensesAmount = Number(document.getElementById('fExpensesAmount').value) || 0;
        p.expensesCurrency = document.getElementById('fExpensesCurrency').value || 'ARS';
        const eff2 = window.HadronV5 ? window.HadronV5.resolveEffectivePrice(p) : { expensesAsPrimary: false };
        document.getElementById('expensesRuleHint')?.classList.toggle('hidden', !eff2.expensesAsPrimary);
        const parts = [];
        if (usd > 0) parts.push('U$D ' + usd.toLocaleString('es-AR'));
        if (ars > 0) parts.push('$ ' + ars.toLocaleString('es-AR') + ' ARS');
        if (parts.length) {
          p.price = parts.join(' / ');
          p.mpNumericPrice = String(usd > 0 ? usd : ars);
          p.mpCurrency = usd > 0 ? 'USD' : 'ARS';
          document.getElementById('fPrice').value = p.price;
          document.getElementById('mpNumericPrice').value = p.mpNumericPrice;
        }
        markDirty(); renderQueue(); renderDatabaseTable();
      }));

      document.querySelectorAll('[data-doc-key]').forEach(cb => cb.addEventListener('change', e => {
        const p = state.properties.find(x => x.id === state.selectedId); if (!p) return;
        p.docsChecklist = p.docsChecklist || {};
        p.docsChecklist[e.target.dataset.docKey] = e.target.checked;
        markDirty(); renderInspector();
      }));

      document.querySelectorAll('.copy-btn').forEach(btn => btn.addEventListener('click', () => {
        const el = document.getElementById(btn.dataset.copy);
        if (el) navigator.clipboard?.writeText(el.value || '').then(() => toast('Copiado al portapapeles.', 'success'));
      }));

      document.getElementById('btnGeminiOne').addEventListener('click', async () => {
        const p = state.properties.find(x => x.id === state.selectedId); if (!p) return;
        setLoading(true, 'Depurando ficha con Gemini...', 'Generando redacción técnica e informativa');
        try {
          const r = await fetch(`/api/gemini/refine/${encodeURIComponent(p.code)}`, { method: 'POST' });
          const d = await r.json();
          if (!r.ok) throw new Error(d.detail || 'Error Gemini');
          p.postText = d.postText; renderAll(); toast('Texto depurado con tono informativo.', 'success');
        } catch (err) { toast(err.message, 'error'); }
        finally { setLoading(false); }
      });

      // 2-Page Cupertino A4 PDF Presentation (Page 1: Written Info & Numbers | Page 2: Crisp Charts + Market Analysis)
      function renderPrintChartDataUrl(cfg) {
        if (!window.Chart) return '';
        const cv = document.createElement('canvas');
        cv.width = 760; cv.height = 320;
        const ch = new window.Chart(cv.getContext('2d'), cfg);
        const url = ch.toBase64Image('image/png', 1.0);
        ch.destroy();
        return url;
      }

      document.getElementById('btnClientPdf').addEventListener('click', async () => {
        const p = state.properties.find(x => x.id === state.selectedId); if (!p) return;

        // Motor PDF binario real (application/pdf) en Windows, macOS, Linux y Android
        if (typeof window !== 'undefined' && window.__TAURI__ && (p.code || p.id)) {
          try {
            const key = encodeURIComponent(p.code || p.id);
            const resp = await fetch(`/api/export/pdf-exposure/${key}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({})
            });
            const data = await resp.json().catch(() => ({}));
            if (!resp.ok || data.status !== 'ok') {
              throw new Error(data.detail || data.message || 'No se pudo generar el PDF de Exposición.');
            }
            refreshExportsHistory();
            const isMobile = document.documentElement.dataset.viewport === 'mobile' || document.body.classList.contains('hadron-mobile');
            if (isMobile) {
              toast(`PDF Exposición listo (2 pág.): ${data.filename || 'Exposicion.pdf'}`, 'success');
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
              toast(`PDF Exposición guardado en exportaciones (${data.filename || 'Exposicion.pdf'}).`, 'success');
            }
            return;
          } catch (err) {
            toast('Error generando PDF de Exposición: ' + String(err && err.message ? err.message : err), 'error');
            return;
          }
        }

        const m = computeMetrics(p), t = p.tracking || {};
        const today = window.fmtHadronDate ? window.fmtHadronDate(new Date()) : new Date().toLocaleDateString('es-AR');
        const convVisInq = m.totalVisits > 0 ? ((m.totalInq / m.totalVisits) * 100).toFixed(2) : '0.00';
        const convInqShow = m.totalInq > 0 ? ((m.totalShowings / m.totalInq) * 100).toFixed(1) : '0.0';

        // Generate crisp light-paper Cupertino charts
        const mImg = renderPrintChartDataUrl({
          type: 'bar',
          data: { labels: m.monthly.map(x => x.month), datasets: [{ label: 'Consultas', data: m.monthly.map(x => Number(x.inquiries) || 0), backgroundColor: '#248a3d', borderRadius: 5 }, { label: 'Muestras', data: m.monthly.map(x => Number(x.showings) || 0), backgroundColor: '#ff3b30', borderRadius: 5 }] },
          options: { responsive: false, animation: false, plugins: { legend: { position: 'bottom', labels: { color: '#1c1c1e', font: { size: 13 } } } }, scales: { x: { ticks: { color: '#3a3a3c', font: { size: 12 } } }, y: { beginAtZero: true, ticks: { precision: 0, color: '#3a3a3c', font: { size: 12 } } } } }
        });
        const cImg = renderPrintChartDataUrl({
          type: 'bar',
          data: { labels: ['Red Coinc.', 'Red Agentes', 'Otras Inmob.', 'Redes/Email', 'Web', 'Cartel', 'Propios'], datasets: [{ label: '%', data: m.chRows.map(r => Math.round(r.pct)), backgroundColor: '#0a84ff', borderRadius: 5 }] },
          options: { responsive: false, animation: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { color: '#3a3a3c', font: { size: 11 } } }, y: { beginAtZero: true, max: 100, ticks: { color: '#3a3a3c', font: { size: 12 }, callback: v => v + '%' } } } }
        });

        const vpRowsHtml = m.vps.length
          ? m.vps.map(vp => `<tr><td>${esc(vp.from)}</td><td>${esc(vp.to)}</td><td>${esc(vp.source || 'General')}</td><td style="text-align:right;">${vp.days}</td><td style="text-align:right;font-weight:700;">${vp.count}</td><td style="text-align:right;">${vp.delta !== null ? (vp.delta > 0 ? '+' + vp.delta : vp.delta) : '—'}</td></tr>`).join('')
          : '<tr><td colspan="6" style="text-align:center;color:#6e6e73;">Sin períodos registrados</td></tr>';

        document.getElementById('printReportSheet').innerHTML = `
          <!-- PÁGINA 1: INFORMACIÓN ESCRITA Y MÉTRICAS NUMÉRICAS -->
          <div class="cu-print-page">
            <div style="display:flex;flex-direction:column;gap:14px;">
              <div style="background:#1c1c1e;color:#ffffff;padding:14px 18px;border-radius:12px;display:flex;justify-content:space-between;align-items:center;">
                <div>
                  <div style="font-size:9px;letter-spacing:1.4px;text-transform:uppercase;color:#64d2ff;font-weight:700;">PROYECTO: HADRON (RAÍZ) · INFORME DE EXPOSICIÓN COMERCIAL</div>
                  <div style="font-size:17px;font-weight:700;margin-top:2px;">${esc(p.address)} — ${esc(p.code)}</div>
                </div>
                <div style="text-align:right;font-size:10px;color:#d1d1d6;">
                  <div>Fecha de emisión: <strong>${today}</strong></div>
                  <div>Estatus: <strong style="color:#30d158;">${esc(t.marketStatus || 'Activa')}</strong></div>
                </div>
              </div>

              <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;">
                <div class="cu-p-card"><div style="font-size:9px;color:#6e6e73;text-transform:uppercase;font-weight:600;">Días en mercado</div><div style="font-size:20px;font-weight:700;color:#1c1c1e;margin-top:2px;">${m.totalDays}</div></div>
                <div class="cu-p-card"><div style="font-size:9px;color:#6e6e73;text-transform:uppercase;font-weight:600;">Visitas Web</div><div style="font-size:20px;font-weight:700;color:#0a84ff;margin-top:2px;">${m.totalVisits.toLocaleString('es-AR')}</div><div style="font-size:9px;color:#6e6e73;">${m.clicksDay.toFixed(2)} clics / día</div></div>
                <div class="cu-p-card"><div style="font-size:9px;color:#6e6e73;text-transform:uppercase;font-weight:600;">Consultas Totales</div><div style="font-size:20px;font-weight:700;color:#248a3d;margin-top:2px;">${m.totalInq}</div></div>
                <div class="cu-p-card"><div style="font-size:9px;color:#6e6e73;text-transform:uppercase;font-weight:600;">Muestras Realizadas</div><div style="font-size:20px;font-weight:700;color:#ff3b30;margin-top:2px;">${m.totalShowings}</div></div>
              </div>

              <table>
                <tr><th colspan="4" class="hdr-dark" style="text-align:left;font-size:11px;">1. FICHA DEL INMUEBLE Y COMERCIALIZACIÓN</th></tr>
                <tr><td class="bg-soft" style="font-weight:600;width:22%;">Propietario</td><td style="width:28%;font-weight:700;">${esc(t.owner || 'Sin especificar')}</td><td class="bg-soft" style="font-weight:600;width:22%;">Tipología / Operación</td><td style="width:28%;font-weight:700;">${esc(p.propertyType || 'Casa')} · ${esc(p.operationType || 'Venta')}</td></tr>
                <tr><td class="bg-soft" style="font-weight:600;">Dirección</td><td>${esc(p.address)}</td><td class="bg-soft" style="font-weight:600;">Localidad</td><td>${esc(p.location || '—')}</td></tr>
                <tr><td class="bg-soft" style="font-weight:600;">Autorización</td><td>${esc(t.authSigned || 'SI')} · ${esc(t.authType || 'Exclusiva')}</td><td class="bg-soft" style="font-weight:600;">Cartel colocado</td><td>${esc(t.signPlaced || 'SI')}</td></tr>
                <tr><td class="bg-soft" style="font-weight:600;">Inicio / Fin</td><td>${esc(t.startDate || '—')} al ${esc(t.endDate || '—')}</td><td class="bg-soft" style="font-weight:600;">Precio Tasado / Pub.</td><td>${t.appraisedPrice || '—'} / <strong>${t.publishedPrice || esc(formatPriceSummary(p))}</strong> (${m.excedido > 0 ? '+' : ''}${m.excedido.toFixed(1)}%)</td></tr>
                <tr><td class="bg-soft" style="font-weight:600;">Superficies</td><td colspan="3">${esc(p.surfaces || '—')}</td></tr>
                <tr><td class="bg-soft" style="font-weight:600;">Servicios</td><td colspan="3">${esc(p.services || '—')}</td></tr>
              </table>

              <table>
                <tr><th colspan="6" class="hdr-dark" style="text-align:left;font-size:11px;">2. CONTROL CRONOLÓGICO DE VISITAS WEB</th></tr>
                <tr class="bg-soft"><th style="text-align:left;">Desde</th><th style="text-align:left;">Hasta</th><th style="text-align:left;">Origen</th><th style="text-align:right;">Días</th><th style="text-align:right;">Visitas</th><th style="text-align:right;">Variación</th></tr>
                ${vpRowsHtml}
                <tr class="bg-soft" style="font-weight:700;"><td colspan="3">TOTAL GENERAL DE VISITAS WEB</td><td style="text-align:right;">${m.totalDays}</td><td style="text-align:right;">${m.totalVisits}</td><td style="text-align:right;">${m.clicksDay.toFixed(2)} / día</td></tr>
              </table>

              <table>
                <tr><th colspan="5" class="hdr-dark" style="text-align:left;font-size:11px;">3. DISTRIBUCIÓN DE CONSULTAS POR CANAL</th></tr>
                <tr class="bg-soft"><th style="text-align:left;">Medio / Canal</th><th style="text-align:right;">Últ. mes</th><th style="text-align:right;">Acum. ant.</th><th style="text-align:right;">Total</th><th style="text-align:right;">%</th></tr>
                ${m.chRows.map(r => `<tr><td>${esc(r.label)}</td><td style="text-align:right;">${r.lm}</td><td style="text-align:right;">${r.pa}</td><td style="text-align:right;font-weight:700;">${r.total}</td><td style="text-align:right;">${Math.round(r.pct)}%</td></tr>`).join('')}
                <tr class="bg-soft" style="font-weight:700;"><td>TOTAL CONSULTAS RECIBIDAS</td><td style="text-align:right;">${m.totLm}</td><td style="text-align:right;">${m.totPa}</td><td style="text-align:right;">${m.totalInq}</td><td style="text-align:right;">100%</td></tr>
              </table>
            </div>
            <div style="border-top:1px solid #d1d1d6;padding-top:6px;display:flex;justify-content:space-between;font-size:9px;color:#6e6e73;">
              <span>Ficha web: ${esc(p.url || '—')}</span>
              <span>Página 1 de 2 · Proyecto: hadron (RAÍZ)</span>
            </div>
          </div>

          <!-- PÁGINA 2: GRÁFICAS Y ANÁLISIS DE MERCADO INMOBILIARIO -->
          <div class="cu-print-page cu-print-page-break">
            <div style="display:flex;flex-direction:column;gap:14px;">
              <div style="background:#1c1c1e;color:#ffffff;padding:12px 18px;border-radius:12px;display:flex;justify-content:space-between;align-items:center;">
                <div style="font-size:14px;font-weight:700;">GRÁFICAS DE EVOLUCIÓN Y ANÁLISIS DE MERCADO — ${esc(p.code)}</div>
                <div style="font-size:10px;color:#64d2ff;">${esc(p.address)}</div>
              </div>

              ${mImg ? `<div class="cu-p-card" style="padding:12px;"><div style="font-size:11px;font-weight:700;color:#1c1c1e;margin-bottom:8px;text-align:center;">CONTROL MENSUAL DE CONSULTAS Y MUESTRAS</div><img src="${mImg}" style="width:100%;height:82mm;object-fit:contain;" /></div>` : ''}
              ${cImg ? `<div class="cu-p-card" style="padding:12px;"><div style="font-size:11px;font-weight:700;color:#1c1c1e;margin-bottom:8px;text-align:center;">DISTRIBUCIÓN PORCENTUAL DE CONSULTAS POR CANAL (%)</div><img src="${cImg}" style="width:100%;height:76mm;object-fit:contain;" /></div>` : ''}

              <div class="cu-p-card" style="padding:14px;display:flex;flex-direction:column;gap:8px;">
                <div style="font-size:11px;font-weight:700;color:#1c1c1e;border-bottom:1px solid #d1d1d6;padding-bottom:4px;">ANÁLISIS DE MERCADO INMOBILIARIO Y CONVERSIÓN</div>
                <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;">
                  <div><div style="font-size:9px;color:#6e6e73;">Tasa Visitas → Consultas</div><div style="font-size:15px;font-weight:700;color:#0a84ff;">${convVisInq}%</div></div>
                  <div><div style="font-size:9px;color:#6e6e73;">Tasa Consultas → Muestras</div><div style="font-size:15px;font-weight:700;color:#248a3d;">${convInqShow}%</div></div>
                  <div><div style="font-size:9px;color:#6e6e73;">Desvío Publicado vs. Tasado</div><div style="font-size:15px;font-weight:700;color:#1c1c1e;">${m.excedido > 0 ? '+' : ''}${m.excedido.toFixed(1)}%</div></div>
                </div>
                <div style="font-size:10px;color:#3a3a3c;margin-top:4px;">
                  <strong>Observaciones de tasación y estrategia comercial:</strong><br/>
                  ${esc(p.valuationNotes || 'Sin observaciones adicionales cargadas. Se recomienda revisar el posicionamiento de precio frente a comparables activos si la conversión de visitas a consultas se mantiene por debajo del 2%.')}
                </div>
              </div>
            </div>
            <div style="border-top:1px solid #d1d1d6;padding-top:6px;display:flex;justify-content:space-between;font-size:9px;color:#6e6e73;">
              <span>Generado por Proyecto: hadron (RAÍZ) v${esc(state.version)}</span>
              <span>Página 2 de 2</span>
            </div>
          </div>`;
        const cleanAddressTitle = String((p && p.address) || (p && p.code) || 'Propiedad')
          .replace(/[\\/:*?"<>|]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim() || 'Propiedad';
        const safeAddressFile = cleanAddressTitle.replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑüÜ\s._-]+/g, '').trim() || 'Propiedad';
        const printWithAddressTitle = () => {
          const prevTitle = document.title;
          let restored = false;
          const restoreTitle = () => {
            if (restored) return;
            restored = true;
            document.title = prevTitle;
          };
          document.title = cleanAddressTitle;
          window.addEventListener('afterprint', restoreTitle, { once: true });
          setTimeout(() => {
            window.print();
            setTimeout(restoreTitle, 1500);
          }, 160);
        };
        printWithAddressTitle();
      });

      
      window.HadronChannelBadge = function (channel) {
        const raw = String(channel || 'Otro').trim();
        const low = raw.toLowerCase();
        let icon = '📌', bg = 'bg-white/10', txt = 'text-[#d1d1d6]';
        if (low.includes('whatsapp') || low.includes('wsp')) { icon = '💬'; bg = 'bg-[#30d158]/20'; txt = 'text-[#30d158]'; }
        else if (low.includes('zonaprop')) { icon = '🟠'; bg = 'bg-[#ff9f0a]/20'; txt = 'text-[#ff9f0a]'; }
        else if (low.includes('argenprop')) { icon = '🔵'; bg = 'bg-[#0a84ff]/20'; txt = 'text-[#64d2ff]'; }
        else if (low.includes('mercadolibre') || low.includes('meli')) { icon = '🟡'; bg = 'bg-[#ffd60a]/20'; txt = 'text-[#ffd60a]'; }
        else if (low.includes('instagram') || low.includes('ig')) { icon = '📸'; bg = 'bg-[#ff375f]/20'; txt = 'text-[#ff6961]'; }
        else if (low.includes('facebook') || low.includes('fb')) { icon = '📘'; bg = 'bg-[#0a84ff]/20'; txt = 'text-[#64d2ff]'; }
        else if (low.includes('web') || low.includes('sitio') || low.includes('portal')) { icon = '🌐'; bg = 'bg-[#64d2ff]/20'; txt = 'text-[#64d2ff]'; }
        else if (low.includes('tel') || low.includes('llamad')) { icon = '📞'; bg = 'bg-[#bf5af2]/20'; txt = 'text-[#d8b4fe]'; }
        else if (low.includes('mail') || low.includes('correo')) { icon = '✉️'; bg = 'bg-white/15'; txt = 'text-white'; }
        else if (low.includes('oficina') || low.includes('presencial') || low.includes('guardia')) { icon = '🏢'; bg = 'bg-[#5ac8fa]/20'; txt = 'text-[#64d2ff]'; }
        else if (low.includes('refer') || low.includes('colega') || low.includes('conocid')) { icon = '🤝'; bg = 'bg-[#30d158]/20'; txt = 'text-[#30d158]'; }
        return `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md ${bg} ${txt} text-[11px] font-medium"><span>${icon}</span><span>${esc(raw)}</span></span>`;
      };

      window.HadronApp = { state, esc, toast, markDirty, renderAll, renderCrm, computeMetrics, switchMainTab, hotRefreshFromDisk };
      if (window.HadronV5) window.HadronV5.init(window.HadronApp);
      if (window.HadronV6) window.HadronV6.init(window.HadronApp);
      if (window.HadronV65) window.HadronV65.init(window.HadronApp);
      if (window.HadronV66) window.HadronV66.init(window.HadronApp);
      if (window.HadronV7Tasks) window.HadronV7Tasks.init(window.HadronApp);
      if (window.HadronV8Search) window.HadronV8Search.init(window.HadronApp);
      if (window.HadronV8SharedPdf) window.HadronV8SharedPdf.init(window.HadronApp);
      if (window.HadronNotes) window.HadronNotes.init(window.HadronApp);
      if (window.lucide) window.lucide.createIcons();
      loadFromBackend();
    })();
