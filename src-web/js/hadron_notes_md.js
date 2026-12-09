/**
 * src-web/js/hadron_notes_md.js
 * HADRON v1.3.0-nightly.4 (Sprint Z) — Notas Interconectadas en Markdown (.md)
 *
 * Inspirado en Obsidian, Logseq y Notion:
 * - Persistencia real en archivos `.md` con YAML Frontmatter en `<workspace>/notas/`.
 * - Barra lateral de Categorías personalizables con íconos (metadatos y filtrado).
 * - Título en negrita grande = nombre del archivo `.md` en disco.
 * - Autocompletado `[[...]]` conectado a Propiedades, Clientes, Consultas/Búsquedas,
 *   Tareas/Eventos, Actividades de Agenda Semanal y otras Notas (abrir, editar o crear).
 * - Buscador contextual de notas (BM25 + fuzzy + sinónimos vía `HadronContextSearch`).
 * - Compatible con Markdown externo (importación `.md` desde Obsidian/Notion/Logseq)
 *   e incluido automáticamente en los backups `.ZIP`.
 */
(function () {
  'use strict';

  const ICON_CHOICES = ['📝', '🏠', '👤', '💰', '💡', '📋', '⚖️', '📌', '🏗️', '⭐', '🗓️', '📁'];

  function esc(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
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

  /**
   * Renderizador Markdown compatible con Obsidian / Notion / Logseq:
   * encabezados, negrita, cursiva, tachado, código, listas, checkboxes, callouts, tablas y [[wikilinks]].
   */
  function renderMarkdownToHtml(md) {
    const raw = String(md || '').replace(/\r\n/g, '\n');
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
      // [[wikilinks]] -> botones clicables con estilo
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

      // Callouts estilo Obsidian (> [!NOTE], > [!TIP], > [!WARNING])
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
        const cls = lvl === 1 ? 'text-lg font-bold text-white mt-3 mb-1.5' : (lvl === 2 ? 'text-base font-bold text-[#f2f2f7] mt-2.5 mb-1' : 'text-sm font-semibold text-[#64d2ff] mt-2 mb-1');
        out.push(`<h${lvl} class="${cls}">${inlineFmt(content)}</h${lvl}>`);
        continue;
      }

      // Checkboxes (- [ ] / - [x])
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
      out.push(`<p class="text-xs text-[#e5e5ea] leading-relaxed my-1.5">${inlineFmt(trimmed)}</p>`);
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
    viewMode: 'split', // 'edit' | 'split' | 'preview'
    saveTimer: null,
    acItems: [],
    acIndex: 0,
    acStartPos: -1,
    selectedIcon: '📁',

    init(app) {
      this.app = app;
      this.bindUi();
      this.refresh();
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

    bindUi() {
      // Nueva nota
      document.getElementById('btnNewNote')?.addEventListener('click', () => this.createNewNote());

      // Importar archivo .md externo (Obsidian, Logseq, Notion)
      document.getElementById('btnImportMdNote')?.addEventListener('click', () => {
        document.getElementById('inputImportMdFile')?.click();
      });
      document.getElementById('inputImportMdFile')?.addEventListener('change', async (e) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        if (!files.length) return;
        let imported = 0;
        for (const f of files) {
          const text = await f.text();
          const stem = f.name.replace(/\.md$/i, '').trim() || 'Nota importada';
          const catObj = this.categories.find(c => c.name === this.activeCategory) || this.categories[0] || { name: 'General', icon: '📝' };
          const res = await fetch('/api/notes/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: 'note_' + Date.now() + '_' + imported,
              title: stem,
              category: catObj.name,
              categoryIcon: catObj.icon,
              tags: 'importado',
              body: text
            })
          });
          if (res.ok) imported++;
        }
        if (imported) {
          await this.refresh();
          this.app?.toast(`Se importaron ${imported} nota(s) .md.`, 'success');
        }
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

      // Buscador contextual de notas
      document.getElementById('notesSearchInput')?.addEventListener('input', () => this.renderNotesList());

      // Modos de vista (Editar / Dividida / Vista Previa)
      document.querySelectorAll('[data-note-mode]').forEach(b => b.addEventListener('click', () => {
        this.viewMode = b.dataset.noteMode;
        this.applyViewMode();
      }));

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
      document.getElementById('noteTagsInput')?.addEventListener('input', () => {
        const note = this.getActiveNote();
        if (!note) return;
        note.tags = document.getElementById('noteTagsInput').value;
        scheduleSave();
      });

      const bodyEl = document.getElementById('noteBodyInput');
      bodyEl?.addEventListener('input', () => {
        const note = this.getActiveNote();
        if (!note) return;
        note.body = bodyEl.value;
        this.renderPreviewAndLinks(note);
        this.handleAutocompleteInput(bodyEl);
        scheduleSave();
      });
      bodyEl?.addEventListener('keydown', (e) => this.handleAutocompleteKeydown(e, bodyEl));
      bodyEl?.addEventListener('blur', () => {
        setTimeout(() => this.hideAutocomplete(), 180);
      });

      // Toolbar Markdown rápida
      document.querySelectorAll('[data-md-fmt]').forEach(btn => btn.addEventListener('click', () => {
        this.insertMarkdownSnippet(btn.dataset.mdFmt);
      }));

      // Guardar manual + Eliminar nota
      document.getElementById('btnSaveNoteNow')?.addEventListener('click', () => this.saveActiveNote(true));
      document.getElementById('btnDeleteNote')?.addEventListener('click', () => this.deleteActiveNote());
    },

    renderIconPicker() {
      const box = document.getElementById('noteCatIconPicker');
      if (!box) return;
      box.innerHTML = ICON_CHOICES.map(ic => `
        <button type="button" data-pick-icon="${ic}" class="w-7 h-7 rounded-lg text-sm flex items-center justify-center border transition ${this.selectedIcon === ic ? 'bg-[#0a84ff]/30 border-[#0a84ff]' : 'bg-black/30 border-white/10 hover:bg-white/10'}">${ic}</button>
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
        this.renderAll();
        const titleEl = document.getElementById('noteTitleInput');
        if (titleEl) { titleEl.focus(); titleEl.select(); }
      }
    },

    async saveActiveNote(showToast = false) {
      const note = this.getActiveNote();
      if (!note) return;
      const prevFilename = note.filename || '';
      const payload = {
        id: note.id,
        title: (note.title || '').trim() || 'Nota sin titulo',
        prevFilename,
        category: note.category || 'General',
        categoryIcon: note.categoryIcon || '📝',
        tags: note.tags || '',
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
          const fnBadge = document.getElementById('noteFilenameBadge');
          if (fnBadge) fnBadge.textContent = note.filename;
          const stEl = document.getElementById('noteSaveStatus');
          if (stEl) stEl.textContent = 'Guardado ✓';
          this.renderCategoriesSidebar();
          this.renderNotesList();
          if (showToast) this.app?.toast(`Nota "${note.filename}" guardada.`, 'success');
        }
      } catch (err) {
        const stEl = document.getElementById('noteSaveStatus');
        if (stEl) stEl.textContent = 'Error al guardar';
      }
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
        ? 'bg-[#0a84ff]/20 border-[#0a84ff]/60 text-white font-semibold'
        : 'bg-transparent border-transparent text-[#d1d1d6] hover:bg-white/5';

      box.innerHTML = `
        <button type="button" data-cat-filter="ALL" class="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs transition ${itemCls(this.activeCategory === 'ALL')}">
          <span class="truncate">📚 Todas las notas</span>
          <span class="text-[10px] font-mono-code text-[#8e8e93]">${total}</span>
        </button>
        ${this.categories.map(c => `
          <button type="button" data-cat-filter="${esc(c.name)}" class="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs transition ${itemCls(this.activeCategory === c.name)}">
            <span class="truncate">${esc(c.icon || '📁')} ${esc(c.name)}</span>
            <span class="text-[10px] font-mono-code text-[#8e8e93]">${countFor(c.name)}</span>
          </button>`).join('')}`;

      box.querySelectorAll('[data-cat-filter]').forEach(b => b.addEventListener('click', () => {
        this.activeCategory = b.dataset.catFilter;
        this.renderCategoriesSidebar();
        this.renderNotesList();
      }));

      // Poblar selector de categoría del editor
      const sel = document.getElementById('noteCategorySelect');
      if (sel) {
        sel.innerHTML = this.categories.map(c => `<option value="${esc(c.name)}">${esc(c.icon || '📁')} ${esc(c.name)}</option>`).join('');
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
          { get: n => `${n.category || ''} ${n.tags || ''}`, weight: 2.0 },
          { get: n => n.body || '', weight: 1.5 }
        ]);
      } else if (q) {
        const ql = q.toLowerCase();
        filtered = filtered.filter(n => `${n.title} ${n.category} ${n.tags} ${n.body}`.toLowerCase().includes(ql));
      }

      if (!filtered.length) {
        box.innerHTML = `<div class="text-xs text-[#8e8e93] text-center py-6 px-2">${q ? 'Sin notas coincidentes.' : 'Sin notas en esta categoría. Creá una con + Nueva Nota.'}</div>`;
        return;
      }

      box.innerHTML = filtered.map(n => {
        const active = n.id === this.activeNoteId;
        const snippet = String(n.body || '').replace(/\[\[[^\]|]+\|([^\]]+)\]\]/g, '$1').replace(/[#*_>`]/g, '').slice(0, 75);
        return `
          <button type="button" data-open-note="${esc(n.id)}" class="w-full text-left p-2.5 rounded-xl border transition space-y-1 ${active ? 'bg-[#0a84ff]/15 border-[#0a84ff]' : 'bg-black/25 border-white/5 hover:bg-white/5'}">
            <div class="flex items-center justify-between gap-1.5">
              <span class="text-xs font-bold text-white truncate">${esc(n.categoryIcon || '📝')} ${esc(n.title)}</span>
            </div>
            <div class="text-[10.5px] text-[#98989d] line-clamp-2">${esc(snippet || 'Nota vacía...')}</div>
            <div class="flex items-center justify-between text-[9.5px] font-mono-code text-[#636366]">
              <span>${esc(n.category || 'General')}</span>
              <span>${esc(String(n.updatedAt || '').slice(0, 10))}</span>
            </div>
          </button>`;
      }).join('');

      box.querySelectorAll('[data-open-note]').forEach(b => b.addEventListener('click', () => {
        this.activeNoteId = b.dataset.openNote;
        this.renderNotesList();
        this.renderEditor();
      }));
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
      document.getElementById('noteTagsInput').value = note.tags || '';
      document.getElementById('noteBodyInput').value = note.body || '';
      document.getElementById('noteSaveStatus').textContent = 'Guardado ✓';

      this.applyViewMode();
      this.renderPreviewAndLinks(note);
    },

    applyViewMode() {
      const editPane = document.getElementById('noteEditPane');
      const prevPane = document.getElementById('notePreviewPane');
      document.querySelectorAll('[data-note-mode]').forEach(b => {
        b.classList.toggle('active', b.dataset.noteMode === this.viewMode);
      });
      if (!editPane || !prevPane) return;
      editPane.classList.toggle('hidden', this.viewMode === 'preview');
      prevPane.classList.toggle('hidden', this.viewMode === 'edit');
    },

    renderPreviewAndLinks(note) {
      const prevEl = document.getElementById('notePreviewContent');
      if (prevEl) {
        prevEl.innerHTML = `
          <h1 class="text-xl font-bold text-white border-b border-white/10 pb-2 mb-3">${esc(note.categoryIcon || '📝')} ${esc(note.title || 'Sin título')}</h1>
          ${renderMarkdownToHtml(note.body || '')}
        `;
        prevEl.querySelectorAll('[data-md-link-kind]').forEach(b => b.addEventListener('click', () => {
          this.openEntityLink(b.dataset.mdLinkKind, b.dataset.mdLinkId, b.dataset.mdLinkLabel);
        }));
      }

      // Barra de vínculos detectados en la nota actual
      const linksBox = document.getElementById('noteDetectedLinks');
      const links = extractWikilinks(note.body || '');
      if (linksBox) {
        if (!links.length) {
          linksBox.innerHTML = '<span class="text-[11px] text-[#636366]">Escribí <code class="font-mono-code text-[#64d2ff]">[[</code> en el texto para vincular propiedades, clientes, búsquedas, tareas o actividades.</span>';
        } else {
          const seen = new Set();
          linksBox.innerHTML = links.filter(l => {
            const k = `${l.kind}:${l.id}`;
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
          }).map(l => {
            const meta = kindBadgeMeta(l.kind);
            return `<button type="button" data-md-link-kind="${esc(l.kind)}" data-md-link-id="${esc(l.id)}" data-md-link-label="${esc(l.label)}" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-medium hover:brightness-125 transition ${meta.cls}">${meta.icon} ${esc(l.label)} →</button>`;
          }).join('');
          linksBox.querySelectorAll('[data-md-link-kind]').forEach(b => b.addEventListener('click', () => {
            this.openEntityLink(b.dataset.mdLinkKind, b.dataset.mdLinkId, b.dataset.mdLinkLabel);
          }));
        }
      }

      // Panel de Backlinks (otras notas que mencionan esta nota)
      const backBox = document.getElementById('noteBacklinks');
      if (backBox) {
        const myTitleLow = String(note.title || '').toLowerCase();
        const myFileLow = String(note.filename || '').toLowerCase();
        const referring = this.notes.filter(other => {
          if (other.id === note.id) return false;
          const oLinks = extractWikilinks(other.body || '');
          return oLinks.some(l => l.kind === 'note' && (l.id.toLowerCase() === myFileLow || l.id.toLowerCase() === myTitleLow || l.label.toLowerCase() === myTitleLow));
        });
        backBox.innerHTML = referring.length
          ? `<span class="text-[10px] uppercase tracking-wider text-[#98989d] mr-1">Backlinks:</span>` +
            referring.map(o => `<button type="button" data-jump-backlink="${esc(o.id)}" class="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10.5px] text-[#64d2ff]">${esc(o.categoryIcon || '📝')} ${esc(o.title)}</button>`).join('')
          : '';
        backBox.querySelectorAll('[data-jump-backlink]').forEach(b => b.addEventListener('click', () => {
          this.activeNoteId = b.dataset.jumpBacklink;
          this.renderNotesList();
          this.renderEditor();
        }));
      }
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
      // Acciones rápidas de creación directa desde la nota
      const qLabel = query.trim();
      const quickCreates = [
        { kind: 'create_prop', id: qLabel, label: `+ Crear nueva Propiedad${qLabel ? `: "${qLabel}"` : ''}`, sub: 'Abre el formulario de nueva propiedad' },
        { kind: 'create_client', id: qLabel, label: `+ Crear nuevo Cliente${qLabel ? `: "${qLabel}"` : ''}`, sub: 'Ir a CRM → Clientes' },
        { kind: 'create_inquiry', id: qLabel, label: `+ Crear nueva Consulta/Búsqueda`, sub: 'Ir a CRM → Consultas y Búsquedas' },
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
        // Limpiar el `[[...` antes de abrir el modal de creación correspondiente
        textarea.value = before + after;
        const note = this.getActiveNote();
        if (note) { note.body = textarea.value; this.renderPreviewAndLinks(note); }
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
        this.renderPreviewAndLinks(note);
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
          this.activeNoteId = target.id;
          this.renderNotesList();
          this.renderEditor();
        } else {
          this.createNewNote(label || id);
        }
      }
    },

    insertMarkdownSnippet(kind) {
      const ta = document.getElementById('noteBodyInput');
      if (!ta) return;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const sel = ta.value.slice(start, end);
      let rep = sel;
      if (kind === 'h1') rep = `# ${sel || 'Título'}`;
      else if (kind === 'h2') rep = `## ${sel || 'Subtítulo'}`;
      else if (kind === 'bold') rep = `**${sel || 'negrita'}**`;
      else if (kind === 'italic') rep = `*${sel || 'cursiva'}*`;
      else if (kind === 'list') rep = `- ${sel || 'Elemento'}`;
      else if (kind === 'check') rep = `- [ ] ${sel || 'Pendiente'}`;
      else if (kind === 'quote') rep = `> ${sel || 'Cita o nota'}`;
      else if (kind === 'link') rep = `[[`;
      ta.value = ta.value.slice(0, start) + rep + ta.value.slice(end);
      const cursor = start + rep.length;
      ta.focus();
      ta.setSelectionRange(cursor, cursor);
      ta.dispatchEvent(new Event('input'));
    }
  };
})();
