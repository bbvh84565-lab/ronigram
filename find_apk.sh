#!/data/data/com.termux/files/usr/bin/bash
echo "🔍 Ищем APK на устройстве..."
FOUND=$(find /storage/emulated/0 ~ -iname "*.apk" 2>/dev/null | grep -iE "ronigram|app-debug" | head -n 1)
if [ -z "$FOUND" ]; then
  FOUND=$(find /storage/emulated/0/Download ~ -iname "*.apk" 2>/dev/null | head -n 1)
fi
if [ -z "$FOUND" ]; then
  echo "❌ APK не найден. Собери его в AndroidIDE (Build → Build APK)."
  echo "Файл обычно лежит здесь:"
  echo "  /storage/emulated/0/AndroidIDEProjects/Ronigram/app/build/outputs/apk/debug/app-debug.apk"
  exit 1
fi
echo "✅ Найден: $FOUND"
cp "$FOUND" ~/ronigram/public/Ronigram.apk
echo "📦 Скопирован в ~/ronigram/public/Ronigram.apk"
ls -la ~/ronigram/public/Ronigram.apk
cd ~/ronigram
pkill -9 -f node || true
nohup node index.js > server.log 2>&1 &
sleep 2
curl -s http://localhost:3000/api/apk-status
echo ""
