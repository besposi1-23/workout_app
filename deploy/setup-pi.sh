#!/usr/bin/env bash
# Native (no-Docker) setup for Raspberry Pi + Tailscale HTTPS.
# Run from the repository root on your Raspberry Pi:
#   bash deploy/setup-pi.sh
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_USER="${SUDO_USER:-$USER}"
NODE_BIN="$(command -v node || true)"

if [ -z "$NODE_BIN" ]; then
  echo "Node.js is not installed. Install Node 20/22 first:"
  echo "  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -"
  echo "  sudo apt-get install -y nodejs build-essential python3"
  exit 1
fi

echo "==> Installing dependencies & building PWA in $APP_DIR"
cd "$APP_DIR"
npm install
npm run build

echo "==> Installing systemd service (lift-log.service)"
sudo tee /etc/systemd/system/lift-log.service >/dev/null <<EOF
[Unit]
Description=Lift Log Workout App (Node + SQLite)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$APP_USER
WorkingDirectory=$APP_DIR
Environment=NODE_ENV=production
Environment=PORT=3000
Environment=DB_PATH=$APP_DIR/data/liftlog.db
ExecStart=$NODE_BIN $APP_DIR/server/index.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now lift-log.service

if command -v tailscale >/dev/null 2>&1; then
  echo "==> Exposing on Tailscale HTTPS (port 443 -> localhost:3000)"
  sudo tailscale serve --bg 3000
  echo ""
  echo "Done! Check your private HTTPS URL with: tailscale serve status"
else
  echo "Tailscale CLI not found. Install Tailscale, then run: sudo tailscale serve --bg 3000"
fi
