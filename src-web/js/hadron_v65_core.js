/**
 * static/js/hadron_v65_core.js
 * Módulo de Rendimiento & UX v0.6.5 para HADRON:
 * - Bus reactivo síncrono (syncEverything): alta/edición actualiza selectores, buscadores y calendario al instante
 * - Proyecto de Negocios: 2 pantallas rotativas cada 60s con animación de barrido izquierda -> derecha
 * - Tareas editables al hacer clic (desde Calendario, Cronología o Panel Tareas)
 * - Cronología: eventos pasados difuminados + auto-scroll al día de hoy al abrir Calendario
 * - Calendario ampliado con desplazamiento horizontal suave (marquee) en textos largos
 * - Clientes clickeables/editables en modal flotante + propiedades flexibles (buscar o texto libre)
 * - Consultas flexibles + listado de coincidencias clickeables con botón excluir (excludedMatches[])
 * - Base de Datos enriquecida con columnas ordenables (▲/▼) y filas clickeables
 * - Agenda Semanal: ECM en Comercialización + Selector de Mes y botones dinámicos de Semanas del mes
 * - Modal de Confirmación de Restauración de Backup (reportando si hubo errores o 0 errores)
 */
(function () {
  'use strict';

  function todayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function getWeeksOfMonth(year, monthIdx) {
    // Returns array of { num, weekStart, weekEnd, label, shortLabel } covering every Mon-Sun week intersecting the month
    const first = new Date(year, monthIdx, 1, 12, 0, 0);
    const last = new Date(year, monthIdx + 1, 0, 12, 0, 0);
    const cur = new Date(first);
    const dow = cur.getDay();
    cur.setDate(cur.getDate() - (dow === 0 ? 6 : dow - 1)); // Monday of first week

    const weeks = [];
    let num = 1;
    const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const dm = (d) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
    while (cur <= last) {
      const mon = new Date(cur);
      const sun = new Date(cur);
      sun.setDate(mon.getDate() + 6);
      weeks.push({
        num,
        weekStart: iso(mon),
        weekEnd: iso(sun),
        label: `Lun ${dm(mon)} — Dom ${dm(sun)}`,
        shortLabel: `Sem ${num} (${dm(mon)}-${dm(sun)})`
      });
      cur.setDate(cur.getDate() + 7);
      num++;
    }
    return weeks;
  }

  window.HadronV65 = {
    goalsPage: 0, // 0 = Semanales (Contactación/Seguim./Comerc.) | 1 = Anuales (Ventas/Salario)
    goalsTimer: null,
    editingTaskId: null,
    editingClientId: null,
    editClientProps: [],
    dbSort: { col: 'code', dir: 1 },
    agendaYear: new Date().getFullYear(),
    agendaMonth: new Date().getMonth(),
    agendaSelectedWeek: null,

    init(app) {
      this.app = app;
      this.patchActionCatalog();
      this.setupReactiveBus();
      this.setupGoalsCarousel();
      this.setupTaskEditMode();
      this.setupClientEditModal();
      this.setupInquiryMatchesEditor();
      this.setupSortableDatabaseTable();
      this.setupMonthWeekAgendaSelector();
      this.enhanceCalendarAndChronology();
      this.setupBackupRestoreModal();
    },

    // 1. Move ECM from Contactación -> Comercialización
    patchActionCatalog() {
      if (!window.HadronV5 || !window.HadronV5.ACTION_CATALOG) return;
      const cat = window.HadronV5.ACTION_CATALOG;
      cat['Contactación'] = (cat['Contactación'] || []).filter(x => !x.toLowerCase().includes('ecm'));
      if (!cat['Comercialización'].some(x => x.toLowerCase().includes('estudio de mercado'))) {
        cat['Comercialización'].unshift('Estudio de Mercado / Tasación (ECM)');
      }
      // Refresh dropdown immediately
      const catSel = document.getElementById('wkActionCategory');
      if (catSel) catSel.dispatchEvent(new Event('change'));
    },

    // 2. Reactive Bus: guarantees every selector, datalist, rail, and calendar updates synchronously (<5ms)
    setupReactiveBus() {
      const app = this.app;
      const self = this;
      const origMarkDirty = app.markDirty;
      app.syncEverything = function () {
        const { esc } = app;
        const dlC = document.getElementById('dlClients');
        if (dlC) dlC.innerHTML = (app.state.clients || []).map(c => `<option value="${esc(c.name)}">${esc(c.rating || 'B')} · ${esc(c.phone || '')}</option>`).join('');
        const dlP = document.getElementById('dlProperties');
        if (dlP) dlP.innerHTML = (app.state.properties || []).map(p => `<option value="${esc(p.code)}">${esc(p.address)}</option>`).join('');
        const dlAvail = document.getElementById('dlAvailableForSale');
        if (dlAvail) {
          const soldCodes = new Set((app.state.sold_records || []).map(s => String(s.code || '').toUpperCase()));
          dlAvail.innerHTML = (app.state.properties || [])
            .filter(p => !soldCodes.has(String(p.code || '').toUpperCase()))
            .map(p => `<option value="${esc(p.code)}">${esc(p.address)}</option>`).join('');
        }
        const scSel = document.getElementById('speechClientSelect');
        if (scSel) {
          const prev = scSel.value;
          scSel.innerHTML = '<option value="">(Sin cliente)</option>' + (app.state.clients || []).map(c => `<option value="${esc(c.id)}" ${c.id === prev ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
        }
        if (window.HadronV5) {
          window.HadronV5.renderRightRail();
          if (app.state.mainTab === 'crm') self.renderWeeklyMonthSelector();
        }
        if (window.HadronV6 && (app.state.mainTab === 'calendario' || app.state.viewMode === 'calendar')) {
          window.HadronV6.renderCalendar();
        }
      };

      app.markDirty = function () {
        origMarkDirty();
        app.syncEverything();
      };
    },

    // 3. Proyecto de Negocios: Resumen Diario Semanal (primera apertura del día con paginación) + Metas legibles
    getUpcomingWeekBriefItems() {
      const now = new Date();
      const pad = n => String(n).padStart(2, '0');
      const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
      const limit = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7);
      const limitStr = `${limit.getFullYear()}-${pad(limit.getMonth() + 1)}-${pad(limit.getDate())}`;

      return (this.app.state.tasks || [])
        .filter(t => !t.done && t.deadline)
        .map(t => ({
          id: t.id,
          title: t.title || 'Sin título',
          kind: t.itemType === 'event' ? 'Evento' : 'Tarea',
          priority: t.priority || 'Media',
          date: String(t.deadline).slice(0, 10),
          time: String(t.deadline).slice(11, 16)
        }))
        .filter(it => it.date >= todayStr && it.date <= limitStr)
        .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
    },

    setupGoalsCarousel() {
      if (!window.HadronV5) return;
      const self = this;
      const origRail = window.HadronV5.renderRightRail.bind(window.HadronV5);

      // Primera apertura del día: activar resumen semanal paginado si todavía no se vio hoy
      this.goalsPage = 0;
      this._dailyBriefChecked = false;

      window.HadronV5.renderRightRail = function () {
        origRail();
        self.renderCarouselGoals();
        if (window.HadronV6) window.HadronV6.renderFilteredTasks();
        self.bindTaskClickToEdit('#railTasksList');
        if (!self._dailyBriefChecked) {
          self._dailyBriefChecked = true;
          setTimeout(() => self.maybeShowDailyUpcoming7DaysModal(), 650);
        }
      };

      clearInterval(this.goalsTimer);
      this.goalsTimer = setInterval(() => {
        const rail = document.getElementById('rightRailColumn');
        if (rail && rail.classList.contains('hidden')) return;
        this.goalsPage = this.goalsPage === 0 ? 1 : 0;
        this.renderCarouselGoals(true);
      }, 60000);
    },

    renderCarouselGoals(animate = false) {
      const goalsBody = document.getElementById('railGoalsBody');
      if (!goalsBody || !window.HadronV5) return;
      const goals = window.HadronV5.getGoals();
      const { esc } = this.app;

      if (!goals) return;

      const wk = window.HadronV5.getCurrentWeekStats();
      const yrSales = window.HadronV5.getAnnualSalesStats(new Date().getFullYear());
      const wkTargetC = Math.max(1, Number(goals?.weeklyContactacion) || 10);
      const wkTargetS = Math.max(1, Number(goals?.weeklySeguimientos) || 6);
      const wkTargetM = Math.max(1, Number(goals?.weeklyComercializacion) || 4);
      const yrTargetSales = Math.max(1, Number(goals?.annualSalesCount) || 12);
      const salaryTarget = Math.max(1, Number(goals?.monthlySalaryTargetUsd) || 2000);

      const bar = (label, cur, target, color, suffix = '') => {
        const pct = Math.min(100, Math.round((cur / target) * 100));
        return `
          <div class="space-y-1.5">
            <div class="flex justify-between items-baseline text-[11.5px] leading-tight">
              <span class="text-white font-semibold tracking-tight">${label}</span>
              <span class="font-mono-code text-[11px] text-[#e5e5ea]">${cur}${suffix} / ${target}${suffix} <strong style="color:${color}">${pct}%</strong></span>
            </div>
            <div class="w-full h-3 bg-black/60 border border-white/10 rounded-full overflow-hidden shadow-inner">
              <div class="h-full rounded-full transition-all duration-700" style="width:${Math.max(pct, cur > 0 ? 4 : 0)}%;background:linear-gradient(90deg, ${color}, ${color}cc);"></div>
            </div>
          </div>`;
      };

      const bigBar = (label, cur, target, color, suffix = '') => {
        const pct = Math.min(100, Math.round((cur / target) * 100));
        const valText = `${cur.toLocaleString('es-AR')}${suffix} / ${target.toLocaleString('es-AR')}${suffix}`;
        return `
          <div class="space-y-1.5 w-full">
            <div class="flex justify-between items-baseline text-xs">
              <span class="text-white font-bold tracking-tight">${label}</span>
              <span class="font-mono-code text-[11.5px] text-[#f2f2f7] font-semibold">${valText}</span>
            </div>
            <div class="relative w-full h-7 bg-black/65 border border-white/15 rounded-xl overflow-hidden shadow-inner flex items-center">
              <div class="h-full rounded-xl transition-all duration-700" style="width:${Math.max(pct, cur > 0 ? 6 : 0)}%;background:linear-gradient(90deg, ${color}, ${color}dd);"></div>
              <span class="absolute inset-0 flex items-center justify-center text-[11.5px] font-mono-code font-bold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">${pct}%</span>
            </div>
          </div>`;
      };

      const slide0 = `
        <div class="flex flex-col justify-center h-full space-y-3 py-1">
          <div class="text-[11px] uppercase tracking-wider text-[#64d2ff] font-bold">Metas Semanales</div>
          ${bar('Contactación', wk.contactacion, wkTargetC, '#0a84ff')}
          ${bar('Seguimientos', wk.seguimientos, wkTargetS, '#7d7aff')}
          ${bar('Comercialización', wk.comercializacion, wkTargetM, '#30d158')}
        </div>`;

      // Slide 1: Ventas Anuales y Salario Promedio — barras anchas, altas y centradas verticalmente ocupando todo el cuadro
      const slide1 = `
        <div class="flex flex-col justify-center items-stretch h-full gap-4 py-1">
          <div class="text-[11px] uppercase tracking-wider text-[#ff9f0a] font-bold">Metas Anuales y Salario</div>
          ${bigBar('Ventas Anuales', yrSales.count, yrTargetSales, '#ff9f0a')}
          ${bigBar('Salario Mensual Prom.', Math.round(yrSales.avgMonthlySalaryUsd), salaryTarget, '#bf5af2', ' USD')}
        </div>`;

      const animCls = animate ? 'cu-sweep-in' : '';
      const activeSlide = this.goalsPage === 1 ? slide1 : slide0;
      goalsBody.innerHTML = `
        <div class="flex flex-col justify-between h-full min-h-[155px]">
          <div class="flex-1 flex flex-col justify-center ${animCls}">${activeSlide}</div>
          <div class="flex items-center justify-center gap-2 pt-2 mt-1">
            <button type="button" data-gpage="0" class="w-5 h-1.5 rounded-full transition-all ${this.goalsPage === 0 ? 'bg-[#0a84ff]' : 'bg-white/20 hover:bg-white/40'}" title="Metas semanales"></button>
            <button type="button" data-gpage="1" class="w-5 h-1.5 rounded-full transition-all ${this.goalsPage === 1 ? 'bg-[#ff9f0a]' : 'bg-white/20 hover:bg-white/40'}" title="Ventas anuales y salario"></button>
          </div>
        </div>`;

      goalsBody.querySelectorAll('[data-gpage]').forEach(b => b.addEventListener('click', () => {
        this.goalsPage = Number(b.dataset.gpage);
        this.renderCarouselGoals(true);
      }));
    },

    // Aviso diario único (primera apertura del día): modal estilo recordatorio de Próximos 7 días
    maybeShowDailyUpcoming7DaysModal() {
      const now = new Date();
      const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      try {
        if (localStorage.getItem('hadron_daily_brief_date') === todayKey) return;
      } catch (_) {}
      const briefItems = this.getUpcomingWeekBriefItems();
      try { localStorage.setItem('hadron_daily_brief_date', todayKey); } catch (_) {}
      if (!briefItems.length) return;

      const modal = document.getElementById('upcoming7DaysModal');
      const list = document.getElementById('upcoming7DaysList');
      const countEl = document.getElementById('upcoming7DaysCount');
      if (!modal || !list) return;

      const { esc } = this.app;
      const prioDot = (p) => p === 'Alta' ? '#ff453a' : (p === 'Media' ? '#ff9f0a' : '#30d158');
      if (countEl) countEl.textContent = String(briefItems.length);
      list.innerHTML = briefItems.map((it) => `
        <button type="button" data-u7-task="${esc(it.id)}" class="w-full text-left px-3 py-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.11] border border-white/10 transition flex items-center justify-between gap-3">
          <div class="min-w-0 flex items-center gap-2.5">
            <span style="width:8px;height:8px;border-radius:999px;background:${prioDot(it.priority)};flex-shrink:0"></span>
            <div class="min-w-0">
              <div class="text-xs font-semibold text-white truncate">${esc(it.title)}</div>
              ${it.priority ? `<div class="text-[10.5px] text-[#98989d]">Prioridad ${esc(it.priority)} · Clic para editar</div>` : ''}
            </div>
          </div>
          <span class="text-[11px] font-mono-code text-[#64d2ff] shrink-0">${esc(it.date)}${it.time ? ' · ' + esc(it.time) : ''}</span>
        </button>
      `).join('');

      const closeModal = () => {
        modal.classList.add('hidden');
        modal.classList.remove('flex');
      };
      list.querySelectorAll('[data-u7-task]').forEach((btn) => {
        btn.addEventListener('click', () => {
          closeModal();
          if (typeof this.openTaskEditor === 'function') this.openTaskEditor(btn.dataset.u7Task);
        });
      });
      document.getElementById('btnCloseUpcoming7Days')?.addEventListener('click', closeModal, { once: true });
      document.getElementById('btnCloseUpcoming7DaysBottom')?.addEventListener('click', closeModal, { once: true });
      modal.addEventListener('mousedown', (e) => { if (e.target === modal) closeModal(); }, { once: true });

      modal.classList.remove('hidden');
      modal.classList.add('flex');
    },

    // 4. Tasks Editable on Click (from Rail, Calendar, or Chronology)
    setupTaskEditMode() {
      const self = this;
      const form = document.getElementById('formNewTaskModal');
      if (!form) return;

      // Clone form to cleanly replace submit handler with create-or-edit logic
      const newForm = form.cloneNode(true);
      form.parentNode.replaceChild(newForm, form);

      const close = () => {
        const m = document.getElementById('newTaskModal');
        m.classList.add('hidden'); m.classList.remove('flex');
        self.editingTaskId = null;
      };
      document.getElementById('btnCloseNewTaskModal')?.addEventListener('click', close);
      document.getElementById('btnCancelNewTaskModal')?.addEventListener('click', close);
      document.getElementById('btnAddTaskProp')?.addEventListener('click', () => {
        const v = document.getElementById('taskPropSelect')?.value;
        if (v && !window.HadronV5.pendingTaskProps.includes(v)) { window.HadronV5.pendingTaskProps.push(v); window.HadronV5.renderTaskLinkChips(); }
      });
      document.getElementById('btnAddTaskClient')?.addEventListener('click', () => {
        const v = document.getElementById('taskClientSelect')?.value;
        if (v && !window.HadronV5.pendingTaskClients.includes(v)) { window.HadronV5.pendingTaskClients.push(v); window.HadronV5.renderTaskLinkChips(); }
      });

      newForm.addEventListener('submit', e => {
        e.preventDefault();
        const title = document.getElementById('mtTitle').value.trim();
        if (!title) return;
        const payload = {
          title,
          details: document.getElementById('mtDetails').value.trim(),
          deadline: document.getElementById('mtDeadline').value || '',
          priority: document.getElementById('mtPriority').value || 'Media',
          linkedProperties: [...(window.HadronV5.pendingTaskProps || [])],
          linkedClients: [...(window.HadronV5.pendingTaskClients || [])]
        };
        if (self.editingTaskId) {
          const item = (self.app.state.tasks || []).find(x => x.id === self.editingTaskId);
          if (item) Object.assign(item, payload);
          self.app.toast('Tarea actualizada.', 'success');
        } else {
          self.app.state.tasks = self.app.state.tasks || [];
          self.app.state.tasks.unshift({ id: 'tsk_' + Date.now(), ...payload, done: false });
          self.app.toast('Tarea creada.', 'success');
        }
        newForm.reset();
        self.app.markDirty();
        close();
      });

      this.openTaskEditor = (taskId) => {
        const item = (self.app.state.tasks || []).find(x => x.id === taskId);
        if (!item) return;
        self.editingTaskId = taskId;
        const pSel = document.getElementById('taskPropSelect');
        if (pSel) pSel.innerHTML = '<option value="">Vincular propiedad...</option>' + (self.app.state.properties || []).map(p => `<option value="${self.app.esc(p.code)}">${self.app.esc(p.address)} (${self.app.esc(p.code)})</option>`).join('');
        const cSel = document.getElementById('taskClientSelect');
        if (cSel) cSel.innerHTML = '<option value="">Vincular cliente...</option>' + (self.app.state.clients || []).map(c => `<option value="${self.app.esc(c.name)}">${self.app.esc(c.name)}</option>`).join('');
        document.getElementById('mtTitle').value = item.title || '';
        document.getElementById('mtDetails').value = item.details || '';
        document.getElementById('mtDeadline').value = item.deadline || '';
        document.getElementById('mtPriority').value = item.priority || 'Media';
        window.HadronV5.pendingTaskProps = [...(item.linkedProperties || [])];
        window.HadronV5.pendingTaskClients = [...(item.linkedClients || [])];
        window.HadronV5.renderTaskLinkChips();
        const hdr = document.querySelector('#newTaskModal h3');
        if (hdr) hdr.textContent = 'Editar Tarea';
        const sub = document.querySelector('#formNewTaskModal button[type="submit"]');
        if (sub) sub.textContent = 'Guardar Cambios';
        const m = document.getElementById('newTaskModal');
        m.classList.remove('hidden'); m.classList.add('flex');
      };

      document.getElementById('btnOpenNewTaskModal')?.addEventListener('click', () => {
        self.editingTaskId = null;
        const hdr = document.querySelector('#newTaskModal h3');
        if (hdr) hdr.textContent = 'Nueva Tarea y Recordatorio';
        const sub = document.querySelector('#formNewTaskModal button[type="submit"]');
        if (sub) sub.textContent = 'Crear Tarea';
      });
    },

    bindTaskClickToEdit(containerSel) {
      const box = document.querySelector(containerSel);
      if (!box) return;
      box.querySelectorAll('[data-task-toggle]').forEach(cb => {
        const card = cb.closest('div.rounded-xl');
        const tid = cb.dataset.taskToggle;
        if (card && !card.dataset.editBound) {
          card.dataset.editBound = '1';
          card.classList.add('cursor-pointer', 'hover:border-[#0a84ff]/40');
          card.addEventListener('click', (ev) => {
            if (ev.target.closest('input, button')) return;
            this.openTaskEditor(tid);
          });
        }
      });
    },

    // 5. Clients Clickable & Editable Modal + Flexible Property Input (search/select OR free text)
    setupClientEditModal() {
      const self = this;
      const close = () => { const m = document.getElementById('clientEditModal'); m?.classList.add('hidden'); m?.classList.remove('flex'); self.editingClientId = null; };
      document.getElementById('btnCloseClientModal')?.addEventListener('click', close);
      document.getElementById('btnCancelClientModal')?.addEventListener('click', close);
      window.bindSafeBackdropClose?.(document.getElementById('clientEditModal'), close);

      // Free-text or existing property chip add in Client Creation
      document.getElementById('btnAddClientPropFree')?.addEventListener('click', () => {
        const inp = document.getElementById('clPropInput');
        const val = (inp?.value || '').trim();
        if (val && !window.HadronV5.pendingClientProps.includes(val)) {
          window.HadronV5.pendingClientProps.push(val);
          window.HadronV5.renderPendingClientChips();
          inp.value = '';
        }
      });

      // Free-text or existing property chip add inside Client Edit Modal
      document.getElementById('btnEdClientAddProp')?.addEventListener('click', () => {
        const inp = document.getElementById('edClPropInput');
        const val = (inp?.value || '').trim();
        if (val && !self.editClientProps.includes(val)) {
          self.editClientProps.push(val);
          self.renderEditClientChips();
          inp.value = '';
        }
      });

      // Conectar múltiples consultas / búsquedas al cliente
      document.getElementById('btnEdClientAddInq')?.addEventListener('click', () => {
        const sel = document.getElementById('edClInqSelect');
        const val = (sel?.value || '').trim();
        if (val && !self.editClientInquiries.includes(val)) {
          self.editClientInquiries.push(val);
          self.renderEditClientInqChips();
          sel.value = '';
        }
      });

      document.getElementById('formEditClient')?.addEventListener('submit', e => {
        e.preventDefault();
        const cl = (self.app.state.clients || []).find(x => x.id === self.editingClientId);
        if (!cl) return close();
        cl.name = document.getElementById('edClName').value.trim();
        cl.rating = document.getElementById('edClRating').value;
        cl.clientType = document.getElementById('edClType').value;
        cl.phone = document.getElementById('edClPhone').value.trim();
        cl.email = document.getElementById('edClEmail').value.trim();
        cl.location = document.getElementById('edClLocation').value.trim();
        cl.profession = document.getElementById('edClProfession').value.trim();
        cl.relationship = document.getElementById('edClRelationship').value.trim();
        cl.notes = document.getElementById('edClNotes').value.trim();
        cl.linkedProperties = [...self.editClientProps];
        cl.linkedProperty = self.editClientProps[0] || '';
        cl.linkedInquiryIds = [...self.editClientInquiries];
        // Sincronizar clientId bidireccionalmente en state.inquiries
        (self.app.state.inquiries || []).forEach(inq => {
          if (self.editClientInquiries.includes(inq.id)) {
            inq.clientId = cl.id;
          } else if (inq.clientId === cl.id) {
            inq.clientId = '';
          }
        });
        self.app.markDirty();
        close();
        self.app.renderAll();
        self.app.toast('Cliente actualizado.', 'success');
      });

      this.openClientEditor = (cid) => {
        const cl = (self.app.state.clients || []).find(x => x.id === cid);
        if (!cl) return;
        self.editingClientId = cid;
        document.getElementById('edClName').value = cl.name || '';
        document.getElementById('edClRating').value = cl.rating || 'B';
        document.getElementById('edClType').value = cl.clientType || 'Vendedor';
        document.getElementById('edClPhone').value = cl.phone || '';
        document.getElementById('edClEmail').value = cl.email || '';
        document.getElementById('edClLocation').value = cl.location || '';
        document.getElementById('edClProfession').value = cl.profession || '';
        document.getElementById('edClRelationship').value = cl.relationship || '';
        document.getElementById('edClNotes').value = cl.notes || '';
        self.editClientProps = Array.isArray(cl.linkedProperties) && cl.linkedProperties.length ? [...cl.linkedProperties] : (cl.linkedProperty ? [cl.linkedProperty] : []);
        // Reunir consultas/búsquedas ya conectadas explícitamente o por clientId
        const linkedSet = new Set(Array.isArray(cl.linkedInquiryIds) ? cl.linkedInquiryIds : []);
        (self.app.state.inquiries || []).forEach(inq => {
          if (inq.clientId === cl.id) linkedSet.add(inq.id);
        });
        self.editClientInquiries = Array.from(linkedSet);
        const inqSel = document.getElementById('edClInqSelect');
        if (inqSel) {
          inqSel.innerHTML = '<option value="">Elegir consulta o búsqueda...</option>' +
            (self.app.state.inquiries || []).map(inq => {
              const rawLbl = `${inq.date || 'S/F'} · ${inq.name || 'Lead'} (${inq.businessType || 'Compra'}${inq.propertyCode ? ' · ' + inq.propertyCode : ''})`;
              const lbl = rawLbl.length > 52 ? rawLbl.slice(0, 51) + '…' : rawLbl;
              return `<option value="${self.app.esc(inq.id)}" title="${self.app.esc(rawLbl)}">${self.app.esc(lbl)}</option>`;
            }).join('');
        }
        self.renderEditClientChips();
        self.renderEditClientInqChips();
        const btnClNote = document.getElementById('btnClientOpenNote');
        if (btnClNote) {
          btnClNote.onclick = () => {
            const mEl = document.getElementById('clientEditModal');
            if (mEl) { mEl.classList.add('hidden'); mEl.classList.remove('flex'); }
            if (window.HadronNotes && window.HadronNotes.openOrCreateEntityNote) {
              window.HadronNotes.openOrCreateEntityNote('client', cl.id);
            }
          };
        }
        const m = document.getElementById('clientEditModal');
        m.classList.remove('hidden'); m.classList.add('flex');
      };
    },

    renderEditClientChips() {
      const box = document.getElementById('edClPropChips');
      if (!box) return;
      box.innerHTML = this.editClientProps.map(c => `
        <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0a84ff]/20 text-[#64d2ff] text-[11px] font-mono-code">
          ${this.app.esc(c)} <button type="button" data-rm-ecp="${this.app.esc(c)}">×</button>
        </span>`).join('');
      box.querySelectorAll('[data-rm-ecp]').forEach(b => b.addEventListener('click', () => {
        this.editClientProps = this.editClientProps.filter(x => x !== b.dataset.rmEcp);
        this.renderEditClientChips();
      }));
    },

    renderEditClientInqChips() {
      const box = document.getElementById('edClInqChips');
      if (!box) return;
      const inqs = this.app.state.inquiries || [];
      box.innerHTML = this.editClientInquiries.map(iid => {
        const inq = inqs.find(x => x.id === iid);
        const rawLbl = inq ? `${inq.date || ''} · ${inq.name || ''} · ${inq.businessType || 'Búsqueda'}${inq.propertyCode ? ' (' + inq.propertyCode + ')' : ''}` : iid;
        const lbl = rawLbl.length > 40 ? rawLbl.slice(0, 39) + '…' : rawLbl;
        return `
          <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#30d158]/20 text-[#30d158] text-[11px] max-w-full overflow-hidden" title="${this.app.esc(rawLbl)}">
            <button type="button" data-jump-inq="${this.app.esc(iid)}" class="hover:underline truncate max-w-[260px]">${this.app.esc(lbl)}</button>
            <button type="button" data-rm-eci="${this.app.esc(iid)}" class="font-bold ml-0.5 shrink-0">×</button>
          </span>`;
      }).join('');
      box.querySelectorAll('[data-rm-eci]').forEach(b => b.addEventListener('click', () => {
        this.editClientInquiries = this.editClientInquiries.filter(x => x !== b.dataset.rmEci);
        this.renderEditClientInqChips();
      }));
      box.querySelectorAll('[data-jump-inq]').forEach(b => b.addEventListener('click', () => {
        if (window.HadronV5) window.HadronV5.openInquiryModal(b.dataset.jumpInq);
      }));
    },

    // 6. Inquiry Matching List inside Inquiry Detail Modal (clickable + exclude button!)
    setupInquiryMatchesEditor() {
      if (!window.HadronV5) return;
      const self = this;
      const origOpen = window.HadronV5.openInquiryModal.bind(window.HadronV5);
      window.HadronV5.openInquiryModal = function (id) {
        origOpen(id);
        self.renderInquiryMatchesBox(id);
      };
    },

    getMatchingPropertiesForInquiry(inq) {
      if (window.HadronContextSearch) {
        return window.HadronContextSearch.matchPropertiesForInquiry(
          inq,
          this.app.state.properties || [],
          p => window.HadronV5.resolveEffectivePrice(p),
          this.app.state.clients || []
        );
      }
      const budget = Number(inq.budget) || 0;
      const excluded = new Set((inq.excludedMatches || []).map(x => String(x).toUpperCase()));
      if (budget <= 0) return [];
      return (this.app.state.properties || []).filter(p => {
        const codeUp = String(p.code || '').toUpperCase();
        if (excluded.has(codeUp)) return false;
        const eff = window.HadronV5.resolveEffectivePrice(p);
        const val = inq.currency === 'ARS' ? eff.ars : eff.usd;
        const active = ((p.tracking && p.tracking.marketStatus) || 'Activa') === 'Activa';
        return active && val > 0 && val <= budget * 1.1;
      });
    },

    renderInquiryMatchesBox(inqId) {
      const box = document.getElementById('edInqMatchesBox');
      if (!box) return;
      const inq = (this.app.state.inquiries || []).find(x => x.id === inqId);
      if (!inq) return;
      const matches = this.getMatchingPropertiesForInquiry(inq);
      const { esc } = this.app;

      box.innerHTML = matches.length ? matches.map(p => `
        <div class="flex items-center justify-between gap-2 p-2 rounded-lg bg-black/35 border border-white/10">
          <button type="button" data-match-jump="${esc(p.code)}" class="text-left min-w-0 flex-1 hover:text-[#64d2ff]">
            <div class="text-xs font-semibold text-white truncate">${esc(p.address)} <span class="font-mono-code text-[#64d2ff]">(${esc(p.code)})</span></div>
            <div class="text-[10px] text-[#98989d]">${esc(p.propertyType || 'Casa')} · ${esc(p.location || '')}${p._matchAffinity ? ` · <span class="text-[#30d158] font-semibold">${p._matchAffinity}% afinidad</span>` : ''}</div>
          </button>
          <button type="button" data-match-excl="${esc(p.code)}" class="cu-btn-danger px-2 py-0.5 text-[10px] shrink-0" title="Descartar esta coincidencia">Quitar ×</button>
        </div>`).join('') : '<p class="text-[11px] text-[#8e8e93]">Sin coincidencias activas dentro del presupuesto.</p>';

      box.querySelectorAll('[data-match-jump]').forEach(b => b.addEventListener('click', () => {
        document.getElementById('inquiryDetailModal')?.classList.add('hidden');
        window.HadronV5.jumpToPropertyByCode(b.dataset.matchJump);
      }));
      box.querySelectorAll('[data-match-excl]').forEach(b => b.addEventListener('click', () => {
        inq.excludedMatches = inq.excludedMatches || [];
        if (!inq.excludedMatches.includes(b.dataset.matchExcl)) inq.excludedMatches.push(b.dataset.matchExcl);
        this.app.markDirty();
        this.renderInquiryMatchesBox(inqId);
        this.app.renderCrm();
        this.app.toast(`Propiedad ${b.dataset.matchExcl} excluida de las coincidencias.`, 'info');
      }));
    },

    // 7. Sortable & Enriched Database Table (more columns, clickable rows, clickable headers)
    setupSortableDatabaseTable() {
      const self = this;
      document.querySelectorAll('[data-sort-col]').forEach(th => {
        th.classList.add('cursor-pointer', 'hover:text-white', 'select-none');
        th.addEventListener('click', () => {
          const col = th.dataset.sortCol;
          if (self.dbSort.col === col) self.dbSort.dir *= -1;
          else { self.dbSort.col = col; self.dbSort.dir = 1; }
          document.querySelectorAll('[data-sort-col] .sort-ind').forEach(s => s.textContent = '');
          const ind = th.querySelector('.sort-ind');
          if (ind) ind.textContent = self.dbSort.dir === 1 ? ' ▲' : ' ▼';
          self.renderEnrichedDatabaseTable();
        });
      });
    },

    renderEnrichedDatabaseTable() {
      const app = this.app;
      const { esc } = app;
      const q = (document.getElementById('tableSearch')?.value || '').trim().toLowerCase();
      const curF = document.getElementById('tableFilterCurrency')?.value || 'ALL';
      const minF = (document.getElementById('tableFilterMin')?.value || '').trim();
      const maxF = (document.getElementById('tableFilterMax')?.value || '').trim();
      const body = document.getElementById('dbTableBody');
      if (!body) return;

      const rows = (app.state.properties || []).filter(p => {
        const eff = window.HadronV5.resolveEffectivePrice(p);
        const minV = minF !== '' ? Number(minF) : null;
        const maxV = maxF !== '' ? Number(maxF) : null;
        if (curF === 'USD' && eff.usd <= 0) return false;
        if (curF === 'ARS' && eff.ars <= 0) return false;
        const activeVal = curF === 'ARS' ? eff.ars : (curF === 'USD' ? eff.usd : (eff.usd > 0 ? eff.usd : eff.ars));
        if (minV !== null && !Number.isNaN(minV) && activeVal < minV) return false;
        if (maxV !== null && !Number.isNaN(maxV) && activeVal > maxV) return false;
        if (!q) return true;
        return `${p.code} ${p.address} ${p.location} ${p.propertyType} ${p.operationType} ${(p.tracking && p.tracking.owner) || ''}`.toLowerCase().includes(q);
      }).map(p => ({ p, m: app.computeMetrics(p), eff: window.HadronV5.resolveEffectivePrice(p) }));

      const { col, dir } = this.dbSort;
      rows.sort((a, b) => {
        const getV = (r) => {
          switch (col) {
            case 'code': return r.p.code || '';
            case 'owner': return (r.p.tracking && r.p.tracking.owner) || '';
            case 'address': return r.p.address || '';
            case 'location': return r.p.location || '';
            case 'type': return `${r.p.propertyType || ''} ${r.p.operationType || ''}`;
            case 'usd': return r.eff.usd;
            case 'ars': return r.eff.ars;
            case 'exp': return r.eff.separateExpenses;
            case 'mpStatus': return r.p.mpStatus || '';
            case 'marketStatus': return (r.p.tracking && r.p.tracking.marketStatus) || 'Activa';
            case 'days': return r.m.totalDays;
            case 'visits': return r.m.totalVisits;
            case 'inq': return r.m.totalInq;
            case 'showings': return r.m.totalShowings;
            case 'photos': return (r.p.photos || []).filter(x => x.included).length;
            default: return r.p.code || '';
          }
        };
        const va = getV(a), vb = getV(b);
        if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
        return String(va).localeCompare(String(vb), 'es', { numeric: true }) * dir;
      });

      window._hadronSelectedPropIds = window._hadronSelectedPropIds || new Set();
      const rowEls = [];
      const isSelectionModeActive = () => Boolean(window._hadronPropSelectionMode || window._hadronSelectedPropIds.size > 0);
      const syncSelectionUi = () => {
        const n = window._hadronSelectedPropIds.size;
        const active = isSelectionModeActive();
        document.getElementById('propBulkBar')?.classList.toggle('hidden', !active);
        const cnt = document.getElementById('propBulkCount');
        if (cnt) cnt.textContent = `${n} seleccionada(s)`;
        const toggleBtn = document.getElementById('btnTogglePropSelectionMode');
        if (toggleBtn) {
          toggleBtn.classList.toggle('bg-[#0a84ff]', active);
          toggleBtn.classList.toggle('text-white', active);
          const lbl = toggleBtn.querySelector('span');
          if (lbl) lbl.textContent = active ? 'Salir de selección' : 'Seleccionar';
        }
        const chkAll = document.getElementById('chkSelectAllProps');
        if (chkAll) {
          chkAll.checked = rows.length > 0 && rows.every(r => window._hadronSelectedPropIds.has(r.p.id));
        }
        rowEls.forEach(({ tr, cb, id }) => {
          const sel = window._hadronSelectedPropIds.has(id);
          if (cb) cb.checked = sel;
          tr.classList.toggle('bg-[#0a84ff]/15', sel);
          tr.classList.toggle('select-none', active);
        });
      };
      window._hadronSyncPropSelectionUi = syncSelectionUi;

      const applyRowSelection = (idx, targetChecked, shiftKey) => {
        if (shiftKey && typeof window._hadronPropLastSelIdx === 'number' && window._hadronPropLastSelIdx >= 0 && window._hadronPropLastSelIdx < rows.length) {
          if (window.getSelection) {
            try { window.getSelection().removeAllRanges(); } catch (_) {}
          }
          const lo = Math.min(window._hadronPropLastSelIdx, idx);
          const hi = Math.max(window._hadronPropLastSelIdx, idx);
          for (let i = lo; i <= hi; i++) {
            const rid = rows[i].p.id;
            if (targetChecked) window._hadronSelectedPropIds.add(rid);
            else window._hadronSelectedPropIds.delete(rid);
          }
        } else {
          const rid = rows[idx].p.id;
          if (targetChecked) window._hadronSelectedPropIds.add(rid);
          else window._hadronSelectedPropIds.delete(rid);
        }
        window._hadronPropLastSelIdx = idx;
        syncSelectionUi();
      };

      const frag = document.createDocumentFragment();
      rows.forEach(({ p, m, eff }, idx) => {
        const tr = document.createElement('tr');
        const isChecked = window._hadronSelectedPropIds.has(p.id);
        tr.className = `hover:bg-white/10 cursor-pointer transition-colors ${isChecked ? 'bg-[#0a84ff]/15' : ''}`;
        const originLbl = window.HadronResolvePropertyOrigin ? window.HadronResolvePropertyOrigin(p) : (p.propertyOrigin || 'Vendedor directo');
        const originCls = originLbl === 'Inmobiliaria propia' ? 'bg-[#30d158]/20 text-[#30d158]' : (originLbl === 'Red de corredores' ? 'bg-[#0a84ff]/20 text-[#64d2ff]' : 'bg-[#ff9f0a]/20 text-[#ff9f0a]');
        const originShort = originLbl === 'Inmobiliaria propia' ? 'Propia' : (originLbl === 'Red de corredores' ? 'Red' : 'Directo');
        tr.innerHTML = `
          <td class="py-2.5 px-2 text-center"><input type="checkbox" data-prop-sel="${esc(p.id)}" class="accent-[#0a84ff] cursor-pointer" ${isChecked ? 'checked' : ''} /></td>
          <td class="py-2.5 px-2.5 font-mono-code font-bold text-[#64d2ff] whitespace-nowrap"><div>${esc(p.code)}</div><span class="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-sans font-semibold ${originCls}">${originShort}</span></td>
          <td class="py-2.5 px-2.5 text-[#d1d1d6] whitespace-nowrap">${esc((p.tracking && p.tracking.owner) || '—')}</td>
          <td class="py-2.5 px-2.5 font-semibold text-white">${esc(p.address)}</td>
          <td class="py-2.5 px-2.5 text-[#98989d]">${esc(p.location || '—')}</td>
          <td class="py-2.5 px-2.5 text-[#d1d1d6] whitespace-nowrap">${esc(p.propertyType || 'Casa')} · <span class="text-[#98989d]">${esc(p.operationType || 'Venta')}</span></td>
          <td class="py-2.5 px-2.5 text-right font-mono-code text-[#30d158] font-semibold whitespace-nowrap">${eff.usd > 0 ? 'U$D ' + eff.usd.toLocaleString('es-AR') : '—'}</td>
          <td class="py-2.5 px-2.5 text-right font-mono-code text-[#64d2ff] font-semibold whitespace-nowrap">${eff.ars > 0 ? '$ ' + eff.ars.toLocaleString('es-AR') : '—'}</td>
          <td class="py-2.5 px-2.5 text-right font-mono-code text-[#ff9f0a] whitespace-nowrap">${eff.separateExpenses > 0 ? (eff.expCur === 'USD' ? 'U$D ' : '$ ') + eff.separateExpenses.toLocaleString('es-AR') : '—'}</td>
          <td class="py-2.5 px-2.5"><select data-tbl-mp="${esc(p.id)}" class="cu-input px-1.5 py-0.5 text-[11px]"><option value="Pendiente" ${p.mpStatus==='Pendiente'?'selected':''}>Pendiente</option><option value="Publicado" ${p.mpStatus==='Publicado'?'selected':''}>Publicado</option><option value="Pausado" ${p.mpStatus==='Pausado'?'selected':''}>Pausado</option><option value="Vendido" ${p.mpStatus==='Vendido'?'selected':''}>Vendido</option></select></td>
          <td class="py-2.5 px-2.5 text-[#d1d1d6]">${esc((p.tracking && p.tracking.marketStatus) || 'Activa')}</td>
          <td class="py-2.5 px-2.5 text-right font-mono-code">${m.totalDays}</td>
          <td class="py-2.5 px-2.5 text-right font-mono-code">${m.totalVisits}</td>
          <td class="py-2.5 px-2.5 text-right font-mono-code font-semibold text-[#30d158]">${m.totalInq}</td>
          <td class="py-2.5 px-2.5 text-right font-mono-code">${m.totalShowings}</td>
          <td class="py-2.5 px-2.5 text-center font-mono-code">${(p.photos || []).filter(x => x.included).length}</td>`;
        const cb = tr.querySelector('[data-prop-sel]');
        rowEls.push({ tr, cb, id: p.id });
        if (cb) {
          cb.addEventListener('click', (ev) => {
            ev.stopPropagation();
            applyRowSelection(idx, cb.checked, ev.shiftKey);
          });
        }
        tr.addEventListener('click', (ev) => {
          if (ev.target && ev.target.closest && ev.target.closest('input, select, button, a')) return;
          // En modo selección (o Shift+Clic), hacer clic en cualquier parte de la fila selecciona sin salir de la tabla
          if (isSelectionModeActive() || ev.shiftKey) {
            ev.preventDefault();
            const nextChecked = !window._hadronSelectedPropIds.has(p.id);
            applyRowSelection(idx, nextChecked, ev.shiftKey);
            return;
          }
          if (window.HadronPropTabs) {
            window.HadronPropTabs.open(p.id, { switchToSplit: true });
          } else {
            app.state.selectedId = p.id;
            app.state.viewMode = 'split';
            app.renderAll();
          }
        });
        tr.querySelector('[data-tbl-mp]')?.addEventListener('change', e => {
          p.mpStatus = e.target.value;
          app.markDirty();
          app.renderAll();
        });
        frag.appendChild(tr);
      });
      body.innerHTML = '';
      body.appendChild(frag);
      syncSelectionUi();
    },

    // 8. Agenda Semanal: Month selector + Dynamic Week Buttons (replaces date input)
    setupMonthWeekAgendaSelector() {
      const mSel = document.getElementById('wkMonthSelect');
      const ySel = document.getElementById('wkYearSelect');
      if (!mSel || !ySel) return;
      mSel.value = String(this.agendaMonth);
      ySel.value = String(this.agendaYear);
      const onChange = () => {
        this.agendaMonth = Number(mSel.value);
        this.agendaYear = Number(ySel.value);
        this.agendaSelectedWeek = null;
        this.renderWeeklyMonthSelector();
      };
      mSel.addEventListener('change', onChange);
      ySel.addEventListener('change', onChange);
      this.renderWeeklyMonthSelector();
    },

    renderWeeklyMonthSelector() {
      const box = document.getElementById('wkWeekButtons');
      const hiddenDate = document.getElementById('wkCalendarPick');
      const lbl = document.getElementById('wkComputedLabel');
      if (!box) return;
      const weeks = getWeeksOfMonth(this.agendaYear, this.agendaMonth);
      const today = todayIso();
      if (!this.agendaSelectedWeek) {
        const curW = weeks.find(w => today >= w.weekStart && today <= w.weekEnd) || weeks[0];
        this.agendaSelectedWeek = curW.weekStart;
      }
      const activeW = weeks.find(w => w.weekStart === this.agendaSelectedWeek) || weeks[0];
      if (hiddenDate) hiddenDate.value = activeW.weekStart;
      if (lbl) lbl.textContent = activeW.label;

      box.innerHTML = weeks.map(w => `
        <button type="button" data-wk-btn="${w.weekStart}" class="px-2.5 py-1.5 rounded-lg text-[11px] font-mono-code font-semibold transition-all ${w.weekStart === activeW.weekStart ? 'bg-[#0a84ff] text-white shadow-md shadow-blue-500/20' : 'bg-[#2c2c2e] text-[#aeaeb2] hover:bg-[#3a3a3c] hover:text-white'}">
          ${w.shortLabel}
        </button>`).join('');

      box.querySelectorAll('[data-wk-btn]').forEach(b => b.addEventListener('click', () => {
        const clickedStart = b.dataset.wkBtn;
        const alreadyActive = clickedStart === this.agendaSelectedWeek;
        this.agendaSelectedWeek = clickedStart;
        this.renderWeeklyMonthSelector();
        if (window.HadronV5) window.HadronV5.renderWeeklyAgenda();
        if (alreadyActive && typeof window.HadronOpenWeekActionModal === 'function') {
          const wObj = weeks.find(w => w.weekStart === clickedStart);
          window.HadronOpenWeekActionModal(clickedStart, wObj ? wObj.label : clickedStart);
        }
      }));
      if (window.HadronV5) window.HadronV5.renderWeeklyAgenda();
    },

    // 9. Bigger Calendar with Smooth Marquee + Dimmed Past Chronology + Auto-Scroll to Today + Editable Tasks
    enhanceCalendarAndChronology() {
      if (!window.HadronV6) return;
      const self = this;

      window.HadronV6.renderCalendar = function () {
        const grid = document.getElementById('calendarGridBody');
        const titleEl = document.getElementById('calendarMonthTitle');
        const chronoEl = document.getElementById('calendarChronoList');
        if (!grid || !titleEl || !chronoEl) return;

        const { esc } = self.app;
        const monthNames = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
        titleEl.textContent = `${monthNames[this.calMonth]} ${this.calYear}`;

        const firstDay = new Date(this.calYear, this.calMonth, 1);
        const startOffset = (firstDay.getDay() + 6) % 7;
        const daysInMonth = new Date(this.calYear, this.calMonth + 1, 0).getDate();
        const today = todayIso();

        const eventsByDay = {};
        const addEv = (iso, ev) => { if (!iso) return; eventsByDay[iso] = eventsByDay[iso] || []; eventsByDay[iso].push(ev); };

        (self.app.state.tasks || []).forEach(t => {
          const d = String(t.deadline || '').slice(0, 10);
          if (d) addEv(d, { kind: 'task', id: t.id, priority: t.priority || 'Media', done: t.done, title: t.title, time: String(t.deadline).slice(11, 16), props: t.linkedProperties || [] });
        });
        (self.app.state.inquiries || []).forEach(inq => {
          const d = String(inq.date || '').slice(0, 10);
          if (d) addEv(d, { kind: 'inquiry', title: `Consulta · ${inq.name} (${inq.channel})`, propCode: inq.propertyCode || '' });
        });
        (self.app.state.weekly_activity || []).forEach(wk => {
          (wk.actions || []).forEach(a => {
            const d = String(a.date || wk.weekStart || '').slice(0, 10);
            if (d) addEv(d, { kind: 'agenda', title: `${a.category}: ${a.action}`, tag: a.tag || '' });
          });
        });
        (self.app.state.properties || []).forEach(p => {
          const t = p.tracking || {};
          if (t.startDate) addEv(String(t.startDate).slice(0, 10), { kind: 'prop', title: `Inicio: ${p.address}`, propCode: p.code });
          if (t.endDate) addEv(String(t.endDate).slice(0, 10), { kind: 'prop', title: `Fin: ${p.address}`, propCode: p.code });
        });

        const cells = [];
        for (let i = 0; i < startOffset; i++) cells.push('<div class="min-h-[118px] rounded-xl bg-black/20 border border-white/5"></div>');

        const prioBadge = (p) => p === 'Alta' ? 'bg-[#ff453a]/25 text-[#ff6961]' : (p === 'Media' ? 'bg-[#ff9f0a]/25 text-[#ff9f0a]' : 'bg-[#30d158]/20 text-[#30d158]');

        for (let day = 1; day <= daysInMonth; day++) {
          const iso = `${this.calYear}-${String(this.calMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          const evs = eventsByDay[iso] || [];
          const isToday = iso === today;
          const isSel = iso === this.selectedDayIso;

          const itemsHtml = evs.slice(0, 4).map(ev => {
            const cls = ev.kind === 'task' ? prioBadge(ev.priority) : (ev.kind === 'inquiry' ? 'bg-[#30d158]/20 text-[#30d158]' : (ev.kind === 'agenda' ? 'bg-[#bf5af2]/20 text-[#d8b4fe]' : 'bg-[#0a84ff]/20 text-[#64d2ff]'));
            const needsMarquee = (ev.title || '').length > 16;
            const clickAttr = ev.kind === 'task' ? `data-cal-edit-task="${esc(ev.id)}"` : '';
            return `<div ${clickAttr} class="cu-marquee-wrap text-[10px] px-1.5 py-0.5 rounded ${cls} ${ev.done ? 'line-through opacity-50' : ''}"><span class="${needsMarquee ? 'cu-marquee-text' : ''}">${esc(ev.title)}</span></div>`;
          }).join('');

          cells.push(`
            <div data-cal-day="${iso}" class="cursor-pointer min-h-[118px] p-1.5 rounded-xl border transition-all flex flex-col justify-between ${isSel ? 'bg-[#0a84ff]/20 border-[#0a84ff]' : (isToday ? 'bg-[#2c2c2e] border-[#0a84ff]/80 shadow-[0_0_12px_rgba(10,132,255,0.2)]' : 'bg-[#1c1c1e] border-white/10 hover:bg-[#242426]')}">
              <div class="flex items-center justify-between">
                <span class="text-xs font-mono-code font-bold ${isToday ? 'text-[#64d2ff]' : 'text-[#d1d1d6]'}">${day}${isToday ? ' · Hoy' : ''}</span>
                ${evs.length ? `<span class="text-[9px] font-mono-code text-[#8e8e93]">${evs.length}</span>` : ''}
              </div>
              <div class="space-y-1 mt-1 overflow-hidden">
                ${itemsHtml}
                ${evs.length > 4 ? `<div class="text-[9px] text-[#98989d]">+${evs.length - 4} más</div>` : ''}
              </div>
            </div>`);
        }

        grid.innerHTML = cells.join('');
        grid.querySelectorAll('[data-cal-edit-task]').forEach(el => el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          self.openTaskEditor(el.dataset.calEditTask);
        }));
        grid.querySelectorAll('[data-cal-day]').forEach(b => b.addEventListener('click', () => {
          this.selectedDayIso = (this.selectedDayIso === b.dataset.calDay) ? null : b.dataset.calDay;
          this.renderCalendar();
        }));

        // Chronological column with dimmed past days & auto-scroll to Today
        const monthPrefix = `${this.calYear}-${String(this.calMonth + 1).padStart(2, '0')}`;
        const sortedDays = Object.keys(eventsByDay)
          .filter(d => this.selectedDayIso ? d === this.selectedDayIso : d.startsWith(monthPrefix))
          .sort();
        if (!this.selectedDayIso && today.startsWith(monthPrefix) && !sortedDays.includes(today)) {
          sortedDays.push(today);
          sortedDays.sort();
        }

        const hdrEl = document.getElementById('calendarChronoTitle');
        if (hdrEl) hdrEl.textContent = this.selectedDayIso ? `Cronología del ${this.selectedDayIso}` : `Cronología de ${monthNames[this.calMonth]}`;

        chronoEl.innerHTML = sortedDays.length ? sortedDays.map(d => {
          const isPast = d < today;
          const isTodayRow = d === today;
          const items = eventsByDay[d] || [];
          return `
            <div ${isTodayRow ? 'id="chronoTodayAnchor"' : ''} class="space-y-1.5 transition-opacity ${isPast ? 'opacity-40 blur-[0.4px] hover:opacity-90 hover:blur-none' : ''}">
              <div class="text-[11px] font-mono-code font-bold ${isTodayRow ? 'text-[#30d158]' : 'text-[#64d2ff]'} border-b border-white/10 pb-1">
                ${d}${isTodayRow ? ' — HOY' : (isPast ? ' (pasado)' : '')}
              </div>
              ${items.length ? items.map(ev => {
                const tagCol = ev.kind === 'task'
                  ? (ev.priority === 'Alta' ? 'text-[#ff6961]' : (ev.priority === 'Media' ? 'text-[#ff9f0a]' : 'text-[#30d158]'))
                  : (ev.kind === 'inquiry' ? 'text-[#30d158]' : (ev.kind === 'agenda' ? 'text-[#bf5af2]' : 'text-[#64d2ff]'));
                const linkCode = ev.propCode || (ev.props && ev.props[0]) || '';
                return `
                  <div ${ev.kind === 'task' ? `data-chrono-edit-task="${esc(ev.id)}"` : ''} class="p-2 rounded-lg bg-black/30 border border-white/5 text-xs space-y-0.5 ${ev.kind === 'task' ? 'cursor-pointer hover:border-[#0a84ff]/50' : ''}">
                    <div class="flex items-center justify-between gap-2">
                      <span class="font-semibold ${tagCol}">${esc(ev.title)}</span>
                      ${ev.time ? `<span class="text-[10px] font-mono-code text-[#8e8e93]">${esc(ev.time)}</span>` : ''}
                    </div>
                    ${linkCode ? `<button type="button" data-jump-prop="${esc(linkCode)}" class="text-[10px] text-[#64d2ff] hover:underline">${esc(window.HadronV5.getPropertyLabel(linkCode))} →</button>` : ''}
                  </div>`;
              }).join('') : '<div class="text-[11px] text-[#8e8e93] italic">Sin actividades programadas para hoy.</div>'}
            </div>`;
        }).join('') : '<p class="text-xs text-[#98989d] text-center py-8">Sin eventos registrados.</p>';

        chronoEl.querySelectorAll('[data-jump-prop]').forEach(b => b.addEventListener('click', (ev) => { ev.stopPropagation(); window.HadronV5.jumpToPropertyByCode(b.dataset.jumpProp); }));
        chronoEl.querySelectorAll('[data-chrono-edit-task]').forEach(el => el.addEventListener('click', () => self.openTaskEditor(el.dataset.chronoEditTask)));

        // Auto-scroll chronology to Today anchor
        setTimeout(() => {
          document.getElementById('chronoTodayAnchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 40);
      };
    },

    // 10. Backup Restore Confirmation Modal (showing restored summary + errors/0 errors)
    setupBackupRestoreModal() {
      const close = () => { const m = document.getElementById('restoreReportModal'); m?.classList.add('hidden'); m?.classList.remove('flex'); };
      document.getElementById('btnCloseRestoreModal')?.addEventListener('click', close);
      window.bindSafeBackdropClose?.(document.getElementById('restoreReportModal'), close);

      this.showRestoreReport = (d) => {
        const s = d.summary || {};
        const errs = d.errors || [];
        const hasErr = errs.length > 0;
        document.getElementById('restoreReportTitle').textContent = hasErr ? 'Backup restaurado con advertencias' : '¡Backup restaurado sin errores!';
        document.getElementById('restoreReportStatus').innerHTML = hasErr
          ? `<span class="text-[#ff9f0a] font-semibold">Se detectaron ${errs.length} advertencia(s):</span><ul class="list-disc pl-4 mt-1 text-[#ff6961]">${errs.map(e => `<li>${this.app.esc(e)}</li>`).join('')}</ul>`
          : '<span class="text-[#30d158] font-semibold">Verificación completa: 0 errores detectados durante la restauración.</span>';
        const arrLen = (k) => (Array.isArray(d[k]) ? d[k].length : 0);
        const dictCnt = s.spell_custom_dict ?? arrLen('spell_custom_dict');
        const notesCnt = s.notes ?? d.restored_notes ?? 0;
        const cfgOk = (s.config_restored ?? d.config_restored) ? 'Restaurada ✓' : 'Sin cambios';
        document.getElementById('restoreReportCounts').innerHTML = `
          <div>Propiedades: <strong class="text-white">${s.properties ?? d.count ?? arrLen('properties')}</strong></div>
          <div>Fotos HD: <strong class="text-white">${s.photos ?? d.photos_restored ?? 0}</strong></div>
          <div>Clientes: <strong class="text-white">${s.clients ?? arrLen('clients')}</strong></div>
          <div>Consultas: <strong class="text-white">${s.inquiries ?? arrLen('inquiries')}</strong></div>
          <div>Agenda Semanal: <strong class="text-white">${s.weekly_activity ?? arrLen('weekly_activity')}</strong></div>
          <div>Ventas: <strong class="text-white">${s.sold_records ?? arrLen('sold_records')}</strong></div>
          <div>Tareas: <strong class="text-white">${s.tasks ?? arrLen('tasks')}</strong></div>
          <div>Notas (.md): <strong class="text-white">${notesCnt}</strong></div>
          <div>Diccionario: <strong class="text-white">${dictCnt} palabras</strong></div>
          <div>Inmobiliaria / Config: <strong class="text-[#30d158]">${cfgOk}</strong></div>`;
        const m = document.getElementById('restoreReportModal');
        m.classList.remove('hidden'); m.classList.add('flex');
      };
    }
  };
})();
