/**
 * src-web/js/hadron_alerts_audio.js
 * HADRON v1.1.5 — Motor de Sonido Sintetizado, Animaciones e Íconos de Alerta para Recordatorios.
 * 100% local y offline (Web Audio API, sin archivos MP3 externos).
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'hadron_sound_enabled';
  let audioCtx = null;
  const soundedKeys = new Set();

  function isSoundEnabled() {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw === null ? true : raw === 'true';
  }

  function setSoundEnabled(val) {
    localStorage.setItem(STORAGE_KEY, val ? 'true' : 'false');
  }

  function ensureAudioCtx() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  // Desbloquear Web Audio en la primera interacción del usuario
  ['pointerdown', 'keydown', 'touchstart'].forEach((ev) => {
    window.addEventListener(ev, () => { ensureAudioCtx(); }, { once: true, passive: true });
  });

  function playReminderChime(priority) {
    if (!isSoundEnabled()) return;
    const ctx = ensureAudioCtx();
    if (!ctx) return;

    const now = ctx.currentTime + 0.02;
    // Prioridad Alta: 3 notas ascendentes firmes; Media/Normal: campana ejecutiva suave de 2 tonos
    const notes = (priority === 'Alta')
      ? [
          { freq: 880, start: 0.0, dur: 0.22, gain: 0.16 },
          { freq: 1174.66, start: 0.16, dur: 0.22, gain: 0.16 },
          { freq: 1318.51, start: 0.32, dur: 0.42, gain: 0.18 }
        ]
      : [
          { freq: 659.25, start: 0.0, dur: 0.24, gain: 0.14 },
          { freq: 987.77, start: 0.18, dur: 0.42, gain: 0.15 }
        ];

    notes.forEach((n) => {
      try {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(n.freq, now + n.start);
        gain.gain.setValueAtTime(0.0001, now + n.start);
        gain.gain.exponentialRampToValueAtTime(n.gain, now + n.start + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + n.start);
        osc.stop(now + n.start + n.dur + 0.02);
      } catch (_) {}
    });
  }

  function injectAlertStyles() {
    if (document.getElementById('hadronAlertsCss')) return;
    const style = document.createElement('style');
    style.id = 'hadronAlertsCss';
    style.textContent = `
      @keyframes hadronBellRing {
        0%, 100% { transform: rotate(0deg) scale(1); }
        15% { transform: rotate(16deg) scale(1.12); }
        30% { transform: rotate(-14deg) scale(1.12); }
        45% { transform: rotate(10deg) scale(1.08); }
        60% { transform: rotate(-8deg) scale(1.05); }
        75% { transform: rotate(4deg) scale(1.02); }
      }
      @keyframes hadronAlertGlow {
        0%, 100% { box-shadow: 0 0 0 0 rgba(10, 132, 255, 0.35), 0 18px 40px rgba(0,0,0,0.45); }
        50% { box-shadow: 0 0 0 8px rgba(10, 132, 255, 0.0), 0 18px 45px rgba(10,132,255,0.28); }
      }
      @keyframes hadronAlertGlowUrgent {
        0%, 100% { box-shadow: 0 0 0 0 rgba(255, 69, 58, 0.45), 0 18px 40px rgba(0,0,0,0.45); }
        50% { box-shadow: 0 0 0 8px rgba(255, 69, 58, 0.0), 0 18px 45px rgba(255,69,58,0.32); }
      }
      .hadron-alert-bell-ring {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        animation: hadronBellRing 1.4s ease-in-out infinite;
        transform-origin: top center;
      }
      .cu-notif-pulse {
        animation: hadronAlertGlow 2.2s ease-in-out infinite;
      }
      .cu-notif-pulse.is-urgent {
        animation: hadronAlertGlowUrgent 1.6s ease-in-out infinite;
      }
    `;
    document.head.appendChild(style);
  }

  function notifyReminder(key, priority, title, body) {
    if (!key || soundedKeys.has(key)) return;
    soundedKeys.add(key);
    playReminderChime(priority || 'Media');
    // Enviar notificación nativa del sistema (Android, Windows, macOS y Linux)
    try {
      fetch('/api/notifications/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title || 'HADRON · Recordatorio',
          body: body || 'Tenés un recordatorio o evento pendiente.'
        })
      }).catch(() => {});
    } catch (_) {}
  }

  function injectOptionsSoundControl() {
    const modal = document.getElementById('optionsModal');
    if (!modal || document.getElementById('hadronSoundOptionsBox')) return;
    const container = modal.querySelector('.space-y-4, .space-y-5, form') || modal.firstElementChild;
    if (!container) return;

    const box = document.createElement('div');
    box.id = 'hadronSoundOptionsBox';
    box.className = 'cu-elevated p-3.5 rounded-xl flex flex-wrap items-center justify-between gap-2 border border-white/10';
    box.innerHTML = `
      <div>
        <div class="text-xs font-semibold text-white">🔔 Sonido de Recordatorios y Alertas</div>
        <div class="text-[11px] text-[#98989d]">Reproduce una campana ejecutiva local al vencer tareas o eventos.</div>
      </div>
      <div class="flex items-center gap-2">
        <label class="inline-flex items-center gap-1.5 text-xs text-white cursor-pointer">
          <input id="chkHadronSoundEnabled" type="checkbox" ${isSoundEnabled() ? 'checked' : ''} class="accent-[#0a84ff]" />
          <span>Activado</span>
        </label>
        <button id="btnTestReminderSound" type="button" class="cu-btn-secondary px-2.5 py-1 text-xs font-semibold">🔔 Probar sonido</button>
      </div>
    `;
    container.appendChild(box);

    document.getElementById('chkHadronSoundEnabled').addEventListener('change', (e) => {
      setSoundEnabled(Boolean(e.target.checked));
    });
    document.getElementById('btnTestReminderSound').addEventListener('click', () => {
      playReminderChime('Alta');
    });
  }

  function init() {
    injectAlertStyles();
    injectOptionsSoundControl();
    // Evaluación periódica cada 60s para disparar alertas a tiempo si la app queda abierta
    setInterval(() => {
      if (window.HadronV6 && typeof window.HadronV6.evaluateDailyReminders === 'function') {
        window.HadronV6.evaluateDailyReminders();
      }
    }, 60000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.HadronAlerts = {
    isSoundEnabled,
    setSoundEnabled,
    playReminderChime,
    notifyReminder
  };
})();
