# TouchAir — Tablet Touchpad & Çift Kamera El Takibi

Telefonunuzu tabletiniz için çoklu parmak destekli bir dokunmatik yüzeye (touchpad) ve hem telefon hem de kontrol edilen tablet kamerası üzerinden çalışan gerçek zamanlı el takibi kontrolcüsüne dönüştüren uygulama.

## Temel Özellikler

- **Çoklu Parmak Touchpad**: 1 parmak imleç hareketi/dokunma, 2 parmak kaydırma ve kıstırma (zoom), 3 ve 4 parmak dokunuş/kaydırma hareketleri, sürükle kilidi, titreşim geri bildirimi ve uzaktan klavye.
- **Gerçek Zamanlı Cihaz Eşleştirme**: WebSocket sunucusu üzerinden 6 haneli oda kodu veya QR kod ile düşük gecikmeli Telefon ↔ Tablet bağlantısı.
- **Çift Kamera El Takibi (MediaPipe 21 Nokta)**:
  - **Telefon Kamerası**: El hareketleriyle eşli tablete komut gönderme ve işaret parmağı ile hava imleci (Air Cursor).
  - **Kontrol Edilen Cihaz (Tablet) Kamerası**: Tabletin kendi kamerasından doğrudan el hareketi algılama ve bağımsız fonksiyon atama.
- **Ayarlar Üzerinden Tam Fonksiyon Atama**: Tüm çoklu parmak hareketleri, telefon kamerası el hareketleri ve tablet kamerası el hareketleri için sistem, medya, gezinme ve özel kısayol atamaları + JSON profil dışa/içe aktarma.

## GitHub Actions ile Android APK Çıktısı Alma

Proje Capacitor ve GitHub Actions için hazır yapılandırılmıştır:

1. Bu projeyi GitHub deponuza gönderin (`main` veya `master` dalına).
2. GitHub deposunda **Actions** sekmesine girin ve **Build Android APK** iş akışının tamamlanmasını bekleyin (veya **Run workflow** ile manuel başlatın).
3. İş akışı şunları otomatik yapar:
   - `npm run build` ile web arayüzünü `dist/` klasörüne derler.
   - Capacitor Android projesini oluşturur ve eşitler (`capacitor.config.ts`).
   - `scripts/configure-android.mjs` ile `AndroidManifest.xml` içine kamera, ağ ve titreşim izinlerini ekler ve `MainActivity.java` içinde WebView kamera iznini aktif eder.
   - `./gradlew assembleDebug` ile APK üretir.
4. İş akışı bittiğinde **Artifacts** bölümünden `TouchAir-debug-apk` dosyasını indirip Android telefon ve tabletinize kurun.
5. Android APK içerisindeki **Ayarlar → Android & Profil** sekmesinden eşleştirme sunucu adresinizi (ör. yerel ağ sunucu adresiniz veya Cloud Run URL'niz) girerek iki cihazı eşleştirin.

## Yerel Bilgisayarda Bash ile APK Derleme

Linux, macOS veya Windows (WSL) üzerinde JDK 21 ve Android SDK kuruluysa tek komutla APK üretebilirsiniz:

```bash
chmod +x scripts/build-apk.sh
bash scripts/build-apk.sh
```

Oluşan APK dosyası `release/TouchAir-debug.apk` konumuna kaydedilir.
