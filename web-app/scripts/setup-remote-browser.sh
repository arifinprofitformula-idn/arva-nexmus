#!/usr/bin/env bash
set -e

echo "=================================================="
echo "  ARVA NEXMUS — Setup Cloud Remote Browser (VPS)"
echo "=================================================="

sudo apt-get update -y
sudo apt-get install -y xvfb x11vnc openbox wget curl gnupg ca-certificates fonts-liberation

# Install Google Chrome Stable on amd64 (faster & cleaner than snap chromium on Ubuntu VPS)
ARCH=$(dpkg --print-architecture)
if [ "$ARCH" = "amd64" ]; then
  if ! command -v google-chrome >/dev/null 2>&1; then
    echo "Installing Google Chrome Stable (amd64)..."
    wget -q -O /tmp/google-chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
    sudo apt-get install -y /tmp/google-chrome.deb || (sudo apt-get -f install -y && sudo apt-get install -y /tmp/google-chrome.deb)
    rm -f /tmp/google-chrome.deb
  fi
else
  echo "Architecture $ARCH detected, installing chromium..."
  sudo apt-get install -y chromium-browser || sudo apt-get install -y chromium
fi

# Install Node dependencies (including ws)
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB_APP_DIR="$(dirname "$SCRIPT_DIR")"
cd "$WEB_APP_DIR"
npm install --omit=dev

echo ""
echo "Verifikasi komponen:"
command -v Xvfb && echo "  [OK] Xvfb"
command -v x11vnc && echo "  [OK] x11vnc"
command -v openbox && echo "  [OK] openbox"
(command -v google-chrome || command -v chromium-browser || command -v chromium) && echo "  [OK] Chrome / Chromium"

echo ""
echo "Selesai! Sekarang jalankan: pm2 restart arva-nexmus"
