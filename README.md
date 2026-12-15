# HADRON CRM — Gestor Inmobiliario Local-First Multiplataforma

[![Licencia: GPL v3](https://img.shields.io/badge/Licencia-GPLv3-blue.svg)](https://www.gnu.org/licenses/gpl-3.0)
[![Stack: Tauri 2 + Rust + SQLite](https://img.shields.io/badge/Stack-Tauri%202.0%20%7C%20Rust%20%7C%20SQLite%20WAL-orange.svg)](#arquitectura-técnica)
[![Plataformas](https://img.shields.io/badge/Plataformas-Windows%20%7C%20Android%20%7C%20macOS%20%7C%20Linux-success.svg)](#compilación-y-releases)

**HADRON** es un CRM inmobiliario **100% local (*local-first*)**, gratuito y de código abierto diseñado para corredores y estudios inmobiliarios. Funciona sin servidores externos obligatorios en **Windows**, **Android**, **macOS** y **Linux**, almacenando toda la cartera en **SQLite (modo WAL)** con respaldos portables `.ZIP` verificados criptográficamente con **SHA-256**.

---

## Características principales

- **Cartera Local, Mapa SIG y Ficha Completa:** propiedades, factores técnicos (*Apto Crédito*, *Apto Permuta*, cochera, estado, antigüedad, orientación, barrio/zona), Mapa SIG interactivo integrado, galería organizada físicamente en carpetas (`fotos/<categoría>/` y `fotos/descartadas/`), Ficha Compartida PDF A4 y exportaciones Excel ejecutivas.
- **Base de Datos y Modo Selección seguro:** tabla filtrable con selección por tramo (`Shift + Clic`), bloqueo de apertura de ficha durante selección por lote para evitar *missclicks*, y exportación instantánea a `.xlsx`.
- **Búsqueda Contextual y Geo-Espacial (`Ctrl+K`):** paleta global de comandos, búsqueda interpretativa BM25 con sinónimos y cálculo de distancia Haversine en kilómetros.
- **CRM y Agenda Semanal con Gráficos:** cartera de clientes A/B/C, consultas con cruces automáticos, Agenda Semanal interactiva con modal flotante, multiplicador de acciones y gráficos SVG de evolución semanal, historial de ventas y plantillas de *Speech*.
- **Notas Markdown Interconectadas:** editor con Live Preview línea por línea, pestañas múltiples, categorías con íconos, vínculos bidireccionales `[[...]]` con el CRM y corrector ortográfico offline ES/EN con diccionario personal.
- **Dual Viewport Desktop + Android (`v1.5.0` en desarrollo):** barra inferior fija (*Bottom Tab Bar*) y *Bottom Sheets* táctiles con gesto *swipe-down* en móvil (`< 1024px`) sin alterar la experiencia de escritorio (`>= 1024px`).
- **100% Privado y Local-First:** vos elegís dónde viven tus datos (`GestionInmobiliaria_Datos`), con backups completos `.ZIP` + `SHA-256`, recuperación selectiva y snapshots automáticos previos a restaurar o actualizar.

## Arquitectura técnica

- **Núcleo nativo:** Rust + Tauri 2.0 + SQLite WAL (`src-tauri/src/`, 40 comandos IPC).
- **Interfaz ligera:** HTML5 + CSS3 + JavaScript Vanilla modular (`src-web/`, cero bundler obligatorio).
- **Documentación técnica:**
  - [Arquitectura del sistema](docs/ARCHITECTURE.md)
  - [Esquema de datos y migraciones](docs/DATA_SCHEMA.md)
  - [Política de backups e integridad](docs/BACKUP_POLICY.md)
  - [Contratos IPC Frontend ↔ Rust](docs/IPC_CONTRACTS.md)
  - [Guía para agentes de IA y desarrolladores](AGENTS.md)
  - [Guía de contribución](CONTRIBUTING.md)
  - [Política de seguridad](SECURITY.md)
  - [Registro de cambios](CHANGELOG.md)

## Desarrollo local y auditoría

```bash
# 1. Validar los 5 anillos de auditoría (sintaxis, SemVer, IPC/DOM, backups e higiene)
python3 scripts/audit_hadron.py

# 2. Verificar compilación y tests unitarios de Rust
cd src-tauri && cargo check && cargo test --lib

# 3. Ejecutar en modo desarrollo (Desktop)
cargo tauri dev
```

## Compilación y Releases

- **Rama `nightly` (`v*-nightly.*`):** compila automáticamente **Windows (`.exe`) y Android (`.apk`)** en GitHub Actions como *Pre-release*, aislando sus datos en `GestionInmobiliaria_Datos_nightly`.
- **Rama `main` (`vX.Y.Z`):** compila **Windows, Android, macOS y Linux** y publica el release estable oficial.

### Aviso de Windows Defender SmartScreen (Instalador Windows)

Al ser un proyecto de código abierto (**GNU GPL v3.0**) cuyos instaladores se compilan automáticamente en GitHub Actions sin un certificado comercial pago de firma de código (*Code Signing*), Windows Defender SmartScreen puede mostrar *"Windows protegió su PC"* la primera vez. Para continuar, hacé clic en **Más información → Ejecutar de todas formas**.

## Licencia y Marca

- **Código fuente:** distribuido bajo licencia **GNU General Public License v3.0 (`GPL-3.0-only`)**. Podés usar, estudiar, compartir y crear forks respetando la licencia GPL-3.0 y manteniendo el código derivado libre bajo la misma licencia.
- **Marca:** el nombre **HADRON** permanece reservado a sus autores; los forks de terceros deben emplear un nombre distintivo propio.
