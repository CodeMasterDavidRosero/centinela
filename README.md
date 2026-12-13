# ⚡ CENTINELA — Suite de Administración de Cibercafé, Control de Sesión y Seguridad en Red

**Centinela** es una plataforma completa **Host + CLI + Consola General Web + Agente Cliente Windows (`.exe` con privilegios elevados)** diseñada para administrar múltiples PCs de una red local o con el agente instalado:

- **Visualmente no invasivo**: Corre en segundo plano sin ventana ni icono en bandeja, mostrando únicamente **mensajes emergentes tipo Toast** que no roban el foco de juegos ni aplicaciones.
- **Bloqueo de Sesión estilo Cibercafé / Kiosco**: Pantalla de bloqueo Full-Screen multi-monitor, bloqueo de `Alt+Tab`, `Win`, `Alt+F4` y Administrador de Tareas, silenciamiento de audio y desbloqueo remoto o por PIN SHA-256 (`1984` por defecto).
- **Capturas de Pantalla en Memoria**: Bajo demanda desde el CLI o la Consola Web y **automáticamente como evidencia** ante cualquier infracción.
- **Control de Acceso a Compras y Contenido Adulto (3 Capas)**:
  1. Bloqueo por archivo `hosts` de Windows (`C:\Windows\System32\drivers\etc\hosts`) + `ipconfig /flushdns`.
  2. Inspector activo cada 500 ms de títulos de ventanas (`win32gui`) y procesos (`psutil`) para detectar pasarelas de pago, tiendas (Robux, Steam, PSE, Wompi, MercadoPago, BetPlay) y sitios para adultos.
  3. Cierre automático de la pestaña/ventana infractora en modo estricto, aviso Toast al usuario y reporte instantáneo con captura de evidencia a la Consola General.

---

## Estructura del Monorepo

```text
centinela/
├── packages/shared/       # Contratos TypeScript de eventos WebSocket y DTOs
├── apps/server/           # Servidor Host en NestJS + Socket.io + UDP LAN Discovery (puerto 3000)
├── apps/cli/              # Consola CLI interactiva (`centinela`) con modo `watch` en tiempo real
├── apps/dashboard/        # Consola General Web (Angular 18 Standalone + Panel instantáneo index.html)
├── apps/client-agent/     # Demonio Cliente en Python compilable a `centinela-agent.exe` con UAC Admin
└── scripts/               # Scripts `build-client.bat` (PyInstaller) e `install-client.bat`
```

---

## 1. Levantar el Servidor Host y la Consola General

En el PC Administrador:

```bash
cd apps/server
npm install
npm run start
```

Para abrir la **Consola General Web**:
- Abre `apps/dashboard/index.html` directamente en el navegador o ejecuta `npm start` dentro de `apps/dashboard`.

---

## 2. Usar el CLI `centinela`

```bash
cd apps/cli
npm install

# Ver tabla de estaciones conectadas
npx ts-node src/index.ts list

# Iniciar sesión cronometrada de 60 minutos en un PC
npx ts-node src/index.ts session start PC-GAMER01 --time 60

# Sumar 30 minutos a una sesión activa
npx ts-node src/index.ts session add PC-GAMER01 --time 30

# Enviar mensaje Toast no invasivo
npx ts-node src/index.ts toast ALL "Cerramos en 15 minutos, guarda tus partidas" --type warn

# Solicitar captura de pantalla inmediata
npx ts-node src/index.ts screenshot PC-GAMER01

# Activar/desactivar políticas de compras y contenido adulto en caliente
npx ts-node src/index.ts policy ALL --adult on --purchases on --strict on

# Abrir el Monitor en Vivo de Infracciones en la terminal
npx ts-node src/index.ts watch
```

---

## 3. Compilar e Instalar el Ejecutable `.exe` con Todos los Privilegios en los Clientes

En Windows (requiere Python 3.11+):

1. Ejecuta `scripts\build-client.bat`. Esto instalará las dependencias y empaquetará `apps\client-agent\dist\centinela-agent.exe` incrustando `centinela.manifest` (`requireAdministrator`).
2. En cada PC cliente que quieras controlar, ejecuta como Administrador:
   ```cmd
   scripts\install-client.bat http://IP_DEL_PC_HOST:3000
   ```
   *(Incluso sin indicar la IP, el agente autodescubre el Host en la misma red LAN mediante paquetes UDP Broadcast en el puerto `41234`).*

---

## 3.1 Base segura para las primeras tres mejoras

Se inició la implementación de las tareas A, B y C con una primera capa de seguridad. Esta iteración no activa funciones sensibles por defecto:

- **Cámara:** requiere `CENTINELA_CAMERA_ENABLED=true`, confirmación local visible antes de cada sesión, seis capturas fijas cada 10 segundos, cancelación local y sin guardar/transmitir imágenes.
- **Chats:** se añadieron registros de integraciones oficiales y revocación para `DISCORD`, `WHATSAPP` y `TELEGRAM`. No se implementa scraping de ventanas, teclado, portapapeles ni mensajes privados por defecto.
- **Red remota:** agentes y administradores requieren tokens configurables; `CENTINELA_AGENT_TOKENS` y `CENTINELA_ADMIN_TOKENS` permiten mantener una lista durante la rotación. Para VPN se debe usar `CENTINELA_SERVER_URL` con `https://` y configurar `CENTINELA_TLS_CERT_FILE`, `CENTINELA_TLS_KEY_FILE` y `CENTINELA_REQUIRE_TLS=true`. El descubrimiento UDP permanece limitado a la LAN.

Variables mínimas recomendadas:

```text
CENTINELA_AGENT_TOKEN=<token-del-agente>
# Opcional: JSON de tokens por estación para rotación/aislamiento por dispositivo
CENTINELA_AGENT_DEVICE_TOKENS={"PC-01":"<token-pc-01>"}
# Alternativa recomendada: registros con vencimiento ISO-8601
CENTINELA_AGENT_TOKEN_RECORDS=[{"token":"<token-pc-01>","stationId":"PC-01","expiresAt":"2026-12-01T00:00:00Z"}]
CENTINELA_ADMIN_TOKEN=<token-del-administrador>
# Opcional: tokens administrativos con vencimiento y actor asociado
CENTINELA_ADMIN_TOKEN_RECORDS=[{"token":"<token-admin>","actor":"admin-01","role":"ADMIN","expiresAt":"2026-12-01T00:00:00Z"}]
CENTINELA_SERVER_URL=https://<direccion-vpn>:3000
CENTINELA_REQUIRE_TLS=true
CENTINELA_TLS_CERT_FILE=<ruta-al-certificado>
CENTINELA_TLS_KEY_FILE=<ruta-a-la-clave>
CENTINELA_LOCATION_ENABLED=false
CENTINELA_CHAT_DATA_KEY=<32-bytes-en-hex-o-base64>
# Clasificación ambiental opcional en el cliente; sin modelo devuelve INDETERMINADO
CENTINELA_CAMERA_MODEL=<ruta-a-modelo-onnx-aprobado>
CENTINELA_CAMERA_MODEL_SHA256=<sha256-del-modelo-onnx>
CENTINELA_CAMERA_LABELS=AULA,EXTERIOR,INTERIOR_NO_CLASIFICADO
CENTINELA_CAMERA_MIN_CONFIDENCE=0.70
# OAuth oficial (configura solo el proveedor que vaya a usarse)
CENTINELA_DISCORD_OAUTH_AUTH_URL=<url-de-autorizacion>
CENTINELA_DISCORD_OAUTH_TOKEN_URL=<url-de-token>
CENTINELA_DISCORD_OAUTH_CLIENT_ID=<client-id>
CENTINELA_DISCORD_OAUTH_CLIENT_SECRET=<client-secret>
CENTINELA_DISCORD_OAUTH_REDIRECT_URI=<redirect-uri-https>
# Opcional: rutas aisladas para datos y capturas
CENTINELA_DATA_DIR=<ruta-de-datos>
CENTINELA_UPLOADS_DIR=<ruta-de-capturas>
```

### Prueba remota con ngrok

Ngrok puede terminar TLS delante de Centinela. En ese caso no se debe publicar el puerto administrativo sin autenticación:

```text
CENTINELA_SERVER_URL=https://<dominio-controlado>.ngrok-free.app
CENTINELA_PUBLIC_URL=https://<dominio-controlado>.ngrok-free.app
CENTINELA_TLS_TERMINATED_UPSTREAM=true
CENTINELA_REQUIRE_TLS=true
CENTINELA_ADMIN_TOKEN=<token-administrativo>
CENTINELA_AGENT_TOKEN=<token-del-agente>
CENTINELA_CHAT_DATA_KEY=<32-bytes-en-hex-o-base64>
```

Inicia el túnel con autenticación/restricción de origen en la configuración de ngrok. En cada cliente, define `CENTINELA_AGENT_TOKEN` en la consola de Administrador y ejecuta:

```cmd
scripts\install-client.bat https://<dominio-controlado>.ngrok-free.app
```

No guardes el `authtoken` de ngrok, credenciales Basic Auth ni tokens de Centinela en el repositorio o en el README.

### Prueba rápida de seguridad

Con el servidor levantado y `CENTINELA_ADMIN_TOKEN` definido en la sesión actual:

```powershell
.\scripts\security-smoke-test.ps1 -BaseUrl http://127.0.0.1:3000
```

Para probar cifrado de mensajes y roles:

```powershell
.\scripts\security-smoke-test.ps1 `
  -BaseUrl http://127.0.0.1:3000 `
  -TestEncryptedMessages
```

Para validar los estados de pérdida de red y reconexión del agente:

```powershell
python .\scripts\client-resilience-test.py
python .\scripts\local-classifier-test.py
```

Antes de producción, valida la configuración sin mostrar secretos:

```powershell
.\scripts\production-config-check.ps1 -ServerUrl https://<dominio> -Ngrok
```

La prueba verifica rechazo sin token, bloqueo de scopes privados, ciclo de integración crear/revocar/borrar, revocación de estación, solicitud/cancelación de cámara y borrado de ubicación.

Para validar un endpoint Ngrok ya publicado:

```powershell
.\scripts\verify-remote-endpoint.ps1 -PublicUrl https://<dominio-controlado>.ngrok-free.app
```

Si el túnel está activo en la misma máquina, la URL se detecta automáticamente:

```powershell
.\scripts\verify-active-ngrok.ps1
```

Cuando exista una VPN real, valida que el agente esté visible y reconectado:

```powershell
.\scripts\verify-vpn-agent.ps1 `
  -ServerUrl https://<direccion-vpn>:3000 `
  -StationId PC-01
```

El verificador exige HTTPS, una dirección privada/VPN o DNS controlado, estado `ONLINE/CONNECTED` y un `lastSeen` reciente. No marca la aceptación hasta ejecutarse contra una VPN real.

También puedes iniciar el túnel desde el proyecto con:

```powershell
.\scripts\start-ngrok-tunnel.ps1 -Port 3000
```

El servidor ya incluye el flujo OAuth genérico de autorización e intercambio de código para un proveedor oficial configurado, con estado de un solo uso, expiración de 10 minutos, cifrado de tokens y revocación. Todavía deben configurarse y aprobarse las credenciales y scopes reales de cada proveedor. También se añadieron diagnóstico de conexión, validación de configuración al iniciar, límites básicos de acceso, tokens con caducidad, revocación por estación, cifrado de mensajes y roles administrativos.

El dashboard muestra las integraciones autorizadas con su proveedor, scopes, destinos, retención y estado de conexión. Desde la consola se puede iniciar OAuth, revocar una integración y borrar sus datos almacenados. También muestra el resumen de agentes visibles, conexiones activas, reconexiones y estaciones que usan transporte TLS/VPN. El callback OAuth regresa al dashboard configurado en `CENTINELA_*_OAUTH_REDIRECT_URI` y completa el intercambio sin mostrar tokens al navegador.

Pendientes de cierre externo:

- Conectar credenciales y revisión de permisos de cada proveedor OAuth/bot/webhook.
- Proporcionar un modelo ONNX local aprobado y sus etiquetas para activar la clasificación; sin modelo, el adaptador devuelve `INDETERMINADO`.
- Configurar y probar la red VPN real (WireGuard, Tailscale o Headscale) con certificados válidos.

## 4. Prompt de mejoras futuras

> **Objetivo:** diseñar una siguiente versión de Centinela con funciones de periféricos, colaboración y conectividad remota, respetando la privacidad, el consentimiento y la seguridad de la red.
>
> ### A. Cámara con consentimiento y privacidad
>
> Implementar una función opcional de verificación ambiental únicamente con autorización explícita del tutor autorizado y con aviso visible en el PC cliente. No se requiere video continuo: la función debe tomar una secuencia limitada de **6 capturas fijas, una cada 10 segundos**, sin audio, para estimar si el entorno parece un aula, un espacio exterior o un escenario indeterminado. La cámara debe mostrar siempre los indicadores de privacidad exigidos por Windows y por el hardware; no se debe intentar apagar, ocultar ni evadir la luz piloto, el indicador del sistema o cualquier aviso de uso.
>
> Requisitos:
>
> - [x] Solicitar permiso antes de cada sesión de cámara.
> - [x] Mostrar claramente qué equipo está usando la cámara y durante cuánto tiempo.
> - [x] Mostrar una notificación visible indicando que se iniciará una verificación ambiental.
> - [x] Capturar exactamente 6 imágenes, separadas por 10 segundos, y detenerse automáticamente.
> - [x] No activar micrófono, grabación de video continua ni captura silenciosa al iniciar Windows.
> - [x] Permitir cancelar la secuencia localmente en cualquier momento.
> - [x] Procesar, cuando sea posible, la clasificación en el cliente y devolver solo resultado, confianza y evidencia autorizada.
> - [x] Usar categorías prudentes: `AULA`, `EXTERIOR`, `INTERIOR_NO_CLASIFICADO` o `INDETERMINADO`; no afirmar una ubicación exacta ni aplicar sanciones automáticas por una predicción.
> - [x] No guardar ni transmitir imágenes sin una acción explícita, registrada y autorizada.
> - [x] Cifrar la transmisión, limitar la retención y eliminar automáticamente las imágenes al vencer el plazo.
> - [x] Registrar quién inició, detuvo o visualizó la verificación.
>
> ### B. Texto de chats mediante integraciones autorizadas
>
> No leer ventanas, teclados, portapapeles ni chats privados mediante scraping o captura oculta. Implementar únicamente integraciones oficiales y autorizadas para servicios como Discord, WhatsApp o Telegram, respetando sus APIs, permisos y condiciones de uso.
>
> Requisitos:
>
> - [x] Usar OAuth, bots, webhooks o exportaciones iniciadas por el propietario de la cuenta.
> - [x] Limitar el acceso a servidores, grupos o canales autorizados.
> - [x] Mostrar el alcance exacto del permiso antes de conectarlo.
> - [x] No capturar mensajes privados por defecto.
> - [x] No almacenar credenciales, cookies ni tokens en texto plano.
> - [x] Cifrar los mensajes almacenados y definir caducidad automática.
> - [x] Permitir revocar la integración y borrar los datos recopilados.
> - [x] Añadir auditoría, filtros de datos sensibles y control de roles.
>
> ### C. Conexión desde redes públicas
>
> Permitir que los agentes se conecten desde otra red mediante una red privada segura. La primera opción recomendada es una VPN gestionada con WireGuard, Tailscale, Headscale o una solución equivalente. No exponer directamente el puerto 3000 a Internet sin autenticación, cifrado y control de acceso.
>
> Requisitos:
>
> - [x] Usar HTTPS/WSS con certificados válidos.
> - [x] Autenticar administradores y agentes individualmente.
> - [x] Usar tokens rotatorios o certificados por dispositivo.
> - [x] Aplicar listas de equipos autorizados y revocación inmediata.
> - [x] Mantener el descubrimiento UDP únicamente para la LAN local.
> - [x] Permitir configurar `CENTINELA_SERVER_URL` con una dirección VPN.
> - [x] Añadir reconexión, diagnóstico de red y estado de conexión visible.
> - [x] Aplicar límites de velocidad, logs y alertas de acceso sospechoso.
>
> Si se evalúa ngrok u otro túnel, debe utilizarse únicamente con HTTPS, autenticación, restricciones de origen, dominio controlado, límites de acceso y sin publicar una API administrativa sin protección.
>
> ### D. Ubicación mediante Windows Location
>
> Usar la API oficial de ubicación de Windows como fuente principal. No intentar obtener coordenadas de forma oculta ni evadir los permisos del sistema. El agente debe solicitar autorización, indicar que la ubicación está activa y enviar la precisión disponible junto con cada lectura.
>
> Datos mínimos:
>
> ```json
> {
>   "latitude": 4.711,
>   "longitude": -74.072,
>   "accuracyMeters": 50,
>   "source": "WINDOWS_LOCATION",
>   "timestamp": "..."
> }
> ```
>
> Requisitos:
>
> - [x] Solicitar y comprobar el permiso de ubicación de Windows.
> - [x] Permitir activar o desactivar la función desde el cliente.
> - [x] Enviar ubicación bajo demanda o con intervalo configurable, no de forma continua por defecto.
> - [x] Mostrar en el dashboard la hora, fuente y precisión de la última lectura.
> - [x] Indicar claramente cuando la ubicación sea aproximada, no disponible o de baja precisión.
> - [x] Cifrar el transporte y limitar la retención de coordenadas.
> - [x] Registrar auditoría de accesos y permitir borrar el historial.
> - [x] No usar una coordenada aislada para afirmar que una persona está exactamente en un aula ni para aplicar sanciones automáticas.
>
> ### Criterios de aceptación
>
> 1. [x] Ninguna función de cámara o mensajería se activa sin consentimiento verificable.
> 2. [x] No se evaden indicadores de privacidad del sistema o del hardware.
> 3. [x] No se leen chats privados mediante scraping de ventanas, teclado o portapapeles.
> 4. [x] Cada acción sensible tiene permisos, auditoría y revocación.
> 5. [ ] Un agente conectado por VPN aparece en el dashboard y conserva reconexión segura.
> 6. [x] Las pruebas cubren permisos denegados, pérdida de red, revocación, expiración de tokens y eliminación de datos.

**Estado:** las primeras iteraciones de A, B, C y D están implementadas con permisos, privacidad, autenticación, auditoría y eliminación controlada. El adaptador de clasificación local ya está implementado y falla de forma segura sin un modelo aprobado. El punto que sigue sin marcar requiere validar un agente real sobre una VPN gestionada.
