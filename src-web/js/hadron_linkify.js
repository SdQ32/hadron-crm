/**
 * src-web/js/hadron_linkify.js
 * HADRON v1.3.2 — Detección global de enlaces y apertura en el navegador predeterminado del sistema
 * Compatible con todas las plataformas (Windows, macOS, Linux y Android vía tauri-plugin-opener).
 */
(function () {
  'use strict';

  const URL_RE = /\b((?:https?:\/\/|www\.)[^\s<>"'`)\]]+)/gi;
  const CLEAN_TRAIL_RE = /[.,;:!?]+$/;

  function normalizeUrl(raw) {
    let u = String(raw || '').trim().replace(CLEAN_TRAIL_RE, '');
    if (!u) return '';
    if (/^www\./i.test(u)) u = 'https://' + u;
    return u;
  }

  function isExternalHref(href) {
    const h = String(href || '').trim();
    return /^(https?:\/\/|www\.|mailto:|tel:)/i.test(h);
  }

  async function openExternal(rawUrl) {
    const url = isExternalHref(rawUrl) ? (/^www\./i.test(rawUrl.trim()) ? 'https://' + rawUrl.trim() : rawUrl.trim()) : normalizeUrl(rawUrl);
    if (!url || url === '#') return;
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
    if (!text || !/(?:https?:\/\/|www\.)/i.test(text)) return;
    URL_RE.lastIndex = 0;
    let m;
    let lastIdx = 0;
    const frag = document.createDocumentFragment();
    let changed = false;

    while ((m = URL_RE.exec(text)) !== null) {
      const rawMatch = m[1];
      const cleaned = rawMatch.replace(CLEAN_TRAIL_RE, '');
      const trail = rawMatch.slice(cleaned.length);
      const href = normalizeUrl(cleaned);
      if (!href) continue;

      if (m.index > lastIdx) {
        frag.appendChild(document.createTextNode(text.slice(lastIdx, m.index)));
      }
      const a = document.createElement('a');
      a.href = href;
      a.textContent = cleaned;
      a.dataset.extUrl = href;
      a.className = 'hadron-ext-link text-[#64d2ff] underline decoration-[#64d2ff]/60 hover:text-white transition cursor-pointer break-all';
      a.title = `Abrir en navegador: ${href}`;
      frag.appendChild(a);
      if (trail) frag.appendChild(document.createTextNode(trail));
      lastIdx = m.index + rawMatch.length;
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

  const SKIP_TAGS = new Set(['A', 'SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'CODE', 'PRE']);

  function linkifyContainer(root) {
    if (!root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !/(?:https?:\/\/|www\.)/i.test(node.nodeValue)) {
          return NodeFilter.FILTER_REJECT;
        }
        let p = node.parentNode;
        while (p && p !== root) {
          if (SKIP_TAGS.has(p.nodeName) || (p.isContentEditable)) {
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

  function extractUrls(text) {
    if (!text || !/(?:https?:\/\/|www\.)/i.test(text)) return [];
    const found = [];
    const seen = new Set();
    URL_RE.lastIndex = 0;
    let m;
    while ((m = URL_RE.exec(text)) !== null) {
      const href = normalizeUrl(m[1]);
      if (href && !seen.has(href)) {
        seen.add(href);
        found.push(href);
        if (found.length >= 6) break;
      }
    }
    return found;
  }

  function bindTextareaLinkChips() {
    document.querySelectorAll('textarea').forEach((ta) => {
      if (ta.dataset.hadronLinkifyBound || ta.id === 'noteBodyInput') return;
      ta.dataset.hadronLinkifyBound = '1';

      const bar = document.createElement('div');
      bar.className = 'hadron-link-bar hidden mt-1 flex flex-wrap items-center gap-1.5 text-[11px]';
      ta.insertAdjacentElement('afterend', bar);

      const refresh = () => {
        const urls = extractUrls(ta.value);
        if (!urls.length) {
          bar.classList.add('hidden');
          bar.innerHTML = '';
          return;
        }
        bar.classList.remove('hidden');
        bar.innerHTML = `<span class="text-[10px] text-[#8e8e93]">Enlaces:</span>` + urls.map((u) => {
          const shortLbl = u.replace(/^https?:\/\//i, '').slice(0, 42) + (u.length > 50 ? '…' : '');
          return `<a href="${escAttr(u)}" data-ext-url="${escAttr(u)}" class="hadron-ext-link inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0a84ff]/15 border border-[#0a84ff]/35 text-[#64d2ff] hover:bg-[#0a84ff]/30 hover:text-white transition text-[10.5px] max-w-[260px] truncate" title="Abrir ${escAttr(u)} en el navegador">↗ ${escAttr(shortLbl)}</a>`;
        }).join('');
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
    'edInqMatchesBox', 'railTasksList', 'noteLiveLines', 'notePreviewPane'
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
    linkifyContainer,
    extractUrls
  };
})();
