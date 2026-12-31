#!/data/data/com.termux/files/usr/bin/bash
APK="$HOME/ronigram/public/Ronigram.apk"
DOWN="/storage/emulated/0/Download/Ronigram.apk"
if [ ! -f "$APK" ]; then
  echo "❌ APK не найден: $APK"
  echo "Сначала собери APK."
  exit 1
fi
cp -f "$APK" "$DOWN" 2>/dev/null
echo "📤 Открываем меню «Поделиться» для Ronigram.apk..."
termux-share -a send -t "Ronigram.apk" -c "Приложение Ronigram — мессенджер" "$DOWN" || \
am start -a android.intent.action.SEND -t "application/vnd.android.package-archive" -d "file://$DOWN" --grant-read-uri-permission
