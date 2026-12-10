/**
 * src-web/js/hadron_linkify.js
 * HADRON v1.3.3 — Detección inteligente de enlaces, acortador sin tracking,
 * soporte Obsidian [[URL|Nombre]] y apertura en navegador predeterminado del sistema.
 */
(function () {
  'use strict';

  const WIKILINK_OR_URL_RE = /\[\[((?:https?:\/\/|www\.)[^\]|]+)\|([^\]]+)\]\]|\b((?:https?:\/\/|www\.)[^\s<>"'`)\]]+)|(?<![/@\w])((?:[a-z0-9-]+\.)+(?:com(?:\.ar)?|net|org|ar|io)\/[^\s<>"'`)\]]+)/gi;
  const CLEAN_TRAIL_RE = /[.,;:!?]+$/;
  const TRACKING_PARAMS = [
    'n_src', 'n_pg', 'n_pos', 'n_search_id', 'utm_source', 'utm_medium',
    'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid', 'mc_cid', 'mc_eid'
  ];

  function normalizeUrl(raw) {
    let u = String(raw || '').trim().replace(CLEAN_TRAIL_RE, '');
    if (!u) return '';
    if (!/^https?:\/\//i.test(u) && !/^(mailto:|tel:)/i.test(u)) {
      u = 'https://' + u;
    }
    return u;
  }

  function cleanTrackingUrl(raw) {
    const norm = normalizeUrl(raw);
    if (!norm || /^(mailto:|tel:)/i.test(norm)) return norm;
    try {
      const u = new URL(norm);
      TRACKING_PARAMS.forEach((p) => u.searchParams.delete(p));
      let out = u.toString();
      if (out.endsWith('?')) out = out.slice(0, -1);
      return out;
    } catch (_) {
      return norm;
    }
  }

  function shortenUrlLabel(raw) {
    const clean = cleanTrackingUrl(raw);
    if (!clean) return '';
    try {
      const u = new URL(clean);
      const host = u.hostname.replace(/^www\./i, '');
      const segments = u.pathname.split('/').filter(Boolean);
      if (!segments.length) return host;
      let last = decodeURIComponent(segments[segments.length - 1])
        .replace(/\.(html?|php|aspx?)$/i, '')
        .replace(/^veclcain-|^aviso-|^clasificado-/i, '')
        .replace(/--?\d{5,}$/, '')
        .replace(/[-_]+/g, ' ')
        .trim();
      if (last.length > 44) last = last.slice(0, 41).trim() + '…';
      return last ? `${host} · ${last}` : `${host}/${segments[0]}`;
    } catch (_) {
      const stripped = clean.replace(/^https?:\/\/(?:www\.)?/i, '');
      return stripped.length > 48 ? stripped.slice(0, 45) + '…' : stripped;
    }
  }

  function suggestTitleFromUrl(raw) {
    const clean = cleanTrackingUrl(raw);
    try {
      const u = new URL(clean);
      const segments = u.pathname.split('/').filter(Boolean);
      const slug = segments[segments.length - 1] || u.hostname.replace(/^www\./i, '');
      const cleaned = decodeURIComponent(slug)
        .replace(/\.(html?|php|aspx?)$/i, '')
        .replace(/^(?:veclcain|veclphin|vecldein|aviso|clasificado)-/i, '')
        .replace(/--?\d{5,}$/, '')
        .replace(/[-_]+/g, ' ')
        .trim();
      if (!cleaned) return u.hostname.replace(/^www\./i, '');
      return cleaned.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 72);
    } catch (_) {
      return shortenUrlLabel(clean);
    }
  }

  function isExternalHref(href) {
    const h = String(href || '').trim();
    return /^(https?:\/\/|www\.|mailto:|tel:)/i.test(h);
  }

  async function openExternal(rawUrl) {
    const url = cleanTrackingUrl(rawUrl);
    if (!url || url === '#') return;
    if (window.__TAURI__ && window.__TAURI__.core && typeof window.__TAURI__.core.invoke === 'function') {
      try {
        await window.__TAURI__.core.invoke('cmd_open_url', { url });
        return;
      } catch (_) {}
    }
    try {
      const r = await fetch('/api/open-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url })
      });
      if (r && r.ok) return;
    } catch (_) {}
    try {
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (_) {}
  }

  function escAttr(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function linkifyTextNode(textNode) {
    const text = textNode.nodeValue;
    if (!text) return;
    WIKILINK_OR_URL_RE.lastIndex = 0;
    let m;
    let lastIdx = 0;
    const frag = document.createDocumentFragment();
    let changed = false;

    while ((m = WIKILINK_OR_URL_RE.exec(text)) !== null) {
      let href = '';
      let display = '';
      let trail = '';

      if (m[1] && m[2]) {
        // Obsidian style: [[URL|Nombre]]
        href = cleanTrackingUrl(m[1]);
        display = m[2].trim();
      } else {
        const rawMatch = m[3] || m[4] || '';
        const cleaned = rawMatch.replace(CLEAN_TRAIL_RE, '');
        trail = rawMatch.slice(cleaned.length);
        href = cleanTrackingUrl(cleaned);
        display = shortenUrlLabel(href);
      }

      if (!href) continue;
      if (m.index > lastIdx) {
        frag.appendChild(document.createTextNode(text.slice(lastIdx, m.index)));
      }
      const a = document.createElement('a');
      a.href = href;
      a.textContent = `↗ ${display}`;
      a.dataset.extUrl = href;
      a.className = 'hadron-ext-link inline-flex items-center gap-0.5 text-[#64d2ff] underline decoration-[#64d2ff]/50 hover:text-white transition cursor-pointer';
      a.title = `Abrir en navegador: ${href}`;
      frag.appendChild(a);
      if (trail) frag.appendChild(document.createTextNode(trail));
      lastIdx = m.index + m[0].length;
      changed = true;
    }

    if (!changed) return;
    if (lastIdx < text.length) {
      frag.appendChild(document.createTextNode(text.slice(lastIdx)));
    }
    if (textNode.parentNode) {
      textNode.parentNode.replaceChild(frag, textNode);
    }
  }

  const SKIP_TAGS = new Set(['A', 'SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'CODE', 'PRE', 'BUTTON']);

  function linkifyContainer(root) {
    if (!root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue) return NodeFilter.FILTER_REJECT;
        const v = node.nodeValue;
        if (!/(?:https?:\/\/|www\.|\[\[|\.com|\.net|\.org)/i.test(v)) {
          return NodeFilter.FILTER_REJECT;
        }
        let p = node.parentNode;
        while (p && p !== root) {
          if (SKIP_TAGS.has(p.nodeName) || p.isContentEditable) {
            return NodeFilter.FILTER_REJECT;
          }
          p = p.parentNode;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const nodes = [];
    let cur;
    while ((cur = walker.nextNode()) !== null) nodes.push(cur);
    nodes.forEach(linkifyTextNode);
  }

  function extractLinks(text) {
    if (!text) return [];
    const found = [];
    const seen = new Set();
    WIKILINK_OR_URL_RE.lastIndex = 0;
    let m;
    while ((m = WIKILINK_OR_URL_RE.exec(text)) !== null) {
      let href = '';
      let label = '';
      if (m[1] && m[2]) {
        href = cleanTrackingUrl(m[1]);
        label = m[2].trim();
      } else {
        href = cleanTrackingUrl(m[3] || m[4] || '');
        label = shortenUrlLabel(href);
      }
      if (href && !seen.has(href)) {
        seen.add(href);
        found.push({ href, label });
        if (found.length >= 6) break;
      }
    }
    return found;
  }

  function extractUrls(text) {
    return extractLinks(text).map((x) => x.href);
  }

  function bindTextareaLinkChips() {
    document.querySelectorAll('textarea').forEach((ta) => {
      if (ta.dataset.hadronLinkifyBound || ta.id === 'noteBodyInput') return;
      ta.dataset.hadronLinkifyBound = '1';

      const bar = document.createElement('div');
      bar.className = 'hadron-link-bar hidden mt-1 flex flex-wrap items-center gap-1.5 text-[11px]';
      ta.insertAdjacentElement('afterend', bar);

      const refresh = () => {
        const links = extractLinks(ta.value);
        if (!links.length) {
          bar.classList.add('hidden');
          bar.innerHTML = '';
          return;
        }
        bar.classList.remove('hidden');
        bar.innerHTML = `<span class="text-[10px] text-[#8e8e93]">Enlaces:</span>` + links.map((it) =>
          `<a href="${escAttr(it.href)}" data-ext-url="${escAttr(it.href)}" class="hadron-ext-link inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0a84ff]/15 border border-[#0a84ff]/35 text-[#64d2ff] hover:bg-[#0a84ff]/30 hover:text-white transition text-[10.5px] max-w-[280px] truncate" title="Abrir ${escAttr(it.href)} en el navegador">↗ ${escAttr(it.label)}</a>`
        ).join('');
      };

      let t = null;
      ta.addEventListener('input', () => { clearTimeout(t); t = setTimeout(refresh, 250); });
      ta.addEventListener('change', refresh);
      ta.addEventListener('blur', refresh);
      setTimeout(refresh, 400);
    });
  }

  const OBSERVED_IDS = [
    'calendarChronoList', 'inquiriesTableBody', 'clientsTableBody',
    'wkColContactacion', 'wkColSeguimientos', 'wkColComercializacion',
    'edInqMatchesBox', 'railTasksList', 'noteLiveLines', 'notePreviewPane',
    'inspDescription', 'inspFeatures', 'inspServices'
  ];

  function observeContainers() {
    let pending = new Set();
    let timer = null;
    const flush = () => {
      pending.forEach((el) => linkifyContainer(el));
      pending.clear();
    };
    const obs = new MutationObserver((muts) => {
      muts.forEach((m) => {
        if (m.target && m.target.nodeType === 1) pending.add(m.target);
      });
      clearTimeout(timer);
      timer = setTimeout(flush, 80);
    });
    OBSERVED_IDS.forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        linkifyContainer(el);
        obs.observe(el, { childList: true, subtree: true });
      }
    });
  }

  function bindGlobalClickInterceptor() {
    document.addEventListener('click', (e) => {
      const target = e.target && e.target.closest ? e.target.closest('a[href], [data-ext-url]') : null;
      if (!target) return;
      if (target.id === 'btnOpenWeb') return; // handled by hadron_api_bridge wireExternalWebLink
      const href = target.dataset.extUrl || target.getAttribute('href') || '';
      if (!isExternalHref(href)) return;
      e.preventDefault();
      e.stopPropagation();
      openExternal(href);
    }, true);
  }

  function init() {
    bindGlobalClickInterceptor();
    bindTextareaLinkChips();
    observeContainers();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 160));
  } else {
    setTimeout(init, 160);
  }

  window.HadronLinkify = {
    openExternal,
    cleanTrackingUrl,
    shortenUrlLabel,
    suggestTitleFromUrl,
    linkifyContainer,
    extractUrls,
    extractLinks
  };
})();
