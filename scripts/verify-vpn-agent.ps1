param(
    [Parameter(Mandatory = $true)]
    [string]$ServerUrl,
    [Parameter(Mandatory = $true)]
    [string]$StationId,
    [string]$AdminToken = $env:CENTINELA_ADMIN_TOKEN,
    [int]$MaxLastSeenSeconds = 90,
    [switch]$AllowLoopbackHttp
)

$ErrorActionPreference = "Stop"
$ServerUrl = $ServerUrl.TrimEnd('/')
if ([string]::IsNullOrWhiteSpace($AdminToken)) { throw "Define CENTINELA_ADMIN_TOKEN o usa -AdminToken." }

try { $uri = [Uri]$ServerUrl } catch { throw "SERVER_URL_INVALID" }
if ([string]::IsNullOrWhiteSpace($uri.Host)) { throw "SERVER_URL_INVALID" }
if ($uri.Scheme -ne 'https' -and -not ($AllowLoopbackHttp -and $uri.Scheme -eq 'http' -and $uri.Host -in @('127.0.0.1', 'localhost', '::1'))) {
    throw "VPN_REQUIRES_HTTPS"
}

function Test-PrivateOrVpnAddress {
    param([string]$HostName)
    $ip = $null
    if (-not [System.Net.IPAddress]::TryParse($HostName, [ref]$ip)) {
        return $true
    }
    if ($ip.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetworkV6) {
        return $ip.IsIPv6LinkLocal -or $ip.IsIPv6SiteLocal -or $ip.GetAddressBytes()[0] -band 0xFE -eq 0xFC
    }
    $bytes = $ip.GetAddressBytes()
    return ($bytes[0] -eq 10) -or
        ($bytes[0] -eq 172 -and $bytes[1] -ge 16 -and $bytes[1] -le 31) -or
        ($bytes[0] -eq 192 -and $bytes[1] -eq 168) -or
        ($bytes[0] -eq 100 -and $bytes[1] -ge 64 -and $bytes[1] -le 127) -or
        ($bytes[0] -eq 127)
}

if (-not (Test-PrivateOrVpnAddress $uri.Host) -and $uri.Host -notmatch '\.local$') {
    throw "VPN_ENDPOINT_MUST_BE_PRIVATE_OR_CONTROLLED_DNS"
}

$headers = @{ 'x-centinela-admin-token' = $AdminToken }
$state = Invoke-RestMethod -Uri "$ServerUrl/api/state" -Headers $headers -Method Get
$station = @($state.stations) | Where-Object { $_.stationId -eq $StationId } | Select-Object -First 1
if ($null -eq $station) { throw "VPN_AGENT_NOT_VISIBLE" }
if ($station.status -ne 'ONLINE' -or $station.connectionState -ne 'CONNECTED') {
    throw ("VPN_AGENT_NOT_CONNECTED: status={0}, connectionState={1}" -f $station.status, $station.connectionState)
}

$lastSeen = [DateTimeOffset]::Parse($station.lastSeen)
$ageSeconds = ([DateTimeOffset]::UtcNow - $lastSeen.ToUniversalTime()).TotalSeconds
if ($ageSeconds -gt $MaxLastSeenSeconds) { throw "VPN_AGENT_LAST_SEEN_TOO_OLD" }

Write-Host ("VPN_AGENT_OK station={0} state={1} lastSeenAgeSeconds={2:N0}" -f $station.stationId, $station.connectionState, $ageSeconds) -ForegroundColor Green
