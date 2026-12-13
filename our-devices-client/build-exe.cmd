@echo off
setlocal
cd /d "%~dp0"

if not exist "venv\Scripts\pyinstaller.exe" (
    echo PyInstaller no esta instalado en venv. Instala requirements-build.txt.
    exit /b 1
)

venv\Scripts\pyinstaller.exe --noconfirm --clean --onefile --windowed --name OurDevices --add-data "assets;assets" --add-data "config.json;." main.py
if errorlevel 1 exit /b 1

copy /y "config.json" "dist\config.json" >nul
echo Ejecutable generado en "%~dp0dist\OurDevices.exe"