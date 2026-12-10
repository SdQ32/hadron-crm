/**
 * src-web/js/hadron_options_tabs.js
 * HADRON v1.3.0-nightly.10 — Organiza la ventana de Opciones en 4 pestañas por frecuencia de uso:
 *  1. General y Uso Diario (Live Preview, Autoguardado, Sonido y Alertas, Guardar ahora)
 *  2. Identidad e Integraciones (Matrícula PDF Ley 13.154, Gemini IA, Dominio, Carpeta local)
 *  3. Apariencia (Temas visuales y tipografía)
 *  4. Respaldos y Mantenimiento (Backups .ZIP, Restauración, Recuperación selectiva y Compresión)
 */
(function () {
  'use strict';

  function initOptionsTabs() {
    const modal = document.getElementById('optionsModal');
    if (!modal || modal.dataset.hadronTabbed) return;
    const card = modal.firstElementChild;
    if (!card) return;
    modal.dataset.hadronTabbed = '1';

    card.classList.add('max-h-[84dvh]', 'flex', 'flex-col', 'overflow-hidden');
    card.style.maxHeight = '84dvh';

    const header = card.firstElementChild;
    const footer = document.getElementById('optionsModalFooter');
    const blocks = Array.from(card.children).slice(1).filter((el) => el !== footer);

    const tabBar = document.createElement('div');
    tabBar.id = 'hadronOptionsTabBar';
    tabBar.className = 'cu-segmented inline-flex flex-wrap gap-1 text-xs font-semibold shrink-0';
    tabBar.innerHTML = `
      <button type="button" class="cu-seg-btn active px-3 py-1.5" data-opt-tab="general">⚡ General</button>
      <button type="button" class="cu-seg-btn px-3 py-1.5" data-opt-tab="identidad">🪪 Identidad e IA</button>
      <button type="button" class="cu-seg-btn px-3 py-1.5" data-opt-tab="apariencia">🎨 Apariencia</button>
      <button type="button" class="cu-seg-btn px-3 py-1.5" data-opt-tab="respaldos">💾 Respaldos</button>
    `;

    const bodyWrap = document.createElement('div');
    bodyWrap.id = 'hadronOptionsScrollBody';
    bodyWrap.className = 'overflow-y-auto flex-1 pr-1 space-y-3 min-h-0';

    const panes = {
      general: document.createElement('div'),
      identidad: document.createElement('div'),
      apariencia: document.createElement('div'),
      respaldos: document.createElement('div')
    };

    Object.entries(panes).forEach(([key, pane]) => {
      pane.dataset.optPane = key;
      pane.className = key === 'general' ? 'space-y-3' : 'hidden space-y-3';
      bodyWrap.appendChild(pane);
    });

    const classifyNode = (node) => {
      if (!node || node.nodeType !== 1) return panes.general;
      const explicitGroup = node.dataset ? node.dataset.optGroup : '';
      if (explicitGroup && panes[explicitGroup]) return panes[explicitGroup];

      // 1. General y Uso Diario (Live Preview, Autoguardado, Sonido, Guardar ahora)
      if (
        node.id === 'hadronSoundOptionsBox' ||
        node.querySelector('#optNotesLivePreview') ||
        node.querySelector('#cfgAutosave') ||
        node.querySelector('#btnSaveNow')
      ) {
        return panes.general;
      }
      // 2. Identidad e Integraciones (Matrícula PDF, Gemini IA, Dominio, Carpeta local)
      if (
        node.querySelector('#cfgBrokerAgency') ||
        node.querySelector('#cfgApiKey') ||
        node.querySelector('#cfgBaseUrl') ||
        node.querySelector('#workspacePathLabel')
      ) {
        return panes.identidad;
      }
      // 3. Respaldos y Mantenimiento (Backups .ZIP y Compresión)
      if (
        node.querySelector('#btnOptimizeStorage') ||
        node.querySelector('#btnOptBackupExport')
      ) {
        return panes.respaldos;
      }
      // 4. Apariencia (Temas y tipografía)
      const id = (node.id || '').toLowerCase();
      const txt = (node.textContent || '').toLowerCase();
      if (
        id.includes('theme') || id.includes('font') ||
        node.querySelector('#hadronThemeSelect') ||
        node.querySelector('#hadronFontSelect') ||
        txt.includes('temas visuales') || txt.includes('tipografía')
      ) {
        return panes.apariencia;
      }
      return panes.general;
    };

    blocks.forEach((b) => classifyNode(b).appendChild(b));

    const sweepDynamicNodes = () => {
      ['hadronThemeConfigBox', 'hadronThemeSettingsBlock', 'hadronFontSettingsBlock'].forEach((id) => {
        const el = document.getElementById(id);
        if (el && el.parentElement !== panes.apariencia) panes.apariencia.appendChild(el);
      });
      const soundBox = document.getElementById('hadronSoundOptionsBox');
      if (soundBox && soundBox.parentElement !== panes.general) panes.general.appendChild(soundBox);

      bodyWrap.querySelectorAll('#cfgThemeSelect, #cfgFontSelect').forEach((sel) => {
        const wrap = sel.closest('#hadronThemeConfigBox, .cu-elevated');
        if (wrap && !wrap.querySelector('#cfgApiKey') && !wrap.querySelector('#cfgBaseUrl')) {
          panes.apariencia.appendChild(wrap);
        }
      });
    };

    const obs = new MutationObserver((muts) => {
      for (const m of muts) {
        m.addedNodes.forEach((node) => {
          if (node.nodeType !== 1) return;
          if (node === tabBar || node === bodyWrap || node === header || node === footer) return;
          classifyNode(node).appendChild(node);
        });
      }
      sweepDynamicNodes();
    });
    obs.observe(card, { childList: true });
    setTimeout(sweepDynamicNodes, 150);
    setTimeout(sweepDynamicNodes, 600);
    document.getElementById('btnOpenOptions')?.addEventListener('click', () => setTimeout(sweepDynamicNodes, 40));

    header.insertAdjacentElement('afterend', tabBar);
    tabBar.insertAdjacentElement('afterend', bodyWrap);

    tabBar.querySelectorAll('[data-opt-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.optTab;
        tabBar.querySelectorAll('[data-opt-tab]').forEach((b) => b.classList.toggle('active', b === btn));
        Object.entries(panes).forEach(([key, p]) => {
          p.classList.toggle('hidden', key !== target);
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
