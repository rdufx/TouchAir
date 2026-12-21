#!/usr/bin/env bash
set -euo pipefail

# TouchAir Android APK Derleme Betiği (Capacitor 7 + Otomatik İmza Doğrulama)
# Kullanım:
#   bash scripts/build-apk.sh            -> İmzalı Debug APK (release/TouchAir-debug.apk)
#   bash scripts/build-apk.sh --release  -> İmzalı Release APK (release/TouchAir-release.apk)
#   bash scripts/build-apk.sh --clean    -> android/ klasörünü sıfırdan oluşturup Debug APK üretir

BUILD_TYPE="debug"
CLEAN_ANDROID=0

for arg in "$@"; do
  case "$arg" in
    --release) BUILD_TYPE="release" ;;
    --clean) CLEAN_ANDROID=1 ;;
  esac
done

echo "==> [1/7] Ortam kontrolleri yapılıyor..."
command -v node >/dev/null 2>&1 || { echo "HATA: Node.js kurulu değil (Node 20 veya 22 gerekir)."; exit 1; }
command -v npm >/dev/null 2>&1 || { echo "HATA: npm kurulu değil."; exit 1; }
command -v java >/dev/null 2>&1 || { echo "HATA: Java (JDK 21) kurulu değil."; exit 1; }

NODE_MAJOR=$(node -p "parseInt(process.versions.node.split('.')[0], 10)")
if [[ "${NODE_MAJOR}" -lt 20 ]]; then
  echo "HATA: Node.js 20+ gerekli (mevcut: $(node -v))."
  exit 1
fi

if [[ -n "${ANDROID_HOME:-}" && -z "${ANDROID_SDK_ROOT:-}" ]]; then
  export ANDROID_SDK_ROOT="${ANDROID_HOME}"
elif [[ -z "${ANDROID_HOME:-}" && -n "${ANDROID_SDK_ROOT:-}" ]]; then
  export ANDROID_HOME="${ANDROID_SDK_ROOT}"
elif [[ -z "${ANDROID_HOME:-}" && -z "${ANDROID_SDK_ROOT:-}" ]]; then
  if [[ -d "/usr/local/lib/android/sdk" ]]; then
    export ANDROID_HOME="/usr/local/lib/android/sdk"
    export ANDROID_SDK_ROOT="/usr/local/lib/android/sdk"
  elif [[ -d "${HOME}/Android/Sdk" ]]; then
    export ANDROID_HOME="${HOME}/Android/Sdk"
    export ANDROID_SDK_ROOT="${HOME}/Android/Sdk"
  elif [[ -d "${HOME}/Library/Android/sdk" ]]; then
    export ANDROID_HOME="${HOME}/Library/Android/sdk"
    export ANDROID_SDK_ROOT="${HOME}/Library/Android/sdk"
  else
    echo "UYARI: ANDROID_HOME tanımlı değil. Android SDK kurulu değilse Gradle derlemesi başarısız olabilir."
  fi
fi

echo "==> [2/7] Bağımlılıklar kuruluyor..."
npm install --no-audit --no-fund

echo "==> [3/7] Web arayüzü ve yerel MediaPipe WASM dosyaları derleniyor (dist/)..."
npm run build

echo "==> [4/7] Capacitor Android projesi hazırlanıyor..."
if [[ "${CLEAN_ANDROID}" -eq 1 && -d "android" ]]; then
  rm -rf android
fi
if [[ ! -d "android" ]]; then
  npx cap add android
fi
npx cap sync android

echo "==> [5/7] Kamera, Erişilebilirlik servisi ve imza yapılandırması uygulanıyor..."
node scripts/configure-android.mjs

echo "==> [6/7] Gradle ile Android APK derleniyor (${BUILD_TYPE})..."
pushd android >/dev/null
chmod +x gradlew
if [[ "${BUILD_TYPE}" == "release" ]]; then
  ./gradlew assembleRelease --no-daemon
else
  ./gradlew assembleDebug --no-daemon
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

echo "==> [7/7] APK imzası doğrulanıyor..."
SDK_ROOT="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
APKSIGNER=""
if [[ -n "${SDK_ROOT}" && -d "${SDK_ROOT}/build-tools" ]]; then
  APKSIGNER=$(find "${SDK_ROOT}/build-tools" -name "apksigner" -type f 2>/dev/null | sort -V | tail -n 1 || true)
fi

if [[ -n "${APKSIGNER}" && -x "${APKSIGNER}" ]]; then
  "${APKSIGNER}" verify --print-certs "${OUT_APK}"
  echo "İmza doğrulaması geçti."
else
  echo "Bilgi: apksigner bulunamadı, Gradle debug imza yapılandırması kullanıldı."
fi

echo ""
echo "BAŞARILI! Kurulabilir APK hazır: ${OUT_APK}"
