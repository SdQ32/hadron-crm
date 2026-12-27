/**
 * src-web/js/features/properties/metrics.js
 * HADRON — Fase 2 (SPEC_03): Módulo de dominio puro para precios, filtros y métricas de exposición de propiedades.
 */
(function () {
  'use strict';

  function daysBetween(d1, d2) {
    if (!d1 || !d2) return 0;
    const diff = Math.round((new Date(d2 + 'T00:00:00') - new Date(d1 + 'T00:00:00')) / 86400000);
    return isNaN(diff) ? 0 : Math.max(0, diff);
  }

  function getSplitPrices(p) {
    let usd = Number(p && p.priceUsd) || 0;
    let ars = Number(p && p.priceArs) || 0;
    if (!usd && !ars && p) {
      const raw = String(p.price || '');
      const digits = Number(String(p.mpNumericPrice || raw).replace(/[^\d]/g, '')) || 0;
      const isUsd = /U\$D|USD|US\$/i.test(raw) || String(p.mpCurrency || '').toUpperCase() === 'USD';
      const isArs = /ARS|AR\$/i.test(raw) || (!isUsd && raw.includes('$')) || String(p.mpCurrency || '').toUpperCase() === 'ARS';
      if (isArs && !/U\$D|USD|US\$/i.test(raw)) ars = digits;
      else if (digits) usd = digits;
    }
    return { usd, ars };
  }

  function formatPriceSummary(p) {
    const eff = window.HadronV5
      ? window.HadronV5.resolveEffectivePrice(p)
      : Object.assign({}, getSplitPrices(p), { separateExpenses: 0, expCur: 'ARS' });
    const parts = [];
    if (eff.usd > 0) parts.push('U$D ' + eff.usd.toLocaleString('es-AR'));
    if (eff.ars > 0) parts.push('$ ' + eff.ars.toLocaleString('es-AR') + ' ARS');
    if (eff.separateExpenses > 0) {
      parts.push(`+ Exp. ${eff.expCur === 'USD' ? 'U$D ' : '$ '}${eff.separateExpenses.toLocaleString('es-AR')}`);
    }
    return parts.length ? parts.join(' · ') : ((p && p.price) || 'Consultar');
  }

  function matchesPriceFilter(p, cur, minStr, maxStr) {
    const { usd, ars } = getSplitPrices(p);
    const minV = minStr !== '' ? Number(minStr) : null;
    const maxV = maxStr !== '' ? Number(maxStr) : null;
    if (cur === 'USD') {
      if (usd <= 0) return false;
      if (minV !== null && !Number.isNaN(minV) && usd < minV) return false;
      if (maxV !== null && !Number.isNaN(maxV) && usd > maxV) return false;
      return true;
    }
    if (cur === 'ARS') {
      if (ars <= 0) return false;
      if (minV !== null && !Number.isNaN(minV) && ars < minV) return false;
      if (maxV !== null && !Number.isNaN(maxV) && ars > maxV) return false;
      return true;
    }
    if ((minV !== null && !Number.isNaN(minV)) || (maxV !== null && !Number.isNaN(maxV))) {
      const activeVal = usd > 0 ? usd : ars;
      if (activeVal <= 0) return false;
      if (minV !== null && !Number.isNaN(minV) && activeVal < minV) return false;
      if (maxV !== null && !Number.isNaN(maxV) && activeVal > maxV) return false;
    }
    return true;
  }

  function computeMetrics(prop, channels) {
    const CHANNELS = Array.isArray(channels) ? channels : [];
    const t = (prop && prop.tracking) || {};
    if (Array.isArray(t.visitPeriods)) {
      t.visitPeriods.sort(
        (a, b) =>
          String(a.from || '9999-99-99').localeCompare(String(b.from || '9999-99-99')) ||
          String(a.to || '9999-99-99').localeCompare(String(b.to || '9999-99-99'))
      );
    }
    const vps = (t.visitPeriods || []).map((vp, i, arr) => {
      const days = daysBetween(vp.from, vp.to);
      const count = Number(vp.count) || 0;
      const prev = i > 0 ? (Number(arr[i - 1].count) || 0) : null;
      const source = String(vp.source || 'General').trim() || 'General';
      return { from: vp.from, to: vp.to, source, days, count, delta: prev !== null ? count - prev : null };
    });
    const vpBySource = {};
    const vpMonthMap = {};
    vps.forEach((vp) => {
      vpBySource[vp.source] = (vpBySource[vp.source] || 0) + vp.count;
      const ym = String(vp.from || vp.to || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(ym)) {
        if (!vpMonthMap[ym]) vpMonthMap[ym] = { ym, total: 0, bySource: {} };
        vpMonthMap[ym].total += vp.count;
        vpMonthMap[ym].bySource[vp.source] = (vpMonthMap[ym].bySource[vp.source] || 0) + vp.count;
      }
    });
    const vpMonthlyCompare = Object.values(vpMonthMap)
      .sort((a, b) => a.ym.localeCompare(b.ym))
      .map((row, idx, arr) => {
        const prevTotal = idx > 0 ? arr[idx - 1].total : null;
        const delta = prevTotal !== null ? row.total - prevTotal : null;
        const pct = prevTotal !== null && prevTotal > 0 ? (delta / prevTotal) * 100 : null;
        return Object.assign({}, row, { prevTotal, delta, pct });
      });

    let totalDays = vps.reduce((a, b) => a + b.days, 0);
    if (!totalDays && t.startDate) {
      totalDays = Math.max(1, daysBetween(t.startDate, new Date().toISOString().slice(0, 10)));
    }
    const lastVisits = vps.length ? vps[vps.length - 1].count : 0;
    const prevVisits = vps.length > 1 ? vps.slice(0, -1).reduce((a, b) => a + b.count, 0) : 0;
    const totalVisits = lastVisits + prevVisits;

    const chMap = t.channels || {};
    let totLm = 0;
    let totPa = 0;
    const chRows = CHANNELS.map((c) => {
      const lm = Number(chMap[c.key] && chMap[c.key].lastMonth) || 0;
      const pa = Number(chMap[c.key] && chMap[c.key].prevAccum) || 0;
      totLm += lm;
      totPa += pa;
      return { key: c.key, label: c.label, lm, pa, total: lm + pa };
    });
    const totalInq = totLm + totPa;
    chRows.forEach((r) => {
      r.pct = totalInq > 0 ? (r.total / totalInq) * 100 : 0;
    });
    const monthly = t.monthly || [];
    const totalShowings = monthly.reduce((a, b) => a + (Number(b.showings) || 0), 0);
    const appP = Number(t.appraisedPrice) || 0;
    const pubP = Number(t.publishedPrice) || 0;
    const excedido = appP > 0 && pubP > 0 ? ((pubP - appP) / appP) * 100 : 0;

    return {
      vps,
      vpBySource,
      vpMonthlyCompare,
      totalDays,
      lastVisits,
      prevVisits,
      totalVisits,
      clicksDay: totalDays > 0 ? totalVisits / totalDays : 0,
      chRows,
      totLm,
      totPa,
      totalInq,
      monthly,
      totalShowings,
      excedido
    };
  }

  window.HadronPropertiesMetrics = {
    daysBetween,
    getSplitPrices,
    formatPriceSummary,
    matchesPriceFilter,
    computeMetrics
  };
})();
