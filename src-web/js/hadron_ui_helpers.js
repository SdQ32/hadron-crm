/**
 * static/js/hadron_ui_helpers.js — HADRON v0.9.0 Floating Help Tooltip Controller
 */
(function () {
      const tip = document.getElementById('hadronHelpTooltip');
      if (!tip) return;
      let activeBtn = null;
      function positionTip(btn) {
        const rect = btn.getBoundingClientRect();
        tip.style.left = '0px';
        tip.style.top = '0px';
        const tw = tip.offsetWidth || 280;
        const th = tip.offsetHeight || 50;
        let left = rect.left + rect.width / 2 - tw / 2;
        left = Math.max(12, Math.min(left, window.innerWidth - tw - 12));
        let top = rect.bottom + 8;
        if (top + th > window.innerHeight - 12) {
          top = Math.max(12, rect.top - th - 8);
        }
        tip.style.left = Math.round(left) + 'px';
        tip.style.top = Math.round(top) + 'px';
      }
      function showTip(btn) {
        const msg = btn && btn.getAttribute('data-help');
        if (!msg) return;
        activeBtn = btn;
        tip.textContent = msg;
        tip.classList.add('visible');
        positionTip(btn);
      }
      function hideTip() {
        activeBtn = null;
        tip.classList.remove('visible');
      }
      document.addEventListener('mouseover', (e) => {
        const btn = e.target && e.target.closest && e.target.closest('.cu-help-btn');
        if (btn) showTip(btn);
      });
      document.addEventListener('mouseout', (e) => {
        const btn = e.target && e.target.closest && e.target.closest('.cu-help-btn');
        if (btn && btn === activeBtn) hideTip();
      });
      document.addEventListener('focusin', (e) => {
        const btn = e.target && e.target.closest && e.target.closest('.cu-help-btn');
        if (btn) showTip(btn);
      });
      document.addEventListener('focusout', (e) => {
        const btn = e.target && e.target.closest && e.target.closest('.cu-help-btn');
        if (btn && btn === activeBtn) hideTip();
      });
      document.addEventListener('click', (e) => {
        const btn = e.target && e.target.closest && e.target.closest('.cu-help-btn');
        if (btn) {
          e.preventDefault();
          e.stopPropagation();
          if (activeBtn === btn && tip.classList.contains('visible')) hideTip();
          else showTip(btn);
        } else if (activeBtn) {
          hideTip();
        }
      });
      window.addEventListener('scroll', hideTip, true);
    })();


// HADRON v1.0.2 — Validador estricto de Teléfono / WhatsApp (solo números, + inicial, espacios, guiones y paréntesis)
(function () {
  'use strict';
  const PHONE_IDS = ['clPhone', 'inqPhone', 'edInqPhone', 'edClPhone'];

  function sanitizePhoneValue(raw) {
    let s = String(raw || '').replace(/[^0-9+\-\s()]/g, '');
    // Permitir '+' únicamente al inicio
    const hasLeadingPlus = s.startsWith('+');
    s = s.replace(/\+/g, '');
    if (hasLeadingPlus) s = '+' + s;
    return s;
  }

  function isValidPhone(raw) {
    const s = String(raw || '').trim();
    if (!s) return true;
    const digits = s.replace(/\D/g, '');
    return digits.length >= 7 && digits.length <= 16;
  }

  function attachPhoneGuards() {
    PHONE_IDS.forEach((id) => {
      const el = document.getElementById(id);
      if (!el || el.dataset.phoneGuarded === '1') return;
      el.dataset.phoneGuarded = '1';
      el.setAttribute('type', 'tel');
      el.setAttribute('inputmode', 'tel');
      if (!el.getAttribute('placeholder') || el.getAttribute('placeholder').toLowerCase().includes('tel')) {
        el.setAttribute('placeholder', 'Ej.: +54 9 341 217-3959');
      }
      el.addEventListener('input', () => {
        const clean = sanitizePhoneValue(el.value);
        if (el.value !== clean) el.value = clean;
        el.style.borderColor = '';
      });
      el.addEventListener('blur', () => {
        if (!isValidPhone(el.value)) {
          el.style.borderColor = '#ff453a';
          el.title = 'Ingresá un número telefónico válido (ej.: +54 9 341 217-3959)';
        } else {
          el.style.borderColor = '';
          el.title = '';
        }
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', attachPhoneGuards);
  } else {
    attachPhoneGuards();
  }

  /**
   * Cierre seguro al hacer clic en el fondo (backdrop) de una ventana flotante.
   * Solo cierra el modal si el gesto inició (`pointerdown`) Y terminó (`click`)
   * directamente sobre el backdrop, evitando cierres accidentales al seleccionar texto
   * o estirar un cuadro de texto (textarea) y soltar el mouse fuera de la ventana.
   */
  window.bindSafeBackdropClose = function bindSafeBackdropClose(backdropEl, onClose) {
    if (!backdropEl || typeof onClose !== 'function') return;
    let startedOnBackdrop = false;
    backdropEl.addEventListener('pointerdown', (e) => {
      startedOnBackdrop = (e.target === backdropEl);
    });
    backdropEl.addEventListener('click', (e) => {
      if (startedOnBackdrop && e.target === backdropEl) {
        startedOnBackdrop = false;
        onClose();
      } else {
        startedOnBackdrop = false;
      }
    });
  };

})();
