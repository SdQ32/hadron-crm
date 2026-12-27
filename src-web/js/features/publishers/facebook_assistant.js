// HADRON CRM v1.6.1-nightly.3 — Eje B: Asistente Human-in-the-Loop para Facebook Marketplace
// Regla anti-bloqueo: cero scripts inyectados en Facebook. Los 5 pasos (con deshacer/rehacer)
// viven en la mini-barra HUD flotante nativa (`fb_hud.html`) encima de la ventana de Facebook.
(function () {
  if (window.__hadronFbAssistantInit) return;
  window.__hadronFbAssistantInit = true;

  let currentProp = null;
  let fbWindowOpen = false;

  function showToast(msg, type) {
    if (window.HadronApp && typeof window.HadronApp.toast === 'function') {
      window.HadronApp.toast(msg, type || 'info');
      return;
    }
    if (typeof window.toast === 'function') {
      window.toast(msg, type || 'info');
    }
  }

  function isMobileViewport() {
    const html = document.documentElement;
    if (html && html.getAttribute('data-viewport') === 'mobile') return true;
    const appState = window.HadronApp && window.HadronApp.state;
    return !!(appState && appState.config && appState.config.is_mobile);
  }

  function todayIsoLocal(offsetDays) {
    const d = new Date();
    if (offsetDays) d.setDate(d.getDate() + offsetDays);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  // Prioriza "Título de venta (destacado en portales y fichas)" (`mpSaleTitle` / `prop.saleTitle`)
  function resolveSaleTitle(prop) {
    if (!prop) return '';
    const saleEl = document.getElementById('mpSaleTitle');
    const saleVal = (saleEl && saleEl.value ? saleEl.value : prop.saleTitle || '').trim();
    if (saleVal) return saleVal;
    const pubVal = (document.getElementById('mpTitle')?.value || prop.mpTitle || '').trim();
    if (pubVal) return pubVal;
    return [prop.propertyType, prop.operationType ? `en ${prop.operationType}` : '', prop.address || prop.location]
      .filter(Boolean)
      .join(' · ')
      .trim();
  }

  function resolveNumericPrice(prop) {
    if (!prop) return '';
    const manual = (document.getElementById('mpNumericPrice')?.value || prop.mpNumericPrice || '').trim();
    if (manual) return manual;
    const usd = Number(prop.priceUsd) || 0;
    const ars = Number(prop.priceArs) || 0;
    if (usd > 0) return String(Math.round(usd));
    if (ars > 0) return String(Math.round(ars));
    return String(prop.price || '').replace(/[^\d]/g, '');
  }

  function resolveDescription(prop) {
    if (!prop) return '';
    const post = (document.getElementById('mpPostText')?.value || prop.postText || '').trim();
    if (post) return post;
    return String(prop.description || '').trim();
  }

  function buildMarketplaceTags(prop) {
    if (!prop) return [];
    const rawTokens = [];
    const pushClean = (val) => {
      const s = String(val || '').trim().toLowerCase();
      if (s && s.length >= 2 && s.length <= 36) rawTokens.push(s);
    };

    pushClean(prop.propertyType);
    pushClean(prop.operationType);

    const locParts = String(prop.location || '')
      .split(/[-,/|·]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    locParts.forEach(pushClean);

    if (prop.propertyType && locParts[0]) {
      pushClean(`${prop.propertyType} ${locParts[0]}`);
    }

    const combinedText = `${prop.features || ''} ${prop.services || ''} ${prop.description || ''} ${prop.postText || ''}`.toLowerCase();
    const dormMatch = combinedText.match(/\b(\d+)\s*(dormitorios?|habitaciones?|ambientes?)\b/);
    if (dormMatch) {
      pushClean(`${dormMatch[1]} ${dormMatch[2]}`);
    }

    const keywords = [
      'cochera', 'garage', 'balcón', 'balcon', 'patio', 'pileta', 'piscina',
      'parrillero', 'quincho', 'terraza', 'jardín', 'jardin', 'luminoso',
      'estrenar', 'a estrenar', 'amoblado', 'amenities', 'seguridad',
      'crédito', 'apto crédito', 'apto credito', 'escritura', 'centro'
    ];
    keywords.forEach((kw) => {
      if (combinedText.includes(kw)) pushClean(kw);
    });

    const seen = new Set();
    const out = [];
    for (const tok of rawTokens) {
      const norm = tok.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (!seen.has(norm)) {
        seen.add(norm);
        out.push(tok);
        if (out.length >= 12) break;
      }
    }
    return out;
  }

  function buildHudPayload(prop) {
    return {
      code: (prop && prop.code) || '',
      saleTitle: resolveSaleTitle(prop),
      price: resolveNumericPrice(prop),
      description: resolveDescription(prop),
      tags: buildMarketplaceTags(prop).join(', ')
    };
  }

  function updateCloseBtn() {
    const closeBtn = document.getElementById('btnFbAssistCloseWin');
    if (closeBtn) {
      closeBtn.classList.toggle('hidden', !fbWindowOpen || isMobileViewport());
    }
  }

  async function openFacebookMarketplace() {
    if (isMobileViewport()) {
      showToast('En Android podés copiar los textos desde esta ficha y publicarlos en la app de Facebook.', 'info');
      return;
    }
    try {
      const payload = buildHudPayload(currentProp);
      const res = await fetch('/api/fb-marketplace/open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payload })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) {
        showToast(data.error || 'No se pudo abrir Facebook Marketplace.', 'error');
        return;
      }
      fbWindowOpen = true;
      updateCloseBtn();
      showToast(
        data.reused
          ? 'Facebook Marketplace y barra de pasos actualizados.'
          : 'Facebook Marketplace abierto con barra flotante de 5 pasos y arrastre de fotos activo.',
        'success'
      );
    } catch (err) {
      showToast('Error al abrir Facebook Marketplace: ' + (err && err.message ? err.message : err), 'error');
    }
  }

  async function closeFacebookMarketplace() {
    try {
      const res = await fetch('/api/fb-marketplace/close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const data = await res.json().catch(() => ({}));
      fbWindowOpen = false;
      updateCloseBtn();
      if (data && data.closed) {
        showToast('Facebook Marketplace y barra de pasos cerrados (RAM liberada).', 'success');
      }
    } catch (_err) {
      fbWindowOpen = false;
      updateCloseBtn();
    }
  }

  function finishAndScheduleFollowUp() {
    if (!currentProp) {
      showToast('Seleccioná una propiedad primero.', 'info');
      return;
    }
    const app = window.HadronApp;
    const linkEl = document.getElementById('mpFbLink');
    const typedLink = (linkEl ? linkEl.value : '').trim();
    const today = todayIsoLocal(0);
    const due7 = todayIsoLocal(7);

    if (typedLink) currentProp.mpFbLink = typedLink;
    currentProp.mpStatus = 'Publicado';
    currentProp.mpDate = today;

    const statusEl = document.getElementById('mpStatus');
    if (statusEl) statusEl.value = 'Publicado';
    const dateEl = document.getElementById('mpDate');
    if (dateEl) dateEl.value = today;

    let taskCreated = false;
    if (app && app.state) {
      app.state.tasks = app.state.tasks || [];
      const codeLabel = currentProp.code || currentProp.address || 'Propiedad';
      const title = `Renovar publicación Facebook Marketplace (${codeLabel})`;
      const alreadyExists = app.state.tasks.some(
        (t) => !t.done && t.deadline === due7 && String(t.title || '') === title
      );
      if (!alreadyExists) {
        app.state.tasks.unshift({
          id: 'tsk_' + Date.now(),
          title,
          details: typedLink
            ? `Revisar rendimiento y renovar publicación en Marketplace: ${typedLink}`
            : 'Revisar consultas y renovar publicación en Facebook Marketplace.',
          deadline: due7,
          priority: 'Media',
          linkedProperties: currentProp.code ? [currentProp.code] : [],
          linkedClients: [],
          done: false
        });
        taskCreated = true;
      }
      if (typeof app.markDirty === 'function') app.markDirty();
      if (typeof app.renderAll === 'function') app.renderAll();
      if (window.HadronV5 && typeof window.HadronV5.renderRightRail === 'function') {
        window.HadronV5.renderRightRail();
      }
    }

    showToast(
      taskCreated
        ? `Marcada como Publicada (${today}) + recordatorio agendado para ${due7}.`
        : `Marcada como Publicada (${today}).`,
      'success'
    );
  }

  function updateFinishBtnState() {
    const finishBtn = document.getElementById('btnFbAssistFinish');
    const linkEl = document.getElementById('mpFbLink');
    if (!finishBtn) return;
    const val = (linkEl ? linkEl.value : '').trim();
    const hasLink = /^https?:\/\/\S+/i.test(val);
    finishBtn.disabled = !hasLink;
    finishBtn.classList.toggle('opacity-45', !hasLink);
    finishBtn.classList.toggle('cursor-not-allowed', !hasLink);
    finishBtn.title = hasLink
      ? 'Marcar como Publicado hoy y crear recordatorio de renovación en 7 días'
      : 'Pegá primero el link de la publicación en Facebook para habilitar este botón';
  }

  function bindEvents() {
    const openBtn = document.getElementById('btnFbAssistOpenWin');
    if (openBtn && !openBtn.dataset.bound) {
      openBtn.dataset.bound = '1';
      openBtn.addEventListener('click', openFacebookMarketplace);
    }

    const optLoginFb = document.getElementById('btnOptLoginFb');
    if (optLoginFb && !optLoginFb.dataset.bound) {
      optLoginFb.dataset.bound = '1';
      optLoginFb.addEventListener('click', openFacebookMarketplace);
    }

    const closeBtn = document.getElementById('btnFbAssistCloseWin');
    if (closeBtn && !closeBtn.dataset.bound) {
      closeBtn.dataset.bound = '1';
      closeBtn.addEventListener('click', closeFacebookMarketplace);
    }

    const finishBtn = document.getElementById('btnFbAssistFinish');
    if (finishBtn && !finishBtn.dataset.bound) {
      finishBtn.dataset.bound = '1';
      finishBtn.addEventListener('click', finishAndScheduleFollowUp);
    }

    const linkEl = document.getElementById('mpFbLink');
    if (linkEl && !linkEl.dataset.fbLinkBound) {
      linkEl.dataset.fbLinkBound = '1';
      linkEl.addEventListener('input', updateFinishBtnState);
      linkEl.addEventListener('change', updateFinishBtnState);
    }
    updateFinishBtnState();
  }

  window.HadronFbAssistant = {
    syncProperty(prop) {
      currentProp = prop || null;
      bindEvents();
      updateCloseBtn();
      updateFinishBtnState();
    },
    buildTags: buildMarketplaceTags,
    open: openFacebookMarketplace,
    close: closeFacebookMarketplace
  };

  function bindNativeEvents() {
    const listen = window.__TAURI__ && window.__TAURI__.event && window.__TAURI__.event.listen;
    if (typeof listen !== 'function' || window.__hadronFbCloseListenerBound) return;
    window.__hadronFbCloseListenerBound = true;
    listen('hadron://fb-closed', () => {
      fbWindowOpen = false;
      updateCloseBtn();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      bindEvents();
      bindNativeEvents();
      updateCloseBtn();
      updateFinishBtnState();
    });
  } else {
    bindEvents();
    bindNativeEvents();
    updateFinishBtnState();
    updateCloseBtn();
  }
})();
