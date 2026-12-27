/**
 * src-web/js/features/properties/database_table.js
 * HADRON — Fase 3 (SPEC_03): Renderizado de la tabla de propiedades (fallback base cuando HadronV65 no está activo).
 */
(function () {
  'use strict';

  function esc(s) {
    return window.HadronUtils
      ? window.HadronUtils.esc(s)
      : String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function renderDatabaseTable(ctx) {
    if (window.HadronV65) {
      window.HadronV65.renderEnrichedDatabaseTable();
      return;
    }
    const { state, matchesPriceFilter, computeMetrics, getSplitPrices, markDirty, renderAll } = ctx || {};
    if (!state) return;

    const searchEl = document.getElementById('tableSearch');
    const curEl = document.getElementById('tableFilterCurrency');
    const minEl = document.getElementById('tableFilterMin');
    const maxEl = document.getElementById('tableFilterMax');
    const body = document.getElementById('dbTableBody');
    if (!body) return;

    const q = ((searchEl && searchEl.value) || '').trim().toLowerCase();
    const curF = (curEl && curEl.value) || 'ALL';
    const minF = ((minEl && minEl.value) || '').trim();
    const maxF = ((maxEl && maxEl.value) || '').trim();

    body.innerHTML = '';
    (state.properties || []).filter((p) => {
      if (matchesPriceFilter && !matchesPriceFilter(p, curF, minF, maxF)) return false;
      if (!q) return true;
      return `${p.code} ${p.address} ${p.location} ${(p.tracking && p.tracking.owner) || ''}`.toLowerCase().includes(q);
    }).forEach((p) => {
      const m = computeMetrics(p);
      const sp = getSplitPrices(p);
      const tr = document.createElement('tr');
      tr.className = 'hover:bg-white/5';
      const originLbl = window.HadronResolvePropertyOrigin
        ? window.HadronResolvePropertyOrigin(p)
        : (p.propertyOrigin || 'Vendedor directo');
      const originCls = originLbl === 'Inmobiliaria propia'
        ? 'bg-[#30d158]/20 text-[#30d158]'
        : (originLbl === 'Red de corredores' ? 'bg-[#0a84ff]/20 text-[#64d2ff]' : 'bg-[#ff9f0a]/20 text-[#ff9f0a]');
      const originShort = originLbl === 'Inmobiliaria propia'
        ? 'Propia'
        : (originLbl === 'Red de corredores' ? 'Red' : 'Directo');
      window._hadronSelectedPropIds = window._hadronSelectedPropIds || new Set();
      const isChecked = window._hadronSelectedPropIds.has(p.id);

      tr.innerHTML = `
        <td class="py-2.5 px-2 text-center"><input type="checkbox" data-prop-sel="${esc(p.id)}" class="accent-[#0a84ff]" ${isChecked ? 'checked' : ''} /></td>
        <td class="py-2.5 px-3 font-mono-code font-bold text-[#64d2ff] whitespace-nowrap"><div>${esc(p.code)}</div><span class="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-sans font-semibold ${originCls}">${originShort}</span></td>
        <td class="py-2.5 px-3 text-[#d1d1d6]">${esc((p.tracking && p.tracking.owner) || '—')}</td>
        <td class="py-2.5 px-3"><div class="font-semibold text-white">${esc(p.address)}</div><div class="text-[11px] text-[#98989d]">${esc(p.location)}</div></td>
        <td class="py-2.5 px-3 text-right font-mono-code whitespace-nowrap text-[#30d158] font-semibold">${sp.usd > 0 ? 'U$D ' + sp.usd.toLocaleString('es-AR') : '—'}</td>
        <td class="py-2.5 px-3 text-right font-mono-code whitespace-nowrap text-[#64d2ff] font-semibold">${sp.ars > 0 ? '$ ' + sp.ars.toLocaleString('es-AR') : '—'}</td>
        <td class="py-2.5 px-3"><select data-tbl-mp="${esc(p.id)}" class="cu-input px-2 py-1 text-xs"><option value="Pendiente" ${p.mpStatus === 'Pendiente' ? 'selected' : ''}>Pendiente</option><option value="Publicado" ${p.mpStatus === 'Publicado' ? 'selected' : ''}>Publicado</option><option value="Pausado" ${p.mpStatus === 'Pausado' ? 'selected' : ''}>Pausado</option><option value="Vendido" ${p.mpStatus === 'Vendido' ? 'selected' : ''}>Vendido</option></select></td>
        <td class="py-2.5 px-3 text-[#d1d1d6]">${esc((p.tracking && p.tracking.marketStatus) || 'Activa')}</td>
        <td class="py-2.5 px-3 text-right font-mono-code">${m.totalDays}</td>
        <td class="py-2.5 px-3 text-right font-mono-code">${m.totalVisits}</td>
        <td class="py-2.5 px-3 text-right font-mono-code font-semibold text-[#30d158]">${m.totalInq}</td>
        <td class="py-2.5 px-3 text-right font-mono-code">${m.totalShowings}</td>
        <td class="py-2.5 px-3 text-center font-mono-code">${(p.photos || []).filter((x) => x.included).length}</td>
        <td class="py-2.5 px-3 whitespace-nowrap space-x-2">
          <button type="button" data-open-id="${esc(p.id)}" class="text-[#0a84ff] font-semibold hover:underline">Abrir</button>
          <a href="${esc(p.url || '#')}" target="_blank" rel="noopener noreferrer" class="text-[#98989d] hover:text-white">Web</a>
        </td>`;
      body.appendChild(tr);
    });

    body.querySelectorAll('[data-open-id]').forEach((b) => {
      b.addEventListener('click', () => {
        if (window.HadronPropTabs) {
          window.HadronPropTabs.open(b.dataset.openId, { switchToSplit: true });
        } else {
          state.selectedId = b.dataset.openId;
          state.viewMode = 'split';
          renderAll();
        }
      });
    });

    body.querySelectorAll('[data-tbl-mp]').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const p = state.properties.find((x) => x.id === e.target.dataset.tblMp);
        if (p) {
          p.mpStatus = e.target.value;
          markDirty();
          renderAll();
        }
      });
    });
  }

  window.HadronPropertiesTable = { renderDatabaseTable };
})();
