/**
 * src-web/js/hadron_notes_md.js
 * HADRON v1.3.0-nightly.9 (Sprint AC) — Notas Minimalistas con Live Preview Línea por Línea
 *
 * - Panel lateral unificado (Categorías + Notas) pegado sin separación al editor central.
 * - Categorías con 32 íconos y eliminación con opción de mover notas a otra categoría o borrar todo.
 * - Controles arriba a la derecha: Switch animado Live Preview / Vista Previa, ? Ayuda y ⋮ Submenú.
 * - Live Preview verdadero línea por línea (estilo Obsidian):
 *   la línea activa se edita en Markdown con autocompletado [[...]], y al cambiar de línea con el cursor
 *   (flechas, Enter o clic) la línea anterior se renderiza al instante con botones CRM clicables.
 * - Vínculos al pie separados únicamente en Vínculos salientes y Vínculos entrantes.
 */
(function () {
  'use strict';

  const ICON_CHOICES = [
    '📝', '🏠', '🏢', '🏡', '🏗️', '🔑', '👤', '👥',
    '💬', '💰', '💵', '📊', '📈', '💡', '📋', '⚖️',
    '📜', '📌', '📍', '⭐', '🔥', '✅', '🗓️', '⏰',
    '📁', '📚', '🔍', '🚗', '🌳', '🛠️', '🎯', '💼'
  ];

  const LIVE_PREVIEW_KEY = 'hadron_notes_live_preview';

  function esc(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function countWords(text) {
    const clean = String(text || '')
      .replace(/\[\[[^\]|]+\|([^\]]+)\]\]/g, '$1')
      .replace(/[#*_>`~[\]()]/g, ' ')
      .trim();
    if (!clean) return 0;
    return clean.split(/\s+/).filter(Boolean).length;
  }

  function extractWikilinks(text) {
    const links = [];
    const re = /\[\[([^\[\]]+)\]\]/g;
    let m;
    while ((m = re.exec(String(text || ''))) !== null) {
      const inner = m[1].trim();
      if (!inner) continue;
      let target = inner;
      let label = inner;
      if (inner.includes('|')) {
        const parts = inner.split('|');
        target = parts[0].trim();
        label = parts.slice(1).join('|').trim() || target;
      }
      let kind = 'note';
      let id = target;
      if (/^(https?:\/\/|www\.)/i.test(target)) {
        kind = 'url';
        id = (window.HadronLinkify && window.HadronLinkify.cleanTrackingUrl)
          ? window.HadronLinkify.cleanTrackingUrl(target)
          : (/^www\./i.test(target) ? 'https://' + target : target);
        if (label === target && window.HadronLinkify && window.HadronLinkify.shortenUrlLabel) {
          label = window.HadronLinkify.shortenUrlLabel(id);
        }
      } else if (target.includes(':')) {
        const idx = target.indexOf(':');
        const prefix = target.slice(0, idx).trim().toLowerCase();
        if (['prop', 'client', 'inquiry', 'task', 'activity', 'note'].includes(prefix)) {
          kind = prefix;
          id = target.slice(idx + 1).trim();
        }
      }
      links.push({ raw: m[0], kind, id, label });
    }
    return links;
  }

  function kindBadgeMeta(kind) {
    switch (kind) {
      case 'prop': return { icon: '🏠', cls: 'bg-[#0a84ff]/20 text-[#64d2ff] border-[#0a84ff]/40', name: 'Propiedad' };
      case 'client': return { icon: '👤', cls: 'bg-[#bf5af2]/20 text-[#d8b4fe] border-[#bf5af2]/40', name: 'Cliente' };
      case 'inquiry': return { icon: '💬', cls: 'bg-[#30d158]/20 text-[#30d158] border-[#30d158]/40', name: 'Búsqueda' };
      case 'task': return { icon: '✅', cls: 'bg-[#ff9f0a]/20 text-[#ff9f0a] border-[#ff9f0a]/40', name: 'Tarea/Evento' };
      case 'activity': return { icon: '🗓️', cls: 'bg-[#5e5ce6]/20 text-[#a5a4ff] border-[#5e5ce6]/40', name: 'Actividad' };
      case 'url': return { icon: '↗', cls: 'bg-[#0a84ff]/20 text-[#64d2ff] border-[#0a84ff]/40', name: 'Enlace web' };
      default: return { icon: '📝', cls: 'bg-white/10 text-[#f2f2f7] border-white/20', name: 'Nota' };
    }
  }

  function formatInlineMarkdown(txt) {
    let s = esc(txt);
    s = s.replace(/\[\[([^\[\]]+)\]\]/g, (_, inner) => {
      const parsed = extractWikilinks(`[[${inner}]]`)[0];
      if (!parsed) return `[[${inner}]]`;
      const meta = kindBadgeMeta(parsed.kind);
      if (parsed.kind === 'url') {
        return `<a href="${esc(parsed.id)}" data-ext-url="${esc(parsed.id)}" class="hadron-ext-link inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded-md border text-[11px] font-medium align-baseline hover:brightness-125 transition cursor-pointer ${meta.cls}" title="Abrir en navegador: ${esc(parsed.id)}">${meta.icon} ${esc(parsed.label)}</a>`;
      }
      return `<button type="button" data-md-link-kind="${esc(parsed.kind)}" data-md-link-id="${esc(parsed.id)}" data-md-link-label="${esc(parsed.label)}" class="inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded-md border text-[11px] font-medium align-baseline hover:brightness-125 transition ${meta.cls}">${meta.icon} ${esc(parsed.label)}</button>`;
    });
    s = s.replace(/`([^`]+)`/g, '<code class="px-1 py-0.5 rounded bg-black/50 text-[#64d2ff] font-mono-code text-[11px]">$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong class="font-bold text-white">$1</strong>');
    s = s.replace(/__([^_]+)__/g, '<strong class="font-bold text-white">$1</strong>');
    s = s.replace(/\*([^*]+)\*/g, '<em class="italic text-[#e5e5ea]">$1</em>');
    s = s.replace(/~~([^~]+)~~/g, '<del class="line-through text-[#8e8e93]">$1</del>');
    return s;
  }

  /**
   * Renderiza una sola línea Markdown para Live Preview línea por línea.
   */
  function renderSingleLineHtml(ln) {
    const rawHtml = _renderSingleLineCore(ln);
    return (window.HadronSpellcheck && window.HadronSpellcheck.annotateHtml)
      ? window.HadronSpellcheck.annotateHtml(rawHtml)
      : rawHtml;
  }

  function _renderSingleLineCore(ln) {
    const trimmed = String(ln || '').trim();
    if (!trimmed) {
      return '<div class="min-h-[22px]">&nbsp;</div>';
    }
    const calloutM = trimmed.match(/^>\s*\[!(NOTE|TIP|WARNING|IMPORTANT|INFO)\]\s*(.*)$/i);
    if (calloutM) {
      const kind = calloutM[1].toUpperCase();
      const title = calloutM[2] || kind;
      const borderCol = kind === 'WARNING' ? 'border-[#ff9f0a] bg-[#ff9f0a]/10 text-[#ffd60a]' : (kind === 'TIP' ? 'border-[#30d158] bg-[#30d158]/10 text-[#30d158]' : 'border-[#0a84ff] bg-[#0a84ff]/10 text-[#64d2ff]');
      return `<div class="border-l-4 ${borderCol} rounded-r-lg px-3 py-1.5 my-1 text-xs font-semibold">${esc(title)}</div>`;
    }
    if (trimmed.startsWith('> ')) {
      return `<blockquote class="border-l-2 border-white/30 pl-3 py-0.5 text-xs text-[#aeaeb2] italic">${formatInlineMarkdown(trimmed.slice(2))}</blockquote>`;
    }
    if (/^#{1,3}\s+/.test(trimmed)) {
      const lvl = trimmed.match(/^(#{1,3})\s+/)[1].length;
      const content = trimmed.slice(lvl + 1);
      const cls = lvl === 1 ? 'text-xl font-bold text-white py-0.5' : (lvl === 2 ? 'text-base font-bold text-[#f2f2f7] py-0.5' : 'text-sm font-semibold text-[#64d2ff] py-0.5');
      return `<div class="${cls}">${formatInlineMarkdown(content)}</div>`;
    }
    const chkM = trimmed.match(/^[-*]\s+\[([ xX])\]\s+(.*)$/);
    if (chkM) {
      const checked = chkM[1].toLowerCase() === 'x';
      return `<div class="flex items-start gap-2 text-[13px] ${checked ? 'line-through text-[#8e8e93]' : 'text-[#e5e5ea]'}"><span data-toggle-chk="1" class="cursor-pointer select-none">${checked ? '☑️' : '⬜'}</span><span>${formatInlineMarkdown(chkM[2])}</span></div>`;
    }
    if (/^[-*•]\s+/.test(trimmed)) {
      return `<div class="flex items-start gap-2 pl-2 text-[13px] text-[#e5e5ea]"><span class="text-[#8e8e93]">•</span><span>${formatInlineMarkdown(trimmed.replace(/^[-*•]\s+/, ''))}</span></div>`;
    }
    const olM = trimmed.match(/^(\d+\.)\s+(.*)$/);
    if (olM) {
      return `<div class="flex items-start gap-2 pl-2 text-[13px] text-[#e5e5ea]"><span class="text-[#8e8e93] font-mono-code text-xs">${esc(olM[1])}</span><span>${formatInlineMarkdown(olM[2])}</span></div>`;
    }
    return `<div class="text-[13px] text-[#e5e5ea] leading-relaxed">${formatInlineMarkdown(trimmed)}</div>`;
  }

  function renderFullMarkdownHtml(md) {
    const raw = String(md || '').replace(/\r\n/g, '\n');
    if (!raw.trim()) {
      return '<p class="text-xs text-[#636366] italic">Nota vacía.</p>';
    }
    return raw.split('\n').map(renderSingleLineHtml).join('');
  }

  window.HadronNotes = {
    app: null,
    notes: [],
    categories: [],
    activeCategory: 'ALL',
    activeNoteId: null,
    openTabIds: [],
    readOnlyPreview: false, // false = Live Preview / Editable | true = Vista Previa no editable
    livePreviewEnabled: true,
    activeLineIdx: -1,
    saveTimer: null,
    acItems: [],
    acIndex: 0,
    acStartPos: -1,
    acTargetInput: null,
    selectedIcon: '📁',
    pendingDeleteCategory: null,

    init(app) {
      this.app = app;
      this.loadLivePreviewPreference();
      this.bindUi();
      this.refresh();
    },

    loadLivePreviewPreference() {
      try {
        const stored = localStorage.getItem(LIVE_PREVIEW_KEY);
        this.livePreviewEnabled = stored === null ? true : stored === 'true';
      } catch (_) {
        this.livePreviewEnabled = true;
      }
      const optEl = document.getElementById('optNotesLivePreview');
      if (optEl) optEl.checked = this.livePreviewEnabled;
    },

    async refresh() {
      try {
        const res = await fetch('/api/notes');
        if (!res.ok) return;
        const data = await res.json();
        this.categories = Array.isArray(data.categories) ? data.categories : [];
        this.notes = Array.isArray(data.notes) ? data.notes : [];
        if (!this.activeNoteId && this.notes.length) {
          this.activeNoteId = this.notes[0].id;
        } else if (this.activeNoteId && !this.notes.some(n => n.id === this.activeNoteId)) {
          this.activeNoteId = this.notes.length ? this.notes[0].id : null;
        }
        this.renderAll();
      } catch (err) {
        console.warn('[HADRON Notes] Error cargando notas:', err);
      }
    },

    getActiveNote() {
      return this.notes.find(n => n.id === this.activeNoteId) || null;
    },

    autoResizeTextarea(ta) {
      const el = ta || document.getElementById('noteBodyInput');
      if (!el) return;
      el.style.height = 'auto';
      el.style.height = Math.max(320, el.scrollHeight + 16) + 'px';
    },

    scheduleSave() {
      const stEl = document.getElementById('noteSaveStatus');
      if (stEl) stEl.textContent = 'Guardando...';
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => this.saveActiveNote(), 650);
    },

    bindUi() {
      // Nueva nota (botón "+" junto al buscador)
      document.getElementById('btnNewNote')?.addEventListener('click', () => this.createNewNote());
      document.getElementById('btnNoteNewTab')?.addEventListener('click', () => this.createNewNote());
      const notesAside = document.getElementById('notesSidebarAside');
      const toggleAsideBtn = document.getElementById('btnToggleNotesSidebar');
      if (notesAside && toggleAsideBtn) {
        let collapsed = false;
        try { collapsed = localStorage.getItem('hadron_notes_sidebar_collapsed') === '1'; } catch (_) {}
        const syncAside = () => {
          notesAside.classList.toggle('hadron-notes-rail-collapsed', collapsed);
          toggleAsideBtn.setAttribute('aria-pressed', String(!collapsed));
          toggleAsideBtn.classList.toggle('text-[#0a84ff]', !collapsed);
        };
        syncAside();
        toggleAsideBtn.addEventListener('click', () => {
          collapsed = !collapsed;
          try { localStorage.setItem('hadron_notes_sidebar_collapsed', collapsed ? '1' : '0'); } catch (_) {}
          syncAside();
        });
      }

      // Importación .md desde Archivos y Exportaciones (siempre asigna categoría "General")
      document.getElementById('btnImportMdFromFiles')?.addEventListener('click', () => {
        document.getElementById('inputImportMdFromFiles')?.click();
      });
      document.getElementById('inputImportMdFromFiles')?.addEventListener('change', async (e) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        if (!files.length) return;
        let imported = 0;
        for (const f of files) {
          const text = await f.text();
          const stem = f.name.replace(/\.md$/i, '').trim() || 'Nota importada';
          const res = await fetch('/api/notes/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: 'note_' + Date.now() + '_' + imported,
              title: stem,
              category: 'General',
              categoryIcon: '📝',
              tags: '',
              body: text
            })
          });
          if (res.ok) imported++;
        }
        if (imported) {
          await this.refresh();
          this.app?.toast(`Se importaron ${imported} nota(s) .md en la categoría General.`, 'success');
        }
      });

      // Preferencia Live Preview en Opciones
      document.getElementById('optNotesLivePreview')?.addEventListener('change', (e) => {
        this.livePreviewEnabled = Boolean(e.target.checked);
        try { localStorage.setItem(LIVE_PREVIEW_KEY, String(this.livePreviewEnabled)); } catch (_) {}
        this.activeLineIdx = -1;
        this.syncEditorVisibility();
      });

      // Toggle formulario de nueva categoría
      const catForm = document.getElementById('formNewNoteCategory');
      document.getElementById('btnToggleNewCat')?.addEventListener('click', () => {
        catForm?.classList.toggle('hidden');
        this.renderIconPicker();
      });
      document.getElementById('btnCancelNewCat')?.addEventListener('click', () => catForm?.classList.add('hidden'));
      catForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const inp = document.getElementById('newNoteCatName');
        const name = (inp?.value || '').trim();
        if (!name) return;
        if (this.categories.some(c => c.name.toLowerCase() === name.toLowerCase())) {
          this.app?.toast('Ya existe una categoría con ese nombre.', 'warn');
          return;
        }
        this.categories.push({ id: 'cat_' + Date.now(), name, icon: this.selectedIcon || '📁' });
        await fetch('/api/notes/categories', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ categories: this.categories })
        });
        inp.value = '';
        catForm.classList.add('hidden');
        this.activeCategory = name;
        this.renderAll();
        this.app?.toast(`Categoría "${name}" creada.`, 'success');
      });

      // Modal eliminar categoría
      const delModal = document.getElementById('deleteNoteCatModal');
      const closeDelCat = () => {
        if (!delModal) return;
        delModal.classList.add('hidden');
        delModal.classList.remove('flex');
        this.pendingDeleteCategory = null;
      };
      document.getElementById('btnCloseDelCatModal')?.addEventListener('click', closeDelCat);
      document.getElementById('btnCancelDelCatModal')?.addEventListener('click', closeDelCat);
      window.bindSafeBackdropClose?.(delModal, closeDelCat);

      document.getElementById('btnDelCatMoveNotes')?.addEventListener('click', async () => {
        if (!this.pendingDeleteCategory) return;
        const targetCat = document.getElementById('delCatTargetSelect')?.value || 'General';
        await this.executeDeleteCategory(this.pendingDeleteCategory, 'move', targetCat);
        closeDelCat();
      });
      document.getElementById('btnDelCatDeleteAll')?.addEventListener('click', async () => {
        if (!this.pendingDeleteCategory) return;
        const cat = this.pendingDeleteCategory;
        const ok = await window.HadronConfirm("Eliminar categoría y notas", `¿Eliminar definitivamente la categoría "${cat}" y TODAS las notas .md que contiene? Esta acción no se puede deshacer.`, "Sí, eliminar todo", true);
        if (!ok) return;
        await this.executeDeleteCategory(cat, 'delete_notes', 'General');
        closeDelCat();
      });

      // Buscador contextual de notas
      document.getElementById('notesSearchInput')?.addEventListener('input', () => this.renderNotesList());

      // Submenú ⋮ y Popover ? (a la derecha)
      const menuBtn = document.getElementById('btnNoteMenu');
      const menuPop = document.getElementById('noteContextMenu');
      const helpBtn = document.getElementById('btnNoteHelp');
      const helpPop = document.getElementById('noteHelpPopover');

      menuBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        helpPop?.classList.add('hidden');
        menuPop?.classList.toggle('hidden');
      });
      helpBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        menuPop?.classList.add('hidden');
        helpPop?.classList.toggle('hidden');
      });
      document.addEventListener('click', (e) => {
        if (menuPop && !menuPop.contains(e.target) && e.target !== menuBtn) menuPop.classList.add('hidden');
        if (helpPop && !helpPop.contains(e.target) && e.target !== helpBtn) helpPop.classList.add('hidden');
      });

      // Switch animado estilo interruptor de luz (Live Preview <-> Vista Previa solo lectura)
      document.getElementById('btnNoteModeSwitch')?.addEventListener('click', () => {
        this.readOnlyPreview = !this.readOnlyPreview;
        this.activeLineIdx = -1;
        this.hideAutocomplete();
        this.syncEditorVisibility();
      });

      // Título + Categoría
      document.getElementById('noteTitleInput')?.addEventListener('input', () => {
        const note = this.getActiveNote();
        if (!note) return;
        note.title = document.getElementById('noteTitleInput').value;
        this.scheduleSave();
      });
      document.getElementById('noteCategorySelect')?.addEventListener('change', () => {
        const note = this.getActiveNote();
        if (!note) return;
        const catName = document.getElementById('noteCategorySelect').value;
        const catObj = this.categories.find(c => c.name === catName);
        note.category = catName;
        note.categoryIcon = catObj ? catObj.icon : '📝';
        this.saveActiveNote();
      });

      // Textarea completo (solo cuando Live Preview está desactivado en Opciones)
      const bodyEl = document.getElementById('noteBodyInput');
      bodyEl?.addEventListener('input', () => {
        const note = this.getActiveNote();
        if (!note) return;
        note.body = bodyEl.value;
        this.autoResizeTextarea(bodyEl);
        this.updateWordCount(note);
        this.renderLinks(note);
        this.handleAutocompleteInput(bodyEl);
        this.scheduleSave();
      });
      bodyEl?.addEventListener('keydown', (e) => this.handleAutocompleteKeydown(e, bodyEl));
      bodyEl?.addEventListener('blur', () => setTimeout(() => this.hideAutocomplete(), 180));

      // Guardar manual + Eliminar nota
      document.getElementById('btnSaveNoteNow')?.addEventListener('click', () => {
        menuPop?.classList.add('hidden');
        this.saveActiveNote(true);
      });
      document.getElementById('btnNoteArchive')?.addEventListener('click', async () => {
        const note = this.getActiveNote();
        if (!note) return;
        const isArch = String(note.category || '').toLowerCase() === 'archivadas';
        note.category = isArch ? 'General' : 'Archivadas';
        document.getElementById('noteContextMenu')?.classList.add('hidden');
        await this.saveActiveNote(true);
        this.renderCategoriesSidebar();
        this.renderNotesList();
      });
      document.getElementById('btnNotesBulkMove')?.addEventListener('click', async () => {
        const ids = Array.from(this.selectedNoteIds || []);
        const targetCat = document.getElementById('notesBulkCatSelect')?.value || 'General';
        if (!ids.length) return;
        for (const id of ids) {
          const n = this.notes.find(x => x.id === id);
          if (!n) continue;
          n.category = targetCat;
          await fetch('/api/notes/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(n) }).catch(() => {});
        }
        this.selectedNoteIds.clear();
        this.renderCategoriesSidebar();
        this.renderNotesList();
      });
      document.getElementById('btnNotesBulkArchive')?.addEventListener('click', async () => {
        const ids = Array.from(this.selectedNoteIds || []);
        if (!ids.length) return;
        for (const id of ids) {
          const n = this.notes.find(x => x.id === id);
          if (!n) continue;
          n.category = String(n.category || '').toLowerCase() === 'archivadas' ? 'General' : 'Archivadas';
          await fetch('/api/notes/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(n) }).catch(() => {});
        }
        this.selectedNoteIds.clear();
        this.renderCategoriesSidebar();
        this.renderNotesList();
      });
      document.getElementById('btnNotesBulkDelete')?.addEventListener('click', async () => {
        const ids = Array.from(this.selectedNoteIds || []);
        if (!ids.length) return;
        const ok = window.HadronConfirm
          ? await window.HadronConfirm('Eliminar notas seleccionadas', `¿Eliminar definitivamente ${ids.length} nota(s) seleccionada(s)? Esta acción no se puede deshacer.`, 'Sí, eliminar', true)
          : false;
        if (!ok) return;
        for (const id of ids) {
          const n = this.notes.find(x => x.id === id);
          if (!n) continue;
          await fetch('/api/notes/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ filename: n.filename }) }).catch(() => {});
        }
        this.notes = this.notes.filter(n => !this.selectedNoteIds.has(n.id));
        this.selectedNoteIds.clear();
        if (!this.notes.some(n => n.id === this.activeNoteId)) {
          this.activeNoteId = this.notes[0] ? this.notes[0].id : null;
        }
        this.renderCategoriesSidebar();
        this.renderNotesList();
        this.renderEditor();
      });
      document.getElementById('btnDeleteNote')?.addEventListener('click', () => {
        menuPop?.classList.add('hidden');
        this.deleteActiveNote();
      });
    },

    // ==================== LIVE PREVIEW LÍNEA POR LÍNEA ====================
    renderLivePreviewLines(focusIdx = null, cursorPos = null) {
      const container = document.getElementById('noteLiveLines');
      const note = this.getActiveNote();
      if (!container || !note) return;

      const raw = String(note.body || '').replace(/\r\n/g, '\n');
      const lines = raw.split('\n');
      if (!lines.length) lines.push('');

      if (focusIdx !== null) {
        this.activeLineIdx = Math.max(0, Math.min(focusIdx, lines.length - 1));
      }

      container.innerHTML = lines.map((ln, idx) => {
        if (!this.readOnlyPreview && idx === this.activeLineIdx) {
          return `
            <div class="relative my-0.5 rounded-md bg-white/[0.04] px-1.5 py-0.5" data-live-row="${idx}">
              <textarea data-live-input="${idx}" rows="1" placeholder="${idx === 0 && lines.length === 1 ? 'Escribí en Markdown... Usá [[ para vincular el CRM.' : ''}" class="w-full bg-transparent border-0 outline-none focus:ring-0 text-[13px] font-mono-code text-white leading-relaxed resize-none overflow-hidden p-0 block">${esc(ln)}</textarea>
            </div>`;
        }
        return `
          <div data-live-line="${idx}" class="rounded-md px-1.5 py-0.5 transition ${this.readOnlyPreview ? '' : 'hover:bg-white/[0.03] cursor-text'}">
            ${idx === 0 && lines.length === 1 && !ln.trim()
              ? '<div class="text-xs text-[#636366] italic py-0.5">Hacé clic acá para escribir en Markdown... Usá <code class="font-mono-code text-[#64d2ff]">[[</code> para vincular el CRM.</div>'
              : renderSingleLineHtml(ln)}
          </div>`;
      }).join('');

      // Botones clicables [[...]] en líneas renderizadas
      container.querySelectorAll('[data-md-link-kind]').forEach(b => b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openEntityLink(b.dataset.mdLinkKind, b.dataset.mdLinkId, b.dataset.mdLinkLabel);
      }));

      // Toggle checkbox directo en Live Preview
      container.querySelectorAll('[data-toggle-chk]').forEach(sp => sp.addEventListener('click', (e) => {
        if (this.readOnlyPreview) return;
        e.stopPropagation();
        const row = sp.closest('[data-live-line]');
        if (!row) return;
        const idx = Number(row.dataset.liveLine);
        const curLines = String(note.body || '').replace(/\r\n/g, '\n').split('\n');
        if (curLines[idx] !== undefined) {
          curLines[idx] = curLines[idx].replace(/^(\s*[-*]\s+\[)([ xX])(\])/, (_, a, c, b) => a + (c.toLowerCase() === 'x' ? ' ' : 'x') + b);
          note.body = curLines.join('\n');
          this.renderLivePreviewLines();
          this.scheduleSave();
        }
      }));

      // Clic en cualquier línea renderizada -> editar esa línea
      if (!this.readOnlyPreview) {
        container.querySelectorAll('[data-live-line]').forEach(row => row.addEventListener('click', () => {
          const idx = Number(row.dataset.liveLine);
          this.renderLivePreviewLines(idx, null);
        }));
      }

      // Enlazar eventos del input de la línea activa
      const activeTa = container.querySelector('[data-live-input]');
      if (activeTa) {
        const resizeOne = () => {
          activeTa.style.height = 'auto';
          activeTa.style.height = Math.max(24, activeTa.scrollHeight) + 'px';
        };
        resizeOne();
        const pos = cursorPos !== null ? Math.max(0, Math.min(cursorPos, activeTa.value.length)) : activeTa.value.length;
        activeTa.focus();
        activeTa.setSelectionRange(pos, pos);

        activeTa.addEventListener('paste', (e) => {
          const pasted = (e.clipboardData || window.clipboardData)?.getData('text') || '';
          const trimmed = pasted.trim();
          if (/^(?:https?:\/\/|www\.)\S+$/i.test(trimmed) && !trimmed.includes('[[')) {
            e.preventDefault();
            const cleanUrl = (window.HadronLinkify && window.HadronLinkify.cleanTrackingUrl)
              ? window.HadronLinkify.cleanTrackingUrl(trimmed)
              : trimmed;
            const title = (window.HadronLinkify && window.HadronLinkify.suggestTitleFromUrl)
              ? window.HadronLinkify.suggestTitleFromUrl(cleanUrl)
              : cleanUrl;
            const token = `[[${cleanUrl}|${title}]]`;
            const s0 = activeTa.selectionStart ?? activeTa.value.length;
            const s1 = activeTa.selectionEnd ?? activeTa.value.length;
            const nextVal = activeTa.value.slice(0, s0) + token + activeTa.value.slice(s1);
            activeTa.value = nextVal;
            const newPos = s0 + token.length;
            activeTa.setSelectionRange(newPos, newPos);
            const idx = Number(activeTa.dataset.liveInput);
            const curLines = String(note.body || '').replace(/\r\n/g, '\n').split('\n');
            curLines[idx] = nextVal;
            note.body = curLines.join('\n');
            this.updateWordCount(note);
            this.renderLinks(note);
            this.scheduleSave();
            resizeOne();
          }
        });

        activeTa.addEventListener('input', () => {
          resizeOne();
          const idx = Number(activeTa.dataset.liveInput);
          const curLines = String(note.body || '').replace(/\r\n/g, '\n').split('\n');
          curLines[idx] = activeTa.value;
          note.body = curLines.join('\n');
          this.updateWordCount(note);
          this.renderLinks(note);
          this.handleAutocompleteInput(activeTa);
          this.scheduleSave();
        });

        activeTa.addEventListener('keydown', (e) => {
          // Si el popover [[...]] está abierto, delegar flechas/Enter/Tab/Esc
          const pop = document.getElementById('noteLinkAutocomplete');
          if (pop && !pop.classList.contains('hidden')) {
            this.handleAutocompleteKeydown(e, activeTa);
            return;
          }
          const idx = Number(activeTa.dataset.liveInput);
          const curLines = String(note.body || '').replace(/\r\n/g, '\n').split('\n');
          const curVal = activeTa.value;
          const selStart = activeTa.selectionStart;

          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            const before = curVal.slice(0, selStart);
            const after = curVal.slice(activeTa.selectionEnd);
            curLines.splice(idx, 1, before, after);
            note.body = curLines.join('\n');
            this.scheduleSave();
            this.renderLivePreviewLines(idx + 1, 0);
          } else if (e.key === 'ArrowUp' && idx > 0) {
            // Mover a la línea anterior y renderizar la actual al instante
            e.preventDefault();
            this.renderLivePreviewLines(idx - 1, selStart);
          } else if (e.key === 'ArrowDown' && idx < curLines.length - 1) {
            // Mover a la línea siguiente y renderizar la actual al instante
            e.preventDefault();
            this.renderLivePreviewLines(idx + 1, selStart);
          } else if (e.key === 'Backspace' && selStart === 0 && activeTa.selectionEnd === 0 && idx > 0) {
            e.preventDefault();
            const prevLen = curLines[idx - 1].length;
            curLines[idx - 1] = curLines[idx - 1] + curVal;
            curLines.splice(idx, 1);
            note.body = curLines.join('\n');
            this.scheduleSave();
            this.renderLivePreviewLines(idx - 1, prevLen);
          } else if (e.key === 'Escape') {
            this.activeLineIdx = -1;
            this.renderLivePreviewLines();
          }
        });

        activeTa.addEventListener('blur', () => {
          setTimeout(() => {
            const pop = document.getElementById('noteLinkAutocomplete');
            if (pop && !pop.classList.contains('hidden')) return;
            // Si el foco salió de las líneas de la nota, renderizar también la línea que estaba activa
            if (!container.contains(document.activeElement)) {
              this.activeLineIdx = -1;
              this.renderLivePreviewLines();
            }
          }, 160);
        });
      }
    },

    syncEditorVisibility() {
      const rawWrap = document.getElementById('noteEditPane');
      const liveWrap = document.getElementById('noteLiveLines');
      const readWrap = document.getElementById('noteRenderedCanvas');
      const titleInp = document.getElementById('noteTitleInput');
      const swBtn = document.getElementById('btnNoteModeSwitch');
      const swKnob = document.getElementById('noteSwitchKnob');
      const swLabel = document.getElementById('noteSwitchLabel');

      // Animación tipo interruptor de luz
      if (swBtn && swKnob) {
        swBtn.setAttribute('aria-pressed', String(this.readOnlyPreview));
        if (this.readOnlyPreview) {
          swBtn.classList.remove('bg-white/15', 'border-white/20');
          swBtn.classList.add('bg-[#ff9f0a]/30', 'border-[#ff9f0a]/70');
          swKnob.style.transform = 'translateX(20px)';
          swKnob.textContent = '👁️';
          if (swLabel) swLabel.textContent = 'Vista previa';
        } else {
          swBtn.classList.add('bg-white/15', 'border-white/20');
          swBtn.classList.remove('bg-[#ff9f0a]/30', 'border-[#ff9f0a]/70');
          swKnob.style.transform = 'translateX(0px)';
          swKnob.textContent = '✏️';
          if (swLabel) swLabel.textContent = this.livePreviewEnabled ? 'Live Preview' : 'Editar';
        }
      }

      if (titleInp) titleInp.readOnly = this.readOnlyPreview;

      const note = this.getActiveNote();
      if (this.readOnlyPreview) {
        rawWrap?.classList.add('hidden');
        liveWrap?.classList.add('hidden');
        readWrap?.classList.remove('hidden');
        if (readWrap && note) {
          readWrap.innerHTML = renderFullMarkdownHtml(note.body || '');
          readWrap.querySelectorAll('[data-md-link-kind]').forEach(b => b.addEventListener('click', (e) => {
            e.stopPropagation();
            this.openEntityLink(b.dataset.mdLinkKind, b.dataset.mdLinkId, b.dataset.mdLinkLabel);
          }));
        }
      } else if (this.livePreviewEnabled) {
        rawWrap?.classList.add('hidden');
        readWrap?.classList.add('hidden');
        liveWrap?.classList.remove('hidden');
        this.renderLivePreviewLines();
      } else {
        liveWrap?.classList.add('hidden');
        readWrap?.classList.add('hidden');
        rawWrap?.classList.remove('hidden');
        const ta = document.getElementById('noteBodyInput');
        if (ta && note) {
          ta.value = note.body || '';
          this.autoResizeTextarea(ta);
        }
      }
    },

    openDeleteCategoryModal(catName) {
      this.pendingDeleteCategory = catName;
      const count = this.notes.filter(n => (n.category || 'General').toLowerCase() === catName.toLowerCase()).length;
      const titleEl = document.getElementById('delCatModalTitle');
      const descEl = document.getElementById('delCatModalDesc');
      const selEl = document.getElementById('delCatTargetSelect');
      if (titleEl) titleEl.textContent = `Eliminar categoría "${catName}"`;
      if (descEl) {
        descEl.textContent = count > 0
          ? `Esta categoría contiene ${count} nota(s). Elegí si querés moverlas a otra categoría o eliminar la categoría junto con todas sus notas.`
          : 'Esta categoría no contiene notas. Podés eliminarla de forma segura.';
      }
      if (selEl) {
        const targets = this.categories.filter(c => c.name.toLowerCase() !== catName.toLowerCase());
        if (!targets.some(c => c.name.toLowerCase() === 'general')) {
          targets.unshift({ name: 'General', icon: '📝' });
        }
        selEl.innerHTML = targets.map(c => `<option value="${esc(c.name)}">${esc(c.icon || '📁')} ${esc(c.name)}</option>`).join('');
      }
      const delModal = document.getElementById('deleteNoteCatModal');
      if (delModal) {
        delModal.classList.remove('hidden');
        delModal.classList.add('flex');
      }
    },

    async executeDeleteCategory(catName, mode, targetCategory) {
      try {
        const res = await fetch('/api/notes/categories/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: catName, mode, targetCategory })
        });
        if (!res.ok) throw new Error('Error eliminando categoría');
        if (this.activeCategory.toLowerCase() === catName.toLowerCase()) {
          this.activeCategory = 'ALL';
        }
        await this.refresh();
        const msg = mode === 'delete_notes'
          ? `Categoría "${catName}" y sus notas eliminadas.`
          : `Categoría "${catName}" eliminada; sus notas pasaron a "${targetCategory}".`;
        this.app?.toast(msg, 'success');
      } catch (_) {
        this.app?.toast('No se pudo eliminar la categoría.', 'error');
      }
    },

    renderIconPicker() {
      const box = document.getElementById('noteCatIconPicker');
      if (!box) return;
      box.innerHTML = ICON_CHOICES.map(ic => `
        <button type="button" data-pick-icon="${ic}" class="w-6 h-6 rounded-md text-xs flex items-center justify-center border transition ${this.selectedIcon === ic ? 'bg-[#0a84ff]/30 border-[#0a84ff]' : 'bg-black/30 border-white/10 hover:bg-white/10'}">${ic}</button>
      `).join('');
      box.querySelectorAll('[data-pick-icon]').forEach(b => b.addEventListener('click', () => {
        this.selectedIcon = b.dataset.pickIcon;
        this.renderIconPicker();
      }));
    },

    async createNewNote(prefillTitle = '', prefillBody = '') {
      const catObj = this.categories.find(c => c.name === this.activeCategory) || this.categories[0] || { name: 'General', icon: '📝' };
      const count = this.notes.length + 1;
      const title = prefillTitle || `Nueva Nota ${count}`;
      const res = await fetch('/api/notes/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'note_' + Date.now(),
          title,
          category: catObj.name,
          categoryIcon: catObj.icon,
          tags: '',
          body: prefillBody || ''
        })
      });
      if (!res.ok) {
        this.app?.toast('No se pudo crear la nota.', 'error');
        return;
      }
      const data = await res.json();
      if (data.note) {
        this.notes.unshift(data.note);
        this.activeNoteId = data.note.id;
        this.readOnlyPreview = false;
        this.activeLineIdx = 0;
        this.renderAll();
        const titleEl = document.getElementById('noteTitleInput');
        if (titleEl) { titleEl.focus(); titleEl.select(); }
      }
    },

    async saveNoteObject(note, showToast = false) {
      if (!note) return false;
      const prevFilename = note.filename || '';
      const payload = {
        id: note.id,
        title: (note.title || '').trim() || 'Nota sin titulo',
        prevFilename,
        category: note.category || 'General',
        categoryIcon: note.categoryIcon || '📝',
        tags: '',
        createdAt: note.createdAt || '',
        body: note.body || ''
      };
      try {
        const res = await fetch('/api/notes/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (!res.ok) throw new Error('Error guardando .md');
        const data = await res.json();
        if (data.note) {
          Object.assign(note, data.note);
          if (note.id === this.activeNoteId) {
            const fnBadge = document.getElementById('noteFilenameBadge');
            if (fnBadge) fnBadge.textContent = note.filename;
            const stEl = document.getElementById('noteSaveStatus');
            if (stEl) stEl.textContent = 'Guardado ✓';
          }
          this.renderCategoriesSidebar();
          this.renderNotesList();
          if (showToast) this.app?.toast(`Nota "${note.filename}" guardada.`, 'success');
          return true;
        }
      } catch (_) {
        const stEl = document.getElementById('noteSaveStatus');
        if (stEl) stEl.textContent = 'Error al guardar';
      }
      return false;
    },

    async saveActiveNote(showToast = false) {
      return this.saveNoteObject(this.getActiveNote(), showToast);
    },

    async deleteActiveNote() {
      const note = this.getActiveNote();
      if (!note) return;
      const ok = await window.HadronConfirm("Eliminar nota", `¿Eliminar definitivamente la nota "${note.title}" (${note.filename})?`, "Sí, eliminar nota", true);
      if (!ok) return;
      const res = await fetch('/api/notes/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: note.filename })
      });
      if (res.ok) {
        this.notes = this.notes.filter(n => n.id !== note.id);
        this.openTabIds = (this.openTabIds || []).filter(tid => tid !== note.id);
        this._persistOpenTabs();
        this.activeNoteId = this.openTabIds.length ? this.openTabIds[this.openTabIds.length - 1] : (this.notes.length ? this.notes[0].id : null);
        this.activeLineIdx = -1;
        this.renderAll();
        this.app?.toast('Nota eliminada.', 'info');
      }
    },

    renderAll() {
      this.renderCategoriesSidebar();
      this.renderNotesList();
      this.renderEditor();
    },

    renderCategoriesSidebar() {
      const box = document.getElementById('notesCategoriesList');
      if (!box) return;
      const total = this.notes.length;
      const countFor = (catName) => this.notes.filter(n => (n.category || 'General') === catName).length;
      const itemCls = (act) => act
        ? 'bg-[#0a84ff]/20 text-white font-semibold'
        : 'text-[#d1d1d6] hover:bg-white/5';

      box.innerHTML = `
        <button type="button" data-cat-filter="ALL" class="w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-xs transition mb-0.5 ${itemCls(this.activeCategory === 'ALL')}">
          <span class="truncate">📚 Todas las notas</span>
          <span class="text-[10px] font-mono-code text-[#8e8e93]">${this.notes.filter(n => String(n.category || '').toLowerCase() !== 'archivadas').length}</span>
        </button>
        <button type="button" data-cat-filter="Archivadas" class="w-full flex items-center justify-between px-2 py-1 rounded-lg text-[11px] transition mb-1 border-b border-white/10 ${itemCls(this.activeCategory === 'Archivadas')}">
          <span class="truncate">📦 Archivadas</span>
          <span class="text-[10px] font-mono-code text-[#8e8e93]">${countFor('Archivadas')}</span>
        </button>
        <div id="notesDraggableCats" class="space-y-0.5">
        ${this.categories.map((c, idx) => {
          const canDelete = String(c.name || '').toLowerCase() !== 'general';
          return `
            <div data-cat-drag-idx="${idx}" class="group flex items-center gap-0.5 rounded-lg border-2 border-transparent transition select-none cursor-grab active:cursor-grabbing ${itemCls(this.activeCategory === c.name)}">
              <span class="pl-1.5 text-[10px] text-[#636366] group-hover:text-[#aeaeb2] select-none shrink-0" title="Arrastrá hacia arriba o abajo para reordenar">⋮⋮</span>
              <button type="button" data-cat-filter="${esc(c.name)}" class="flex-1 min-w-0 flex items-center justify-between px-1.5 py-1.5 text-xs text-left">
                <span class="truncate">${esc(c.icon || '📁')} ${esc(c.name)}</span>
                <span class="text-[10px] font-mono-code text-[#8e8e93] ml-1">${countFor(c.name)}</span>
              </button>
              ${canDelete ? `<button type="button" data-del-cat="${esc(c.name)}" class="opacity-0 group-hover:opacity-100 px-1.5 py-1 text-[11px] text-[#98989d] hover:text-[#ff453a] transition" title="Eliminar categoría">×</button>` : ''}
            </div>`;
        }).join('')}
        </div>`;

      let suppressCatClick = false;
      box.querySelectorAll('[data-cat-filter]').forEach(b => b.addEventListener('click', (e) => {
        if (suppressCatClick) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        this.activeCategory = b.dataset.catFilter;
        this.renderCategoriesSidebar();
        this.renderNotesList();
      }));

      box.querySelectorAll('[data-del-cat]').forEach(b => b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openDeleteCategoryModal(b.dataset.delCat);
      }));

      // Reordenamiento vertical fluido basado en Pointer Events (inmune a WebView2 dragDropEnabled)
      const dragRows = Array.from(box.querySelectorAll('[data-cat-drag-idx]'));
      dragRows.forEach((row) => {
        row.addEventListener('pointerdown', (e) => {
          if (e.button !== 0) return;
          if (e.target && e.target.closest && e.target.closest('[data-del-cat]')) return;
          const fromIdx = Number(row.dataset.catDragIdx);
          if (Number.isNaN(fromIdx)) return;
          const startY = e.clientY;
          let activeDrag = false;
          let targetIdx = fromIdx;
          let placeAfter = false;

          const clearIndicators = () => {
            dragRows.forEach((r) => {
              r.classList.remove('opacity-50', 'border-t-[#0a84ff]', 'border-b-[#0a84ff]', 'bg-[#0a84ff]/15');
            });
          };

          const onMove = (ev) => {
            if (!activeDrag && Math.abs(ev.clientY - startY) < 6) return;
            if (!activeDrag) {
              activeDrag = true;
              row.classList.add('opacity-50');
            }
            ev.preventDefault();
            clearIndicators();
            row.classList.add('opacity-50');

            // Determinar sobre qué fila está el puntero verticalmente
            for (let i = 0; i < dragRows.length; i++) {
              const r = dragRows[i];
              const rect = r.getBoundingClientRect();
              if (ev.clientY >= rect.top && ev.clientY <= rect.bottom) {
                targetIdx = i;
                placeAfter = ev.clientY > (rect.top + rect.height / 2);
                if (i !== fromIdx) {
                  r.classList.add(placeAfter ? 'border-b-[#0a84ff]' : 'border-t-[#0a84ff]', 'bg-[#0a84ff]/15');
                }
                return;
              }
            }
            if (dragRows.length) {
              const firstRect = dragRows[0].getBoundingClientRect();
              const lastRect = dragRows[dragRows.length - 1].getBoundingClientRect();
              if (ev.clientY < firstRect.top) {
                targetIdx = 0;
                placeAfter = false;
                dragRows[0].classList.add('border-t-[#0a84ff]', 'bg-[#0a84ff]/15');
              } else if (ev.clientY > lastRect.bottom) {
                targetIdx = dragRows.length - 1;
                placeAfter = true;
                dragRows[dragRows.length - 1].classList.add('border-b-[#0a84ff]', 'bg-[#0a84ff]/15');
              }
            }
          };

          const onUp = async () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            clearIndicators();
            if (!activeDrag) return;
            suppressCatClick = true;
            setTimeout(() => { suppressCatClick = false; }, 100);

            let insertIdx = placeAfter ? targetIdx + 1 : targetIdx;
            if (insertIdx > fromIdx) insertIdx -= 1;
            if (insertIdx < 0) insertIdx = 0;
            if (insertIdx >= this.categories.length) insertIdx = this.categories.length - 1;
            if (insertIdx === fromIdx) return;

            const [moved] = this.categories.splice(fromIdx, 1);
            if (!moved) return;
            this.categories.splice(insertIdx, 0, moved);
            this.renderCategoriesSidebar();
            try {
              await fetch('/api/notes/categories', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ categories: this.categories })
              });
            } catch (_) {}
          };

          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', onUp);
          window.addEventListener('pointercancel', onUp);
        });
      });

      const sel = document.getElementById('noteCategorySelect');
      if (sel) {
        sel.innerHTML = this.categories.map(c => `<option value="${esc(c.name)}">${esc(c.icon || '📁')} ${esc(c.name)}</option>`).join('');
        const active = this.getActiveNote();
        if (active) sel.value = active.category || 'General';
      }
    },

    findNoteSearchMatch(note, query) {
      if (!query) return null;
      const tokens = query.toLowerCase().split(/\s+/).filter(t => t.length >= 2);
      if (!tokens.length) return null;
      const lines = String(note.body || '').replace(/\r\n/g, '\n').split('\n');
      for (let i = 0; i < lines.length; i++) {
        const low = lines[i].toLowerCase();
        const hitTok = tokens.find(t => low.includes(t));
        if (hitTok) {
          const pos = low.indexOf(hitTok);
          const start = Math.max(0, pos - 28);
          const end = Math.min(lines[i].length, pos + hitTok.length + 36);
          const prefix = start > 0 ? '…' : '';
          const suffix = end < lines[i].length ? '…' : '';
          const rawFrag = lines[i].slice(start, end);
          const re = new RegExp(`(${hitTok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig');
          const htmlFrag = prefix + esc(rawFrag).replace(re, '<mark class="bg-[#ffd60a]/30 text-[#ffd60a] rounded px-0.5">$1</mark>') + suffix;
          return { lineIdx: i, snippetHtml: htmlFrag };
        }
      }
      return null;
    },

    renderNotesList() {
      const box = document.getElementById('notesListSidebar');
      if (!box) return;
      this.selectedNoteIds = this.selectedNoteIds || new Set();
      const q = (document.getElementById('notesSearchInput')?.value || '').trim();
      let filtered = this.activeCategory === 'ALL'
        ? this.notes.filter(n => String(n.category || '').toLowerCase() !== 'archivadas')
        : this.notes.filter(n => (n.category || 'General') === this.activeCategory);

      if (q && window.HadronContextSearch) {
        filtered = window.HadronContextSearch.search(filtered, q, [
          { get: n => n.title || '', weight: 3.2 },
          { get: n => n.category || '', weight: 1.6 },
          { get: n => n.body || '', weight: 1.5 }
        ]);
      } else if (q) {
        const ql = q.toLowerCase();
        filtered = filtered.filter(n => `${n.title} ${n.category} ${n.body}`.toLowerCase().includes(ql));
      }

      const bulkBar = document.getElementById('notesBulkBar');
      const bulkCnt = document.getElementById('notesBulkCount');
      const bulkCatSel = document.getElementById('notesBulkCatSelect');
      if (bulkCatSel) {
        bulkCatSel.innerHTML = (this.categories || []).map(c => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('');
      }
      if (bulkBar) bulkBar.classList.toggle('hidden', this.selectedNoteIds.size === 0);
      if (bulkCnt) bulkCnt.textContent = `${this.selectedNoteIds.size} sel.`;

      if (!filtered.length) {
        box.innerHTML = `<div class="text-[11px] text-[#8e8e93] text-center py-6 px-2">${q ? 'Sin notas coincidentes.' : 'Sin notas aquí. Creá una con +.'}</div>`;
        return;
      }

      box.innerHTML = filtered.map(n => {
        const active = n.id === this.activeNoteId;
        const checked = this.selectedNoteIds.has(n.id);
        const matchInfo = q ? this.findNoteSearchMatch(n, q) : null;
        return `
          <div data-open-note="${esc(n.id)}" data-match-line="${matchInfo ? matchInfo.lineIdx : -1}" class="group px-2 py-2 cursor-pointer select-none border-b border-transparent hover:border-white/15 transition ${active ? 'bg-[#0a84ff]/15 text-white font-semibold' : 'text-[#d1d1d6] hover:bg-white/5'}">
            <div class="flex items-center gap-1.5">
              <input type="checkbox" data-note-sel="${esc(n.id)}" class="accent-[#0a84ff] shrink-0" ${checked ? 'checked' : ''} />
              <span class="text-xs shrink-0">${esc(n.categoryIcon || '📝')}</span>
              <span data-note-title-span="${esc(n.id)}" class="text-xs truncate flex-1" title="Doble clic para renombrar">${esc(n.title)}</span>
            </div>
            ${matchInfo ? `<div class="mt-1 pl-5 text-[10.5px] text-[#aeaeb2] leading-snug line-clamp-2 font-normal">${matchInfo.snippetHtml}</div>` : ''}
          </div>`;
      }).join('');

      box.querySelectorAll('[data-note-sel]').forEach(cb => {
        cb.addEventListener('click', (e) => e.stopPropagation());
        cb.addEventListener('change', () => {
          if (cb.checked) this.selectedNoteIds.add(cb.dataset.noteSel);
          else this.selectedNoteIds.delete(cb.dataset.noteSel);
          if (bulkBar) bulkBar.classList.toggle('hidden', this.selectedNoteIds.size === 0);
          if (bulkCnt) bulkCnt.textContent = `${this.selectedNoteIds.size} sel.`;
        });
      });

      box.querySelectorAll('[data-open-note]').forEach(row => {
        row.addEventListener('click', () => {
          const id = row.dataset.openNote;
          const targetLine = Number(row.dataset.matchLine);
          this.activeNoteId = id;
          this.activeLineIdx = targetLine >= 0 ? targetLine : -1;
          this.renderNotesList();
          this.renderEditor();
          if (targetLine >= 0) {
            setTimeout(() => {
              const targetEl = document.querySelector(`[data-live-input="${targetLine}"], [data-live-line="${targetLine}"]`);
              if (targetEl && targetEl.scrollIntoView) {
                targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
              }
            }, 60);
          }
        });
        row.addEventListener('dblclick', (e) => {
          e.stopPropagation();
          this.startInlineRename(row.dataset.openNote, row);
        });
      });
    },

    startInlineRename(noteId, rowEl) {
      const note = this.notes.find(n => n.id === noteId);
      const span = rowEl.querySelector(`[data-note-title-span="${CSS.escape(noteId)}"]`);
      if (!note || !span) return;
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.value = note.title || '';
      inp.className = 'cu-input flex-1 px-1.5 py-0.5 text-xs bg-black/60 text-white';
      span.replaceWith(inp);
      inp.focus();
      inp.select();

      let done = false;
      const commit = async (save) => {
        if (done) return;
        done = true;
        const nextTitle = inp.value.trim();
        if (save && nextTitle && nextTitle !== note.title) {
          note.title = nextTitle;
          await this.saveNoteObject(note, false);
          if (note.id === this.activeNoteId) {
            const titleEl = document.getElementById('noteTitleInput');
            if (titleEl) titleEl.value = note.title;
          }
        } else {
          this.renderNotesList();
        }
      };
      inp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); commit(true); }
        else if (ev.key === 'Escape') { ev.preventDefault(); commit(false); }
      });
      inp.addEventListener('blur', () => commit(true));
      inp.addEventListener('click', (ev) => ev.stopPropagation());
    },

    updateWordCount(note) {
      const wcEl = document.getElementById('noteWordCountMeta');
      if (!wcEl) return;
      const n = countWords(note ? note.body : '');
      wcEl.textContent = `${n} palabra${n === 1 ? '' : 's'}`;
    },

    renderEditor() {
      this._syncOpenTabs();
      const emptyEl = document.getElementById('notesEmptyState');
      const editorEl = document.getElementById('notesEditorWrap');
      const note = this.getActiveNote();
      if (note && !this.openTabIds.includes(note.id)) {
        this.openTabIds.push(note.id);
        this._persistOpenTabs();
      }
      this.renderNoteTabs();
      if (!note) {
        emptyEl?.classList.remove('hidden');
        editorEl?.classList.add('hidden');
        return;
      }
      emptyEl?.classList.add('hidden');
      editorEl?.classList.remove('hidden');

      document.getElementById('noteTitleInput').value = note.title || '';
      document.getElementById('noteFilenameBadge').textContent = note.filename || '';
      const catSel = document.getElementById('noteCategorySelect');
      if (catSel) catSel.value = note.category || 'General';
      document.getElementById('noteBodyInput').value = note.body || '';
      document.getElementById('noteSaveStatus').textContent = 'Guardado ✓';
      const createdEl = document.getElementById('noteCreatedAtMeta');
      if (createdEl) {
        createdEl.textContent = note.createdAt ? String(note.createdAt).replace('T', ' ').slice(0, 16) : '—';
      }
      this.updateWordCount(note);
      this.renderLinks(note);
      this.syncEditorVisibility();
    },

    renderLinks(note) {
      const myTitleLow = String(note.title || '').trim().toLowerCase();
      const myFileLow = String(note.filename || '').toLowerCase();

      // 1. Vínculos salientes ([[...]] en esta nota)
      const outBox = document.getElementById('noteOutgoingLinks');
      const outLinks = extractWikilinks(note.body || '');
      const linkedKeys = new Set();
      const uniqueOut = outLinks.filter(l => {
        const k = `${l.kind}:${l.id.toLowerCase()}`;
        if (linkedKeys.has(k)) return false;
        linkedKeys.add(k);
        return true;
      });
      if (outBox) {
        outBox.innerHTML = uniqueOut.length
          ? uniqueOut.map(l => {
              const meta = kindBadgeMeta(l.kind);
              return `<button type="button" data-md-link-kind="${esc(l.kind)}" data-md-link-id="${esc(l.id)}" data-md-link-label="${esc(l.label)}" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium hover:brightness-125 transition ${meta.cls}">${meta.icon} ${esc(l.label)} →</button>`;
            }).join('')
          : '<span class="text-[11px] text-[#636366]">Sin vínculos salientes.</span>';
        outBox.querySelectorAll('[data-md-link-kind]').forEach(b => b.addEventListener('click', () => {
          this.openEntityLink(b.dataset.mdLinkKind, b.dataset.mdLinkId, b.dataset.mdLinkLabel);
        }));
      }

      // 2. Vínculos entrantes (otras notas que enlazan esta nota con [[...]])
      const inBox = document.getElementById('noteIncomingLinks');
      const incomingNotes = this.notes.filter(other => {
        if (other.id === note.id) return false;
        const oLinks = extractWikilinks(other.body || '');
        return oLinks.some(l => l.kind === 'note' && (
          l.id.toLowerCase() === myFileLow ||
          l.id.toLowerCase() === myTitleLow ||
          l.label.toLowerCase() === myTitleLow
        ));
      });
      if (inBox) {
        inBox.innerHTML = incomingNotes.length
          ? incomingNotes.map(o => `<button type="button" data-jump-note="${esc(o.id)}" class="px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-[11px] text-[#64d2ff] transition">${esc(o.categoryIcon || '📝')} ${esc(o.title)}</button>`).join('')
          : '<span class="text-[11px] text-[#636366]">Sin vínculos entrantes.</span>';
        inBox.querySelectorAll('[data-jump-note]').forEach(b => b.addEventListener('click', () => this.jumpToNote(b.dataset.jumpNote)));
      }
    },

    jumpToNote(noteId) {
      this.activeNoteId = noteId;
      this.activeLineIdx = -1;
      this.renderNotesList();
      this.renderEditor();
    },

    // ==================== AUTOCOMPLETADO [[...]] CONECTADO AL CRM ====================
    buildEntityCatalog() {
      const st = (this.app && this.app.state) || {};
      const items = [];
      (st.properties || []).forEach(p => {
        items.push({ kind: 'prop', id: p.code || p.id, label: `${p.code || ''} · ${p.address || 'Propiedad'}`, sub: `${p.propertyType || ''} · ${p.location || ''}` });
      });
      (st.clients || []).forEach(c => {
        items.push({ kind: 'client', id: c.id, label: c.name || 'Cliente', sub: `${c.clientType || ''} · ${c.phone || ''}` });
      });
      (st.inquiries || []).forEach(q => {
        items.push({ kind: 'inquiry', id: q.id, label: `${q.name || 'Lead'} (${q.businessType || 'Búsqueda'})`, sub: `${q.propertyCode || 'Abierta'} · ${q.notes || ''}` });
      });
      (st.tasks || []).forEach(t => {
        items.push({ kind: 'task', id: t.id, label: t.title || 'Tarea', sub: `${t.itemType === 'event' ? 'Evento' : 'Tarea'} · ${String(t.deadline || '').slice(0, 10)}` });
      });
      (st.weekly_activity || []).forEach(wk => {
        (wk.actions || []).forEach((a, idx) => {
          items.push({ kind: 'activity', id: `${wk.weekStart || 'wk'}_${idx}`, label: `${a.category || 'Agenda'}: ${a.action || ''}`, sub: String(a.date || wk.weekStart || '') });
        });
      });
      this.notes.forEach(n => {
        if (n.id !== this.activeNoteId) {
          items.push({ kind: 'note', id: n.filename || n.title, label: n.title || 'Nota', sub: `Nota · ${n.category || 'General'}` });
        }
      });
      return items;
    },

    handleAutocompleteInput(textarea) {
      const pos = textarea.selectionStart;
      const before = textarea.value.slice(0, pos);
      const openIdx = before.lastIndexOf('[[');
      if (openIdx === -1 || before.slice(openIdx).includes(']]') || before.slice(openIdx).includes('\n')) {
        this.hideAutocomplete();
        return;
      }
      const query = before.slice(openIdx + 2);
      this.acStartPos = openIdx;
      this.acTargetInput = textarea;
      const catalog = this.buildEntityCatalog();
      let matches;
      if (query.trim() && window.HadronContextSearch) {
        matches = window.HadronContextSearch.search(catalog, query, [
          { get: x => x.label, weight: 3.0 },
          { get: x => `${x.id} ${x.sub}`, weight: 1.5 }
        ]).slice(0, 8);
      } else {
        matches = catalog.slice(0, 8);
      }
      const qLabel = query.trim();
      const quickCreates = [
        { kind: 'create_prop', id: qLabel, label: `+ Crear nueva Propiedad${qLabel ? `: "${qLabel}"` : ''}`, sub: 'Abre el formulario de nueva propiedad' },
        { kind: 'create_client', id: qLabel, label: `+ Crear nuevo Cliente${qLabel ? `: "${qLabel}"` : ''}`, sub: 'Crear rápido sin salir de Notas y vincular' },
        { kind: 'create_inquiry', id: qLabel, label: `+ Crear nueva Consulta/Búsqueda${qLabel ? `: "${qLabel}"` : ''}`, sub: 'Crear rápido sin salir de Notas y vincular' },
        { kind: 'create_task', id: qLabel, label: `+ Crear nueva Tarea o Evento${qLabel ? `: "${qLabel}"` : ''}`, sub: 'Abre el modal de Tareas y Eventos' },
        { kind: 'create_note', id: qLabel, label: `+ Crear nueva Nota vinculada${qLabel ? `: "${qLabel}"` : ''}`, sub: 'Crea un archivo .md y lo enlaza' }
      ];
      this.acItems = [...matches, ...quickCreates];
      this.acIndex = 0;
      this.renderAutocomplete();
    },

    renderAutocomplete() {
      const pop = document.getElementById('noteLinkAutocomplete');
      if (!pop) return;
      if (!this.acItems.length) { pop.classList.add('hidden'); return; }
      pop.classList.remove('hidden');
      pop.innerHTML = this.acItems.map((it, idx) => {
        const isCreate = it.kind.startsWith('create_');
        const meta = isCreate ? { icon: '✨', name: 'Crear' } : kindBadgeMeta(it.kind);
        const selCls = idx === this.acIndex ? 'bg-[#0a84ff]/30 text-white' : 'hover:bg-white/10 text-[#e5e5ea]';
        return `
          <button type="button" data-ac-idx="${idx}" class="w-full text-left px-3 py-1.5 flex items-center justify-between gap-2 text-xs transition ${selCls}">
            <div class="min-w-0 flex items-center gap-2">
              <span>${meta.icon}</span>
              <div class="min-w-0">
                <div class="font-medium truncate">${esc(it.label)}</div>
                <div class="text-[10px] text-[#98989d] truncate">${esc(it.sub || '')}</div>
              </div>
            </div>
            <span class="text-[9.5px] uppercase tracking-wider text-[#8e8e93] shrink-0">${meta.name}</span>
          </button>`;
      }).join('');
      pop.querySelectorAll('[data-ac-idx]').forEach(b => b.addEventListener('mousedown', (e) => {
        e.preventDefault();
        this.selectAutocompleteItem(Number(b.dataset.acIdx));
      }));
    },

    handleAutocompleteKeydown(e, textarea) {
      const pop = document.getElementById('noteLinkAutocomplete');
      if (!pop || pop.classList.contains('hidden')) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        this.acIndex = (this.acIndex + 1) % this.acItems.length;
        this.renderAutocomplete();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        this.acIndex = (this.acIndex - 1 + this.acItems.length) % this.acItems.length;
        this.renderAutocomplete();
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        this.selectAutocompleteItem(this.acIndex);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.hideAutocomplete();
      }
    },

    async selectAutocompleteItem(idx) {
      const it = this.acItems[idx];
      const textarea = this.acTargetInput || document.getElementById('noteBodyInput');
      if (!it || !textarea) return;
      const pos = textarea.selectionStart;
      const before = textarea.value.slice(0, this.acStartPos);
      const after = textarea.value.slice(pos);
      const note = this.getActiveNote();

      const commitValue = (newVal) => {
        textarea.value = newVal;
        if (!note) return;
        if (textarea.dataset && textarea.dataset.liveInput !== undefined) {
          const lIdx = Number(textarea.dataset.liveInput);
          const curLines = String(note.body || '').replace(/\r\n/g, '\n').split('\n');
          curLines[lIdx] = newVal;
          note.body = curLines.join('\n');
        } else {
          note.body = newVal;
        }
      };

      if (it.kind.startsWith('create_')) {
        this.hideAutocomplete();
        if (it.kind === 'create_note') {
          const newTitle = it.id || `Nota vinculada ${this.notes.length + 1}`;
          commitValue(before + `[[note:${newTitle}.md|${newTitle}]]` + after);
          if (note) await this.saveActiveNote();
          await this.createNewNote(newTitle, `Vinculada desde [[note:${note ? note.filename : ''}|${note ? note.title : 'Nota'}]]\n\n`);
          return;
        }
        commitValue(before + after);
        if (note) this.renderLinks(note);
        if (it.kind === 'create_prop') document.getElementById('btnOpenNewProp')?.click();
        else if (it.kind === 'create_task') document.getElementById('btnOpenNewTaskModal')?.click();
        else if (it.kind === 'create_client' || it.kind === 'create_inquiry') {
          const lineIdx = (textarea.dataset && textarea.dataset.liveInput !== undefined)
            ? Number(textarea.dataset.liveInput)
            : null;
          this.openQuickCreateModal(it.kind === 'create_client' ? 'client' : 'inquiry', it.id || '', {
            before, after, lineIdx, noteId: note ? note.id : null
          });
        }
        return;
      }

      const token = `[[${it.kind}:${it.id}|${it.label}]]`;
      commitValue(before + token + after);
      const newPos = before.length + token.length;
      textarea.setSelectionRange(newPos, newPos);
      textarea.focus();
      this.hideAutocomplete();

      if (note) {
        this.updateWordCount(note);
        this.renderLinks(note);
        this.saveActiveNote();
      }
    },

    hideAutocomplete() {
      document.getElementById('noteLinkAutocomplete')?.classList.add('hidden');
      this.acItems = [];
      this.acStartPos = -1;
      this.acTargetInput = null;
    },

    countNotesForEntity(kind, id) {
      const needle = `[[${kind}:${id}|`.toLowerCase();
      return (this.notes || []).filter((n) => String(n.body || '').toLowerCase().includes(needle)).length;
    },

    async openOrCreateEntityNote(kind, id) {
      if (!this._loaded && typeof this.loadNotes === 'function') {
        await this.loadNotes();
      }
      const needle = `[[${kind}:${id}|`.toLowerCase();
      const existing = (this.notes || []).find((n) => String(n.body || '').toLowerCase().includes(needle));
      if (typeof window.switchMainTab === 'function') {
        window.switchMainTab('notas');
      } else {
        document.querySelector('[data-main-tab="notas"]')?.click();
      }
      if (existing) {
        this.jumpToNote(existing.id);
        return existing;
      }
      const st = (window.HadronApp && window.HadronApp.state) || window.state || {};
      let title = '';
      let cat = 'General';
      let body = '';
      if (kind === 'client') {
        const cl = (st.clients || []).find((c) => String(c.id) === String(id));
        const name = (cl && cl.name) || 'Cliente';
        const hasClientsCat = (this.categories || []).some((c) => String(c.name || '').toLowerCase() === 'clientes');
        if (hasClientsCat) cat = this.categories.find((c) => String(c.name || '').toLowerCase() === 'clientes').name;
        title = `${name}`;
        body = `[[client:${id}|${name}]]\n` +
          (cl && cl.phone ? `Tel: ${cl.phone}\n` : '') +
          (cl && cl.email ? `Email: ${cl.email}\n` : '') +
          (cl && cl.location ? `Zona: ${cl.location}\n` : '') +
          (cl && cl.notes ? `\n${cl.notes}\n` : '\n');
      } else if (kind === 'inquiry') {
        const inq = (st.inquiries || []).find((q) => String(q.id) === String(id));
        const rawTitle = String((inq && (inq.searchTitle || inq.title)) || '').trim();
        const rawLead = String((inq && inq.name) || '').trim();
        const inqDisplayName = rawTitle
          ? (rawLead && !rawTitle.toLowerCase().includes(rawLead.toLowerCase()) ? `${rawTitle} · ${rawLead}` : rawTitle)
          : (rawLead || 'Consulta');
        const hasInqCat = (this.categories || []).some((c) => String(c.name || '').toLowerCase().includes('consulta') || String(c.name || '').toLowerCase().includes('búsqueda'));
        if (hasInqCat) cat = this.categories.find((c) => String(c.name || '').toLowerCase().includes('consulta') || String(c.name || '').toLowerCase().includes('búsqueda')).name;
        const propBit = (inq && inq.propertyCode) ? ` · ${inq.propertyCode}` : '';
        const fullInqLabel = `${inqDisplayName}${propBit}`;
        title = fullInqLabel;
        body = `[[inquiry:${id}|${fullInqLabel}]]\n` +
          (inq && inq.propertyCode ? `Propiedad: [[prop:${inq.propertyCode}|${inq.propertyCode}]]\n` : '') +
          (inq && inq.phone ? `Tel: ${inq.phone}\n` : '') +
          (inq && Number(inq.budget) > 0 ? `Presupuesto: ${inq.currency || 'USD'} ${Number(inq.budget).toLocaleString('es-AR')}\n` : '') +
          (inq && inq.notes ? `\n${inq.notes}\n` : '\n');
      }
      this.activeCategory = 'ALL';
      const created = await this.createNewNote(title, body);
      if (created && cat !== 'General') {
        created.category = cat;
        await this.saveActiveNote(true);
        this.renderCategoriesSidebar();
        this.renderNotesList();
      }
      return created;
    },

    openEntityLink(kind, id, label) {
      if (kind === 'url') {
        if (window.HadronLinkify && window.HadronLinkify.openExternal) {
          window.HadronLinkify.openExternal(id);
        }
        return;
      }
      if (kind === 'prop') {
        if (window.HadronV5) window.HadronV5.jumpToPropertyByCode(id);
      } else if (kind === 'client') {
        document.querySelector('[data-main-tab="crm"]')?.click();
        document.querySelector('[data-crm-tab="clientes"]')?.click();
        if (window.HadronClientsWorkspace && typeof window.HadronClientsWorkspace.openClientTab === 'function') {
          window.HadronClientsWorkspace.openClientTab(id, true);
        } else if (window.HadronV65 && window.HadronV65.openClientEditor) {
          window.HadronV65.openClientEditor(id);
        }
      } else if (kind === 'inquiry') {
        document.querySelector('[data-main-tab="crm"]')?.click();
        document.querySelector('[data-crm-tab="consultas"]')?.click();
        if (window.HadronInquiriesWorkspace && typeof window.HadronInquiriesWorkspace.openInquiryTab === 'function') {
          window.HadronInquiriesWorkspace.openInquiryTab(id, true);
        } else if (window.HadronV5 && window.HadronV5.openInquiryModal) {
          window.HadronV5.openInquiryModal(id);
        }
      } else if (kind === 'task') {
        if (window.HadronV7Tasks && window.HadronV7Tasks.openTaskEditor) window.HadronV7Tasks.openTaskEditor(id);
        else if (window.HadronV65 && window.HadronV65.openTaskEditor) window.HadronV65.openTaskEditor(id);
      } else if (kind === 'activity') {
        document.querySelector('[data-main-tab="crm"]')?.click();
        document.querySelector('[data-crm-tab="agenda"]')?.click();
      } else if (kind === 'note') {
        const target = this.notes.find(n =>
          String(n.filename || '').toLowerCase() === String(id || '').toLowerCase() ||
          String(n.title || '').toLowerCase() === String(id || '').toLowerCase() ||
          String(n.title || '').toLowerCase() === String(label || '').toLowerCase()
        );
        if (target) {
          this.jumpToNote(target.id);
        } else {
          this.createNewNote(label || id);
        }
      }
    },

    openQuickCreateModal(mode, prefill, ctx) {
      const modal = document.getElementById('noteQuickCreateModal');
      if (!modal) return;
      this._quickCreateCtx = { mode, ...(ctx || {}) };
      const titleEl = document.getElementById('nqcModalTitle');
      const boxClient = document.getElementById('nqcClientFields');
      const boxInq = document.getElementById('nqcInquiryFields');
      if (mode === 'client') {
        if (titleEl) titleEl.textContent = 'Nuevo Cliente (sin salir de Notas)';
        boxClient?.classList.remove('hidden');
        boxInq?.classList.add('hidden');
        const nameInp = document.getElementById('nqcClientName');
        if (nameInp) nameInp.value = prefill || '';
        const ph = document.getElementById('nqcClientPhone'); if (ph) ph.value = '';
        const em = document.getElementById('nqcClientEmail'); if (em) em.value = '';
        const no = document.getElementById('nqcClientNotes'); if (no) no.value = '';
        modal.classList.remove('hidden');
        modal.classList.add('flex');
        requestAnimationFrame(() => nameInp?.focus());
      } else {
        if (titleEl) titleEl.textContent = 'Nueva Consulta / Búsqueda (sin salir de Notas)';
        boxClient?.classList.add('hidden');
        boxInq?.classList.remove('hidden');
        const tInp = document.getElementById('nqcInqTitle');
        if (tInp) tInp.value = prefill || '';
        const cl = document.getElementById('nqcInqClient'); if (cl) cl.value = '';
        const zo = document.getElementById('nqcInqZone'); if (zo) zo.value = '';
        const bu = document.getElementById('nqcInqBudget'); if (bu) bu.value = '';
        modal.classList.remove('hidden');
        modal.classList.add('flex');
        requestAnimationFrame(() => tInp?.focus());
      }
      this._bindQuickCreateEvents();
    },

    closeQuickCreateModal() {
      const modal = document.getElementById('noteQuickCreateModal');
      if (!modal) return;
      modal.classList.add('hidden');
      modal.classList.remove('flex');
      this._quickCreateCtx = null;
    },

    _bindQuickCreateEvents() {
      if (this._qcBound) return;
      this._qcBound = true;
      const modal = document.getElementById('noteQuickCreateModal');
      const form = document.getElementById('formNoteQuickCreate');
      document.getElementById('btnCloseNoteQuickCreate')?.addEventListener('click', () => this.closeQuickCreateModal());
      document.getElementById('btnCancelNoteQuickCreate')?.addEventListener('click', () => this.closeQuickCreateModal());
      modal?.addEventListener('mousedown', (e) => { if (e.target === modal) this.closeQuickCreateModal(); });
      form?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const ctx = this._quickCreateCtx;
        if (!ctx) return;
        const app = window.HadronApp;
        const st = app && app.state ? app.state : null;
        if (!st) return;

        let token = '';
        if (ctx.mode === 'client') {
          const name = (document.getElementById('nqcClientName')?.value || '').trim();
          if (!name) { app.toast?.('Ingresá un nombre para el cliente', true); return; }
          const newClient = {
            id: `cl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name,
            phone: (document.getElementById('nqcClientPhone')?.value || '').trim(),
            email: (document.getElementById('nqcClientEmail')?.value || '').trim(),
            type: document.getElementById('nqcClientType')?.value || 'Comprador',
            notes: (document.getElementById('nqcClientNotes')?.value || '').trim(),
            createdAt: new Date().toISOString()
          };
          if (!Array.isArray(st.clients)) st.clients = [];
          st.clients.unshift(newClient);
          token = `[[client:${newClient.id}|${newClient.name}]]`;
          app.toast?.(`Cliente "${newClient.name}" creado y vinculado en la nota`);
        } else {
          const title = (document.getElementById('nqcInqTitle')?.value || '').trim();
          if (!title) { app.toast?.('Ingresá un título o referencia para la consulta', true); return; }
          const newInq = {
            id: `inq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            title,
            clientName: (document.getElementById('nqcInqClient')?.value || '').trim(),
            operationType: document.getElementById('nqcInqOp')?.value || 'Venta',
            propertyType: document.getElementById('nqcInqPropType')?.value || 'Departamento',
            zone: (document.getElementById('nqcInqZone')?.value || '').trim(),
            budgetUsd: Number(document.getElementById('nqcInqBudget')?.value || 0) || 0,
            status: 'Activa',
            createdAt: new Date().toISOString()
          };
          if (!Array.isArray(st.inquiries)) st.inquiries = [];
          st.inquiries.unshift(newInq);
          token = `[[inquiry:${newInq.id}|${newInq.title}]]`;
          app.toast?.(`Consulta "${newInq.title}" creada y vinculada en la nota`);
        }

        app.markDirty?.(true);
        app.renderCrm?.();

        // Insertar el token automáticamente en la línea activa de la nota sin salir de Notas
        const note = this.notes.find((n) => n.id === ctx.noteId) || this.getActiveNote();
        if (note && token) {
          if (ctx.lineIdx !== null && ctx.lineIdx !== undefined && Number.isFinite(ctx.lineIdx)) {
            const lines = String(note.body || '').replace(/\r\n/g, '\n').split('\n');
            lines[ctx.lineIdx] = `${ctx.before || ''}${token}${ctx.after || ''}`;
            note.body = lines.join('\n');
            this.liveEditLine = ctx.lineIdx;
          } else {
            note.body = `${ctx.before || ''}${token}${ctx.after || ''}`;
          }
          const rawTa = document.getElementById('noteBodyInput');
          if (rawTa) rawTa.value = note.body;
          this.renderLivePreviewLines?.(note);
          this.updateWordCount?.(note);
          this.renderLinks?.(note);
          await this.saveActiveNote?.();
        }
        this.closeQuickCreateModal();
      });
    },

    replaceMisspelledWord(oldWord, newWord) {
      const note = this.getActiveNote();
      if (!note || !oldWord || !newWord) return;
      const escaped = String(oldWord).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`\\b${escaped}\\b`, 'i');
      const updated = String(note.body || '').replace(re, newWord);
      if (updated !== note.body) {
        note.body = updated;
        const rawTa = document.getElementById('noteBodyInput');
        if (rawTa) rawTa.value = updated;
        this.renderEditor();
        this.saveActiveNote?.();
      }
    },

    _persistOpenTabs() {
      try { localStorage.setItem('hadron_notes_open_tabs_v1', JSON.stringify(this.openTabIds || [])); } catch (_) {}
    },

    _syncOpenTabs() {
      if (!this._tabsLoaded) {
        this._tabsLoaded = true;
        try {
          const saved = JSON.parse(localStorage.getItem('hadron_notes_open_tabs_v1') || '[]');
          if (Array.isArray(saved)) this.openTabIds = saved;
        } catch (_) {}
      }
      const validIds = new Set((this.notes || []).map(n => n.id));
      this.openTabIds = (this.openTabIds || []).filter((id, idx, arr) => validIds.has(id) && arr.indexOf(id) === idx);
    },

    closeNoteTab(tabId) {
      const idx = (this.openTabIds || []).indexOf(tabId);
      if (idx === -1) return;
      this.openTabIds.splice(idx, 1);
      this._persistOpenTabs();
      if (this.activeNoteId === tabId) {
        const nextId = this.openTabIds[idx] || this.openTabIds[idx - 1] || null;
        this.activeNoteId = nextId;
        this.activeLineIdx = -1;
      }
      this.renderNotesList();
      this.renderEditor();
    },

    renderNoteTabs() {
      const wrap = document.getElementById('noteTabsBarWrap');
      const listEl = document.getElementById('noteTabsList');
      if (!wrap || !listEl) return;
      const openNotes = (this.openTabIds || [])
        .map(id => (this.notes || []).find(n => n.id === id))
        .filter(Boolean);

      if (!openNotes.length && !(this.notes || []).length) {
        wrap.classList.add('hidden');
        return;
      }
      wrap.classList.remove('hidden');

      listEl.innerHTML = openNotes.map(n => {
        const active = n.id === this.activeNoteId;
        const icon = typeof this.getCategoryIcon === 'function' ? this.getCategoryIcon(n.category || 'General') : '📝';
        return `
          <div data-note-tab="${esc(n.id)}" title="${esc(n.title || n.filename)}" class="hadron-note-tab ${active ? 'active' : ''} group flex items-center gap-1.5 px-2.5 py-1.5 text-xs cursor-pointer select-none border border-b-0 border-white/10">
            <span class="text-[11px] shrink-0">${esc(icon)}</span>
            <span class="truncate flex-1 font-medium">${esc(n.title || 'Sin título')}</span>
            <button type="button" data-close-tab="${esc(n.id)}" title="Cerrar pestaña" class="w-4 h-4 rounded hover:bg-white/15 flex items-center justify-center text-[11px] leading-none shrink-0 ${active ? 'opacity-75 hover:opacity-100' : 'opacity-0 group-hover:opacity-75 hover:!opacity-100'} transition">×</button>
          </div>`;
      }).join('');

      listEl.querySelectorAll('[data-note-tab]').forEach(tabEl => {
        tabEl.addEventListener('click', (e) => {
          if (e.target.closest('[data-close-tab]')) return;
          const id = tabEl.dataset.noteTab;
          if (id && id !== this.activeNoteId) {
            this.activeNoteId = id;
            this.activeLineIdx = -1;
            this.renderNotesList();
            this.renderEditor();
          }
        });
        tabEl.addEventListener('auxclick', (e) => {
          if (e.button === 1) {
            e.preventDefault();
            this.closeNoteTab(tabEl.dataset.noteTab);
          }
        });
      });

      listEl.querySelectorAll('[data-close-tab]').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.closeNoteTab(btn.dataset.closeTab);
        });
      });
    }
  };
})();
