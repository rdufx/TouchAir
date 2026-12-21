#!/usr/bin/env bash
set -euo pipefail

# TouchAir Android APK Derleme Betiği
# Kullanım:
#   bash scripts/build-apk.sh            -> Debug APK üretir (release/TouchAir-debug.apk)
#   bash scripts/build-apk.sh --release  -> Release APK üretir (imzasız veya gradle imzalı)

BUILD_TYPE="debug"
if [[ "${1:-}" == "--release" ]]; then
  BUILD_TYPE="release"
fi

echo "==> [1/6] Ortam kontrolleri yapılıyor..."
command -v node >/dev/null 2>&1 || { echo "HATA: Node.js kurulu değil (Node 22+ gerekir)."; exit 1; }
command -v npm >/dev/null 2>&1 || { echo "HATA: npm kurulu değil."; exit 1; }
command -v java >/dev/null 2>&1 || { echo "HATA: Java (JDK 21) kurulu değil."; exit 1; }

if [[ -z "${ANDROID_HOME:-}" && -z "${ANDROID_SDK_ROOT:-}" ]]; then
  if [[ -d "${HOME}/Android/Sdk" ]]; then
    export ANDROID_HOME="${HOME}/Android/Sdk"
    export ANDROID_SDK_ROOT="${HOME}/Android/Sdk"
  elif [[ -d "${HOME}/Library/Android/sdk" ]]; then
    export ANDROID_HOME="${HOME}/Library/Android/sdk"
    export ANDROID_SDK_ROOT="${HOME}/Library/Android/sdk"
  else
    echo "UYARI: ANDROID_HOME / ANDROID_SDK_ROOT tanımlı değil. Android SDK kurulu değilse Gradle başarısız olabilir."
  fi
fi

echo "==> [2/6] Bağımlılıklar yükleniyor..."
npm install --no-audit --no-fund

CAP_VERSION=$(node -p "require('./package.json').dependencies['@capacitor/core'] || '^9.2.0'")
if ! node -e "require.resolve('@capacitor/android')" >/dev/null 2>&1; then
  echo "==> @capacitor/android (${CAP_VERSION}) yükleniyor..."
  npm install --no-save --no-audit --no-fund "@capacitor/android@${CAP_VERSION}"
fi

echo "==> [3/6] Web arayüzü derleniyor (dist/)..."
npm run build

echo "==> [4/6] Capacitor Android projesi hazırlanıyor..."
if [[ ! -d "android" ]]; then
  npx cap add android
fi
npx cap sync android

echo "==> [5/6] Android izinleri ve kamera WebView köprüsü uygulanıyor..."
node scripts/configure-android.mjs

echo "==> [6/6] Gradle ile APK derleniyor (${BUILD_TYPE})..."
pushd android >/dev/null
chmod +x gradlew
if [[ "${BUILD_TYPE}" == "release" ]]; then
  ./gradlew assembleRelease
else
  ./gradlew assembleDebug
fi
popd >/dev/null

mkdir -p release
if [[ "${BUILD_TYPE}" == "release" ]]; then
  SRC_APK=$(find android/app/build/outputs/apk/release -name "*.apk" | head -n 1 || true)
  OUT_APK="release/TouchAir-release.apk"
else
  SRC_APK="android/app/build/outputs/apk/debug/app-debug.apk"
  OUT_APK="release/TouchAir-debug.apk"
fi

if [[ -z "${SRC_APK}" || ! -f "${SRC_APK}" ]]; then
  echo "HATA: APK çıktısı bulunamadı."
  exit 1
fi

cp "${SRC_APK}" "${OUT_APK}"
echo ""
echo "BAŞARILI! APK hazır: ${OUT_APK}"
