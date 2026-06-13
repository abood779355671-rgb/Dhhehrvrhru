#!/bin/bash
# ════════════════════════════════════════════
#  VidsSave - سكريبت التنصيب الكامل على VPS
#  شغّله بـ: bash install.sh
# ════════════════════════════════════════════
set -e

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  VidsSave Installer"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

# ── 1. تحديث النظام ──
echo "[1/6] تحديث النظام..."
apt-get update -qq && apt-get upgrade -y -qq

# ── 2. تثبيت Node.js 20 ──
echo "[2/6] تثبيت Node.js 20..."
if ! command -v node &> /dev/null; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi
echo "    Node: $(node -v)"

# ── 3. تثبيت yt-dlp ──
echo "[3/6] تثبيت yt-dlp..."
curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp
chmod a+rx /usr/local/bin/yt-dlp
echo "    yt-dlp: $(yt-dlp --version)"

# ── 4. تثبيت ffmpeg ──
echo "[4/6] تثبيت ffmpeg..."
apt-get install -y ffmpeg -qq
echo "    ffmpeg: OK"

# ── 5. تثبيت pm2 ──
echo "[5/6] تثبيت pm2..."
npm install -g pm2 -q

# ── 6. تثبيت dependencies وتشغيل الـ backend ──
echo "[6/6] تثبيت وتشغيل الـ backend..."
cd "$(dirname "$0")/backend"
npm install -q

pm2 delete vidssave-backend 2>/dev/null || true
pm2 start server.js --name vidssave-backend
pm2 save
pm2 startup | tail -1 | bash || true

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  ✅ التنصيب اكتمل!"
echo ""
echo "  Backend يعمل على: http://localhost:3001"
echo "  فحص الصحة: curl http://localhost:3001/health"
echo ""
echo "  الخطوة التالية:"
echo "  غيّر BACKEND_URL في index.html"
echo "  إلى: http://YOUR_VPS_IP:3001"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
