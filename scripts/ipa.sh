#!/bin/bash
# 做出 AltStore 能裝的安裝檔。在 Mac 上執行：bash scripts/ipa.sh
# 不需要 Team，AltStore 裝的時候會用你的 Apple ID 重新簽署
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:-$HOME/Desktop/Beep.ipa}"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT

echo "編譯中，大約幾分鐘"
if ! xcodebuild build -project ios/Beep.xcodeproj -scheme Beep -configuration Release -destination 'generic/platform=iOS' \
  -derivedDataPath "$tmp/build" CODE_SIGNING_ALLOWED=NO > "$tmp/log" 2>&1; then
  grep -E "error:" "$tmp/log" | sort -u || tail -20 "$tmp/log"; echo "沒有編成功"; exit 1
fi

mkdir "$tmp/Payload"
cp -R "$tmp/build/Build/Products/Release-iphoneos/Beep.app" "$tmp/Payload/"
app="$tmp/Payload/Beep.app"
# AltStore 是看簽章裡的權限才知道要開 App Groups，沒簽的話小工具會讀不到數字
for x in "$app"/PlugIns/*.appex "$app"; do codesign --force --sign - --entitlements ios/Beep.entitlements "$x"; done
for x in "$app"/PlugIns/*.appex "$app"; do
  codesign -d --entitlements - --xml "$x" 2>/dev/null | grep -q "group.com.gut2003817.beep" || { echo "$x 少了 App Groups"; exit 1; }
done
codesign --verify --deep "$app"
# AltStore 會拿 Info.plist 裡的名稱去跟 Apple 登記，只留英文和數字，全中文會變成空白而裝不起來。
# 手機上的名稱也叫 Beep，寫在 zh-Hant.lproj
for x in "$app"/PlugIns/*.appex "$app"; do
  name="$(/usr/libexec/PlistBuddy -c 'Print CFBundleDisplayName' "$x/Info.plist")"
  [[ "$name" =~ ^[A-Za-z0-9]+$ ]] || { echo "$x 的名稱「${name}」AltStore 會裝不起來"; exit 1; }
  shown="$(plutil -extract CFBundleDisplayName raw "$x/zh-Hant.lproj/InfoPlist.strings")"
  echo "登記名稱 ${name}，手機上顯示 ${shown}"; [ "$shown" = "Beep" ] || exit 1
done

rm -f "$tmp/Beep.ipa"; (cd "$tmp" && zip -qry Beep.ipa Payload)
mv -f "$tmp/Beep.ipa" "$out"
echo "做好了：$out"
