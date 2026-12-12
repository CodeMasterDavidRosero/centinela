@echo off
REM ============================================================================
REM CENTINELA - Compilador Automatizado del Ejecutable Cliente (.exe con UAC)
REM Produce: apps/client-agent/dist/centinela-agent.exe con privilegios elevados
REM ============================================================================
cd /d "%~dp0..\apps\client-agent"

echo [1/3] Instalando dependencias de Python para el Agente Centinela...
python -m pip install --upgrade pip
python -m pip install -r requirements.txt

echo [2/3] Compilando centinela-agent.exe con PyInstaller y Manifiesto UAC (requireAdministrator)...
python -m PyInstaller ^
  --noconsole ^
  --onefile ^
  --uac-admin ^
  --manifest "centinela.manifest" ^
  --name "centinela-agent" ^
  --hidden-import "win32api" ^
  --hidden-import "pycaw" ^
  --hidden-import "comtypes" ^
  --collect-submodules "winrt.windows.devices.geolocation" ^
  --hidden-import "engineio.async_drivers.threading" ^
  main.py

echo [3/3] Compilacion finalizada exitosamente!
echo Ejecutable generado en: apps\client-agent\dist\centinela-agent.exe
pause
