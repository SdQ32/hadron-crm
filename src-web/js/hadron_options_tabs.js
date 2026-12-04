/**
 * src-web/js/hadron_options_tabs.js
 * HADRON v1.2.0-nightly.2 — Organiza la ventana de Opciones en 3 pestañas temáticas compactas:
 *  - Sistema y Preferencias (Carpeta, Guardado, Gemini, Matrícula PDF Compartido, Sonido)
 *  - Apariencia y Temas (SOLO selector de temas y tipografía empresarial)
 *  - Compresión y Respaldos (Optimizador y Backups .ZIP)
 */
(function () {
  'use strict';

  function initOptionsTabs() {
    const modal = document.getElementById('optionsModal');
    if (!modal || modal.dataset.hadronTabbed) return;
    const card = modal.firstElementChild;
    if (!card) return;
    modal.dataset.hadronTabbed = '1';

    card.classList.add('max-h-[82dvh]', 'flex', 'flex-col', 'overflow-hidden');
    card.style.maxHeight = '82dvh';

    const header = card.firstElementChild;
    const blocks = Array.from(card.children).slice(1);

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
      if (!node || node.nodeType !== 1) return paneSistema;
      // 1. Sistema y Preferencias: Carpeta, Guardado, Gemini, Matrícula PDF, Sonido
      if (
        node.id === 'hadronSoundOptionsBox' ||
        node.querySelector('#workspacePathLabel') ||
        node.querySelector('#cfgBaseUrl') ||
        node.querySelector('#cfgApiKey') ||
        node.querySelector('#cfgBrokerAgency')
      ) {
        return paneSistema;
      }
      // 2. Compresión y Respaldos
      if (
        node.querySelector('#btnOptimizeStorage') ||
        node.querySelector('#btnOptBackupExport')
      ) {
        return paneRespaldos;
      }
      // 3. Apariencia y Temas (SOLO temas y tipografía)
      const id = (node.id || '').toLowerCase();
      const txt = (node.textContent || '').toLowerCase();
      if (
        id.includes('theme') || id.includes('font') ||
        node.querySelector('#hadronThemeSelect') ||
        node.querySelector('#hadronFontSelect') ||
        txt.includes('temas visuales') || txt.includes('tipografía')
      ) {
        return paneApariencia;
      }
      return paneSistema;
    };

    blocks.forEach((b) => classifyNode(b).appendChild(b));

    // Reubicar paneles inyectados dinámicamente (temas, tipografía, sonido)
    const sweepAppearanceNodes = () => {
      ['hadronThemeConfigBox', 'hadronThemeSettingsBlock', 'hadronFontSettingsBlock'].forEach((id) => {
        const el = document.getElementById(id);
        if (el && el.parentElement !== paneApariencia) paneApariencia.appendChild(el);
      });
      paneSistema.querySelectorAll('#cfgThemeSelect, #cfgFontSelect').forEach((sel) => {
        const wrap = sel.closest('#hadronThemeConfigBox, .cu-elevated');
        if (wrap && !wrap.querySelector('#cfgApiKey') && !wrap.querySelector('#cfgBaseUrl')) {
          paneApariencia.appendChild(wrap);
        }
      });
    };

    const obs = new MutationObserver((muts) => {
      for (const m of muts) {
        m.addedNodes.forEach((node) => {
          if (node.nodeType !== 1) return;
          if (node === tabBar || node === bodyWrap || node === header) return;
          classifyNode(node).appendChild(node);
        });
      }
      sweepAppearanceNodes();
    });
    obs.observe(card, { childList: true });
    setTimeout(sweepAppearanceNodes, 150);
    setTimeout(sweepAppearanceNodes, 600);
    document.getElementById('btnOpenOptions')?.addEventListener('click', () => setTimeout(sweepAppearanceNodes, 40));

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
