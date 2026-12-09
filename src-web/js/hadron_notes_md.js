/**
 * src-web/js/hadron_notes_md.js
 * HADRON v1.3.0-nightly.8 (Sprint AB) — Reinterpretación Minimalista de Notas (.md)
 *
 * - Panel lateral unificado (Categorías + Notas) pegado sin separación al editor central.
 * - Categorías con 32 íconos y eliminación con opción de mover notas a otra categoría o borrar todo.
 * - Importación `.md` integrada en Archivos y Exportaciones (asignando categoría "General").
 * - Lista minimalista (solo ícono + título, separadores invisibles al hover, doble clic para renombrar).
 * - Editor de columna única que crece verticalmente hacia abajo, sin etiquetas ni barra de botones:
 *   - Submenú ⋮ arriba a la izquierda: archivo .md, categoría, Guardar, Eliminar, fecha de creación y contador de palabras.
 *   - Ícono ? arriba a la izquierda: referencia de sintaxis Markdown y [[vincular CRM]].
 *   - Switch animado estilo interruptor de luz: Live Preview (editable, renderiza al salir; configurable en Opciones) vs Vista Previa (solo lectura).
 * - Vínculos y menciones al pie separados en 4 bloques:
 *   Vínculos salientes, Vínculos entrantes, Menciones no vinculadas salientes (+ vincular en 1 clic) y entrantes.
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

  function escapeRegex(str) {
    return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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
      if (target.includes(':')) {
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

  function stripWikilinks(text) {
    return String(text || '').replace(/\[\[[^\[\]]+\]\]/g, ' ');
  }

  function kindBadgeMeta(kind) {
    switch (kind) {
      case 'prop': return { icon: '🏠', cls: 'bg-[#0a84ff]/20 text-[#64d2ff] border-[#0a84ff]/40', name: 'Propiedad' };
      case 'client': return { icon: '👤', cls: 'bg-[#bf5af2]/20 text-[#d8b4fe] border-[#bf5af2]/40', name: 'Cliente' };
      case 'inquiry': return { icon: '💬', cls: 'bg-[#30d158]/20 text-[#30d158] border-[#30d158]/40', name: 'Búsqueda' };
      case 'task': return { icon: '✅', cls: 'bg-[#ff9f0a]/20 text-[#ff9f0a] border-[#ff9f0a]/40', name: 'Tarea/Evento' };
      case 'activity': return { icon: '🗓️', cls: 'bg-[#5e5ce6]/20 text-[#a5a4ff] border-[#5e5ce6]/40', name: 'Actividad' };
      default: return { icon: '📝', cls: 'bg-white/10 text-[#f2f2f7] border-white/20', name: 'Nota' };
    }
  }

  function renderMarkdownToHtml(md) {
    const raw = String(md || '').replace(/\r\n/g, '\n');
    if (!raw.trim()) {
      return '<p class="text-xs text-[#636366] italic">Hacé clic acá para empezar a escribir en Markdown... Usá <code class="font-mono-code text-[#64d2ff]">[[</code> para vincular el CRM.</p>';
    }
    const lines = raw.split('\n');
    const out = [];
    let inCode = false;
    let inUl = false;
    let inOl = false;

    const closeLists = () => {
      if (inUl) { out.push('</ul>'); inUl = false; }
      if (inOl) { out.push('</ol>'); inOl = false; }
    };

    const inlineFmt = (txt) => {
      let s = esc(txt);
      s = s.replace(/\[\[([^\[\]]+)\]\]/g, (_, inner) => {
        const parsed = extractWikilinks(`[[${inner}]]`)[0];
        if (!parsed) return `[[${inner}]]`;
        const meta = kindBadgeMeta(parsed.kind);
        return `<button type="button" data-md-link-kind="${esc(parsed.kind)}" data-md-link-id="${esc(parsed.id)}" data-md-link-label="${esc(parsed.label)}" class="inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded-md border text-[11px] font-medium align-baseline hover:brightness-125 transition ${meta.cls}">${meta.icon} ${esc(parsed.label)}</button>`;
      });
      s = s.replace(/`([^`]+)`/g, '<code class="px-1 py-0.5 rounded bg-black/50 text-[#64d2ff] font-mono-code text-[11px]">$1</code>');
      s = s.replace(/\*\*([^*]+)\*\*/g, '<strong class="font-bold text-white">$1</strong>');
      s = s.replace(/__([^_]+)__/g, '<strong class="font-bold text-white">$1</strong>');
      s = s.replace(/\*([^*]+)\*/g, '<em class="italic text-[#e5e5ea]">$1</em>');
      s = s.replace(/~~([^~]+)~~/g, '<del class="line-through text-[#8e8e93]">$1</del>');
      return s;
    };

    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      if (ln.trim().startsWith('```')) {
        closeLists();
        if (!inCode) {
          inCode = true;
          out.push('<pre class="p-3 rounded-lg bg-black/60 border border-white/10 overflow-x-auto text-[11px] font-mono-code text-[#e5e5ea] my-2"><code>');
        } else {
          inCode = false;
          out.push('</code></pre>');
        }
        continue;
      }
      if (inCode) {
        out.push(esc(ln) + '\n');
        continue;
      }

      const trimmed = ln.trim();
      if (!trimmed) {
        closeLists();
        continue;
      }

      const calloutM = trimmed.match(/^>\s*\[!(NOTE|TIP|WARNING|IMPORTANT|INFO)\]\s*(.*)$/i);
      if (calloutM) {
        closeLists();
        const kind = calloutM[1].toUpperCase();
        const title = calloutM[2] || kind;
        const borderCol = kind === 'WARNING' ? 'border-[#ff9f0a] bg-[#ff9f0a]/10 text-[#ffd60a]' : (kind === 'TIP' ? 'border-[#30d158] bg-[#30d158]/10 text-[#30d158]' : 'border-[#0a84ff] bg-[#0a84ff]/10 text-[#64d2ff]');
        out.push(`<div class="border-l-4 ${borderCol} rounded-r-lg px-3 py-2 my-2 text-xs font-semibold">${esc(title)}</div>`);
        continue;
      }

      if (trimmed.startsWith('> ')) {
        closeLists();
        out.push(`<blockquote class="border-l-2 border-white/30 pl-3 py-0.5 my-1.5 text-xs text-[#aeaeb2] italic">${inlineFmt(trimmed.slice(2))}</blockquote>`);
        continue;
      }

      if (/^#{1,3}\s+/.test(trimmed)) {
        closeLists();
        const lvl = trimmed.match(/^(#{1,3})\s+/)[1].length;
        const content = trimmed.slice(lvl + 1);
        const cls = lvl === 1 ? 'text-xl font-bold text-white mt-3 mb-1.5' : (lvl === 2 ? 'text-base font-bold text-[#f2f2f7] mt-2.5 mb-1' : 'text-sm font-semibold text-[#64d2ff] mt-2 mb-1');
        out.push(`<h${lvl} class="${cls}">${inlineFmt(content)}</h${lvl}>`);
        continue;
      }

      const chkM = trimmed.match(/^[-*]\s+\[([ xX])\]\s+(.*)$/);
      if (chkM) {
        if (!inUl) { closeLists(); out.push('<ul class="space-y-1 my-1.5">'); inUl = true; }
        const checked = chkM[1].toLowerCase() === 'x';
        out.push(`<li class="flex items-start gap-2 text-xs ${checked ? 'line-through text-[#8e8e93]' : 'text-[#e5e5ea]'}"><span class="mt-0.5">${checked ? '☑️' : '⬜'}</span><span>${inlineFmt(chkM[2])}</span></li>`);
        continue;
      }

      if (/^[-*•]\s+/.test(trimmed)) {
        if (!inUl) { closeLists(); out.push('<ul class="list-disc pl-5 space-y-1 my-1.5 text-xs text-[#e5e5ea]">'); inUl = true; }
        out.push(`<li>${inlineFmt(trimmed.replace(/^[-*•]\s+/, ''))}</li>`);
        continue;
      }

      if (/^\d+\.\s+/.test(trimmed)) {
        if (!inOl) { closeLists(); out.push('<ol class="list-decimal pl-5 space-y-1 my-1.5 text-xs text-[#e5e5ea]">'); inOl = true; }
        out.push(`<li>${inlineFmt(trimmed.replace(/^\d+\.\s+/, ''))}</li>`);
        continue;
      }

      closeLists();
      out.push(`<p class="text-[13px] text-[#e5e5ea] leading-relaxed my-1.5">${inlineFmt(trimmed)}</p>`);
    }

    closeLists();
    if (inCode) out.push('</code></pre>');
    return out.join('');
  }

  window.HadronNotes = {
    app: null,
    notes: [],
    categories: [],
    activeCategory: 'ALL',
    activeNoteId: null,
    readOnlyPreview: false, // false = Live Preview / Editable | true = Vista Previa no editable
    isEditingBody: false,
    livePreviewEnabled: true,
    saveTimer: null,
    acItems: [],
    acIndex: 0,
    acStartPos: -1,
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

    autoResizeTextarea() {
      const ta = document.getElementById('noteBodyInput');
      if (!ta) return;
      ta.style.height = 'auto';
      ta.style.height = Math.max(320, ta.scrollHeight + 16) + 'px';
    },

    bindUi() {
      // Nueva nota (botón "+" junto al buscador)
      document.getElementById('btnNewNote')?.addEventListener('click', () => this.createNewNote());

      // Importación .md movida a Archivos y Exportaciones (siempre asigna categoría "General")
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
        if (!this.livePreviewEnabled && !this.readOnlyPreview) {
          this.isEditingBody = true;
        }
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

      // Modal eliminar categoría (mover notas o eliminar todo)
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
        if (!confirm(`¿Eliminar definitivamente la categoría "${cat}" y TODAS las notas .md que contiene?`)) return;
        await this.executeDeleteCategory(cat, 'delete_notes', 'General');
        closeDelCat();
      });

      // Buscador contextual de notas
      document.getElementById('notesSearchInput')?.addEventListener('input', () => this.renderNotesList());

      // Submenú ⋮ y Popover ? (cerrar al hacer clic afuera)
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

      // Switch animado estilo interruptor de luz (Live Preview editable <-> Vista Previa solo lectura)
      document.getElementById('btnNoteModeSwitch')?.addEventListener('click', () => {
        this.readOnlyPreview = !this.readOnlyPreview;
        if (this.readOnlyPreview) {
          this.isEditingBody = false;
          this.hideAutocomplete();
        } else if (!this.livePreviewEnabled) {
          this.isEditingBody = true;
        }
        this.syncEditorVisibility();
      });

      // Clic en la nota renderizada en modo Live Preview -> pasar a edición en vivo
      const renderedCanvas = document.getElementById('noteRenderedCanvas');
      renderedCanvas?.addEventListener('click', (e) => {
        if (e.target && e.target.closest && e.target.closest('[data-md-link-kind]')) return;
        if (this.readOnlyPreview) return;
        this.enterBodyEditMode();
      });

      // Inputs del editor con autoguardado debounced
      const scheduleSave = () => {
        const stEl = document.getElementById('noteSaveStatus');
        if (stEl) stEl.textContent = 'Guardando...';
        clearTimeout(this.saveTimer);
        this.saveTimer = setTimeout(() => this.saveActiveNote(), 650);
      };

      document.getElementById('noteTitleInput')?.addEventListener('input', () => {
        const note = this.getActiveNote();
        if (!note) return;
        note.title = document.getElementById('noteTitleInput').value;
        scheduleSave();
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

      const bodyEl = document.getElementById('noteBodyInput');
      bodyEl?.addEventListener('input', () => {
        const note = this.getActiveNote();
        if (!note) return;
        note.body = bodyEl.value;
        this.autoResizeTextarea();
        this.updateWordCount(note);
        this.renderLinksAndMentions(note);
        this.handleAutocompleteInput(bodyEl);
        scheduleSave();
      });
      bodyEl?.addEventListener('keydown', (e) => this.handleAutocompleteKeydown(e, bodyEl));
      bodyEl?.addEventListener('blur', () => {
        setTimeout(() => {
          this.hideAutocomplete();
          // Al salir del editor en modo Live Preview, renderizar Markdown con botones clicables
          if (this.livePreviewEnabled && !this.readOnlyPreview && document.activeElement !== bodyEl) {
            this.isEditingBody = false;
            const note = this.getActiveNote();
            if (note) this.renderCanvasContent(note);
            this.syncEditorVisibility();
          }
        }, 180);
      });

      // Guardar manual + Eliminar nota (dentro del menú ⋮)
      document.getElementById('btnSaveNoteNow')?.addEventListener('click', () => {
        menuPop?.classList.add('hidden');
        this.saveActiveNote(true);
      });
      document.getElementById('btnDeleteNote')?.addEventListener('click', () => {
        menuPop?.classList.add('hidden');
        this.deleteActiveNote();
      });
    },

    enterBodyEditMode() {
      if (this.readOnlyPreview) return;
      this.isEditingBody = true;
      this.syncEditorVisibility();
      const ta = document.getElementById('noteBodyInput');
      if (ta) {
        this.autoResizeTextarea();
        ta.focus();
      }
    },

    syncEditorVisibility() {
      const editWrap = document.getElementById('noteEditPane');
      const renderWrap = document.getElementById('noteRenderedCanvas');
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

      if (titleInp) {
        titleInp.readOnly = this.readOnlyPreview;
      }

      const showRawTextarea = !this.readOnlyPreview && (this.isEditingBody || !this.livePreviewEnabled);
      if (editWrap) editWrap.classList.toggle('hidden', !showRawTextarea);
      if (renderWrap) {
        renderWrap.classList.toggle('hidden', showRawTextarea);
        renderWrap.classList.toggle('cursor-text', !this.readOnlyPreview);
        renderWrap.classList.toggle('cursor-default', this.readOnlyPreview);
      }
      if (showRawTextarea) {
        this.autoResizeTextarea();
      } else {
        const note = this.getActiveNote();
        if (note) this.renderCanvasContent(note);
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
      } catch (err) {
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
        this.isEditingBody = true;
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
      if (!confirm(`¿Eliminar definitivamente la nota "${note.title}" (${note.filename})?`)) return;
      const res = await fetch('/api/notes/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: note.filename })
      });
      if (res.ok) {
        this.notes = this.notes.filter(n => n.id !== note.id);
        this.activeNoteId = this.notes.length ? this.notes[0].id : null;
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
        <button type="button" data-cat-filter="ALL" class="w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-xs transition ${itemCls(this.activeCategory === 'ALL')}">
          <span class="truncate">📚 Todas las notas</span>
          <span class="text-[10px] font-mono-code text-[#8e8e93]">${total}</span>
        </button>
        ${this.categories.map(c => {
          const canDelete = String(c.name || '').toLowerCase() !== 'general';
          return `
            <div class="group flex items-center gap-1 rounded-lg transition ${itemCls(this.activeCategory === c.name)}">
              <button type="button" data-cat-filter="${esc(c.name)}" class="flex-1 min-w-0 flex items-center justify-between px-2 py-1.5 text-xs text-left">
                <span class="truncate">${esc(c.icon || '📁')} ${esc(c.name)}</span>
                <span class="text-[10px] font-mono-code text-[#8e8e93] ml-1">${countFor(c.name)}</span>
              </button>
              ${canDelete ? `<button type="button" data-del-cat="${esc(c.name)}" class="opacity-0 group-hover:opacity-100 px-1.5 py-1 text-[11px] text-[#98989d] hover:text-[#ff453a] transition" title="Eliminar categoría">×</button>` : ''}
            </div>`;
        }).join('')}`;

      box.querySelectorAll('[data-cat-filter]').forEach(b => b.addEventListener('click', () => {
        this.activeCategory = b.dataset.catFilter;
        this.renderCategoriesSidebar();
        this.renderNotesList();
      }));

      box.querySelectorAll('[data-del-cat]').forEach(b => b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openDeleteCategoryModal(b.dataset.delCat);
      }));

      const sel = document.getElementById('noteCategorySelect');
      if (sel) {
        sel.innerHTML = this.categories.map(c => `<option value="${esc(c.name)}">${esc(c.icon || '📁')} ${esc(c.name)}</option>`).join('');
        const active = this.getActiveNote();
        if (active) sel.value = active.category || 'General';
      }
    },

    renderNotesList() {
      const box = document.getElementById('notesListSidebar');
      if (!box) return;
      const q = (document.getElementById('notesSearchInput')?.value || '').trim();
      let filtered = this.activeCategory === 'ALL'
        ? [...this.notes]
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

      if (!filtered.length) {
        box.innerHTML = `<div class="text-[11px] text-[#8e8e93] text-center py-6 px-2">${q ? 'Sin notas coincidentes.' : 'Sin notas aquí. Creá una con +.'}</div>`;
        return;
      }

      // Lista minimalista sin tarjetas: solo ícono de categoría + título, separadores invisibles al hover, doble clic para renombrar
      box.innerHTML = filtered.map(n => {
        const active = n.id === this.activeNoteId;
        return `
          <div data-open-note="${esc(n.id)}" class="group flex items-center gap-2 px-2.5 py-2 cursor-pointer select-none border-b border-transparent hover:border-white/15 transition ${active ? 'bg-[#0a84ff]/15 text-white font-semibold' : 'text-[#d1d1d6] hover:bg-white/5'}">
            <span class="text-xs shrink-0">${esc(n.categoryIcon || '📝')}</span>
            <span data-note-title-span="${esc(n.id)}" class="text-xs truncate flex-1" title="Doble clic para renombrar">${esc(n.title)}</span>
          </div>`;
      }).join('');

      box.querySelectorAll('[data-open-note]').forEach(row => {
        row.addEventListener('click', () => {
          const id = row.dataset.openNote;
          if (this.activeNoteId !== id) {
            this.activeNoteId = id;
            this.isEditingBody = false;
            this.renderNotesList();
            this.renderEditor();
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
      const emptyEl = document.getElementById('notesEmptyState');
      const editorEl = document.getElementById('notesEditorWrap');
      const note = this.getActiveNote();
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
      this.renderCanvasContent(note);
      this.renderLinksAndMentions(note);
      this.syncEditorVisibility();
    },

    renderCanvasContent(note) {
      const canvas = document.getElementById('noteRenderedCanvas');
      if (!canvas) return;
      canvas.innerHTML = renderMarkdownToHtml(note.body || '');
      canvas.querySelectorAll('[data-md-link-kind]').forEach(b => b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openEntityLink(b.dataset.mdLinkKind, b.dataset.mdLinkId, b.dataset.mdLinkLabel);
      }));
    },

    renderLinksAndMentions(note) {
      const myTitle = String(note.title || '').trim();
      const myTitleLow = myTitle.toLowerCase();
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
      const incomingIds = new Set();
      const incomingNotes = this.notes.filter(other => {
        if (other.id === note.id) return false;
        const oLinks = extractWikilinks(other.body || '');
        const hit = oLinks.some(l => l.kind === 'note' && (
          l.id.toLowerCase() === myFileLow ||
          l.id.toLowerCase() === myTitleLow ||
          l.label.toLowerCase() === myTitleLow
        ));
        if (hit) incomingIds.add(other.id);
        return hit;
      });
      if (inBox) {
        inBox.innerHTML = incomingNotes.length
          ? incomingNotes.map(o => `<button type="button" data-jump-note="${esc(o.id)}" class="px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-[11px] text-[#64d2ff] transition">${esc(o.categoryIcon || '📝')} ${esc(o.title)}</button>`).join('')
          : '<span class="text-[11px] text-[#636366]">Sin vínculos entrantes.</span>';
        inBox.querySelectorAll('[data-jump-note]').forEach(b => b.addEventListener('click', () => this.jumpToNote(b.dataset.jumpNote)));
      }

      // 3. Menciones no vinculadas salientes (títulos de otras notas mencionados en texto plano sin [[...]])
      const unlinkedOutBox = document.getElementById('noteUnlinkedOut');
      const plainBody = stripWikilinks(note.body || '').toLowerCase();
      const unlinkedOut = this.notes.filter(other => {
        if (other.id === note.id) return false;
        const t = String(other.title || '').trim();
        if (t.length < 3) return false;
        const alreadyLinked = uniqueOut.some(l => l.kind === 'note' && (l.id.toLowerCase() === String(other.filename || '').toLowerCase() || l.label.toLowerCase() === t.toLowerCase()));
        if (alreadyLinked) return false;
        return plainBody.includes(t.toLowerCase());
      });
      if (unlinkedOutBox) {
        unlinkedOutBox.innerHTML = unlinkedOut.length
          ? unlinkedOut.map(o => `
              <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/5 border border-white/10 text-[11px] text-[#d1d1d6]">
                <button type="button" data-jump-note="${esc(o.id)}" class="hover:text-white">${esc(o.categoryIcon || '📝')} ${esc(o.title)}</button>
                <button type="button" data-convert-mention="${esc(o.id)}" class="ml-1 px-1.5 py-0.2 rounded bg-[#0a84ff]/25 hover:bg-[#0a84ff]/45 text-[10px] text-[#64d2ff] font-semibold" title="Convertir mención en vínculo [[...]]">+ Vincular</button>
              </span>`).join('')
          : '<span class="text-[11px] text-[#636366]">Ninguna.</span>';
        unlinkedOutBox.querySelectorAll('[data-jump-note]').forEach(b => b.addEventListener('click', () => this.jumpToNote(b.dataset.jumpNote)));
        unlinkedOutBox.querySelectorAll('[data-convert-mention]').forEach(b => b.addEventListener('click', () => this.convertUnlinkedMention(b.dataset.convertMention)));
      }

      // 4. Menciones no vinculadas entrantes (otras notas que mencionan el nombre de esta nota en texto plano sin [[...]])
      const unlinkedInBox = document.getElementById('noteUnlinkedIn');
      const unlinkedIn = myTitle.length >= 3
        ? this.notes.filter(other => {
            if (other.id === note.id || incomingIds.has(other.id)) return false;
            return stripWikilinks(other.body || '').toLowerCase().includes(myTitleLow);
          })
        : [];
      if (unlinkedInBox) {
        unlinkedInBox.innerHTML = unlinkedIn.length
          ? unlinkedIn.map(o => `<button type="button" data-jump-note="${esc(o.id)}" class="px-2 py-0.5 rounded-md bg-white/5 hover:bg-white/15 border border-white/10 text-[11px] text-[#aeaeb2] hover:text-white transition">${esc(o.categoryIcon || '📝')} ${esc(o.title)}</button>`).join('')
          : '<span class="text-[11px] text-[#636366]">Ninguna.</span>';
        unlinkedInBox.querySelectorAll('[data-jump-note]').forEach(b => b.addEventListener('click', () => this.jumpToNote(b.dataset.jumpNote)));
      }
    },

    convertUnlinkedMention(targetNoteId) {
      const note = this.getActiveNote();
      const target = this.notes.find(n => n.id === targetNoteId);
      if (!note || !target) return;
      const re = new RegExp(`(?<!\\[\\[)(${escapeRegex(target.title)})(?!\\]\\])`, 'i');
      const updated = String(note.body || '').replace(re, `[[note:${target.filename || target.title}|${target.title}]]`);
      if (updated !== note.body) {
        note.body = updated;
        const ta = document.getElementById('noteBodyInput');
        if (ta) ta.value = updated;
        this.renderCanvasContent(note);
        this.renderLinksAndMentions(note);
        this.saveActiveNote();
        this.app?.toast(`Mención a "${target.title}" convertida en vínculo.`, 'success');
      }
    },

    jumpToNote(noteId) {
      this.activeNoteId = noteId;
      this.isEditingBody = false;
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
        { kind: 'create_client', id: qLabel, label: `+ Crear nuevo Cliente${qLabel ? `: "${qLabel}"` : ''}`, sub: 'Ir a CRM → Clientes' },
        { kind: 'create_inquiry', id: qLabel, label: '+ Crear nueva Consulta/Búsqueda', sub: 'Ir a CRM → Consultas y Búsquedas' },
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
      const textarea = document.getElementById('noteBodyInput');
      if (!it || !textarea) return;
      const pos = textarea.selectionStart;
      const before = textarea.value.slice(0, this.acStartPos);
      const after = textarea.value.slice(pos);

      if (it.kind.startsWith('create_')) {
        this.hideAutocomplete();
        if (it.kind === 'create_note') {
          const newTitle = it.id || `Nota vinculada ${this.notes.length + 1}`;
          const linkTxt = `[[note:${newTitle}.md|${newTitle}]]`;
          textarea.value = before + linkTxt + after;
          const note = this.getActiveNote();
          if (note) { note.body = textarea.value; await this.saveActiveNote(); }
          await this.createNewNote(newTitle, `Vinculada desde [[note:${note ? note.filename : ''}|${note ? note.title : 'Nota'}]]\n\n`);
          return;
        }
        textarea.value = before + after;
        const note = this.getActiveNote();
        if (note) { note.body = textarea.value; this.renderLinksAndMentions(note); }
        if (it.kind === 'create_prop') document.getElementById('btnOpenNewProp')?.click();
        else if (it.kind === 'create_task') document.getElementById('btnOpenNewTaskModal')?.click();
        else if (it.kind === 'create_client') {
          document.querySelector('[data-main-tab="crm"]')?.click();
          document.querySelector('[data-crm-tab="clientes"]')?.click();
        } else if (it.kind === 'create_inquiry') {
          document.querySelector('[data-main-tab="crm"]')?.click();
          document.querySelector('[data-crm-tab="consultas"]')?.click();
        }
        return;
      }

      const token = `[[${it.kind}:${it.id}|${it.label}]]`;
      textarea.value = before + token + after;
      const newPos = before.length + token.length;
      textarea.setSelectionRange(newPos, newPos);
      textarea.focus();
      this.hideAutocomplete();

      const note = this.getActiveNote();
      if (note) {
        note.body = textarea.value;
        this.autoResizeTextarea();
        this.updateWordCount(note);
        this.renderCanvasContent(note);
        this.renderLinksAndMentions(note);
        this.saveActiveNote();
      }
    },

    hideAutocomplete() {
      document.getElementById('noteLinkAutocomplete')?.classList.add('hidden');
      this.acItems = [];
      this.acStartPos = -1;
    },

    openEntityLink(kind, id, label) {
      if (kind === 'prop') {
        if (window.HadronV5) window.HadronV5.jumpToPropertyByCode(id);
      } else if (kind === 'client') {
        if (window.HadronV65 && window.HadronV65.openClientEditor) window.HadronV65.openClientEditor(id);
      } else if (kind === 'inquiry') {
        if (window.HadronV5 && window.HadronV5.openInquiryModal) window.HadronV5.openInquiryModal(id);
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
    }
  };
})();
