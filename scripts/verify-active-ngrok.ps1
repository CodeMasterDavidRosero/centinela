param(
    [string]$InspectorUrl = "http://127.0.0.1:4040",
    [string]$AdminToken = $env:CENTINELA_ADMIN_TOKEN
)

$ErrorActionPreference = "Stop"
$tunnels = Invoke-RestMethod -Uri "$($InspectorUrl.TrimEnd('/'))/api/tunnels" -UseBasicParsing
$httpsTunnel = @($tunnels.tunnels | Where-Object { $_.public_url -like 'https://*' } | Select-Object -First 1)
if ($httpsTunnel.Count -eq 0) { throw "No hay un túnel HTTPS activo en $InspectorUrl." }

$publicUrl = $httpsTunnel[0].public_url
Write-Host "Túnel HTTPS detectado: $publicUrl" -ForegroundColor Cyan
& "$PSScriptRoot\verify-remote-endpoint.ps1" -PublicUrl $publicUrl -AdminToken $AdminToken
