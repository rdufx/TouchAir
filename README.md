# TouchAir — Tablet Touchpad & Çift Kamera El Takibi

Telefonunuzu tabletiniz için çoklu parmak destekli bir dokunmatik yüzeye (touchpad) ve hem telefon hem de kontrol edilen tablet kamerası üzerinden çalışan gerçek zamanlı el takibi kontrolcüsüne dönüştüren uygulama.

## Temel Özellikler

- **Çoklu Parmak Touchpad**: 1 parmak imleç hareketi/dokunma, 2 parmak kaydırma ve kıstırma (zoom), 3 ve 4 parmak dokunuş/kaydırma hareketleri, sürükle kilidi, titreşim geri bildirimi ve uzaktan klavye.
- **Gerçek Zamanlı Cihaz Eşleştirme**: WebSocket sunucusu üzerinden 6 haneli oda kodu veya QR kod ile düşük gecikmeli Telefon ↔ Tablet bağlantısı.
- **Çift Kamera El Takibi (MediaPipe 21 Nokta)**:
  - **Telefon Kamerası**: El hareketleriyle eşli tablete komut gönderme ve işaret parmağı ile hava imleci (Air Cursor).
  - **Kontrol Edilen Cihaz (Tablet) Kamerası**: Tabletin kendi kamerasından doğrudan el hareketi algılama ve bağımsız fonksiyon atama.
  - **Performans Modları**: Varsayılan Hızlı (320p · 20 FPS), Dengeli (480p · 24 FPS) ve Yüksek (640p · 30 FPS) + APK içine gömülü yerel MediaPipe WASM.
- **Ayarlar Üzerinden Tam Fonksiyon Atama**: Tüm çoklu parmak hareketleri, telefon kamerası el hareketleri ve tablet kamerası el hareketleri için sistem, medya, gezinme ve özel kısayol atamaları + JSON profil dışa/içe aktarma.

## GitHub Actions ile Android APK Çıktısı Alma

Tüm derleme adımları tek dosya olan `.github/workflows/android-build.yml` içinde tanımlıdır:

1. Bu projeyi GitHub deponuza gönderin (`main` veya `master` dalına).
2. GitHub deposunda **Actions** sekmesine girin ve **Build Android APK** iş akışının tamamlanmasını bekleyin (veya **Run workflow** ile manuel başlatın).
3. İş akışı otomatik olarak şunları yapar:
   - Node.js 22 ve Java 21 (Temurin) kurar.
   - `sdkmanager` ile `platform-tools`, `platforms;android-35` ve `build-tools;35.0.0` bileşenlerini kurar.
   - Bağımlılıkları ve Capacitor 7 (`@capacitor/core`, `@capacitor/cli`, `@capacitor/android`) paketlerini doğrular.
   - `npm run build` ile web arayüzünü ve yerel MediaPipe WASM dosyalarını `dist/` klasörüne derler.
   - `npx cap add android`, `npx cap sync android` ve `node scripts/configure-android.mjs` ile Android projesini, kamera izinlerini ve `TouchAirAccessibilityService` servisini yapılandırır.
   - `./gradlew assembleDebug` ile APK derler ve `apksigner verify` ile imzasını doğrular.
4. İş akışı bittiğinde **Artifacts** bölümünden `TouchAir-debug-apk` dosyasını indirip Android telefon ve tabletinize kurun.
5. Android APK içerisindeki **Ayarlar → Android & Profil** sekmesinden eşleştirme sunucu adresinizi girerek iki cihazı eşleştirin.
