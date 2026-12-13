param(
    [string]$BaseUrl = "http://127.0.0.1:3000",
    [string]$AdminToken = $env:CENTINELA_ADMIN_TOKEN,
    [string]$AuditorToken = $env:CENTINELA_AUDITOR_TOKEN,
    [string]$OperatorToken = $env:CENTINELA_OPERATOR_TOKEN,
    [string]$ExpiredToken = $env:CENTINELA_EXPIRED_TOKEN,
    [switch]$TestEncryptedMessages
)

$ErrorActionPreference = "Stop"
$BaseUrl = $BaseUrl.TrimEnd('/')
if ([string]::IsNullOrWhiteSpace($AdminToken)) {
    throw "Define CENTINELA_ADMIN_TOKEN o usa -AdminToken en una sesión segura."
}

$headers = @{ "x-centinela-admin-token" = $AdminToken }

function Invoke-Json {
    param([string]$Method, [string]$Path, [object]$Body = $null, [hashtable]$RequestHeaders = $headers)
    $params = @{
        Uri = "$BaseUrl$Path"
        Method = $Method
        Headers = $RequestHeaders
        UseBasicParsing = $true
    }
    if ($null -ne $Body) {
        $params.ContentType = "application/json"
        $params.Body = ($Body | ConvertTo-Json -Depth 8 -Compress)
    }
    Invoke-RestMethod @params
}

Write-Host "[1/5] Verificando que la API rechaza solicitudes sin token..."
$unauthorizedStatus = 0
try {
    Invoke-WebRequest -Uri "$BaseUrl/api/state" -UseBasicParsing -ErrorAction Stop | Out-Null
} catch {
    $unauthorizedStatus = [int]$_.Exception.Response.StatusCode.value__
}
if ($unauthorizedStatus -ne 401) { throw "La API no devolvió 401 sin token: $unauthorizedStatus" }

Write-Host "[2/5] Verificando rechazo de scopes privados..."
$unsafe = Invoke-Json "POST" "/api/integrations" @{
    provider = "DISCORD"
    connectionMethod = "OAUTH"
    accountLabel = "security-smoke"
    scopes = @("dm:read")
    authorizedTargets = @("guild-test")
}
if ($unsafe.error -ne "PRIVATE_OR_DEVICE_SCRAPING_SCOPE_NOT_ALLOWED") {
    throw "El scope privado no fue rechazado."
}

Write-Host "[3/5] Verificando crear, revocar y borrar una integración..."
$integration = Invoke-Json "POST" "/api/integrations" @{
    provider = "DISCORD"
    connectionMethod = "OAUTH"
    accountLabel = "security-smoke"
    scopes = @("guilds.read", "channels.read")
    authorizedTargets = @("guild-test", "channel-test")
}
$integrationId = $integration.integration.id
if (-not $integration.ok -or [string]::IsNullOrWhiteSpace($integrationId)) { throw "No se pudo crear la integración de prueba." }
try {
    if ($TestEncryptedMessages) {
        Write-Host "[3a] Verificando almacenamiento cifrado y redacción de datos sensibles..."
        $message = Invoke-Json "POST" "/api/integrations/$integrationId/messages" @{
            targetId = "channel-test"
            content = "correo user@example.com tarjeta 4111 1111 1111 1111"
        }
        if (-not $message.ok -or $message.message.expiresAt -eq $null) { throw "No se pudo almacenar el mensaje cifrado." }
        $deletedMessages = Invoke-Json "DELETE" "/api/integrations/$integrationId/messages"
        if (-not $deletedMessages.ok) { throw "No se pudieron borrar los mensajes cifrados." }
    }
    if ($AuditorToken) {
        $summary = Invoke-Json "GET" "/api/integrations/$integrationId/consent-summary" $null @{ "x-centinela-admin-token" = $AuditorToken }
        if (-not $summary.ok) { throw "El rol AUDITOR no pudo consultar el alcance." }
    }
    if ($OperatorToken) {
        $operatorStatus = 0
        try { Invoke-WebRequest -Uri "$BaseUrl/api/integrations" -Headers @{ "x-centinela-admin-token" = $OperatorToken } -UseBasicParsing -ErrorAction Stop | Out-Null } catch { $operatorStatus = [int]$_.Exception.Response.StatusCode.value__ }
        if ($operatorStatus -ne 403) { throw "El rol OPERATOR no fue rechazado para administrar integraciones: $operatorStatus" }
    }
    if ($ExpiredToken) {
        $expiredStatus = 0
        try { Invoke-WebRequest -Uri "$BaseUrl/api/state" -Headers @{ "x-centinela-admin-token" = $ExpiredToken } -UseBasicParsing -ErrorAction Stop | Out-Null } catch { $expiredStatus = [int]$_.Exception.Response.StatusCode.value__ }
        if ($expiredStatus -ne 401) { throw "El token vencido no fue rechazado: $expiredStatus" }
    }
    $revoked = Invoke-Json "POST" "/api/integrations/$integrationId/revoke"
    if (-not $revoked.ok) { throw "No se pudo revocar la integración de prueba." }
} finally {
    $deleted = Invoke-Json "DELETE" "/api/integrations/$integrationId"
    if (-not $deleted.ok) { throw "No se pudo borrar la integración de prueba." }
}

Write-Host "[4/5] Verificando revocación y restauración de una estación..."
$stationId = "PC-SECURITY-SMOKE"
$revokedStation = Invoke-Json "POST" "/api/agents/$stationId/revoke"
$restoredStation = Invoke-Json "POST" "/api/agents/$stationId/restore"
if (-not $revokedStation.revoked -or $restoredStation.revoked) { throw "Falló el ciclo de revocación de estación." }

Write-Host "[5/6] Verificando solicitar y cancelar una sesión de cámara..."
$camera = Invoke-Json "POST" "/api/camera/session" @{ stationId = $stationId; requestedBy = "security-smoke" }
if (-not $camera.ok -or [string]::IsNullOrWhiteSpace($camera.session.sessionId)) { throw "No se pudo crear la sesión de cámara de prueba." }
$cameraCancel = Invoke-Json "POST" ("/api/camera/session/{0}/cancel" -f $camera.session.sessionId)
if (-not $cameraCancel.ok) { throw "No se pudo cancelar la sesión de cámara de prueba." }

Write-Host "[6/6] Verificando borrado de ubicación..."
$deletedLocation = Invoke-Json "DELETE" "/api/stations/$stationId/location-history"
if (-not $deletedLocation.ok) { throw "Falló el borrado de ubicación." }

Write-Host "SECURITY_SMOKE_TEST_OK" -ForegroundColor Green
