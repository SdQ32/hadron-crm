/**
 * src-web/js/hadron_options_tabs.js
 * HADRON v1.2.0-nightly.1 — Organiza la ventana de Opciones en 3 pestañas temáticas compactas
 * (Sistema y Preferencias | Apariencia y Temas | Compresión y Respaldos) evitando el scroll de toda la app.
 */
(function () {
  'use strict';

  function initOptionsTabs() {
    const modal = document.getElementById('optionsModal');
    if (!modal || modal.dataset.hadronTabbed) return;
    const card = modal.firstElementChild;
    if (!card) return;
    modal.dataset.hadronTabbed = '1';

    // Mantener la ventana compacta y con scroll interno exclusivo del contenido
    card.classList.add('max-h-[84dvh]', 'flex', 'flex-col', 'overflow-hidden');
    card.style.maxHeight = '84dvh';

    const header = card.firstElementChild;
    const blocks = Array.from(card.children).slice(1);

    // Crear barra de pestañas
    const tabBar = document.createElement('div');
    tabBar.id = 'hadronOptionsTabBar';
    tabBar.className = 'cu-segmented inline-flex flex-wrap gap-1 text-xs font-semibold shrink-0';
    tabBar.innerHTML = `
      <button type="button" class="cu-seg-btn active px-3 py-1.5" data-opt-tab="sistema">⚙️ Sistema y Preferencias</button>
      <button type="button" class="cu-seg-btn px-3 py-1.5" data-opt-tab="apariencia">🎨 Apariencia y Temas</button>
      <button type="button" class="cu-seg-btn px-3 py-1.5" data-opt-tab="respaldos">💾 Compresión y Respaldos</button>
    `;

    const bodyWrap = document.createElement('div');
    bodyWrap.id = 'hadronOptionsScrollBody';
    bodyWrap.className = 'overflow-y-auto flex-1 pr-1 space-y-3 min-h-0';

    const paneSistema = document.createElement('div');
    paneSistema.dataset.optPane = 'sistema';
    paneSistema.className = 'space-y-3';

    const paneApariencia = document.createElement('div');
    paneApariencia.dataset.optPane = 'apariencia';
    paneApariencia.className = 'hidden space-y-3';

    const paneRespaldos = document.createElement('div');
    paneRespaldos.dataset.optPane = 'respaldos';
    paneRespaldos.className = 'hidden space-y-3';

    bodyWrap.appendChild(paneSistema);
    bodyWrap.appendChild(paneApariencia);
    bodyWrap.appendChild(paneRespaldos);

    const classifyNode = (node) => {
      if (!node || !node.id && !node.textContent) return paneSistema;
      const id = node.id || '';
      const txt = (node.textContent || '').toLowerCase();
      if (
        id.includes('Theme') || id.includes('Font') ||
        txt.includes('apariencia') || txt.includes('temas visuales') || txt.includes('tipografía')
      ) {
        return paneApariencia;
      }
      if (
        txt.includes('compresión') || txt.includes('respaldos manuales') ||
        node.querySelector('#btnOptimizeStorage') || node.querySelector('#btnOptBackupExport')
      ) {
        return paneRespaldos;
      }
      return paneSistema;
    };

    blocks.forEach((b) => {
      classifyNode(b).appendChild(b);
    });

    // Reubicar dinámicamente paneles inyectados después (ej. temas, tipografía, sonido)
    const obs = new MutationObserver((muts) => {
      for (const m of muts) {
        m.addedNodes.forEach((node) => {
          if (node.nodeType !== 1) return;
          if (node === tabBar || node === bodyWrap || node === header) return;
          classifyNode(node).appendChild(node);
        });
      }
    });
    obs.observe(card, { childList: true });

    header.insertAdjacentElement('afterend', tabBar);
    tabBar.insertAdjacentElement('afterend', bodyWrap);

    tabBar.querySelectorAll('[data-opt-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.optTab;
        tabBar.querySelectorAll('[data-opt-tab]').forEach((b) => b.classList.toggle('active', b === btn));
        [paneSistema, paneApariencia, paneRespaldos].forEach((p) => {
          p.classList.toggle('hidden', p.dataset.optPane !== target);
        });
        bodyWrap.scrollTop = 0;
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(initOptionsTabs, 80));
  } else {
    setTimeout(initOptionsTabs, 80);
  }
})();
