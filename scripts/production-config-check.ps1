param(
    [string]$ServerUrl = $env:CENTINELA_SERVER_URL,
    [string]$AdminToken = $env:CENTINELA_ADMIN_TOKEN,
    [string]$AgentToken = $env:CENTINELA_AGENT_TOKEN,
    [string]$ChatDataKey = $env:CENTINELA_CHAT_DATA_KEY,
    [switch]$Ngrok
)

$ErrorActionPreference = "Stop"
$errors = [System.Collections.Generic.List[string]]::new()

if ([string]::IsNullOrWhiteSpace($ServerUrl)) {
    $errors.Add("CENTINELA_SERVER_URL_MISSING")
} else {
    try {
        $uri = [Uri]$ServerUrl
        if ($uri.Scheme -notin @('http', 'https') -or [string]::IsNullOrWhiteSpace($uri.Host)) { $errors.Add("CENTINELA_SERVER_URL_INVALID") }
        if ($Ngrok -and $uri.Scheme -ne 'https') { $errors.Add("NGROK_REQUIRES_HTTPS") }
    } catch { $errors.Add("CENTINELA_SERVER_URL_INVALID") }
}

if ([string]::IsNullOrWhiteSpace($AdminToken) -or $AdminToken.Length -lt 16) { $errors.Add("ADMIN_TOKEN_TOO_SHORT_OR_MISSING") }
if ([string]::IsNullOrWhiteSpace($AgentToken) -or $AgentToken.Length -lt 16) { $errors.Add("AGENT_TOKEN_TOO_SHORT_OR_MISSING") }

$chatKeyValid = $false
if ($ChatDataKey -match '^[0-9a-fA-F]{64}$') { $chatKeyValid = $true }
if (-not $chatKeyValid) {
    try { $chatKeyValid = ([Convert]::FromBase64String($ChatDataKey).Length -eq 32) } catch { $chatKeyValid = $false }
}
if (-not $chatKeyValid) { $errors.Add("CHAT_DATA_KEY_MUST_BE_32_BYTES") }

if ($Ngrok) {
    if (-not (Get-Command ngrok -ErrorAction SilentlyContinue)) { $errors.Add("NGROK_NOT_INSTALLED") }
    else {
        ngrok config check *> $null
        if ($LASTEXITCODE -ne 0) { $errors.Add("NGROK_CONFIG_INVALID") }
    }
}

if ($errors.Count -gt 0) {
    $errors | ForEach-Object { Write-Error $_ }
    exit 1
}

Write-Host "PRODUCTION_CONFIG_OK" -ForegroundColor Green
