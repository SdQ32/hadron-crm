// HADRON CRM v1.6.1-nightly.2 — Eje B: Asistente Human-in-the-Loop para Facebook Marketplace
// Regla anti-bloqueo: cero scripts inyectados en Facebook, cero automatización DOM.
// Flujo guiado en 5 pasos (copia en 1 clic + carpeta de fotos + cierre con recordatorio a 7 días).
(function () {
  if (window.__hadronFbAssistantInit) return;
  window.__hadronFbAssistantInit = true;

  let currentProp = null;
  let fbWindowOpen = false;
  let completedSteps = new Set();
  let activeStep = 1;

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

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

  function resolveTitle(prop) {
    if (!prop) return '';
    const manual = (document.getElementById('mpTitle')?.value || prop.mpTitle || '').trim();
    if (manual) return manual;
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
    const digits = String(prop.price || '').replace(/[^\d]/g, '');
    return digits;
  }

  function resolveDescription(prop) {
    if (!prop) return '';
    const post = (document.getElementById('mpPostText')?.value || prop.postText || '').trim();
    if (post) return post;
    return String(prop.description || '').trim();
  }

  // Generador determinístico local de etiquetas (tags) para Marketplace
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

    // Deduplicación preservando orden (normalizando acentos para evitar "balcon" + "balcón")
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

  async function copyToClipboard(text) {
    const val = String(text || '').trim();
    if (!val) return false;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(val);
      return true;
    }
    const ta = document.createElement('textarea');
    ta.value = val;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    return true;
  }

  function updateStepUI() {
    const progressEl = document.getElementById('fbAssistProgress');
    if (progressEl) {
      progressEl.textContent = `${completedSteps.size}/5`;
    }
    document.querySelectorAll('[data-fb-step]').forEach((btn) => {
      const step = Number(btn.dataset.fbStep);
      const isDone = completedSteps.has(step);
      const isActive = step === activeStep && !isDone;
      btn.classList.toggle('border-[#30d158]/60', isDone);
      btn.classList.toggle('text-[#30d158]', isDone);
      btn.classList.toggle('border-[#0a84ff]/70', isActive);
      btn.classList.toggle('ring-1', isActive);
      btn.classList.toggle('ring-[#0a84ff]/40', isActive);
      const badge = btn.querySelector('[data-fb-step-icon]');
      if (badge) {
        badge.textContent = isDone ? '✓' : `${step}.`;
      }
    });

    const closeBtn = document.getElementById('btnFbAssistCloseWin');
    if (closeBtn) {
      closeBtn.classList.toggle('hidden', !fbWindowOpen || isMobileViewport());
    }
  }

  function renderTagsPreview() {
    const box = document.getElementById('fbAssistTagsPreview');
    if (!box) return;
    const tags = buildMarketplaceTags(currentProp);
    if (!tags.length) {
      box.innerHTML = '<span class="text-[10.5px] text-[#8e8e93]">Cargá tipología, localidad o características para generar etiquetas automáticas.</span>';
      return;
    }
    box.innerHTML = tags
      .map((t) => `<span class="px-2 py-0.5 rounded-full text-[10px] bg-white/5 border border-white/10 text-[#d1d1d6]">${esc(t)}</span>`)
      .join('');
  }

  function markStepDone(stepNum) {
    completedSteps.add(stepNum);
    if (stepNum < 5) {
      activeStep = stepNum + 1;
    }
    updateStepUI();
  }

  async function openFacebookMarketplace() {
    if (isMobileViewport()) {
      showToast('En Android podés copiar los 5 pasos desde acá y publicarlo en la app de Facebook.', 'info');
      return;
    }
    try {
      const res = await fetch('/api/fb-marketplace/open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) {
        showToast(data.error || 'No se pudo abrir Facebook Marketplace.', 'error');
        return;
      }
      fbWindowOpen = true;
      updateStepUI();
      showToast(
        data.reused
          ? 'Facebook Marketplace enfocado en la ventana abierta.'
          : 'Facebook Marketplace abierto (sesión guardada, sin scripts invasivos).',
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
      updateStepUI();
      if (data && data.closed) {
        showToast('Ventana de Facebook Marketplace cerrada y memoria liberada.', 'success');
      }
    } catch (_err) {
      fbWindowOpen = false;
      updateStepUI();
    }
  }

  async function handleStepAction(stepNum) {
    if (!currentProp) {
      showToast('Seleccioná una propiedad primero.', 'info');
      return;
    }
    try {
      if (stepNum === 1) {
        const title = resolveTitle(currentProp);
        if (!title) return showToast('Cargá un título de publicación primero.', 'info');
        await copyToClipboard(title);
        markStepDone(1);
        showToast('Paso 1 listo: título copiado.', 'success');
      } else if (stepNum === 2) {
        const price = resolveNumericPrice(currentProp);
        if (!price) return showToast('Cargá el precio numérico primero.', 'info');
        await copyToClipboard(price);
        markStepDone(2);
        showToast('Paso 2 listo: precio numérico copiado.', 'success');
      } else if (stepNum === 3) {
        const desc = resolveDescription(currentProp);
        if (!desc) return showToast('Cargá o depurá el texto de publicación primero.', 'info');
        await copyToClipboard(desc);
        markStepDone(3);
        showToast('Paso 3 listo: descripción copiada.', 'success');
      } else if (stepNum === 4) {
        const tags = buildMarketplaceTags(currentProp);
        if (!tags.length) return showToast('No hay suficientes datos para generar etiquetas.', 'info');
        await copyToClipboard(tags.join(', '));
        markStepDone(4);
        showToast(`Paso 4 listo: ${tags.length} etiquetas copiadas.`, 'success');
      } else if (stepNum === 5) {
        if (!currentProp.code) return showToast('La propiedad no tiene código asignado.', 'info');
        const res = await fetch(`/api/property/${encodeURIComponent(currentProp.code)}/open-photos-folder`, {
          method: 'POST'
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.detail || data.error || 'No se pudo abrir la carpeta de fotos');
        markStepDone(5);
        showToast('Paso 5 listo: arrastrá las fotos desde la carpeta hacia Facebook.', 'success');
      }
    } catch (err) {
      showToast(err && err.message ? err.message : 'No se pudo completar el paso.', 'error');
    }
  }

  function finishAndScheduleFollowUp() {
    if (!currentProp) {
      showToast('Seleccioná una propiedad primero.', 'info');
      return;
    }
    const app = window.HadronApp;
    const linkInput = document.getElementById('fbAssistLinkInput');
    const typedLink = (linkInput ? linkInput.value : '').trim();
    const today = todayIsoLocal(0);
    const due7 = todayIsoLocal(7);

    if (typedLink) {
      currentProp.mpFbLink = typedLink;
      const mpFbEl = document.getElementById('mpFbLink');
      if (mpFbEl) mpFbEl.value = typedLink;
    }
    currentProp.mpStatus = 'Publicado';
    currentProp.mpDate = today;

    const statusEl = document.getElementById('mpStatus');
    if (statusEl) statusEl.value = 'Publicado';
    const dateEl = document.getElementById('mpDate');
    if (dateEl) dateEl.value = today;

    // Agendar recordatorio de renovación/seguimiento a 7 días en el Calendario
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

  function bindEvents() {
    const toggleBtn = document.getElementById('btnToggleFbAssistant');
    const bodyEl = document.getElementById('fbAssistantBody');
    if (toggleBtn && bodyEl && !toggleBtn.dataset.bound) {
      toggleBtn.dataset.bound = '1';
      toggleBtn.addEventListener('click', () => {
        const isHidden = bodyEl.classList.toggle('hidden');
        toggleBtn.textContent = isHidden ? 'Mostrar pasos' : 'Ocultar pasos';
      });
    }

    const openBtn = document.getElementById('btnFbAssistOpenWin');
    if (openBtn && !openBtn.dataset.bound) {
      openBtn.dataset.bound = '1';
      openBtn.addEventListener('click', openFacebookMarketplace);
    }

    const closeBtn = document.getElementById('btnFbAssistCloseWin');
    if (closeBtn && !closeBtn.dataset.bound) {
      closeBtn.dataset.bound = '1';
      closeBtn.addEventListener('click', closeFacebookMarketplace);
    }

    document.querySelectorAll('[data-fb-step]').forEach((btn) => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => {
        handleStepAction(Number(btn.dataset.fbStep));
      });
    });

    const linkInput = document.getElementById('fbAssistLinkInput');
    if (linkInput && !linkInput.dataset.bound) {
      linkInput.dataset.bound = '1';
      linkInput.addEventListener('input', (e) => {
        const val = e.target.value;
        if (currentProp) currentProp.mpFbLink = val;
        const mpFbEl = document.getElementById('mpFbLink');
        if (mpFbEl && mpFbEl.value !== val) mpFbEl.value = val;
        if (window.HadronApp && typeof window.HadronApp.markDirty === 'function') {
          window.HadronApp.markDirty();
        }
      });
    }

    const finishBtn = document.getElementById('btnFbAssistFinish');
    if (finishBtn && !finishBtn.dataset.bound) {
      finishBtn.dataset.bound = '1';
      finishBtn.addEventListener('click', finishAndScheduleFollowUp);
    }
  }

  window.HadronFbAssistant = {
    syncProperty(prop) {
      const changed = !currentProp || !prop || currentProp.id !== prop.id;
      currentProp = prop || null;
      if (changed) {
        completedSteps = new Set();
        activeStep = 1;
      }
      bindEvents();
      const linkInput = document.getElementById('fbAssistLinkInput');
      if (linkInput) {
        linkInput.value = (currentProp && currentProp.mpFbLink) || '';
      }
      renderTagsPreview();
      updateStepUI();
    },
    buildTags: buildMarketplaceTags,
    open: openFacebookMarketplace,
    close: closeFacebookMarketplace
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      bindEvents();
      updateStepUI();
    });
  } else {
    bindEvents();
    updateStepUI();
  }
})();
