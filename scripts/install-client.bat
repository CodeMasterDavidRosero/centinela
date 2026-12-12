@echo off
REM ============================================================================
REM CENTINELA - Instalador con Todos los Privilegios en PC Cliente
REM Ejecutar como Administrador en cada PC del cibercafe / red local
REM ============================================================================
net session >nul 2>&1
if %errorLevel% neq 0 (
    echo [ERROR] Este instalador requiere ejecutarse como Administrador.
    pause
    exit /b 1
)

set INSTALL_DIR=C:\Program Files\Centinela
set SERVER_URL=%1
if "%SERVER_URL%"=="" (
    echo [ERROR] Debes indicar la URL del servidor, por ejemplo https://tu-subdominio.ngrok-free.app
    exit /b 1
)
if "%CENTINELA_AGENT_TOKEN%"=="" (
    echo [ERROR] Define CENTINELA_AGENT_TOKEN en esta consola antes de instalar.
    echo          El instalador no acepta tokens como argumento para no exponerlos en el historial.
    exit /b 1
)
echo %SERVER_URL% | findstr /b /i "http:// https://" >nul
if errorlevel 1 (
    echo [ERROR] SERVER_URL debe comenzar por http:// o https://
    exit /b 1
)

echo [1/4] Creando directorio seguro en "%INSTALL_DIR%"...
if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"

echo [2/4] Copiando ejecutable centinela-agent.exe...
copy /Y "%~dp0..\apps\client-agent\dist\centinela-agent.exe" "%INSTALL_DIR%\centinela-agent.exe"

echo [3/4] Configurando URL, token del agente y Firewall...
setx CENTINELA_SERVER_URL "%SERVER_URL%" /M
setx CENTINELA_AGENT_TOKEN "%CENTINELA_AGENT_TOKEN%" /M
netsh advfirewall firewall add rule name="Centinela Client Agent" dir=in action=allow program="%INSTALL_DIR%\centinela-agent.exe" enable=yes

echo [4/4] Registrando Tarea Programada con privilegios SYSTEM / HIGHEST...
schtasks /Create /TN "CentinelaSystemAgent" /TR "\"%INSTALL_DIR%\centinela-agent.exe\"" /SC ONLOGON /RL HIGHEST /F
schtasks /Run /TN "CentinelaSystemAgent"

echo [OK] Agente Centinela instalado y ejecutandose en segundo plano con todos los privilegios.
pause
