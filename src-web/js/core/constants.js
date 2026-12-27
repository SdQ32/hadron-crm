/**
 * @fileoverview Constantes globales y contratos de tipos (JSDoc) del frontend de HADRON CRM.
 *
 * Centraliza todos los umbrales de diseño (z-index, geometría A4 del PDF compartido,
 * coordenadas base del Mapa SIG, límites de logs y ratios de ventas) para eliminar
 * "números mágicos" y permitir que cualquier colaborador entienda el modelo de datos.
 */

/**
 * @typedef {Object} PropertyPhoto
 * @property {string} file - Nombre del archivo guardado en `propiedades/<folder>/fotos/`.
 * @property {string} [name] - Alias legacy del nombre de archivo.
 * @property {string} [webUrl] - Ruta lógica de visualización.
 * @property {boolean} included - `true` si la foto está activa en galería; `false` si fue descartada.
 * @property {string} [reason] - Motivo de descarte automático o manual.
 * @property {string} [hash] - Hash perceptual (aHash) para deduplicación.
 * @property {string} [srcName] - Nombre original al importar (usado para salto rápido en updates).
 * @property {number} [srcSize] - Tamaño en bytes original.
 */

/**
 * @typedef {Object} Property
 * @property {string} id - Identificador interno único.
 * @property {string} code - Código comercial normalizado (ej. `RAIZ-0001`).
 * @property {string} folderName - Carpeta de fotos bajo `propiedades/`.
 * @property {string} address - Dirección física de calle y altura (separada del título de venta).
 * @property {string} [saleTitle] - Título comercial de publicación.
 * @property {string} [location] - Barrio, localidad y provincia.
 * @property {string} [propertyType] - Tipo de inmueble (Casa, Departamento, PH, Terreno, etc.).
 * @property {string} [operationType] - Operación (Venta, Alquiler, Temporario).
 * @property {number} [priceUsd] - Precio principal en dólares estadounidenses.
 * @property {number} [priceArs] - Precio alternativo en pesos argentinos.
 * @property {boolean} [aptCredit] - Indica si es apta crédito hipotecario.
 * @property {boolean} [acceptsSwap] - Indica si acepta permuta.
 * @property {number} [latitude] - Latitud WGS84 para Mapa SIG y PDF.
 * @property {number} [longitude] - Longitud WGS84 para Mapa SIG y PDF.
 * @property {string} [characteristics] - Especificaciones técnicas depuradas.
 * @property {string} [surfaces] - Superficies normalizadas (`m²`).
 * @property {string} [services] - Servicios detallados separados por ` · `.
 * @property {string} [description] - Descripción base importada y depurada.
 * @property {string} [postText] - Descripción comercial refinada con Gemini (prioritaria en PDF).
 * @property {PropertyPhoto[]} [photos] - Galería fotográfica de la propiedad.
 */

/**
 * @typedef {Object} SoldRecord
 * @property {string} id
 * @property {string} code
 * @property {string} address
 * @property {number} year
 * @property {number} listedAmount - Precio publicado original (USD).
 * @property {number} finalAmount - Precio de cierre real (USD).
 * @property {number} commissionPct - Porcentaje de honorarios.
 */

(function () {
  'use strict';

  const HADRON_CONSTANTS = Object.freeze({
    Z_INDEX: Object.freeze({
      STICKY_BAR: 30,
      TASKS_SHEET: 42,
      MODAL_BACKDROP: 10050,
      HELP_TOOLTIP: 10300,
      LOADING_OVERLAY: 10500
    }),
    PDF_A4: Object.freeze({
      WIDTH_MM: 210,
      HEIGHT_MM: 296,
      PADDING_Y_MM: 11,
      PADDING_X_MM: 12,
      HERO_HEIGHT_WITH_MAP_MM: 64,
      HERO_HEIGHT_NO_MAP_MM: 80,
      MAP_HEIGHT_MM: 34,
      MAX_P1_CHARS_WITH_MAP: 480,
      MAX_P1_CHARS_NO_MAP: 880,
      GALLERY_PER_PAGE: 6
    }),
    SIG_MAP: Object.freeze({
      DEFAULT_LAT: -32.94682,
      DEFAULT_LNG: -60.63932,
      ZOOM_PIN: 16,
      ZOOM_CITY: 13,
      DEFAULT_CITY: 'Rosario, Santa Fe, Argentina'
    }),
    LOGS: Object.freeze({
      DEFAULT_LIMIT: 200,
      LEVELS: Object.freeze(['ALL', 'ERROR', 'WARNING', 'INFO'])
    }),
    RATIO_THRESHOLDS: Object.freeze({
      AT_OR_ABOVE_LIST: 100,
      STRONG_NEGOTIATION: 90
    })
  });

  window.HADRON_CONSTANTS = HADRON_CONSTANTS;
})();
