param(
    [Parameter(Mandatory = $true)]
    [string]$PublicUrl,
    [string]$AdminToken = $env:CENTINELA_ADMIN_TOKEN
)

$ErrorActionPreference = "Stop"
$PublicUrl = $PublicUrl.TrimEnd('/')
$uri = [Uri]$PublicUrl
if ($uri.Scheme -ne "https") { throw "El endpoint remoto debe usar https://" }
if ([string]::IsNullOrWhiteSpace($AdminToken)) { throw "Define CENTINELA_ADMIN_TOKEN o usa -AdminToken." }

Write-Host "[1/3] Verificando que el endpoint público rechaza acceso sin token..."
$unauthorizedStatus = 0
try {
    Invoke-WebRequest -Uri "$PublicUrl/api/state" -UseBasicParsing -ErrorAction Stop | Out-Null
} catch {
    $unauthorizedStatus = [int]$_.Exception.Response.StatusCode.value__
}
if ($unauthorizedStatus -ne 401) { throw "El endpoint remoto no devolvió 401 sin token: $unauthorizedStatus" }

Write-Host "[2/3] Verificando acceso administrativo autenticado..."
$response = Invoke-WebRequest -Uri "$PublicUrl/api/state" -Headers @{ "x-centinela-admin-token" = $AdminToken } -UseBasicParsing
if ($response.StatusCode -ne 200) { throw "El endpoint autenticado devolvió HTTP $($response.StatusCode)." }
$state = $response.Content | ConvertFrom-Json
if ($null -eq $state.stations -or $null -eq $state.policy) { throw "La respuesta remota no parece ser el estado de Centinela." }

Write-Host "[3/3] Verificando configuración local de Ngrok..."
ngrok config check | Out-Host
Write-Host "REMOTE_ENDPOINT_SECURITY_OK" -ForegroundColor Green
