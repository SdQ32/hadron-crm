/**
 * src-web/js/hadron_v116_crm_ux.js
 * HADRON v1.1.6 (Sprint O):
 *  - T-05: Agenda Semanal con tira calendario Lun-Dom + Botonera sectorizada (Contactación / Seguimientos / Comercialización)
 *  - T-06: Todos los formularios de CRM dentro de ventanas flotantes (modales)
 *  - T-07: Barras de progreso dopamínicas estilo casino en Proyecto de Negocios
 *  - T-08: Biblioteca ampliada de Speechs y Mails al Corredor Inmobiliario (100% sanitizada sin datos privados)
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

  // Plantillas 100% sanitizadas (sin datos privados) basadas en protocolos profesionales inmobiliarios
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

  function wrapFormIntoModal(formId, modalId, titleText, triggerBtnId, triggerLabel, targetHeaderSelector) {
    const form = document.getElementById(formId);
    if (!form || document.getElementById(modalId)) return null;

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
    // Insert a clean launch button in the section header
    const hostHeader = document.querySelector(targetHeaderSelector);
    if (hostHeader && !document.getElementById(triggerBtnId)) {
      const btn = document.createElement('button');
      btn.id = triggerBtnId;
      btn.type = 'button';
      btn.className = 'cu-btn-primary px-3 py-1.5 text-xs font-semibold whitespace-nowrap';
      btn.textContent = triggerLabel;
      btn.addEventListener('click', () => {
        backdrop.classList.add('open');
      });
      hostHeader.appendChild(btn);
    }

    // Move existing form into the modal without breaking any IDs or listeners
    form.classList.remove('cu-elevated');
    slot.appendChild(form);

    const close = () => backdrop.classList.remove('open');
    backdrop.querySelector(`[data-close-crm-modal="${modalId}"]`).addEventListener('click', close);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
    form.addEventListener('submit', () => {
      setTimeout(close, 80);
    });
    return backdrop;
  }

  function initFloatingCrmModals() {
    wrapFormIntoModal(
      'formAddClient',
      'modalCrmAddClient',
      'Nuevo Cliente (Calificación A / B / C)',
      'btnOpenModalAddClient',
      '+ Nuevo Cliente',
      '#crmClientes > div:first-child > div:last-child'
    );
    wrapFormIntoModal(
      'formAddInquiry',
      'modalCrmAddInquiry',
      'Nueva Consulta / Demanda',
      'btnOpenModalAddInquiry',
      '+ Nueva Consulta',
      '#crmConsultas > div:first-child'
    );
    wrapFormIntoModal(
      'formAddWeekAction',
      'modalCrmAddWeekAction',
      'Registrar Acción en Agenda Semanal',
      'btnOpenModalAddWeekAction',
      '+ Registrar Acción',
      '#crmAgenda > div:first-child'
    );
    wrapFormIntoModal(
      'formAddSold',
      'modalCrmAddSold',
      'Registrar Operación Cerrada / Vendida',
      'btnOpenModalAddSold',
      '+ Registrar Venta',
      '#soldPanelLista > div:first-child'
    );

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.hadron-crm-modal-backdrop.open').forEach((m) => m.classList.remove('open'));
      }
    });
  }

  function initSectorizedAgendaUX() {
    const form = document.getElementById('formAddWeekAction');
    const catSel = document.getElementById('wkActionCategory');
    const actSel = document.getElementById('wkActionType');
    const tagInp = document.getElementById('wkActionTag');
    if (!form || !catSel || !actSel) return;

    // 1. Crear datalist combinado de Clientes + Propiedades para vincular fácilmente
    let combinedDl = document.getElementById('dlClientsAndProps');
    if (!combinedDl) {
      combinedDl = document.createElement('datalist');
      combinedDl.id = 'dlClientsAndProps';
      document.body.appendChild(combinedDl);
    }
    const syncCombinedDatalist = () => {
      const opts = [];
      const clDl = document.getElementById('dlClients');
      const prDl = document.getElementById('dlProperties');
      if (clDl) Array.from(clDl.options).forEach((o) => opts.push(o.value));
      if (prDl) Array.from(prDl.options).forEach((o) => opts.push(o.value));
      combinedDl.innerHTML = Array.from(new Set(opts)).map((v) => `<option value="${v.replace(/"/g, '&quot;')}"></option>`).join('');
    };
    if (tagInp) {
      tagInp.setAttribute('list', 'dlClientsAndProps');
      tagInp.placeholder = 'Etiqueta, Cliente o Propiedad (opcional)';
      tagInp.addEventListener('focus', syncCombinedDatalist);
    }

    // 2. Ocultar selects planos y montar botonera sectorizada en 3 bloques
    catSel.classList.add('hidden');
    actSel.classList.add('hidden');

    if (!document.getElementById('wkSectorBoard')) {
      const board = document.createElement('div');
      board.id = 'wkSectorBoard';
      board.className = 'col-span-full space-y-3';
      const sectorMeta = [
        { key: 'Contactación', color: '#64d2ff', cls: 'active-c', icon: '📞' },
        { key: 'Seguimientos', color: '#d8b4fe', cls: 'active-s', icon: '🔁' },
        { key: 'Comercialización', color: '#4ade80', cls: 'active-m', icon: '🏢' }
      ];
      board.innerHTML = `
        <div class="hadron-sector-grid">
          ${sectorMeta.map((s) => `
            <div class="hadron-sector-col">
              <div class="text-[11px] font-bold uppercase tracking-wider pb-1 border-b border-white/10" style="color:${s.color}">${s.icon} ${s.key}</div>
              ${SECTOR_ACTIONS[s.key].map((act) => `
                <button type="button" class="hadron-sector-btn" data-sec-cat="${s.key}" data-sec-act="${act}" data-sec-cls="${s.cls}">${act}</button>
              `).join('')}
            </div>
          `).join('')}
        </div>
        <div id="wkSelectedActionBadge" class="text-[11px] font-semibold text-[#64d2ff] px-2.5 py-1.5 rounded-lg bg-[#0a84ff]/15 border border-[#0a84ff]/30">
          Seleccionada: Contactación · Llamado telefónico
        </div>
      `;
      form.insertBefore(board, form.firstChild);

      const selectAction = (btn) => {
        const cat = btn.dataset.secCat;
        const act = btn.dataset.secAct;
        const cls = btn.dataset.secCls;
        board.querySelectorAll('.hadron-sector-btn').forEach((b) => b.classList.remove('active-c', 'active-s', 'active-m'));
        btn.classList.add(cls);
        catSel.value = cat;
        // Asegurar que la opción exista en actSel aunque venga del catálogo ampliado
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

      board.querySelectorAll('.hadron-sector-btn').forEach((b) => {
        b.addEventListener('click', () => selectAction(b));
      });
      const firstBtn = board.querySelector('.hadron-sector-btn');
      if (firstBtn) selectAction(firstBtn);
    }

    // 3. Tira de Calendario Semanal (Lun -> Dom) arriba de las 3 columnas en #crmAgenda
    const agendaSec = document.getElementById('crmAgenda');
    const colsGrid = agendaSec ? agendaSec.querySelector('.grid.grid-cols-1.md\\:grid-cols-3') : null;
    if (agendaSec && colsGrid && !document.getElementById('wkWeeklyCalendarStrip')) {
      const stripWrap = document.createElement('div');
      stripWrap.id = 'wkWeeklyCalendarStrip';
      stripWrap.className = 'hadron-wk-strip';
      agendaSec.insertBefore(stripWrap, colsGrid);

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
              <span class="text-[10px] font-bold uppercase text-[#98989d]">${dayNames[i]}</span>
              <span class="text-sm font-mono-code font-bold">${d.getDate()}</span>
              <span class="text-[9.5px] font-mono-code ${cnt ? 'text-[#30d158] font-bold' : 'text-[#6e6e73]'}">${cnt ? cnt + ' act.' : '·'}</span>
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

      // Enganchar a renderWeeklyAgenda para que la tira siempre esté sincronizada
      if (window.HadronV5 && typeof window.HadronV5.renderWeeklyAgenda === 'function') {
        const orig = window.HadronV5.renderWeeklyAgenda.bind(window.HadronV5);
        window.HadronV5.renderWeeklyAgenda = function () {
          orig();
          renderStrip();
        };
      }
      renderStrip();
    }
  }

  function initDopamineGoalsObserver() {
    const goalsBody = document.getElementById('railGoalsBody');
    if (!goalsBody) return;

    const stylize = () => {
      // Buscar tracks de barras de progreso generados por HadronV5 (bg-white/10 o bg-[#2c2c2e] rounded-full con div interno de width%)
      goalsBody.querySelectorAll('div.rounded-full.overflow-hidden').forEach((track) => {
        const fill = track.firstElementChild;
        if (!fill) return;
        track.classList.add('hadron-dopamine-track');
        fill.classList.add('hadron-dopamine-fill');
        const wStr = fill.style.width || '';
        const pct = parseFloat(wStr) || 0;
        fill.classList.toggle('is-jackpot', pct >= 100);
      });
    };

    stylize();
    const obs = new MutationObserver(stylize);
    obs.observe(goalsBody, { childList: true, subtree: true });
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

    // Agregar botón "📧 Abrir en Mail" en cada tarjeta de Mails al Corredor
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
            const url = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyLines.join('\n'))}`;
            window.open(url, '_blank');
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
    initSectorizedAgendaUX();
    initDopamineGoalsObserver();
    seedSanitizedSpeechTemplates();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
