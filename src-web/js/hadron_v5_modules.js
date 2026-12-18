/**
 * static/js/hadron_v5_modules.js
 * Motor modular v5.5 para Proyecto: hadron (RAÍZ)
 * - API Dólar Oficial (promedio compra/venta) + conversión independiente USD/ARS
 * - Expensas inteligentes (regla preventiva 1 USD / 1 ARS)
 * - Proyecto de Negocios: metas semanales + cálculo automático de volumen/ventas anuales
 * - Notificaciones difuminadas in-app (fade-in/out) sobre panel Proyecto de Negocios + sonido WebAudio
 * - Modal flotante de Nueva Tarea (título, detalles, prioridades explicadas, multi-propiedad/cliente, efectos al caducar)
 * - Modal flotante de Consulta clickeable y editable
 * - Editor de Speechs con palabras clave $...$ y agrupación por categorías
 * - Agenda Lunes-Domingo, Clientes multi-propiedad, Ventas sin duplicados + Análisis de Ventas
 */
(function () {
  'use strict';

  const ACTION_CATALOG = {
    'Contactación': [
      'Tarjetas personales',
      'Entrevista Vendedor',
      'Entrevista Comprador',
      'Datos Vendedor/Comprador',
      'ECM (Estudio Comparativo)',
      'Redes Sociales (Email/FB/IG)',
      'Difusiones WhatsApp',
      'Otra acción de Contactación'
    ],
    'Seguimientos': [
      'Mensajes / Llamadas',
      'Café / Peatonal',
      'Seguimiento Post-Muestra',
      'Saludo Especial / Fidelización',
      'Otra acción de Seguimiento'
    ],
    'Comercialización': [
      'Captación Propiedad',
      'Muestra de Propiedad',
      'Actualización de Precio / Cartel',
      'Otra acción de Comercialización'
    ]
  };

  const SPEECH_KEYWORDS = [
    '$nombrepropiedad$', '$direccion$', '$localidad$', '$valor$', '$expensas$',
    '$codigo$', '$propietario$', '$cliente$', '$telefono$', '$visitas$',
    '$consultas$', '$autorizacion$', '$cartel$', '$tasado$'
  ];

  function playAlertChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      [880, 1174.66].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.14);
        gain.gain.setValueAtTime(0.001, now + i * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.14, now + i * 0.14 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.14 + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.14);
        osc.stop(now + i * 0.14 + 0.38);
      });
    } catch (_) {}
  }

  function localIsoDate(d) {
    const dt = d instanceof Date ? d : new Date();
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }

  function getMondaySunday(dateStr) {
    const base = dateStr ? new Date(dateStr + 'T12:00:00') : new Date();
    if (isNaN(base.getTime())) return getMondaySunday(localIsoDate(new Date()));
    const day = base.getDay();
    const diffToMon = (day === 0 ? -6 : 1 - day);
    const mon = new Date(base.getFullYear(), base.getMonth(), base.getDate() + diffToMon, 12, 0, 0);
    const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6, 12, 0, 0);
    const iso = (d) => localIsoDate(d);
    const fmt = (d) => d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
    return { weekStart: iso(mon), weekEnd: iso(sun), weekLabel: `Lun ${fmt(mon)} — Dom ${fmt(sun)}` };
  }

  function resolveEffectivePrice(prop) {
    let usd = Number(prop.priceUsd) || 0;
    let ars = Number(prop.priceArs) || 0;
    const exp = Number(prop.expensesAmount) || 0;
    const expCur = String(prop.expensesCurrency || 'ARS').toUpperCase() === 'USD' ? 'USD' : 'ARS';
    const isPlaceholder = (usd === 1 && ars == 0) || (ars === 1 && usd == 0);
    if (isPlaceholder && exp > 0) {
      return {
        usd: expCur === 'USD' ? exp : 0,
        ars: expCur === 'ARS' ? exp : 0,
        expensesAsPrimary: true,
        separateExpenses: 0,
        expCur
      };
    }
    return { usd, ars, expensesAsPrimary: false, separateExpenses: exp, expCur };
  }

  function formatTimeRemaining(deadlineStr) {
    if (!deadlineStr) return '';
    const dl = new Date(deadlineStr);
    if (isNaN(dl.getTime())) return deadlineStr;
    const diffMs = dl.getTime() - Date.now();
    const absMin = Math.round(Math.abs(diffMs) / 60000);
    if (diffMs < 0) {
      if (absMin < 60) return `Vencida hace ${absMin} min`;
      const hrs = Math.floor(absMin / 60);
      return hrs < 48 ? `Vencida hace ${hrs} h` : `Vencida hace ${Math.floor(hrs / 24)} d`;
    }
    if (absMin < 60) return `Quedan ${absMin} min`;
    const hrs = Math.floor(absMin / 60);
    return hrs < 48 ? `Quedan ${hrs} h ${absMin % 60} m` : `Quedan ${Math.floor(hrs / 24)} días`;
  }

  window.HadronV5 = {
    ACTION_CATALOG,
    SPEECH_KEYWORDS,
    getMondaySunday,
    resolveEffectivePrice,
    charts: { month: null, type: null, ratio: null },
    pendingClientProps: [],
    pendingTaskProps: [],
    pendingTaskClients: [],
    activeSoldSubtab: 'lista',
    dollarInfo: { avg: 1600, buy: 1575, sell: 1625, source: 'Caché local' },
    dismissedNotifIds: new Set(),
    soundedNotifIds: new Set(),
    editingInquiryId: null,
    editingSpeechId: null,

    init(app) {
      this.app = app;
      this.fetchOfficialDollar(false);
      this.bindGoalsModal();
      this.bindTaskModal();
      this.bindInquiryModal();
      this.bindSpeechEditor();
      this.bindWeeklyAgenda();
      this.bindMultiPropClients();
      this.bindSoldSubtabs();
      this.bindSoldCurrencySync();
      this.bindOpenPhotosFolder();
      this.checkInAppNotifications();
      setInterval(() => {
        this.renderRightRail();
        this.checkInAppNotifications();
      }, 20000);
    },

    jumpToPropertyByCode(code) {
      if (!code) return;
      const target = (this.app.state.properties || []).find(
        x => String(x.code || '').toUpperCase() === String(code).trim().toUpperCase()
      );
      if (target) {
        this.app.state.selectedId = target.id;
        this.app.state.viewMode = 'split';
        this.app.switchMainTab('propiedades');
        this.app.renderAll();
      } else {
        this.app.toast(`Propiedad ${code} no encontrada en cartera.`, 'warn');
      }
    },

    getPropertyLabel(code) {
      const p = (this.app.state.properties || []).find(
        x => String(x.code || '').toUpperCase() === String(code || '').toUpperCase()
      );
      return p ? `${p.propertyType || p.type || 'Propiedad'} · ${p.address || p.code}` : String(code || '');
    },

    async fetchOfficialDollar(force = false) {
      try {
        const r = await fetch(`/api/dollar-official${force ? '?force=true' : ''}`);
        if (!r.ok) return;
        const d = await r.json();
        if (d.avg > 0) {
          this.dollarInfo = d;
          const badge = document.getElementById('dollarRateBadge');
          if (badge) badge.textContent = `Dólar Oficial Prom.: $ ${Number(d.avg).toLocaleString('es-AR')} (${d.source})`;
          this.renderRightRail();
          if (this.app.state.mainTab === 'crm') this.app.renderCrm();
        }
      } catch (_) {}
    },

    // ---------- SMART SOLD CURRENCY CONVERSION (INDEPENDENT OVERRIDE) ----------
    bindSoldCurrencySync() {
      const usdInp = document.getElementById('sdAmountUsd');
      const arsInp = document.getElementById('sdAmountArs');
      document.getElementById('btnRefreshDollar')?.addEventListener('click', () => {
        this.fetchOfficialDollar(true).then(() => this.app.toast(`Cotización actualizada: $ ${this.dollarInfo.avg}`, 'success'));
      });
      usdInp?.addEventListener('input', () => {
        const v = Number(usdInp.value) || 0;
        if (v > 0 && this.dollarInfo.avg > 0 && arsInp && !arsInp.dataset.manualOverride) {
          arsInp.value = Math.round(v * this.dollarInfo.avg);
        }
      });
      arsInp?.addEventListener('input', () => {
        arsInp.dataset.manualOverride = '1';
        const v = Number(arsInp.value) || 0;
        if (v > 0 && this.dollarInfo.avg > 0 && usdInp && !usdInp.value) {
          usdInp.value = Math.round(v / this.dollarInfo.avg);
        }
      });
      usdInp?.addEventListener('focus', () => { if (arsInp) delete arsInp.dataset.manualOverride; });
    },

    bindOpenPhotosFolder() {
      document.getElementById('btnOpenPropPhotosFolder')?.addEventListener('click', async () => {
        const p = (this.app.state.properties || []).find(x => x.id === this.app.state.selectedId);
        if (!p) return this.app.toast('Seleccioná una propiedad primero.', 'warn');
        try {
          const r = await fetch(`/api/property/${encodeURIComponent(p.code)}/open-photos-folder`, { method: 'POST' });
          const d = await r.json();
          if (!r.ok) throw new Error(d.detail || 'No se pudo abrir la carpeta');
          this.app.toast(`Carpeta de fotos abierta: ${d.path}`, 'success');
        } catch (err) {
          this.app.toast(err.message, 'error');
        }
      });
    },

    // ---------- GOALS ("PROYECTO DE NEGOCIOS" - WEEKLY INPUTS + AUTO ANNUAL FORMULAS) ----------
    getGoals() {
      const arr = this.app.state.business_goals || [];
      return (arr[0] && typeof arr[0] === 'object') ? arr[0] : null;
    },

    getCurrentWeekStats() {
      const { weekStart, weekEnd } = getMondaySunday(localIsoDate(new Date()));
      const wk = (this.app.state.weekly_activity || []).find(w => w.weekStart === weekStart);
      let contactacion = 0, seguimientos = 0, comercializacion = 0;
      if (wk && Array.isArray(wk.actions)) {
        wk.actions.forEach(a => {
          if (a.category === 'Contactación') contactacion++;
          else if (a.category === 'Seguimientos') seguimientos++;
          else if (a.category === 'Comercialización') comercializacion++;
        });
      }
      const weekInqs = (this.app.state.inquiries || []).filter(inq => {
        const d = String(inq.date || '').slice(0, 10);
        return d && d >= weekStart && d <= weekEnd;
      });
      comercializacion += weekInqs.length;
      return { weekStart, weekEnd, contactacion, seguimientos, comercializacion };
    },

    getAnnualSalesStats(year) {
      const yr = Number(year) || new Date().getFullYear();
      const rate = Number(this.dollarInfo.avg) || 1600;
      const rows = (this.app.state.sold_records || []).filter(s => Number(s.year) === yr);
      let volUsd = 0, volArs = 0, commUsdTotal = 0, commArsTotal = 0, commCombinedUsd = 0;
      rows.forEach(s => {
        const pct = Number(s.commissionPct) || 0;
        const aUsd = Number(s.amountUsd) || (s.currency !== 'ARS' ? Number(s.finalAmount) || 0 : 0);
        const aArs = Number(s.amountArs) || (s.currency === 'ARS' ? Number(s.finalAmount) || 0 : 0);
        const cUsd = aUsd > 0 ? (aUsd * pct) / 100 : 0;
        const cArs = aArs > 0 ? (aArs * pct) / 100 : 0;
        volUsd += aUsd;
        volArs += aArs;
        commUsdTotal += cUsd;
        commArsTotal += cArs;
        // Combined USD equivalent: use explicit USD commission if present, else convert ARS commission at official average
        commCombinedUsd += cUsd > 0 ? cUsd : (cArs > 0 ? cArs / rate : 0);
      });
      const monthsElapsed = Math.max(1, new Date().getMonth() + 1);
      return {
        year: yr,
        count: rows.length,
        volUsd, volArs,
        commUsd: commUsdTotal,
        commArs: commArsTotal,
        commCombinedUsd,
        avgMonthlySalaryUsd: commCombinedUsd / monthsElapsed,
        avgMonthlySalaryArs: (commCombinedUsd * rate) / monthsElapsed
      };
    },

    openGoalsModal() {
      const g = this.getGoals() || {};
      document.getElementById('gWeeklyContactacion').value = g.weeklyContactacion || Math.round((g.annualContactacion || 520) / 52) || 10;
      document.getElementById('gWeeklySeguimientos').value = g.weeklySeguimientos || Math.round((g.annualSeguimientos || 312) / 52) || 6;
      document.getElementById('gWeeklyComercializacion').value = g.weeklyComercializacion || Math.round((g.annualComercializacion || 208) / 52) || 4;
      document.getElementById('gMonthlySalaryUsd').value = g.monthlySalaryTargetUsd || 2000;
      document.getElementById('gAvgTicketCommUsd').value = g.avgTicketCommissionUsd || 2000;
      this.updateGoalsComputed();
      const m = document.getElementById('goalsModal');
      m.classList.remove('hidden'); m.classList.add('flex');
    },

    updateGoalsComputed() {
      const salary = Number(document.getElementById('gMonthlySalaryUsd').value) || 0;
      const ticketComm = Math.max(1, Number(document.getElementById('gAvgTicketCommUsd').value) || 1);
      const annualIncome = salary * 12;
      const annualSales = Math.max(1, Math.ceil(annualIncome / ticketComm));
      const elVol = document.getElementById('gComputedAnnualVolume');
      const elSales = document.getElementById('gComputedAnnualSales');
      if (elVol) elVol.value = `U$D ${annualIncome.toLocaleString('es-AR')}`;
      if (elSales) elSales.value = `${annualSales} ventas/año`;
    },

    bindGoalsModal() {
      const close = () => { const m = document.getElementById('goalsModal'); m.classList.add('hidden'); m.classList.remove('flex'); };
      document.getElementById('btnEditGoals')?.addEventListener('click', () => this.openGoalsModal());
      document.getElementById('btnCloseGoalsModal')?.addEventListener('click', close);
      document.getElementById('btnCancelGoalsModal')?.addEventListener('click', close);
      window.bindSafeBackdropClose?.(document.getElementById('goalsModal'), close);
      ['gMonthlySalaryUsd', 'gAvgTicketCommUsd'].forEach(id => {
        document.getElementById(id)?.addEventListener('input', () => this.updateGoalsComputed());
      });
      document.getElementById('formGoals')?.addEventListener('submit', e => {
        e.preventDefault();
        const wc = Math.max(1, Number(document.getElementById('gWeeklyContactacion').value) || 10);
        const ws = Math.max(1, Number(document.getElementById('gWeeklySeguimientos').value) || 6);
        const wm = Math.max(1, Number(document.getElementById('gWeeklyComercializacion').value) || 4);
        const sal = Math.max(1, Number(document.getElementById('gMonthlySalaryUsd').value) || 2000);
        const tComm = Math.max(1, Number(document.getElementById('gAvgTicketCommUsd').value) || 2000);
        const annualIncome = sal * 12;
        const annualSales = Math.max(1, Math.ceil(annualIncome / tComm));
        this.app.state.business_goals = [{
          title: 'Proyecto de Negocios',
          weeklyContactacion: wc,
          weeklySeguimientos: ws,
          weeklyComercializacion: wm,
          annualContactacion: wc * 52,
          annualSeguimientos: ws * 52,
          annualComercializacion: wm * 52,
          monthlySalaryTargetUsd: sal,
          avgTicketCommissionUsd: tComm,
          annualVolumeTargetUsd: annualIncome,
          annualSalesCount: annualSales
        }];
        this.app.markDirty();
        close();
        this.renderRightRail();
        this.app.toast('Proyecto de Negocios actualizado.', 'success');
      });
    },

    // ---------- IN-APP BLURRED NOTIFICATION OVERLAY ON PROYECTO DE NEGOCIOS ----------
    checkInAppNotifications() {
      const tasks = (this.app.state.tasks || []).filter(t => !t.done && t.deadline && (t.priority === 'Alta' || t.priority === 'Media'));
      const now = Date.now();
      const urgent = tasks.find(t => {
        if (this.dismissedNotifIds.has(t.id)) return false;
        const dl = new Date(t.deadline).getTime();
        if (isNaN(dl)) return false;
        return (dl - now) <= 30 * 60000; // Due within 30 min or overdue
      });

      const overlay = document.getElementById('goalsNotifOverlay');
      const body = document.getElementById('railGoalsBody');
      if (!overlay || !body) return;

      if (!urgent) {
        overlay.classList.add('hidden');
        overlay.classList.remove('flex');
        body.classList.remove('blur-sm', 'opacity-40');
        return;
      }

      if (urgent.priority === 'Alta' && !this.soundedNotifIds.has(urgent.id)) {
        this.soundedNotifIds.add(urgent.id);
        playAlertChime();
      }

      const { esc } = this.app;
      const isOverdue = new Date(urgent.deadline).getTime() < now;
      const propNames = (urgent.linkedProperties || []).map(c => this.getPropertyLabel(c)).join(', ');
      body.classList.add('blur-sm', 'opacity-40');
      overlay.classList.remove('hidden');
      overlay.classList.add('flex');
      overlay.innerHTML = `
        <div class="cu-notif-pulse w-full rounded-xl p-3 bg-[#1c1c1e]/95 border ${isOverdue ? 'border-[#ff453a]/60' : 'border-[#ff9f0a]/60'} shadow-2xl space-y-2 text-center">
          <div class="text-[10px] font-bold uppercase tracking-wider ${isOverdue ? 'text-[#ff6961]' : 'text-[#ff9f0a]'}">
            ${urgent.priority === 'Alta' ? '🔔 Alerta Prioridad Alta' : '⏰ Recordatorio Prioridad Media'}
          </div>
          <div class="text-xs font-semibold text-white">${esc(urgent.title)}</div>
          ${propNames ? `<div class="text-[10px] text-[#64d2ff] truncate">${esc(propNames)}</div>` : ''}
          <div class="text-[11px] font-mono-code font-bold ${isOverdue ? 'text-[#ff453a]' : 'text-[#30d158]'}">${esc(formatTimeRemaining(urgent.deadline))}</div>
          <div class="flex justify-center gap-1.5 pt-1">
            <button type="button" id="btnNotifDone" class="cu-btn-green px-2.5 py-1 text-[10px] font-semibold">Completar</button>
            <button type="button" id="btnNotifDismiss" class="cu-btn-secondary px-2.5 py-1 text-[10px]">Ocultar</button>
          </div>
        </div>`;
      document.getElementById('btnNotifDone')?.addEventListener('click', () => {
        urgent.done = true;
        this.app.markDirty();
        this.renderRightRail();
        this.checkInAppNotifications();
      });
      document.getElementById('btnNotifDismiss')?.addEventListener('click', () => {
        this.dismissedNotifIds.add(urgent.id);
        this.checkInAppNotifications();
      });
    },

    // ---------- RIGHT RAIL RENDERING ----------
    renderRightRail() {
      const { esc } = this.app;
      const goals = this.getGoals();
      const goalsBody = document.getElementById('railGoalsBody');
      if (goalsBody) {
        if (!goals) {
          goalsBody.innerHTML = `
            <div class="text-center py-4 space-y-2.5">
              <p class="text-[11px] text-[#98989d]">Configurá tus metas semanales y salario mensual objetivo.</p>
              <button id="btnInlineOpenGoals" type="button" class="cu-btn-primary px-3 py-1.5 text-[11px] font-semibold">Configurar Proyecto de Negocios</button>
            </div>`;
          document.getElementById('btnInlineOpenGoals')?.addEventListener('click', () => this.openGoalsModal());
        } else {
          const wk = this.getCurrentWeekStats();
          const yrSales = this.getAnnualSalesStats(new Date().getFullYear());
          const wkTargetC = Math.max(1, Number(goals.weeklyContactacion) || Math.round((Number(goals.annualContactacion) || 520) / 52));
          const wkTargetS = Math.max(1, Number(goals.weeklySeguimientos) || Math.round((Number(goals.annualSeguimientos) || 312) / 52));
          const wkTargetM = Math.max(1, Number(goals.weeklyComercializacion) || Math.round((Number(goals.annualComercializacion) || 208) / 52));
          const yrTargetSales = Math.max(1, Number(goals.annualSalesCount) || 12);
          const salaryTarget = Math.max(1, Number(goals.monthlySalaryTargetUsd) || 2000);

          const bar = (label, cur, target, color, suffix = '', isAnnual = false) => {
            const pct = Math.min(100, Math.round((cur / target) * 100));
            const glow = pct >= 100 ? 'shadow-[0_0_10px_rgba(48,209,88,0.65)]' : '';
            const shimmerCls = isAnnual && pct > 0 ? 'hadron-goal-bar-shimmer' : '';
            return `
              <div class="space-y-1">
                <div class="flex justify-between text-[10px]">
                  <span class="text-[#d1d1d6] font-medium">${label}</span>
                  <span class="font-mono-code text-[#98989d]">${cur}${suffix} / ${target}${suffix} <strong style="color:${color}">(${pct}%)</strong></span>
                </div>
                <div class="w-full h-1.5 bg-black/50 rounded-full overflow-hidden">
                  <div class="hadron-goal-bar-fill ${shimmerCls} h-full rounded-full ${glow}" data-target-pct="${pct}" style="width:0%;background:${color};"></div>
                </div>
              </div>`;
          };

          goalsBody.innerHTML = `
            <div class="space-y-2">
              ${bar('Contactación (sem.)', wk.contactacion, wkTargetC, '#0a84ff', '', false)}
              ${bar('Seguimientos (sem.)', wk.seguimientos, wkTargetS, '#5e5ce6', '', false)}
              ${bar('Comercialización (sem.)', wk.comercializacion, wkTargetM, '#30d158', '', false)}
              <div class="pt-1.5 border-t border-white/10 space-y-2">
                ${bar('Ventas Anuales', yrSales.count, yrTargetSales, '#ff9f0a', '', true)}
                ${bar('Salario Mensual Prom.', Math.round(yrSales.avgMonthlySalaryUsd), salaryTarget, '#bf5af2', ' USD', true)}
              </div>
            </div>`;
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              goalsBody.querySelectorAll('.hadron-goal-bar-fill').forEach((el) => {
                el.style.width = `${el.dataset.targetPct || 0}%`;
              });
            });
          });
        }
      }

      // Tasks list (Full 2/3 space, showing Property Title NOT code, visual effects when overdue)
      const tasks = (this.app.state.tasks || []).slice().sort((a, b) => {
        if (Boolean(a.done) !== Boolean(b.done)) return a.done ? 1 : -1;
        return String(a.deadline || '9999').localeCompare(String(b.deadline || '9999'));
      });
      const listEl = document.getElementById('railTasksList');
      const countEl = document.getElementById('railTasksCount');
      if (countEl) countEl.textContent = String(tasks.filter(t => !t.done).length);
      if (listEl) {
        const nowMs = Date.now();
        listEl.innerHTML = tasks.length ? tasks.map(t => {
          const dlMs = t.deadline ? new Date(t.deadline).getTime() : NaN;
          const isOverdue = !t.done && !isNaN(dlMs) && dlMs < nowMs;
          const cardCls = t.done
            ? 'bg-[#1c1c1e] border-white/5 opacity-45'
            : (isOverdue ? 'bg-[#ff453a]/12 border-[#ff453a]/60 shadow-[0_0_12px_rgba(255,69,58,0.2)]' : 'bg-[#242426] border-white/5');
          const prioDot = t.priority === 'Alta' ? 'bg-[#ff453a]' : (t.priority === 'Media' ? 'bg-[#ff9f0a]' : 'bg-[#30d158]');
          const propsArr = Array.isArray(t.linkedProperties) ? t.linkedProperties : (t.linkedRef ? [t.linkedRef] : []);
          const clientsArr = Array.isArray(t.linkedClients) ? t.linkedClients : [];

          return `
            <div class="p-2.5 rounded-xl border transition-all flex items-start gap-2 ${cardCls}">
              <input type="checkbox" data-task-toggle="${esc(t.id)}" ${t.done ? 'checked' : ''} class="mt-0.5 accent-[#30d158] cursor-pointer" />
              <div class="min-w-0 flex-1 space-y-1">
                <div class="flex items-center gap-1.5">
                  <span class="w-2 h-2 rounded-full ${prioDot} ${isOverdue ? 'animate-ping' : ''} shrink-0"></span>
                  <span class="text-xs font-semibold text-white ${t.done ? 'line-through text-[#8e8e93]' : ''} break-words">${esc(t.title)}</span>
                </div>
                ${t.details ? `<p class="text-[11px] text-[#aeaeb2] leading-snug">${esc(t.details)}</p>` : ''}
                <div class="flex flex-wrap items-center gap-1">
                  ${t.deadline ? `<span class="text-[10px] font-mono-code px-1.5 py-0.5 rounded ${isOverdue ? 'bg-[#ff453a]/25 text-[#ff6961] font-bold' : 'bg-[#0a84ff]/20 text-[#64d2ff]'}">${esc(formatTimeRemaining(t.deadline))}</span>` : ''}
                  ${propsArr.map(code => `<button type="button" data-jump-prop="${esc(code)}" class="text-[10px] px-1.5 py-0.5 rounded bg-white/10 hover:bg-[#0a84ff]/30 text-[#d1d1d6] hover:text-white truncate max-w-[180px]" title="Ir a propiedad">${esc(this.getPropertyLabel(code))}</button>`).join('')}
                  ${clientsArr.map(cn => `<span class="text-[10px] px-1.5 py-0.5 rounded bg-[#bf5af2]/20 text-[#d8b4fe]">${esc(cn)}</span>`).join('')}
                </div>
              </div>
              <button type="button" data-task-del="${esc(t.id)}" class="text-[#8e8e93] hover:text-[#ff453a] text-xs font-bold px-1">×</button>
            </div>`;
        }).join('') : '<p class="text-[11px] text-[#98989d] text-center py-8">Sin tareas cargadas. Tocá <strong>+ Nueva</strong> para agregar una.</p>';

        listEl.querySelectorAll('[data-task-toggle]').forEach(cb => cb.addEventListener('change', e => {
          const item = (this.app.state.tasks || []).find(x => x.id === e.target.dataset.taskToggle);
          if (item) { item.done = e.target.checked; this.app.markDirty(); this.renderRightRail(); this.checkInAppNotifications(); }
        }));
        listEl.querySelectorAll('[data-task-del]').forEach(b => b.addEventListener('click', () => {
          this.app.state.tasks = (this.app.state.tasks || []).filter(x => x.id !== b.dataset.taskDel);
          this.app.markDirty(); this.renderRightRail(); this.checkInAppNotifications();
        }));
        listEl.querySelectorAll('[data-jump-prop]').forEach(b => b.addEventListener('click', () => this.jumpToPropertyByCode(b.dataset.jumpProp)));
      }
    },

    // ---------- FLOATING NEW TASK MODAL (MULTI-PROPERTY + MULTI-CLIENT + PRIORITY EXPLANATION) ----------
    bindTaskModal() {
      const open = () => {
        this.pendingTaskProps = [];
        this.pendingTaskClients = [];
        this.renderTaskLinkChips();
        const pSel = document.getElementById('taskPropSelect');
        if (pSel) pSel.innerHTML = '<option value="">Vincular propiedad...</option>' + (this.app.state.properties || []).map(p => `<option value="${this.app.esc(p.code)}">${this.app.esc(p.address)} (${this.app.esc(p.code)})</option>`).join('');
        const cSel = document.getElementById('taskClientSelect');
        if (cSel) cSel.innerHTML = '<option value="">Vincular cliente...</option>' + (this.app.state.clients || []).map(c => `<option value="${this.app.esc(c.name)}">${this.app.esc(c.name)} (${this.app.esc(c.rating || 'B')})</option>`).join('');
        const m = document.getElementById('newTaskModal');
        m.classList.remove('hidden'); m.classList.add('flex');
      };
      const close = () => { const m = document.getElementById('newTaskModal'); m.classList.add('hidden'); m.classList.remove('flex'); };

      document.getElementById('btnOpenNewTaskModal')?.addEventListener('click', open);
      document.getElementById('btnCloseNewTaskModal')?.addEventListener('click', close);
      document.getElementById('btnCancelNewTaskModal')?.addEventListener('click', close);
      window.bindSafeBackdropClose?.(document.getElementById('newTaskModal'), close);

      document.getElementById('btnAddTaskProp')?.addEventListener('click', () => {
        const v = document.getElementById('taskPropSelect')?.value;
        if (v && !this.pendingTaskProps.includes(v)) { this.pendingTaskProps.push(v); this.renderTaskLinkChips(); }
      });
      document.getElementById('btnAddTaskClient')?.addEventListener('click', () => {
        const v = document.getElementById('taskClientSelect')?.value;
        if (v && !this.pendingTaskClients.includes(v)) { this.pendingTaskClients.push(v); this.renderTaskLinkChips(); }
      });

      document.getElementById('formNewTaskModal')?.addEventListener('submit', e => {
        e.preventDefault();
        const title = document.getElementById('mtTitle').value.trim();
        if (!title) return;
        this.app.state.tasks = this.app.state.tasks || [];
        this.app.state.tasks.unshift({
          id: 'tsk_' + Date.now(),
          title,
          details: document.getElementById('mtDetails').value.trim(),
          deadline: document.getElementById('mtDeadline').value || '',
          priority: document.getElementById('mtPriority').value || 'Media',
          linkedProperties: [...this.pendingTaskProps],
          linkedClients: [...this.pendingTaskClients],
          done: false
        });
        e.target.reset();
        this.app.markDirty();
        close();
        this.renderRightRail();
        this.checkInAppNotifications();
        this.app.toast('Tarea creada.', 'success');
      });
    },

    renderTaskLinkChips() {
      const { esc } = this.app;
      const box = document.getElementById('mtLinkedChips');
      if (!box) return;
      box.innerHTML = [
        ...this.pendingTaskProps.map(c => `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0a84ff]/20 text-[#64d2ff] text-[11px]">${esc(this.getPropertyLabel(c))} <button type="button" data-rm-tp="${esc(c)}">×</button></span>`),
        ...this.pendingTaskClients.map(n => `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#bf5af2]/20 text-[#d8b4fe] text-[11px]">${esc(n)} <button type="button" data-rm-tc="${esc(n)}">×</button></span>`)
      ].join('');
      box.querySelectorAll('[data-rm-tp]').forEach(b => b.addEventListener('click', () => { this.pendingTaskProps = this.pendingTaskProps.filter(x => x !== b.dataset.rmTp); this.renderTaskLinkChips(); }));
      box.querySelectorAll('[data-rm-tc]').forEach(b => b.addEventListener('click', () => { this.pendingTaskClients = this.pendingTaskClients.filter(x => x !== b.dataset.rmTc); this.renderTaskLinkChips(); }));
    },

    // ---------- CLICKABLE & EDITABLE INQUIRY DETAIL MODAL ----------
    openInquiryModal(id) {
      const inq = (this.app.state.inquiries || []).find(x => x.id === id);
      if (!inq) return;
      this.editingInquiryId = id;
      document.getElementById('edInqDate').value = inq.date || '';
      document.getElementById('edInqName').value = inq.name || '';
      document.getElementById('edInqPhone').value = inq.phone || '';
      document.getElementById('edInqEmail').value = inq.email || '';
      document.getElementById('edInqChannel').value = inq.channel || 'WhatsApp';
      document.getElementById('edInqPropCode').value = inq.propertyCode || '';
      document.getElementById('edInqBusinessType').value = inq.businessType || 'Compra';
      document.getElementById('edInqTag').value = inq.leadTag || 'POT';
      document.getElementById('edInqLoyalty').value = inq.loyaltyStatus || 'En Proceso';
      document.getElementById('edInqCurrency').value = inq.currency || 'USD';
      document.getElementById('edInqBudget').value = inq.budget || '';
      document.getElementById('edInqNotes').value = inq.notes || '';
      const clSel = document.getElementById('edInqClientId');
      if (clSel) {
        const clients = this.app.state.clients || [];
        clSel.innerHTML = '<option value="">Sin vincular a un cliente</option>' +
          clients.map(c => `<option value="${this.app.esc(c.id)}">${this.app.esc(c.name || 'Sin nombre')}${c.phone ? ' (' + this.app.esc(c.phone) + ')' : ''}</option>`).join('');
        let matchedClientId = inq.clientId || '';
        if (!matchedClientId) {
          const linked = clients.find(c => Array.isArray(c.linkedInquiryIds) && c.linkedInquiryIds.includes(inq.id));
          if (linked) matchedClientId = linked.id;
        }
        clSel.value = matchedClientId;
      }
      const m = document.getElementById('inquiryDetailModal');
      m.classList.remove('hidden'); m.classList.add('flex');
    },

    bindInquiryModal() {
      const close = () => { const m = document.getElementById('inquiryDetailModal'); m.classList.add('hidden'); m.classList.remove('flex'); this.editingInquiryId = null; };
      document.getElementById('btnCloseInqModal')?.addEventListener('click', close);
      document.getElementById('btnInqOpenNote')?.addEventListener('click', () => {
        const id = this.editingInquiryId;
        close();
        if (id && window.HadronNotes && window.HadronNotes.openOrCreateEntityNote) {
          window.HadronNotes.openOrCreateEntityNote('inquiry', id);
        }
      });
      document.getElementById('btnCancelInqModal')?.addEventListener('click', close);
      window.bindSafeBackdropClose?.(document.getElementById('inquiryDetailModal'), close);
      document.getElementById('formEditInquiry')?.addEventListener('submit', e => {
        e.preventDefault();
        const inq = (this.app.state.inquiries || []).find(x => x.id === this.editingInquiryId);
        if (!inq) return close();
        inq.date = document.getElementById('edInqDate').value;
        inq.name = document.getElementById('edInqName').value.trim();
        inq.phone = document.getElementById('edInqPhone').value.trim();
        inq.email = document.getElementById('edInqEmail').value.trim();
        inq.channel = document.getElementById('edInqChannel').value;
        inq.propertyCode = document.getElementById('edInqPropCode').value.trim().toUpperCase();
        inq.businessType = document.getElementById('edInqBusinessType').value;
        inq.leadTag = document.getElementById('edInqTag').value;
        inq.loyaltyStatus = document.getElementById('edInqLoyalty').value;
        inq.currency = document.getElementById('edInqCurrency').value;
        inq.budget = Number(document.getElementById('edInqBudget').value) || 0;
        inq.notes = document.getElementById('edInqNotes').value.trim();
        const newClientId = document.getElementById('edInqClientId')?.value || '';
        const prevClientId = inq.clientId || '';
        inq.clientId = newClientId;
        if (prevClientId && prevClientId !== newClientId) {
          const prevCl = (this.app.state.clients || []).find(c => c.id === prevClientId);
          if (prevCl && Array.isArray(prevCl.linkedInquiryIds)) {
            prevCl.linkedInquiryIds = prevCl.linkedInquiryIds.filter(x => x !== inq.id);
          }
        }
        if (newClientId) {
          const nextCl = (this.app.state.clients || []).find(c => c.id === newClientId);
          if (nextCl) {
            nextCl.linkedInquiryIds = Array.isArray(nextCl.linkedInquiryIds) ? nextCl.linkedInquiryIds : [];
            if (!nextCl.linkedInquiryIds.includes(inq.id)) nextCl.linkedInquiryIds.push(inq.id);
          }
        }
        this.app.markDirty();
        close();
        this.app.renderAll();
        this.app.toast('Consulta actualizada.', 'success');
      });
    },

    // ---------- SPEECH EDITOR WITH $KEYWORDS$ & CATEGORIES ----------
    bindSpeechEditor() {
      const kwBox = document.getElementById('speechKeywordChips');
      if (kwBox) {
        kwBox.innerHTML = SPEECH_KEYWORDS.map(kw =>
          `<button type="button" data-insert-kw="${kw}" class="px-2 py-0.5 rounded bg-[#0a84ff]/20 hover:bg-[#0a84ff]/35 text-[#64d2ff] font-mono-code text-[10px]">${kw}</button>`
        ).join('');
        kwBox.querySelectorAll('[data-insert-kw]').forEach(b => b.addEventListener('click', () => {
          const ta = document.getElementById('spEditBody');
          if (!ta) return;
          const start = ta.selectionStart || ta.value.length;
          ta.value = ta.value.slice(0, start) + b.dataset.insertKw + ta.value.slice(ta.selectionEnd || start);
          ta.focus();
        }));
      }

      const openEditor = (tpl = null) => {
        this.editingSpeechId = tpl ? tpl.id : null;
        document.getElementById('spEditTitle').value = tpl ? tpl.title : '';
        document.getElementById('spEditCategory').value = tpl ? (tpl.category || 'WhatsApp') : 'WhatsApp';
        document.getElementById('spEditBody').value = tpl ? tpl.body : '';
        const m = document.getElementById('speechEditorModal');
        m.classList.remove('hidden'); m.classList.add('flex');
      };
      const closeEditor = () => { const m = document.getElementById('speechEditorModal'); m.classList.add('hidden'); m.classList.remove('flex'); };

      this.openSpeechEditor = openEditor;
      document.getElementById('btnNewSpeech')?.addEventListener('click', () => openEditor(null));
      document.getElementById('btnCloseSpeechModal')?.addEventListener('click', closeEditor);
      document.getElementById('btnCancelSpeechModal')?.addEventListener('click', closeEditor);
      window.bindSafeBackdropClose?.(document.getElementById('speechEditorModal'), closeEditor);

      document.getElementById('formSpeechEditor')?.addEventListener('submit', e => {
        e.preventDefault();
        const title = document.getElementById('spEditTitle').value.trim();
        const category = document.getElementById('spEditCategory').value.trim() || 'General';
        const body = document.getElementById('spEditBody').value;
        if (!title) return;
        this.app.state.speech_templates = this.app.state.speech_templates || [];
        if (this.editingSpeechId) {
          const item = this.app.state.speech_templates.find(x => x.id === this.editingSpeechId);
          if (item) { item.title = title; item.category = category; item.body = body; }
        } else {
          this.app.state.speech_templates.push({ id: 'sp_' + Date.now(), title, category, body });
        }
        this.app.markDirty();
        closeEditor();
        this.renderSpeechSections();
        this.app.toast('Speech guardado.', 'success');
      });

      document.getElementById('speechClientSelect')?.addEventListener('change', () => this.renderSpeechSections());
      document.getElementById('speechPropSelect')?.addEventListener('change', () => this.renderSpeechSections());
    },

    renderSpeechSections() {
      const { esc } = this.app;
      const pSel = document.getElementById('speechPropSelect');
      const cSel = document.getElementById('speechClientSelect');
      const prop = (this.app.state.properties || []).find(p => p.id === pSel?.value) || {};
      const client = (this.app.state.clients || []).find(c => c.id === cSel?.value) || {};
      const t = prop.tracking || {};
      const m = prop.id ? this.app.computeMetrics(prop) : { totalVisits: 0, totalInq: 0 };
      const eff = prop.id ? resolveEffectivePrice(prop) : { usd: 0, ars: 0, separateExpenses: 0, expCur: 'ARS' };
      const valStr = eff.usd > 0 ? `U$D ${eff.usd.toLocaleString('es-AR')}` : (eff.ars > 0 ? `$ ${eff.ars.toLocaleString('es-AR')} ARS` : (prop.price || 'Consultar'));
      const expStr = eff.separateExpenses > 0 ? `${eff.expCur === 'USD' ? 'U$D ' : '$ '}${eff.separateExpenses.toLocaleString('es-AR')}` : 'Sin expensas';

      const fillVars = (txt) => String(txt || '')
        .replace(/\$nombrepropiedad\$|\{\{TIPO\}\}/gi, `${prop.propertyType || prop.type || 'Propiedad'} en ${prop.address || ''}`.trim())
        .replace(/\$direccion\$|\{\{DIRECCION\}\}/gi, prop.address || '—')
        .replace(/\$localidad\$|\{\{LOCALIDAD\}\}/gi, prop.location || '—')
        .replace(/\$valor\$|\{\{PUBLICADO\}\}/gi, valStr)
        .replace(/\$expensas\$/gi, expStr)
        .replace(/\$codigo\$|\{\{CODIGO\}\}/gi, prop.code || '—')
        .replace(/\$propietario\$|\{\{PROPIETARIO\}\}/gi, t.owner || client.name || 'Propietario')
        .replace(/\$cliente\$/gi, client.name || t.owner || 'Cliente')
        .replace(/\$telefono\$/gi, client.phone || prop.agent || '—')
        .replace(/\$visitas\$|\{\{VISITAS\}\}/gi, String(m.totalVisits || 0))
        .replace(/\$consultas\$|\{\{CONSULTAS\}\}/gi, String(m.totalInq || 0))
        .replace(/\$autorizacion\$|\{\{AUTORIZACION\}\}/gi, t.authType || 'Exclusiva')
        .replace(/\$cartel\$|\{\{CARTEL\}\}/gi, t.signPlaced || 'SI')
        .replace(/\$tasado\$|\{\{TASADO\}\}/gi, String(t.appraisedPrice || '—'))
        .replace(/\$inicio\$|\{\{INICIO\}\}/gi, t.startDate || '—')
        .replace(/\$fin\$|\{\{FIN\}\}/gi, t.endDate || '—');

      const qSp = (document.getElementById('searchSpeeches')?.value || '').trim();
      const allSpeeches = this.app.state.speech_templates || [];
      const matchedSpeeches = (qSp && window.HadronContextSearch)
        ? window.HadronContextSearch.search(allSpeeches, qSp, [
            { get: t => t.title || '', weight: 3.0 },
            { get: t => t.category || '', weight: 2.2 },
            { get: t => t.body || '', weight: 1.0 }
          ])
        : allSpeeches;
      const grouped = {};
      matchedSpeeches.forEach(tpl => {
        const cat = tpl.category || 'General';
        grouped[cat] = grouped[cat] || [];
        grouped[cat].push(tpl);
      });

      const container = document.getElementById('speechCardsGrid');
      if (!container) return;
      const cats = Object.keys(grouped);
      const speechCatPalette = [
        { text: '#64d2ff', bg: 'rgba(100,210,255,0.12)', border: 'rgba(100,210,255,0.34)', line: 'rgba(100,210,255,0.28)' },
        { text: '#bf5af2', bg: 'rgba(191,90,242,0.13)', border: 'rgba(191,90,242,0.36)', line: 'rgba(191,90,242,0.28)' },
        { text: '#30d158', bg: 'rgba(48,209,88,0.12)', border: 'rgba(48,209,88,0.34)', line: 'rgba(48,209,88,0.28)' },
        { text: '#ffd60a', bg: 'rgba(255,214,10,0.12)', border: 'rgba(255,214,10,0.34)', line: 'rgba(255,214,10,0.28)' },
        { text: '#ff9f0a', bg: 'rgba(255,159,10,0.12)', border: 'rgba(255,159,10,0.34)', line: 'rgba(255,159,10,0.28)' },
        { text: '#ff6961', bg: 'rgba(255,105,97,0.12)', border: 'rgba(255,105,97,0.34)', line: 'rgba(255,105,97,0.28)' },
        { text: '#5e5ce6', bg: 'rgba(94,92,230,0.15)', border: 'rgba(94,92,230,0.40)', line: 'rgba(94,92,230,0.30)' },
        { text: '#40c8e0', bg: 'rgba(64,200,224,0.12)', border: 'rgba(64,200,224,0.34)', line: 'rgba(64,200,224,0.28)' }
      ];
      container.className = 'space-y-6';
      container.innerHTML = cats.length ? cats.map((cat, idx) => {
        const pal = speechCatPalette[idx % speechCatPalette.length];
        return `
        <div class="space-y-3">
          <div class="flex items-center justify-center gap-3 py-1">
            <div class="h-px flex-1 max-w-[160px]" style="background:linear-gradient(90deg,transparent,${pal.line});"></div>
            <div class="inline-flex items-center gap-2 px-3.5 py-1 rounded-full border shadow-sm" style="background:${pal.bg};border-color:${pal.border};">
              <span class="w-2 h-2 rounded-full" style="background:${pal.text};"></span>
              <span class="text-xs font-bold uppercase tracking-wider" style="color:${pal.text};">${esc(cat)}</span>
              <span class="text-[10px] font-mono-code opacity-80" style="color:${pal.text};">(${grouped[cat].length})</span>
            </div>
            <div class="h-px flex-1 max-w-[160px]" style="background:linear-gradient(270deg,transparent,${pal.line});"></div>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            ${grouped[cat].map(tpl => `
              <div class="cu-elevated p-4 flex flex-col justify-between space-y-3" style="border-top:2px solid ${pal.border};">
                <div class="space-y-2">
                  <div class="flex items-start justify-between gap-2">
                    <span class="text-xs font-semibold text-white">${esc(tpl.title)}</span>
                    <div class="flex items-center gap-1 shrink-0">
                      <button type="button" data-edit-sp="${esc(tpl.id)}" class="text-[10px] px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[#d1d1d6]">Editar</button>
                      <button type="button" data-del-sp="${esc(tpl.id)}" class="text-[10px] px-1.5 py-0.5 rounded bg-[#ff453a]/15 hover:bg-[#ff453a]/30 text-[#ff6961]">×</button>
                    </div>
                  </div>
                  <textarea data-sp-val="${esc(tpl.id)}" rows="7" class="cu-input w-full p-2.5 text-xs leading-relaxed">${esc(fillVars(tpl.body))}</textarea>
                </div>
                <button type="button" data-copy-sp-id="${esc(tpl.id)}" class="cu-btn-primary w-full py-1.5 text-xs font-semibold">Copiar mensaje listo</button>
              </div>`).join('')}
          </div>
        </div>`;
      }).join('') : '<p class="text-xs text-[#98989d] text-center py-6">Sin speechs creados. Tocá + Nuevo Speech.</p>';

      container.querySelectorAll('[data-copy-sp-id]').forEach(b => b.addEventListener('click', () => {
        const ta = container.querySelector(`[data-sp-val="${b.dataset.copySpId}"]`);
        if (ta) navigator.clipboard?.writeText(ta.value).then(() => this.app.toast('Mensaje copiado.', 'success'));
      }));
      container.querySelectorAll('[data-edit-sp]').forEach(b => b.addEventListener('click', () => {
        const tpl = (this.app.state.speech_templates || []).find(x => x.id === b.dataset.editSp);
        if (tpl) this.openSpeechEditor(tpl);
      }));
      container.querySelectorAll('[data-del-sp]').forEach(b => b.addEventListener('click', () => {
        this.app.state.speech_templates = (this.app.state.speech_templates || []).filter(x => x.id !== b.dataset.delSp);
        this.app.markDirty();
        this.renderSpeechSections();
      }));
    },

    // ---------- AGENDA SEMANAL (CLEAN LABELS + CLICKABLE PROPERTIES) ----------
    bindWeeklyAgenda() {
      const dateInp = document.getElementById('wkCalendarPick');
      const lblEl = document.getElementById('wkComputedLabel');
      const catSel = document.getElementById('wkActionCategory');
      const actSel = document.getElementById('wkActionType');
      const syncDate = () => {
        const info = getMondaySunday(dateInp?.value || localIsoDate(new Date()));
        if (lblEl) lblEl.textContent = info.weekLabel;
        return info;
      };
      const syncActionOptions = () => {
        const opts = ACTION_CATALOG[catSel?.value || 'Contactación'] || [];
        if (actSel) actSel.innerHTML = opts.map(o => `<option value="${this.app.esc(o)}">${this.app.esc(o)}</option>`).join('');
      };
      if (dateInp) { dateInp.value = localIsoDate(new Date()); dateInp.addEventListener('change', () => { syncDate(); this.renderWeeklyAgenda(); }); }
      if (catSel) { catSel.addEventListener('change', syncActionOptions); syncActionOptions(); }
      syncDate();

      document.getElementById('formAddWeekAction')?.addEventListener('submit', e => {
        e.preventDefault();
        const modalDateVal = document.getElementById('wkModalDateInput')?.value;
        if (modalDateVal && dateInp) dateInp.value = modalDateVal;
        const info = syncDate();
        const cat = catSel.value, action = actSel.value;
        const tag = document.getElementById('wkActionTag').value.trim();
        const notes = document.getElementById('wkActionNotes').value.trim();
        const qtyInp = document.getElementById('wkActionQty');
        const qty = Math.max(1, Math.min(50, parseInt(qtyInp?.value, 10) || 1));
        this.app.state.weekly_activity = this.app.state.weekly_activity || [];
        let wk = this.app.state.weekly_activity.find(w => w.weekStart === info.weekStart);
        if (!wk) {
          wk = { id: 'wk_' + info.weekStart, weekStart: info.weekStart, weekEnd: info.weekEnd, weekLabel: info.weekLabel, actions: [] };
          this.app.state.weekly_activity.unshift(wk);
        }
        wk.actions = wk.actions || [];
        const baseTs = Date.now();
        const actDate = (dateInp && dateInp.value) || info.weekStart;
        for (let i = 0; i < qty; i++) {
          wk.actions.unshift({
            id: `act_${baseTs}_${i}_${Math.random().toString(36).slice(2, 6)}`,
            date: actDate,
            category: cat,
            action,
            tag,
            notes
          });
        }
        document.getElementById('wkActionTag').value = '';
        document.getElementById('wkActionNotes').value = '';
        if (qtyInp) qtyInp.value = '1';
        if (typeof window.HadronCloseWeekActionModal === 'function') window.HadronCloseWeekActionModal();
        this.app.markDirty(); this.renderWeeklyAgenda(); this.renderRightRail();
        this.app.toast(qty > 1 ? `Se agregaron ${qty} acciones de ${cat}.` : `Acción de ${cat} agregada.`, 'success');
      });
    },

    renderWeeklyAgenda() {
      const { esc } = this.app;
      const dateInp = document.getElementById('wkCalendarPick');
      const info = getMondaySunday(dateInp?.value || localIsoDate(new Date()));
      const wk = (this.app.state.weekly_activity || []).find(w => w.weekStart === info.weekStart);
      const actions = (wk && Array.isArray(wk.actions)) ? wk.actions : [];
      const wkInqs = (this.app.state.inquiries || []).filter(inq => {
        const d = String(inq.date || '').slice(0, 10);
        return d && d >= info.weekStart && d <= info.weekEnd;
      });

      // Poblar datalist unificado de Clientes, Propiedades, Consultas y Notas para vincular en Agenda Semanal
      const dlEnt = document.getElementById('dlAgendaEntities');
      if (dlEnt) {
        const opts = [];
        (this.app.state.clients || []).forEach(c => { if (c.name) opts.push(`Cliente: ${c.name}`); });
        (this.app.state.properties || []).forEach(p => { opts.push(`Propiedad: ${p.code || ''} · ${p.address || p.title || ''}`.trim()); });
        (this.app.state.inquiries || []).forEach(i => { opts.push(`Consulta: ${i.name || i.title || ''} (${i.channel || ''})`.trim()); });
        const notesList = (window.HadronNotes && Array.isArray(window.HadronNotes.notes)) ? window.HadronNotes.notes : [];
        notesList.forEach(n => { if (n.title) opts.push(`Nota: ${n.title}`); });
        dlEnt.innerHTML = opts.slice(0, 250).map(v => `<option value="${esc(v)}"></option>`).join('');
      }

      const chanIcon = (ch) => window.HadronChannelBadge ? window.HadronChannelBadge(ch) : esc(ch || '');

      const renderCol = (elId, cat, extraInqs = []) => {
        const el = document.getElementById(elId);
        if (!el) return;
        const rows = actions.filter(a => a.category === cat).map(a => `
          <div data-edit-act="${esc(a.id)}" title="Clic para editar esta acción" class="p-2.5 rounded-xl bg-black/30 hover:bg-white/[0.06] border border-white/5 hover:border-[#0a84ff]/50 flex items-start justify-between gap-2 cursor-pointer transition">
            <div class="min-w-0">
              <div class="text-xs font-semibold text-white">${esc(a.action)}</div>
              <div class="text-[11px] text-[#64d2ff] truncate">${a.tag ? esc(a.tag) : 'Sin vínculo'} <span class="text-[#8e8e93]">· ${esc(a.date || '')}</span></div>
              ${a.notes ? `<div class="text-[10px] text-[#98989d] mt-0.5">${esc(a.notes)}</div>` : ''}
            </div>
            <button type="button" data-del-act="${esc(a.id)}" class="text-[#ff453a] text-xs font-bold px-1 shrink-0" title="Eliminar acción">×</button>
          </div>`);
        extraInqs.forEach(inq => {
          rows.push(`
            <div data-open-wk-inq="${esc(inq.id)}" class="p-2.5 rounded-xl bg-[#30d158]/10 hover:bg-[#30d158]/15 border border-[#30d158]/25 cursor-pointer transition">
              <div class="text-[11px] font-semibold text-[#30d158] flex items-center gap-1.5"><span>Consulta</span>${chanIcon(inq.channel || '')}</div>
              <div class="text-xs text-white">${esc(inq.name)} ${inq.propertyCode ? `<button type="button" data-jump-prop="${esc(inq.propertyCode)}" class="font-mono-code text-[#64d2ff] hover:underline">(${esc(this.getPropertyLabel(inq.propertyCode))})</button>` : ''}</div>
              <div class="text-[10px] text-[#98989d]">${esc(inq.date)} · ${esc(inq.businessType || 'Compra')}</div>
            </div>`);
        });
        el.innerHTML = rows.length ? rows.join('') : '<p class="text-[11px] text-[#8e8e93] py-4 text-center">Sin acciones esta semana.</p>';
        el.querySelectorAll('[data-del-act]').forEach(b => b.addEventListener('click', (e) => {
          e.stopPropagation();
          if (wk && Array.isArray(wk.actions)) { wk.actions = wk.actions.filter(x => x.id !== b.dataset.delAct); this.app.markDirty(); this.renderWeeklyAgenda(); this.renderRightRail(); }
        }));
        el.querySelectorAll('[data-edit-act]').forEach(card => card.addEventListener('click', () => {
          if (wk && Array.isArray(wk.actions)) {
            const act = wk.actions.find(x => x.id === card.dataset.editAct);
            if (act) this.openEditWeekActionModal(wk, act);
          }
        }));
        el.querySelectorAll('[data-open-wk-inq]').forEach(card => card.addEventListener('click', () => {
          if (typeof this.openInquiryModal === 'function') this.openInquiryModal(card.dataset.openWkInq);
        }));
        el.querySelectorAll('[data-jump-prop]').forEach(b => b.addEventListener('click', (e) => {
          e.stopPropagation();
          this.jumpToPropertyByCode(b.dataset.jumpProp);
        }));
      };

      renderCol('wkColContactacion', 'Contactación');
      renderCol('wkColSeguimientos', 'Seguimientos');
      renderCol('wkColComercializacion', 'Comercialización', wkInqs);
      const setTxt = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = String(v); };
      setTxt('wkCountC', actions.filter(a => a.category === 'Contactación').length);
      setTxt('wkCountS', actions.filter(a => a.category === 'Seguimientos').length);
      setTxt('wkCountM', actions.filter(a => a.category === 'Comercialización').length + wkInqs.length);


      // Vista móvil renovada (T-07): Tira semanal fija arriba (L M X J V S D + puntos por categoría) + Feed diario independiente
      const agendaSec = document.getElementById('sectionAgenda');
      if (agendaSec && info.weekStart) {
        let gcal = document.getElementById('mobileGcalAgenda');
        if (!gcal) {
          gcal = document.createElement('div');
          gcal.id = 'mobileGcalAgenda';
          const boardGrid = document.getElementById('wkBoardColsGrid');
          if (boardGrid) agendaSec.insertBefore(gcal, boardGrid);
          else agendaSec.appendChild(gcal);
        }
        const shortLetters = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
        const fullDays = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
        const [sy, sm, sd] = info.weekStart.split('-').map(Number);
        const startDt = new Date(sy, (sm || 1) - 1, sd || 1);
        const todayStr = localIsoDate(new Date());
        const weekDays = shortLetters.map((letter, idx) => {
          const dt = new Date(startDt.getFullYear(), startDt.getMonth(), startDt.getDate() + idx);
          const iso = localIsoDate(dt);
          const dayAll = actions.filter(a => String(a.date || '').slice(0, 10) === iso);
          const dayInqs = wkInqs.filter(inq => String(inq.date || '').slice(0, 10) === iso);
          const hasC = dayAll.some(a => a.category === 'Contactación');
          const hasS = dayAll.some(a => a.category === 'Seguimientos');
          const hasM = dayAll.some(a => a.category === 'Comercialización') || dayInqs.length > 0;
          return {
            letter,
            dn: fullDays[idx],
            num: dt.getDate(),
            month: dt.getMonth() + 1,
            iso,
            cnt: dayAll.length + dayInqs.length,
            hasC,
            hasS,
            hasM,
            isToday: iso === todayStr
          };
        });

        let activeDay = (window.HadronV65 && window.HadronV65.agendaSelectedDay) || todayStr;
        if (!weekDays.some(d => d.iso === activeDay)) activeDay = weekDays[0].iso;
        const activeMeta = weekDays.find(d => d.iso === activeDay) || weekDays[0];
        const activeFilter = window._hadronMobileAgendaFilter || 'all';

        const allDayActs = actions.filter(a => String(a.date || '').slice(0, 10) === activeDay);
        const dayInqs = wkInqs.filter(inq => String(inq.date || '').slice(0, 10) === activeDay);
        const filteredActs = activeFilter === 'all'
          ? allDayActs
          : allDayActs.filter(a => a.category === activeFilter);
        const showInqs = activeFilter === 'all' || activeFilter === 'Comercialización';

        const stripHtml = weekDays.map(d => {
          const sel = d.iso === activeDay;
          const dots = [];
          if (d.hasC) dots.push(`<span class="hm-gcal-microdot" style="background:${sel ? '#ffffff' : '#64d2ff'};"></span>`);
          if (d.hasS) dots.push(`<span class="hm-gcal-microdot" style="background:${sel ? '#ffffff' : '#bf5af2'};"></span>`);
          if (d.hasM) dots.push(`<span class="hm-gcal-microdot" style="background:${sel ? '#ffffff' : '#30d158'};"></span>`);
          return `
            <button type="button" data-gcal-day="${d.iso}" class="hm-gcal-day ${sel ? 'is-selected' : ''} ${d.isToday ? 'is-today' : ''}">
              <span class="hm-gcal-dn">${d.letter}</span>
              <span class="hm-gcal-num">${d.num}</span>
              <span class="hm-gcal-dots">${dots.join('')}</span>
            </button>`;
        }).join('');

        const filterDefs = [
          { key: 'all', label: `Todas (${allDayActs.length + dayInqs.length})` },
          { key: 'Contactación', label: 'Contactación' },
          { key: 'Seguimientos', label: 'Seguimientos' },
          { key: 'Comercialización', label: 'Comercialización' }
        ];
        const filtersHtml = filterDefs.map(f => `
          <button type="button" data-gcal-filter="${f.key}" class="hm-wk-chip ${activeFilter === f.key ? 'active' : ''}">${esc(f.label)}</button>
        `).join('');

        const catColor = (c) => c === 'Contactación' ? '#64d2ff' : (c === 'Seguimientos' ? '#bf5af2' : '#30d158');
        const cards = filteredActs.map(a => `
          <div class="hm-gcal-item" style="border-left-color:${catColor(a.category)};" data-gcal-edit="${esc(a.id)}">
            <div class="flex items-center justify-between gap-2">
              <span class="text-[10px] font-bold uppercase tracking-wider" style="color:${catColor(a.category)};">${esc(a.category || 'Acción')}</span>
              <button type="button" data-gcal-del="${esc(a.id)}" class="text-[#ff453a] text-xs px-2 py-0.5 font-bold rounded-lg bg-[#ff453a]/10">✕</button>
            </div>
            <div class="text-[13.5px] font-semibold text-white mt-1 leading-snug">${esc(a.action || 'Actividad')}</div>
            ${a.tag ? `<div class="text-[11.5px] text-[#64d2ff] mt-1 truncate">${esc(a.tag)}</div>` : ''}
            ${a.notes ? `<div class="text-[11.5px] text-[#aeaeb2] mt-1 leading-relaxed">${esc(a.notes)}</div>` : ''}
          </div>`);

        if (showInqs) {
          dayInqs.forEach(inq => {
            cards.push(`
              <div class="hm-gcal-item" style="border-left-color:#30d158;" data-gcal-inq="${esc(inq.id)}">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-[10px] font-bold uppercase tracking-wider text-[#30d158]">Consulta · ${esc(inq.channel || 'Web')}</span>
                  <span class="text-[10px] text-[#98989d]">${esc(inq.businessType || 'Compra')}</span>
                </div>
                <div class="text-[13.5px] font-semibold text-white mt-1">${esc(inq.name || 'Consulta')}</div>
                ${inq.propertyCode ? `<div class="text-[11.5px] font-mono-code text-[#64d2ff] mt-0.5">${esc(this.getPropertyLabel(inq.propertyCode))}</div>` : ''}
              </div>`);
          });
        }

        const feedHtml = cards.length
          ? cards.join('')
          : `<div class="rounded-2xl border border-dashed border-white/15 bg-white/[0.02] py-8 px-4 text-center space-y-2">
               <div class="text-xs font-semibold text-[#e5e5ea]">Día despejado · ${activeMeta.dn} ${activeMeta.num}/${activeMeta.month}</div>
               <div class="text-[11px] text-[#8e8e93]">Tocá "+ Acción" para registrar un llamado, visita o seguimiento en esta fecha.</div>
             </div>`;

        gcal.innerHTML = `
          <div class="hm-wk-sticky-top">
            <div class="hm-wk-nav-row">
              <div class="flex items-center gap-1.5">
                <button type="button" id="btnGcalPrevWeek" class="hm-wk-nav-btn" aria-label="Semana anterior">‹</button>
                <button type="button" id="btnGcalToday" class="px-2.5 h-8 rounded-xl bg-white/[0.07] border border-white/10 text-[11px] font-semibold text-white">Hoy</button>
                <button type="button" id="btnGcalNextWeek" class="hm-wk-nav-btn" aria-label="Semana siguiente">›</button>
              </div>
              <div class="text-[11.5px] font-semibold text-[#d1d1d6] truncate">${esc(info.weekLabel || '')}</div>
            </div>
            <div class="hm-gcal-strip">${stripHtml}</div>
            <div class="hm-wk-filter-row">${filtersHtml}</div>
          </div>
          <div class="flex items-center justify-between gap-2 px-1 shrink-0">
            <div class="text-xs font-bold text-white">${activeMeta.dn} ${activeMeta.num}/${activeMeta.month} <span class="text-[#64d2ff] font-semibold">· ${allDayActs.length + dayInqs.length}</span></div>
            <button type="button" id="btnGcalAddForDay" class="cu-btn-primary px-3.5 py-2 text-xs font-semibold rounded-xl">+ Acción</button>
          </div>
          <div class="hm-wk-feed-scroll">${feedHtml}</div>
        `;

        const shiftWeekBy = (deltaDays) => {
          const base = dateInp?.value ? new Date(dateInp.value + 'T12:00:00') : new Date();
          base.setDate(base.getDate() + deltaDays);
          const nextIso = localIsoDate(base);
          if (dateInp) dateInp.value = nextIso;
          if (window.HadronV65) window.HadronV65.agendaSelectedDay = nextIso;
          this.renderWeeklyAgenda();
        };

        gcal.querySelector('#btnGcalPrevWeek')?.addEventListener('click', () => shiftWeekBy(-7));
        gcal.querySelector('#btnGcalNextWeek')?.addEventListener('click', () => shiftWeekBy(7));
        gcal.querySelector('#btnGcalToday')?.addEventListener('click', () => {
          const t = localIsoDate(new Date());
          if (dateInp) dateInp.value = t;
          if (window.HadronV65) window.HadronV65.agendaSelectedDay = t;
          this.renderWeeklyAgenda();
        });
        gcal.querySelectorAll('[data-gcal-day]').forEach(btn => {
          btn.addEventListener('click', () => {
            if (window.HadronV65) window.HadronV65.agendaSelectedDay = btn.dataset.gcalDay;
            this.renderWeeklyAgenda();
          });
        });
        gcal.querySelectorAll('[data-gcal-filter]').forEach(btn => {
          btn.addEventListener('click', () => {
            window._hadronMobileAgendaFilter = btn.dataset.gcalFilter || 'all';
            this.renderWeeklyAgenda();
          });
        });
        gcal.querySelector('#btnGcalAddForDay')?.addEventListener('click', () => {
          if (typeof window.HadronOpenWeekActionModal === 'function') {
            window.HadronOpenWeekActionModal(activeMeta.iso, `${activeMeta.dn} ${activeMeta.num}/${activeMeta.month}`);
          }
        });
        gcal.querySelectorAll('[data-gcal-del]').forEach(btn => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const id = btn.dataset.gcalDel;
            wk.actions = (wk.actions || []).filter(x => x.id !== id);
            this.app.markDirty();
            this.renderWeeklyAgenda();
          });
        });
        gcal.querySelectorAll('[data-gcal-edit]').forEach(card => {
          card.addEventListener('click', () => {
            const act = (wk.actions || []).find(x => x.id === card.dataset.gcalEdit);
            if (act) this.openEditWeekActionModal(wk, act);
          });
        });
        gcal.querySelectorAll('[data-gcal-inq]').forEach(card => {
          card.addEventListener('click', () => {
            if (typeof this.openInquiryModal === 'function') this.openInquiryModal(card.dataset.gcalInq);
          });
        });
      }

      if (window._hadronAgendaViewMode === 'charts') {
        this.renderWeeklyAgendaCharts();
      }
    },

    renderWeeklyAgendaCharts() {
      const host = document.getElementById('wkChartsView');
      if (!host) return;
      const { esc } = this.app;
      const weeksRaw = Array.isArray(this.app.state.weekly_activity) ? this.app.state.weekly_activity : [];
      const sorted = weeksRaw
        .map(w => {
          const acts = Array.isArray(w.actions) ? w.actions : [];
          const c = acts.filter(a => a.category === 'Contactación').length;
          const s = acts.filter(a => a.category === 'Seguimientos').length;
          const m = acts.filter(a => a.category === 'Comercialización').length;
          return {
            weekStart: w.weekStart || '',
            label: (w.weekStart || '').slice(5).replace('-', '/'),
            fullLabel: w.weekLabel || w.weekStart || '',
            c, s, m,
            total: c + s + m,
            actions: acts
          };
        })
        .filter(w => w.weekStart)
        .sort((a, b) => a.weekStart.localeCompare(b.weekStart));

      const recent = sorted.slice(-10);
      const totalC = sorted.reduce((acc, w) => acc + w.c, 0);
      const totalS = sorted.reduce((acc, w) => acc + w.s, 0);
      const totalM = sorted.reduce((acc, w) => acc + w.m, 0);
      const grandTotal = totalC + totalS + totalM;
      const avgPerWeek = sorted.length ? (grandTotal / sorted.length).toFixed(1) : '0.0';
      const peakWeek = sorted.reduce((best, w) => (!best || w.total > best.total ? w : best), null);

      const byType = {};
      sorted.forEach(w => {
        w.actions.forEach(a => {
          const key = `${a.category || 'General'} · ${a.action || 'Acción'}`;
          byType[key] = (byType[key] || 0) + 1;
        });
      });
      const topTypes = Object.entries(byType).sort((a, b) => b[1] - a[1]).slice(0, 8);
      const maxTypeCount = topTypes.length ? topTypes[0][1] : 1;

      const svgW = 680, svgH = 220, padL = 34, padR = 16, padT = 22, padB = 34;
      const plotW = svgW - padL - padR;
      const plotH = svgH - padT - padB;
      const maxVal = Math.max(4, ...recent.map(w => w.total));
      const slotW = recent.length ? plotW / recent.length : plotW;
      const barW = Math.min(44, Math.max(16, slotW * 0.56));

      const gridLines = [0, 0.25, 0.5, 0.75, 1].map(f => {
        const y = padT + plotH * (1 - f);
        const val = Math.round(maxVal * f);
        return `
          <line x1="${padL}" y1="${y.toFixed(1)}" x2="${svgW - padR}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,0.08)" stroke-dasharray="3,3" />
          <text x="${padL - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" fill="#8e8e93" font-size="9.5" font-family="monospace">${val}</text>`;
      }).join('');

      const barsSvg = recent.map((w, i) => {
        const cx = padL + slotW * i + slotW / 2;
        const x = cx - barW / 2;
        const hC = (w.c / maxVal) * plotH;
        const hS = (w.s / maxVal) * plotH;
        const hM = (w.m / maxVal) * plotH;
        const yC = padT + plotH - hC;
        const yS = yC - hS;
        const yM = yS - hM;
        return `
          <g>
            <title>${esc(w.fullLabel)}: ${w.total} acciones (Contactación: ${w.c}, Seguimientos: ${w.s}, Comercialización: ${w.m})</title>
            ${hC > 0 ? `<rect x="${x.toFixed(1)}" y="${yC.toFixed(1)}" width="${barW.toFixed(1)}" height="${hC.toFixed(1)}" rx="3" fill="#64d2ff" />` : ''}
            ${hS > 0 ? `<rect x="${x.toFixed(1)}" y="${yS.toFixed(1)}" width="${barW.toFixed(1)}" height="${hS.toFixed(1)}" rx="3" fill="#bf5af2" />` : ''}
            ${hM > 0 ? `<rect x="${x.toFixed(1)}" y="${yM.toFixed(1)}" width="${barW.toFixed(1)}" height="${hM.toFixed(1)}" rx="3" fill="#30d158" />` : ''}
            ${w.total > 0 ? `<text x="${cx.toFixed(1)}" y="${(yM - 5).toFixed(1)}" text-anchor="middle" fill="#ffffff" font-size="10" font-weight="700" font-family="monospace">${w.total}</text>` : ''}
            <text x="${cx.toFixed(1)}" y="${(svgH - 12).toFixed(1)}" text-anchor="middle" fill="#aeaeb2" font-size="9.5" font-family="monospace">${esc(w.label)}</text>
          </g>`;
      }).join('');

      host.innerHTML = `
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div class="cu-elevated p-3.5">
            <div class="text-[10.5px] uppercase tracking-wider text-[#98989d]">Total Acciones</div>
            <div class="text-2xl font-mono-code font-bold text-white mt-1">${grandTotal}</div>
            <div class="text-[10.5px] text-[#8e8e93] mt-0.5">En ${sorted.length} semana(s) registradas</div>
          </div>
          <div class="cu-elevated p-3.5">
            <div class="text-[10.5px] uppercase tracking-wider text-[#98989d]">Promedio Semanal</div>
            <div class="text-2xl font-mono-code font-bold text-[#64d2ff] mt-1">${avgPerWeek}</div>
            <div class="text-[10.5px] text-[#8e8e93] mt-0.5">Acciones por semana</div>
          </div>
          <div class="cu-elevated p-3.5">
            <div class="text-[10.5px] uppercase tracking-wider text-[#98989d]">Semana Pico</div>
            <div class="text-2xl font-mono-code font-bold text-[#30d158] mt-1">${peakWeek ? peakWeek.total : 0}</div>
            <div class="text-[10.5px] text-[#8e8e93] truncate mt-0.5">${peakWeek ? esc(peakWeek.fullLabel) : 'Sin datos'}</div>
          </div>
          <div class="cu-elevated p-3.5 space-y-1">
            <div class="text-[10.5px] uppercase tracking-wider text-[#98989d]">Por Categoría</div>
            <div class="flex items-center justify-between text-xs"><span class="text-[#64d2ff]">Contactación</span><span class="font-mono-code font-bold text-white">${totalC}</span></div>
            <div class="flex items-center justify-between text-xs"><span class="text-[#bf5af2]">Seguimientos</span><span class="font-mono-code font-bold text-white">${totalS}</span></div>
            <div class="flex items-center justify-between text-xs"><span class="text-[#30d158]">Comercialización</span><span class="font-mono-code font-bold text-white">${totalM}</span></div>
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div class="lg:col-span-7 cu-elevated p-4 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="text-xs font-bold uppercase tracking-wider text-white">Evolución Semanal (Últimas ${recent.length || 0} semanas)</h3>
              <div class="flex items-center gap-3 text-[10.5px]">
                <span class="inline-flex items-center gap-1 text-[#64d2ff]"><span class="w-2 h-2 rounded-full bg-[#64d2ff]"></span>Contactación</span>
                <span class="inline-flex items-center gap-1 text-[#bf5af2]"><span class="w-2 h-2 rounded-full bg-[#bf5af2]"></span>Seguimientos</span>
                <span class="inline-flex items-center gap-1 text-[#30d158]"><span class="w-2 h-2 rounded-full bg-[#30d158]"></span>Comercialización</span>
              </div>
            </div>
            ${recent.length ? `
              <div class="w-full overflow-x-auto">
                <svg viewBox="0 0 ${svgW} ${svgH}" preserveAspectRatio="xMidYMid meet" class="w-full h-auto max-h-60">
                  ${gridLines}
                  ${barsSvg}
                </svg>
              </div>` : '<p class="text-xs text-[#98989d] text-center py-10">Registrá acciones en tu agenda semanal para ver la evolución en gráficos.</p>'}
          </div>

          <div class="lg:col-span-5 cu-elevated p-4 space-y-3">
            <h3 class="text-xs font-bold uppercase tracking-wider text-white">Acciones Más Realizadas</h3>
            ${topTypes.length ? `
              <div class="space-y-2.5">
                ${topTypes.map(([lbl, cnt]) => {
                  const pct = grandTotal > 0 ? Math.round((cnt / grandTotal) * 100) : 0;
                  const barPct = Math.max(6, Math.round((cnt / maxTypeCount) * 100));
                  const barCol = lbl.startsWith('Contactación') ? '#64d2ff' : (lbl.startsWith('Seguimientos') ? '#bf5af2' : '#30d158');
                  return `
                    <div class="space-y-1">
                      <div class="flex items-center justify-between text-[11px] gap-2">
                        <span class="text-[#e5e5ea] truncate">${esc(lbl)}</span>
                        <span class="font-mono-code text-white font-semibold shrink-0">${cnt} <span class="text-[#8e8e93]">(${pct}%)</span></span>
                      </div>
                      <div class="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                        <div class="h-full rounded-full transition-all" style="width:${barPct}%;background:${barCol};"></div>
                      </div>
                    </div>`;
                }).join('')}
              </div>` : '<p class="text-xs text-[#98989d] text-center py-10">Todavía no hay acciones registradas.</p>'}
          </div>
        </div>
      `;
    },

    openEditWeekActionModal(wk, act) {
      const modal = document.getElementById('editWeekActionModal');
      const form = document.getElementById('formEditWeekAction');
      const catEl = document.getElementById('edWkCategory');
      const actEl = document.getElementById('edWkActionType');
      const dateEl = document.getElementById('edWkDate');
      const tagEl = document.getElementById('edWkTag');
      const notesEl = document.getElementById('edWkNotes');
      if (!modal || !form || !catEl || !actEl) return;

      const populateTypes = (cat, selectedVal) => {
        const opts = (typeof WEEKLY_ACTIONS !== 'undefined' && WEEKLY_ACTIONS[cat]) ? WEEKLY_ACTIONS[cat] : [selectedVal || 'Acción'];
        actEl.innerHTML = opts.map(o => `<option value="${this.app.esc(o)}">${this.app.esc(o)}</option>`).join('');
        if (selectedVal && !opts.includes(selectedVal)) {
          actEl.innerHTML += `<option value="${this.app.esc(selectedVal)}">${this.app.esc(selectedVal)}</option>`;
        }
        if (selectedVal) actEl.value = selectedVal;
      };

      catEl.value = act.category || 'Contactación';
      populateTypes(catEl.value, act.action);
      if (dateEl) dateEl.value = act.date || wk.weekStart || '';
      if (tagEl) tagEl.value = act.tag || '';
      if (notesEl) notesEl.value = act.notes || '';

      this._editingWkCtx = { wk, act };

      if (!this._editWkBound) {
        this._editWkBound = true;
        const closeEd = () => {
          modal.classList.add('hidden');
          modal.classList.remove('flex');
          this._editingWkCtx = null;
        };
        catEl.addEventListener('change', () => populateTypes(catEl.value, ''));
        document.getElementById('btnCloseEditWeekAction')?.addEventListener('click', closeEd);
        document.getElementById('btnCancelEditWeekAction')?.addEventListener('click', closeEd);
        modal.addEventListener('mousedown', (e) => { if (e.target === modal) closeEd(); });
        document.getElementById('btnDeleteEditWeekAction')?.addEventListener('click', () => {
          const ctx = this._editingWkCtx;
          if (!ctx) return;
          ctx.wk.actions = (ctx.wk.actions || []).filter(x => x.id !== ctx.act.id);
          this.app.markDirty();
          this.renderWeeklyAgenda();
          this.renderRightRail();
          if (window.HadronV6 && window.HadronV6.renderCalendar) window.HadronV6.renderCalendar();
          closeEd();
          this.app.toast('Acción eliminada.', 'info');
        });
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const ctx = this._editingWkCtx;
          if (!ctx) return;
          ctx.act.category = catEl.value;
          ctx.act.action = actEl.value;
          ctx.act.date = dateEl?.value || ctx.act.date;
          ctx.act.tag = (tagEl?.value || '').trim();
          ctx.act.notes = (notesEl?.value || '').trim();
          this.app.markDirty();
          this.renderWeeklyAgenda();
          this.renderRightRail();
          if (window.HadronV6 && window.HadronV6.renderCalendar) window.HadronV6.renderCalendar();
          closeEd();
          this.app.toast('Acción actualizada.', 'success');
        });
      }

      modal.classList.remove('hidden');
      modal.classList.add('flex');
    },

    bindMultiPropClients() {
      document.getElementById('btnAddClientPropChip')?.addEventListener('click', () => {
        const code = document.getElementById('clAddPropSelect')?.value;
        if (code && !this.pendingClientProps.includes(code)) { this.pendingClientProps.push(code); this.renderPendingClientChips(); }
      });
    },

    renderPendingClientChips() {
      const el = document.getElementById('clPendingChips');
      if (!el) return;
      el.innerHTML = this.pendingClientProps.map(c => `
        <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0a84ff]/20 text-[#64d2ff] font-mono-code text-[11px]">
          ${this.app.esc(c)} <button type="button" data-rm-cp="${this.app.esc(c)}" class="text-white/70 hover:text-white">×</button>
        </span>`).join('');
      el.querySelectorAll('[data-rm-cp]').forEach(b => b.addEventListener('click', () => {
        this.pendingClientProps = this.pendingClientProps.filter(x => x !== b.dataset.rmCp);
        this.renderPendingClientChips();
      }));
    },

    bindSoldSubtabs() {
      document.querySelectorAll('.sold-subtab-btn').forEach(b => b.addEventListener('click', () => {
        this.activeSoldSubtab = b.dataset.soldSubtab;
        document.querySelectorAll('.sold-subtab-btn').forEach(x => x.classList.toggle('active', x.dataset.soldSubtab === this.activeSoldSubtab));
        document.getElementById('soldPanelLista')?.classList.toggle('hidden', this.activeSoldSubtab !== 'lista');
        document.getElementById('soldPanelAnalisis')?.classList.toggle('hidden', this.activeSoldSubtab !== 'analisis');
        if (this.activeSoldSubtab === 'analisis') this.renderSalesAnalytics();
      }));
      document.getElementById('soldYearFilter')?.addEventListener('change', () => {
        this.app.renderCrm();
        if (this.activeSoldSubtab === 'analisis') this.renderSalesAnalytics();
      });
    },

    isAlreadySold(code) {
      const norm = String(code || '').trim().toUpperCase();
      if (!norm) return false;
      return (this.app.state.sold_records || []).some(s => String(s.code || '').trim().toUpperCase() === norm);
    },

    syncPropertyToSold(prop) {
      if (!prop || !prop.code) return;
      if (this.isAlreadySold(prop.code)) {
        this.app.toast(`${prop.code} ya figura en Vendido Acumulado (no se duplica).`, 'info');
        return;
      }
      const eff = resolveEffectivePrice(prop);
      const rate = Number(this.dollarInfo.avg) || 1600;
      const amtUsd = eff.usd > 0 ? eff.usd : (eff.ars > 0 ? Math.round(eff.ars / rate) : 0);
      const amtArs = eff.ars > 0 ? eff.ars : (eff.usd > 0 ? Math.round(eff.usd * rate) : 0);
      const pct = 3;
      this.app.state.sold_records = this.app.state.sold_records || [];
      this.app.state.sold_records.unshift({
        id: 'sd_' + Date.now(),
        code: prop.code,
        address: prop.address || '',
        propertyType: prop.propertyType || 'Casa',
        operationType: prop.operationType || 'Venta',
        year: new Date().getFullYear(),
        month: new Date().getMonth() + 1,
        currency: eff.usd > 0 ? 'USD' : 'ARS',
        amountUsd: amtUsd,
        amountArs: amtArs,
        finalAmount: eff.usd > 0 ? amtUsd : amtArs,
        listedAmount: Number(prop.tracking?.publishedPrice) || (eff.usd > 0 ? amtUsd : amtArs),
        daysOnMarket: this.app.computeMetrics(prop).totalDays || 0,
        commissionPct: pct,
        commissionAmount: ((eff.usd > 0 ? amtUsd : amtArs) * pct) / 100,
        notes: 'Registrada desde cambio de estatus a Vendida.'
      });
      this.app.toast(`${prop.code} agregada a Vendido Acumulado.`, 'success');
    },

    renderSalesAnalytics() {
      if (!window.Chart) return;
      const yrSel = document.getElementById('soldYearFilter')?.value || 'ALL';
      const rows = (this.app.state.sold_records || []).filter(s => yrSel === 'ALL' || String(s.year) === yrSel);
      const rate = Number(this.dollarInfo.avg) || 1600;
      const axisColor = '#98989d', gridColor = 'rgba(255,255,255,0.08)';
      const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
      const mComm = new Array(12).fill(0);
      rows.forEach(s => {
        const mi = Math.max(0, Math.min(11, (Number(s.month) || (new Date().getMonth() + 1)) - 1));
        const pct = Number(s.commissionPct) || 0;
        const cUsd = (Number(s.amountUsd) || (s.currency !== 'ARS' ? Number(s.finalAmount) || 0 : 0)) * pct / 100;
        const cArs = (Number(s.amountArs) || (s.currency === 'ARS' ? Number(s.finalAmount) || 0 : 0)) * pct / 100;
        mComm[mi] += Math.round(cUsd > 0 ? cUsd : (cArs / rate));
      });
      if (this.charts.month) this.charts.month.destroy();
      this.charts.month = new window.Chart(document.getElementById('chartSalesMonthly'), {
        type: 'bar',
        data: { labels: months, datasets: [{ label: 'Comisiones (eq. USD)', data: mComm, backgroundColor: '#30d158', borderRadius: 4 }] },
        options: { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { labels: { color: '#d1d1d6' } } }, scales: { x: { ticks: { color: axisColor }, grid: { color: gridColor } }, y: { beginAtZero: true, ticks: { color: axisColor }, grid: { color: gridColor } } } }
      });

      const typeMap = {};
      rows.forEach(s => { const k = s.propertyType || 'Casa'; typeMap[k] = (typeMap[k] || 0) + 1; });
      if (this.charts.type) this.charts.type.destroy();
      this.charts.type = new window.Chart(document.getElementById('chartSalesByType'), {
        type: 'bar',
        data: { labels: Object.keys(typeMap).length ? Object.keys(typeMap) : ['Sin datos'], datasets: [{ label: 'Operaciones', data: Object.keys(typeMap).length ? Object.values(typeMap) : [0], backgroundColor: '#0a84ff', borderRadius: 4 }] },
        options: { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { color: axisColor }, grid: { color: gridColor } }, y: { beginAtZero: true, ticks: { precision: 0, color: axisColor }, grid: { color: gridColor } } } }
      });

      const ratios = rows.map(s => {
        const lst = Number(s.listedAmount) || Number(s.finalAmount) || 1;
        return Math.round(((Number(s.finalAmount) || 0) / lst) * 100);
      });
      const avgRatio = ratios.length ? (ratios.reduce((a, b) => a + b, 0) / ratios.length).toFixed(1) : '100.0';
      const avgDom = rows.length ? Math.round(rows.reduce((a, b) => a + (Number(b.daysOnMarket) || 0), 0) / rows.length) : 0;
      const elR = document.getElementById('kpiAvgSaleRatio'); if (elR) elR.textContent = `${avgRatio}%`;
      const elD = document.getElementById('kpiAvgDom'); if (elD) elD.textContent = `${avgDom} días`;

      const RT = (window.HADRON_CONSTANTS && window.HADRON_CONSTANTS.RATIO_THRESHOLDS) || { AT_OR_ABOVE_LIST: 100, STRONG_NEGOTIATION: 90 };
      const ratioColors = rows.map((_, i) => {
        const rv = ratios[i] || 0;
        if (rv >= RT.AT_OR_ABOVE_LIST) return '#30d158';
        if (rv >= RT.STRONG_NEGOTIATION) return '#bf5af2';
        return '#ff9f0a';
      });
      if (this.charts.ratio) this.charts.ratio.destroy();
      const ratioCanvas = document.getElementById('chartSalesRatio');
      if (ratioCanvas && ratioCanvas.parentElement) {
        let cap = ratioCanvas.parentElement.parentElement?.querySelector('.hadron-ratio-caption');
        if (!cap && ratioCanvas.parentElement.parentElement) {
          cap = document.createElement('div');
          cap.className = 'hadron-ratio-caption text-[10px] text-[#98989d] mb-1.5';
          cap.textContent = 'Fórmula: (Precio Cierre ÷ Precio Publicado) × 100 · 100% = vendido al valor de lista · <100% = descuento negociado.';
          ratioCanvas.parentElement.parentElement.insertBefore(cap, ratioCanvas.parentElement);
        }
      }
      this.charts.ratio = new window.Chart(ratioCanvas, {
        type: 'bar',
        data: {
          labels: rows.length ? rows.map(r => r.code || String(r.address || '').slice(0, 14)) : ['Sin datos'],
          datasets: [{
            label: 'Cierre / Publicado (%)',
            data: rows.length ? ratios : [0],
            backgroundColor: rows.length ? ratioColors : ['#bf5af2'],
            borderRadius: 4
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                title: (items) => {
                  const idx = items?.[0]?.dataIndex ?? 0;
                  const row = rows[idx];
                  if (!row) return 'Sin operaciones';
                  return `${row.code ? row.code + ' · ' : ''}${row.address || 'Operación'}`;
                },
                label: (ctx) => {
                  const row = rows[ctx.dataIndex];
                  if (!row) return 'Sin datos';
                  const pub = Number(row.listedAmount) || Number(row.finalAmount) || 0;
                  const fin = Number(row.finalAmount) || 0;
                  const pct = ratios[ctx.dataIndex] || 0;
                  const diff = pub > 0 ? (((fin - pub) / pub) * 100).toFixed(1) : '0.0';
                  const sign = Number(diff) > 0 ? '+' : '';
                  return [
                    `Ratio cierre/lista: ${pct}% (brecha ${sign}${diff}%)`,
                    `Publicado: U$D ${Math.round(pub).toLocaleString('es-AR')}`,
                    `Cierre real: U$D ${Math.round(fin).toLocaleString('es-AR')}`
                  ];
                }
              }
            }
          },
          scales: {
            x: { ticks: { color: axisColor }, grid: { color: gridColor } },
            y: { beginAtZero: true, max: 120, ticks: { color: axisColor, callback: v => v + '%' }, grid: { color: gridColor } }
          }
        }
      });
    }
  };
})();
