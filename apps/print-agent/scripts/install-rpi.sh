#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Intercom Print Agent — Raspberry Pi / Debian Installer for Dymo LabelWriter 4XL
# ==============================================================================
# Usage:
#   sudo PRINT_AGENT_HUB_URL="https://intercom.votre-domaine.fr" \
#        PRINT_AGENT_TOKEN="pa_xxxxxxxx" \
#        bash install-rpi.sh
# ==============================================================================

HUB_URL="${PRINT_AGENT_HUB_URL:-}"
AGENT_TOKEN="${PRINT_AGENT_TOKEN:-}"
PRINTER_NAME="${PRINT_AGENT_CUPS_PRINTER:-DYMO_LabelWriter_4XL}"
INSTALL_DIR="/opt/intercom-print-agent"

if [[ -z "$HUB_URL" || -z "$AGENT_TOKEN" ]]; then
  echo "Erreur: définissez PRINT_AGENT_HUB_URL et PRINT_AGENT_TOKEN avant de lancer ce script."
  exit 1
fi

echo "==> 1/5 Installation de CUPS et du pilote officiel Dymo (printer-driver-dymo)..."
apt-get update -y
apt-get install -y cups printer-driver-dymo curl ca-certificates

systemctl enable --now cups

echo "==> 2/5 Détection de la Dymo LabelWriter 4XL en USB..."
USB_URI=$(lpinfo -v | awk '/usb:\/\/DYMO/ {print $2; exit}' || true)

if [[ -n "$USB_URI" ]]; then
  echo "    Imprimante détectée : $USB_URI"
  PPD_PATH=$(lpinfo -m | awk '/lw4xl\.ppd/ {print $1; exit}' || true)
  if [[ -n "$PPD_PATH" ]]; then
    lpadmin -p "$PRINTER_NAME" -E -v "$USB_URI" -m "$PPD_PATH" -o media=w288h432
  else
    lpadmin -p "$PRINTER_NAME" -E -v "$USB_URI" -o media=w288h432
  fi
  cupsenable "$PRINTER_NAME"
  cupsaccept "$PRINTER_NAME"
  lpoptions -d "$PRINTER_NAME" -o media=w288h432 -o fit-to-page
  echo "    Imprimante CUPS configurée : $PRINTER_NAME (format 10x15 / w288h432)"
else
  echo "    ATTENTION: Aucune Dymo USB détectée pour le moment. Branchez la Dymo 4XL puis exécutez :"
  echo "    lpinfo -v && lpadmin -p $PRINTER_NAME -E -v <URI> -m <lw4xl.ppd>"
fi

echo "==> 3/5 Vérification de Node.js 20+..."
if ! command -v node >/dev/null 2>&1; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

echo "==> 4/5 Configuration de l'environnement dans $INSTALL_DIR..."
mkdir -p "$INSTALL_DIR"
cat > "$INSTALL_DIR/.env" <<EOF
PRINT_AGENT_HUB_URL=$HUB_URL
PRINT_AGENT_TOKEN=$AGENT_TOKEN
PRINT_AGENT_CUPS_PRINTER=$PRINTER_NAME
PRINT_AGENT_DRY_RUN=false
PRINT_AGENT_MEDIA=w288h432
EOF
chmod 600 "$INSTALL_DIR/.env"

echo "==> 5/5 Création du service systemd intercom-print-agent..."
cat > /etc/systemd/system/intercom-print-agent.service <<EOF
[Unit]
Description=Intercom Dymo 4XL Print Agent
After=network-online.target cups.service
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=$INSTALL_DIR
EnvironmentFile=$INSTALL_DIR/.env
ExecStart=/usr/bin/node $INSTALL_DIR/dist/index.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
echo ""
echo "Installation prête !"
echo "Copiez le build de apps/print-agent (dist/ + node_modules/) dans $INSTALL_DIR puis lancez :"
echo "  sudo systemctl enable --now intercom-print-agent"
echo "  sudo journalctl -u intercom-print-agent -f"
