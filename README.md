# HADRON CRM — Gestor Inmobiliario Local-First Multiplataforma (v1.4.0-nightly.1)

**HADRON** es un CRM inmobiliario 100% local (*local-first*), gratuito y de código abierto diseñado para corredores y estudios inmobiliarios. Funciona sin servidores externos obligatorios en **Windows**, **macOS**, **Linux** y **Android**, guardando toda tu cartera en SQLite local (modo WAL) con respaldos portables `.ZIP` verificados con SHA-256.

## Características principales (v1.4.0-nightly.1)
- **Cartera Local, Mapa SIG y Ficha Completa:** propiedades, factores técnicos (*Apto Crédito*, estado, antigüedad, orientación, barrio/zona), Mapa SIG interactivo integrado en *Datos*, galería de fotos, PDF Compartido A4 (Ley 13.154), PDF de Exposición y exportaciones Excel ejecutivas.
- **Búsqueda Contextual y Geo-Espacial (`Ctrl+K`):** paleta global de comandos y búsqueda inteligente BM25 + cálculo de distancia Haversine en kilómetros (ej. *"casa a 5 kilómetros de Tiro Suizo"* o *"depto cerca de Pichincha"*).
- **Notas Markdown Interconectadas:** editor con Live Preview línea por línea, pestañas múltiples estilo navegador, categorías con íconos personalizables, vínculos bidireccionales `[[...]]` con el CRM, creación rápida sin salir de la nota y corrector ortográfico offline ES/EN con diccionario personal.
- **CRM y Calendario Continuo 70/30:** cartera de clientes A/B/C, consultas con badges por canal de ingreso, agenda semanal editable (Lunes a Domingo), tareas/eventos recurrentes y multidia en carriles continuos, y aviso diario único de *Próximos 7 días*.
- **100% Privado y Local-First:** elegís dónde guardar tus datos locales y creás, restaurás o recuperás selectivamente respaldos `.ZIP` con integridad SHA-256.
- **Arquitectura Nativa:** núcleo en **Tauri 2.0 + Rust + SQLite WAL** con interfaz ligera en HTML/CSS/JS Vanilla, temas personalizables y soporte táctil para Android.

## Licencia y Marca
- **Código fuente:** distribuido bajo licencia **GNU GPL v3.0 (`GPL-3.0-only`)**. Podés usar, estudiar, compartir y crear forks respetando la licencia GPL-3.0 y manteniendo el código derivado abierto bajo la misma licencia.
- **Marca comercial:** el nombre **HADRON** permanece reservado a sus autores; los forks de terceros deben usar un nombre distintivo propio.


### Aviso de Windows Defender SmartScreen (Instalador Windows)
Al tratarse de un proyecto de código abierto (GNU GPL v3.0) cuyos instaladores se compilan automáticamente en GitHub Actions sin un certificado pago de firma de código (*Code Signing*), Windows Defender SmartScreen puede mostrar la advertencia *"Windows protegió su PC"* la primera vez que se ejecuta el instalador. Para instalarlo, hacé clic en **Más información → Ejecutar de todas formas**. Para eliminar el aviso de forma permanente para todos los usuarios, se puede integrar firma digital gratuita para proyectos open-source mediante [SignPath.io](https://signpath.io/) o **Azure Trusted Signing** en el workflow de GitHub Actions.
