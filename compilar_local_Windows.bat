@echo off
chcp 65001 >nul
echo ======================================================
echo   HADRON v1.0.1 - Compilacion Local Windows (Tauri 2)
echo ======================================================
cd /d "%~dp0src-tauri"
cargo tauri build --bundles nsis
if errorlevel 1 (
  echo [ERROR] Fallo la compilacion. Verificá tener Rust y Visual Studio Build Tools instalados.
  pause
  exit /b 1
)
echo.
echo [OK] Compilacion finalizada:
echo  - Instalador NSIS (desinstalacion limpia): src-tauri\target\release\bundle\nsis\
echo  - Ejecutable portable: src-tauri\target\release\hadron.exe
pause
