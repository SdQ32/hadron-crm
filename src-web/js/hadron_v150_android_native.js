/**
 * src-web/js/hadron_v150_android_native.js
 * HADRON v1.5.0-nightly.4 (Sprint 4) — Integración Nativa Android, Cámara/Galería y Rendimiento
 *
 * Responsabilidades:
 *  1. Cámara nativa directa ("📸 Tomar foto") en la galería de Propiedades (#tabFotos)
 *     y en el alta rápida (#newPropModal) usando capture="environment" sin duplicar lógica de subida.
 *  2. Tarjeta informativa de Almacenamiento Privado Android (app_data_dir) + detector de red
 *     (Wi-Fi / Datos móviles / Offline) con accesos táctiles a Backup/Restore .ZIP.
 *  3. Lazy-loading estricto (loading="lazy" + decoding="async") en todas las miniaturas e imágenes
 *     renderizadas en móvil para reducir consumo de RAM en WebView Android.
 */
(function () {
  'use strict';

  function isMobileViewport() {
    return document.documentElement.getAttribute('data-viewport') === 'mobile';
  }

  // =========================================================================
  // 1. DETECTOR DE RED (PREPARACIÓN PARA SINCRONIZACIÓN HÍBRIDA SOLO WI-FI)
  // =========================================================================
  function getNetworkStatus() {
    if (typeof navigator === 'undefined') return { mode: 'unknown', label: 'Conectado' };
    if (navigator.onLine === false) return { mode: 'offline', label: 'Sin conexión (Offline)' };
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (conn && conn.type) {
      const t = String(conn.type).toLowerCase();
      if (t === 'wifi' || t === 'ethernet') return { mode: 'wifi', label: 'Wi-Fi activo' };
      if (t === 'cellular') {
        const eff = conn.effectiveType ? ` (${String(conn.effectiveType).toUpperCase()})` : '';
        return { mode: 'cellular', label: `Datos móviles${eff}` };
      }
      if (t === 'none') return { mode: 'offline', label: 'Sin conexión' };
    }
    return { mode: 'wifi', label: 'En línea' };
  }

  function updateNetworkBadges() {
    const net = getNetworkStatus();
    document.querySelectorAll('[data-hm-net-badge]').forEach((el) => {
      el.textContent = net.label;
      el.classList.remove('cellular', 'offline');
      if (net.mode === 'cellular') el.classList.add('cellular');
      else if (net.mode === 'offline') el.classList.add('offline');
    });
  }

  // =========================================================================
  // 2. CÁMARA NATIVA EN GALERÍA DE PROPIEDADES Y ALTA DE NUEVA PROPIEDAD
  // =========================================================================
  function forwardFilesToInput(targetInput, fileList) {
    if (!targetInput || !fileList || !fileList.length) return false;
    try {
      const dt = new DataTransfer();
      // Preservar archivos previos si es #npPhotos (alta manual)
      if (targetInput.id === 'npPhotos' && targetInput.files && targetInput.files.length) {
        Array.from(targetInput.files).forEach((f) => dt.items.add(f));
      }
      Array.from(fileList).forEach((f) => dt.items.add(f));
      targetInput.files = dt.files;
      targetInput.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    } catch (_) {
      return false;
    }
  }

  function injectMobileCameraControls() {
    // A. Botón "📸 Tomar foto" junto a "Subir fotos a esta propiedad"
    const uploadBtn = document.getElementById('btnManualPhotoUpload');
    const manualInput = document.getElementById('manualPhotoInput');
    if (uploadBtn && manualInput && !document.getElementById('btnMobileCameraCapture')) {
      const camInput = document.createElement('input');
      camInput.id = 'manualCameraInput';
      camInput.type = 'file';
      camInput.accept = 'image/*';
      camInput.setAttribute('capture', 'environment');
      camInput.className = 'hidden';

      const camBtn = document.createElement('button');
      camBtn.id = 'btnMobileCameraCapture';
      camBtn.type = 'button';
      camBtn.setAttribute('aria-label', 'Tomar foto con la cámara');
      camBtn.innerHTML = '<span>📸</span><span>Tomar foto</span>';

      uploadBtn.insertAdjacentElement('afterend', camBtn);
      camBtn.insertAdjacentElement('afterend', camInput);

      camBtn.addEventListener('click', () => {
        camInput.value = '';
        camInput.click();
      });

      camInput.addEventListener('change', () => {
        if (!camInput.files || !camInput.files.length) return;
        forwardFilesToInput(manualInput, camInput.files);
      });
    }

    // B. Botón "📸 Sacar foto" en el modal de Nueva Propiedad
    const npPhotos = document.getElementById('npPhotos');
    if (npPhotos && !document.getElementById('btnNewPropMobileCamera')) {
      const npCamInput = document.createElement('input');
      npCamInput.id = 'npCameraInput';
      npCamInput.type = 'file';
      npCamInput.accept = 'image/*';
      npCamInput.setAttribute('capture', 'environment');
      npCamInput.className = 'hidden';

      const npCamBtn = document.createElement('button');
      npCamBtn.id = 'btnNewPropMobileCamera';
      npCamBtn.type = 'button';
      npCamBtn.className = 'mt-2 w-full';
      npCamBtn.innerHTML = '<span>📸</span><span>Sacar foto con cámara</span>';

      npPhotos.insertAdjacentElement('afterend', npCamBtn);
      npCamBtn.insertAdjacentElement('afterend', npCamInput);

      npCamBtn.addEventListener('click', () => {
        npCamInput.value = '';
        npCamInput.click();
      });

      npCamInput.addEventListener('change', () => {
        if (!npCamInput.files || !npCamInput.files.length) return;
        forwardFilesToInput(npPhotos, npCamInput.files);
      });
    }
  }

  // =========================================================================
  // 3. TARJETA DE ALMACENAMIENTO ANDROID Y ACCESOS TÁCTILES A BACKUP .ZIP
  // =========================================================================
  function injectAndroidStorageCard() {
    const secArchivos = document.getElementById('sectionArchivos');
    if (!secArchivos || document.getElementById('hadronAndroidStorageCard')) return;

    const card = document.createElement('div');
    card.id = 'hadronAndroidStorageCard';
    card.innerHTML = `
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <div class="flex items-center gap-2 min-w-0">
          <span class="text-base" aria-hidden="true">📱</span>
          <div class="min-w-0">
            <div class="text-xs font-bold text-white">Almacenamiento Local Móvil</div>
            <div class="text-[11px] text-[#98989d]">Base SQLite + fotos guardadas en espacio privado seguro</div>
          </div>
        </div>
        <span class="hm-net-badge" data-hm-net-badge="1">En línea</span>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <button id="btnMobileQuickBackupExport" type="button" class="cu-btn-primary py-2.5 px-3 text-xs font-semibold min-h-[44px]">
          📤 Exportar .ZIP
        </button>
        <button id="btnMobileQuickBackupRestore" type="button" class="cu-btn-secondary py-2.5 px-3 text-xs font-semibold min-h-[44px]">
          📥 Restaurar .ZIP
        </button>
      </div>
    `;

    secArchivos.insertBefore(card, secArchivos.firstChild);

    card.querySelector('#btnMobileQuickBackupExport').addEventListener('click', () => {
      if (typeof window.HadronExportBackupZip === 'function') {
        window.HadronExportBackupZip();
      } else {
        document.getElementById('btnMigDownloadZip')?.click();
      }
    });

    card.querySelector('#btnMobileQuickBackupRestore').addEventListener('click', () => {
      if (typeof window.HadronOpenFullRestoreWarn === 'function') {
        window.HadronOpenFullRestoreWarn();
      } else {
        document.getElementById('btnMigUploadZip')?.click();
      }
    });

    updateNetworkBadges();
  }

  // =========================================================================
  // 4. LAZY-LOADING ESTRICTO EN TODAS LAS IMÁGENES DE MÓVIL
  // =========================================================================
  function enforceLazyImages(rootNode) {
    if (!isMobileViewport() || !rootNode || !rootNode.querySelectorAll) return;
    rootNode.querySelectorAll('img').forEach((img) => {
      if (img.getAttribute('loading') !== 'lazy') img.setAttribute('loading', 'lazy');
      if (img.getAttribute('decoding') !== 'async') img.setAttribute('decoding', 'async');
    });
  }

  function wireLazyImageObservers() {
    const containers = ['photoGrid', 'propertyList', 'clientsCardList', 'inquiriesCardList'];
    containers.forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      enforceLazyImages(el);
      if (typeof MutationObserver !== 'undefined') {
        new MutationObserver(() => enforceLazyImages(el)).observe(el, { childList: true, subtree: true });
      }
    });
  }

  function initAndroidNative() {
    injectMobileCameraControls();
    injectAndroidStorageCard();
    wireLazyImageObservers();

    window.addEventListener('online', updateNetworkBadges);
    window.addEventListener('offline', updateNetworkBadges);
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (conn && typeof conn.addEventListener === 'function') {
      conn.addEventListener('change', updateNetworkBadges);
    }

    document.addEventListener('hadron:viewport-change', () => {
      if (isMobileViewport()) {
        wireLazyImageObservers();
        updateNetworkBadges();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAndroidNative);
  } else {
    initAndroidNative();
  }

  window.HadronAndroidNative = {
    getNetworkStatus,
    updateNetworkBadges,
    enforceLazyImages
  };
})();
