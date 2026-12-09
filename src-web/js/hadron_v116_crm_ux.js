/**
 * src-web/js/hadron_v116_crm_ux.js
 * HADRON v1.2.0-nightly.2 (Sprint Q):
 *  - T-05: Agenda Semanal inline 50/50 (sin modal) de ancho fijo + etiquetas por dirección/nombre de propiedad
 *  - T-06: Modales flotantes CRM reestructurados (Clientes, Consultas y Matching, Vendido con Dólar compacto)
 *  - T-07: Barras dopamínicas de Proyecto de Negocios + Biblioteca sanitizada de Speechs y Mails al Corredor
 */
(function () {
  'use strict';

  const SECTOR_ACTIONS = {
    'Contactación': [
      'Llamado telefónico',
      'Difusiones WhatsApp',
      'Redes Sociales (Email/IG/FB)',
      'Tarjetas personales',
      'Carta de presentación',
      'Entrevista Vendedor',
      'Entrevista Comprador',
      'Referido / Dato nuevo'
    ],
    'Seguimientos': [
      'Mensajes / Llamadas',
      'Seguimiento Post-Muestra',
      'Envío de Propiedades',
      'Café / Reunión',
      'Saludo Especial / Fidelización',
      'Seguimiento Escribano / Legajo'
    ],
    'Comercialización': [
      'Relevamiento / Tasación',
      'ECM (Estudio Comparativo)',
      'Captación / Firma Autorización',
      'Muestra de Propiedad',
      'Actualización de Precio / Cartel',
      'Oferta / Reserva',
      'Boleto / Escritura'
    ]
  };

  const SANITIZED_SPEECH_LIBRARY = [
    {
      id: 'sp_v116_contact_wa',
      category: 'Contactación Multicanal',
      title: 'Primer contacto WhatsApp — Propietario',
      body: 'Hola $propietario$, ¿cómo estás? Soy [Nombre Asesor] de [Tu Inmobiliaria]. Vi tu propiedad en $direccion$ ($localidad$) y me gustaría acercarte un Estudio Comparativo de Mercado sin compromiso para evaluar juntos la mejor estrategia de comercialización. ¿Te queda cómodo coordinar una breve entrevista esta semana?'
    },
    {
      id: 'sp_v116_contact_call',
      category: 'Contactación Multicanal',
      title: 'Guión de llamado telefónico — Captación',
      body: 'Buen día $propietario$, te habla [Nombre Asesor] de [Tu Inmobiliaria]. Te llamo brevemente porque estoy trabajando búsquedas activas en $localidad$ y quería consultarte si seguís evaluando vender $direccion$. Nuestra filosofía es primero conocer tus objetivos y luego armar un plan a medida con tasación profesional. ¿Podemos vernos 15 minutos mañana?'
    },
    {
      id: 'sp_v116_contact_ref',
      category: 'Contactación Multicanal',
      title: 'Mensaje por Referido / Recomendación',
      body: 'Hola $cliente$, ¿cómo estás? Me pasó tu contacto [Nombre del Referente] porque me comentó que estás evaluando una operación inmobiliaria en $localidad$. Soy [Nombre Asesor] de [Tu Inmobiliaria] y quedo a disposición para acompañarte paso a paso. ¿Cuándo te viene bien que conversemos 5 minutos?'
    },
    {
      id: 'sp_v116_buyer_sel',
      category: 'Seguimiento a Clientes',
      title: 'Envío de selección de propiedades (Comprador)',
      body: 'Hola $cliente$, te comparto esta selección de propiedades acorde a tu búsqueda:\n• $nombrepropiedad$ — $direccion$ ($localidad$) · Valor: $valor$\n\nAvisame cuál te gustaría priorizar para coordinar visita o si descartamos alguna para ajustar la siguiente selección.'
    },
    {
      id: 'sp_v116_post_sale',
      category: 'Seguimiento a Clientes',
      title: 'Fidelización Post-Venta / Post-Compra',
      body: 'Hola $cliente$, ¡espero que estés disfrutando mucho esta nueva etapa! Quería escribirte para agradecerte nuevamente la confianza en [Tu Inmobiliaria] durante la operación de $direccion$ y recordarte que sigo a total disposición para cualquier consulta o para ayudar a familiares y amigos que necesiten asesoramiento.'
    },
    {
      id: 'sp_v116_mail_aprobacion',
      category: 'Mails al Corredor Inmobiliario',
      title: 'Mail al Corredor — Aprobación de Propiedad y Legajo',
      body: 'Asunto: Aprobación de propiedad – [Nombre y Apellido del Asesor]\n\nEstimado [Corredor Matriculado],\n\nEnvío los datos y legajo completo para visación y aprobación de la siguiente propiedad:\n• Tipo de Autorización: $autorizacion$\n• Localidad: $localidad$\n• Plazo / Vigencia: $inicio$ al $fin$\n• Domicilio exacto: $direccion$\n• Código interno: $codigo$\n• Precio tasado / publicado: $tasado$ / $valor$\n• Cartel colocado: $cartel$\n\nDocumentación adjunta verificada: Autorización firmada, DNI propietarios, Escritura + Concuerda (o Boleto/Cesión), Plano de Mensura y boletas de impuestos/servicios.\n\nSaludos cordiales,\n[Nombre Asesor] · [Tu Inmobiliaria]'
    },
    {
      id: 'sp_v116_mail_publicacion',
      category: 'Mails al Corredor Inmobiliario',
      title: 'Mail al Corredor — Propiedad Publicada (CRM / Portales / Redes)',
      body: 'Asunto: Propiedad publicada en CRM/Portales – [Nombre y Apellido del Asesor]\n\nEstimado [Corredor Matriculado],\n\nInformo que ya se encuentra cargada y publicada la siguiente propiedad:\n• Propiedad / Dirección: $nombrepropiedad$ — $direccion$ ($codigo$)\n• Tipo de Autorización: $autorizacion$\n• Duración: $inicio$ al $fin$\n• Valor publicado: $valor$\n• Link de publicación: [Pegar enlace aquí]\n\nQuedo atento a tu confirmación y visado.\n\nSaludos,\n[Nombre Asesor]'
    },
    {
      id: 'sp_v116_mail_reserva',
      category: 'Mails al Corredor Inmobiliario',
      title: 'Mail al Corredor — Propiedad Reservada (Oferta / Reserva)',
      body: 'Asunto: Propiedad reservada – [Nombre y Apellido del Asesor]\n\nEstimado [Corredor Matriculado],\n\nInformo la toma de Oferta / Reserva sobre la siguiente propiedad:\n• Día exacto de la Oferta/Reserva: [DD/MM/AAAA]\n• Operación / Inmueble / Dirección: $nombrepropiedad$ — $direccion$ ($codigo$)\n• Tipo de Autorización: $autorizacion$\n• Tiene cartel: $cartel$\n• Valor publicado: $valor$\n• Valor ofertado: [Monto ofertado]\n• Monto de reserva recibido (3% a 6%): [Monto y moneda]\n\nQuedo a disposición para coordinar firma y aceptación formal.\n\nSaludos,\n[Nombre Asesor]'
    },
    {
      id: 'sp_v116_mail_venta',
      category: 'Mails al Corredor Inmobiliario',
      title: 'Mail al Corredor — Cierre / Venta de Propiedad',
      body: 'Asunto: Venta de propiedad – [Nombre y Apellido del Asesor]\n\nEstimado [Corredor Matriculado],\n\nInformo el cierre exitoso de la siguiente operación:\n• Asesor punta vendedora: [Nombre Asesor / Inmobiliaria]\n• Asesor punta compradora: [Nombre Asesor / Inmobiliaria]\n• Fecha exacta de cierre y cobro de honorarios: [DD/MM/AAAA]\n• Propiedad / Dirección: $nombrepropiedad$ — $direccion$ ($codigo$)\n• Precio publicado: $valor$\n• Precio de cierre: [Precio final]\n• Cotización dólar del día (si aplica): [Cotización]\n• % Punta vendedora / compradora y honorarios totales: [Detalle % y monto]\n\nSaludos,\n[Nombre Asesor]'
    },
    {
      id: 'sp_v116_mail_seguimiento_op',
      category: 'Mails al Corredor Inmobiliario',
      title: 'Mail al Corredor — Seguimiento de Operación en Curso',
      body: 'Asunto: Seguimiento de operación ($codigo$ · $direccion$) – [Nombre y Apellido del Asesor]\n\nEstimado [Corredor Matriculado],\n\nTe actualizo el estado actual de la operación sobre $direccion$ ($codigo$):\n• Etapa actual: [Negociación / Informes RGP / Boleto / Escrituración]\n• Condiciones vigentes: [Oferta/contraoferta, plazos, financiación o moneda]\n• Escribano interviniente: [Nombre y contacto]\n• Visitas / Consultas acumuladas: $visitas$ visitas · $consultas$ consultas\n• Próximo paso y fecha estimada: [Detalle y fecha]\n\nCualquier observación o indicación que necesites sumar, avisame.\n\nSaludos,\n[Nombre Asesor]'
    }
  ];

  function decorateFormFields(form, fieldSpecs) {
    if (!form || form.dataset.hadronFieldsDecorated) return;
    form.dataset.hadronFieldsDecorated = '1';
    fieldSpecs.forEach(({ id, label, span2 }) => {
      const el = document.getElementById(id);
      if (!el) return;
      const target = (el.parentElement && el.parentElement.parentElement === form && el.parentElement.tagName === 'DIV')
        ? el.parentElement
        : el;
      const wrap = document.createElement('div');
      wrap.className = 'hadron-crm-field-wrap' + (span2 ? ' span-2' : '');
      const lbl = document.createElement('label');
      lbl.className = 'hadron-crm-field-label';
      lbl.setAttribute('for', id);
      lbl.textContent = label;
      target.parentElement.insertBefore(wrap, target);
      wrap.appendChild(lbl);
      wrap.appendChild(target);
    });
  }

  function wrapFormIntoModal(formId, modalId, titleText, triggerBtnId, triggerLabel, targetHeaderEl, fieldSpecs) {
    const form = document.getElementById(formId);
    if (!form || document.getElementById(modalId)) return null;

    if (fieldSpecs) decorateFormFields(form, fieldSpecs);

    const backdrop = document.createElement('div');
    backdrop.id = modalId;
    backdrop.className = 'hadron-crm-modal-backdrop';
    backdrop.innerHTML = `
      <div class="hadron-crm-modal-card">
        <div class="hadron-crm-modal-header">
          <h3 class="text-sm font-bold text-white">${titleText}</h3>
          <button type="button" data-close-crm-modal="${modalId}" class="cu-btn-secondary px-2.5 py-1 text-xs font-semibold">✕ Cerrar</button>
        </div>
        <div class="hadron-crm-modal-slot"></div>
      </div>
    `;
    document.body.appendChild(backdrop);

    const slot = backdrop.querySelector('.hadron-crm-modal-slot');
    if (targetHeaderEl && !document.getElementById(triggerBtnId)) {
      const btn = document.createElement('button');
      btn.id = triggerBtnId;
      btn.type = 'button';
      btn.className = 'cu-btn-primary px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap';
      btn.textContent = triggerLabel;
      btn.addEventListener('click', () => backdrop.classList.add('open'));
      targetHeaderEl.appendChild(btn);
    }

    form.classList.remove('cu-elevated');
    slot.appendChild(form);

    const close = () => backdrop.classList.remove('open');
    backdrop.querySelector(`[data-close-crm-modal="${modalId}"]`).addEventListener('click', close);
    if (window.bindSafeBackdropClose) window.bindSafeBackdropClose(backdrop, close); else backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
    form.addEventListener('submit', () => setTimeout(close, 80));
    return backdrop;
  }

  function initFloatingCrmModals() {
    // 1. Nuevo Cliente (reestructurado en 2 columnas limpias con etiquetas)
    wrapFormIntoModal(
      'formAddClient',
      'modalCrmAddClient',
      '👥 Nuevo Cliente (Calificación A / B / C)',
      'btnOpenModalAddClient',
      '+ Nuevo Cliente',
      document.querySelector('#crmClientes > div:first-child > div:last-child'),
      [
        { id: 'clName', label: 'Nombre y apellido *', span2: true },
        { id: 'clRating', label: 'Calificación (A / B / C)' },
        { id: 'clType', label: 'Tipo de cliente' },
        { id: 'clPhone', label: 'Teléfono / WhatsApp' },
        { id: 'clEmail', label: 'Correo electrónico' },
        { id: 'clLocation', label: 'Localidad / Barrio' },
        { id: 'clProfession', label: 'Profesión / Actividad' },
        { id: 'clRelationship', label: 'Relación / Referido por', span2: true },
        { id: 'clPropInput', label: 'Propiedades vinculadas', span2: true },
        { id: 'clNotes', label: 'Observaciones', span2: true }
      ]
    );

    // 2. Seguimiento de Consultas y Matching (título actualizado + botón arriba a la derecha)
    const consHeader = document.querySelector('#crmConsultas > div:first-child');
    if (consHeader) {
      consHeader.className = 'flex flex-wrap items-center justify-between gap-3';
      const h2 = consHeader.querySelector('h2');
      if (h2) h2.textContent = 'Seguimiento de Consultas y Búsquedas';
    }
    wrapFormIntoModal(
      'formAddInquiry',
      'modalCrmAddInquiry',
      '💬 Nueva Consulta y Matching',
      'btnOpenModalAddInquiry',
      '+ Nueva Consulta',
      consHeader,
      [
        { id: 'inqName', label: 'Nombre del interesado *' },
        { id: 'inqDate', label: 'Fecha de consulta' },
        { id: 'inqPhone', label: 'Teléfono / WhatsApp' },
        { id: 'inqChannel', label: 'Canal de ingreso' },
        { id: 'inqPropCode', label: 'Propiedad consultada' },
        { id: 'inqBusinessType', label: 'Tipo de operación' },
        { id: 'inqTag', label: 'Clasificación (POT / C / BDD)' },
        { id: 'inqLoyalty', label: 'Estado de fidelización' },
        { id: 'inqCurrency', label: 'Moneda presupuesto' },
        { id: 'inqBudget', label: 'Presupuesto máximo' },
        { id: 'inqNotes', label: 'Detalle de búsqueda / Notas', span2: true }
      ]
    );

    // 3. Vendido Acumulado: achicar bloque de Dólar Oficial Promedio y modal estructurado
    const dollarBar = document.querySelector('#soldPanelLista > div:first-child');
    if (dollarBar) {
      dollarBar.className = 'flex flex-wrap items-center justify-between gap-2';
      const rateBadge = document.getElementById('dollarRateBadge');
      const refreshBtn = document.getElementById('btnRefreshDollar');
      if (rateBadge && refreshBtn && !document.getElementById('compactDollarPill')) {
        const pill = document.createElement('div');
        pill.id = 'compactDollarPill';
        pill.className = 'inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-black/25 border border-white/10 text-[11px]';
        pill.appendChild(rateBadge);
        pill.appendChild(refreshBtn);
        dollarBar.insertBefore(pill, dollarBar.firstChild);
      }
    }
    wrapFormIntoModal(
      'formAddSold',
      'modalCrmAddSold',
      '🏆 Registrar Operación Cerrada / Vendida',
      'btnOpenModalAddSold',
      '+ Registrar Venta',
      dollarBar,
      [
        { id: 'sdCode', label: 'Propiedad (cartera no vendida)' },
        { id: 'sdYear', label: 'Año de cierre' },
        { id: 'sdAddress', label: 'Dirección *', span2: true },
        { id: 'sdAmountUsd', label: 'Monto Final USD' },
        { id: 'sdAmountArs', label: 'Monto Final ARS ($)' },
        { id: 'sdPct', label: 'Comisión (%)' },
        { id: 'sdNotes', label: 'Observaciones de cierre', span2: true }
      ]
    );

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.hadron-crm-modal-backdrop.open').forEach((m) => m.classList.remove('open'));
      }
    });
  }

  function initAgendaInline5050() {
    const agendaSec = document.getElementById('crmAgenda');
    const form = document.getElementById('formAddWeekAction');
    const catSel = document.getElementById('wkActionCategory');
    const actSel = document.getElementById('wkActionType');
    const tagInp = document.getElementById('wkActionTag');
    const notesInp = document.getElementById('wkActionNotes');
    const submitBtn = form ? form.querySelector('button[type="submit"]') : null;
    if (!agendaSec || !form || !catSel || !actSel) return;

    // 1. Datalist combinado con Clientes + Direcciones/Nombres de Propiedades (NO códigos crudos)
    let combinedDl = document.getElementById('dlClientsAndProps');
    if (!combinedDl) {
      combinedDl = document.createElement('datalist');
      combinedDl.id = 'dlClientsAndProps';
      document.body.appendChild(combinedDl);
    }
    const syncCombinedDatalist = () => {
      const opts = [];
      const st = window.HadronV5 && window.HadronV5.app ? window.HadronV5.app.state : null;
      if (st && Array.isArray(st.clients)) {
        st.clients.forEach((c) => { if (c.name) opts.push(c.name.trim()); });
      }
      if (st && Array.isArray(st.properties)) {
        st.properties.forEach((p) => {
          const label = [p.address || p.title || '', p.location ? `(${p.location})` : ''].filter(Boolean).join(' ').trim();
          if (label) opts.push(label);
        });
      }
      combinedDl.innerHTML = Array.from(new Set(opts)).map((v) => `<option value="${v.replace(/"/g, '&quot;')}"></option>`).join('');
    };
    if (tagInp) {
      tagInp.setAttribute('list', 'dlClientsAndProps');
      tagInp.placeholder = 'Cliente, Propiedad (dirección) o Etiqueta';
      tagInp.addEventListener('focus', syncCombinedDatalist);
    }
    setTimeout(syncCombinedDatalist, 600);

    // 2. Reorganizar #crmAgenda en el diseño exacto 50/50 pedido
    const topHeader = agendaSec.firstElementChild;
    const colsGrid = agendaSec.querySelector('.grid.grid-cols-1.md\\:grid-cols-3');
    if (!topHeader || !colsGrid || document.getElementById('hadronAgendaSplit50')) return;

    const titleWrap = topHeader.children[0];
    const controlsWrap = topHeader.children[1];
    const monthRow = controlsWrap ? controlsWrap.children[0] : null;
    const weekBtns = document.getElementById('wkWeekButtons');

    // Título arriba ocupando todo el ancho
    topHeader.className = 'flex items-center justify-between border-b border-white/10 pb-2';
    if (titleWrap) {
      const h2 = titleWrap.querySelector('h2');
      if (h2) h2.textContent = '📆 Agenda Semanal (Lunes a Domingo)';
    }

    // Bloque 50/50 debajo del título
    const split50 = document.createElement('div');
    split50.id = 'hadronAgendaSplit50';
    split50.className = 'hadron-agenda-split-50';

    // 50% IZQUIERDO: Mes + Año + Detalle de semana arriba; Selector de semanas debajo
    const leftPane = document.createElement('div');
    leftPane.className = 'hadron-agenda-left cu-elevated p-3.5 space-y-3';
    if (monthRow) {
      monthRow.className = 'flex flex-wrap items-center gap-2';
      leftPane.appendChild(monthRow);
    }
    if (weekBtns) {
      weekBtns.className = 'flex flex-wrap gap-1.5 justify-start';
      leftPane.appendChild(weekBtns);
    }

    // 50% DERECHO: Selector de días + Botonera de acciones + 2 formularios debajo
    const rightPane = document.createElement('div');
    rightPane.className = 'hadron-agenda-right cu-elevated p-3.5 space-y-2.5';

    const stripWrap = document.createElement('div');
    stripWrap.id = 'wkWeeklyCalendarStrip';
    stripWrap.className = 'hadron-wk-strip';
    rightPane.appendChild(stripWrap);

    // Configurar el form inline dentro del 50% derecho
    catSel.classList.add('hidden');
    actSel.classList.add('hidden');
    form.className = 'space-y-2.5';

    const board = document.createElement('div');
    board.id = 'wkSectorBoard';
    board.className = 'space-y-2';
    const sectorMeta = [
      { key: 'Contactación', color: '#64d2ff', cls: 'active-c', icon: '📞' },
      { key: 'Seguimientos', color: '#d8b4fe', cls: 'active-s', icon: '🔁' },
      { key: 'Comercialización', color: '#4ade80', cls: 'active-m', icon: '🏢' }
    ];
    board.innerHTML = `
      <div class="hadron-sector-grid">
        ${sectorMeta.map((s) => `
          <div class="hadron-sector-col">
            <div class="text-[10.5px] font-bold uppercase tracking-wider pb-1 border-b border-white/10" style="color:${s.color}">${s.icon} ${s.key}</div>
            ${SECTOR_ACTIONS[s.key].map((act) => `
              <button type="button" class="hadron-sector-btn" data-sec-cat="${s.key}" data-sec-act="${act}" data-sec-cls="${s.cls}">${act}</button>
            `).join('')}
          </div>
        `).join('')}
      </div>
      <div id="wkSelectedActionBadge" class="text-[11px] font-semibold text-[#64d2ff] px-2.5 py-1 rounded-lg bg-[#0a84ff]/15 border border-[#0a84ff]/30">
        Seleccionada: Contactación · Llamado telefónico
      </div>
    `;

    // Fila inferior con los 2 campos (Etiquetado/Matching + Notas) y botón Registrar
    const inputsRow = document.createElement('div');
    inputsRow.className = 'grid grid-cols-1 sm:grid-cols-12 gap-2 items-center';
    if (tagInp) { tagInp.classList.add('sm:col-span-5'); inputsRow.appendChild(tagInp); }
    if (notesInp) { notesInp.classList.add('sm:col-span-5'); inputsRow.appendChild(notesInp); }
    if (submitBtn) { submitBtn.classList.add('sm:col-span-2', 'w-full'); inputsRow.appendChild(submitBtn); }

    form.insertBefore(board, form.firstChild);
    form.appendChild(inputsRow);
    rightPane.appendChild(form);

    split50.appendChild(leftPane);
    split50.appendChild(rightPane);
    agendaSec.insertBefore(split50, colsGrid);
    if (controlsWrap) controlsWrap.remove();

    const selectAction = (btn) => {
      const cat = btn.dataset.secCat;
      const act = btn.dataset.secAct;
      const cls = btn.dataset.secCls;
      board.querySelectorAll('.hadron-sector-btn').forEach((b) => b.classList.remove('active-c', 'active-s', 'active-m'));
      btn.classList.add(cls);
      catSel.value = cat;
      if (!Array.from(actSel.options).some((o) => o.value === act)) {
        const opt = document.createElement('option');
        opt.value = act;
        opt.textContent = act;
        actSel.appendChild(opt);
      }
      actSel.value = act;
      const badge = document.getElementById('wkSelectedActionBadge');
      if (badge) badge.textContent = `Seleccionada: ${cat} · ${act}`;
    };
    board.querySelectorAll('.hadron-sector-btn').forEach((b) => b.addEventListener('click', () => selectAction(b)));
    const firstBtn = board.querySelector('.hadron-sector-btn');
    if (firstBtn) selectAction(firstBtn);

    const renderStrip = () => {
      const dateInp = document.getElementById('wkCalendarPick');
      const activeIso = (dateInp && dateInp.value) || new Date().toISOString().slice(0, 10);
      const base = new Date(activeIso + 'T12:00:00');
      const dayIdx = base.getDay();
      const diffMon = (dayIdx === 0 ? -6 : 1 - dayIdx);
      const mon = new Date(base);
      mon.setDate(base.getDate() + diffMon);
      const todayIso = new Date().toISOString().slice(0, 10);
      const dayNames = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

      const wkStartIso = mon.toISOString().slice(0, 10);
      const state = window.HadronV5 && window.HadronV5.app ? window.HadronV5.app.state : null;
      const wkRec = state && Array.isArray(state.weekly_activity)
        ? state.weekly_activity.find((w) => w.weekStart === wkStartIso)
        : null;
      const wkActs = (wkRec && Array.isArray(wkRec.actions)) ? wkRec.actions : [];

      const html = [];
      for (let i = 0; i < 7; i++) {
        const d = new Date(mon);
        d.setDate(mon.getDate() + i);
        const iso = d.toISOString().slice(0, 10);
        const cnt = wkActs.filter((a) => String(a.date || '').slice(0, 10) === iso).length;
        html.push(`
          <button type="button" data-wk-strip-day="${iso}" class="hadron-wk-strip-day ${iso === activeIso ? 'active' : ''} ${iso === todayIso ? 'is-today' : ''}">
            <span class="text-[9.5px] font-bold uppercase text-[#98989d]">${dayNames[i]}</span>
            <span class="text-xs font-mono-code font-bold">${d.getDate()}</span>
            <span class="text-[9px] font-mono-code ${cnt ? 'text-[#30d158] font-bold' : 'text-[#6e6e73]'}">${cnt ? cnt + ' act.' : '·'}</span>
          </button>
        `);
      }
      stripWrap.innerHTML = html.join('');
      stripWrap.querySelectorAll('[data-wk-strip-day]').forEach((b) => {
        b.addEventListener('click', () => {
          if (dateInp) {
            dateInp.value = b.dataset.wkStripDay;
            dateInp.dispatchEvent(new Event('change'));
          }
          renderStrip();
        });
      });
    };

    if (window.HadronV5 && typeof window.HadronV5.renderWeeklyAgenda === 'function') {
      const orig = window.HadronV5.renderWeeklyAgenda.bind(window.HadronV5);
      window.HadronV5.renderWeeklyAgenda = function () {
        orig();
        renderStrip();
      };
    }
    renderStrip();
  }

  function initDopamineGoalsObserver() {
    const goalsBody = document.getElementById('railGoalsBody');
    if (!goalsBody) return;
    const stylize = () => {
      goalsBody.querySelectorAll('div.rounded-full.overflow-hidden').forEach((track) => {
        const fill = track.firstElementChild;
        if (!fill) return;
        track.classList.add('hadron-dopamine-track');
        fill.classList.add('hadron-dopamine-fill');
        const pct = parseFloat(fill.style.width || '') || 0;
        fill.classList.toggle('is-jackpot', pct >= 100);
      });
    };
    stylize();
    new MutationObserver(stylize).observe(goalsBody, { childList: true, subtree: true });
  }

  function seedSanitizedSpeechTemplates() {
    const trySeed = () => {
      if (!window.HadronV5 || !window.HadronV5.app || !window.HadronV5.app.state) return false;
      const st = window.HadronV5.app.state;
      st.speech_templates = Array.isArray(st.speech_templates) ? st.speech_templates : [];
      const existingIds = new Set(st.speech_templates.map((x) => x.id));
      let added = 0;
      SANITIZED_SPEECH_LIBRARY.forEach((tpl) => {
        if (!existingIds.has(tpl.id)) {
          st.speech_templates.push(Object.assign({}, tpl));
          added++;
        }
      });
      if (added > 0 && typeof window.HadronV5.renderSpeechSections === 'function') {
        window.HadronV5.renderSpeechSections();
      }
      return true;
    };

    const hookMailButtons = () => {
      if (!window.HadronV5 || typeof window.HadronV5.renderSpeechSections !== 'function' || window.HadronV5._v116MailHooked) return;
      window.HadronV5._v116MailHooked = true;
      const orig = window.HadronV5.renderSpeechSections.bind(window.HadronV5);
      window.HadronV5.renderSpeechSections = function () {
        orig();
        const container = document.getElementById('speechSectionsContainer');
        if (!container) return;
        container.querySelectorAll('[data-copy-sp-id]').forEach((copyBtn) => {
          if (copyBtn.parentElement && copyBtn.parentElement.querySelector('[data-mailto-sp]')) return;
          const id = copyBtn.dataset.copySpId;
          const ta = container.querySelector(`[data-sp-val="${id}"]`);
          if (!ta || !/asunto:/i.test(ta.value)) return;
          const mailBtn = document.createElement('button');
          mailBtn.type = 'button';
          mailBtn.dataset.mailtoSp = id;
          mailBtn.className = 'cu-btn-primary px-2.5 py-1 text-[11px] font-semibold';
          mailBtn.textContent = '📧 Enviar Mail';
          mailBtn.addEventListener('click', () => {
            const lines = ta.value.split('\n');
            let subject = 'Comunicación HADRON CRM';
            let bodyLines = lines;
            if (/^asunto:/i.test(lines[0] || '')) {
              subject = lines[0].replace(/^asunto:\s*/i, '').trim();
              bodyLines = lines.slice(1).join('\n').trim().split('\n');
            }
            window.open(`mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyLines.join('\n'))}`, '_blank');
          });
          copyBtn.parentElement.insertBefore(mailBtn, copyBtn);
        });
      };
    };

    let attempts = 0;
    const timer = setInterval(() => {
      attempts++;
      hookMailButtons();
      if (trySeed() || attempts > 20) clearInterval(timer);
    }, 350);
  }

  function init() {
    initFloatingCrmModals();
    initAgendaInline5050();
    initDopamineGoalsObserver();
    seedSanitizedSpeechTemplates();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
