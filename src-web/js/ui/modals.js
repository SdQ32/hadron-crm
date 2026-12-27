/**
 * src-web/js/ui/modals.js
 * HADRON — Fase 2 (SPEC_03): Tooltips flotantes de ayuda, validador de teléfono,
 * cierre seguro de backdrops, modal de confirmación interno (`HadronConfirm`) y toasts (`HadronToast`).
 */
(function () {
  'use strict';

  const tip = document.getElementById('hadronHelpTooltip');
  if (tip) {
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
  }

  // Validador estricto de Teléfono / WhatsApp (solo números, + inicial, espacios, guiones y paréntesis)
  const PHONE_IDS = ['clPhone', 'inqPhone', 'edInqPhone', 'edClPhone'];

  function sanitizePhoneValue(raw) {
    let s = String(raw || '').replace(/[^0-9+\-\s()]/g, '');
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
        el.setAttribute('placeholder', 'Ej.: +54 9 11 5555-0199');
      }
      el.addEventListener('input', () => {
        const clean = sanitizePhoneValue(el.value);
        if (el.value !== clean) el.value = clean;
        el.style.borderColor = '';
      });
      el.addEventListener('blur', () => {
        if (!isValidPhone(el.value)) {
          el.style.borderColor = '#ff453a';
          el.title = 'Ingresá un número telefónico válido (ej.: +54 9 11 5555-0199)';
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
   * directamente sobre el backdrop.
   */
  window.bindSafeBackdropClose = function bindSafeBackdropClose(backdropEl, onClose) {
    if (!backdropEl || typeof onClose !== 'function') return;
    let startedOnBackdrop = false;
    backdropEl.addEventListener('pointerdown', (e) => {
      startedOnBackdrop = e.target === backdropEl;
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

  window.HadronToast = function (msg, type = 'info') {
    const box = document.getElementById('toastBox');
    if (!box) return;
    const colors = {
      info: 'bg-[#2c2c2e] border-white/15 text-white',
      success: 'bg-[#1c3323] border-[#30d158]/40 text-[#30d158]',
      warn: 'bg-[#332914] border-[#ff9f0a]/40 text-[#ff9f0a]',
      error: 'bg-[#3a1917] border-[#ff453a]/40 text-[#ff6961]'
    };
    const el = document.createElement('div');
    el.className = `${colors[type] || colors.info} border px-4 py-2.5 rounded-xl shadow-2xl text-xs font-medium backdrop-blur-md`;
    el.textContent = String(msg || '');
    box.appendChild(el);
    setTimeout(() => el.remove(), 4200);
  };

  // Modal flotante interno de confirmación (reemplaza window.confirm nativo en WebView2/Tauri)
  window.HadronConfirm = function (title, message, okLabel = 'Eliminar', isDanger = true) {
    return new Promise((resolve) => {
      const modal = document.getElementById('hadronConfirmModal');
      const titleEl = document.getElementById('hadronConfirmTitle');
      const msgEl = document.getElementById('hadronConfirmMessage');
      const btnOk = document.getElementById('btnHadronConfirmOk');
      const btnCancel = document.getElementById('btnHadronConfirmCancel');
      const btnClose = document.getElementById('btnHadronConfirmClose');
      if (!modal || !btnOk || !btnCancel) {
        resolve(false);
        return;
      }
      if (titleEl) titleEl.textContent = title || 'Confirmar acción';
      if (msgEl) msgEl.textContent = message || '';
      btnOk.textContent = okLabel || 'Confirmar';
      btnOk.className = isDanger
        ? 'px-4 py-1.5 rounded-lg bg-[#ff453a] hover:bg-[#ff5e54] text-white text-xs font-semibold transition'
        : 'cu-btn-primary px-4 py-1.5 text-xs font-semibold';

      let settled = false;
      const finish = (val) => {
        if (settled) return;
        settled = true;
        modal.classList.add('hidden');
        modal.classList.remove('flex');
        btnOk.removeEventListener('click', onOk);
        btnCancel.removeEventListener('click', onCancel);
        if (btnClose) btnClose.removeEventListener('click', onCancel);
        modal.removeEventListener('mousedown', onBackdrop);
        document.removeEventListener('keydown', onKey);
        resolve(val);
      };
      const onOk = () => finish(true);
      const onCancel = () => finish(false);
      const onBackdrop = (e) => { if (e.target === modal) finish(false); };
      const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); finish(false); } };

      btnOk.addEventListener('click', onOk);
      btnCancel.addEventListener('click', onCancel);
      if (btnClose) btnClose.addEventListener('click', onCancel);
      modal.addEventListener('mousedown', onBackdrop);
      document.addEventListener('keydown', onKey);

      modal.classList.remove('hidden');
      modal.classList.add('flex');
      requestAnimationFrame(() => btnCancel.focus());
    });
  };
})();
