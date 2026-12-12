param(
    [int]$Port = 3000
)

$ErrorActionPreference = "Stop"
if (-not (Get-Command ngrok -ErrorAction SilentlyContinue)) { throw "ngrok no está instalado o no está en PATH." }
ngrok config check | Out-Host
Write-Host "Abriendo túnel HTTPS hacia localhost:$Port. Presiona Ctrl+C para detenerlo." -ForegroundColor Cyan
Write-Host "No compartas el authtoken; comparte solo la URL HTTPS pública cuando aparezca." -ForegroundColor Yellow
ngrok http $Port --inspect=false
