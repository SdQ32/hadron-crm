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
      window.addEventListener('scroll', hideTip, true);
    })();
