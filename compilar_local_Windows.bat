@echo off
setlocal
title Compilador Local HADRON v1.0.0 (Tauri 2.0 + Rust)
cd /d "%~dp0"

echo ====================================================================
echo   HADRON v1.0.0 — COMPILADOR LOCAL WINDOWS 11 (TAURI 2.0 + RUST)
echo ====================================================================
echo.

where cargo >nul 2>&1
if errorlevel 1 (
    echo ERROR: No se encontro Rust/Cargo instalado.
    echo Instalalo en 1 clic desde: https://rustup.rs/
    echo (Requiere Visual Studio Build Tools con carga de trabajo C++).
    pause
    exit /b 1
)

cargo tauri --version >nul 2>&1
if errorlevel 1 (
    echo [1/2] Instalando Tauri CLI v2...
    cargo install tauri-cli --version "^2" --locked
    if errorlevel 1 (
        echo ERROR: Fallo la instalacion de tauri-cli.
        pause
        exit /b 1
    )
)

echo [2/2] Compilando HADRON v1.0.0 para Windows...
cd /d "%~dp0src-tauri"
cargo tauri build
if errorlevel 1 (
    echo ERROR: La compilacion fallo. Revisa los mensajes arriba.
    pause
    exit /b 1
)

echo.
echo LISTO! Ejecutables generados en: src-tauri\target\release\
explorer "%~dp0src-tauri\target\release"
pause
exit /b 0
