/**
 * static/js/hadron_v6_calendar.js
 * Módulo v0.6.0 para HADRON:
 * - Animación Canvas 60fps de colisión de 2 hadrones formando el logo red de nodos
 * - Recordatorios diarios (1 vez por día al abrir, contador 1/N, Completar / Posponer 1h / Ocultar por hoy)
 * - Sub-pestañas de Tareas (Hoy | Pendientes | Completadas)
 * - Botón Recordatorio en Control de Visitas Web
 * - Vista Calendario mensual + resumen semanal de consultas/agenda + columna cronológica lateral
 * - Botón Optimizador y Compresor de Espacio (storage_optimizer.py)
 */
(function () {
  'use strict';

  function todayIso() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  // ---------- 60FPS HADRON PARTICLE COLLISION SPLASH ----------
  function runHadronSplash() {
    const wrap = document.getElementById('hadronIntroSplash');
    const canvas = document.getElementById('hadronSplashCanvas');
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2 - 14;
    const satellites = [
      { deg: 0, dist: 76, r: 7, col: '#64d2ff' },
      { deg: 44, dist: 86, r: 5.5, col: '#0a84ff' },
      { deg: 96, dist: 72, r: 6.5, col: '#30d158' },
      { deg: 142, dist: 88, r: 5.5, col: '#bf5af2' },
      { deg: 186, dist: 74, r: 7, col: '#64d2ff' },
      { deg: 228, dist: 84, r: 5, col: '#0a84ff' },
      { deg: 274, dist: 78, r: 6.5, col: '#5e5ce6' },
      { deg: 320, dist: 86, r: 5.5, col: '#30d158' }
    ].map(s => ({
      ...s,
      tx: cx + Math.cos((s.deg * Math.PI) / 180) * s.dist,
      ty: cy + Math.sin((s.deg * Math.PI) / 180) * s.dist
    }));

    // Explosion sparks
    const sparks = Array.from({ length: 46 }, (_, i) => {
      const ang = (Math.PI * 2 * i) / 46 + (Math.random() - 0.5) * 0.2;
      const spd = 2.2 + Math.random() * 5.2;
      return {
        x: cx, y: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        r: 1.5 + Math.random() * 2.2,
        col: i % 3 === 0 ? '#64d2ff' : (i % 3 === 1 ? '#bf5af2' : '#30d158')
      };
    });

    const t0 = performance.now();
    let skipped = false;
    const finish = () => {
      if (skipped) return;
      skipped = true;
      wrap.style.transition = 'opacity 360ms ease';
      wrap.style.opacity = '0';
      setTimeout(() => wrap.remove(), 380);
    };
    wrap.addEventListener('click', finish);

    function frame(now) {
      if (skipped) return;
      const dt = now - t0;
      const W = window.innerWidth, H = window.innerHeight;
      ctx.clearRect(0, 0, W, H);

      // Phase 1: Two hadrons accelerating to collide (0 - 650ms)
      if (dt < 650) {
        const p = dt / 650;
        const ease = p * p * p;
        const offset = (1 - ease) * Math.min(260, W * 0.34);
        const yArc = Math.sin(p * Math.PI) * 26;

        // Trails
        ctx.strokeStyle = 'rgba(10, 132, 255, 0.35)';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(cx - offset - 45, cy - yArc); ctx.lineTo(cx - offset, cy - yArc); ctx.stroke();
        ctx.strokeStyle = 'rgba(191, 90, 242, 0.35)';
        ctx.beginPath(); ctx.moveTo(cx + offset + 45, cy + yArc); ctx.lineTo(cx + offset, cy + yArc); ctx.stroke();

        // Particle A (Blue) & Particle B (Violet)
        [[cx - offset, cy - yArc, '#0a84ff'], [cx + offset, cy + yArc, '#bf5af2']].forEach(([x, y, col]) => {
          const g = ctx.createRadialGradient(x, y, 2, x, y, 24);
          g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, col); g.addColorStop(1, 'transparent');
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(x, y, 24, 0, Math.PI * 2); ctx.fill();
        });
      } else {
        // Phase 2 & 3: Collision shockwave + explosion -> Network Logo formation (650 - 2100ms)
        const p2 = Math.min(1, (dt - 650) / 550);
        const p3 = Math.min(1, Math.max(0, (dt - 950) / 750));
        const easeOut = 1 - Math.pow(1 - p3, 3);

        // Expanding shockwave ring
        if (p2 < 1) {
          ctx.strokeStyle = `rgba(100, 210, 255, ${(1 - p2) * 0.7})`;
          ctx.lineWidth = 2.5 * (1 - p2);
          ctx.beginPath();
          ctx.arc(cx, cy, 12 + p2 * 145, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Explosion sparks fading out
        if (dt < 1550) {
          const alpha = Math.max(0, 1 - (dt - 650) / 850);
          sparks.forEach(sp => {
            sp.x += sp.vx; sp.y += sp.vy;
            sp.vx *= 0.96; sp.vy *= 0.96;
            ctx.globalAlpha = alpha;
            ctx.fillStyle = sp.col;
            ctx.beginPath(); ctx.arc(sp.x, sp.y, sp.r, 0, Math.PI * 2); ctx.fill();
          });
          ctx.globalAlpha = 1;
        }

        // Network lines from central core to satellite nodes
        satellites.forEach((s, idx) => {
          const sx = cx + (s.tx - cx) * easeOut;
          const sy = cy + (s.ty - cy) * easeOut;
          ctx.strokeStyle = `rgba(10, 132, 255, ${0.55 * easeOut})`;
          ctx.lineWidth = 1.8;
          ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(sx, sy); ctx.stroke();

          if (idx % 2 === 0 && easeOut > 0.5) {
            const nxt = satellites[(idx + 1) % satellites.length];
            const nx = cx + (nxt.tx - cx) * easeOut;
            const ny = cy + (nxt.ty - cy) * easeOut;
            ctx.strokeStyle = `rgba(100, 210, 255, ${0.28 * easeOut})`;
            ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(nx, ny); ctx.stroke();
          }

          ctx.fillStyle = s.col;
          ctx.beginPath(); ctx.arc(sx, sy, s.r * easeOut, 0, Math.PI * 2); ctx.fill();
        });

        // Thick Central Core Node
        const coreR = 14 + Math.sin(p2 * Math.PI) * 5;
        const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, 42);
        glow.addColorStop(0, 'rgba(10, 132, 255, 0.75)');
        glow.addColorStop(1, 'transparent');
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(cx, cy, 42, 0, Math.PI * 2); ctx.fill();

        ctx.fillStyle = '#0a84ff';
        ctx.beginPath(); ctx.arc(cx, cy, coreR, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        // Brand title fade-in
        if (p3 > 0.25) {
          ctx.globalAlpha = Math.min(1, (p3 - 0.25) / 0.75);
          ctx.fillStyle = '#f5f5f7';
          ctx.font = '600 22px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('HADRON', cx, cy + 126);
          ctx.fillStyle = '#8e8e93';
          ctx.font = '500 11px "SF Mono", "JetBrains Mono", monospace';
          ctx.fillText('v0.6.0 · RED DE GESTIÓN INMOBILIARIA', cx, cy + 146);
          ctx.globalAlpha = 1;
        }
      }

      if (dt < 2250) {
        requestAnimationFrame(frame);
      } else {
        finish();
      }
    }
    requestAnimationFrame(frame);
  }

  window.HadronV6 = {
    taskFilterTab: 'hoy', // 'hoy' | 'pendientes' | 'completadas'
    calYear: new Date().getFullYear(),
    calMonth: new Date().getMonth(), // 0-11
    selectedDayIso: null,
    dailyQueue: [],
    dailyIndex: 0,
    dailyHiddenForToday: new Set(),

    init(app) {
      this.app = app;
      this.bindViewSelector();
      this.bindTaskFilterTabs();
      this.bindVisitReminderBtn();
      this.bindStorageOptimizerBtn();
      this.bindCalendarNav();
      this.overrideV5Hooks();
    },

    overrideV5Hooks() {
      if (!window.HadronV5) return;
      const self = this;

      // Override renderRightRail tasks filtering to support Hoy / Pendientes / Completadas
      const origRenderRail = window.HadronV5.renderRightRail.bind(window.HadronV5);
      window.HadronV5.renderRightRail = function () {
        origRenderRail();
        self.renderFilteredTasks();
      };

      // Override checkInAppNotifications with Once-Per-Day + Counter + Snooze 1h + Hide for Today
      window.HadronV5.checkInAppNotifications = function () {
        self.evaluateDailyReminders();
      };
    },

    // ---------- DAILY ONCE-PER-DAY REMINDERS (COUNTER + SNOOZE 1H + HIDE FOR TODAY) ----------
    evaluateDailyReminders() {
      const overlay = document.getElementById('goalsNotifOverlay');
      const body = document.getElementById('railGoalsBody');
      if (!overlay || !body) return;

      const today = todayIso();
      const now = Date.now();
      const shownDateKey = 'hadron_daily_brief_date';
      const alreadyShownToday = localStorage.getItem(shownDateKey) === today;

      const allTasks = (this.app.state.tasks || []).filter(t => !t.done && t.deadline);
      // Tasks due today (or overdue)
      const todayTasks = allTasks.filter(t => {
        if (this.dailyHiddenForToday.has(t.id)) return false;
        if (t.snoozeUntil && now < Number(t.snoozeUntil)) return false;
        const dPart = String(t.deadline).slice(0, 10);
        return dPart <= today;
      });

      // Only show on first launch of the day OR if a snoozed task woke back up
      const snoozedWoke = todayTasks.filter(t => t.snoozeUntil && now >= Number(t.snoozeUntil));
      const queue = !alreadyShownToday ? todayTasks : snoozedWoke;

      if (!queue.length) {
        if (!alreadyShownToday && this.app.state.tasks && this.app.state.tasks.length >= 0 && this.dailyHiddenForToday.size > 0) {
          localStorage.setItem(shownDateKey, today);
        }
        overlay.classList.add('hidden');
        overlay.classList.remove('flex');
        body.classList.remove('blur-sm', 'opacity-40');
        return;
      }

      const cur = queue[0];
      const total = queue.length;
      const { esc } = this.app;
      const isOverdue = new Date(cur.deadline).getTime() < now;
      const propNames = (cur.linkedProperties || []).map(c => window.HadronV5.getPropertyLabel(c)).join(', ');

      body.classList.add('blur-sm', 'opacity-40');
      overlay.classList.remove('hidden');
      overlay.classList.add('flex');
      overlay.innerHTML = `
        <div class="cu-notif-pulse w-full rounded-xl p-3 bg-[#1c1c1e]/95 border ${isOverdue ? 'border-[#ff453a]/60' : 'border-[#0a84ff]/60'} shadow-2xl space-y-2 text-center">
          <div class="flex items-center justify-between text-[10px]">
            <span class="font-bold uppercase tracking-wider ${isOverdue ? 'text-[#ff6961]' : 'text-[#64d2ff]'}">Tareas de hoy</span>
            <span class="font-mono-code px-1.5 py-0.5 rounded bg-white/10 text-white">1 de ${total}</span>
          </div>
          <div class="text-xs font-semibold text-white leading-snug">${esc(cur.title)}</div>
          ${propNames ? `<div class="text-[10px] text-[#64d2ff] truncate">${esc(propNames)}</div>` : ''}
          <div class="text-[10px] font-mono-code text-[#ff9f0a]">${esc(cur.deadline.replace('T', ' '))}</div>
          <div class="flex flex-wrap justify-center gap-1 pt-1">
            <button type="button" id="btnDailyComplete" class="cu-btn-green px-2 py-1 text-[10px] font-semibold">Completar</button>
            <button type="button" id="btnDailySnooze" class="cu-btn-primary px-2 py-1 text-[10px] font-semibold">+1 hora</button>
            <button type="button" id="btnDailyHide" class="cu-btn-secondary px-2 py-1 text-[10px]">Ocultar hoy</button>
          </div>
        </div>`;

      const markDoneIfEmpty = () => {
        const remaining = allTasks.filter(t => !t.done && !this.dailyHiddenForToday.has(t.id) && (!t.snoozeUntil || Date.now() >= Number(t.snoozeUntil)) && String(t.deadline).slice(0, 10) <= today);
        if (!remaining.length) localStorage.setItem(shownDateKey, today);
      };

      document.getElementById('btnDailyComplete')?.addEventListener('click', () => {
        cur.done = true;
        delete cur.snoozeUntil;
        this.app.markDirty();
        markDoneIfEmpty();
        window.HadronV5.renderRightRail();
        this.evaluateDailyReminders();
      });
      document.getElementById('btnDailySnooze')?.addEventListener('click', () => {
        cur.snoozeUntil = Date.now() + 60 * 60 * 1000;
        this.app.markDirty();
        markDoneIfEmpty();
        this.evaluateDailyReminders();
        this.app.toast('Recordatorio pospuesto 1 hora.', 'info');
      });
      document.getElementById('btnDailyHide')?.addEventListener('click', () => {
        this.dailyHiddenForToday.add(cur.id);
        delete cur.snoozeUntil;
        markDoneIfEmpty();
        this.evaluateDailyReminders();
      });
    },

    // ---------- TASK FILTER SUB-TABS (HOY | PENDIENTES | COMPLETADAS) ----------
    bindTaskFilterTabs() {
      document.querySelectorAll('.task-filter-btn').forEach(b => b.addEventListener('click', () => {
        this.taskFilterTab = b.dataset.taskFilter;
        document.querySelectorAll('.task-filter-btn').forEach(x => x.classList.toggle('active', x.dataset.taskFilter === this.taskFilterTab));
        this.renderFilteredTasks();
      }));
    },

    renderFilteredTasks() {
      const listEl = document.getElementById('railTasksList');
      if (!listEl) return;
      const today = todayIso();
      const all = (this.app.state.tasks || []).slice().sort((a, b) => String(a.deadline || '9999').localeCompare(String(b.deadline || '9999')));

      const hoyList = all.filter(t => !t.done && t.deadline && String(t.deadline).slice(0, 10) <= today);
      const pendList = all.filter(t => !t.done);
      const compList = all.filter(t => t.done);

      const setC = (id, n) => { const e = document.getElementById(id); if (e) e.textContent = String(n); };
      setC('cntTaskHoy', hoyList.length);
      setC('cntTaskPend', pendList.length);
      setC('cntTaskComp', compList.length);

      const shown = this.taskFilterTab === 'hoy' ? hoyList : (this.taskFilterTab === 'completadas' ? compList : pendList);
      const { esc } = this.app;
      const nowMs = Date.now();

      listEl.innerHTML = shown.length ? shown.map(t => {
        const dlMs = t.deadline ? new Date(t.deadline).getTime() : NaN;
        const isOverdue = !t.done && !isNaN(dlMs) && dlMs < nowMs;
        const cardCls = t.done ? 'bg-[#1c1c1e] border-white/5 opacity-55' : (isOverdue ? 'bg-[#ff453a]/12 border-[#ff453a]/60' : 'bg-[#242426] border-white/5');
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
                ${t.deadline ? `<span class="text-[10px] font-mono-code px-1.5 py-0.5 rounded ${isOverdue ? 'bg-[#ff453a]/25 text-[#ff6961] font-bold' : 'bg-[#0a84ff]/20 text-[#64d2ff]'}">${esc(t.deadline.replace('T', ' '))}</span>` : ''}
                ${propsArr.map(code => `<button type="button" data-jump-prop="${esc(code)}" class="text-[10px] px-1.5 py-0.5 rounded bg-white/10 hover:bg-[#0a84ff]/30 text-[#d1d1d6] hover:text-white truncate max-w-[180px]">${esc(window.HadronV5.getPropertyLabel(code))}</button>`).join('')}
                ${clientsArr.map(cn => `<span class="text-[10px] px-1.5 py-0.5 rounded bg-[#bf5af2]/20 text-[#d8b4fe]">${esc(cn)}</span>`).join('')}
              </div>
            </div>
            <button type="button" data-task-del="${esc(t.id)}" class="text-[#8e8e93] hover:text-[#ff453a] text-xs font-bold px-1">×</button>
          </div>`;
      }).join('') : `<p class="text-[11px] text-[#98989d] text-center py-6">Sin tareas en "${this.taskFilterTab}".</p>`;

      listEl.querySelectorAll('[data-task-toggle]').forEach(cb => cb.addEventListener('change', e => {
        const item = (this.app.state.tasks || []).find(x => x.id === e.target.dataset.taskToggle);
        if (item) { item.done = e.target.checked; this.app.markDirty(); this.renderFilteredTasks(); this.renderCalendar(); }
      }));
      listEl.querySelectorAll('[data-task-del]').forEach(b => b.addEventListener('click', () => {
        this.app.state.tasks = (this.app.state.tasks || []).filter(x => x.id !== b.dataset.taskDel);
        this.app.markDirty(); this.renderFilteredTasks(); this.renderCalendar();
      }));
      listEl.querySelectorAll('[data-jump-prop]').forEach(b => b.addEventListener('click', () => window.HadronV5.jumpToPropertyByCode(b.dataset.jumpProp)));
    },

    // ---------- VISIT CONTROL REMINDER BUTTON ----------
    bindVisitReminderBtn() {
      document.getElementById('btnAddVisitReminder')?.addEventListener('click', () => {
        const p = (this.app.state.properties || []).find(x => x.id === this.app.state.selectedId);
        if (!p) return this.app.toast('Seleccioná una propiedad primero.', 'warn');
        const nextWeek = new Date();
        nextWeek.setDate(nextWeek.getDate() + 7);
        const dl = `${nextWeek.getFullYear()}-${String(nextWeek.getMonth() + 1).padStart(2, '0')}-${String(nextWeek.getDate()).padStart(2, '0')}T10:00`;
        this.app.state.tasks = this.app.state.tasks || [];
        this.app.state.tasks.unshift({
          id: 'tsk_' + Date.now(),
          title: `Controlar visitas web y armar exposición — ${p.address || p.code}`,
          details: `Revisar clics y visitas de ${p.code} para generar informe de exposición al propietario (${(p.tracking && p.tracking.owner) || 'Sin especificar'}).`,
          deadline: dl,
          priority: 'Media',
          linkedProperties: [p.code],
          linkedClients: (p.tracking && p.tracking.owner) ? [p.tracking.owner] : [],
          done: false
        });
        this.app.markDirty();
        window.HadronV5.renderRightRail();
        this.renderCalendar();
        this.app.toast(`Recordatorio de control de visitas creado para el ${dl.slice(0, 10)}.`, 'success');
      });
    },

    // ---------- STORAGE OPTIMIZER BUTTON ----------
    bindStorageOptimizerBtn() {
      document.getElementById('btnOptimizeStorage')?.addEventListener('click', async () => {
        const outEl = document.getElementById('optimizeResultBox');
        try {
          if (outEl) { outEl.classList.remove('hidden'); outEl.textContent = 'Comprimiendo archivos obsoletos y compactando SQLite...'; }
          const r = await fetch('/api/storage/optimize', { method: 'POST' });
          const d = await r.json();
          if (!r.ok) throw new Error(d.detail || 'Error al optimizar');
          if (Array.isArray(d.properties) && this.app.state) {
            this.app.state.properties = d.properties;
            if (typeof this.app.renderAll === 'function') this.app.renderAll();
          }
          const msg = `Optimizado: ${d.before_mb} MB → ${d.after_mb} MB (Ahorrados ${d.saved_mb} MB · ${d.discarded_archived} descartadas · ${d.sold_archived} vendidas · ${d.backups_compressed} backups comprimidos).`;
          if (outEl) outEl.textContent = msg;
          this.app.toast(`Espacio optimizado: -${d.saved_mb} MB.`, 'success');
        } catch (err) {
          if (outEl) outEl.textContent = 'Error: ' + err.message;
          this.app.toast(err.message, 'error');
        }
      });
      document.getElementById('btnRevertOptimization')?.addEventListener('click', async () => {
        const outEl = document.getElementById('optimizeResultBox');
        try {
          if (outEl) { outEl.classList.remove('hidden'); outEl.textContent = 'Restaurando fotos archivadas desde archivo_frio/...'; }
          const r = await fetch('/api/storage/revert', { method: 'POST' });
          const d = await r.json();
          if (!r.ok) throw new Error(d.detail || 'Error al revertir optimización');
          if (Array.isArray(d.properties) && this.app.state) {
            this.app.state.properties = d.properties;
            if (typeof this.app.renderAll === 'function') this.app.renderAll();
          }
          const msg = d.restored_photos > 0
            ? `Optimización revertida: ${d.restored_photos} foto(s) recuperadas en ${d.restored_properties} propiedad(es) (${d.archives_processed} archivo(s) frío(s)).`
            : (d.message || 'No había fotos archivadas en frío pendientes de restaurar.');
          if (outEl) outEl.textContent = msg;
          this.app.toast(msg, d.restored_photos > 0 ? 'success' : 'info');
        } catch (err) {
          if (outEl) outEl.textContent = 'Error: ' + err.message;
          this.app.toast(err.message, 'error');
        }
      });
      document.getElementById('btnCleanupTexts')?.addEventListener('click', async () => {
        const outEl = document.getElementById('optimizeResultBox');
        try {
          if (outEl) { outEl.classList.remove('hidden'); outEl.textContent = 'Limpiando textos duplicados, pies de portal y etiquetas "Otros:"...'; }
          const r = await fetch('/api/storage/cleanup-texts', { method: 'POST' });
          const d = await r.json();
          if (!r.ok) throw new Error(d.detail || 'Error al limpiar textos');
          if (Array.isArray(d.properties) && this.app.state) {
            this.app.state.properties = d.properties;
            if (typeof this.app.renderAll === 'function') this.app.renderAll();
          }
          const msg = d.cleaned_properties > 0
            ? `Limpieza completada: ${d.cleaned_properties} propiedad(es) depuradas (descripciones, características y servicios).`
            : 'Todas las fichas de la cartera ya estaban limpias.';
          if (outEl) outEl.textContent = msg;
          this.app.toast(msg, d.cleaned_properties > 0 ? 'success' : 'info');
        } catch (err) {
          if (outEl) outEl.textContent = 'Error: ' + err.message;
          this.app.toast(err.message, 'error');
        }
      });
    },

    // ---------- VIEW SELECTOR (FICHAS | BASE DE DATOS | CALENDARIO) ----------
    bindViewSelector() {
      document.querySelectorAll('.view-mode-btn').forEach(b => b.addEventListener('click', () => {
        const mode = b.dataset.viewMode;
        this.app.state.viewMode = mode;
        document.querySelectorAll('.view-mode-btn').forEach(x => x.classList.toggle('active', x.dataset.viewMode === mode));
        document.getElementById('workspaceSplit')?.classList.toggle('hidden', mode !== 'split');
        document.getElementById('workspaceTable')?.classList.toggle('hidden', mode !== 'table');
        this.app.renderAll();
      }));
    },

    // ---------- FULL MONTHLY CALENDAR + WEEKLY SUMMARY + CHRONOLOGICAL COLUMN ----------
    bindCalendarNav() {
      document.getElementById('btnCalPrev')?.addEventListener('click', () => {
        this.calMonth--; if (this.calMonth < 0) { this.calMonth = 11; this.calYear--; }
        this.selectedDayIso = null; this.renderCalendar();
      });
      document.getElementById('btnCalNext')?.addEventListener('click', () => {
        this.calMonth++; if (this.calMonth > 11) { this.calMonth = 0; this.calYear++; }
        this.selectedDayIso = null; this.renderCalendar();
      });
      document.getElementById('btnCalToday')?.addEventListener('click', () => {
        const n = new Date(); this.calYear = n.getFullYear(); this.calMonth = n.getMonth();
        this.selectedDayIso = todayIso(); this.renderCalendar();
      });
    },

    renderCalendar() {
      const grid = document.getElementById('calendarGridBody');
      const titleEl = document.getElementById('calendarMonthTitle');
      const chronoEl = document.getElementById('calendarChronoList');
      if (!grid || !titleEl || !chronoEl) return;

      const { esc } = this.app;
      const monthNames = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
      titleEl.textContent = `${monthNames[this.calMonth]} ${this.calYear}`;

      const firstDay = new Date(this.calYear, this.calMonth, 1);
      const startOffset = (firstDay.getDay() + 6) % 7; // Monday=0
      const daysInMonth = new Date(this.calYear, this.calMonth + 1, 0).getDate();
      const today = todayIso();

      // Index events by YYYY-MM-DD
      const eventsByDay = {};
      const addEv = (iso, ev) => { if (!iso) return; eventsByDay[iso] = eventsByDay[iso] || []; eventsByDay[iso].push(ev); };

      (this.app.state.tasks || []).forEach(t => {
        const d = String(t.deadline || '').slice(0, 10);
        if (d) addEv(d, { kind: 'task', priority: t.priority || 'Media', done: t.done, title: t.title, time: String(t.deadline).slice(11, 16), props: t.linkedProperties || [] });
      });
      (this.app.state.inquiries || []).forEach(inq => {
        const d = String(inq.date || '').slice(0, 10);
        if (d) addEv(d, { kind: 'inquiry', title: `Consulta: ${inq.name} (${inq.channel})`, propCode: inq.propertyCode || '' });
      });
      (this.app.state.weekly_activity || []).forEach(wk => {
        (wk.actions || []).forEach(a => {
          const d = String(a.date || wk.weekStart || '').slice(0, 10);
          if (d) addEv(d, { kind: 'agenda', title: `${a.category}: ${a.action}`, tag: a.tag || '' });
        });
      });
      (this.app.state.properties || []).forEach(p => {
        const t = p.tracking || {};
        if (t.startDate) addEv(String(t.startDate).slice(0, 10), { kind: 'prop', title: `Inicio comercialización: ${p.address}`, propCode: p.code });
        if (t.endDate) addEv(String(t.endDate).slice(0, 10), { kind: 'prop', title: `Fin comercialización: ${p.address}`, propCode: p.code });
      });

      const cells = [];
      for (let i = 0; i < startOffset; i++) {
        cells.push({ html: '<div class="hadron-cal-day-cell rounded-xl bg-black/15 border border-white/5"></div>', count: 0 });
      }

      const prioBadge = (p) => p === 'Alta' ? 'bg-[#ff453a]/25 text-[#ff6961]' : (p === 'Media' ? 'bg-[#ff9f0a]/25 text-[#ff9f0a]' : 'bg-[#30d158]/20 text-[#30d158]');
      const prioDot = (p) => p === 'Alta' ? '#ff453a' : (p === 'Media' ? '#ff9f0a' : '#30d158');

      for (let day = 1; day <= daysInMonth; day++) {
        const iso = `${this.calYear}-${String(this.calMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const evs = eventsByDay[iso] || [];
        const tasksDay = evs.filter(e => e.kind === 'task');
        const inqsDay = evs.filter(e => e.kind === 'inquiry').length;
        const agDay = evs.filter(e => e.kind === 'agenda').length;
        const isToday = iso === today;
        const isPastDay = iso < today;
        const isSel = iso === this.selectedDayIso;

        const dotsHtml = [
          ...tasksDay.slice(0, 4).map(t => `<span style="width:6px;height:6px;border-radius:999px;background:${prioDot(t.priority)};display:inline-block;opacity:${(t.done || isPastDay) ? '0.4' : '1'}"></span>`),
          ...(inqsDay ? [`<span style="width:6px;height:6px;border-radius:999px;background:#30d158;display:inline-block;opacity:${isPastDay ? '0.4' : '1'}" title="Consultas"></span>`] : []),
          ...(agDay ? [`<span style="width:6px;height:6px;border-radius:999px;background:#bf5af2;display:inline-block;opacity:${isPastDay ? '0.4' : '1'}" title="Agenda Semanal"></span>`] : [])
        ].join('');

        const pastCls = isPastDay && !isSel ? 'hadron-past-activity' : '';
        cells.push({
          count: evs.length,
          html: `
          <button type="button" data-cal-day="${iso}" class="hadron-cal-day-cell ${pastCls} text-left p-1.5 rounded-xl border transition-all flex flex-col justify-between ${isSel ? 'bg-[#0a84ff]/20 border-[#0a84ff]' : (isToday ? 'bg-[#2c2c2e] border-[#0a84ff]/60' : (isPastDay ? 'bg-[#141416] border-white/5 hover:bg-[#1e1e21]' : 'bg-[#1c1c1e] border-white/10 hover:bg-[#242426]'))}">
            <div class="flex items-center justify-between w-full gap-0.5">
              <span class="text-[11px] font-mono-code font-bold ${isToday ? 'text-[#64d2ff]' : (isPastDay ? 'text-[#636366]' : 'text-[#d1d1d6]')}">${day}</span>
              <div class="flex gap-0.5 shrink-0">
                ${inqsDay ? `<span class="text-[8.5px] px-1 rounded bg-[#30d158]/20 text-[#30d158]" title="Consultas">${inqsDay}C</span>` : ''}
                ${agDay ? `<span class="text-[8.5px] px-1 rounded bg-[#bf5af2]/20 text-[#d8b4fe]" title="Agenda Semanal">${agDay}A</span>` : ''}
              </div>
            </div>
            <div class="hadron-cal-desktop-tasks space-y-0.5 w-full mt-1">
              ${tasksDay.slice(0, 3).map(t => `<div class="text-[9.5px] px-1 py-0.5 rounded truncate ${prioBadge(t.priority)} ${t.done ? 'line-through opacity-50' : ''}">${esc(t.title)}</div>`).join('')}
              ${tasksDay.length > 3 ? `<div class="text-[9px] text-[#98989d]">+${tasksDay.length - 3} más</div>` : ''}
            </div>
            <div class="hadron-cal-mobile-dots">${dotsHtml}</div>
          </button>`
        });
      }

      while (cells.length % 7 !== 0) {
        cells.push({ html: '<div class="hadron-cal-day-cell rounded-xl bg-black/15 border border-white/5"></div>', count: 0 });
      }

      // Sprint X: grilla directa de 7 columnas sin bloques de semanas
      grid.classList.remove('hadron-cal-weeks-container');
      grid.classList.add('hadron-cal-grid-flat');
      grid.innerHTML = cells.map(c => c.html).join('');
      grid.querySelectorAll('[data-cal-day]').forEach(b => b.addEventListener('click', () => {
        this.selectedDayIso = (this.selectedDayIso === b.dataset.calDay) ? null : b.dataset.calDay;
        this.renderCalendar();
      }));

      // Chronological right column (selected day or all days of current month)
      const nowObj = new Date();
      const nowHHMM = `${String(nowObj.getHours()).padStart(2, '0')}:${String(nowObj.getMinutes()).padStart(2, '0')}`;
      const monthPrefix = `${this.calYear}-${String(this.calMonth + 1).padStart(2, '0')}`;
      const sortedDays = Object.keys(eventsByDay)
        .filter(d => this.selectedDayIso ? d === this.selectedDayIso : d.startsWith(monthPrefix))
        .sort();

      const hdrEl = document.getElementById('calendarChronoTitle');
      if (hdrEl) hdrEl.textContent = this.selectedDayIso ? `Cronología del ${this.selectedDayIso}` : `Cronología de ${monthNames[this.calMonth]}`;

      chronoEl.innerHTML = sortedDays.length ? sortedDays.map(d => {
        const items = eventsByDay[d];
        const isPastDate = d < today;
        return `
          <div class="space-y-1.5 ${isPastDate ? 'hadron-past-activity' : ''}">
            <div class="text-[11px] font-mono-code font-bold ${isPastDate ? 'text-[#8e8e93]' : 'text-[#64d2ff]'} border-b border-white/10 pb-1 flex items-center justify-between">
              <span>${d}</span>
              ${isPastDate ? '<span class="text-[9px] font-sans font-normal uppercase tracking-wider text-[#636366]">Pasado</span>' : ''}
            </div>
            ${items.map(ev => {
              const isPastItem = isPastDate || (d === today && ev.time && ev.time < nowHHMM);
              const tagCol = ev.kind === 'task'
                ? (ev.priority === 'Alta' ? 'text-[#ff6961]' : (ev.priority === 'Media' ? 'text-[#ff9f0a]' : 'text-[#30d158]'))
                : (ev.kind === 'inquiry' ? 'text-[#30d158]' : (ev.kind === 'agenda' ? 'text-[#bf5af2]' : 'text-[#64d2ff]'));
              const linkCode = ev.propCode || (ev.props && ev.props[0]) || '';
              return `
                <div class="p-2 rounded-lg bg-black/30 border border-white/5 text-xs space-y-0.5 ${isPastItem && !isPastDate ? 'hadron-past-activity' : ''}">
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-semibold ${tagCol} ${ev.done ? 'line-through' : ''}">${esc(ev.title)}</span>
                    ${ev.time ? `<span class="text-[10px] font-mono-code text-[#8e8e93]">${esc(ev.time)}</span>` : ''}
                  </div>
                  ${linkCode ? `<button type="button" data-jump-prop="${esc(linkCode)}" class="text-[10px] text-[#64d2ff] hover:underline">${esc(window.HadronV5.getPropertyLabel(linkCode))} →</button>` : ''}
                </div>`;
            }).join('')}
          </div>`;
      }).join('') : '<p class="text-xs text-[#98989d] text-center py-8">Sin eventos registrados para este período.</p>';

      chronoEl.querySelectorAll('[data-jump-prop]').forEach(b => b.addEventListener('click', () => window.HadronV5.jumpToPropertyByCode(b.dataset.jumpProp)));
    }
  };
})();
