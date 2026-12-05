# ==============================================================================
# Intercom Print Agent — Lancement natif Windows pour Dymo LabelWriter 4XL (USB)
# ==============================================================================
# Usage dans PowerShell (depuis le dossier racine d'intercom) :
#   .\apps\print-agent\scripts\start-windows.ps1 `
#     -HubUrl "http://localhost:4000" `
#     -Token "pa_..." `
#     -PrinterName "DYMO LabelWriter 4XL"
# ==============================================================================

param(
  [string]$HubUrl = "http://localhost:4000",
  [Parameter(Mandatory = $true)]
  [string]$Token,
  [string]$PrinterName = "DYMO LabelWriter 4XL"
)

$env:PRINT_AGENT_HUB_URL = $HubUrl
$env:PRINT_AGENT_TOKEN = $Token
$env:PRINT_AGENT_CUPS_PRINTER = $PrinterName
$env:PRINT_AGENT_DRY_RUN = "false"

Write-Host "==> Demarrage du Print Agent Intercom (Windows -> $PrinterName)..." -ForegroundColor Cyan
pnpm --filter @intercom/print-agent start
