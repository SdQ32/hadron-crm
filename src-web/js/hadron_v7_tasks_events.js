/**
 * static/js/hadron_v7_tasks_events.js
 * HADRON v0.7.0 — Motor de Tareas y Eventos 2.0:
 * - T-07: Renombre a "Tareas y Eventos", tipo Evento (rango inicio-fin, multi-día unificado en Calendario,
 *         sin casilla de completado) + Recordatorios múltiples y personalizados.
 * - T-08: Repetición (cada N días/semanas con días elegidos/meses), espejado de edición,
 *         completado independiente por ocurrencia y borrado en 3 opciones (solo esta / futuras / todas).
 * - T-09: Selector de color de casilla (paleta Cupertino de 8 colores + predeterminado).
 * - T-10: Buscador minimalista de Tareas y Eventos en orden cronológico.
 */
(function () {
  'use strict';

  const COLOR_MAP = {
    '':       { label: 'Auto',    hex: '#64d2ff', border: 'border-l-[#0a84ff]', bg: 'bg-[#242426]',          pillBg: 'rgba(10,132,255,0.22)',  pillTxt: '#64d2ff', pillBorder: 'rgba(10,132,255,0.45)' },
    'blue':   { label: 'Azul',    hex: '#0a84ff', border: 'border-l-[#0a84ff]', bg: 'bg-[#0a84ff]/12',       pillBg: 'rgba(10,132,255,0.26)',  pillTxt: '#7cc4ff', pillBorder: 'rgba(10,132,255,0.6)'  },
    'green':  { label: 'Verde',   hex: '#30d158', border: 'border-l-[#30d158]', bg: 'bg-[#30d158]/12',       pillBg: 'rgba(48,209,88,0.24)',   pillTxt: '#6ee78e', pillBorder: 'rgba(48,209,88,0.55)'  },
    'orange': { label: 'Naranja', hex: '#ff9f0a', border: 'border-l-[#ff9f0a]', bg: 'bg-[#ff9f0a]/12',       pillBg: 'rgba(255,159,10,0.24)',  pillTxt: '#ffb84d', pillBorder: 'rgba(255,159,10,0.55)' },
    'red':    { label: 'Rojo',    hex: '#ff453a', border: 'border-l-[#ff453a]', bg: 'bg-[#ff453a]/12',       pillBg: 'rgba(255,69,58,0.24)',   pillTxt: '#ff7b72', pillBorder: 'rgba(255,69,58,0.55)'  },
    'purple': { label: 'Violeta', hex: '#bf5af2', border: 'border-l-[#bf5af2]', bg: 'bg-[#bf5af2]/12',       pillBg: 'rgba(191,90,242,0.24)',  pillTxt: '#dba4ff', pillBorder: 'rgba(191,90,242,0.55)' },
    'cyan':   { label: 'Celeste', hex: '#64d2ff', border: 'border-l-[#64d2ff]', bg: 'bg-[#64d2ff]/12',       pillBg: 'rgba(100,210,255,0.22)', pillTxt: '#8ce0ff', pillBorder: 'rgba(100,210,255,0.55)' },
    'pink':   { label: 'Rosa',    hex: '#ff375f', border: 'border-l-[#ff375f]', bg: 'bg-[#ff375f]/12',       pillBg: 'rgba(255,55,95,0.24)',   pillTxt: '#ff7a96', pillBorder: 'rgba(255,55,95,0.55)'  },
    'yellow': { label: 'Amarillo',hex: '#ffd60a', border: 'border-l-[#ffd60a]', bg: 'bg-[#ffd60a]/12',       pillBg: 'rgba(255,214,10,0.22)',  pillTxt: '#ffe45e', pillBorder: 'rgba(255,214,10,0.55)' }
  };

  const REM_UNIT_LABELS = {
    minutes: ['minuto', 'minutos'],
    hours: ['hora', 'horas'],
    days: ['día', 'días'],
    weeks: ['semana', 'semanas'],
    months: ['mes', 'meses']
  };

  const WEEKDAY_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

  function normSearch(s) {
    return String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function toIsoDate(dt) {
    return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
  }

  function toIsoDateTime(dt) {
    return `${toIsoDate(dt)}T${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
  }

  function parseLocalDateTime(raw) {
    if (!raw) return null;
    const s = String(raw).trim();
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2}))?/);
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] || 0), Number(m[5] || 0), 0, 0);
  }

  function addDays(dt, days) {
    const d = new Date(dt.getTime());
    d.setDate(d.getDate() + days);
    return d;
  }

  function addMonthsClamped(dt, months) {
    const targetMonth = dt.getMonth() + months;
    const yr = dt.getFullYear() + Math.floor(targetMonth / 12);
    const mo = ((targetMonth % 12) + 12) % 12;
    const lastDay = new Date(yr, mo + 1, 0).getDate();
    return new Date(yr, mo, Math.min(dt.getDate(), lastDay), dt.getHours(), dt.getMinutes(), 0, 0);
  }

  function prevIsoDate(iso) {
    const d = parseLocalDateTime(iso);
    if (!d) return '';
    return toIsoDate(addDays(d, -1));
  }

  function reminderToMs(rem) {
    if (!rem) return 0;
    const v = Number(rem.value) || 0;
    if (v <= 0) return 0;
    const u = rem.unit || 'minutes';
    if (u === 'minutes') return v * 60 * 1000;
    if (u === 'hours') return v * 60 * 60 * 1000;
    if (u === 'days') return v * 24 * 60 * 60 * 1000;
    if (u === 'weeks') return v * 7 * 24 * 60 * 60 * 1000;
    if (u === 'months') return v * 30 * 24 * 60 * 60 * 1000;
    return 0;
  }

  function formatReminderChip(rem) {
    const v = Number(rem.value) || 0;
    const pair = REM_UNIT_LABELS[rem.unit] || ['min', 'min'];
    return `${v} ${v === 1 ? pair[0] : pair[1]} antes`;
  }

  function formatRecurrenceSummary(rec) {
    if (!rec || !rec.enabled) return '';
    const n = Math.max(1, Number(rec.interval) || 1);
    if (rec.unit === 'days') return n === 1 ? 'Todos los días' : `Cada ${n} días`;
    if (rec.unit === 'months') return n === 1 ? 'Todos los meses' : `Cada ${n} meses`;
    const days = Array.isArray(rec.weekdays) && rec.weekdays.length
      ? rec.weekdays.map(d => WEEKDAY_SHORT[d]).filter(Boolean).join(', ')
      : '';
    const base = n === 1 ? 'Semanal' : `Cada ${n} sem.`;
    return days ? `${base} (${days})` : base;
  }

  function fmtDateNice(raw) {
    if (!raw) return '';
    if (typeof window.fmtHadronDate === 'function') return window.fmtHadronDate(raw);
    return String(raw).replace('T', ' ');
  }

  /**
   * Expands a Task or Event (single or recurring) into concrete occurrences within [rangeStart, rangeEnd].
   */
  function expandOccurrences(item, rangeStart, rangeEnd, maxCount) {
    const limit = maxCount || 90;
    const isEvent = item.itemType === 'event';
    const startDt = parseLocalDateTime(item.deadline);
    if (!startDt) {
      // Unscheduled task (no deadline): return single virtual occurrence
      return [{
        item,
        isEvent,
        occDate: '',
        startDt: null,
        endDt: null,
        startIso: '',
        endIso: '',
        done: isEvent ? false : !!item.done,
        passed: false,
        isRecurring: false
      }];
    }

    const endDtRaw = isEvent ? parseLocalDateTime(item.endAt) : null;
    const durationMs = (endDtRaw && endDtRaw.getTime() >= startDt.getTime())
      ? (endDtRaw.getTime() - startDt.getTime())
      : 0;

    const excluded = new Set((item.excludedDates || []).map(x => String(x).slice(0, 10)));
    const completed = new Set((item.completedDates || []).map(x => String(x).slice(0, 10)));
    const nowMs = Date.now();

    const makeOcc = (occStart, isRec) => {
      const occEnd = new Date(occStart.getTime() + durationMs);
      const occDate = toIsoDate(occStart);
      const isDone = isEvent ? false : (isRec ? completed.has(occDate) : !!item.done);
      const isPassed = isEvent && (nowMs > occEnd.getTime());
      return {
        item,
        isEvent,
        occDate,
        startDt: occStart,
        endDt: occEnd,
        startIso: toIsoDateTime(occStart),
        endIso: toIsoDateTime(occEnd),
        done: isDone,
        passed: isPassed,
        isRecurring: isRec
      };
    };

    const rec = item.recurrence;
    if (!rec || !rec.enabled) {
      const occDate = toIsoDate(startDt);
      if (excluded.has(occDate)) return [];
      const occEnd = new Date(startDt.getTime() + durationMs);
      if (occEnd < rangeStart || startDt > rangeEnd) return [];
      return [makeOcc(startDt, false)];
    }

    const interval = Math.max(1, parseInt(rec.interval, 10) || 1);
    const unit = rec.unit || 'weeks';
    const recEndDt = rec.endDate ? parseLocalDateTime(String(rec.endDate).slice(0, 10) + 'T23:59') : null;
    const effEnd = (recEndDt && recEndDt < rangeEnd) ? recEndDt : rangeEnd;
    const out = [];

    if (unit === 'days') {
      let cur = new Date(startDt.getTime());
      if (cur < rangeStart) {
        const diffDays = Math.floor((rangeStart.getTime() - cur.getTime()) / 86400000);
        const steps = Math.max(0, Math.floor(diffDays / interval) - 1);
        cur = addDays(cur, steps * interval);
      }
      while (cur <= effEnd && out.length < limit) {
        const occEnd = new Date(cur.getTime() + durationMs);
        const occDate = toIsoDate(cur);
        if (cur >= startDt && occEnd >= rangeStart && !excluded.has(occDate)) {
          out.push(makeOcc(new Date(cur.getTime()), true));
        }
        cur = addDays(cur, interval);
      }
    } else if (unit === 'weeks') {
      let wds = Array.isArray(rec.weekdays) && rec.weekdays.length
        ? rec.weekdays.map(Number).filter(n => !isNaN(n) && n >= 0 && n <= 6)
        : [startDt.getDay()];
      wds = Array.from(new Set(wds)).sort((a, b) => a - b);

      // Monday of startDt's week
      const startDowMon = (startDt.getDay() + 6) % 7;
      const anchorMon = new Date(startDt.getFullYear(), startDt.getMonth(), startDt.getDate() - startDowMon, startDt.getHours(), startDt.getMinutes(), 0, 0);

      let wkIdx = 0;
      if (rangeStart > anchorMon) {
        const diffWeeks = Math.floor((rangeStart.getTime() - anchorMon.getTime()) / (7 * 86400000));
        wkIdx = Math.max(0, Math.floor(diffWeeks / interval) - 1) * interval;
      }

      while (out.length < limit) {
        const wkMon = addDays(anchorMon, wkIdx * 7);
        if (wkMon > effEnd) break;
        // Iterate Mon..Sun in order
        for (let offset = 0; offset < 7; offset++) {
          const cand = addDays(wkMon, offset);
          if (!wds.includes(cand.getDay())) continue;
          if (cand < startDt || cand > effEnd) continue;
          const occEnd = new Date(cand.getTime() + durationMs);
          const occDate = toIsoDate(cand);
          if (occEnd >= rangeStart && !excluded.has(occDate)) {
            out.push(makeOcc(cand, true));
            if (out.length >= limit) break;
          }
        }
        wkIdx += interval;
      }
    } else if (unit === 'months') {
      let step = 0;
      while (out.length < limit) {
        const cur = addMonthsClamped(startDt, step * interval);
        if (cur > effEnd) break;
        const occEnd = new Date(cur.getTime() + durationMs);
        const occDate = toIsoDate(cur);
        if (occEnd >= rangeStart && !excluded.has(occDate)) {
          out.push(makeOcc(cur, true));
        }
        step++;
      }
    }

    return out;
  }

  function shiftDateTimeByHours(raw, hours) {
    const dt = parseLocalDateTime(raw) || new Date();
    const shifted = new Date(dt.getTime() + hours * 60 * 60 * 1000);
    return toIsoDateTime(shifted);
  }

  function postponeItemByHours(item, hours) {
    if (!item) return null;
    const h = Number(hours) || 1;
    const now = new Date();
    const curDt = item.deadline ? new Date(item.deadline) : null;
    const baseIso = (curDt && !isNaN(curDt.getTime()) && curDt.getTime() > now.getTime())
      ? item.deadline
      : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    item.deadline = shiftDateTimeByHours(baseIso, h);
    if (item.itemType === 'event' && item.endAt) {
      item.endAt = shiftDateTimeByHours(item.endAt, h);
    }
    // Ocultar inmediatamente el cartel en pantalla durante h horas
    item.snoozeUntil = Date.now() + (h * 3600000);
    if (window.HadronApi && window.HadronApi.logContractAudit) {
      window.HadronApi.logContractAudit('REMINDER_SNOOZE', 'Postergar +1h y quitar recordatorio de pantalla', `Nuevo deadline=${item.deadline}`, 'OK');
    }
    return item.deadline;
  }

  window.HadronV7Tasks = {
    postponeItemByHours,
    COLOR_MAP,
    expandOccurrences,
    formatReminderChip,
    formatRecurrenceSummary,

    editingTaskId: null,
    pendingReminders: [],
    pendingColor: '',
    pendingWeekdays: [],
    searchQuery: '',
    pendingDeleteTarget: null,

    init(app) {
      this.app = app;
      this.setupModalV7();
      this.setupSearchBar();
      this.setupDeleteRecurrenceModal();
      this.installRailRenderer();
      this.installCalendarRenderer();
      this.installDailyRemindersV7();
      // Initial re-render with v7 engine
      if (window.HadronV6 && window.HadronV6.renderFilteredTasks) {
        window.HadronV6.renderFilteredTasks();
      }
      if (app.state && app.state.mainTab === 'calendario' && window.HadronV6 && window.HadronV6.renderCalendar) {
        window.HadronV6.renderCalendar();
      }
    },

    getColorStyle(colorKey) {
      return COLOR_MAP[colorKey || ''] || COLOR_MAP[''];
    },

    // ---------- MODAL: TAREA vs EVENTO + COLOR + RECORDATORIOS + REPETICIÓN ----------
    setupModalV7() {
      const self = this;
      const oldForm = document.getElementById('formNewTaskModal');
      if (!oldForm) return;

      // Clone form to cleanly own submit & controls
      const form = oldForm.cloneNode(true);
      oldForm.parentNode.replaceChild(form, oldForm);

      const close = () => {
        const m = document.getElementById('newTaskModal');
        if (m) { m.classList.add('hidden'); m.classList.remove('flex'); }
        self.editingTaskId = null;
      };

      document.getElementById('btnCloseNewTaskModal')?.addEventListener('click', close);
      document.getElementById('btnCancelNewTaskModal')?.addEventListener('click', close);

      // Re-bind property & client link buttons
      document.getElementById('btnAddTaskProp')?.addEventListener('click', () => {
        const v = document.getElementById('taskPropSelect')?.value;
        if (v && !window.HadronV5.pendingTaskProps.includes(v)) {
          window.HadronV5.pendingTaskProps.push(v);
          window.HadronV5.renderTaskLinkChips();
        }
      });
      document.getElementById('btnAddTaskClient')?.addEventListener('click', () => {
        const v = document.getElementById('taskClientSelect')?.value;
        if (v && !window.HadronV5.pendingTaskClients.includes(v)) {
          window.HadronV5.pendingTaskClients.push(v);
          window.HadronV5.renderTaskLinkChips();
        }
      });

      // Type toggle: Tarea vs Evento
      const syncTypeUi = (itemType) => {
        const isEv = itemType === 'event';
        const hid = document.getElementById('mtItemType');
        if (hid) hid.value = isEv ? 'event' : 'task';
        document.querySelectorAll('.mt-type-btn').forEach(b => {
          b.classList.toggle('active', b.dataset.mtType === (isEv ? 'event' : 'task'));
        });
        const lblStart = document.getElementById('mtStartLabel');
        if (lblStart) lblStart.textContent = isEv ? 'Desde (fecha y hora inicio) *' : 'Fecha y hora límite';
        const endWrap = document.getElementById('mtEndWrap');
        if (endWrap) endWrap.classList.toggle('hidden', !isEv);
        const endInp = document.getElementById('mtEndAt');
        if (endInp) endInp.required = isEv;
        const sub = document.querySelector('#formNewTaskModal button[type="submit"]');
        if (sub && !self.editingTaskId) sub.textContent = isEv ? 'Crear Evento' : 'Crear Tarea';
      };

      document.querySelectorAll('.mt-type-btn').forEach(b => {
        b.addEventListener('click', () => syncTypeUi(b.dataset.mtType));
      });

      // Color palette selector
      const renderColorSelection = () => {
        document.querySelectorAll('.mt-color-swatch').forEach(sw => {
          const isSel = (sw.dataset.mtColor || '') === (self.pendingColor || '');
          sw.classList.toggle('ring-2', isSel);
          sw.classList.toggle('ring-white', isSel);
          sw.classList.toggle('scale-110', isSel);
        });
      };
      document.querySelectorAll('.mt-color-swatch').forEach(sw => {
        sw.addEventListener('click', () => {
          self.pendingColor = sw.dataset.mtColor || '';
          renderColorSelection();
        });
      });

      // Reminders quick presets & custom
      const renderReminders = () => {
        const box = document.getElementById('mtReminderChips');
        if (!box) return;
        if (!self.pendingReminders.length) {
          box.innerHTML = '<span class="text-[10px] text-[#8e8e93]">Sin recordatorios adicionales (aviso estándar 15 min antes).</span>';
          return;
        }
        box.innerHTML = self.pendingReminders.map((r, i) => `
          <span class="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-[#0a84ff]/20 border border-[#0a84ff]/40 text-[#64d2ff]">
            <span>🔔 ${self.app.esc(formatReminderChip(r))}</span>
            <button type="button" data-rem-del="${i}" class="hover:text-white font-bold ml-0.5">×</button>
          </span>`).join('');
        box.querySelectorAll('[data-rem-del]').forEach(b => b.addEventListener('click', () => {
          self.pendingReminders.splice(Number(b.dataset.remDel), 1);
          renderReminders();
        }));
      };

      const addReminder = (value, unit) => {
        const v = parseInt(value, 10);
        if (!v || v <= 0) return;
        const exists = self.pendingReminders.some(r => r.value === v && r.unit === unit);
        if (!exists) {
          self.pendingReminders.push({ value: v, unit });
          self.pendingReminders.sort((a, b) => reminderToMs(a) - reminderToMs(b));
          renderReminders();
        }
      };

      document.querySelectorAll('.mt-rem-preset').forEach(btn => {
        btn.addEventListener('click', () => addReminder(btn.dataset.remVal, btn.dataset.remUnit));
      });
      document.getElementById('btnAddCustomRem')?.addEventListener('click', () => {
        const v = document.getElementById('mtCustomRemVal')?.value;
        const u = document.getElementById('mtCustomRemUnit')?.value || 'minutes';
        addReminder(v, u);
      });

      // Recurrence controls
      const syncRecUi = () => {
        const enabled = !!document.getElementById('mtRecEnabled')?.checked;
        document.getElementById('mtRecBody')?.classList.toggle('hidden', !enabled);
        const unit = document.getElementById('mtRecUnit')?.value || 'weeks';
        document.getElementById('mtRecWeekdaysWrap')?.classList.toggle('hidden', unit !== 'weeks');
      };

      const renderWeekdayButtons = () => {
        document.querySelectorAll('.mt-wd-btn').forEach(b => {
          const d = Number(b.dataset.wd);
          const act = self.pendingWeekdays.includes(d);
          b.classList.toggle('bg-[#0a84ff]', act);
          b.classList.toggle('text-white', act);
          b.classList.toggle('border-[#0a84ff]', act);
          b.classList.toggle('bg-white/5', !act);
          b.classList.toggle('text-[#98989d]', !act);
        });
      };

      document.getElementById('mtRecEnabled')?.addEventListener('change', () => {
        if (document.getElementById('mtRecEnabled')?.checked && !self.pendingWeekdays.length) {
          const dl = parseLocalDateTime(document.getElementById('mtDeadline')?.value) || new Date();
          self.pendingWeekdays = [dl.getDay()];
          renderWeekdayButtons();
        }
        syncRecUi();
      });
      document.getElementById('mtRecUnit')?.addEventListener('change', syncRecUi);
      document.querySelectorAll('.mt-wd-btn').forEach(b => {
        b.addEventListener('click', () => {
          const d = Number(b.dataset.wd);
          if (self.pendingWeekdays.includes(d)) {
            self.pendingWeekdays = self.pendingWeekdays.filter(x => x !== d);
          } else {
            self.pendingWeekdays.push(d);
            self.pendingWeekdays.sort((a, b2) => a - b2);
          }
          renderWeekdayButtons();
        });
      });

      // Submit handler (create or edit, mirroring changes across recurring series)
      form.addEventListener('submit', e => {
        e.preventDefault();
        const title = document.getElementById('mtTitle').value.trim();
        if (!title) return;
        const itemType = document.getElementById('mtItemType')?.value === 'event' ? 'event' : 'task';
        const deadline = document.getElementById('mtDeadline')?.value || '';
        let endAt = itemType === 'event' ? (document.getElementById('mtEndAt')?.value || '') : '';

        if (itemType === 'event') {
          if (!deadline) {
            self.app.toast('Elegí la fecha y hora de inicio del evento.', 'warn');
            return;
          }
          if (!endAt) endAt = deadline;
          const sDt = parseLocalDateTime(deadline);
          const eDt = parseLocalDateTime(endAt);
          if (sDt && eDt && eDt < sDt) {
            self.app.toast('La fecha/hora de fin no puede ser anterior al inicio.', 'warn');
            return;
          }
        }

        const recEnabled = !!document.getElementById('mtRecEnabled')?.checked;
        let recurrence = null;
        if (recEnabled) {
          if (!deadline) {
            self.app.toast('Para repetir una tarea o evento, indicá primero su fecha de inicio.', 'warn');
            return;
          }
          const unit = document.getElementById('mtRecUnit')?.value || 'weeks';
          const interval = Math.max(1, parseInt(document.getElementById('mtRecInterval')?.value, 10) || 1);
          const endDate = (document.getElementById('mtRecEndDate')?.value || '').slice(0, 10);
          const startD = parseLocalDateTime(deadline) || new Date();
          const wds = unit === 'weeks'
            ? (self.pendingWeekdays.length ? [...self.pendingWeekdays] : [startD.getDay()])
            : [];
          recurrence = { enabled: true, interval, unit, weekdays: wds, endDate };
        }

        const payload = {
          itemType,
          title,
          details: document.getElementById('mtDetails')?.value.trim() || '',
          deadline,
          endAt,
          priority: document.getElementById('mtPriority')?.value || 'Media',
          color: self.pendingColor || '',
          reminders: self.pendingReminders.map(r => ({ value: r.value, unit: r.unit })),
          recurrence,
          linkedProperties: [...(window.HadronV5.pendingTaskProps || [])],
          linkedClients: [...(window.HadronV5.pendingTaskClients || [])]
        };

        if (self.editingTaskId) {
          const item = (self.app.state.tasks || []).find(x => x.id === self.editingTaskId);
          if (item) {
            // Preserve completedDates & excludedDates so mirroring edit doesn't wipe per-occurrence state
            Object.assign(item, payload);
            if (itemType === 'event') item.done = false;
            item.completedDates = Array.isArray(item.completedDates) ? item.completedDates : [];
            item.excludedDates = Array.isArray(item.excludedDates) ? item.excludedDates : [];
          }
          self.app.toast(itemType === 'event' ? 'Evento actualizado.' : 'Tarea actualizada.', 'success');
        } else {
          self.app.state.tasks = self.app.state.tasks || [];
          self.app.state.tasks.unshift({
            id: (itemType === 'event' ? 'evt_' : 'tsk_') + Date.now(),
            ...payload,
            done: false,
            completedDates: [],
            excludedDates: []
          });
          self.app.toast(itemType === 'event' ? 'Evento creado.' : 'Tarea creada.', 'success');
        }

        form.reset();
        self.app.markDirty();
        close();
        if (window.HadronV6 && window.HadronV6.renderFilteredTasks) window.HadronV6.renderFilteredTasks();
        if (window.HadronV6 && window.HadronV6.renderCalendar) window.HadronV6.renderCalendar();
      });

      // Populate property & client dropdowns helper
      const populateLinkSelects = () => {
        const pSel = document.getElementById('taskPropSelect');
        if (pSel) pSel.innerHTML = '<option value="">Vincular propiedad...</option>' + (self.app.state.properties || []).map(p => `<option value="${self.app.esc(p.code)}">${self.app.esc(p.address)} (${self.app.esc(p.code)})</option>`).join('');
        const cSel = document.getElementById('taskClientSelect');
        if (cSel) cSel.innerHTML = '<option value="">Vincular cliente...</option>' + (self.app.state.clients || []).map(c => `<option value="${self.app.esc(c.name)}">${self.app.esc(c.name)}</option>`).join('');
      };

      // Open editor (override HadronV65.openTaskEditor)
      const openEditor = (taskId) => {
        const item = (self.app.state.tasks || []).find(x => x.id === taskId);
        if (!item) return;
        self.editingTaskId = taskId;
        populateLinkSelects();
        const isEv = item.itemType === 'event';
        syncTypeUi(isEv ? 'event' : 'task');
        document.getElementById('mtTitle').value = item.title || '';
        document.getElementById('mtDetails').value = item.details || '';
        document.getElementById('mtDeadline').value = item.deadline || '';
        const endEl = document.getElementById('mtEndAt');
        if (endEl) endEl.value = item.endAt || '';
        document.getElementById('mtPriority').value = item.priority || 'Media';

        self.pendingColor = item.color || '';
        renderColorSelection();
        self.pendingReminders = Array.isArray(item.reminders) ? item.reminders.map(r => ({ value: r.value, unit: r.unit })) : [];
        renderReminders();

        const rec = item.recurrence && item.recurrence.enabled ? item.recurrence : null;
        const recCb = document.getElementById('mtRecEnabled');
        if (recCb) recCb.checked = !!rec;
        const recInt = document.getElementById('mtRecInterval');
        if (recInt) recInt.value = rec ? String(rec.interval || 1) : '1';
        const recUnit = document.getElementById('mtRecUnit');
        if (recUnit) recUnit.value = rec ? (rec.unit || 'weeks') : 'weeks';
        const recEnd = document.getElementById('mtRecEndDate');
        if (recEnd) recEnd.value = rec ? (rec.endDate || '') : '';
        self.pendingWeekdays = rec && Array.isArray(rec.weekdays) ? [...rec.weekdays] : [];
        renderWeekdayButtons();
        syncRecUi();

        window.HadronV5.pendingTaskProps = [...(item.linkedProperties || [])];
        window.HadronV5.pendingTaskClients = [...(item.linkedClients || [])];
        window.HadronV5.renderTaskLinkChips();

        const hdr = document.querySelector('#newTaskModal h3');
        if (hdr) hdr.textContent = isEv ? 'Editar Evento' : 'Editar Tarea';
        const sub = document.querySelector('#formNewTaskModal button[type="submit"]');
        if (sub) sub.textContent = rec ? 'Guardar Serie' : 'Guardar Cambios';

        const m = document.getElementById('newTaskModal');
        m.classList.remove('hidden'); m.classList.add('flex');
      };

      if (window.HadronV65) window.HadronV65.openTaskEditor = openEditor;
      this.openTaskEditor = openEditor;

      // Open New Modal button
      const openNewBtn = document.getElementById('btnOpenNewTaskModal');
      if (openNewBtn) {
        const freshBtn = openNewBtn.cloneNode(true);
        openNewBtn.parentNode.replaceChild(freshBtn, openNewBtn);
        freshBtn.addEventListener('click', () => {
          self.editingTaskId = null;
          form.reset();
          populateLinkSelects();
          self.pendingColor = '';
          self.pendingReminders = [];
          self.pendingWeekdays = [new Date().getDay()];
          window.HadronV5.pendingTaskProps = [];
          window.HadronV5.pendingTaskClients = [];
          window.HadronV5.renderTaskLinkChips();
          syncTypeUi('task');
          renderColorSelection();
          renderReminders();
          renderWeekdayButtons();
          const recCb = document.getElementById('mtRecEnabled');
          if (recCb) recCb.checked = false;
          syncRecUi();
          const hdr = document.querySelector('#newTaskModal h3');
          if (hdr) hdr.textContent = 'Nueva Tarea o Evento';
          const sub = document.querySelector('#formNewTaskModal button[type="submit"]');
          if (sub) sub.textContent = 'Crear Tarea';
          const m = document.getElementById('newTaskModal');
          m.classList.remove('hidden'); m.classList.add('flex');
        });
      }
    },

    // ---------- T-10: BUSCADOR MINIMALISTA ----------
    setupSearchBar() {
      const inp = document.getElementById('railTaskSearch');
      const clr = document.getElementById('btnClearTaskSearch');
      if (!inp) return;
      const onChange = () => {
        this.searchQuery = inp.value || '';
        if (clr) clr.classList.toggle('hidden', !this.searchQuery.trim());
        if (window.HadronV6 && window.HadronV6.renderFilteredTasks) {
          window.HadronV6.renderFilteredTasks();
        }
      };
      inp.addEventListener('input', onChange);
      if (clr) {
        clr.addEventListener('click', () => {
          inp.value = '';
          onChange();
          inp.focus();
        });
      }
    },

    // ---------- T-08: DIÁLOGO DE BORRADO PARA REPETICIONES (3 OPCIONES) ----------
    setupDeleteRecurrenceModal() {
      const self = this;
      const modal = document.getElementById('deleteRecurrenceModal');
      if (!modal) return;
      const close = () => {
        modal.classList.add('hidden');
        modal.classList.remove('flex');
        self.pendingDeleteTarget = null;
      };
      document.getElementById('btnDelRecCancel')?.addEventListener('click', close);
      document.getElementById('btnCloseDelRecModal')?.addEventListener('click', close);

      const finish = (msg) => {
        self.app.markDirty();
        close();
        if (window.HadronV6 && window.HadronV6.renderFilteredTasks) window.HadronV6.renderFilteredTasks();
        if (window.HadronV6 && window.HadronV6.renderCalendar) window.HadronV6.renderCalendar();
        self.app.toast(msg, 'info');
      };

      // Option 1: Solo esta ocurrencia
      document.getElementById('btnDelRecSingle')?.addEventListener('click', () => {
        const tgt = self.pendingDeleteTarget;
        if (!tgt) return close();
        const item = (self.app.state.tasks || []).find(x => x.id === tgt.taskId);
        if (item && tgt.occDate) {
          item.excludedDates = Array.isArray(item.excludedDates) ? item.excludedDates : [];
          if (!item.excludedDates.includes(tgt.occDate)) item.excludedDates.push(tgt.occDate);
        }
        finish('Se eliminó solo esta ocurrencia.');
      });

      // Option 2: Esta y las futuras (conserva pasadas)
      document.getElementById('btnDelRecFuture')?.addEventListener('click', () => {
        const tgt = self.pendingDeleteTarget;
        if (!tgt) return close();
        const item = (self.app.state.tasks || []).find(x => x.id === tgt.taskId);
        if (item && tgt.occDate) {
          const startDate = String(item.deadline || '').slice(0, 10);
          if (!startDate || tgt.occDate <= startDate) {
            self.app.state.tasks = (self.app.state.tasks || []).filter(x => x.id !== tgt.taskId);
          } else {
            item.recurrence = item.recurrence || { enabled: true, interval: 1, unit: 'weeks', weekdays: [] };
            item.recurrence.endDate = prevIsoDate(tgt.occDate);
          }
        }
        finish('Se eliminaron esta y las ocurrencias futuras.');
      });

      // Option 3: Todas (pasadas y futuras)
      document.getElementById('btnDelRecAll')?.addEventListener('click', () => {
        const tgt = self.pendingDeleteTarget;
        if (!tgt) return close();
        self.app.state.tasks = (self.app.state.tasks || []).filter(x => x.id !== tgt.taskId);
        finish('Se eliminó toda la serie (pasadas y futuras).');
      });
    },

    requestDeleteOccurrence(taskId, occDate) {
      const item = (this.app.state.tasks || []).find(x => x.id === taskId);
      if (!item) return;
      if (item.recurrence && item.recurrence.enabled && occDate) {
        this.pendingDeleteTarget = { taskId, occDate };
        const lbl = document.getElementById('delRecTargetLabel');
        if (lbl) lbl.textContent = `${item.title} (${fmtDateNice(occDate)})`;
        const m = document.getElementById('deleteRecurrenceModal');
        if (m) { m.classList.remove('hidden'); m.classList.add('flex'); }
      } else {
        this.app.state.tasks = (this.app.state.tasks || []).filter(x => x.id !== taskId);
        this.app.markDirty();
        if (window.HadronV6 && window.HadronV6.renderFilteredTasks) window.HadronV6.renderFilteredTasks();
        if (window.HadronV6 && window.HadronV6.renderCalendar) window.HadronV6.renderCalendar();
      }
    },

    toggleOccurrenceDone(taskId, occDate, checked) {
      const item = (this.app.state.tasks || []).find(x => x.id === taskId);
      if (!item || item.itemType === 'event') return;
      if (item.recurrence && item.recurrence.enabled && occDate) {
        item.completedDates = Array.isArray(item.completedDates) ? item.completedDates : [];
        if (checked) {
          if (!item.completedDates.includes(occDate)) item.completedDates.push(occDate);
        } else {
          item.completedDates = item.completedDates.filter(d => d !== occDate);
        }
      } else {
        item.done = !!checked;
      }
      item.updatedAt = new Date().toISOString();
      this.app.markDirty();
      if (window.HadronV6 && window.HadronV6.renderFilteredTasks) window.HadronV6.renderFilteredTasks();
      if (window.HadronV6 && window.HadronV6.renderCalendar) window.HadronV6.renderCalendar();
    },

    // ---------- RENDER PANEL LATERAL: TAREAS Y EVENTOS + BUSCADOR CRONOLÓGICO ----------
    installRailRenderer() {
      if (!window.HadronV6) return;
      const self = this;

      // Preserve 0ms delegation on #railTasksList by routing clicks cleanly
      const listEl = document.getElementById('railTasksList');
      if (listEl) {
        const freshList = listEl.cloneNode(false);
        listEl.parentNode.replaceChild(freshList, listEl);
        freshList.addEventListener('change', e => {
          const cb = e.target.closest('[data-task-toggle]');
          if (cb) {
            self.toggleOccurrenceDone(cb.dataset.taskToggle, cb.dataset.occDate || '', cb.checked);
          }
        });
        freshList.addEventListener('click', e => {
          if (e.target.closest('input[type="checkbox"]')) return;
          const delBtn = e.target.closest('[data-task-del]');
          if (delBtn) {
            e.stopPropagation();
            self.requestDeleteOccurrence(delBtn.dataset.taskDel, delBtn.dataset.occDate || '');
            return;
          }
          const jumpBtn = e.target.closest('[data-jump-prop]');
          if (jumpBtn) {
            e.stopPropagation();
            if (window.HadronV5) window.HadronV5.jumpToPropertyByCode(jumpBtn.dataset.jumpProp);
            return;
          }
          const card = e.target.closest('[data-task-card-id]');
          if (card) {
            self.openTaskEditor(card.dataset.taskCardId);
          }
        });
      }

      window.HadronV6.renderFilteredTasks = function () {
        const box = document.getElementById('railTasksList');
        if (!box) return;
        const now = new Date();
        const todayStr = toIsoDate(now);
        const nowMs = now.getTime();
        const tasks = self.app.state.tasks || [];

        // Horizon for rail lists: 30 days back to 60 days ahead
        const rangeStart = addDays(new Date(now.getFullYear(), now.getMonth(), now.getDate()), -30);
        const rangeEnd = addDays(new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59), 60);

        const allOccs = [];
        tasks.forEach(item => {
          const occs = expandOccurrences(item, rangeStart, rangeEnd, 30);
          occs.forEach(o => allOccs.push(o));
        });

        // Sort strictly chronologically
        const sortChrono = (a, b) => {
          const ta = a.startDt ? a.startDt.getTime() : Number.MAX_SAFE_INTEGER;
          const tb = b.startDt ? b.startDt.getTime() : Number.MAX_SAFE_INTEGER;
          return ta - tb;
        };
        allOccs.sort(sortChrono);

        const isActiveHoy = (o) => {
          if (o.isEvent) {
            if (o.passed) return false;
            const sDay = o.startDt ? toIsoDate(o.startDt) : '';
            const eDay = o.endDt ? toIsoDate(o.endDt) : sDay;
            return sDay && sDay <= todayStr && eDay >= todayStr;
          }
          return !o.done && o.occDate && o.occDate <= todayStr;
        };

        const isActivePend = (o) => o.isEvent ? !o.passed : !o.done;
        const isDoneOrPassed = (o) => o.isEvent ? o.passed : o.done;

        // Deduplicate recurring items in Pendientes so rail stays clean (show next 2 upcoming occurrences per series)
        const limitRecurring = (arr, maxPerSeries) => {
          const counts = {};
          return arr.filter(o => {
            if (!o.isRecurring) return true;
            counts[o.item.id] = (counts[o.item.id] || 0) + 1;
            return counts[o.item.id] <= maxPerSeries;
          });
        };

        const hoyList = allOccs.filter(isActiveHoy);
        const pendList = limitRecurring(allOccs.filter(isActivePend), 2);
        const compList = allOccs.filter(isDoneOrPassed).reverse();

        const setC = (id, n) => { const e = document.getElementById(id); if (e) e.textContent = String(n); };
        setC('cntTaskHoy', hoyList.length);
        setC('cntTaskPend', pendList.length);
        setC('cntTaskComp', compList.length);
        setC('railTasksCount', pendList.length);

        const rawQ = String(self.searchQuery || '').trim();
        const q = normSearch(rawQ);
        let shown;
        if (rawQ && window.HadronContextSearch) {
          shown = window.HadronContextSearch.search(allOccs, rawQ, [
            { get: o => o.item.title || '', weight: 3.0 },
            { get: o => `${(o.item.linkedProperties || []).join(' ')} ${(o.item.linkedClients || []).join(' ')} ${o.item.itemType === 'event' ? 'evento' : 'tarea'} ${o.item.priority || ''}`, weight: 2.2 },
            { get: o => `${o.item.details || ''} ${o.occDate || ''}`, weight: 1.2 }
          ]);
        } else if (q) {
          const words = q.split(/\s+/).filter(Boolean);
          shown = allOccs.filter(o => {
            const it = o.item;
            const hay = normSearch([
              it.title,
              it.details,
              it.itemType === 'event' ? 'evento' : 'tarea',
              ...(it.linkedProperties || []),
              ...(it.linkedClients || []),
              o.occDate
            ].join(' '));
            return words.every(w => hay.includes(w));
          });
        } else {
          shown = this.taskFilterTab === 'hoy' ? hoyList : (this.taskFilterTab === 'completadas' ? compList : pendList);
        }

        const { esc } = self.app;
        if (!shown.length) {
          box.innerHTML = q
            ? `<p class="text-[11px] text-[#98989d] text-center py-6">Sin resultados para "${esc(self.searchQuery)}".</p>`
            : `<p class="text-[11px] text-[#98989d] text-center py-6">Sin tareas ni eventos en "${esc(this.taskFilterTab)}".</p>`;
          return;
        }

        box.innerHTML = shown.map(o => {
          const t = o.item;
          const col = self.getColorStyle(t.color);
          const isOverdue = !o.isEvent && !o.done && o.startDt && o.startDt.getTime() < nowMs;
          const isMuted = o.isEvent ? o.passed : o.done;
          const cardBase = isMuted
            ? 'bg-[#1c1c1e] border-white/5 opacity-60'
            : (isOverdue ? 'bg-[#ff453a]/12 border-[#ff453a]/60' : `${col.bg} border-white/10`);
          const prioDot = t.priority === 'Alta' ? 'bg-[#ff453a]' : (t.priority === 'Media' ? 'bg-[#ff9f0a]' : 'bg-[#30d158]');
          const propsArr = Array.isArray(t.linkedProperties) ? t.linkedProperties : (t.linkedRef ? [t.linkedRef] : []);
          const clientsArr = Array.isArray(t.linkedClients) ? t.linkedClients : [];
          const rems = Array.isArray(t.reminders) ? t.reminders : [];

          let dateBadge = '';
          if (o.isEvent && o.startIso) {
            const sameDay = o.startIso.slice(0, 10) === o.endIso.slice(0, 10);
            const rangeTxt = sameDay
              ? `${fmtDateNice(o.startIso)} → ${o.endIso.slice(11, 16)}`
              : `${fmtDateNice(o.startIso)} → ${fmtDateNice(o.endIso)}`;
            dateBadge = `<span class="text-[10px] font-mono-code px-1.5 py-0.5 rounded bg-black/35 text-[#e5e5ea]">${esc(rangeTxt)}</span>`;
          } else if (o.startIso) {
            dateBadge = `<span class="text-[10px] font-mono-code px-1.5 py-0.5 rounded ${isOverdue ? 'bg-[#ff453a]/25 text-[#ff6961] font-bold' : 'bg-[#0a84ff]/20 text-[#64d2ff]'}">${esc(fmtDateNice(o.startIso))}</span>`;
          }

          const leftControl = o.isEvent
            ? `<span class="mt-0.5 text-[9px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0" style="background:${col.pillBg};color:${col.pillTxt};border:1px solid ${col.pillBorder}">EV</span>`
            : `<input type="checkbox" data-task-toggle="${esc(t.id)}" data-occ-date="${esc(o.occDate)}" ${o.done ? 'checked' : ''} class="mt-0.5 accent-[#30d158] cursor-pointer shrink-0" />`;

          return `
            <div data-task-card-id="${esc(t.id)}" class="p-2.5 rounded-xl border border-l-4 ${col.border} transition-all flex items-start gap-2 cursor-pointer hover:border-[#0a84ff]/60 ${cardBase}">
              ${leftControl}
              <div class="min-w-0 flex-1 space-y-1">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="w-2 h-2 rounded-full ${prioDot} ${isOverdue ? 'animate-ping' : ''} shrink-0"></span>
                  <span class="text-xs font-semibold text-white ${(!o.isEvent && o.done) ? 'line-through text-[#8e8e93]' : ''} break-words">${esc(t.title)}</span>
                  ${o.isEvent && o.passed ? '<span class="text-[9px] px-1.5 py-0.5 rounded bg-white/10 text-[#98989d]">Pasado</span>' : ''}
                </div>
                ${t.details ? `<p class="text-[11px] text-[#aeaeb2] leading-snug">${esc(t.details)}</p>` : ''}
                <div class="flex flex-wrap items-center gap-1">
                  ${dateBadge}
                  ${o.isRecurring ? `<span class="text-[9.5px] px-1.5 py-0.5 rounded bg-[#bf5af2]/20 text-[#d8b4fe]" title="${esc(formatRecurrenceSummary(t.recurrence))}">↻ ${esc(formatRecurrenceSummary(t.recurrence))}</span>` : ''}
                  ${rems.length ? `<span class="text-[9.5px] px-1.5 py-0.5 rounded bg-[#ff9f0a]/15 text-[#ff9f0a]" title="${esc(rems.map(formatReminderChip).join(' · '))}">🔔 ${rems.length}</span>` : ''}
                  ${propsArr.map(code => `<button type="button" data-jump-prop="${esc(code)}" class="text-[10px] px-1.5 py-0.5 rounded bg-white/10 hover:bg-[#0a84ff]/30 text-[#d1d1d6] hover:text-white truncate max-w-[170px]">${esc(window.HadronV5.getPropertyLabel(code))}</button>`).join('')}
                  ${clientsArr.map(cn => `<span class="text-[10px] px-1.5 py-0.5 rounded bg-[#bf5af2]/20 text-[#d8b4fe]">${esc(cn)}</span>`).join('')}
                </div>
              </div>
              <button type="button" data-task-del="${esc(t.id)}" data-occ-date="${esc(o.occDate)}" class="text-[#8e8e93] hover:text-[#ff453a] text-xs font-bold px-1 shrink-0" title="Eliminar">×</button>
            </div>`;
        }).join('');
      };
    },

    // ---------- RENDER CALENDARIO CON EVENTOS MULTI-DÍA UNIFICADOS + COLORES + REPETICIÓN ----------
    installCalendarRenderer() {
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
        const startOffset = (firstDay.getDay() + 6) % 7; // Monday=0
        const daysInMonth = new Date(this.calYear, this.calMonth + 1, 0).getDate();
        const monthStart = new Date(this.calYear, this.calMonth, 1, 0, 0, 0);
        const monthEnd = new Date(this.calYear, this.calMonth, daysInMonth, 23, 59, 59);
        const today = toIsoDate(new Date());

        const eventsByDay = {};
        const addEv = (iso, ev) => { if (!iso) return; eventsByDay[iso] = eventsByDay[iso] || []; eventsByDay[iso].push(ev); };

        // 1. Expand Tasks & Events (including multi-day unified spans!)
        (self.app.state.tasks || []).forEach(t => {
          const occs = expandOccurrences(t, monthStart, monthEnd, 65);
          occs.forEach(o => {
            if (!o.startDt) return;
            const col = self.getColorStyle(t.color);
            if (o.isEvent) {
              const sDay = new Date(o.startDt.getFullYear(), o.startDt.getMonth(), o.startDt.getDate());
              const eDay = new Date(o.endDt.getFullYear(), o.endDt.getMonth(), o.endDt.getDate());
              const totalDays = Math.max(1, Math.round((eDay.getTime() - sDay.getTime()) / 86400000) + 1);
              for (let dIdx = 0; dIdx < totalDays; dIdx++) {
                const curDay = addDays(sDay, dIdx);
                if (curDay < monthStart || curDay > monthEnd) continue;
                const iso = toIsoDate(curDay);
                addEv(iso, {
                  kind: 'event',
                  taskId: t.id,
                  title: t.title,
                  color: col,
                  passed: o.passed,
                  isRecurring: o.isRecurring,
                  spanTotal: totalDays,
                  spanIndex: dIdx, // 0 = start, totalDays-1 = end
                  timeRange: totalDays === 1
                    ? `${o.startIso.slice(11, 16)}–${o.endIso.slice(11, 16)}`
                    : (dIdx === 0 ? `Inicio ${o.startIso.slice(11, 16)}` : (dIdx === totalDays - 1 ? `Fin ${o.endIso.slice(11, 16)}` : `Día ${dIdx + 1}/${totalDays}`)),
                  props: t.linkedProperties || []
                });
              }
            } else {
              addEv(o.occDate, {
                kind: 'task',
                taskId: t.id,
                priority: t.priority || 'Media',
                color: t.color ? col : null,
                done: o.done,
                isRecurring: o.isRecurring,
                title: t.title,
                time: o.startIso.slice(11, 16),
                props: t.linkedProperties || []
              });
            }
          });
        });

        // 2. Inquiries, Weekly Agenda, and Property start/end dates
        (self.app.state.inquiries || []).forEach(inq => {
          const d = String(inq.date || '').slice(0, 10);
          if (d) addEv(d, { kind: 'inquiry', title: `Consulta: ${inq.name} (${inq.channel})`, propCode: inq.propertyCode || '' });
        });
        (self.app.state.weekly_activity || []).forEach(wk => {
          (wk.actions || []).forEach(a => {
            const d = String(a.date || wk.weekStart || '').slice(0, 10);
            if (d) addEv(d, { kind: 'agenda', title: `${a.category}: ${a.action}`, tag: a.tag || '' });
          });
        });
        (self.app.state.properties || []).forEach(p => {
          const tr = p.tracking || {};
          if (tr.startDate) addEv(String(tr.startDate).slice(0, 10), { kind: 'prop', title: `Inicio comercialización: ${p.address}`, propCode: p.code });
          if (tr.endDate) addEv(String(tr.endDate).slice(0, 10), { kind: 'prop', title: `Fin comercialización: ${p.address}`, propCode: p.code });
        });

        // T-09: Asignación determinista de carriles (lanes) para eventos multidia sin cortar altura entre casillas
        const multiSpanMap = new Map();
        for (let day = 1; day <= daysInMonth; day++) {
          const iso = `${this.calYear}-${pad2(this.calMonth + 1)}-${pad2(day)}`;
          (eventsByDay[iso] || []).forEach(ev => {
            if (ev.kind === 'event' && ev.spanTotal > 1) {
              const key = `${ev.taskId}|${ev.spanTotal}|${ev.title}`;
              if (!multiSpanMap.has(key)) {
                multiSpanMap.set(key, { key, startDay: day, endDay: day, spanTotal: ev.spanTotal });
              } else {
                const entry = multiSpanMap.get(key);
                if (day < entry.startDay) entry.startDay = day;
                if (day > entry.endDay) entry.endDay = day;
              }
            }
          });
        }
        const sortedSpans = Array.from(multiSpanMap.values()).sort((a, b) =>
          a.startDay - b.startDay || b.spanTotal - a.spanTotal
        );
        const laneOccupancy = []; // laneOccupancy[lane] = Set of occupied day numbers
        const spanLaneByKey = new Map();
        sortedSpans.forEach(sp => {
          let assigned = -1;
          for (let l = 0; l < laneOccupancy.length; l++) {
            let free = true;
            for (let d = sp.startDay; d <= sp.endDay; d++) {
              if (laneOccupancy[l].has(d)) { free = false; break; }
            }
            if (free) { assigned = l; break; }
          }
          if (assigned === -1) {
            assigned = laneOccupancy.length;
            laneOccupancy.push(new Set());
          }
          for (let d = sp.startDay; d <= sp.endDay; d++) laneOccupancy[assigned].add(d);
          spanLaneByKey.set(sp.key, assigned);
        });

        const cells = [];
        for (let i = 0; i < startOffset; i++) cells.push('<div class="hadron-cal-day-cell rounded-xl bg-black/20 border border-white/5"></div>');

        const prioBadge = (p) => p === 'Alta' ? 'bg-[#ff453a]/25 text-[#ff6961]' : (p === 'Media' ? 'bg-[#ff9f0a]/25 text-[#ff9f0a]' : 'bg-[#30d158]/20 text-[#30d158]');

        for (let day = 1; day <= daysInMonth; day++) {
          const iso = `${this.calYear}-${pad2(this.calMonth + 1)}-${pad2(day)}`;
          const evs = eventsByDay[iso] || [];
          const multiEvents = evs.filter(e => e.kind === 'event' && e.spanTotal > 1);
          const singleItems = evs.filter(e => (e.kind === 'event' && (e.spanTotal || 1) <= 1) || e.kind === 'task');
          const inqsDay = evs.filter(e => e.kind === 'inquiry').length;
          const agDay = evs.filter(e => e.kind === 'agenda').length;
          const isToday = iso === today;
          const isSel = iso === this.selectedDayIso;

          const renderPill = (item) => {
            if (!item) return '<div class="hadron-cal-lane-slot"></div>';
            if (item.kind === 'event') {
              const c = item.color;
              const isMulti = item.spanTotal > 1;
              let shapeCls = 'rounded px-1.5';
              let label = item.title;
              if (isMulti) {
                if (item.spanIndex === 0) {
                  shapeCls = 'rounded-l rounded-r-none -mr-1.5 pl-1.5 pr-1 border-r-0';
                  label = `${item.title}`;
                } else if (item.spanIndex === item.spanTotal - 1) {
                  shapeCls = 'rounded-r rounded-l-none -ml-1.5 pl-1 pr-1.5 border-l-0';
                  label = `↳ ${item.title}`;
                } else {
                  shapeCls = 'rounded-none -mx-1.5 px-1 border-x-0';
                  label = `↔ ${item.title}`;
                }
              }
              return `<div data-cal-edit="${esc(item.taskId)}" class="hadron-cal-lane-slot text-[9.5px] py-0.5 truncate font-medium ${shapeCls} ${item.passed ? 'opacity-55' : ''}" style="background:${c.pillBg};color:${c.pillTxt};border:1px solid ${c.pillBorder}">${esc(label)}</div>`;
            }
            if (item.color) {
              const c = item.color;
              return `<div data-cal-edit="${esc(item.taskId)}" class="hadron-cal-lane-slot text-[9.5px] px-1 py-0.5 rounded truncate ${item.done ? 'line-through opacity-50' : ''}" style="background:${c.pillBg};color:${c.pillTxt};border-left:2px solid ${c.hex}">${esc(item.title)}</div>`;
            }
            return `<div data-cal-edit="${esc(item.taskId)}" class="hadron-cal-lane-slot text-[9.5px] px-1 py-0.5 rounded truncate ${prioBadge(item.priority)} ${item.done ? 'line-through opacity-50' : ''}">${esc(item.title)}</div>`;
          };

          // Construir carriles alineados: primero los multidia en su carril fijo, luego los eventos/tareas del día en huecos o debajo
          const slots = [];
          let maxMultiLane = -1;
          multiEvents.forEach(ev => {
            const key = `${ev.taskId}|${ev.spanTotal}|${ev.title}`;
            const ln = spanLaneByKey.get(key) ?? 0;
            slots[ln] = ev;
            if (ln > maxMultiLane) maxMultiLane = ln;
          });
          // Ubicar tareas/eventos de un solo día debajo de los multidia existentes (o en espacios libres inferiores)
          let nextSinglePos = maxMultiLane + 1;
          singleItems.forEach(it => {
            slots[nextSinglePos++] = it;
          });
          const MAX_VISIBLE_SLOTS = 4;
          const visibleSlots = slots.slice(0, MAX_VISIBLE_SLOTS);
          const hiddenCount = slots.slice(MAX_VISIBLE_SLOTS).filter(Boolean).length;
          const calItems = [...multiEvents, ...singleItems];

          const dotsHtml = [
            ...calItems.slice(0, 4).map(it => {
              const col = (it.color && it.color.hex) ? it.color.hex : (it.priority === 'Alta' ? '#ff453a' : (it.priority === 'Media' ? '#ff9f0a' : '#30d158'));
              return `<span style="width:6px;height:6px;border-radius:999px;background:${col};display:inline-block;opacity:${it.done ? '0.4' : '1'}"></span>`;
            }),
            ...(inqsDay ? ['<span style="width:6px;height:6px;border-radius:999px;background:#30d158;display:inline-block"></span>'] : []),
            ...(agDay ? ['<span style="width:6px;height:6px;border-radius:999px;background:#bf5af2;display:inline-block"></span>'] : [])
          ].join('');

          const isPastDay = iso < today;
          const pastCls = (isPastDay && !isSel) ? 'hadron-past-activity' : '';
          cells.push({
            count: evs.length,
            html: `
            <div data-cal-day="${iso}" role="button" tabindex="0" title="Clic para centrar cronología · Doble clic para nueva tarea/evento" class="hadron-cal-day-cell ${pastCls} text-left p-1.5 border transition-all flex flex-col justify-start cursor-pointer ${isSel ? 'bg-[#0a84ff]/20 border-[#0a84ff]' : (isToday ? 'bg-[#2c2c2e] border-[#0a84ff]/60' : (isPastDay ? 'bg-[#141416] border-white/5 hover:bg-[#1e1e21]' : 'bg-[#1c1c1e] border-white/10 hover:bg-[#242426]'))}">
              <div class="flex items-center justify-between w-full gap-0.5 shrink-0">
                <span class="text-[11px] font-mono-code font-bold ${isToday ? 'text-[#64d2ff]' : (isPastDay ? 'text-[#636366]' : 'text-[#d1d1d6]')}">${day}</span>
                <div class="flex gap-0.5 shrink-0">
                  ${inqsDay ? `<span class="text-[8.5px] px-1 rounded bg-[#30d158]/20 text-[#30d158]" title="Consultas">${inqsDay}C</span>` : ''}
                  ${agDay ? `<span class="text-[8.5px] px-1 rounded bg-[#bf5af2]/20 text-[#d8b4fe]" title="Agenda Semanal">${agDay}A</span>` : ''}
                </div>
              </div>
              <div class="hadron-cal-desktop-tasks space-y-0.5 w-full mt-1">
                ${visibleSlots.map(s => renderPill(s)).join('')}
                ${hiddenCount > 0 ? `<div class="text-[9px] text-[#98989d] pt-0.5">+${hiddenCount} más</div>` : ''}
              </div>
              <div class="hadron-cal-mobile-dots mt-auto">${dotsHtml}</div>
            </div>`
          });
        }

        const normCells = cells.map(c => (typeof c === 'string' ? { html: c, count: 0 } : c));
        while (normCells.length % 7 !== 0) {
          normCells.push({ html: '<div class="hadron-cal-day-cell bg-black/15 border border-white/5"></div>', count: 0 });
        }
        grid.classList.remove('hadron-cal-weeks-container');
        grid.classList.add('hadron-cal-grid-flat');
        grid.innerHTML = normCells.map(c => c.html).join('');

        // T-07: Clic simple centra y resalta el día en la cronología SIN ocultar los demás días
        grid.querySelectorAll('[data-cal-day]').forEach(cell => {
          cell.addEventListener('click', (e) => {
            const editEl = e.target.closest('[data-cal-edit]');
            if (editEl) {
              e.stopPropagation();
              self.openTaskEditor(editEl.dataset.calEdit);
              return;
            }
            const dayIso = cell.dataset.calDay;
            this.selectedDayIso = dayIso;
            grid.querySelectorAll('[data-cal-day]').forEach(c => {
              const active = c.dataset.calDay === dayIso;
              c.classList.toggle('bg-[#0a84ff]/20', active);
              c.classList.toggle('border-[#0a84ff]', active);
            });
            const targetBlock = chronoEl.querySelector(`[data-chrono-day="${dayIso}"]`);
            if (targetBlock) {
              targetBlock.scrollIntoView({ behavior: 'smooth', block: 'center' });
              targetBlock.classList.remove('hadron-chrono-flash');
              void targetBlock.offsetWidth;
              targetBlock.classList.add('hadron-chrono-flash');
            } else {
              self.app?.toast?.(`Sin eventos registrados el ${fmtDateNice(dayIso)} (doble clic para crear)`, 'info');
            }
          });

          // T-08: Doble clic en casilla del calendario abre el modal de nueva tarea/evento en ese día
          cell.addEventListener('dblclick', (e) => {
            if (e.target.closest('[data-cal-edit]')) return;
            e.preventDefault();
            const dayIso = cell.dataset.calDay;
            document.getElementById('btnOpenNewTaskModal')?.click();
            setTimeout(() => {
              const dl = document.getElementById('mtDeadline');
              const endAt = document.getElementById('mtEndAt');
              if (dl) dl.value = `${dayIso}T09:00`;
              if (endAt) endAt.value = `${dayIso}T10:00`;
              document.getElementById('mtTitle')?.focus();
            }, 60);
          });
        });

        // Cronología mensual completa (nunca oculta otros días al seleccionar un día)
        const monthPrefix = `${this.calYear}-${pad2(this.calMonth + 1)}`;
        const sortedDays = Object.keys(eventsByDay)
          .filter(d => d.startsWith(monthPrefix))
          .sort();

        const hdrEl = document.getElementById('calendarChronoTitle');
        if (hdrEl) hdrEl.textContent = `Cronología de ${monthNames[this.calMonth]}`;

        const nowChrono = new Date();
        const nowHHMM = `${pad2(nowChrono.getHours())}:${pad2(nowChrono.getMinutes())}`;
        chronoEl.innerHTML = sortedDays.length ? sortedDays.map(d => {
          const items = eventsByDay[d];
          const isPastDate = d < today;
          return `
            <div data-chrono-day="${esc(d)}" class="space-y-1.5 min-w-0 max-w-full overflow-hidden transition-all ${isPastDate ? 'hadron-past-activity' : ''}">
              <div class="text-[11px] font-mono-code font-bold ${isPastDate ? 'text-[#8e8e93]' : 'text-[#64d2ff]'} border-b border-white/10 pb-1 flex items-center justify-between gap-2 min-w-0">
                <span class="truncate">${esc(fmtDateNice(d))}</span>
                ${isPastDate ? '<span class="text-[9px] font-sans font-normal uppercase tracking-wider text-[#636366] shrink-0">Pasado</span>' : ''}
              </div>
              ${items.map(ev => {
                const linkCode = ev.propCode || (ev.props && ev.props[0]) || '';
                const isEditable = ev.kind === 'task' || ev.kind === 'event';
                const styleAttr = (ev.color && isEditable) ? `style="border-left:3px solid ${ev.color.hex};background:${ev.color.pillBg}"` : '';
                const tagCol = ev.kind === 'event'
                  ? 'text-white'
                  : (ev.kind === 'task'
                    ? (ev.priority === 'Alta' ? 'text-[#ff6961]' : (ev.priority === 'Media' ? 'text-[#ff9f0a]' : 'text-[#30d158]'))
                    : (ev.kind === 'inquiry' ? 'text-[#30d158]' : (ev.kind === 'agenda' ? 'text-[#bf5af2]' : 'text-[#64d2ff]')));
                const timeTxt = ev.timeRange || ev.time || '';
                const isPastItem = !isPastDate && d === today && ev.time && ev.time < nowHHMM;
                return `
                  <div ${isEditable ? `data-chrono-edit="${esc(ev.taskId)}"` : ''} ${styleAttr} class="p-2 rounded-lg bg-black/30 border border-white/5 text-xs space-y-0.5 min-w-0 max-w-full overflow-hidden ${isEditable ? 'cursor-pointer hover:border-[#0a84ff]/60' : ''} ${isPastItem ? 'hadron-past-activity' : ''}">
                    <div class="flex items-start justify-between gap-2 min-w-0">
                      <span class="font-semibold break-words min-w-0 flex-1 leading-snug ${tagCol} ${ev.done ? 'line-through opacity-60' : ''}">${ev.kind === 'event' ? '📅 ' : ''}${esc(ev.title)}</span>
                      ${timeTxt ? `<span class="text-[10px] font-mono-code text-[#d1d1d6] shrink-0 whitespace-nowrap">${esc(timeTxt)}</span>` : ''}
                    </div>
                    ${linkCode ? `<button type="button" data-jump-prop="${esc(linkCode)}" class="block max-w-full truncate text-left text-[10px] text-[#64d2ff] hover:underline">${esc(window.HadronV5.getPropertyLabel(linkCode))} →</button>` : ''}
                  </div>`;
              }).join('')}
            </div>`;
        }).join('') : '<p class="text-xs text-[#98989d] text-center py-8">Sin eventos registrados para este mes.</p>';

        chronoEl.querySelectorAll('[data-jump-prop]').forEach(b => b.addEventListener('click', (e) => {
          e.stopPropagation();
          window.HadronV5.jumpToPropertyByCode(b.dataset.jumpProp);
        }));
        chronoEl.querySelectorAll('[data-chrono-edit]').forEach(el => el.addEventListener('click', () => {
          self.openTaskEditor(el.dataset.chronoEdit);
        }));
      };
    },

    // ---------- RECORDATORIOS EN PANTALLA (CON EVENTOS Y RECORDATORIOS MÚLTIPLES) ----------
    installDailyRemindersV7() {
      if (!window.HadronV6) return;
      const self = this;

      window.HadronV6.evaluateDailyReminders = function () {
        const overlay = document.getElementById('goalsNotifOverlay');
        const goalsBody = document.getElementById('railGoalsBody');
        if (!overlay || !goalsBody) return;

        const now = new Date();
        const nowMs = now.getTime();
        const rangeStart = addDays(now, -1);
        const rangeEnd = addDays(now, 35);

        const due = [];
        (self.app.state.tasks || []).forEach(t => {
          if (t.priority === 'Baja') return;
          if (t.snoozeUntil && nowMs < Number(t.snoozeUntil)) return;
          const occs = expandOccurrences(t, rangeStart, rangeEnd, 15);
          const rems = Array.isArray(t.reminders) && t.reminders.length ? t.reminders : [{ value: 15, unit: 'minutes' }];

          for (const occ of occs) {
            if (!occ.startDt) continue;
            if (occ.isEvent && occ.passed) continue;
            if (!occ.isEvent && occ.done) continue;
            const key = `${t.id}::${occ.occDate}`;
            if (this.dailyHiddenForToday && this.dailyHiddenForToday.has(key)) continue;

            const triggered = rems.some(r => {
              const triggerAt = occ.startDt.getTime() - reminderToMs(r);
              return nowMs >= triggerAt;
            });
            if (triggered) {
              due.push({ occ, key });
              break;
            }
          }
        });

        if (!due.length) {
          overlay.classList.add('hidden');
          overlay.classList.remove('flex');
          goalsBody.classList.remove('blur-sm', 'opacity-30', 'pointer-events-none');
          return;
        }

        const { occ, key } = due[0];
        const cur = occ.item;
        const { esc } = self.app;
        const isOverdue = !occ.isEvent && occ.startDt.getTime() < nowMs;

        goalsBody.classList.add('blur-sm', 'opacity-30', 'pointer-events-none');
        overlay.classList.remove('hidden');
        overlay.classList.add('flex');
        if (window.HadronAlerts && typeof window.HadronAlerts.notifyReminder === 'function') {
          window.HadronAlerts.notifyReminder(key, isOverdue ? 'Alta' : (cur.priority || 'Media'), occ.isEvent ? ('Evento: ' + (cur.title || '')) : ('Recordatorio: ' + (cur.title || '')), cur.details || (occ.occDate || ''));
        }
        overlay.innerHTML = `
          <div class="cu-notif-pulse ${isOverdue ? 'is-urgent' : ''} w-full rounded-xl p-3 bg-[#1c1c1e]/95 border ${isOverdue ? 'border-[#ff453a]/60' : 'border-[#0a84ff]/60'} shadow-2xl space-y-2 text-center">
            <div class="flex items-center justify-between text-[10px]">
              <span class="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider ${isOverdue ? 'text-[#ff6961]' : 'text-[#64d2ff]'}"><span class="hadron-alert-bell-ring" aria-hidden="true">🔔</span>${occ.isEvent ? 'Evento próximo' : 'Recordatorio'}</span>
              <span class="font-mono-code px-1.5 py-0.5 rounded bg-white/10 text-white">1 de ${due.length}</span>
            </div>
            <div class="text-xs font-semibold text-white leading-snug">${esc(cur.title)}</div>
            <div class="text-[10px] font-mono-code text-[#ff9f0a]">${esc(fmtDateNice(occ.startIso))}</div>
            <div class="flex flex-wrap justify-center gap-1 pt-1">
              ${!occ.isEvent ? '<button type="button" id="btnDailyComplete" class="cu-btn-green px-2 py-1 text-[10px] font-semibold">Completar</button>' : ''}
              <button type="button" id="btnDailySnooze" class="cu-btn-primary px-2 py-1 text-[10px] font-semibold">+1 hora</button>
              <button type="button" id="btnDailyHide" class="cu-btn-secondary px-2 py-1 text-[10px]">Ocultar hoy</button>
            </div>
          </div>`;

        document.getElementById('btnDailyComplete')?.addEventListener('click', () => {
          self.toggleOccurrenceDone(cur.id, occ.occDate, true);
          delete cur.snoozeUntil;
          this.evaluateDailyReminders();
        });
        document.getElementById('btnDailySnooze')?.addEventListener('click', () => {
          const newDl = postponeItemByHours(cur, 1);
          self.app.markDirty();
          if (window.HadronV6 && window.HadronV6.renderFilteredTasks) window.HadronV6.renderFilteredTasks();
          if (window.HadronV6 && window.HadronV6.renderCalendar) window.HadronV6.renderCalendar();
          this.evaluateDailyReminders();
          self.app.toast(`Postergado +1 hora (${fmtDateNice(newDl)}).`, 'info');
        });
        document.getElementById('btnDailyHide')?.addEventListener('click', () => {
          this.dailyHiddenForToday.add(key);
          this.evaluateDailyReminders();
        });
      };
    }
  };

})();
