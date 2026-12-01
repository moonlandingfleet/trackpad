# One-time setup: allow inbound TCP 3333 (trackpad server) from the local
# subnet only, on Private/Domain profiles. Self-elevates if not admin.
# Run:  powershell -ExecutionPolicy Bypass -File setup-firewall.ps1

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    Start-Process powershell -Verb RunAs -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`""
    exit
}

$ruleName = 'Trackpad server (TCP 3333)'
$existing = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
if ($existing) {
    Write-Host "[OK] Firewall rule '$ruleName' already present."
} else {
    New-NetFirewallRule -DisplayName $ruleName `
        -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3333 `
        -Profile Private,Domain -RemoteAddress LocalSubnet | Out-Null
    Write-Host "[OK] Added inbound rule: TCP 3333 from LocalSubnet (Private/Domain only)."
}

Write-Host "Phone setup: open http://<this-PC-IP>:3333 in the phone browser (same WiFi)."
