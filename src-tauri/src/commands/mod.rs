//! Comandos Tauri IPC organizados por dominio (SPEC_01 v1.6.2).
//!
//! - [config]: configuración global, carpetas, logs, utilidades del sistema y optimización de almacenamiento.
//! - [properties]: estado del espacio de trabajo, propiedades, fotos, ingesta multi-portal y exportaciones Excel/PDF.
//! - [crm]: notificaciones nativas y notas Markdown interconectadas.
//! - [sync_backup]: backups integrales/selectivos, sincronización ZIP, LAN y P2P.
//! - [publishers]: capturador web, CRMs externos y asistente HUD de Facebook Marketplace.
//! - [profiles]: selector de perfiles, cifrado en reposo e historial de backups por perfil.

pub mod config;
pub mod crm;
pub mod profiles;
pub mod properties;
pub mod publishers;
pub mod sync_backup;

pub use properties::UploadedFilePayload;
