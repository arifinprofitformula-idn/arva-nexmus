#!/usr/bin/env bash
# ==============================================================================
# Arva Nexmus — Setup Authenticated SOCKS5 TCP+UDP Relay (GOST v3) di VPS Ubuntu
# Mendukung Web (TCP) + Panggilan Suara 2-Arah WebRTC (UDP) 100% lewat IP VPS
# tanpa membocorkan IP lokal pengguna.
# ==============================================================================
set -euo pipefail

PROXY_PORT="${PROXY_PORT:-10808}"
PROXY_USER="${PROXY_USER:-arva}"
PROXY_PASS="${PROXY_PASS:-$(openssl rand -hex 10)}"
GOST_VERSION="3.0.0"

echo "=== Arva Nexmus — Setup SOCKS5 TCP+UDP Relay (GOST v${GOST_VERSION}) ==="

ARCH="$(uname -m)"
case "$ARCH" in
  x86_64)  GOST_ARCH="amd64" ;;
  aarch64) GOST_ARCH="arm64" ;;
  *) echo "[ERROR] Arsitektur tidak didukung: $ARCH"; exit 1 ;;
esac

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "[1/3] Mengunduh GOST v${GOST_VERSION} (${GOST_ARCH})..."
curl -fsSL "https://github.com/go-gost/gost/releases/download/v${GOST_VERSION}/gost_${GOST_VERSION}_linux_${GOST_ARCH}.tar.gz" -o "$TMP_DIR/gost.tar.gz"
tar -xzf "$TMP_DIR/gost.tar.gz" -C "$TMP_DIR"
sudo install -m 0755 "$TMP_DIR/gost" /usr/local/bin/gost

echo "[2/3] Membuat systemd service arva-udp-proxy (port ${PROXY_PORT} TCP+UDP)..."
sudo tee /etc/systemd/system/arva-udp-proxy.service >/dev/null <<EOF
[Unit]
Description=Arva Nexmus Authenticated SOCKS5 TCP+UDP Relay (GOST)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=/usr/local/bin/gost -L "socks5://${PROXY_USER}:${PROXY_PASS}@:${PROXY_PORT}?udp=true"
Restart=always
RestartSec=3
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now arva-udp-proxy

if command -v ufw >/dev/null 2>&1 && sudo ufw status | grep -q "Status: active"; then
  sudo ufw allow "${PROXY_PORT}/tcp" >/dev/null || true
  sudo ufw allow "${PROXY_PORT}/udp" >/dev/null || true
fi

echo "[3/3] Verifikasi status service..."
sudo systemctl --no-pager status arva-udp-proxy | head -n 12

PUBLIC_IP="$(curl -4 -fsS https://api.ipify.org || echo 'IP_VPS_ANDA')"

echo ""
echo "=================================================================="
echo "  ARVA NEXMUS SOCKS5 TCP+UDP RELAY AKTIF!"
echo "=================================================================="
echo "  Alamat Server : ${PUBLIC_IP}"
echo "  Port Relay    : ${PROXY_PORT} (TCP & UDP)"
echo "  Username      : ${PROXY_USER}"
echo "  Password      : ${PROXY_PASS}"
echo "=================================================================="
echo "  PENTING: Pastikan Firewall VPS (mis. Tencent Cloud Firewall)"
echo "  mengizinkan port ${PROXY_PORT} untuk protokol TCP dan UDP!"
echo "=================================================================="
