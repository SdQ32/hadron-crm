# HADRON CRM — Gestor Inmobiliario Local-First Multiplataforma

[![Licencia: GPL v3](https://img.shields.io/badge/Licencia-GPLv3-blue.svg)](https://www.gnu.org/licenses/gpl-3.0)
[![Stack: Tauri 2 + Rust + SQLite](https://img.shields.io/badge/Stack-Tauri%202.0%20%7C%20Rust%20%7C%20SQLite%20WAL-orange.svg)](#arquitectura-técnica)
[![Plataformas](https://img.shields.io/badge/Plataformas-Windows%20%7C%20Android%20%7C%20macOS%20%7C%20Linux-success.svg)](#compilación-y-releases)

**HADRON** es un CRM inmobiliario **100% local (*local-first*)**, gratuito y de código abierto diseñado para corredores y estudios inmobiliarios. Funciona sin servidores externos obligatorios en **Windows**, **Android**, **macOS** y **Linux**, almacenando toda la cartera en **SQLite (modo WAL)** con respaldos portables `.ZIP` verificados criptográficamente con **SHA-256**.

---

## Características principales

- **Perfiles Múltiples Cifrados (`HENC1`):** selector de perfiles independientes con base SQLite, fotos, notas y sesiones separadas, bloqueo rápido (`Ctrl+L`) y restauración directa desde backups `.zip` preservando el nombre del perfil original.
- **Cartera Local, Mapa SIG, Galería + Documentos PDF:** propiedades, factores técnicos, Mapa SIG interactivo, galería organizada en carpetas con carga y **visor interno de documentos PDF** (escrituras, mensuras, autorizaciones), Ficha Comercial PDF A4 y exportaciones Excel ejecutivas.
- **Búsqueda Instantánea con SQLite FTS5 (`Ctrl+K`):** motor de texto completo por perfil con ranking `bm25`, búsqueda sin tildes, triggers automáticos y accesos rápidos a modales flotantes.
- **CRM, Agenda, Notas y Asistente `API I.A.`:** clientes A/B/C con roles múltiples, consultas, Agenda Semanal, Notas Markdown `[[...]]` con salto directo a fichas, análisis estratégico conciso en 2–3 oraciones y progreso en vivo con aviso de fallback.
- **Capturador Web Multi-Portal:** cola multi-URL con botón de limpieza, extracción genérica escalable (`__NEXT_DATA__`, JSON-LD, breadcrumbs y galerías hasta 40 fotos HD) y ventana de captura aislada.
- **CRMs Externos y Facebook Marketplace HUD:** ventana aislada con sesión persistente, pestañas respaldadas en memoria Rust (inmunes a cambios de dominio/recargas, cierre instantáneo con clic central), `Apagar CRM Externo` y HUD de 5 pasos para Marketplace.
- **100% Privado y Local-First:** vos elegís dónde viven tus datos (`GestionInmobiliaria_Datos`), con backups `.ZIP` + `SHA-256` y sincronización LAN Wi-Fi / P2P.

## Arquitectura técnica

```mermaid
flowchart TB
    UI["Frontend Modular Vanilla (src-web)<br/>HTML5 · CSS Cupertino · JS (core / ui / features)"]
    Bridge["Puente IPC + API I.A. (api_bridge.js)<br/>Validado contra docs/ROUTE_AND_FIELD_REGISTRY.md"]
    Rust["Núcleo Nativo Rust (Tauri 2.0)<br/>6 módulos commands/ · web_scraper · external_crm · profiles"]
    DB[("SQLite WAL + FTS5<br/>Cartera, CRM y Búsqueda")]
    Media[("Carpeta Local por Propiedad<br/>Fotos HD + Documentos PDF")]
    Backup[("Backups .ZIP Portables<br/>SHA-256 · Cifrado HENC1")]

    UI --> Bridge
    Bridge -->|77 comandos IPC| Rust
    Rust --> DB
    Rust --> Media
    Rust --> Backup
```

- **Núcleo nativo:** Rust + Tauri 2.0 + SQLite WAL + FTS5 (`src-tauri/src/`, 77 comandos IPC organizados en 6 módulos).
- **Interfaz modular:** HTML5 + CSS3 + JavaScript Vanilla (`src-web/js/core/`, `ui/`, `features/`).
- **Documentación técnica:**
  - [Registro de rutas, comandos IPC y campos](docs/ROUTE_AND_FIELD_REGISTRY.md)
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
# 1. Validar los 6 anillos de auditoría (sintaxis, SemVer, IPC/DOM, backups, higiene y paridad de rutas/campos)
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
