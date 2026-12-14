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
      <button type="button" class="cu-seg-btn px-3 py-1.5" data-opt-tab="atajos">⌨️ Atajos</button>
    `;

    const bodyWrap = document.createElement('div');
    bodyWrap.id = 'hadronOptionsScrollBody';
    bodyWrap.className = 'overflow-y-auto flex-1 pr-1 space-y-3 min-h-0';

    const panes = {
      general: document.createElement('div'),
      identidad: document.createElement('div'),
      apariencia: document.createElement('div'),
      respaldos: document.createElement('div'),
      atajos: document.createElement('div')
    };

    Object.entries(panes).forEach(([key, pane]) => {
      pane.dataset.optPane = key;
      pane.className = key === 'general' ? 'space-y-3' : 'hidden space-y-3';
      bodyWrap.appendChild(pane);
    });

    const renderKbd = (combo) => combo
      .split('+')
      .map((part) => `<kbd class="inline-flex items-center px-1.5 py-0.5 rounded-md bg-white/10 border border-white/15 font-mono-code text-[11px] font-semibold text-white shadow-sm">${part.trim()}</kbd>`)
      .join('<span class="text-[#8e8e93] mx-0.5 text-[10px]">+</span>');

    const shortcutGroups = [
      {
        title: 'Navegación y Búsqueda',
        accent: '#64d2ff',
        items: [
          { keys: ['Ctrl + K'], desc: 'Abrir o cerrar la Paleta de Comandos (búsqueda global)' },
          { keys: ['Alt + 1', 'Alt + 5'], desc: 'Saltar entre secciones principales (Propiedades, Calendario, CRM, Notas, Archivos)' },
          { keys: ['Ctrl + Tab'], desc: 'Pasar a la siguiente ficha o nota abierta' },
          { keys: ['Ctrl + Shift + Tab'], desc: 'Volver a la ficha o nota abierta anterior' },
          { keys: ['Ctrl + B'], desc: 'Mostrar u ocultar el panel lateral de Tareas (fuera de campos de texto)' },
          { keys: ['Esc'], desc: 'Cerrar menús desplegables, paleta de comandos o ventanas modales' }
        ]
      },
      {
        title: 'Fichas, Notas y Acciones',
        accent: '#30d158',
        items: [
          { keys: ['Ctrl + S'], desc: 'Guardar cambios inmediatamente (o guardar la nota activa)' },
          { keys: ['Ctrl + W'], desc: 'Cerrar la ficha o nota activa en la sección actual' },
          { keys: ['Clic ruedita'], desc: 'Cerrar cualquier pestaña abierta de Ficha o Nota con el botón central' },
          { keys: ['Alt + N'], desc: 'Crear un nuevo ítem en la sección activa (Propiedad, Nota, Cliente o Consulta)' }
        ]
      },
      {
        title: 'Editor de Notas y Listas',
        accent: '#bf5af2',
        items: [
          { keys: ['[['], desc: 'Enlazar propiedades, clientes, consultas u otras notas con autocompletado' },
          { keys: ['↑ / ↓', 'Enter'], desc: 'Navegar y elegir resultados en la Paleta de Comandos o enlaces de notas' }
        ]
      }
    ];

    panes.atajos.innerHTML = `
      <div class="cu-elevated p-4 space-y-4">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h3 class="text-sm font-bold text-white">Atajos de Teclado y Mouse</h3>
            <p class="text-[11px] text-[#98989d] mt-0.5">En macOS podés reemplazar <span class="font-mono-code text-[#d1d1d6]">Ctrl</span> por <span class="font-mono-code text-[#d1d1d6]">⌘ Cmd</span> en los atajos globales.</p>
          </div>
          <span class="text-[10px] font-mono-code px-2 py-0.5 rounded-full bg-white/10 text-[#64d2ff] border border-white/10">Productividad</span>
        </div>
        <div class="space-y-4">
          ${shortcutGroups.map((grp) => `
            <div class="space-y-2">
              <div class="flex items-center gap-2">
                <span class="w-2 h-2 rounded-full" style="background:${grp.accent};"></span>
                <span class="text-[11px] font-bold uppercase tracking-wider" style="color:${grp.accent};">${grp.title}</span>
                <div class="flex-1 h-px bg-white/10"></div>
              </div>
              <div class="divide-y divide-white/5 rounded-xl border border-white/10 bg-black/20 overflow-hidden">
                ${grp.items.map((it) => `
                  <div class="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                    <span class="text-[#e5e5ea] leading-snug">${it.desc}</span>
                    <div class="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                      ${it.keys.map((k) => renderKbd(k)).join('<span class="text-[#8e8e93] text-[10px]">…</span>')}
                    </div>
                  </div>
                `).join('')}
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;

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
