/**
 * src-web/js/hadron_v150_mobile_workspace.js
 * HADRON v1.5.0-nightly.5 (Sprint 5) — Notas Móvil (100dvh + Teclado Virtual),
 * Calendario Táctil y Drawer de Tareas con Badge y Soporte Botón Atrás Android.
 */
(function () {
  'use strict';

  let lastEditableEl = null;

  function isMobileViewport() {
    return document.documentElement.getAttribute('data-viewport') === 'mobile';
  }

  // =========================================================================
  // 1. NOTAS MÓVIL: MASTER -> DETAIL + BARRA DE FORMATO SOBRE TECLADO VIRTUAL
  // =========================================================================
  function openNoteDetail(titleHint) {
    if (!isMobileViewport()) return;
    ensureNoteMobileChrome();
    document.body.classList.add('mobile-note-detail-open');
    const titleEl = document.getElementById('hmNoteBackTitle');
    if (titleEl) {
      const inp = document.getElementById('noteTitleInput');
      titleEl.textContent = (titleHint || (inp && inp.value) || 'Nota').trim() || 'Nota';
    }
    const pane = document.querySelector('#sectionNotas > div > div.flex-1');
    if (pane) pane.scrollTop = 0;

    try {
      if (!window.history.state || window.history.state.hadronMobileOverlay !== 'note') {
        window.history.pushState({ hadronMobileOverlay: 'note' }, '');
      }
    } catch (_) {}
  }

  function closeNoteDetail(fromPopState) {
    const wasOpen = document.body.classList.contains('mobile-note-detail-open');
    document.body.classList.remove('mobile-note-detail-open');
    document.documentElement.style.setProperty('--hm-kb-offset', '0px');
    if (window.HadronMobileShell?.syncChrome) setTimeout(() => window.HadronMobileShell.syncChrome(), 20);
    if (wasOpen && !fromPopState && window.history.state && window.history.state.hadronMobileOverlay === 'note') {
      try { window.history.back(); } catch (_) {}
    }
  }

  function insertMarkdownSnippet(prefix, suffix) {
    const active = document.activeElement;
    const el = (active && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT'))
      ? active
      : (lastEditableEl || document.getElementById('noteBodyInput') || document.querySelector('#noteLiveLines input, #noteLiveLines textarea'));
    if (!el || typeof el.value !== 'string') return;

    const start = typeof el.selectionStart === 'number' ? el.selectionStart : el.value.length;
    const end = typeof el.selectionEnd === 'number' ? el.selectionEnd : el.value.length;
    const selected = el.value.slice(start, end);
    const nextVal = el.value.slice(0, start) + prefix + selected + (suffix || '') + el.value.slice(end);
    el.value = nextVal;
    const caretPos = start + prefix.length + selected.length;
    el.focus();
    try { el.setSelectionRange(caretPos, caretPos); } catch (_) {}
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function ensureNoteMobileChrome() {
    const notePane = document.querySelector('#sectionNotas > div > div.flex-1');
    if (notePane && !document.getElementById('mobileNoteBackBar')) {
      const bar = document.createElement('div');
      bar.id = 'mobileNoteBackBar';
      bar.innerHTML = `
        <button id="btnMobileNoteBack" type="button" class="hm-detail-back-btn" aria-label="Volver a lista de notas">
          <span>← Notas</span>
        </button>
        <span id="hmNoteBackTitle" class="hm-detail-bar-title">Nota</span>
        <button id="btnMobileNoteSave" type="button" class="hm-quick-btn hm-quick-btn-call" aria-label="Guardar nota">
          <span>Guardar</span>
        </button>
      `;
      notePane.insertBefore(bar, notePane.firstChild);

      document.getElementById('btnMobileNoteBack').addEventListener('click', () => closeNoteDetail(false));
      document.getElementById('btnMobileNoteSave').addEventListener('click', () => {
        const saveBtn = document.getElementById('btnSaveNoteNow');
        if (saveBtn) saveBtn.click();
      });
    }

    if (!document.getElementById('hmNoteVirtualToolbar')) {
      const tb = document.createElement('div');
      tb.id = 'hmNoteVirtualToolbar';
      tb.setAttribute('aria-label', 'Barra rápida de formato Markdown');
      tb.innerHTML = `
        <button type="button" class="hm-md-btn" data-md-pre="# " data-md-suf="">H1</button>
        <button type="button" class="hm-md-btn" data-md-pre="## " data-md-suf="">H2</button>
        <button type="button" class="hm-md-btn" data-md-pre="**" data-md-suf="**">B</button>
        <button type="button" class="hm-md-btn" data-md-pre="*" data-md-suf="*">I</button>
        <button type="button" class="hm-md-btn" data-md-pre="- " data-md-suf="">• Lista</button>
        <button type="button" class="hm-md-btn" data-md-pre="- [ ] " data-md-suf="">☑ Tarea</button>
        <button type="button" class="hm-md-btn hm-md-btn-link" data-md-pre="[[" data-md-suf="">[[CRM]]</button>
        <button type="button" class="hm-md-btn" data-md-hide-kb="1" title="Ocultar teclado">⌨ ▾</button>
      `;
      document.body.appendChild(tb);

      tb.addEventListener('mousedown', (ev) => ev.preventDefault());
      tb.querySelectorAll('[data-md-pre]').forEach((btn) => {
        btn.addEventListener('click', () => {
          insertMarkdownSnippet(btn.getAttribute('data-md-pre') || '', btn.getAttribute('data-md-suf') || '');
        });
      });
      const hideKbBtn = tb.querySelector('[data-md-hide-kb]');
      if (hideKbBtn) {
        hideKbBtn.addEventListener('click', () => {
          if (document.activeElement && typeof document.activeElement.blur === 'function') {
            document.activeElement.blur();
          }
        });
      }
    }
  }

  // Seguir la altura del teclado virtual en Android con visualViewport
  function wireVisualViewportKeyboard() {
    if (!window.visualViewport) return;
    const syncKbOffset = () => {
      if (!isMobileViewport() || !document.body.classList.contains('mobile-note-detail-open')) {
        document.documentElement.style.setProperty('--hm-kb-offset', '0px');
        return;
      }
      const vv = window.visualViewport;
      const kbHeight = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      document.documentElement.style.setProperty('--hm-kb-offset', `${kbHeight}px`);
    };
    window.visualViewport.addEventListener('resize', syncKbOffset);
    window.visualViewport.addEventListener('scroll', syncKbOffset);
  }

  // =========================================================================
  // 2. BADGE DE TAREAS PENDIENTES EN FAB + DRAWER CON BOTÓN ATRÁS ANDROID
  // =========================================================================
  function syncTasksFabBadge() {
    const fab = document.getElementById('mobileTasksFabBtn');
    if (!fab) return;
    let badge = fab.querySelector('.hm-fab-badge');
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'hm-fab-badge';
      fab.appendChild(badge);
    }
    const tasks = (window.state && Array.isArray(window.state.tasks)) ? window.state.tasks : [];
    const pendingCount = tasks.filter((t) => !t.done && !t.completed).length;
    badge.textContent = pendingCount > 0 ? (pendingCount > 99 ? '99+' : String(pendingCount)) : '';
  }

  function wireTasksAndCalendarMobile() {
    // Registrar historial al abrir el Drawer de Tareas para cerrarlo con Atrás en Android
    const fab = document.getElementById('mobileTasksFabBtn');
    if (fab && !fab.dataset.hmV150Wired) {
      fab.dataset.hmV150Wired = '1';
      fab.addEventListener('click', () => {
        if (!isMobileViewport()) return;
        try {
          if (!window.history.state || window.history.state.hadronMobileOverlay !== 'tasks') {
            window.history.pushState({ hadronMobileOverlay: 'tasks' }, '');
          }
        } catch (_) {}
      });
    }

    // Observar cambios en la lista de tareas para refrescar el badge del FAB
    const tasksList = document.getElementById('railTasksList');
    if (tasksList && typeof MutationObserver !== 'undefined') {
      new MutationObserver(() => syncTasksFabBadge()).observe(tasksList, { childList: true, subtree: true });
    }
    setTimeout(syncTasksFabBadge, 600);

    // Calendario móvil: al tocar un día del calendario, llevar suavemente a la cronología del día si está fuera de vista
    const calGrid = document.getElementById('calendarGridBody');
    if (calGrid && !calGrid.dataset.hmCalScrollWired) {
      calGrid.dataset.hmCalScrollWired = '1';
      calGrid.addEventListener('click', (ev) => {
        if (!isMobileViewport()) return;
        const cell = ev.target && ev.target.closest ? ev.target.closest('.hadron-cal-day-cell') : null;
        if (!cell) return;
        const chronoBox = document.querySelector('.hadron-cal-chrono-box');
        if (chronoBox) {
          const rect = chronoBox.getBoundingClientRect();
          if (rect.top > window.innerHeight * 0.72) {
            chronoBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
        }
      });
    }
  }

  function wireNotesTriggers() {
    // Recordar último campo editable de Notas para la toolbar virtual
    document.addEventListener('focusin', (ev) => {
      const t = ev.target;
      if (t && t.closest && t.closest('#notesEditorWrap') && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT')) {
        lastEditableEl = t;
      }
    });

    // Sincronizar título de barra superior al editar el título de la nota
    const titleInput = document.getElementById('noteTitleInput');
    if (titleInput) {
      titleInput.addEventListener('input', () => {
        const barTitle = document.getElementById('hmNoteBackTitle');
        if (barTitle) barTitle.textContent = titleInput.value.trim() || 'Nota';
      });
    }

    // Al tocar una nota en la lista lateral, abrirla a pantalla completa en móvil
    const notesList = document.getElementById('notesListSidebar');
    if (notesList && !notesList.dataset.hmV150Wired) {
      notesList.dataset.hmV150Wired = '1';
      notesList.addEventListener('click', (ev) => {
        if (!isMobileViewport()) return;
        if (ev.target && ev.target.closest && ev.target.closest('input[type="checkbox"]')) return;
        const item = ev.target && ev.target.closest ? ev.target.closest('[data-open-note], [data-note-id], button') : null;
        if (item && notesList.contains(item)) {
          setTimeout(() => {
            openNoteDetail();
            if (window.HadronMobileShell?.syncChrome) window.HadronMobileShell.syncChrome();
          }, 55);
        }
      }, true);
    }

    // Al crear una nueva nota con "+", abrirla directo en pantalla completa en móvil
    const btnNewNote = document.getElementById('btnNewNote');
    if (btnNewNote && !btnNewNote.dataset.hmV150Wired) {
      btnNewNote.dataset.hmV150Wired = '1';
      btnNewNote.addEventListener('click', () => {
        if (!isMobileViewport()) return;
        setTimeout(() => openNoteDetail('Nueva nota'), 60);
      });
    }

    // Cerrar Nota o Drawer de Tareas con botón Atrás de Android
    window.addEventListener('popstate', () => {
      if (!isMobileViewport()) return;
      if (document.body.classList.contains('mobile-note-detail-open')) {
        closeNoteDetail(true);
      } else if (document.body.classList.contains('mobile-tasks-sheet-open')) {
        document.body.classList.remove('mobile-tasks-sheet-open');
      }
    });

    // Cerrar nota al cambiar a desktop o al cambiar de pestaña principal
    document.addEventListener('hadron:viewport-change', (ev) => {
      if (ev && ev.detail && ev.detail.viewport !== 'mobile') {
        closeNoteDetail(true);
      }
    });
    document.addEventListener('click', (ev) => {
      if (ev.target && ev.target.closest && ev.target.closest('[data-mobile-tab]')) {
        document.body.classList.remove('mobile-note-detail-open');
      }
    }, true);
  }

  function initMobileWorkspace() {
    ensureNoteMobileChrome();
    wireVisualViewportKeyboard();
    wireNotesTriggers();
    wireTasksAndCalendarMobile();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initMobileWorkspace);
  } else {
    initMobileWorkspace();
  }

  window.HadronMobileWorkspace = {
    openNoteDetail,
    closeNoteDetail,
    syncTasksFabBadge
  };
})();
