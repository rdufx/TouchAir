import fs from 'fs';
import path from 'path';

const projectRoot = process.cwd();
const androidRoot = path.resolve(projectRoot, 'android');
const appMainDir = path.join(androidRoot, 'app', 'src', 'main');
const manifestPath = path.join(appMainDir, 'AndroidManifest.xml');
const resDir = path.join(appMainDir, 'res');
const javaSrcRoot = path.join(appMainDir, 'java');
const variablesGradlePath = path.join(androidRoot, 'variables.gradle');
const iconSourceRoot = path.resolve(projectRoot, 'resources', 'android-icons');
const signingSourcePath = path.resolve(projectRoot, 'resources', 'android-signing', 'asafair-debug.keystore');

function findMainActivity(dir) {
  if (!fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findMainActivity(fullPath);
      if (found) return found;
    } else if (entry.name === 'MainActivity.java') {
      return fullPath;
    }
  }
  return null;
}

function ensureVariablesGradle() {
  if (!fs.existsSync(variablesGradlePath)) return;
  const content = fs.readFileSync(variablesGradlePath, 'utf8');
  // AccessibilityService.dispatchGesture requires minSdkVersion >= 24 (Android 7.0)
  const updated = content.replace(/minSdkVersion\s*=\s*\d+/, 'minSdkVersion = 24');
  if (updated !== content) {
    fs.writeFileSync(variablesGradlePath, updated, 'utf8');
    console.log('Set minSdkVersion = 24 in android/variables.gradle (Android 7.0+).');
  }
}

function ensureAppVersion() {
  const buildGradlePath = path.join(androidRoot, 'app', 'build.gradle');
  if (!fs.existsSync(buildGradlePath)) return;
  const rawCode = Number(process.env.ASAFAIR_VERSION_CODE || process.env.VITE_APP_VERSION_CODE || '1');
  const versionCode = Number.isInteger(rawCode) && rawCode > 0 ? rawCode : 1;
  const versionName = (process.env.ASAFAIR_VERSION_NAME || process.env.VITE_APP_VERSION || `1.0.${versionCode}`).trim();
  const safeVersionName = versionName.replace(/[^0-9A-Za-z._-]/g, '') || `1.0.${versionCode}`;

  let content = fs.readFileSync(buildGradlePath, 'utf8');
  content = content.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
  content = content.replace(/versionName\s+"[^"]*"/, `versionName "${safeVersionName}"`);
  fs.writeFileSync(buildGradlePath, content, 'utf8');
  console.log(`Set Android versionName="${safeVersionName}", versionCode=${versionCode} in android/app/build.gradle.`);
}

function ensureConsistentDebugSigning() {
  const buildGradlePath = path.join(androidRoot, 'app', 'build.gradle');
  if (!fs.existsSync(buildGradlePath)) return;

  const envKeystore = process.env.ASAFAIR_KEYSTORE_PATH
    ? path.resolve(process.env.ASAFAIR_KEYSTORE_PATH)
    : null;
  const sourceKeystore = envKeystore && fs.existsSync(envKeystore) ? envKeystore : signingSourcePath;

  if (!fs.existsSync(sourceKeystore)) {
    throw new Error(
      `Consistent Android signing keystore not found at ${sourceKeystore}. Cannot guarantee in-place updates.`
    );
  }

  const targetKeystore = path.join(androidRoot, 'app', 'asafair-debug.keystore');
  fs.copyFileSync(sourceKeystore, targetKeystore);

  const storePass = process.env.ASAFAIR_KEYSTORE_PASSWORD || 'android';
  const keyAlias = process.env.ASAFAIR_KEY_ALIAS || 'androiddebugkey';
  const keyPass = process.env.ASAFAIR_KEY_PASSWORD || 'android';

  let content = fs.readFileSync(buildGradlePath, 'utf8');
  if (!content.includes("storeFile file('asafair-debug.keystore')")) {
    const signingBlock = `    signingConfigs {
        debug {
            storeFile file('asafair-debug.keystore')
            storePassword '${storePass}'
            keyAlias '${keyAlias}'
            keyPassword '${keyPass}'
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }`;

    if (!/buildTypes\s*\{/.test(content)) {
      throw new Error('Could not find buildTypes block in android/app/build.gradle.');
    }
    content = content.replace(/buildTypes\s*\{/, signingBlock);
    fs.writeFileSync(buildGradlePath, content, 'utf8');
  }
  console.log(`Configured permanent Android signing keystore in android/app/build.gradle (source=${path.relative(projectRoot, sourceKeystore)}).`);
}

function ensureFileProviderPaths() {
  const xmlDir = path.join(resDir, 'xml');
  fs.mkdirSync(xmlDir, { recursive: true });
  const filePathsXml = path.join(xmlDir, 'file_paths.xml');
  const cacheEntry = '    <cache-path name="asafair_updates" path="updates/" />';

  if (fs.existsSync(filePathsXml)) {
    let content = fs.readFileSync(filePathsXml, 'utf8');
    if (!content.includes('asafair_updates')) {
      content = content.replace('</paths>', `${cacheEntry}\n</paths>`);
      fs.writeFileSync(filePathsXml, content, 'utf8');
    }
  } else {
    const fresh = `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <external-path name="my_images" path="." />
    <cache-path name="my_cache_images" path="." />
${cacheEntry}
</paths>
`;
    fs.writeFileSync(filePathsXml, fresh, 'utf8');
  }
  console.log('Verified res/xml/file_paths.xml with asafair_updates cache path.');
}

function installAndroidIcons() {
  if (!fs.existsSync(iconSourceRoot)) {
    console.warn('Warning: resources/android-icons not found, skipping custom launcher icons.');
    return;
  }

  let bgColor = '#04090D';
  const bgColorFile = path.join(iconSourceRoot, 'bg_color.txt');
  if (fs.existsSync(bgColorFile)) {
    const raw = fs.readFileSync(bgColorFile, 'utf8').trim();
    if (/^#[0-9A-Fa-f]{6}$/.test(raw)) {
      bgColor = raw;
    }
  }

  const densities = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'];
  for (const density of densities) {
    const srcDir = path.join(iconSourceRoot, `mipmap-${density}`);
    const dstDir = path.join(resDir, `mipmap-${density}`);
    if (!fs.existsSync(srcDir)) continue;
    fs.mkdirSync(dstDir, { recursive: true });

    for (const fileName of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
      const srcFile = path.join(srcDir, fileName);
      if (fs.existsSync(srcFile)) {
        fs.copyFileSync(srcFile, path.join(dstDir, fileName));
      }
    }
  }

  // Remove default Capacitor vector foregrounds so mipmap PNG foregrounds always render
  for (const oldPath of [
    path.join(resDir, 'drawable', 'ic_launcher_foreground.xml'),
    path.join(resDir, 'drawable-v24', 'ic_launcher_foreground.xml'),
    path.join(resDir, 'drawable', 'ic_launcher_background.xml'),
  ]) {
    if (fs.existsSync(oldPath)) {
      fs.unlinkSync(oldPath);
    }
  }

  const valuesDir = path.join(resDir, 'values');
  const anydpiDir = path.join(resDir, 'mipmap-anydpi-v26');
  fs.mkdirSync(valuesDir, { recursive: true });
  fs.mkdirSync(anydpiDir, { recursive: true });

  const bgXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">${bgColor}</color>
</resources>
`;
  fs.writeFileSync(path.join(valuesDir, 'ic_launcher_background.xml'), bgXml, 'utf8');

  const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
`;
  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher.xml'), adaptiveXml, 'utf8');
  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher_round.xml'), adaptiveXml, 'utf8');

  console.log(`Installed AsafAir adaptive & legacy Android launcher icons (bg=${bgColor}).`);
}

function writeAccessibilityResources() {
  const xmlDir = path.join(resDir, 'xml');
  const valuesDir = path.join(resDir, 'values');
  fs.mkdirSync(xmlDir, { recursive: true });
  fs.mkdirSync(valuesDir, { recursive: true });

  const accessibilityXml = `<?xml version="1.0" encoding="utf-8"?>
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityEventTypes="typeWindowStateChanged|typeWindowContentChanged|typeViewFocused"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:accessibilityFlags="flagDefault|flagRetrieveInteractiveWindows|flagReportViewIds|flagIncludeNotImportantViews"
    android:canPerformGestures="true"
    android:canRetrieveWindowContent="true"
    android:description="@string/touchair_accessibility_description"
    android:notificationTimeout="100" />
`;
  fs.writeFileSync(path.join(xmlDir, 'touchair_accessibility_service.xml'), accessibilityXml, 'utf8');

  const stringsXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="touchair_accessibility_description">AsafAir uzak touchpad ve el hareketlerinin tablet ekranının tamamında (tüm uygulamalarda) imleç, tıklama, kaydırma, yakınlaştırma ve sistem tuşlarını çalıştırabilmesi için kullanılır.</string>
</resources>
`;
  fs.writeFileSync(path.join(valuesDir, 'touchair_strings.xml'), stringsXml, 'utf8');
  console.log('Created AccessibilityService XML resources.');
}

function ensureManifestPermissionsAndService() {
  if (!fs.existsSync(manifestPath)) {
    throw new Error('AndroidManifest.xml not found. Run `npx cap add android` first.');
  }

  let xml = fs.readFileSync(manifestPath, 'utf8');

  const permissions = [
    '<uses-permission android:name="android.permission.INTERNET" />',
    '<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
    '<uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />',
    '<uses-permission android:name="android.permission.CHANGE_WIFI_MULTICAST_STATE" />',
    '<uses-permission android:name="android.permission.CAMERA" />',
    '<uses-permission android:name="android.permission.VIBRATE" />',
    '<uses-permission android:name="android.permission.WAKE_LOCK" />',
    '<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />',
    '<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />',
    '<uses-permission android:name="android.permission.FOREGROUND_SERVICE_CAMERA" />',
    '<uses-permission android:name="android.permission.FOREGROUND_SERVICE_DATA_SYNC" />',
    '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
    '<uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />',
    '<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />',
    '<uses-permission android:name="android.permission.REQUEST_DELETE_PACKAGES" />',
    '<uses-permission android:name="android.permission.QUERY_ALL_PACKAGES" />',
    '<uses-feature android:name="android.hardware.camera" android:required="false" />',
    '<uses-feature android:name="android.hardware.camera.front" android:required="false" />',
    '<uses-feature android:name="android.hardware.camera.autofocus" android:required="false" />',
  ];

  const missing = permissions.filter((entry) => !xml.includes(entry));
  if (missing.length > 0) {
    xml = xml.replace(/<application\b/, `${missing.join('\n    ')}\n\n    <application`);
  }

  if (!xml.includes('<queries>')) {
    const queriesBlock = `<queries>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.LAUNCHER" />
        </intent>
    </queries>

    <application`;
    xml = xml.replace(/<application\b/, queriesBlock);
  }

  if (!xml.includes('android:usesCleartextTraffic')) {
    xml = xml.replace(/<application\b/, '<application\n        android:usesCleartextTraffic="true"');
  }

  if (!xml.includes('AsafAirBackgroundService')) {
    const bgServiceXml = `
        <service
            android:name=".AsafAirBackgroundService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="camera|dataSync" />
    </application>`;
    xml = xml.replace('</application>', bgServiceXml);
  }

  if (!xml.includes('AsafAirInstallReceiver')) {
    const receiverXml = `
        <receiver
            android:name=".AsafAirInstallReceiver"
            android:exported="false" />
    </application>`;
    xml = xml.replace('</application>', receiverXml);
  }

  if (!xml.includes('TouchAirAccessibilityService')) {
    const serviceXml = `
        <service
            android:name=".TouchAirAccessibilityService"
            android:exported="true"
            android:label="@string/app_name"
            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE">
            <intent-filter>
                <action android:name="android.accessibilityservice.AccessibilityService" />
            </intent-filter>
            <meta-data
                android:name="android.accessibilityservice"
                android:resource="@xml/touchair_accessibility_service" />
        </service>
    </application>`;
    xml = xml.replace('</application>', serviceXml);
  }

  fs.writeFileSync(manifestPath, xml, 'utf8');
  console.log('Updated AndroidManifest.xml with Tailscale/LAN, Camera, ForegroundService, PackageInstaller Receiver, and AccessibilityService.');
}

function writeBackgroundServiceJava(packageDir, packageLine) {
  const bgCode = `${packageLine}

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/**
 * Keeps AsafAir camera hand tracking and Tailscale/LAN networking active while the app is in the background.
 */
public class AsafAirBackgroundService extends Service {
    public static final String ACTION_START = "com.asafair.pad.ACTION_BG_START";
    public static final String ACTION_STOP = "com.asafair.pad.ACTION_BG_STOP";
    public static final String EXTRA_WITH_CAMERA = "with_camera";

    private static final String CHANNEL_ID = "asafair_bg_channel";
    private static final int NOTIFICATION_ID = 4201;

    private static volatile boolean running = false;
    private static volatile boolean cameraActive = false;

    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;

    public static boolean isRunning() {
        return running;
    }

    public static boolean isCameraActive() {
        return running && cameraActive;
    }

    public static void start(Context context, boolean withCamera) {
        if (context == null) return;
        Intent intent = new Intent(context.getApplicationContext(), AsafAirBackgroundService.class);
        intent.setAction(ACTION_START);
        intent.putExtra(EXTRA_WITH_CAMERA, withCamera);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.getApplicationContext().startForegroundService(intent);
            } else {
                context.getApplicationContext().startService(intent);
            }
        } catch (Exception ignored) {
        }
    }

    public static void stop(Context context) {
        if (context == null) return;
        try {
            Intent intent = new Intent(context.getApplicationContext(), AsafAirBackgroundService.class);
            context.getApplicationContext().stopService(intent);
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        acquireLocks();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopSelf();
            return START_NOT_STICKY;
        }

        boolean wantCamera = intent != null && intent.getBooleanExtra(EXTRA_WITH_CAMERA, false);
        boolean hasCameraPerm = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
        cameraActive = wantCamera && hasCameraPerm;

        Notification notification = buildNotification(cameraActive);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                int fgsType = ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC;
                if (cameraActive) {
                    fgsType |= ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA;
                }
                startForeground(NOTIFICATION_ID, notification, fgsType);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && cameraActive) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA | ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                );
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            running = true;
        } catch (Exception e) {
            try {
                cameraActive = false;
                Notification fallback = buildNotification(false);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(NOTIFICATION_ID, fallback, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
                } else {
                    startForeground(NOTIFICATION_ID, fallback);
                }
                running = true;
            } catch (Exception ignored) {
                running = false;
            }
        }

        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        cameraActive = false;
        releaseLocks();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "AsafAir Arka Plan Servisi",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Kamera el takibi ve Tailscale/LAN bağlantısının arka planda çalışmasını sağlar.");
            channel.setSound(null, null);
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.createNotificationChannel(channel);
            }
        }
    }

    private Notification buildNotification(boolean withCamera) {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pendingIntent = PendingIntent.getActivity(this, 0, launchIntent, piFlags);

        String contentText = withCamera
            ? "Kamera el takibi ve Tailscale/LAN bağlantısı arka planda aktif."
            : "Tailscale/LAN bağlantısı arka planda aktif.";

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);

        return builder
            .setContentTitle("AsafAir Çalışıyor")
            .setContentText(contentText)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setOngoing(true)
            .setContentIntent(pendingIntent)
            .build();
    }

    private void acquireLocks() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "AsafAir::BgWakeLock");
                wakeLock.setReferenceCounted(false);
                wakeLock.acquire();
            }
        } catch (Exception ignored) {
        }

        try {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null) {
                int mode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                    : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                wifiLock = wm.createWifiLock(mode, "AsafAir::BgWifiLock");
                wifiLock.setReferenceCounted(false);
                wifiLock.acquire();
            }
        } catch (Exception ignored) {
        }
    }

    private void releaseLocks() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {
        }
        try {
            if (wifiLock != null && wifiLock.isHeld()) {
                wifiLock.release();
            }
        } catch (Exception ignored) {
        }
    }
}
`;

  fs.writeFileSync(path.join(packageDir, 'AsafAirBackgroundService.java'), bgCode, 'utf8');
  console.log('Created AsafAirBackgroundService.java (camera + network Foreground Service).');
}

function writeAccessibilityServiceJava(packageDir, packageLine) {
  const serviceCode = `${packageLine}

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.app.KeyguardManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.res.Configuration;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Point;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.hardware.display.DisplayManager;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Display;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.animation.OvershootInterpolator;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Full system-wide Android tablet controller for AsafAir:
 * - Renders a crisp, high-contrast DARK GREEN hardware-accelerated floating cursor on a single full-screen
 *   transparent non-touchable overlay (zero WindowManager.updateViewLayout spam, 60-120fps smooth motion).
 * - Uses TYPE_ACCESSIBILITY_OVERLAY primarily (no extra permission needed) with automatic Android 11+
 *   display-bound WindowContext AND automatic TYPE_APPLICATION_OVERLAY fallback for strict OEM ROMs.
 * - Aligns every tap, double-tap, long-press, drag, pinch-zoom, and 2-finger scroll to the exact screen
 *   pixel beneath the dark green cursor tip using getLocationOnScreen().
 */
public class TouchAirAccessibilityService extends AccessibilityService {
    private static volatile TouchAirAccessibilityService instance;
    private static volatile float cursorX = 0.5f;
    private static volatile float cursorY = 0.5f;
    private static volatile boolean laserMode = false;
    private static volatile boolean dragLocked = false;
    private static volatile float dragStartX = 0.5f;
    private static volatile float dragStartY = 0.5f;
    private static volatile boolean pointerPressed = false;
    private static volatile float pressStartX = 0.5f;
    private static volatile float pressStartY = 0.5f;
    private static volatile boolean peerConnected = false;
    private static volatile boolean selfControlActive = false;
    private static volatile long clickPulseStartMs = 0L;
    private static volatile float clickPulseX = 0.5f;
    private static volatile float clickPulseY = 0.5f;
    private static volatile boolean overlayAttachedGlobal = false;
    private static final String PREFS_NAME = "asafair_prefs";
    private static final String KEY_UNLOCK_PIN = "tablet_unlock_pin";
    private static volatile String cachedUnlockPin = "";

    private static final Handler mainHandler = new Handler(Looper.getMainLooper());
    private static final long CURSOR_IDLE_HIDE_MS = 90000L;
    private static final long CLICK_PULSE_DURATION_MS = 340L;
    private static final long POINTER_STALE_RELEASE_MS = 18000L;
    private static final long INITIAL_DOWN_MS = 24L;
    private static final long MIN_MOVE_SEGMENT_MS = 22L;
    private static final long MAX_MOVE_SEGMENT_MS = 46L;
    private static final long RELEASE_SEGMENT_MS = 18L;

    // Scroll delta accumulator so 60Hz/120Hz touchpad & kinetic inertia frames become chained smooth system swipes
    private static final Object scrollLock = new Object();
    private static double pendingScrollX = 0;
    private static double pendingScrollY = 0;
    private static boolean scrollScheduled = false;
    private static boolean scrollInFlight = false;

    private static volatile int desiredTouchGeneration = 0;

    private WindowManager overlayWindowManager;
    private FullScreenCursorView cursorView;
    private boolean overlayAttached = false;
    private View nahBannerView = null;
    private WindowManager nahBannerWm = null;
    private final Runnable removeNahBannerRunnable = this::removeSystemNahBannerInternal;

    // Event-driven continuous touch-drag gesture state (Android 8.0+ / API 26+ StrokeDescription.continueStroke)
    // Keeps finger cleanly held down with ZERO dummy stationary strokes and ZERO restart click-spam.
    private GestureDescription.StrokeDescription activeTouchStroke = null;
    private float activeTouchPxX = 0f;
    private float activeTouchPxY = 0f;
    private boolean touchInFlight = false;
    private boolean waitingForNextMove = false;
    private boolean pendingRestartTouch = false;
    private int activeTouchGeneration = 0;

    private final Runnable hideCursorRunnable = () -> {
        if (!peerConnected && !selfControlActive && !dragLocked && !pointerPressed && cursorView != null) {
            cursorView.setVisibility(View.INVISIBLE);
        }
    };

    private final Runnable stalePointerReleaseRunnable = () -> {
        if (pointerPressed) {
            pointerPressed = false;
            dragLocked = false;
            finishContinuousTouchOnMain();
        }
    };

    private final Runnable wakePumpRunnable = this::pumpNextTouchSegment;

    private final GestureResultCallback continuousTouchCallback = new GestureResultCallback() {
        @Override
        public void onCompleted(GestureDescription gestureDescription) {
            touchInFlight = false;
            pumpNextTouchSegment();
        }

        @Override
        public void onCancelled(GestureDescription gestureDescription) {
            // NEVER re-dispatch a fresh ACTION_DOWN inside onCancelled (that causes click spam).
            // Cleanly reset stroke state; next genuine user pointerDown starts fresh.
            activeTouchStroke = null;
            touchInFlight = false;
            waitingForNextMove = false;
            if (pendingRestartTouch && pointerPressed) {
                pendingRestartTouch = false;
                startContinuousTouchOnMain();
            } else {
                pendingRestartTouch = false;
            }
        }
    };

    private static class FullScreenCursorView extends View {
        private final Paint fillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint facetPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint outerRimPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint lightRimPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint ringPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint dotPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path arrowPath = new Path();
        private final Path leftFacetPath = new Path();
        private final float density;
        private float renderCursorX = 0.5f;
        private float renderCursorY = 0.5f;
        private boolean hasRenderedOnce = false;

        FullScreenCursorView(Context context) {
            super(context);
            this.density = context.getResources().getDisplayMetrics().density;
            setLayerType(View.LAYER_TYPE_HARDWARE, null);

            fillPaint.setStyle(Paint.Style.FILL);
            facetPaint.setStyle(Paint.Style.FILL);

            outerRimPaint.setStyle(Paint.Style.STROKE);
            outerRimPaint.setStrokeCap(Paint.Cap.ROUND);
            outerRimPaint.setStrokeJoin(Paint.Join.ROUND);

            lightRimPaint.setStyle(Paint.Style.STROKE);
            lightRimPaint.setStrokeCap(Paint.Cap.ROUND);
            lightRimPaint.setStrokeJoin(Paint.Join.ROUND);

            ringPaint.setStyle(Paint.Style.STROKE);
            dotPaint.setStyle(Paint.Style.FILL);
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            int w = getWidth();
            int h = getHeight();
            if (w <= 0 || h <= 0) return;

            // Smooth 60-120Hz display-vsync glide: eliminates camera 24-30fps steppiness while keeping zero-lag feel
            float targetX = cursorX;
            float targetY = cursorY;
            if (!hasRenderedOnce) {
                renderCursorX = targetX;
                renderCursorY = targetY;
                hasRenderedOnce = true;
            } else {
                float dx = targetX - renderCursorX;
                float dy = targetY - renderCursorY;
                if (Math.abs(dx) > 0.00045f || Math.abs(dy) > 0.00045f) {
                    renderCursorX += dx * 0.52f;
                    renderCursorY += dy * 0.52f;
                    postInvalidateOnAnimation();
                } else {
                    renderCursorX = targetX;
                    renderCursorY = targetY;
                }
            }

            float d = density;
            float tipX = Math.max(2f, Math.min(w - 2f, renderCursorX * w));
            float tipY = Math.max(2f, Math.min(h - 2f, renderCursorY * h));

            // 1. Animated dark-green click / tap ripple ring at the exact pointer tip
            long now = SystemClock.uptimeMillis();
            long elapsed = now - clickPulseStartMs;
            if (elapsed >= 0 && elapsed < CLICK_PULSE_DURATION_MS) {
                float progress = elapsed / (float) CLICK_PULSE_DURATION_MS;
                float pulseCenterX = Math.max(2f, Math.min(w - 2f, clickPulseX * w));
                float pulseCenterY = Math.max(2f, Math.min(h - 2f, clickPulseY * h));
                int alphaOuter = Math.max(0, Math.round((1f - progress) * 235f));
                int alphaInner = Math.max(0, Math.round((1f - progress) * 190f));

                ringPaint.setColor(Color.argb(alphaOuter, 6, 95, 70)); // Deep dark green #065F46
                ringPaint.setStrokeWidth(3.2f * d);
                canvas.drawCircle(pulseCenterX, pulseCenterY, (7f + progress * 25f) * d, ringPaint);

                ringPaint.setColor(Color.argb(alphaInner, 16, 185, 129)); // Crisp emerald highlight #10B981
                ringPaint.setStrokeWidth(1.6f * d);
                canvas.drawCircle(pulseCenterX, pulseCenterY, (4f + progress * 17f) * d, ringPaint);

                postInvalidateOnAnimation();
            }

            // 2. Active draw / press-and-hold halo ring around the dark-green cursor tip
            if (pointerPressed || dragLocked) {
                dotPaint.setColor(Color.argb(85, 6, 95, 70));
                canvas.drawCircle(tipX, tipY, 13.5f * d, dotPaint);

                ringPaint.setColor(dragLocked ? Color.rgb(245, 158, 11) : Color.rgb(16, 185, 129));
                ringPaint.setStrokeWidth(2.8f * d);
                canvas.drawCircle(tipX, tipY, 13.5f * d, ringPaint);
            }

            // 3. Laser pointer mode
            if (laserMode) {
                dotPaint.setColor(Color.argb(95, 239, 68, 68));
                canvas.drawCircle(tipX, tipY, 13f * d, dotPaint);
                dotPaint.setColor(Color.rgb(239, 68, 68));
                canvas.drawCircle(tipX, tipY, 6.2f * d, dotPaint);
                lightRimPaint.setColor(Color.WHITE);
                lightRimPaint.setStrokeWidth(1.8f * d);
                canvas.drawCircle(tipX, tipY, 6.2f * d, lightRimPaint);
                return;
            }

            // 4. Bold, unmistakable DARK GREEN mouse cursor arrow (tip anchored at tipX, tipY)
            arrowPath.reset();
            arrowPath.moveTo(tipX, tipY);
            arrowPath.lineTo(tipX, tipY + 27.5f * d);
            arrowPath.lineTo(tipX + 7.2f * d, tipY + 21.4f * d);
            arrowPath.lineTo(tipX + 12.6f * d, tipY + 31.8f * d);
            arrowPath.lineTo(tipX + 16.8f * d, tipY + 29.6f * d);
            arrowPath.lineTo(tipX + 11.4f * d, tipY + 19.2f * d);
            arrowPath.lineTo(tipX + 20.4f * d, tipY + 19.2f * d);
            arrowPath.close();

            // Subtle dark outer shadow rim so cursor pops over bright white apps
            outerRimPaint.setColor(Color.argb(215, 2, 28, 20)); // Very deep forest-black #021C14
            outerRimPaint.setStrokeWidth(4.4f * d);
            canvas.drawPath(arrowPath, outerRimPaint);

            // Crisp mint-white contrast outline so dark green pops over pitch-black dark mode apps
            int rimColor = pointerPressed
                ? Color.rgb(110, 231, 183) // #6EE7B7 glowing mint while holding/dragging
                : (dragLocked ? Color.rgb(254, 243, 199) : Color.rgb(236, 253, 245));
            lightRimPaint.setColor(rimColor);
            lightRimPaint.setStrokeWidth(2.2f * d);
            canvas.drawPath(arrowPath, lightRimPaint);

            // Primary DARK GREEN cursor fill (#065F46 - rich dark emerald green)
            fillPaint.setColor((pointerPressed || dragLocked) ? Color.rgb(4, 120, 87) : Color.rgb(6, 95, 70));
            canvas.drawPath(arrowPath, fillPaint);

            // Subtle faceted inner highlight for razor-sharp pointer depth
            leftFacetPath.reset();
            leftFacetPath.moveTo(tipX + 1.1f * d, tipY + 2.4f * d);
            leftFacetPath.lineTo(tipX + 1.1f * d, tipY + 24.4f * d);
            leftFacetPath.lineTo(tipX + 7.2f * d, tipY + 19.6f * d);
            leftFacetPath.lineTo(tipX + 9.2f * d, tipY + 17.5f * d);
            leftFacetPath.close();
            facetPaint.setColor(Color.rgb(4, 120, 87)); // #047857
            canvas.drawPath(leftFacetPath, facetPaint);

            // Tiny bright mint pinpoint dot right at the exact click tip for pinpoint targeting
            dotPaint.setColor(Color.rgb(167, 243, 208)); // #A7F3D0
            canvas.drawCircle(tipX + 0.8f * d, tipY + 0.8f * d, 1.5f * d, dotPaint);
        }
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
        mainHandler.post(() -> {
            attachCursorOverlay();
            triggerClickPulseInternal();
        });
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (cursorView != null) {
            cursorView.postInvalidateOnAnimation();
        }
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        // Required override; AsafAir only performs explicit user-initiated remote gestures.
    }

    @Override
    public void onInterrupt() {
        // Required override.
    }

    @Override
    public void onDestroy() {
        pointerPressed = false;
        mainHandler.removeCallbacks(stalePointerReleaseRunnable);
        mainHandler.post(this::detachCursorOverlay);
        if (instance == this) {
            instance = null;
        }
        overlayAttachedGlobal = false;
        super.onDestroy();
    }

    public static boolean isServiceActive() {
        return instance != null;
    }

    public static boolean isCursorOverlayAttached() {
        return instance != null && overlayAttachedGlobal;
    }

    public static void ensureOverlayAttached() {
        final TouchAirAccessibilityService svc = instance;
        if (svc != null) {
            mainHandler.post(() -> {
                if (!svc.overlayAttached) {
                    svc.attachCursorOverlay();
                }
                svc.showCursorOnMain(false);
            });
        }
    }

    public static void showCursorTest() {
        final TouchAirAccessibilityService svc = instance;
        if (svc != null) {
            mainHandler.post(() -> {
                if (!svc.overlayAttached) {
                    svc.attachCursorOverlay();
                }
                svc.showCursorOnMain(true);
            });
        }
    }

    public static void setSelfControlActive(boolean active) {
        selfControlActive = active;
        final TouchAirAccessibilityService svc = instance;
        if (svc != null) {
            mainHandler.post(() -> {
                if (active) {
                    mainHandler.removeCallbacks(svc.hideCursorRunnable);
                    if (!svc.overlayAttached) {
                        svc.attachCursorOverlay();
                    }
                    svc.showCursorOnMain(false);
                } else {
                    if (pointerPressed || dragLocked) {
                        pointerPressed = false;
                        dragLocked = false;
                        svc.finishContinuousTouchOnMain();
                    } else {
                        svc.scheduleIdleHide();
                    }
                }
            });
        }
    }

    public static void setPeerConnected(boolean connected) {
        peerConnected = connected;
        final TouchAirAccessibilityService svc = instance;
        if (svc != null) {
            mainHandler.post(() -> {
                if (connected) {
                    mainHandler.removeCallbacks(svc.hideCursorRunnable);
                    if (!svc.overlayAttached) {
                        svc.attachCursorOverlay();
                    }
                    svc.showCursorOnMain(true);
                } else {
                    // Safely release any active press/drag hold if controller disconnects
                    if (!selfControlActive && (pointerPressed || dragLocked)) {
                        pointerPressed = false;
                        dragLocked = false;
                        svc.finishContinuousTouchOnMain();
                    } else {
                        svc.scheduleIdleHide();
                    }
                }
            });
        }
    }

    private WindowManager.LayoutParams buildFullScreenOverlayParams(int windowType) {
        int flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
            | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
            | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN;

        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            windowType,
            flags,
            PixelFormat.TRANSLUCENT
        );
        params.gravity = Gravity.TOP | Gravity.START;
        params.x = 0;
        params.y = 0;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            params.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
        return params;
    }

    private boolean tryAttachWithType(WindowManager wm, Context viewContext, int windowType) {
        if (wm == null || viewContext == null) return false;
        FullScreenCursorView candidate = new FullScreenCursorView(viewContext);
        try {
            wm.addView(candidate, buildFullScreenOverlayParams(windowType));
            this.overlayWindowManager = wm;
            this.cursorView = candidate;
            this.overlayAttached = true;
            overlayAttachedGlobal = true;
            return true;
        } catch (Exception ignored) {
            try {
                wm.removeViewImmediate(candidate);
            } catch (Exception ignored2) {
            }
            return false;
        }
    }

    private void attachCursorOverlay() {
        if (overlayAttached && cursorView != null) {
            overlayAttachedGlobal = true;
            return;
        }

        // Strategy 1: Android 11+ (API 30+) official display-associated WindowContext with TYPE_ACCESSIBILITY_OVERLAY
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                DisplayManager dm = (DisplayManager) getSystemService(Context.DISPLAY_SERVICE);
                Display display = dm != null ? dm.getDisplay(Display.DEFAULT_DISPLAY) : null;
                if (display != null) {
                    Context winCtx = createDisplayContext(display)
                        .createWindowContext(WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, null);
                    WindowManager wm = (WindowManager) winCtx.getSystemService(Context.WINDOW_SERVICE);
                    if (tryAttachWithType(wm, winCtx, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY)) {
                        scheduleIdleHide();
                        return;
                    }
                }
            } catch (Exception ignored) {
            }
        }

        // Strategy 2: Classic AccessibilityService WindowManager with TYPE_ACCESSIBILITY_OVERLAY (API 24-35)
        try {
            WindowManager wm = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
            if (tryAttachWithType(wm, this, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY)) {
                scheduleIdleHide();
                return;
            }
        } catch (Exception ignored) {
        }

        // Strategy 3: Automatic fallback to TYPE_APPLICATION_OVERLAY if user granted "Display over other apps"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && Settings.canDrawOverlays(this)) {
            try {
                WindowManager wm = (WindowManager) getApplicationContext().getSystemService(Context.WINDOW_SERVICE);
                if (tryAttachWithType(wm, getApplicationContext(), WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY)) {
                    scheduleIdleHide();
                    return;
                }
            } catch (Exception ignored) {
            }
        }

        overlayAttached = false;
        overlayAttachedGlobal = false;
    }

    private void detachCursorOverlay() {
        mainHandler.removeCallbacks(hideCursorRunnable);
        removeSystemNahBannerInternal();
        if (overlayAttached && overlayWindowManager != null && cursorView != null) {
            try {
                overlayWindowManager.removeViewImmediate(cursorView);
            } catch (Exception ignored) {
            }
        }
        overlayAttached = false;
        overlayAttachedGlobal = false;
        cursorView = null;
        overlayWindowManager = null;
    }

    private void removeSystemNahBannerInternal() {
        mainHandler.removeCallbacks(removeNahBannerRunnable);
        if (nahBannerView != null && nahBannerWm != null) {
            try {
                nahBannerWm.removeViewImmediate(nahBannerView);
            } catch (Exception ignored) {
            }
        }
        nahBannerView = null;
        nahBannerWm = null;
    }

    private void showSystemNahBanner(JSONObject effectJson) {
        removeSystemNahBannerInternal();

        String preset = effectJson != null ? effectJson.optString("preset", "nah_stamp") : "nah_stamp";
        String headline = effectJson != null ? effectJson.optString("headline", "NAH ALIRSIN!").trim() : "NAH ALIRSIN!";
        if (headline.isEmpty()) headline = "NAH ALIRSIN!";
        String subtitle = effectJson != null ? effectJson.optString("subtitle", "İstek anında reddedildi").trim() : "İstek anında reddedildi";
        String colorKey = effectJson != null ? effectJson.optString("color", "crimson") : "crimson";
        int durationMs = effectJson != null ? effectJson.optInt("durationMs", 2400) : 2400;
        durationMs = Math.max(1200, Math.min(5000, durationMs));
        boolean soundEnabled = effectJson == null || effectJson.optBoolean("soundEnabled", true);

        int accentColor;
        int darkBgColor;
        switch (colorKey) {
            case "amber":
                accentColor = Color.rgb(245, 158, 11);
                darkBgColor = Color.argb(242, 24, 18, 10);
                break;
            case "emerald":
                accentColor = Color.rgb(16, 185, 129);
                darkBgColor = Color.argb(242, 8, 24, 19);
                break;
            case "violet":
                accentColor = Color.rgb(139, 92, 246);
                darkBgColor = Color.argb(242, 20, 12, 32);
                break;
            default:
                accentColor = Color.rgb(244, 63, 94);
                darkBgColor = Color.argb(242, 26, 10, 15);
                break;
        }

        String badgeText;
        switch (preset) {
            case "error_403":
                badgeText = "HATA 403 · YETKİ REDDEDİLDİ";
                break;
            case "confetti_troll":
                badgeText = "SÜRPRİZ YANIT · NAH!";
                break;
            case "custom":
                badgeText = "ASAFAIR · ÖZEL EKRAN EFEKTİ";
                break;
            default:
                badgeText = "RESMİ ONAY · NAH DAMGASI";
                break;
        }

        if (soundEnabled) {
            try {
                final ToneGenerator tone = new ToneGenerator(AudioManager.STREAM_MUSIC, 80);
                int toneType = "error_403".equals(preset)
                    ? ToneGenerator.TONE_PROP_NACK
                    : ("confetti_troll".equals(preset) ? ToneGenerator.TONE_PROP_ACK : ToneGenerator.TONE_CDMA_ALERT_CALL_GUARD);
                tone.startTone(toneType, 220);
                mainHandler.postDelayed(() -> {
                    try {
                        tone.release();
                    } catch (Exception ignored) {
                    }
                }, 360);
            } catch (Exception ignored) {
            }
        }

        Context viewCtx = this;
        WindowManager wm = overlayWindowManager != null
            ? overlayWindowManager
            : (WindowManager) getSystemService(Context.WINDOW_SERVICE);
        int windowType = WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                DisplayManager dm = (DisplayManager) getSystemService(Context.DISPLAY_SERVICE);
                Display display = dm != null ? dm.getDisplay(Display.DEFAULT_DISPLAY) : null;
                if (display != null) {
                    viewCtx = createDisplayContext(display)
                        .createWindowContext(WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, null);
                    wm = (WindowManager) viewCtx.getSystemService(Context.WINDOW_SERVICE);
                }
            } catch (Exception ignored) {
            }
        }

        if (wm == null) return;

        float d = viewCtx.getResources().getDisplayMetrics().density;
        LinearLayout card = new LinearLayout(viewCtx);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        int padH = Math.round(28 * d);
        int padV = Math.round(22 * d);
        card.setPadding(padH, padV, padH, padV);

        GradientDrawable bg = new GradientDrawable();
        bg.setColor(darkBgColor);
        bg.setCornerRadius(24 * d);
        bg.setStroke(Math.round(3.5f * d), accentColor);
        card.setBackground(bg);

        TextView badgeTv = new TextView(viewCtx);
        badgeTv.setText(badgeText);
        badgeTv.setTextColor(accentColor);
        badgeTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
        badgeTv.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        badgeTv.setGravity(Gravity.CENTER);
        card.addView(badgeTv);

        TextView headTv = new TextView(viewCtx);
        headTv.setText(headline.toUpperCase(Locale.forLanguageTag("tr")));
        headTv.setTextColor(Color.WHITE);
        headTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 30f);
        headTv.setTypeface(Typeface.DEFAULT_BOLD);
        headTv.setGravity(Gravity.CENTER);
        headTv.setPadding(0, Math.round(8 * d), 0, Math.round(4 * d));
        card.addView(headTv);

        if (!subtitle.isEmpty()) {
            TextView subTv = new TextView(viewCtx);
            subTv.setText(subtitle);
            subTv.setTextColor(Color.argb(225, 226, 232, 240));
            subTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
            subTv.setGravity(Gravity.CENTER);
            card.addView(subTv);
        }

        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            windowType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        );
        params.gravity = Gravity.CENTER;

        boolean attached = false;
        try {
            wm.addView(card, params);
            attached = true;
        } catch (Exception ignored) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && Settings.canDrawOverlays(this)) {
                try {
                    WindowManager appWm = (WindowManager) getApplicationContext().getSystemService(Context.WINDOW_SERVICE);
                    params.type = WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY;
                    if (appWm != null) {
                        appWm.addView(card, params);
                        wm = appWm;
                        attached = true;
                    }
                } catch (Exception ignored2) {
                }
            }
        }

        if (!attached) return;

        nahBannerView = card;
        nahBannerWm = wm;

        card.setScaleX(1.75f);
        card.setScaleY(1.75f);
        card.setAlpha(0f);
        card.setRotation("nah_stamp".equals(preset) ? -6f : 0f);
        card.animate()
            .scaleX(1f)
            .scaleY(1f)
            .alpha(1f)
            .rotation("nah_stamp".equals(preset) ? -2f : 0f)
            .setDuration(260)
            .setInterpolator(new OvershootInterpolator(1.3f))
            .start();

        final int fadeOutAt = Math.max(850, durationMs - 260);
        mainHandler.postDelayed(() -> {
            if (nahBannerView == card) {
                card.animate().alpha(0f).scaleX(0.92f).scaleY(0.92f).setDuration(240).start();
            }
        }, fadeOutAt);
        mainHandler.postDelayed(removeNahBannerRunnable, durationMs);
    }

    private void scheduleIdleHide() {
        mainHandler.removeCallbacks(hideCursorRunnable);
        if (!peerConnected && !selfControlActive && !dragLocked && !pointerPressed) {
            mainHandler.postDelayed(hideCursorRunnable, CURSOR_IDLE_HIDE_MS);
        }
    }

    private Point getRealScreenSize() {
        WindowManager wm = overlayWindowManager != null
            ? overlayWindowManager
            : (WindowManager) getSystemService(Context.WINDOW_SERVICE);
        if (wm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Rect bounds = wm.getMaximumWindowMetrics().getBounds();
            if (bounds.width() > 0 && bounds.height() > 0) {
                return new Point(bounds.width(), bounds.height());
            }
        }
        DisplayMetrics dm = new DisplayMetrics();
        if (wm != null) {
            try {
                wm.getDefaultDisplay().getRealMetrics(dm);
                if (dm.widthPixels > 0 && dm.heightPixels > 0) {
                    return new Point(dm.widthPixels, dm.heightPixels);
                }
            } catch (Exception ignored) {
            }
        }
        DisplayMetrics fallback = getResources().getDisplayMetrics();
        return new Point(Math.max(1, fallback.widthPixels), Math.max(1, fallback.heightPixels));
    }

    /**
     * Converts normalized (0..1) cursor coordinates into EXACT screen pixels matching the rendered cursor tip.
     */
    private float[] resolveCursorScreenPx(float normX, float normY) {
        FullScreenCursorView view = cursorView;
        if (view != null && view.getWidth() > 0 && view.getHeight() > 0) {
            int[] loc = new int[2];
            view.getLocationOnScreen(loc);
            float px = loc[0] + Math.max(2f, Math.min(view.getWidth() - 2f, normX * view.getWidth()));
            float py = loc[1] + Math.max(2f, Math.min(view.getHeight() - 2f, normY * view.getHeight()));
            return new float[]{px, py};
        }
        Point size = getRealScreenSize();
        float px = Math.max(2f, Math.min(size.x - 2f, normX * size.x));
        float py = Math.max(2f, Math.min(size.y - 2f, normY * size.y));
        return new float[]{px, py};
    }

    private void triggerClickPulseInternal() {
        clickPulseX = cursorX;
        clickPulseY = cursorY;
        clickPulseStartMs = SystemClock.uptimeMillis();
        if (cursorView != null) {
            cursorView.postInvalidateOnAnimation();
        }
    }

    private void showCursorOnMain(boolean pulseClick) {
        if (!overlayAttached || cursorView == null) {
            attachCursorOverlay();
        }
        if (!overlayAttached || cursorView == null) return;
        if (cursorView.getVisibility() != View.VISIBLE) {
            cursorView.setVisibility(View.VISIBLE);
        }
        if (pulseClick) {
            triggerClickPulseInternal();
        } else {
            cursorView.postInvalidateOnAnimation();
        }
        scheduleIdleHide();
    }

    /**
     * Fast path for 60-120fps cursor movement: redraws the full-screen canvas directly without
     * spamming WindowManager.updateViewLayout() IPC calls.
     */
    private void notifyCursorMovedFast() {
        if (pointerPressed) {
            mainHandler.removeCallbacks(stalePointerReleaseRunnable);
            mainHandler.postDelayed(stalePointerReleaseRunnable, POINTER_STALE_RELEASE_MS);
            if (waitingForNextMove && !touchInFlight && activeTouchStroke != null) {
                mainHandler.removeCallbacks(wakePumpRunnable);
                mainHandler.post(wakePumpRunnable);
            }
        }
        FullScreenCursorView view = cursorView;
        if (overlayAttached && view != null && view.getVisibility() == View.VISIBLE) {
            view.postInvalidate();
            if (!peerConnected && !selfControlActive && !dragLocked && !pointerPressed) {
                mainHandler.removeCallbacks(hideCursorRunnable);
                mainHandler.postDelayed(hideCursorRunnable, CURSOR_IDLE_HIDE_MS);
            }
        } else {
            mainHandler.post(() -> showCursorOnMain(false));
        }
    }

    public static void updateCursor(float normX, float normY) {
        cursorX = Math.max(0.005f, Math.min(0.995f, normX));
        cursorY = Math.max(0.005f, Math.min(0.995f, normY));
        final TouchAirAccessibilityService svc = instance;
        if (svc != null) {
            svc.notifyCursorMovedFast();
        }
    }

    public static void moveCursorDelta(double dx, double dy) {
        cursorX = (float) Math.max(0.005, Math.min(0.995, cursorX + dx / 520.0));
        cursorY = (float) Math.max(0.005, Math.min(0.995, cursorY + dy / 360.0));
        final TouchAirAccessibilityService svc = instance;
        if (svc != null) {
            svc.notifyCursorMovedFast();
        }
    }

    /**
     * Begins a real, continuously held finger press at the exact dark-green cursor tip.
     * While held, moving the cursor drags items, swipes screens left/right, or draws smooth strokes in real time.
     */
    public static void pointerDown(float normX, float normY) {
        if (normX >= 0f && normX <= 1f && normY >= 0f && normY <= 1f) {
            cursorX = Math.max(0.005f, Math.min(0.995f, normX));
            cursorY = Math.max(0.005f, Math.min(0.995f, normY));
        }
        // Ignore duplicate pointerDown while finger is already pressed so we never break an active drag
        if (pointerPressed) {
            final TouchAirAccessibilityService svc = instance;
            if (svc != null) {
                svc.notifyCursorMovedFast();
            }
            return;
        }
        desiredTouchGeneration++;
        pointerPressed = true;
        pressStartX = cursorX;
        pressStartY = cursorY;

        final TouchAirAccessibilityService svc = instance;
        if (svc != null) {
            mainHandler.post(() -> svc.startContinuousTouchOnMain());
        }
    }

    /**
     * Releases the held finger press cleanly at the current cursor tip.
     */
    public static void pointerUp(float normX, float normY) {
        if (normX >= 0f && normX <= 1f && normY >= 0f && normY <= 1f) {
            cursorX = Math.max(0.005f, Math.min(0.995f, normX));
            cursorY = Math.max(0.005f, Math.min(0.995f, normY));
        }
        if (!pointerPressed) return;
        pointerPressed = false;

        final TouchAirAccessibilityService svc = instance;
        if (svc != null) {
            mainHandler.post(() -> svc.finishContinuousTouchOnMain());
        }
    }

    private void startContinuousTouchOnMain() {
        mainHandler.removeCallbacks(stalePointerReleaseRunnable);
        mainHandler.postDelayed(stalePointerReleaseRunnable, POINTER_STALE_RELEASE_MS);
        // Show cursor with active press halo (no click-pulse spam)
        showCursorOnMain(false);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (activeTouchStroke != null) {
                if (activeTouchGeneration == desiredTouchGeneration) {
                    return;
                }
                // A brand-new stroke started while previous stroke was still open; lift old first
                pendingRestartTouch = true;
                if (waitingForNextMove && !touchInFlight) {
                    pumpNextTouchSegment();
                }
                return;
            }
            activeTouchGeneration = desiredTouchGeneration;
            pendingRestartTouch = false;
            waitingForNextMove = false;
            float[] pt = resolveCursorScreenPx(cursorX, cursorY);
            activeTouchPxX = pt[0];
            activeTouchPxY = pt[1];

            Path downPath = new Path();
            downPath.moveTo(activeTouchPxX, activeTouchPxY);
            try {
                activeTouchStroke = new GestureDescription.StrokeDescription(downPath, 0, INITIAL_DOWN_MS, true);
                touchInFlight = true;
                GestureDescription.Builder builder = new GestureDescription.Builder();
                builder.addStroke(activeTouchStroke);
                boolean dispatched = dispatchGesture(builder.build(), continuousTouchCallback, mainHandler);
                if (!dispatched) {
                    activeTouchStroke = null;
                    touchInFlight = false;
                }
            } catch (Exception ignored) {
                activeTouchStroke = null;
                touchInFlight = false;
            }
        }
    }

    private void pumpNextTouchSegment() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || activeTouchStroke == null || touchInFlight) {
            return;
        }
        waitingForNextMove = false;

        // If a brand-new pointerDown superseded this stroke, cleanly lift old touch first then start fresh
        if (pendingRestartTouch || (pointerPressed && activeTouchGeneration != desiredTouchGeneration)) {
            Path liftPath = new Path();
            liftPath.moveTo(activeTouchPxX, activeTouchPxY);
            try {
                GestureDescription.StrokeDescription liftStroke =
                    activeTouchStroke.continueStroke(liftPath, 0, 14L, false);
                activeTouchStroke = null;
                touchInFlight = false;
                pendingRestartTouch = false;
                GestureDescription.Builder b = new GestureDescription.Builder();
                b.addStroke(liftStroke);
                dispatchGesture(b.build(), null, mainHandler);
            } catch (Exception ignored) {
                activeTouchStroke = null;
                touchInFlight = false;
                pendingRestartTouch = false;
            }
            if (pointerPressed) {
                mainHandler.postDelayed(() -> {
                    if (pointerPressed && activeTouchStroke == null && !touchInFlight) {
                        startContinuousTouchOnMain();
                    }
                }, 20L);
            }
            return;
        }

        float[] target = resolveCursorScreenPx(cursorX, cursorY);
        float dx = target[0] - activeTouchPxX;
        float dy = target[1] - activeTouchPxY;
        float dist = (float) Math.hypot(dx, dy);

        // 1) User released pointer -> emit final ACTION_UP cleanly along final movement vector (preserves swipe fling!)
        if (!pointerPressed) {
            Path releasePath = new Path();
            releasePath.moveTo(activeTouchPxX, activeTouchPxY);
            if (dist >= 1.5f) {
                releasePath.lineTo(target[0], target[1]);
                activeTouchPxX = target[0];
                activeTouchPxY = target[1];
            }
            try {
                GestureDescription.StrokeDescription releaseStroke =
                    activeTouchStroke.continueStroke(releasePath, 0, RELEASE_SEGMENT_MS, false);
                activeTouchStroke = null;
                touchInFlight = false;
                pendingRestartTouch = false;
                GestureDescription.Builder builder = new GestureDescription.Builder();
                builder.addStroke(releaseStroke);
                dispatchGesture(builder.build(), null, mainHandler);
            } catch (Exception ignored) {
                activeTouchStroke = null;
                touchInFlight = false;
                pendingRestartTouch = false;
            }
            if (cursorView != null) {
                cursorView.postInvalidateOnAnimation();
            }
            scheduleIdleHide();
            return;
        }

        // 2) User is holding stationary -> keep emulated finger pressed down cleanly WITHOUT spamming zero-length strokes!
        if (dist < 1.5f) {
            waitingForNextMove = true;
            return;
        }

        // 3) User moved cursor while holding -> dispatch one clean straight continueStroke preserving exact start continuity
        //    and crisp horizontal/vertical swipe velocity for ViewPager, launchers, gallery, and Samsung Notes.
        Path segPath = new Path();
        segPath.moveTo(activeTouchPxX, activeTouchPxY);
        segPath.lineTo(target[0], target[1]);
        activeTouchPxX = target[0];
        activeTouchPxY = target[1];

        // Snappy duration proportional to segment length so fast left/right sweeps register as genuine Android swipes
        long segDuration = Math.max(MIN_MOVE_SEGMENT_MS, Math.min(MAX_MOVE_SEGMENT_MS, Math.round(18.0 + dist * 0.14)));

        try {
            activeTouchStroke = activeTouchStroke.continueStroke(segPath, 0, segDuration, true);
            touchInFlight = true;
            GestureDescription.Builder builder = new GestureDescription.Builder();
            builder.addStroke(activeTouchStroke);
            boolean ok = dispatchGesture(builder.build(), continuousTouchCallback, mainHandler);
            if (!ok) {
                activeTouchStroke = null;
                touchInFlight = false;
                waitingForNextMove = false;
            }
        } catch (Exception ignored) {
            activeTouchStroke = null;
            touchInFlight = false;
            waitingForNextMove = false;
        }
    }

    private void finishContinuousTouchOnMain() {
        mainHandler.removeCallbacks(stalePointerReleaseRunnable);
        mainHandler.removeCallbacks(wakePumpRunnable);
        if (cursorView != null) {
            cursorView.postInvalidateOnAnimation();
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (activeTouchStroke != null) {
                if (!touchInFlight) {
                    // Finger was resting stationary in waitingForNextMove; lift it immediately right now
                    pumpNextTouchSegment();
                }
                // If touchInFlight is true, onCompleted() will immediately see !pointerPressed and dispatch ACTION_UP
            } else {
                waitingForNextMove = false;
                pendingRestartTouch = false;
                scheduleIdleHide();
            }
        } else {
            // Android 7.0-7.1 fallback (no continueStroke API): perform swipe if moved, else crisp tap
            performSwipe(pressStartX, pressStartY, cursorX, cursorY, 220);
            scheduleIdleHide();
        }
    }

    public static void performScrollDelta(double dx, double dy) {
        final TouchAirAccessibilityService svc = instance;
        if (svc == null) return;

        synchronized (scrollLock) {
            pendingScrollX += dx;
            pendingScrollY += dy;
            if (scrollScheduled || scrollInFlight) return;
            scrollScheduled = true;
        }

        mainHandler.postDelayed(() -> flushPendingScroll(svc), 44);
    }

    private static void flushPendingScroll(TouchAirAccessibilityService svc) {
        if (svc == null) return;
        double accX;
        double accY;
        synchronized (scrollLock) {
            scrollScheduled = false;
            if (scrollInFlight) return;
            accX = pendingScrollX;
            accY = pendingScrollY;
            if (Math.abs(accX) < 2.5 && Math.abs(accY) < 2.5) {
                pendingScrollX = 0;
                pendingScrollY = 0;
                return;
            }
            pendingScrollX = 0;
            pendingScrollY = 0;
            scrollInFlight = true;
        }
        svc.dispatchScrollAtCursor(accX, accY);
    }

    public static void performTextInput(Context context, String text) {
        if (text == null || text.isEmpty()) return;
        final TouchAirAccessibilityService svc = instance;
        if (svc == null) return;

        mainHandler.post(() -> {
            AccessibilityNodeInfo focused = svc.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
            if (focused == null) return;
            try {
                CharSequence existing = focused.getText();
                boolean isHint = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focused.isShowingHintText();
                String currentText = (existing != null && !isHint) ? existing.toString() : "";

                Bundle args = new Bundle();
                args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, currentText + text);
                boolean ok = focused.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);

                if (!ok && context != null) {
                    ClipboardManager cm = (ClipboardManager) context.getSystemService(Context.CLIPBOARD_SERVICE);
                    if (cm != null) {
                        cm.setPrimaryClip(ClipData.newPlainText("AsafAir", text));
                        focused.performAction(AccessibilityNodeInfo.ACTION_PASTE);
                    }
                }
            } catch (Exception ignored) {
            }
        });
    }

    private static volatile int lastAppliedVolumeIndex = -1;

    public static void setVolumePercent(Context context, int percent) {
        if (context == null || percent < 0 || percent > 100) return;
        try {
            AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
            if (audio == null) return;
            int maxVol = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
            if (maxVol <= 0) return;
            int targetIdx = Math.max(0, Math.min(maxVol, Math.round((percent / 100f) * maxVol)));
            int currentIdx = audio.getStreamVolume(AudioManager.STREAM_MUSIC);
            if (targetIdx != currentIdx || targetIdx != lastAppliedVolumeIndex) {
                lastAppliedVolumeIndex = targetIdx;
                audio.setStreamVolume(AudioManager.STREAM_MUSIC, targetIdx, AudioManager.FLAG_SHOW_UI);
            }
        } catch (Exception ignored) {
        }
    }

    public static void setUnlockPin(Context context, String pin) {
        String clean = pin != null ? pin.trim() : "";
        if (clean.length() > 32) {
            clean = clean.substring(0, 32);
        }
        cachedUnlockPin = clean;
        if (context != null) {
            try {
                SharedPreferences prefs = context.getApplicationContext()
                    .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                prefs.edit().putString(KEY_UNLOCK_PIN, clean).apply();
            } catch (Exception ignored) {
            }
        }
    }

    public static String getUnlockPin(Context context) {
        if (cachedUnlockPin != null && !cachedUnlockPin.isEmpty()) {
            return cachedUnlockPin;
        }
        if (context != null) {
            try {
                SharedPreferences prefs = context.getApplicationContext()
                    .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                String saved = prefs.getString(KEY_UNLOCK_PIN, "");
                if (saved != null) {
                    cachedUnlockPin = saved.trim();
                    return cachedUnlockPin;
                }
            } catch (Exception ignored) {
            }
        }
        return "";
    }

    public static void executeAction(Context context, String action) {
        executeAction(context, action, null, null);
    }

    public static void executeAction(Context context, String action, String extraPin) {
        executeAction(context, action, extraPin, null);
    }

    public static void executeAction(Context context, String action, String extraPin, JSONObject nahEffectJson) {
        if (action == null || action.isEmpty()) return;

        AudioManager audio = context != null ? (AudioManager) context.getSystemService(Context.AUDIO_SERVICE) : null;
        if (audio != null) {
            switch (action) {
                case "volume_up":
                    audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI);
                    return;
                case "volume_down":
                    audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI);
                    return;
                case "volume_mute":
                    audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_TOGGLE_MUTE, AudioManager.FLAG_SHOW_UI);
                    return;
                case "media_play_pause":
                    dispatchMediaKey(audio, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE);
                    return;
                case "media_next":
                    dispatchMediaKey(audio, KeyEvent.KEYCODE_MEDIA_NEXT);
                    return;
                case "media_prev":
                    dispatchMediaKey(audio, KeyEvent.KEYCODE_MEDIA_PREVIOUS);
                    return;
                default:
                    break;
            }
        }

        final TouchAirAccessibilityService svc = instance;
        if (svc == null) return;
        final String resolvedPin = (extraPin != null && !extraPin.trim().isEmpty())
            ? extraPin.trim()
            : getUnlockPin(context != null ? context : svc);

        mainHandler.post(() -> {
            switch (action) {
                case "home":
                    svc.performGlobalAction(GLOBAL_ACTION_HOME);
                    break;
                case "back":
                case "browser_back":
                    svc.performGlobalAction(GLOBAL_ACTION_BACK);
                    break;
                case "recents":
                    svc.performGlobalAction(GLOBAL_ACTION_RECENTS);
                    break;
                case "notifications":
                    svc.performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS);
                    break;
                case "split_screen":
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                        svc.performGlobalAction(GLOBAL_ACTION_TOGGLE_SPLIT_SCREEN);
                    }
                    break;
                case "screenshot":
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        svc.performGlobalAction(GLOBAL_ACTION_TAKE_SCREENSHOT);
                    }
                    break;
                case "lock_screen":
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        svc.performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN);
                    }
                    break;
                case "unlock_tablet":
                    svc.performAutoUnlock(context != null ? context : svc, resolvedPin);
                    break;
                case "toggle_laser":
                    laserMode = !laserMode;
                    svc.showCursorOnMain(false);
                    break;
                case "drag_lock":
                case "draw_mode":
                    if (!dragLocked) {
                        dragLocked = true;
                        dragStartX = cursorX;
                        dragStartY = cursorY;
                        pointerDown(-1f, -1f);
                    } else {
                        dragLocked = false;
                        pointerUp(-1f, -1f);
                        svc.showCursorOnMain(true);
                    }
                    break;
                case "left_click":
                    if (dragLocked) {
                        dragLocked = false;
                        pointerUp(-1f, -1f);
                        svc.showCursorOnMain(true);
                    } else if (!pointerPressed) {
                        svc.showCursorOnMain(true);
                        svc.performTapAtCursor(42);
                    }
                    break;
                case "double_click":
                    svc.showCursorOnMain(true);
                    svc.performDoubleTapAtCursor();
                    break;
                case "right_click":
                    // Long press at cursor opens context menus across Android apps
                    svc.showCursorOnMain(true);
                    svc.performTapAtCursor(550);
                    break;
                case "zoom_in":
                    svc.showCursorOnMain(true);
                    svc.performPinchZoom(true);
                    break;
                case "zoom_out":
                    svc.showCursorOnMain(true);
                    svc.performPinchZoom(false);
                    break;
                case "scroll_up":
                    svc.performSwipe(cursorX, Math.min(0.85f, Math.max(0.2f, cursorY - 0.16f)), cursorX, Math.min(0.92f, cursorY + 0.22f), 220);
                    break;
                case "scroll_down":
                    svc.performSwipe(cursorX, Math.min(0.92f, Math.max(0.25f, cursorY + 0.16f)), cursorX, Math.max(0.08f, cursorY - 0.22f), 220);
                    break;
                case "slide_next":
                case "next_tab":
                case "browser_forward":
                    svc.performSwipe(0.82f, 0.5f, 0.18f, 0.5f, 200);
                    break;
                case "slide_prev":
                case "prev_tab":
                    svc.performSwipe(0.18f, 0.5f, 0.82f, 0.5f, 200);
                    break;
                case "custom_shortcut":
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                        svc.performGlobalAction(GLOBAL_ACTION_QUICK_SETTINGS);
                    }
                    break;
                case "nah_popup":
                    svc.showSystemNahBanner(nahEffectJson);
                    break;
                default:
                    break;
            }
        });
    }

    private static void dispatchMediaKey(AudioManager audio, int keyCode) {
        audio.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, keyCode));
        audio.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, keyCode));
    }

    private void dispatchScrollAtCursor(double accX, double accY) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) {
            synchronized (scrollLock) {
                scrollInFlight = false;
            }
            return;
        }
        Point size = getRealScreenSize();
        float[] pt = resolveCursorScreenPx(cursorX, cursorY);
        float cx = Math.max(size.x * 0.12f, Math.min(size.x * 0.88f, pt[0]));
        float cy = Math.max(size.y * 0.16f, Math.min(size.y * 0.84f, pt[1]));

        double absX = Math.abs(accX);
        double absY = Math.abs(accY);
        float distX = 0f;
        float distY = 0f;

        boolean allowBoth = Math.min(absX, absY) >= Math.max(absX, absY) * 0.38;
        if (allowBoth || absY >= absX) {
            float magY = (float) Math.max(68.0, Math.min(size.y * 0.44, absY * 5.0));
            // Positive scroll dy = scroll page down = finger drags upward on Android screen
            distY = accY > 0 ? -magY : magY;
        }
        if (allowBoth || absX > absY) {
            float magX = (float) Math.max(68.0, Math.min(size.x * 0.44, absX * 5.0));
            distX = accX > 0 ? -magX : magX;
        }

        float endX = Math.max(24f, Math.min(size.x - 24f, cx + distX));
        float endY = Math.max(24f, Math.min(size.y - 24f, cy + distY));
        double totalPx = Math.hypot(endX - cx, endY - cy);
        long durationMs = Math.max(82L, Math.min(148L, Math.round(78.0 + totalPx * 0.13)));

        Path path = new Path();
        path.moveTo(cx, cy);
        path.lineTo(endX, endY);
        GestureDescription.Builder builder = new GestureDescription.Builder();
        builder.addStroke(new GestureDescription.StrokeDescription(path, 0, durationMs));

        final GestureResultCallback cb = new GestureResultCallback() {
            private void onDone() {
                boolean hasMore;
                synchronized (scrollLock) {
                    scrollInFlight = false;
                    hasMore = Math.abs(pendingScrollX) >= 2.5 || Math.abs(pendingScrollY) >= 2.5;
                }
                if (hasMore) {
                    mainHandler.post(() -> flushPendingScroll(TouchAirAccessibilityService.this));
                }
            }

            @Override
            public void onCompleted(GestureDescription gestureDescription) {
                onDone();
            }

            @Override
            public void onCancelled(GestureDescription gestureDescription) {
                onDone();
            }
        };

        boolean dispatched = dispatchGesture(builder.build(), cb, null);
        if (!dispatched) {
            synchronized (scrollLock) {
                scrollInFlight = false;
            }
        }
    }

    private void performTapAtCursor(long durationMs) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;
        float[] pt = resolveCursorScreenPx(cursorX, cursorY);
        Path path = new Path();
        path.moveTo(pt[0], pt[1]);
        GestureDescription.Builder builder = new GestureDescription.Builder();
        builder.addStroke(new GestureDescription.StrokeDescription(path, 0, durationMs));
        dispatchGesture(builder.build(), null, null);
    }

    private void performDoubleTapAtCursor() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;
        float[] pt = resolveCursorScreenPx(cursorX, cursorY);
        Path p1 = new Path();
        p1.moveTo(pt[0], pt[1]);
        Path p2 = new Path();
        p2.moveTo(pt[0], pt[1]);
        GestureDescription.Builder builder = new GestureDescription.Builder();
        builder.addStroke(new GestureDescription.StrokeDescription(p1, 0, 40));
        builder.addStroke(new GestureDescription.StrokeDescription(p2, 105, 40));
        dispatchGesture(builder.build(), null, null);
    }

    private void performPinchZoom(boolean zoomIn) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;
        Point size = getRealScreenSize();
        float[] pt = resolveCursorScreenPx(cursorX, cursorY);
        float cx = Math.max(size.x * 0.25f, Math.min(size.x * 0.75f, pt[0]));
        float cy = Math.max(size.y * 0.25f, Math.min(size.y * 0.75f, pt[1]));
        float near = Math.min(size.x, size.y) * 0.05f;
        float far = Math.min(size.x, size.y) * 0.20f;

        float startOff = zoomIn ? near : far;
        float endOff = zoomIn ? far : near;

        Path finger1 = new Path();
        finger1.moveTo(cx - startOff, cy - startOff * 0.5f);
        finger1.lineTo(cx - endOff, cy - endOff * 0.5f);

        Path finger2 = new Path();
        finger2.moveTo(cx + startOff, cy + startOff * 0.5f);
        finger2.lineTo(cx + endOff, cy + endOff * 0.5f);

        GestureDescription.Builder builder = new GestureDescription.Builder();
        builder.addStroke(new GestureDescription.StrokeDescription(finger1, 0, 240));
        builder.addStroke(new GestureDescription.StrokeDescription(finger2, 0, 240));
        dispatchGesture(builder.build(), null, null);
    }

    private void performSwipe(float x1, float y1, float x2, float y2, long durationMs) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;
        float[] p1 = resolveCursorScreenPx(x1, y1);
        float[] p2 = resolveCursorScreenPx(x2, y2);
        if (Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) < 4f) {
            performTapAtCursor(42);
            return;
        }
        Path path = new Path();
        path.moveTo(p1[0], p1[1]);
        path.lineTo(p2[0], p2[1]);
        GestureDescription.Builder builder = new GestureDescription.Builder();
        builder.addStroke(new GestureDescription.StrokeDescription(path, 0, durationMs));
        dispatchGesture(builder.build(), null, null);
    }

    private void performTapAtPx(float px, float py, long durationMs) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;
        Path path = new Path();
        path.moveTo(px, py);
        GestureDescription.Builder builder = new GestureDescription.Builder();
        builder.addStroke(new GestureDescription.StrokeDescription(path, 0, durationMs));
        dispatchGesture(builder.build(), null, null);
    }

    private List<AccessibilityNodeInfo> collectAllAccessibleNodes() {
        List<AccessibilityNodeInfo> all = new ArrayList<>();
        ArrayDeque<AccessibilityNodeInfo> priorityQueue = new ArrayDeque<>();
        ArrayDeque<AccessibilityNodeInfo> otherQueue = new ArrayDeque<>();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                List<AccessibilityWindowInfo> windows = getWindows();
                if (windows != null) {
                    for (AccessibilityWindowInfo win : windows) {
                        if (win == null) continue;
                        AccessibilityNodeInfo root = win.getRoot();
                        if (root == null) continue;
                        CharSequence pkgCs = root.getPackageName();
                        String pkg = pkgCs != null ? pkgCs.toString().toLowerCase(Locale.US) : "";
                        boolean isKeyguardWin = pkg.contains("systemui")
                            || pkg.contains("keyguard")
                            || pkg.contains("lockscreen")
                            || win.getType() == AccessibilityWindowInfo.TYPE_SYSTEM;
                        if (isKeyguardWin) {
                            priorityQueue.add(root);
                        } else {
                            otherQueue.add(root);
                        }
                    }
                }
            }
            if (priorityQueue.isEmpty() && otherQueue.isEmpty()) {
                AccessibilityNodeInfo active = getRootInActiveWindow();
                if (active != null) {
                    priorityQueue.add(active);
                }
            }

            ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
            queue.addAll(priorityQueue);
            queue.addAll(otherQueue);

            int visited = 0;
            while (!queue.isEmpty() && visited < 1600) {
                AccessibilityNodeInfo node = queue.poll();
                if (node == null) continue;
                visited++;
                all.add(node);
                int count = node.getChildCount();
                for (int i = 0; i < count; i++) {
                    AccessibilityNodeInfo child = node.getChild(i);
                    if (child != null) {
                        queue.add(child);
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return all;
    }

    /**
     * Taps a lock screen keyguard node using a real physical touch gesture first (Android SystemUI
     * NumPadKey on Samsung One UI, Xiaomi HyperOS/MIUI, and Android 12-15 often ignores ACTION_CLICK).
     */
    private boolean tapKeyguardNode(AccessibilityNodeInfo node) {
        if (node == null) return false;
        try {
            Rect bounds = new Rect();
            node.getBoundsInScreen(bounds);
            if (!bounds.isEmpty() && bounds.width() > 6 && bounds.height() > 6) {
                performTapAtPx(bounds.exactCenterX(), bounds.exactCenterY(), 55);
                return true;
            }
            if (node.isClickable() && node.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                return true;
            }
            AccessibilityNodeInfo parent = node.getParent();
            int depth = 0;
            while (parent != null && depth < 3) {
                Rect pBounds = new Rect();
                parent.getBoundsInScreen(pBounds);
                if (!pBounds.isEmpty() && pBounds.width() > 6 && pBounds.height() > 6) {
                    performTapAtPx(pBounds.exactCenterX(), pBounds.exactCenterY(), 55);
                    return true;
                }
                if (parent.isClickable() && parent.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                    return true;
                }
                parent = parent.getParent();
                depth++;
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    private AccessibilityNodeInfo findKeypadDigitNode(List<AccessibilityNodeInfo> nodes, char digit) {
        String dStr = String.valueOf(digit);
        String idExact1 = "key" + digit;
        String idExact2 = "digit_" + digit;
        String idExact3 = "pin_key_" + digit;
        String idExact4 = "num" + digit;
        String idExact5 = "btn_" + digit;
        String idExact6 = "button_" + digit;
        Point screen = getRealScreenSize();
        float minKeypadY = screen.y * 0.22f;

        AccessibilityNodeInfo bestNode = null;
        int bestScore = -1;

        for (AccessibilityNodeInfo node : nodes) {
            if (node == null || !node.isVisibleToUser()) continue;
            Rect bounds = new Rect();
            node.getBoundsInScreen(bounds);
            if (bounds.isEmpty() || bounds.width() < 8 || bounds.height() < 8) continue;
            // Ignore huge full-screen containers or top status-bar/clock digits
            if (bounds.width() > screen.x * 0.55f || bounds.height() > screen.y * 0.35f) continue;

            CharSequence pkgCs = node.getPackageName();
            String pkg = pkgCs != null ? pkgCs.toString().toLowerCase(Locale.US) : "";
            boolean isSysUi = pkg.contains("systemui") || pkg.contains("keyguard") || pkg.contains("lockscreen");
            boolean inKeypadArea = bounds.centerY() >= minKeypadY;

            String resId = node.getViewIdResourceName();
            int score = 0;
            if (resId != null) {
                String lowerId = resId.toLowerCase(Locale.US);
                if (lowerId.contains("clock") || lowerId.contains("time") || lowerId.contains("date") || lowerId.contains("battery")) {
                    continue;
                }
                if (lowerId.endsWith("/" + idExact1) || lowerId.endsWith(":id/" + idExact1)
                    || lowerId.endsWith("/" + idExact2) || lowerId.endsWith("/" + idExact3)
                    || lowerId.endsWith("/" + idExact4) || lowerId.endsWith("/" + idExact5)
                    || lowerId.endsWith("/" + idExact6)) {
                    score = 100;
                }
            }

            if (score == 0) {
                CharSequence textCs = node.getText();
                if (textCs != null && textCs.toString().trim().equals(dStr)) {
                    score = inKeypadArea ? 60 : 20;
                }
            }
            if (score == 0) {
                CharSequence descCs = node.getContentDescription();
                if (descCs != null) {
                    String desc = descCs.toString().trim();
                    // Check exact digit or digit followed by space, comma, or newline (char 10)
                    if (desc.equals(dStr)
                        || desc.startsWith(dStr + " ")
                        || desc.startsWith(dStr + ",")
                        || desc.startsWith(dStr + (char) 10)) {
                        score = inKeypadArea ? 55 : 15;
                    }
                }
            }

            if (score <= 0) continue;
            if (isSysUi) score += 25;
            if (node.isClickable()) score += 12;
            String cls = node.getClassName() != null ? node.getClassName().toString() : "";
            if (cls.contains("Button") || cls.contains("NumPadKey") || cls.contains("Key")) {
                score += 10;
            }
            if (inKeypadArea) score += 8;

            if (score > bestScore) {
                bestScore = score;
                bestNode = node;
            }
        }
        return bestNode;
    }

    private AccessibilityNodeInfo findLockConfirmNode(List<AccessibilityNodeInfo> nodes) {
        Point screen = getRealScreenSize();
        AccessibilityNodeInfo best = null;
        int bestScore = -1;

        for (AccessibilityNodeInfo node : nodes) {
            if (node == null || !node.isVisibleToUser()) continue;
            Rect bounds = new Rect();
            node.getBoundsInScreen(bounds);
            if (bounds.isEmpty() || bounds.width() < 8 || bounds.height() < 8) continue;

            int score = 0;
            String resId = node.getViewIdResourceName();
            if (resId != null) {
                String lower = resId.toLowerCase(Locale.US);
                if (lower.contains("key_enter") || lower.contains("klondike_enter") || lower.contains("pin_ok")
                    || lower.contains("ok_button") || lower.contains("confirm") || lower.endsWith("/enter")
                    || lower.endsWith("/ok") || lower.endsWith("/done")) {
                    score = 100;
                }
            }
            if (score == 0) {
                CharSequence textCs = node.getText();
                String t = textCs != null ? textCs.toString().trim().toLowerCase(Locale.US) : "";
                CharSequence descCs = node.getContentDescription();
                String d = descCs != null ? descCs.toString().trim().toLowerCase(Locale.US) : "";
                if (t.equals("ok") || t.equals("tamam") || t.equals("enter") || t.equals("done")
                    || t.equals("bitti") || t.equals("ileri") || t.equals("next") || t.equals("onayla")
                    || t.equals("✓") || t.equals("✔") || t.equals("↵") || t.equals("→")
                    || d.contains("enter") || d.contains("tamam") || d.contains("confirm") || d.equals("ok")
                    || d.contains("done") || d.contains("onayla") || d.contains("giriş") || d.contains("giris")
                    || d.contains("submit")) {
                    score = 60;
                }
            }
            if (score <= 0) continue;
            if (bounds.centerY() >= screen.y * 0.25f) score += 15;
            if (node.isClickable()) score += 10;
            if (score > bestScore) {
                bestScore = score;
                best = node;
            }
        }
        return best;
    }

    private AccessibilityNodeInfo findLockPasswordField(List<AccessibilityNodeInfo> nodes) {
        for (AccessibilityNodeInfo node : nodes) {
            if (node == null || !node.isVisibleToUser()) continue;
            String cls = node.getClassName() != null ? node.getClassName().toString() : "";
            String resId = node.getViewIdResourceName();
            String lowerId = resId != null ? resId.toLowerCase(Locale.US) : "";
            if (lowerId.contains("passwordentry") || lowerId.contains("pinentry")
                || ((node.isEditable() || cls.contains("EditText")) && (node.isPassword() || cls.contains("EditText")))) {
                return node;
            }
        }
        return null;
    }

    private void runUnlockPinPollAttempt(final KeyguardManager km, final String cleanPin, final int attempt) {
        try {
            if (km != null && !km.isKeyguardLocked()) {
                return; // Already unlocked!
            }
            List<AccessibilityNodeInfo> nodes = collectAllAccessibleNodes();
            boolean allDigits = true;
            for (int i = 0; i < cleanPin.length(); i++) {
                if (!Character.isDigit(cleanPin.charAt(i))) {
                    allDigits = false;
                    break;
                }
            }

            AccessibilityNodeInfo firstDigitNode = allDigits && cleanPin.length() > 0
                ? findKeypadDigitNode(nodes, cleanPin.charAt(0))
                : null;
            AccessibilityNodeInfo pwdField = findLockPasswordField(nodes);

            // If keypad / password field is NOT on screen yet, swipe up and retry
            if (firstDigitNode == null && pwdField == null) {
                if (attempt == 0 || attempt == 2) {
                    performSwipe(0.50f, 0.86f, 0.50f, 0.20f, 320);
                }
                if (attempt < 6) {
                    mainHandler.postDelayed(() -> runUnlockPinPollAttempt(km, cleanPin, attempt + 1), 460L);
                }
                return;
            }

            // Alphanumeric password OR EditText when numeric keypad buttons aren't exposed
            if ((!allDigits || firstDigitNode == null) && pwdField != null) {
                try {
                    pwdField.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
                    Bundle args = new Bundle();
                    args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, cleanPin);
                    boolean textSet = pwdField.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
                    if (textSet) {
                        mainHandler.postDelayed(() -> {
                            List<AccessibilityNodeInfo> latest = collectAllAccessibleNodes();
                            AccessibilityNodeInfo confirm = findLockConfirmNode(latest);
                            if (confirm != null) {
                                tapKeyguardNode(confirm);
                            }
                        }, 260L);
                        return;
                    }
                } catch (Exception ignored) {
                }
            }

            // Numeric PIN keypad sequential physical tapping
            if (allDigits && firstDigitNode != null) {
                final long stepDelayMs = 230L;
                for (int i = 0; i < cleanPin.length(); i++) {
                    final char digit = cleanPin.charAt(i);
                    mainHandler.postDelayed(() -> {
                        List<AccessibilityNodeInfo> currentNodes = collectAllAccessibleNodes();
                        AccessibilityNodeInfo keyNode = findKeypadDigitNode(currentNodes, digit);
                        if (keyNode != null) {
                            tapKeyguardNode(keyNode);
                        }
                    }, i * stepDelayMs);
                }

                // Tap Confirm / Enter / OK button if keyguard is still locked after entering all digits
                long confirmDelay = cleanPin.length() * stepDelayMs + 280L;
                mainHandler.postDelayed(() -> {
                    try {
                        if (km != null && !km.isKeyguardLocked()) return;
                        List<AccessibilityNodeInfo> latest = collectAllAccessibleNodes();
                        AccessibilityNodeInfo confirm = findLockConfirmNode(latest);
                        if (confirm != null) {
                            tapKeyguardNode(confirm);
                        }
                    } catch (Exception ignored) {
                    }
                }, confirmDelay);
            }
        } catch (Exception ignored) {
        }
    }

    @SuppressWarnings("deprecation")
    private void performAutoUnlock(Context context, String pin) {
        try {
            // 1. Wake screen immediately so keyguard becomes interactive
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                try {
                    PowerManager.WakeLock wl = pm.newWakeLock(
                        PowerManager.FULL_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP | PowerManager.ON_AFTER_RELEASE,
                        "AsafAir::UnlockWake"
                    );
                    wl.acquire(7000L);
                } catch (Exception ignored) {
                    try {
                        PowerManager.WakeLock wl2 = pm.newWakeLock(
                            PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP | PowerManager.ON_AFTER_RELEASE,
                            "AsafAir::UnlockWake"
                        );
                        wl2.acquire(7000L);
                    } catch (Exception ignored2) {
                    }
                }
            }

            final KeyguardManager km = (KeyguardManager) context.getSystemService(Context.KEYGUARD_SERVICE);
            final boolean isLocked = km == null || km.isKeyguardLocked();
            if (!isLocked) {
                return;
            }

            final String cleanPin = pin != null ? pin.trim() : "";
            if (cleanPin.isEmpty()) {
                // Still swipe up to reveal lock screen if user hasn't set a PIN yet
                mainHandler.postDelayed(() -> performSwipe(0.50f, 0.86f, 0.50f, 0.20f, 320), 460L);
                return;
            }

            // 2. Smart polling state machine: checks if PIN pad is already visible before swiping,
            // swipes up cleanly if still on clock screen, retries up to 6 times, and taps digits physically!
            mainHandler.postDelayed(() -> runUnlockPinPollAttempt(km, cleanPin, 0), 480L);
        } catch (Exception ignored) {
        }
    }

    private static String classifyAppCategory(String pkg, String label) {
        String p = pkg.toLowerCase(Locale.US);
        String l = label.toLowerCase(Locale.US);
        if (p.contains("notes") || p.contains("keep") || p.contains("memo") || p.contains("onenote")
            || p.contains("notion") || p.contains("evernote") || p.contains("goodnotes")
            || p.contains("notepad") || p.contains("docs") || p.contains("word")
            || l.contains("notlar") || l.contains("note") || l.contains("keep")) {
            return "notes";
        }
        if (p.contains("youtube") || p.contains("spotify") || p.contains("netflix") || p.contains("disney")
            || p.contains("twitch") || p.contains("music") || p.contains("gallery") || p.contains("photos")
            || p.contains("video") || p.contains("primevideo") || p.contains("camera")
            || l.contains("galeri") || l.contains("kamera") || l.contains("müzik") || l.contains("muzik")) {
            return "media";
        }
        if (p.contains("whatsapp") || p.contains("telegram") || p.contains("instagram") || p.contains("discord")
            || p.contains("tiktok") || p.contains("messenger") || p.contains("twitter") || p.contains("zoom")
            || p.contains("teams") || p.contains("tachyon") || p.contains("meetings")) {
            return "social";
        }
        if (p.contains("googlequicksearchbox") || p.contains("chrome") || p.contains("sbrowser")
            || p.contains("firefox") || p.contains("emmx") || p.contains("gm") || p.contains("maps")
            || p.contains("vending") || p.contains("settings") || l.contains("ayarlar")) {
            return "core";
        }
        if (p.contains("files") || p.contains("myfiles") || p.contains("documentsui") || p.contains("calc")
            || p.contains("calendar") || p.contains("clock") || p.contains("deskclock") || p.contains("translate")
            || l.contains("dosya") || l.contains("hesap") || l.contains("takvim") || l.contains("saat")) {
            return "tools";
        }
        return "other";
    }

    private static int getAppPriority(String pkg, String label) {
        String p = pkg.toLowerCase(Locale.US);
        String l = label.toLowerCase(Locale.US);
        if (p.equals("com.google.android.googlequicksearchbox")) return 1;
        if (p.equals("com.android.chrome")) return 2;
        if (p.equals("com.google.android.youtube")) return 3;
        if (p.equals("com.whatsapp") || p.equals("com.whatsapp.w4b")) return 4;
        if (p.contains("samsung.android.app.notes") || p.equals("com.google.android.keep")
            || p.contains("miui.notes") || p.contains("onenote") || p.equals("notion.id")
            || l.equals("notlar") || l.equals("notes")) return 5;
        if (p.equals("com.spotify.music")) return 6;
        if (p.contains("gallery") || p.equals("com.google.android.apps.photos")) return 7;
        if (p.equals("com.android.settings")) return 8;
        if (p.equals("com.netflix.mediaclient")) return 9;
        if (p.equals("com.google.android.gm")) return 10;
        if (p.equals("com.google.android.apps.maps")) return 11;
        if (p.contains("myfiles") || p.contains("nbu.files") || p.contains("documentsui")) return 12;
        if (p.contains("telegram") || p.contains("instagram")) return 13;
        if (p.contains("calc") || p.contains("calendar") || p.contains("camera")) return 14;
        return 50;
    }

    public static String getInstalledLaunchableAppsJson(Context context) {
        JSONArray arr = new JSONArray();
        if (context == null) return arr.toString();
        try {
            PackageManager pm = context.getPackageManager();
            String selfPkg = context.getPackageName();
            Intent queryIntent = new Intent(Intent.ACTION_MAIN, null);
            queryIntent.addCategory(Intent.CATEGORY_LAUNCHER);
            List<ResolveInfo> resolved = pm.queryIntentActivities(queryIntent, 0);
            Map<String, String> unique = new LinkedHashMap<>();
            if (resolved != null) {
                for (ResolveInfo ri : resolved) {
                    if (ri == null || ri.activityInfo == null) continue;
                    String pkg = ri.activityInfo.packageName;
                    if (pkg == null || pkg.isEmpty() || pkg.equals(selfPkg)) continue;
                    if (unique.containsKey(pkg)) continue;
                    CharSequence labelCs = ri.loadLabel(pm);
                    String label = labelCs != null ? labelCs.toString().trim() : "";
                    if (label.isEmpty()) label = pkg;
                    unique.put(pkg, label);
                }
            }

            List<Map.Entry<String, String>> entries = new ArrayList<>(unique.entrySet());
            Collections.sort(entries, (a, b) -> {
                int pa = getAppPriority(a.getKey(), a.getValue());
                int pb = getAppPriority(b.getKey(), b.getValue());
                if (pa != pb) return Integer.compare(pa, pb);
                return a.getValue().compareToIgnoreCase(b.getValue());
            });

            int limit = Math.min(entries.size(), 180);
            for (int i = 0; i < limit; i++) {
                Map.Entry<String, String> e = entries.get(i);
                JSONObject obj = new JSONObject();
                obj.put("packageName", e.getKey());
                obj.put("label", e.getValue());
                obj.put("category", classifyAppCategory(e.getKey(), e.getValue()));
                arr.put(obj);
            }
        } catch (Exception ignored) {
        }
        return arr.toString();
    }

    private static String[] getAliasPackageCandidates(String aliasKey) {
        if (aliasKey == null) return new String[0];
        switch (aliasKey.toLowerCase(Locale.US)) {
            case "google":
                return new String[] {
                    "com.google.android.googlequicksearchbox",
                    "com.android.chrome"
                };
            case "chrome":
                return new String[] {
                    "com.android.chrome",
                    "com.sec.android.app.sbrowser",
                    "org.mozilla.firefox",
                    "com.microsoft.emmx"
                };
            case "youtube":
                return new String[] {
                    "com.google.android.youtube",
                    "com.google.android.apps.youtube.kids",
                    "app.revanced.android.youtube"
                };
            case "whatsapp":
                return new String[] {
                    "com.whatsapp",
                    "com.whatsapp.w4b"
                };
            case "notes":
                return new String[] {
                    "com.samsung.android.app.notes",
                    "com.google.android.keep",
                    "com.miui.notes",
                    "com.microsoft.office.onenote",
                    "notion.id",
                    "com.sec.android.app.memo",
                    "com.huawei.notepad",
                    "com.coloros.note",
                    "com.oneplus.note",
                    "com.evernote",
                    "com.google.android.apps.docs.editors.docs"
                };
            case "spotify":
                return new String[] {
                    "com.spotify.music",
                    "com.google.android.apps.youtube.music"
                };
            case "gallery":
                return new String[] {
                    "com.sec.android.gallery3d",
                    "com.google.android.apps.photos",
                    "com.miui.gallery",
                    "com.coloros.gallery3d",
                    "com.android.gallery3d"
                };
            case "settings":
                return new String[] {
                    "com.android.settings"
                };
            case "files":
                return new String[] {
                    "com.sec.android.app.myfiles",
                    "com.google.android.apps.nbu.files",
                    "com.mi.android.globalFileexplorer",
                    "com.android.documentsui",
                    "com.google.android.documentsui"
                };
            case "calculator":
                return new String[] {
                    "com.sec.android.app.popupcalculator",
                    "com.google.android.calculator",
                    "com.miui.calculator",
                    "com.android.calculator2"
                };
            case "calendar":
                return new String[] {
                    "com.samsung.android.calendar",
                    "com.google.android.calendar",
                    "com.android.calendar"
                };
            case "camera":
                return new String[] {
                    "com.sec.android.app.camera",
                    "com.google.android.GoogleCamera",
                    "com.android.camera",
                    "com.android.camera2"
                };
            case "gmail":
                return new String[] {
                    "com.google.android.gm",
                    "com.samsung.android.email.provider",
                    "com.microsoft.office.outlook"
                };
            case "maps":
                return new String[] {
                    "com.google.android.apps.maps",
                    "ru.yandex.yandexmaps"
                };
            case "telegram":
                return new String[] {
                    "org.telegram.messenger",
                    "org.telegram.messenger.web",
                    "org.thunderdog.challegram"
                };
            case "instagram":
                return new String[] {
                    "com.instagram.android"
                };
            case "netflix":
                return new String[] {
                    "com.netflix.mediaclient"
                };
            default:
                return new String[0];
        }
    }

    private static String[] getAliasKeywords(String aliasKey) {
        if (aliasKey == null || aliasKey.trim().isEmpty()) return new String[0];
        String key = aliasKey.trim().toLowerCase(Locale.US);
        switch (key) {
            case "notes":
                return new String[] { "notlar", "notes", "note", "keep", "memo", "onenote", "notion" };
            case "gallery":
                return new String[] { "galeri", "gallery", "fotoğraf", "fotograf", "photos" };
            case "settings":
                return new String[] { "ayarlar", "settings" };
            case "files":
                return new String[] { "dosya", "files", "my files" };
            case "calculator":
                return new String[] { "hesap", "calculator", "calc" };
            case "calendar":
                return new String[] { "takvim", "calendar" };
            case "camera":
                return new String[] { "kamera", "camera" };
            default:
                return new String[] { key };
        }
    }

    public static boolean launchApp(Context context, String packageName, String fallbackQuery) {
        if (context == null) return false;
        try {
            PackageManager pm = context.getPackageManager();
            Intent launchIntent = null;

            if (packageName != null && !packageName.trim().isEmpty()) {
                launchIntent = pm.getLaunchIntentForPackage(packageName.trim());
            }

            if (launchIntent == null && fallbackQuery != null && !fallbackQuery.trim().isEmpty()) {
                for (String cand : getAliasPackageCandidates(fallbackQuery.trim())) {
                    launchIntent = pm.getLaunchIntentForPackage(cand);
                    if (launchIntent != null) break;
                }
            }

            if (launchIntent == null && fallbackQuery != null && !fallbackQuery.trim().isEmpty()) {
                String[] keywords = getAliasKeywords(fallbackQuery);
                Intent queryIntent = new Intent(Intent.ACTION_MAIN, null);
                queryIntent.addCategory(Intent.CATEGORY_LAUNCHER);
                List<ResolveInfo> resolved = pm.queryIntentActivities(queryIntent, 0);
                if (resolved != null) {
                    outer:
                    for (String kw : keywords) {
                        for (ResolveInfo ri : resolved) {
                            if (ri == null || ri.activityInfo == null) continue;
                            String pkg = ri.activityInfo.packageName;
                            if (pkg == null || pkg.equals(context.getPackageName())) continue;
                            CharSequence labelCs = ri.loadLabel(pm);
                            String label = labelCs != null ? labelCs.toString().toLowerCase(Locale.US) : "";
                            if (label.contains(kw) || pkg.toLowerCase(Locale.US).contains(kw)) {
                                launchIntent = pm.getLaunchIntentForPackage(pkg);
                                if (launchIntent != null) break outer;
                            }
                        }
                    }
                }
            }

            if (launchIntent == null) {
                return false;
            }

            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
            final Intent finalIntent = launchIntent;
            final Context appCtx = context.getApplicationContext();
            mainHandler.post(() -> {
                try {
                    appCtx.startActivity(finalIntent);
                } catch (Exception ignored) {
                }
            });
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }
}
`;

  fs.writeFileSync(path.join(packageDir, 'TouchAirAccessibilityService.java'), serviceCode, 'utf8');
  console.log('Created TouchAirAccessibilityService.java (full-screen dark green cursor overlay + exact Android gestures).');
}

function writeLanTransportJava(packageDir, packageLine) {
  const lanCode = `${packageLine}

import android.content.Context;
import android.net.wifi.WifiManager;
import android.os.Build;
import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Pure-Java zero-dependency Tailscale + Wi-Fi LAN transport for AsafAir Android APKs:
 * - Tablet APK binds TCP 0.0.0.0:8765 (both Tailscale tun0 100.64.0.0/10 and Wi-Fi LAN simultaneously)
 *   plus UDP discovery responder 0.0.0.0:8766 (answers both Wi-Fi broadcasts and Tailscale unicast probes).
 * - Phone APK discovers Tablets over Wi-Fi broadcast AND probes known Tailscale IPs / MagicDNS names in parallel.
 */
public class TouchAirLanTransport {
    public static final int TCP_PORT = 8765;
    public static final int UDP_DISCOVERY_PORT = 8766;
    private static final String DISCOVER_QUERY = "TOUCHAIR_DISCOVER_V1";
    private static final String DISCOVER_PREFIX_V2 = "TOUCHAIR_HOST_V2|";
    private static final String DISCOVER_PREFIX_V1 = "TOUCHAIR_HOST_V1|";

    public interface Listener {
        void onMessage(String jsonMessage);
        void onStateChanged(String status, String detail);
        void onHostsDiscovered(String hostsJsonArray);
    }

    private static class PeerConnection {
        final String id;
        final Socket socket;
        final BufferedWriter writer;
        String role = "phone";
        String name = "Telefon";
        final long connectedAt = System.currentTimeMillis();

        PeerConnection(Socket socket) throws Exception {
            this.id = UUID.randomUUID().toString();
            this.socket = socket;
            this.writer = new BufferedWriter(new OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8));
        }

        synchronized void sendLine(String json) {
            try {
                writer.write(json.replace("\\n", " ").replace("\\r", " "));
                writer.write("\\n");
                writer.flush();
            } catch (Exception ignored) {
            }
        }

        void closeQuietly() {
            try { socket.close(); } catch (Exception ignored) {}
        }
    }

    private final Context appContext;
    private final Listener listener;
    private volatile long lastWebViewCursorSyncMs = 0L;
    private final ExecutorService sendExecutor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "AsafAir-LanSend");
        t.setDaemon(true);
        return t;
    });

    private volatile boolean serverRunning = false;
    private ServerSocket serverSocket;
    private DatagramSocket discoverySocket;
    private WifiManager.MulticastLock multicastLock;
    private final CopyOnWriteArrayList<PeerConnection> serverPeers = new CopyOnWriteArrayList<>();
    private volatile String hostRoomCode = "";
    private volatile String hostDeviceName = "Tablet";
    private final String hostId = "host-" + UUID.randomUUID().toString().substring(0, 8);

    private volatile boolean clientRunning = false;
    private volatile Socket clientSocket;
    private volatile BufferedWriter clientWriter;

    public TouchAirLanTransport(Context context, Listener listener) {
        this.appContext = context != null ? context.getApplicationContext() : null;
        this.listener = listener;
    }

    /**
     * Checks whether an IPv4 address belongs to Tailscale's CGNAT range (100.64.0.0/10: 100.64.x.x - 100.127.x.x).
     */
    public static boolean isTailscaleIp(String ip) {
        if (ip == null || ip.isEmpty()) return false;
        String[] parts = ip.trim().split("\\\\.");
        if (parts.length != 4) return false;
        try {
            int first = Integer.parseInt(parts[0]);
            int second = Integer.parseInt(parts[1]);
            return first == 100 && second >= 64 && second <= 127;
        } catch (NumberFormatException e) {
            return false;
        }
    }

    public static String getLocalNetworkInfoJson() {
        String tailscaleIp = "";
        String wifiIp = "";
        String fallbackIp = "";

        try {
            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            while (ifaces != null && ifaces.hasMoreElements()) {
                NetworkInterface iface = ifaces.nextElement();
                if (!iface.isUp() || iface.isLoopback() || iface.isVirtual()) continue;
                String ifaceName = iface.getName() != null ? iface.getName().toLowerCase() : "";
                Enumeration<InetAddress> addrs = iface.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    InetAddress addr = addrs.nextElement();
                    if (addr instanceof Inet4Address && !addr.isLoopbackAddress()) {
                        String ip = addr.getHostAddress();
                        if (ip == null || ip.isEmpty()) continue;

                        if (isTailscaleIp(ip)) {
                            if (tailscaleIp.isEmpty() || ifaceName.startsWith("tun") || ifaceName.contains("tailscale")) {
                                tailscaleIp = ip;
                            }
                        } else if (ifaceName.startsWith("wlan") || ifaceName.startsWith("ap") || ifaceName.startsWith("eth")) {
                            if (wifiIp.isEmpty()) {
                                wifiIp = ip;
                            }
                        } else if (fallbackIp.isEmpty()) {
                            fallbackIp = ip;
                        }
                    }
                }
            }
        } catch (Exception ignored) {
        }

        if (wifiIp.isEmpty() && !fallbackIp.isEmpty()) {
            wifiIp = fallbackIp;
        }

        String primaryIp = !tailscaleIp.isEmpty() ? tailscaleIp : wifiIp;
        JSONObject obj = new JSONObject();
        try {
            obj.put("tailscaleIp", tailscaleIp);
            obj.put("wifiIp", wifiIp);
            obj.put("primaryIp", primaryIp);
            obj.put("port", TCP_PORT);
        } catch (Exception ignored) {
        }
        return obj.toString();
    }

    public static String getLocalIpv4Address() {
        try {
            JSONObject info = new JSONObject(getLocalNetworkInfoJson());
            String primary = info.optString("primaryIp", "");
            if (!primary.isEmpty()) return primary;
        } catch (Exception ignored) {
        }
        return "";
    }

    private void acquireMulticastLock() {
        if (appContext == null) return;
        try {
            if (multicastLock == null) {
                WifiManager wm = (WifiManager) appContext.getSystemService(Context.WIFI_SERVICE);
                if (wm != null) {
                    multicastLock = wm.createMulticastLock("AsafAirLanDiscovery");
                    multicastLock.setReferenceCounted(false);
                }
            }
            if (multicastLock != null && !multicastLock.isHeld()) {
                multicastLock.acquire();
            }
        } catch (Exception ignored) {
        }
    }

    private void releaseMulticastLock() {
        try {
            if (multicastLock != null && multicastLock.isHeld()) {
                multicastLock.release();
            }
        } catch (Exception ignored) {
        }
    }

    public synchronized String startServer(String roomCode, String deviceName) {
        stopClient();
        this.hostRoomCode = roomCode != null ? roomCode.trim().toUpperCase() : "";
        this.hostDeviceName = (deviceName != null && !deviceName.trim().isEmpty())
            ? deviceName.trim()
            : (Build.MODEL != null ? Build.MODEL : "Tablet");

        String ip = getLocalIpv4Address();
        if (serverRunning && serverSocket != null && !serverSocket.isClosed()) {
            emitHostPeers();
            listener.onStateChanged("connected", ip);
            return ip;
        }

        stopServer();
        serverRunning = true;
        acquireMulticastLock();
        TouchAirAccessibilityService.ensureOverlayAttached();

        new Thread(() -> {
            try {
                ServerSocket ss = new ServerSocket();
                ss.setReuseAddress(true);
                ss.bind(new InetSocketAddress("0.0.0.0", TCP_PORT));
                serverSocket = ss;
                listener.onStateChanged("connected", getLocalIpv4Address());
                emitHostPeers();

                while (serverRunning && !ss.isClosed()) {
                    Socket sock = ss.accept();
                    sock.setTcpNoDelay(true);
                    sock.setKeepAlive(true);
                    handleServerClient(sock);
                }
            } catch (Exception e) {
                if (serverRunning) {
                    listener.onStateChanged("error", "Ağ sunucusu başlatılamadı: " + e.getMessage());
                }
            }
        }, "AsafAir-LanServer").start();

        new Thread(this::runDiscoveryResponder, "AsafAir-UdpResponder").start();
        return ip;
    }

    private void runDiscoveryResponder() {
        try {
            DatagramSocket ds = new DatagramSocket(null);
            ds.setReuseAddress(true);
            ds.setBroadcast(true);
            ds.bind(new InetSocketAddress("0.0.0.0", UDP_DISCOVERY_PORT));
            discoverySocket = ds;

            byte[] buf = new byte[512];
            while (serverRunning && !ds.isClosed()) {
                DatagramPacket packet = new DatagramPacket(buf, buf.length);
                ds.receive(packet);
                String msg = new String(packet.getData(), 0, packet.getLength(), StandardCharsets.UTF_8).trim();
                if (DISCOVER_QUERY.equals(msg)) {
                    JSONObject netInfo = new JSONObject(getLocalNetworkInfoJson());
                    String tailscaleIp = netInfo.optString("tailscaleIp", "");
                    String wifiIp = netInfo.optString("wifiIp", "");
                    String senderIp = packet.getAddress() != null ? packet.getAddress().getHostAddress() : "";

                    String preferredIp = isTailscaleIp(senderIp)
                        ? (!tailscaleIp.isEmpty() ? tailscaleIp : wifiIp)
                        : (!wifiIp.isEmpty() ? wifiIp : tailscaleIp);

                    if (!preferredIp.isEmpty()) {
                        String safeName = hostDeviceName.replace("|", " ");
                        String reply = DISCOVER_PREFIX_V2
                            + preferredIp + "|"
                            + TCP_PORT + "|"
                            + hostRoomCode + "|"
                            + safeName + "|"
                            + tailscaleIp + "|"
                            + wifiIp;
                        byte[] out = reply.getBytes(StandardCharsets.UTF_8);
                        DatagramPacket resp = new DatagramPacket(out, out.length, packet.getAddress(), packet.getPort());
                        ds.send(resp);
                    }
                }
            }
        } catch (Exception ignored) {
        }
    }

    private void handleServerClient(Socket sock) {
        new Thread(() -> {
            PeerConnection peer = null;
            try {
                try {
                    sock.setTcpNoDelay(true);
                    sock.setKeepAlive(true);
                } catch (Exception ignored) {
                }
                peer = new PeerConnection(sock);
                serverPeers.add(peer);
                BufferedReader reader = new BufferedReader(new InputStreamReader(sock.getInputStream(), StandardCharsets.UTF_8));
                String line;
                while (serverRunning && (line = reader.readLine()) != null) {
                    String trimmed = line.trim();
                    if (trimmed.isEmpty()) continue;
                    processIncomingOnServer(peer, trimmed);
                }
            } catch (Exception ignored) {
            } finally {
                if (peer != null) {
                    serverPeers.remove(peer);
                    peer.closeQuietly();
                    TouchAirAccessibilityService.setPeerConnected(!serverPeers.isEmpty());
                    emitHostPeers();
                }
            }
        }, "AsafAir-LanPeer").start();
    }

    private void processIncomingOnServer(PeerConnection peer, String rawJson) {
        try {
            JSONObject msg = new JSONObject(rawJson);
            String type = msg.optString("type", "");

            if ("ping".equals(type)) {
                JSONObject pong = new JSONObject();
                pong.put("type", "pong");
                pong.put("ts", msg.optLong("ts", System.currentTimeMillis()));
                peer.sendLine(pong.toString());
                return;
            }

            if ("room:join".equals(type)) {
                String reqCode = msg.optString("roomCode", "").trim().toUpperCase();
                if (!hostRoomCode.isEmpty() && !reqCode.isEmpty() && !hostRoomCode.equals(reqCode)) {
                    JSONObject err = new JSONObject();
                    err.put("type", "error");
                    err.put("message", "Oda kodu eşleşmiyor (Tablet kodu: " + hostRoomCode + ").");
                    peer.sendLine(err.toString());
                    return;
                }
                peer.role = "tablet".equals(msg.optString("role")) ? "tablet" : "phone";
                peer.name = msg.optString("deviceName", "Telefon");

                JSONObject joined = new JSONObject();
                joined.put("type", "room:joined");
                joined.put("roomCode", hostRoomCode);
                joined.put("clientId", peer.id);
                joined.put("peers", buildPeersJsonArray());
                peer.sendLine(joined.toString());

                // Immediately reveal and keep the dark green cursor alive while a controller is paired
                TouchAirAccessibilityService.setPeerConnected(true);
                emitHostPeers();
                return;
            }

            // Execute immediately on native Android AccessibilityService (works over ALL apps even when AsafAir is minimized!)
            switch (type) {
                case "cursor:delta":
                    TouchAirAccessibilityService.moveCursorDelta(msg.optDouble("dx", 0), msg.optDouble("dy", 0));
                    break;
                case "cursor:absolute":
                    TouchAirAccessibilityService.updateCursor(
                        (float) msg.optDouble("x", 0.5),
                        (float) msg.optDouble("y", 0.5)
                    );
                    break;
                case "pointer:down":
                    TouchAirAccessibilityService.pointerDown(
                        msg.has("x") ? (float) msg.optDouble("x", -1) : -1f,
                        msg.has("y") ? (float) msg.optDouble("y", -1) : -1f
                    );
                    break;
                case "pointer:up":
                    TouchAirAccessibilityService.pointerUp(
                        msg.has("x") ? (float) msg.optDouble("x", -1) : -1f,
                        msg.has("y") ? (float) msg.optDouble("y", -1) : -1f
                    );
                    break;
                case "cursor:scroll":
                    TouchAirAccessibilityService.performScrollDelta(msg.optDouble("dx", 0), msg.optDouble("dy", 0));
                    break;
                case "volume:set":
                    TouchAirAccessibilityService.setVolumePercent(appContext, msg.optInt("level", -1));
                    break;
                case "action:trigger":
                    TouchAirAccessibilityService.executeAction(
                        appContext,
                        msg.optString("action", ""),
                        msg.optString("pin", ""),
                        msg.optJSONObject("nahEffect")
                    );
                    break;
                case "text:input":
                    TouchAirAccessibilityService.performTextInput(appContext, msg.optString("text", ""));
                    break;
                case "apps:scan": {
                    final PeerConnection requester = peer;
                    new Thread(() -> {
                        try {
                            String appsArrJson = TouchAirAccessibilityService.getInstalledLaunchableAppsJson(appContext);
                            JSONObject resp = new JSONObject();
                            resp.put("type", "apps:list");
                            resp.put("apps", new JSONArray(appsArrJson));
                            resp.put("scannedAt", System.currentTimeMillis());
                            resp.put("senderId", hostId);
                            String payload = resp.toString();
                            requester.sendLine(payload);
                            listener.onMessage(payload);
                        } catch (Exception ignored) {
                        }
                    }, "AsafAir-AppScan").start();
                    return;
                }
                case "app:launch":
                    TouchAirAccessibilityService.launchApp(
                        appContext,
                        msg.optString("packageName", ""),
                        msg.optString("aliasKey", msg.optString("label", ""))
                    );
                    break;
                default:
                    break;
            }

            // High-frequency cursor & scroll packets are already executed natively on Android above;
            // throttle WebView JS bridge echo to 4Hz so Tablet WebView never burns CPU on 60Hz Base64 evals!
            boolean isHighFreqMove = "cursor:delta".equals(type)
                || "cursor:absolute".equals(type)
                || "cursor:scroll".equals(type);
            long nowMs = System.currentTimeMillis();
            boolean shouldNotifyWebView = !isHighFreqMove || (nowMs - lastWebViewCursorSyncMs >= 250L);
            if (shouldNotifyWebView || serverPeers.size() > 1) {
                msg.put("senderId", peer.id);
                String enriched = msg.toString();
                if (shouldNotifyWebView) {
                    if (isHighFreqMove) {
                        lastWebViewCursorSyncMs = nowMs;
                    }
                    listener.onMessage(enriched);
                }
                if (serverPeers.size() > 1) {
                    for (PeerConnection other : serverPeers) {
                        if (!other.id.equals(peer.id)) {
                            other.sendLine(enriched);
                        }
                    }
                }
            }
        } catch (Exception ignored) {
        }
    }

    private JSONArray buildPeersJsonArray() {
        JSONArray arr = new JSONArray();
        try {
            JSONObject hostObj = new JSONObject();
            hostObj.put("id", hostId);
            hostObj.put("role", "tablet");
            hostObj.put("name", hostDeviceName);
            hostObj.put("connectedAt", System.currentTimeMillis());
            arr.put(hostObj);

            for (PeerConnection p : serverPeers) {
                JSONObject obj = new JSONObject();
                obj.put("id", p.id);
                obj.put("role", p.role);
                obj.put("name", p.name);
                obj.put("connectedAt", p.connectedAt);
                arr.put(obj);
            }
        } catch (Exception ignored) {
        }
        return arr;
    }

    private void emitHostPeers() {
        try {
            JSONArray peersArr = buildPeersJsonArray();

            JSONObject joinedForHost = new JSONObject();
            joinedForHost.put("type", "room:joined");
            joinedForHost.put("roomCode", hostRoomCode);
            joinedForHost.put("clientId", hostId);
            joinedForHost.put("peers", peersArr);
            listener.onMessage(joinedForHost.toString());

            JSONObject peersBroadcast = new JSONObject();
            peersBroadcast.put("type", "room:peers");
            peersBroadcast.put("peers", peersArr);
            String payload = peersBroadcast.toString();
            sendExecutor.execute(() -> {
                for (PeerConnection p : serverPeers) {
                    p.sendLine(payload);
                }
            });
        } catch (Exception ignored) {
        }
    }

    public synchronized void stopServer() {
        serverRunning = false;
        TouchAirAccessibilityService.setPeerConnected(false);
        releaseMulticastLock();
        if (serverSocket != null) {
            try { serverSocket.close(); } catch (Exception ignored) {}
            serverSocket = null;
        }
        if (discoverySocket != null) {
            try { discoverySocket.close(); } catch (Exception ignored) {}
            discoverySocket = null;
        }
        for (PeerConnection p : serverPeers) {
            p.closeQuietly();
        }
        serverPeers.clear();
    }

    public synchronized void connectClient(String hostIpOrName, int port, String roomCode, String role, String deviceName) {
        stopServer();
        stopClient();

        final String cleanHost = hostIpOrName != null ? hostIpOrName.trim() : "";
        final int targetPort = port > 0 ? port : TCP_PORT;
        if (cleanHost.isEmpty()) {
            listener.onStateChanged("disconnected", "Tailscale IP, MagicDNS adı veya LAN IP girin");
            return;
        }

        clientRunning = true;
        listener.onStateChanged("connecting", cleanHost);

        new Thread(() -> {
            try {
                // Supports Tailscale 100.x.x.x IPs, Tailscale MagicDNS hostnames, and Wi-Fi LAN IPs
                InetAddress resolved = InetAddress.getByName(cleanHost);
                Socket sock = new Socket();
                sock.connect(new InetSocketAddress(resolved, targetPort), 6000);
                sock.setTcpNoDelay(true);
                sock.setKeepAlive(true);
                clientSocket = sock;
                BufferedWriter writer = new BufferedWriter(new OutputStreamWriter(sock.getOutputStream(), StandardCharsets.UTF_8));
                clientWriter = writer;

                listener.onStateChanged("connected", cleanHost);

                JSONObject joinMsg = new JSONObject();
                joinMsg.put("type", "room:join");
                joinMsg.put("roomCode", roomCode != null ? roomCode.trim().toUpperCase() : "");
                joinMsg.put("role", role != null ? role : "phone");
                joinMsg.put("deviceName", deviceName != null ? deviceName : "Telefon");
                sendFromClient(joinMsg.toString());

                BufferedReader reader = new BufferedReader(new InputStreamReader(sock.getInputStream(), StandardCharsets.UTF_8));
                String line;
                while (clientRunning && (line = reader.readLine()) != null) {
                    String trimmed = line.trim();
                    if (!trimmed.isEmpty()) {
                        listener.onMessage(trimmed);
                    }
                }
            } catch (Exception e) {
                if (clientRunning) {
                    listener.onStateChanged("error", "Bağlantı kurulamadı (" + cleanHost + ":" + targetPort + ")");
                }
            } finally {
                if (clientRunning) {
                    clientRunning = false;
                    listener.onStateChanged("disconnected", cleanHost);
                }
                closeClientSocket();
            }
        }, "AsafAir-LanClient").start();
    }

    public void sendMessage(String json) {
        if (json == null || json.isEmpty()) return;
        if (serverRunning) {
            sendExecutor.execute(() -> {
                for (PeerConnection p : serverPeers) {
                    p.sendLine(json);
                }
            });
        } else if (clientRunning) {
            sendFromClient(json);
        }
    }

    private void sendFromClient(String json) {
        sendExecutor.execute(() -> {
            final BufferedWriter writer = clientWriter;
            if (writer == null) return;
            try {
                synchronized (writer) {
                    writer.write(json.replace("\\n", " ").replace("\\r", " "));
                    writer.write("\\n");
                    writer.flush();
                }
            } catch (Exception ignored) {
            }
        });
    }

    public synchronized void stopClient() {
        clientRunning = false;
        closeClientSocket();
    }

    private void closeClientSocket() {
        clientWriter = null;
        if (clientSocket != null) {
            try { clientSocket.close(); } catch (Exception ignored) {}
            clientSocket = null;
        }
    }

    private static JSONObject parseDiscoveryResponse(String body, String originalHostLabel) {
        try {
            if (body.startsWith(DISCOVER_PREFIX_V2)) {
                String[] parts = body.substring(DISCOVER_PREFIX_V2.length()).split("\\\\|", -1);
                if (parts.length >= 6) {
                    String ip = parts[0].trim();
                    int port = Integer.parseInt(parts[1].trim());
                    String code = parts[2].trim();
                    String name = parts[3].trim();
                    String tailscaleIp = parts[4].trim();
                    String wifiIp = parts[5].trim();
                    boolean preferTailscale = !tailscaleIp.isEmpty() && (isTailscaleIp(ip) || isTailscaleIp(originalHostLabel));
                    String targetIp = preferTailscale ? tailscaleIp : ip;
                    JSONObject hostObj = new JSONObject();
                    hostObj.put("ip", targetIp);
                    hostObj.put("port", port);
                    hostObj.put("roomCode", code);
                    hostObj.put("name", name);
                    hostObj.put("tailscaleIp", tailscaleIp);
                    hostObj.put("wifiIp", wifiIp);
                    hostObj.put("networkType", isTailscaleIp(targetIp) ? "tailscale" : "lan");
                    if (originalHostLabel != null && !originalHostLabel.isEmpty() && !originalHostLabel.equals(targetIp)) {
                        hostObj.put("hostname", originalHostLabel);
                    }
                    return hostObj;
                }
            } else if (body.startsWith(DISCOVER_PREFIX_V1)) {
                String[] parts = body.substring(DISCOVER_PREFIX_V1.length()).split("\\\\|", -1);
                if (parts.length >= 4) {
                    String ip = parts[0].trim();
                    int port = Integer.parseInt(parts[1].trim());
                    String code = parts[2].trim();
                    String name = parts[3].trim();
                    JSONObject hostObj = new JSONObject();
                    hostObj.put("ip", ip);
                    hostObj.put("port", port);
                    hostObj.put("roomCode", code);
                    hostObj.put("name", name);
                    hostObj.put("tailscaleIp", isTailscaleIp(ip) ? ip : "");
                    hostObj.put("wifiIp", isTailscaleIp(ip) ? "" : ip);
                    hostObj.put("networkType", isTailscaleIp(ip) ? "tailscale" : "lan");
                    return hostObj;
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    /**
     * Discovers AsafAir tablets over BOTH Wi-Fi UDP broadcast and parallel Tailscale unicast/MagicDNS probes.
     */
    public void discoverHosts(String extraTargetsCsv) {
        new Thread(() -> {
            Map<String, JSONObject> found = new ConcurrentHashMap<>();
            List<String> extraTargets = new ArrayList<>();
            if (extraTargetsCsv != null && !extraTargetsCsv.trim().isEmpty()) {
                for (String raw : extraTargetsCsv.split("[,;\\\\s]+")) {
                    String clean = raw.trim();
                    if (!clean.isEmpty() && !extraTargets.contains(clean)) {
                        extraTargets.add(clean);
                    }
                }
            }

            // 1. Probe saved/known Tailscale IPs & MagicDNS hostnames in parallel (unicast UDP + TCP fallback)
            CountDownLatch tailscaleLatch = new CountDownLatch(extraTargets.size());
            ExecutorService probePool = extraTargets.isEmpty()
                ? null
                : Executors.newFixedThreadPool(Math.min(8, extraTargets.size()));

            if (probePool != null) {
                for (String targetLabel : extraTargets) {
                    probePool.execute(() -> {
                        DatagramSocket uds = null;
                        try {
                            InetAddress addr = InetAddress.getByName(targetLabel);
                            String resolvedIp = addr.getHostAddress();
                            byte[] queryBytes = DISCOVER_QUERY.getBytes(StandardCharsets.UTF_8);

                            // Try fast unicast UDP discovery first (works directly through Tailscale WireGuard & DERP)
                            uds = new DatagramSocket();
                            uds.setSoTimeout(1100);
                            DatagramPacket pkt = new DatagramPacket(queryBytes, queryBytes.length, addr, UDP_DISCOVERY_PORT);
                            uds.send(pkt);

                            byte[] rbuf = new byte[512];
                            DatagramPacket resp = new DatagramPacket(rbuf, rbuf.length);
                            uds.receive(resp);
                            String body = new String(resp.getData(), 0, resp.getLength(), StandardCharsets.UTF_8).trim();
                            JSONObject parsed = parseDiscoveryResponse(body, targetLabel);
                            if (parsed != null) {
                                String key = parsed.optString("ip", resolvedIp);
                                found.put(key, parsed);
                                return;
                            }
                        } catch (Exception ignored) {
                            // UDP probe timed out or filtered; try quick TCP port 8765 reachability check
                            try {
                                InetAddress addr = InetAddress.getByName(targetLabel);
                                String resolvedIp = addr.getHostAddress();
                                Socket probeSock = new Socket();
                                probeSock.connect(new InetSocketAddress(addr, TCP_PORT), 1200);
                                probeSock.close();

                                JSONObject hostObj = new JSONObject();
                                hostObj.put("ip", resolvedIp != null ? resolvedIp : targetLabel);
                                hostObj.put("port", TCP_PORT);
                                hostObj.put("roomCode", "");
                                hostObj.put("name", targetLabel);
                                hostObj.put("tailscaleIp", isTailscaleIp(resolvedIp) ? resolvedIp : "");
                                hostObj.put("wifiIp", isTailscaleIp(resolvedIp) ? "" : (resolvedIp != null ? resolvedIp : ""));
                                hostObj.put("networkType", isTailscaleIp(resolvedIp) ? "tailscale" : "lan");
                                if (resolvedIp != null && !targetLabel.equals(resolvedIp)) {
                                    hostObj.put("hostname", targetLabel);
                                }
                                found.put(hostObj.optString("ip", targetLabel), hostObj);
                            } catch (Exception ignoredTcp) {
                            }
                        } finally {
                            if (uds != null) {
                                try { uds.close(); } catch (Exception ignored) {}
                            }
                            tailscaleLatch.countDown();
                        }
                    });
                }
            }

            // 2. Simultaneously run Wi-Fi/Hotspot UDP broadcast discovery
            DatagramSocket ds = null;
            try {
                ds = new DatagramSocket();
                ds.setBroadcast(true);
                ds.setSoTimeout(350);

                byte[] queryBytes = DISCOVER_QUERY.getBytes(StandardCharsets.UTF_8);
                List<InetAddress> targets = new ArrayList<>();
                targets.add(InetAddress.getByName("255.255.255.255"));

                Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
                while (ifaces != null && ifaces.hasMoreElements()) {
                    NetworkInterface iface = ifaces.nextElement();
                    if (!iface.isUp() || iface.isLoopback()) continue;
                    for (InterfaceAddress ia : iface.getInterfaceAddresses()) {
                        InetAddress bcast = ia.getBroadcast();
                        if (bcast != null) {
                            targets.add(bcast);
                        }
                    }
                }

                for (InetAddress target : targets) {
                    try {
                        DatagramPacket pkt = new DatagramPacket(queryBytes, queryBytes.length, target, UDP_DISCOVERY_PORT);
                        ds.send(pkt);
                    } catch (Exception ignored) {
                    }
                }

                long deadline = System.currentTimeMillis() + 1200;
                byte[] buf = new byte[512];
                while (System.currentTimeMillis() < deadline) {
                    try {
                        DatagramPacket resp = new DatagramPacket(buf, buf.length);
                        ds.receive(resp);
                        String body = new String(resp.getData(), 0, resp.getLength(), StandardCharsets.UTF_8).trim();
                        JSONObject parsed = parseDiscoveryResponse(body, "");
                        if (parsed != null) {
                            String key = parsed.optString("ip", "");
                            if (!key.isEmpty()) {
                                found.put(key, parsed);
                            }
                        }
                    } catch (Exception ignored) {
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (ds != null) {
                    try { ds.close(); } catch (Exception ignored) {}
                }
            }

            if (probePool != null) {
                try {
                    tailscaleLatch.await(1600, TimeUnit.MILLISECONDS);
                } catch (InterruptedException ignored) {
                }
                probePool.shutdownNow();
            }

            JSONArray arr = new JSONArray();
            List<String> sortedKeys = new ArrayList<>(found.keySet());
            Collections.sort(sortedKeys);
            for (String k : sortedKeys) {
                arr.put(found.get(k));
            }
            listener.onHostsDiscovered(arr.toString());
        }, "AsafAir-UdpDiscover").start();
    }

    public void shutdown() {
        stopServer();
        stopClient();
        sendExecutor.shutdownNow();
    }
}
`;

  fs.writeFileSync(path.join(packageDir, 'TouchAirLanTransport.java'), lanCode, 'utf8');
  console.log('Created TouchAirLanTransport.java (Tailscale + Wi-Fi LAN TCP server & dual discovery).');
}

function writeUpdaterJava(packageDir, packageLine) {
  const receiverCode = `${packageLine}

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

/**
 * Receives Android PackageInstaller session commit results and launches user confirmation
 * or reports the exact system error reason back to AsafAir UI.
 */
public class AsafAirInstallReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        String rawMsg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
        String detail = rawMsg != null ? rawMsg.trim() : "";

        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirmIntent = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirmIntent != null) {
                confirmIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                try {
                    context.startActivity(confirmIntent);
                    AsafAirUpdater.notifyInstallEvent(
                        "ready_to_install",
                        100,
                        "Android kurulum onay ekranı açıldı. Güncelle tuşuna dokunun."
                    );
                } catch (Exception e) {
                    AsafAirUpdater.notifyInstallEvent(
                        "error",
                        0,
                        "Kurulum onay ekranı açılamadı: " + (e.getMessage() != null ? e.getMessage() : "Bilinmeyen hata")
                    );
                }
            }
            return;
        }

        if (status == PackageInstaller.STATUS_SUCCESS) {
            AsafAirUpdater.notifyInstallEvent("ready_to_install", 100, "Güncelleme başarıyla kuruldu!");
            return;
        }

        if (status == PackageInstaller.STATUS_FAILURE_ABORTED) {
            AsafAirUpdater.notifyInstallEvent("error", 0, "Kurulum iptal edildi.");
            return;
        }

        if (status == PackageInstaller.STATUS_FAILURE_CONFLICT) {
            AsafAirUpdater.notifyInstallEvent(
                "signature_mismatch",
                100,
                "İmza çakışması: Cihazdaki mevcut AsafAir farklı bir imza anahtarıyla kurulmuş. Önce yeni APK'yı tarayıcıdan indirin, mevcut AsafAir'i kaldırın ve yeni APK'yı kurun."
            );
            return;
        }

        if (status == PackageInstaller.STATUS_FAILURE_STORAGE) {
            AsafAirUpdater.notifyInstallEvent("error", 0, "Cihazda kurulum için yeterli depolama alanı yok.");
            return;
        }

        if (status == PackageInstaller.STATUS_FAILURE_INCOMPATIBLE) {
            AsafAirUpdater.notifyInstallEvent(
                "error",
                0,
                "Uyumsuz APK (eski sürüm veya cihaz uyumsuzluğu)" + (detail.isEmpty() ? "." : ": " + detail)
            );
            return;
        }

        if (status == PackageInstaller.STATUS_FAILURE_INVALID) {
            AsafAirUpdater.notifyInstallEvent(
                "error",
                0,
                "Geçersiz veya bozuk APK paketi" + (detail.isEmpty() ? "." : ": " + detail)
            );
            return;
        }

        AsafAirUpdater.notifyInstallEvent(
            "error",
            0,
            "Kurulum başarısız (kod " + status + ")" + (detail.isEmpty() ? "." : ": " + detail)
        );
    }
}
`;

  fs.writeFileSync(path.join(packageDir, 'AsafAirInstallReceiver.java'), receiverCode, 'utf8');
  console.log('Created AsafAirInstallReceiver.java (PackageInstaller session callback receiver).');

  const updaterCode = `${packageLine}

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.lang.ref.WeakReference;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Native GitHub Release version checker, APK downloader, signing-certificate compatibility inspector,
 * and Android PackageInstaller.Session updater for AsafAir.
 */
public class AsafAirUpdater {
    public interface Listener {
        void onProgress(String status, int progress, long downloadedBytes, long totalBytes, String message);
    }

    public interface ReleaseCheckListener {
        void onResult(String jsonResult);
    }

    private static volatile Listener activeInstallListener = null;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private volatile boolean downloading = false;
    private volatile File pendingApkFile = null;

    public static void notifyInstallEvent(String status, int progress, String message) {
        Listener l = activeInstallListener;
        if (l != null) {
            l.onProgress(status, progress, 0L, 0L, message);
        }
    }

    public static String getAppVersionInfoJson(Context context) {
        JSONObject obj = new JSONObject();
        try {
            PackageInfo pi = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            String vName = pi.versionName != null ? pi.versionName : "1.0.0";
            long vCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? pi.getLongVersionCode()
                : pi.versionCode;
            obj.put("versionName", vName);
            obj.put("versionCode", vCode);
        } catch (Exception e) {
            try {
                obj.put("versionName", "1.0.0");
                obj.put("versionCode", 1);
            } catch (Exception ignored) {
            }
        }
        return obj.toString();
    }

    public static boolean canRequestPackageInstalls(Context context) {
        if (context == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                return context.getPackageManager().canRequestPackageInstalls();
            } catch (Exception e) {
                return false;
            }
        }
        return true;
    }

    public static void openInstallPermissionSettings(Context context) {
        if (context == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + context.getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
        }
    }

    private static boolean isAllowedInitialDownloadUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) return false;
        try {
            URL url = new URL(rawUrl.trim());
            if (!"https".equalsIgnoreCase(url.getProtocol())) return false;
            String host = url.getHost() != null ? url.getHost().toLowerCase(Locale.US) : "";
            return host.equals("github.com")
                || host.equals("api.github.com")
                || host.endsWith(".github.com")
                || host.endsWith(".githubusercontent.com");
        } catch (Exception e) {
            return false;
        }
    }

    private static boolean isAllowedRedirectUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) return false;
        try {
            URL url = new URL(rawUrl.trim());
            if (!"https".equalsIgnoreCase(url.getProtocol())) return false;
            String host = url.getHost() != null ? url.getHost().toLowerCase(Locale.US) : "";
            // GitHub release assets redirect through objects/release-assets.githubusercontent.com or AWS S3
            return host.equals("github.com")
                || host.equals("api.github.com")
                || host.endsWith(".github.com")
                || host.endsWith(".githubusercontent.com")
                || host.endsWith(".githubassets.com")
                || host.endsWith(".amazonaws.com");
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * Checks GitHub Releases natively from Android (avoids WebView CORS & handles API rate limits
     * automatically by falling back to the public github.com/{repo}/releases/latest 302 redirect).
     */
    public void checkLatestRelease(String rawRepo, ReleaseCheckListener listener) {
        if (listener == null) return;
        final String repo = rawRepo != null ? rawRepo.trim() : "";
        new Thread(() -> {
            JSONObject out = new JSONObject();
            try {
                if (repo.isEmpty() || !repo.matches("^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")) {
                    out.put("ok", false);
                    out.put("error", "Geçersiz GitHub depo adresi.");
                    listener.onResult(out.toString());
                    return;
                }

                // Attempt 1: GitHub Releases JSON API (provides full release notes & exact asset size)
                JSONObject apiResult = tryCheckViaGithubApi(repo);
                if (apiResult != null) {
                    listener.onResult(apiResult.toString());
                    return;
                }

                // Attempt 2: Public web redirect fallback (zero API rate limit!)
                JSONObject webResult = tryCheckViaWebRedirect(repo);
                if (webResult != null) {
                    listener.onResult(webResult.toString());
                    return;
                }

                out.put("ok", false);
                out.put("error", "GitHub Releases üzerinde yayınlanmış sürüm bulunamadı (depo gizli olabilir veya internet bağlantısı yok).");
                listener.onResult(out.toString());
            } catch (Exception e) {
                try {
                    out.put("ok", false);
                    out.put("error", e.getMessage() != null ? e.getMessage() : "GitHub bağlantısı kurulamadı.");
                } catch (Exception ignored) {
                }
                listener.onResult(out.toString());
            }
        }, "AsafAir-ReleaseCheck").start();
    }

    private JSONObject tryCheckViaGithubApi(String repo) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL("https://api.github.com/repos/" + repo + "/releases/latest");
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(12000);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("User-Agent", "AsafAir-Android-Updater");
            conn.setRequestProperty("Accept", "application/vnd.github+json");

            int code = conn.getResponseCode();
            if (code != 200) {
                return null;
            }

            StringBuilder sb = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
            )) {
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                }
            }

            JSONObject rel = new JSONObject(sb.toString());
            String tag = rel.optString("tag_name", "").trim();
            if (tag.isEmpty()) {
                return null;
            }
            String htmlUrl = rel.optString("html_url", "https://github.com/" + repo + "/releases/tag/" + tag);
            String notes = rel.optString("body", "").trim();
            String publishedAt = rel.optString("published_at", "");

            String downloadUrl = "";
            String fileName = "";
            long sizeBytes = 0L;
            JSONArray assets = rel.optJSONArray("assets");
            if (assets != null) {
                // First look for versioned AsafAir-v*.apk
                for (int i = 0; i < assets.length(); i++) {
                    JSONObject asset = assets.optJSONObject(i);
                    if (asset == null) continue;
                    String name = asset.optString("name", "");
                    String dl = asset.optString("browser_download_url", "");
                    if (!dl.isEmpty() && name.toLowerCase(Locale.US).startsWith("asafair-v") && name.toLowerCase(Locale.US).endsWith(".apk")) {
                        downloadUrl = dl;
                        fileName = name;
                        sizeBytes = asset.optLong("size", 0L);
                        break;
                    }
                }
                // Fallback to any .apk asset
                if (downloadUrl.isEmpty()) {
                    for (int i = 0; i < assets.length(); i++) {
                        JSONObject asset = assets.optJSONObject(i);
                        if (asset == null) continue;
                        String name = asset.optString("name", "");
                        String dl = asset.optString("browser_download_url", "");
                        if (!dl.isEmpty() && name.toLowerCase(Locale.US).endsWith(".apk")) {
                            downloadUrl = dl;
                            fileName = name;
                            sizeBytes = asset.optLong("size", 0L);
                            break;
                        }
                    }
                }
            }

            if (downloadUrl.isEmpty()) {
                fileName = "AsafAir-" + tag + ".apk";
                downloadUrl = "https://github.com/" + repo + "/releases/download/" + tag + "/" + fileName;
            }

            JSONObject res = new JSONObject();
            res.put("ok", true);
            res.put("tag", tag);
            res.put("downloadUrl", downloadUrl);
            res.put("fileName", fileName);
            res.put("sizeBytes", sizeBytes);
            res.put("releaseHtmlUrl", htmlUrl);
            res.put("releaseNotes", notes);
            res.put("publishedAt", publishedAt);
            return res;
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private JSONObject tryCheckViaWebRedirect(String repo) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL("https://github.com/" + repo + "/releases/latest");
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(12000);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("User-Agent", "AsafAir-Android-Updater");

            int code = conn.getResponseCode();
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String loc = conn.getHeaderField("Location");
                if (loc != null && loc.contains("/releases/tag/")) {
                    int idx = loc.indexOf("/releases/tag/");
                    String tag = loc.substring(idx + "/releases/tag/".length()).trim();
                    int qIdx = tag.indexOf('?');
                    if (qIdx >= 0) tag = tag.substring(0, qIdx);
                    int sIdx = tag.indexOf('/');
                    if (sIdx >= 0) tag = tag.substring(0, sIdx);
                    if (!tag.isEmpty()) {
                        String fileName = "AsafAir-" + tag + ".apk";
                        String downloadUrl = "https://github.com/" + repo + "/releases/download/" + tag + "/" + fileName;
                        JSONObject res = new JSONObject();
                        res.put("ok", true);
                        res.put("tag", tag);
                        res.put("downloadUrl", downloadUrl);
                        res.put("fileName", fileName);
                        res.put("sizeBytes", 0L);
                        res.put("releaseHtmlUrl", "https://github.com/" + repo + "/releases/tag/" + tag);
                        res.put("releaseNotes", "");
                        res.put("publishedAt", "");
                        return res;
                    }
                }
            }
            return null;
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private HttpURLConnection openDownloadFollowingRedirects(String startUrl) throws Exception {
        String currentUrl = startUrl.trim();
        for (int redirects = 0; redirects < 8; redirects++) {
            boolean allowed = (redirects == 0)
                ? isAllowedInitialDownloadUrl(currentUrl)
                : isAllowedRedirectUrl(currentUrl);
            if (!allowed) {
                throw new SecurityException("Yönlendirme adresi güvenli değil.");
            }
            URL url = new URL(currentUrl);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(35000);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("User-Agent", "AsafAir-Android-Updater");
            conn.setRequestProperty("Accept", "application/octet-stream, */*");

            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM
                || code == HttpURLConnection.HTTP_MOVED_TEMP
                || code == HttpURLConnection.HTTP_SEE_OTHER
                || code == 307
                || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.isEmpty()) {
                    throw new Exception("GitHub yönlendirmesi boş döndü.");
                }
                currentUrl = new URL(url, loc).toString();
                continue;
            }
            if (code >= 200 && code < 300) {
                return conn;
            }
            conn.disconnect();
            throw new Exception("GitHub indirme hatası (HTTP " + code + ").");
        }
        throw new Exception("Çok fazla yönlendirme oluştu.");
    }

    public void downloadAndInstall(Activity activity, String downloadUrl, String fileName, Listener listener) {
        if (activity == null || listener == null) return;
        if (downloading) {
            listener.onProgress("downloading", 0, 0, 0, "İndirme zaten devam ediyor...");
            return;
        }
        if (!isAllowedInitialDownloadUrl(downloadUrl)) {
            listener.onProgress("error", 0, 0, 0, "Geçersiz güncelleme bağlantısı (yalnızca GitHub HTTPS desteklenir).");
            return;
        }

        final Context appCtx = activity.getApplicationContext();
        final WeakReference<Activity> activityRef = new WeakReference<>(activity);
        downloading = true;
        listener.onProgress("downloading", 1, 0, 0, "GitHub'dan yeni APK indiriliyor...");

        new Thread(() -> {
            HttpURLConnection conn = null;
            File tmpFile = null;
            try {
                File updatesDir = new File(appCtx.getCacheDir(), "updates");
                if (!updatesDir.exists()) {
                    updatesDir.mkdirs();
                }

                // Clean older cached APKs to keep storage tidy
                File[] oldFiles = updatesDir.listFiles();
                if (oldFiles != null) {
                    for (File old : oldFiles) {
                        old.delete();
                    }
                }

                String safeName = (fileName != null && !fileName.trim().isEmpty())
                    ? fileName.replaceAll("[^A-Za-z0-9._-]", "_")
                    : "AsafAir-update.apk";
                if (!safeName.toLowerCase(Locale.US).endsWith(".apk")) {
                    safeName = safeName + ".apk";
                }

                File finalFile = new File(updatesDir, safeName);
                tmpFile = new File(updatesDir, safeName + ".tmp");

                try {
                    conn = openDownloadFollowingRedirects(downloadUrl);
                } catch (Exception primaryErr) {
                    // Fallback to AsafAir-debug.apk in the same GitHub release folder if versioned filename gave 404
                    int lastSlash = downloadUrl.lastIndexOf('/');
                    if (lastSlash > 0 && !downloadUrl.endsWith("/AsafAir-debug.apk")) {
                        String fallbackUrl = downloadUrl.substring(0, lastSlash + 1) + "AsafAir-debug.apk";
                        conn = openDownloadFollowingRedirects(fallbackUrl);
                    } else {
                        throw primaryErr;
                    }
                }

                long totalBytes = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
                    ? conn.getContentLengthLong()
                    : conn.getContentLength();

                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(tmpFile)) {
                    byte[] buffer = new byte[16384];
                    long downloaded = 0;
                    int read;
                    int lastPercent = -1;
                    long lastEmitMs = 0;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                        downloaded += read;
                        long now = System.currentTimeMillis();
                        int percent = totalBytes > 0
                            ? (int) Math.min(99, (downloaded * 100L) / totalBytes)
                            : 50;
                        if (percent != lastPercent && (now - lastEmitMs > 120 || percent >= 99)) {
                            lastPercent = percent;
                            lastEmitMs = now;
                            listener.onProgress("downloading", percent, downloaded, totalBytes, "Yeni sürüm indiriliyor...");
                        }
                    }
                    out.flush();
                }

                // Basic APK sanity verification (ZIP magic bytes "PK" + minimum size)
                if (!tmpFile.exists() || tmpFile.length() < 100000L) {
                    throw new Exception("İndirilen APK dosyası eksik görünüyor.");
                }
                try (FileInputStream fis = new FileInputStream(tmpFile)) {
                    int b0 = fis.read();
                    int b1 = fis.read();
                    if (b0 != 0x50 || b1 != 0x4B) {
                        throw new Exception("İndirilen dosya geçerli bir APK değil.");
                    }
                }

                if (finalFile.exists()) {
                    finalFile.delete();
                }
                if (!tmpFile.renameTo(finalFile)) {
                    throw new Exception("APK dosyası kaydedilemedi.");
                }

                pendingApkFile = finalFile;
                downloading = false;

                // Pre-install APK verification: catch version downgrade or signing certificate mismatch BEFORE installer runs
                String[] compatCheck = inspectApkCompatibility(appCtx, finalFile);
                if (compatCheck != null) {
                    listener.onProgress(
                        compatCheck[0],
                        100,
                        finalFile.length(),
                        finalFile.length(),
                        compatCheck[1]
                    );
                    return;
                }

                if (!canRequestPackageInstalls(appCtx)) {
                    listener.onProgress(
                        "needs_install_permission",
                        100,
                        finalFile.length(),
                        finalFile.length(),
                        "APK indirildi. Kurulum için 'Bilinmeyen uygulamalara izin ver' ayarını açıp tekrar Kurulumu Başlat'a dokunun."
                    );
                    mainHandler.post(() -> {
                        Activity act = activityRef.get();
                        openInstallPermissionSettings(act != null ? act : appCtx);
                    });
                    return;
                }

                final File readyFile = finalFile;
                installApkWithBestMethod(activityRef.get(), appCtx, readyFile, listener);
            } catch (Exception e) {
                downloading = false;
                if (tmpFile != null && tmpFile.exists()) {
                    tmpFile.delete();
                }
                String msg = e.getMessage() != null ? e.getMessage() : "APK indirilemedi.";
                listener.onProgress("error", 0, 0, 0, msg);
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        }, "AsafAir-ApkUpdater").start();
    }

    public boolean installPendingApk(Activity activity, Listener listener) {
        if (activity == null) return false;
        File file = pendingApkFile;
        if (file == null || !file.exists()) {
            if (listener != null) {
                listener.onProgress("error", 0, 0, 0, "Hazır APK bulunamadı, lütfen tekrar Yeni Sürümü Denetle butonuna dokunun.");
            }
            return false;
        }
        final Context appCtx = activity.getApplicationContext();
        String[] compatCheck = inspectApkCompatibility(appCtx, file);
        if (compatCheck != null) {
            if (listener != null) {
                listener.onProgress(compatCheck[0], 100, file.length(), file.length(), compatCheck[1]);
            }
            return false;
        }
        if (!canRequestPackageInstalls(activity)) {
            mainHandler.post(() -> openInstallPermissionSettings(activity));
            return false;
        }
        new Thread(() -> installApkWithBestMethod(activity, appCtx, file, listener), "AsafAir-ApkInstall").start();
        return true;
    }

    public static void requestUninstallSelf(Activity activity) {
        if (activity == null) return;
        try {
            Intent intent = new Intent(Intent.ACTION_DELETE, Uri.parse("package:" + activity.getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(intent);
        } catch (Exception ignored) {
        }
    }

    /**
     * Inspects downloaded APK before calling Android PackageInstaller so we can report the exact reason
     * instead of Android's generic "Uygulama yuklenemedi" screen.
     * Returns null if compatible, or [status, turkishMessage] if incompatible.
     */
    private String[] inspectApkCompatibility(Context appCtx, File apkFile) {
        try {
            PackageManager pm = appCtx.getPackageManager();
            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? PackageManager.GET_SIGNING_CERTIFICATES
                : PackageManager.GET_SIGNATURES;

            PackageInfo installed = pm.getPackageInfo(appCtx.getPackageName(), flags);
            PackageInfo archive = pm.getPackageArchiveInfo(apkFile.getAbsolutePath(), flags);

            if (archive == null) {
                return new String[]{"error", "İndirilen APK dosyası Android tarafından çözümlenemedi (bozuk veya eksik indirme)."};
            }

            if (archive.packageName != null && !archive.packageName.equals(appCtx.getPackageName())) {
                return new String[]{
                    "error",
                    "Paket adı uyuşmuyor (beklenen: " + appCtx.getPackageName() + ", indirilen: " + archive.packageName + ")."
                };
            }

            long installedCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? installed.getLongVersionCode()
                : installed.versionCode;
            long archiveCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? archive.getLongVersionCode()
                : archive.versionCode;

            if (archiveCode < installedCode) {
                return new String[]{
                    "error",
                    "İndirilen APK sürüm kodu (#" + archiveCode + ") cihazdaki mevcut sürümden (#" + installedCode + ") daha eski olduğu için Android üstüne kurmaya izin vermez."
                };
            }

            Set<String> installedCerts = extractSigningCertSha256(installed);
            Set<String> archiveCerts = extractSigningCertSha256(archive);
            if (!installedCerts.isEmpty() && !archiveCerts.isEmpty()) {
                boolean matches = false;
                for (String c : archiveCerts) {
                    if (installedCerts.contains(c)) {
                        matches = true;
                        break;
                    }
                }
                if (!matches) {
                    String curShort = installedCerts.iterator().next().substring(0, 8);
                    String newShort = archiveCerts.iterator().next().substring(0, 8);
                    return new String[]{
                        "signature_mismatch",
                        "İmza uyuşmazlığı tespit edildi (kurulu: " + curShort + ", yeni: " + newShort + "). Cihazdaki mevcut AsafAir farklı bir anahtarla derlendiği için Android doğrudan üstüne kurmayı engeller. Önce aşağıdaki tuşla APK'yı tarayıcıdan indirin, sonra mevcut AsafAir'i kaldırıp yeni APK'yı kurun; sonraki tüm güncellemeler silmeden doğrudan üstüne kurulacaktır."
                    };
                }
            }
        } catch (Exception ignored) {
            // Proceed to PackageInstaller if inspection fails on an unusual ROM
        }
        return null;
    }

    @SuppressWarnings("deprecation")
    private Set<String> extractSigningCertSha256(PackageInfo pi) {
        Set<String> out = new HashSet<>();
        if (pi == null) return out;
        try {
            Signature[] sigs = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && pi.signingInfo != null) {
                sigs = pi.signingInfo.hasMultipleSigners()
                    ? pi.signingInfo.getApkContentsSigners()
                    : pi.signingInfo.getSigningCertificateHistory();
            } else if (pi.signatures != null) {
                sigs = pi.signatures;
            }
            if (sigs != null) {
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                for (Signature s : sigs) {
                    if (s == null) continue;
                    byte[] digest = md.digest(s.toByteArray());
                    StringBuilder hex = new StringBuilder(digest.length * 2);
                    for (byte b : digest) {
                        hex.append(String.format(Locale.US, "%02X", b));
                    }
                    out.add(hex.toString());
                }
            }
        } catch (Exception ignored) {
        }
        return out;
    }

    /**
     * Streams the full APK into Android's native PackageInstaller.Session BEFORE committing so the
     * system already owns the APK bytes even when self-updating the running app process.
     */
    private void installApkWithBestMethod(Activity activity, Context appCtx, File apkFile, Listener listener) {
        activeInstallListener = listener;
        // Cleanly stop foreground background service before self-update commit
        AsafAirBackgroundService.stop(appCtx);

        PackageInstaller.Session session = null;
        try {
            if (listener != null) {
                listener.onProgress("downloading", 99, apkFile.length(), apkFile.length(), "Kurulum paketi hazırlanıyor...");
            }
            PackageInstaller installer = appCtx.getPackageManager().getPackageInstaller();
            PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(
                PackageInstaller.SessionParams.MODE_FULL_INSTALL
            );
            params.setAppPackageName(appCtx.getPackageName());
            params.setSize(apkFile.length());

            int sessionId = installer.createSession(params);
            session = installer.openSession(sessionId);

            try (InputStream in = new BufferedInputStream(new FileInputStream(apkFile));
                 OutputStream out = session.openWrite("asafair_update.apk", 0, apkFile.length())) {
                byte[] buffer = new byte[32768];
                int read;
                while ((read = in.read(buffer)) != -1) {
                    out.write(buffer, 0, read);
                }
                session.fsync(out);
            }

            // Explicit Intent + FLAG_MUTABLE is required on Android 12-15 (targetSdk 35) for PackageInstaller callbacks
            Intent callbackIntent = new Intent(appCtx, AsafAirInstallReceiver.class);
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                piFlags |= PendingIntent.FLAG_MUTABLE;
            }
            PendingIntent pendingIntent = PendingIntent.getBroadcast(appCtx, sessionId, callbackIntent, piFlags);
            session.commit(pendingIntent.getIntentSender());
            session.close();
            session = null;
        } catch (Exception sessionErr) {
            if (session != null) {
                try {
                    session.abandon();
                } catch (Exception ignored) {
                }
            }
            // Fallback to classic FileProvider ACTION_VIEW installer on exotic ROMs
            mainHandler.post(() -> {
                try {
                    launchApkInstallerLegacy(activity != null ? activity : appCtx, apkFile);
                    if (listener != null) {
                        listener.onProgress(
                            "ready_to_install",
                            100,
                            apkFile.length(),
                            apkFile.length(),
                            "Android kurulum ekranı açıldı."
                        );
                    }
                } catch (Exception launchErr) {
                    if (listener != null) {
                        listener.onProgress(
                            "error",
                            0,
                            0,
                            0,
                            "Kurulum ekranı açılamadı: " + (launchErr.getMessage() != null ? launchErr.getMessage() : "Bilinmeyen hata")
                        );
                    }
                }
            });
        }
    }

    private void launchApkInstallerLegacy(Context context, File apkFile) {
        Uri apkUri = FileProvider.getUriForFile(
            context,
            context.getPackageName() + ".fileprovider",
            apkFile
        );
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(apkUri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(intent);
    }
}
`;

  fs.writeFileSync(path.join(packageDir, 'AsafAirUpdater.java'), updaterCode, 'utf8');
  console.log('Created AsafAirUpdater.java (GitHub Release checker, APK downloader & Android installer).');
}

function patchMainActivity() {
  const mainActivityPath = findMainActivity(javaSrcRoot);
  if (!mainActivityPath) {
    throw new Error('MainActivity.java not found under android/app/src/main/java.');
  }

  const current = fs.readFileSync(mainActivityPath, 'utf8');
  const packageMatch = current.match(/^package\s+[\w.]+;/m);
  const packageLine = packageMatch ? packageMatch[0] : 'package com.asafair.pad;';
  const packageDir = path.dirname(mainActivityPath);

  writeAccessibilityServiceJava(packageDir, packageLine);
  writeBackgroundServiceJava(packageDir, packageLine);
  writeLanTransportJava(packageDir, packageLine);
  writeUpdaterJava(packageDir, packageLine);

  const patched = `${packageLine}

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Base64;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int REQ_POST_NOTIFICATIONS = 9012;
    private static final long BG_CAMERA_TICK_MS = 33L;
    private TouchAirLanTransport lanTransport;
    private AsafAirUpdater apkUpdater;
    private volatile boolean backgroundKeepAlive = true;
    private volatile boolean cameraTrackingActive = false;
    private volatile boolean activityInBackground = false;
    private int bgVisibilityReassertCounter = 0;

    private final Handler bgTickHandler = new Handler(Looper.getMainLooper());
    private final Runnable keepWebViewAliveRunnable = () -> keepWebViewRunningInBackground();
    private final Runnable bgCameraTickRunnable = new Runnable() {
        @Override
        public void run() {
            if (!activityInBackground || (!cameraTrackingActive && !AsafAirBackgroundService.isCameraActive())) {
                return;
            }
            WebView webView = bridge != null ? bridge.getWebView() : null;
            if (webView != null) {
                bgVisibilityReassertCounter++;
                if (bgVisibilityReassertCounter >= 40) {
                    bgVisibilityReassertCounter = 0;
                    keepWebViewRunningInBackground();
                }
                try {
                    webView.evaluateJavascript("window.__asafAirBgTick && window.__asafAirBgTick();", null);
                } catch (Exception ignored) {
                }
            }
            bgTickHandler.postDelayed(this, BG_CAMERA_TICK_MS);
        }
    };

    private void keepWebViewRunningInBackground() {
        if (this.bridge == null || this.bridge.getWebView() == null) return;
        try {
            WebView webView = this.bridge.getWebView();
            webView.dispatchWindowVisibilityChanged(View.VISIBLE);
            webView.onResume();
            webView.resumeTimers();
        } catch (Exception ignored) {
        }
    }

    private void startBackgroundCameraLoopIfNeeded() {
        if (!activityInBackground) return;
        if (!cameraTrackingActive && !AsafAirBackgroundService.isCameraActive()) return;
        bgTickHandler.removeCallbacks(bgCameraTickRunnable);
        bgTickHandler.postDelayed(bgCameraTickRunnable, BG_CAMERA_TICK_MS);
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        apkUpdater = new AsafAirUpdater();
        lanTransport = new TouchAirLanTransport(getApplicationContext(), new TouchAirLanTransport.Listener() {
            @Override
            public void onMessage(String jsonMessage) {
                dispatchToWeb("__touchAirLanMessage", jsonMessage);
            }

            @Override
            public void onStateChanged(String status, String detail) {
                try {
                    JSONObject obj = new JSONObject();
                    obj.put("status", status);
                    obj.put("detail", detail != null ? detail : "");
                    dispatchToWeb("__touchAirLanState", obj.toString());
                } catch (Exception ignored) {
                }
            }

            @Override
            public void onHostsDiscovered(String hostsJsonArray) {
                dispatchToWeb("__touchAirLanHosts", hostsJsonArray);
            }
        });

        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            webView.getSettings().setMediaPlaybackRequiresUserGesture(false);
            webView.addJavascriptInterface(new TouchAirJsBridge(), "TouchAirAndroid");
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        activityInBackground = false;
        bgTickHandler.removeCallbacks(keepWebViewAliveRunnable);
        bgTickHandler.removeCallbacks(bgCameraTickRunnable);
        // Re-check and attach the dark green system-wide cursor if user returned from Accessibility / Overlay settings
        TouchAirAccessibilityService.ensureOverlayAttached();
    }

    @Override
    public void onPause() {
        super.onPause();
        // Keep WebView JS timers & camera MediaPipe hand tracking active when running in background
        if (backgroundKeepAlive || cameraTrackingActive || AsafAirBackgroundService.isCameraActive()) {
            activityInBackground = true;
            keepWebViewRunningInBackground();
            bgTickHandler.postDelayed(keepWebViewAliveRunnable, 120L);
            startBackgroundCameraLoopIfNeeded();
        }
    }

    @Override
    public void onStop() {
        super.onStop();
        // CRITICAL for Android tablet self-control: prevent Activity.onStop() View.GONE from freezing <video> & MediaPipe
        if (backgroundKeepAlive || cameraTrackingActive || AsafAirBackgroundService.isCameraActive()) {
            activityInBackground = true;
            keepWebViewRunningInBackground();
            bgTickHandler.postDelayed(keepWebViewAliveRunnable, 120L);
            bgTickHandler.postDelayed(keepWebViewAliveRunnable, 450L);
            startBackgroundCameraLoopIfNeeded();
        }
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        // When camera self-control or tablet receiver is running, pressing Back minimizes smoothly instead of killing the camera!
        if (cameraTrackingActive || AsafAirBackgroundService.isCameraActive() || backgroundKeepAlive) {
            WebView webView = this.bridge != null ? this.bridge.getWebView() : null;
            if (webView == null || !webView.canGoBack()) {
                moveTaskToBack(true);
                return;
            }
        }
        super.onBackPressed();
    }

    @Override
    public void onDestroy() {
        activityInBackground = false;
        cameraTrackingActive = false;
        bgTickHandler.removeCallbacks(keepWebViewAliveRunnable);
        bgTickHandler.removeCallbacks(bgCameraTickRunnable);
        TouchAirAccessibilityService.setSelfControlActive(false);
        if (lanTransport != null) {
            lanTransport.shutdown();
        }
        AsafAirBackgroundService.stop(getApplicationContext());
        super.onDestroy();
    }

    private void ensureNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                runOnUiThread(() -> {
                    try {
                        requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_POST_NOTIFICATIONS);
                    } catch (Exception ignored) {
                    }
                });
            }
        }
    }

    private void dispatchToWeb(String fnName, String utf8Payload) {
        if (this.bridge == null || this.bridge.getWebView() == null) return;
        final String b64 = Base64.encodeToString(utf8Payload.getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP);
        final WebView webView = this.bridge.getWebView();
        runOnUiThread(() -> {
            String js = "window." + fnName + " && window." + fnName + "('" + b64 + "');";
            webView.evaluateJavascript(js, null);
        });
    }

    public class TouchAirJsBridge {
        @JavascriptInterface
        public boolean isAccessibilityEnabled() {
            return TouchAirAccessibilityService.isServiceActive();
        }

        @JavascriptInterface
        public boolean isCursorOverlayAttached() {
            return TouchAirAccessibilityService.isCursorOverlayAttached();
        }

        @JavascriptInterface
        public boolean canDrawOverlays() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                return Settings.canDrawOverlays(getApplicationContext());
            }
            return true;
        }

        @JavascriptInterface
        public void openOverlaySettings() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    Intent intent = new Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:" + getPackageName())
                    );
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                }
            });
        }

        @JavascriptInterface
        public void showCursorTest() {
            TouchAirAccessibilityService.showCursorTest();
        }

        @JavascriptInterface
        public void openAccessibilitySettings() {
            runOnUiThread(() -> {
                Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            });
        }

        @JavascriptInterface
        public void openAppDetailsSettings() {
            runOnUiThread(() -> {
                Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.fromParts("package", getPackageName(), null));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            });
        }

        @JavascriptInterface
        public void onCursorMove(double x, double y) {
            TouchAirAccessibilityService.updateCursor((float) x, (float) y);
        }

        @JavascriptInterface
        public void onPointerDown(double x, double y) {
            TouchAirAccessibilityService.pointerDown((float) x, (float) y);
        }

        @JavascriptInterface
        public void onPointerUp(double x, double y) {
            TouchAirAccessibilityService.pointerUp((float) x, (float) y);
        }

        @JavascriptInterface
        public void onScrollDelta(double dx, double dy) {
            TouchAirAccessibilityService.performScrollDelta(dx, dy);
        }

        @JavascriptInterface
        public void onVolumeSet(int percent) {
            TouchAirAccessibilityService.setVolumePercent(getApplicationContext(), percent);
        }

        @JavascriptInterface
        public void onTextInput(String text) {
            TouchAirAccessibilityService.performTextInput(getApplicationContext(), text);
        }

        @JavascriptInterface
        public void onAction(String json) {
            try {
                JSONObject obj = new JSONObject(json);
                String action = obj.optString("action", "");
                String pin = obj.optString("pin", "");
                JSONObject nahEffect = obj.optJSONObject("nahEffect");
                if (!action.isEmpty()) {
                    TouchAirAccessibilityService.executeAction(getApplicationContext(), action, pin, nahEffect);
                }
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface
        public void setUnlockPin(String pin) {
            TouchAirAccessibilityService.setUnlockPin(getApplicationContext(), pin != null ? pin : "");
        }

        @JavascriptInterface
        public String getInstalledApps() {
            return TouchAirAccessibilityService.getInstalledLaunchableAppsJson(getApplicationContext());
        }

        @JavascriptInterface
        public boolean launchApp(String packageName, String fallbackQuery) {
            return TouchAirAccessibilityService.launchApp(
                getApplicationContext(),
                packageName != null ? packageName : "",
                fallbackQuery != null ? fallbackQuery : ""
            );
        }

        @JavascriptInterface
        public String getLocalIp() {
            return TouchAirLanTransport.getLocalIpv4Address();
        }

        @JavascriptInterface
        public String getNetworkInfo() {
            return TouchAirLanTransport.getLocalNetworkInfoJson();
        }

        @JavascriptInterface
        public int getLanPort() {
            return TouchAirLanTransport.TCP_PORT;
        }

        @JavascriptInterface
        public String startLanServer(String roomCode, String deviceName) {
            backgroundKeepAlive = true;
            AsafAirBackgroundService.start(getApplicationContext(), AsafAirBackgroundService.isCameraActive());
            return lanTransport != null ? lanTransport.startServer(roomCode, deviceName) : "";
        }

        @JavascriptInterface
        public void stopLanServer() {
            if (lanTransport != null) lanTransport.stopServer();
        }

        @JavascriptInterface
        public void connectLanClient(String hostIp, int port, String roomCode, String role, String deviceName) {
            if (lanTransport != null) {
                lanTransport.connectClient(hostIp, port, roomCode, role, deviceName);
            }
        }

        @JavascriptInterface
        public void disconnectLanClient() {
            if (lanTransport != null) lanTransport.stopClient();
        }

        @JavascriptInterface
        public void sendLanMessage(String json) {
            if (lanTransport != null) lanTransport.sendMessage(json);
        }

        @JavascriptInterface
        public void discoverLanHosts(String extraTargetsCsv) {
            if (lanTransport != null) lanTransport.discoverHosts(extraTargetsCsv);
        }

        @JavascriptInterface
        public void startBackgroundService(boolean withCamera) {
            backgroundKeepAlive = true;
            if (withCamera) {
                cameraTrackingActive = true;
                TouchAirAccessibilityService.setSelfControlActive(true);
            }
            ensureNotificationPermissionIfNeeded();
            AsafAirBackgroundService.start(getApplicationContext(), withCamera);
            if (withCamera && activityInBackground) {
                runOnUiThread(() -> {
                    keepWebViewRunningInBackground();
                    startBackgroundCameraLoopIfNeeded();
                });
            }
        }

        @JavascriptInterface
        public void setCameraActive(boolean active) {
            cameraTrackingActive = active;
            TouchAirAccessibilityService.setSelfControlActive(active);
            if (active) {
                backgroundKeepAlive = true;
                ensureNotificationPermissionIfNeeded();
                AsafAirBackgroundService.start(getApplicationContext(), true);
                if (activityInBackground) {
                    runOnUiThread(() -> {
                        keepWebViewRunningInBackground();
                        startBackgroundCameraLoopIfNeeded();
                    });
                }
            } else {
                bgTickHandler.removeCallbacks(bgCameraTickRunnable);
                if (AsafAirBackgroundService.isRunning()) {
                    AsafAirBackgroundService.start(getApplicationContext(), false);
                }
            }
        }

        @JavascriptInterface
        public void stopBackgroundService() {
            backgroundKeepAlive = false;
            cameraTrackingActive = false;
            bgTickHandler.removeCallbacks(bgCameraTickRunnable);
            TouchAirAccessibilityService.setSelfControlActive(false);
            AsafAirBackgroundService.stop(getApplicationContext());
        }

        @JavascriptInterface
        public boolean isBackgroundServiceRunning() {
            return AsafAirBackgroundService.isRunning();
        }

        @JavascriptInterface
        public void setBackgroundKeepAlive(boolean enabled) {
            backgroundKeepAlive = enabled;
        }

        @JavascriptInterface
        public String getAppVersionInfo() {
            return AsafAirUpdater.getAppVersionInfoJson(getApplicationContext());
        }

        @JavascriptInterface
        public boolean canRequestPackageInstalls() {
            return AsafAirUpdater.canRequestPackageInstalls(getApplicationContext());
        }

        @JavascriptInterface
        public void openInstallPermissionSettings() {
            runOnUiThread(() -> AsafAirUpdater.openInstallPermissionSettings(MainActivity.this));
        }

        @JavascriptInterface
        public void checkGithubRelease(String repo) {
            if (apkUpdater == null) return;
            apkUpdater.checkLatestRelease(repo, (jsonResult) -> {
                dispatchToWeb("__asafAirReleaseCheckResult", jsonResult);
            });
        }

        @JavascriptInterface
        public void downloadAndInstallUpdate(String downloadUrl, String fileName) {
            if (apkUpdater == null) return;
            apkUpdater.downloadAndInstall(
                MainActivity.this,
                downloadUrl,
                fileName,
                (status, progress, downloadedBytes, totalBytes, message) -> {
                    try {
                        JSONObject obj = new JSONObject();
                        obj.put("status", status);
                        obj.put("progress", progress);
                        obj.put("downloadedBytes", downloadedBytes);
                        obj.put("totalBytes", totalBytes);
                        obj.put("message", message != null ? message : "");
                        dispatchToWeb("__asafAirUpdateProgress", obj.toString());
                    } catch (Exception ignored) {
                    }
                }
            );
        }

        @JavascriptInterface
        public boolean installPendingUpdate() {
            if (apkUpdater == null) return false;
            return apkUpdater.installPendingApk(
                MainActivity.this,
                (status, progress, downloadedBytes, totalBytes, message) -> {
                    try {
                        JSONObject obj = new JSONObject();
                        obj.put("status", status);
                        obj.put("progress", progress);
                        obj.put("downloadedBytes", downloadedBytes);
                        obj.put("totalBytes", totalBytes);
                        obj.put("message", message != null ? message : "");
                        dispatchToWeb("__asafAirUpdateProgress", obj.toString());
                    } catch (Exception ignored) {
                    }
                }
            );
        }

        @JavascriptInterface
        public void uninstallCurrentApp() {
            runOnUiThread(() -> AsafAirUpdater.requestUninstallSelf(MainActivity.this));
        }

        @JavascriptInterface
        public void openExternalUrl(String url) {
            if (url == null || !url.trim().startsWith("https://")) return;
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url.trim()));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Exception ignored) {
                }
            });
        }
    }
}
`;

  fs.writeFileSync(mainActivityPath, patched, 'utf8');
  console.log('Patched MainActivity.java with AsafAir Tailscale/LAN + Camera Background Service + Accessibility + GitHub Auto-Updater JS bridge.');
}

function verifyGeneratedJavaFiles() {
  const packageDir = path.dirname(findMainActivity(javaSrcRoot));
  const javaFiles = fs.readdirSync(packageDir).filter((name) => name.endsWith('.java'));

  for (const fileName of javaFiles) {
    const filePath = path.join(packageDir, fileName);
    const src = fs.readFileSync(filePath, 'utf8');

    let i = 0;
    let line = 1;
    let braceDepth = 0;
    let parenDepth = 0;
    let bracketDepth = 0;
    let prevToken = '';
    let prevWord = '';
    const errors = [];
    const allowedWordsBeforeString = new Set(['case', 'return', 'throw', 'yield']);

    while (i < src.length) {
      const ch = src[i];
      const next = src[i + 1] || '';

      if (ch === '\n') {
        line++;
        i++;
        continue;
      }
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
      if (ch === '/' && next === '/') {
        while (i < src.length && src[i] !== '\n') i++;
        continue;
      }
      if (ch === '/' && next === '*') {
        i += 2;
        while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
          if (src[i] === '\n') line++;
          i++;
        }
        i += 2;
        continue;
      }
      if (ch === '"') {
        if (prevToken === 'STRING' || (prevToken === 'IDENT' && !allowedWordsBeforeString.has(prevWord))) {
          errors.push(`Line ${line}: unexpected string literal after ${prevToken} (${prevWord || '""'})`);
        }
        i++;
        let closed = false;
        while (i < src.length) {
          if (src[i] === '\\') {
            i += 2;
            continue;
          }
          if (src[i] === '\n') {
            errors.push(`Line ${line}: unterminated string literal`);
            break;
          }
          if (src[i] === '"') {
            closed = true;
            i++;
            break;
          }
          i++;
        }
        if (!closed) {
          errors.push(`Line ${line}: unclosed string literal`);
        }
        prevToken = 'STRING';
        prevWord = '';
        continue;
      }
      if (ch === "'") {
        i++;
        while (i < src.length) {
          if (src[i] === '\\') {
            i += 2;
            continue;
          }
          if (src[i] === '\n') {
            errors.push(`Line ${line}: unterminated char literal`);
            break;
          }
          if (src[i] === "'") {
            i++;
            break;
          }
          i++;
        }
        prevToken = 'CHAR';
        prevWord = '';
        continue;
      }
      if (/[A-Za-z_$]/.test(ch)) {
        if (prevToken === 'STRING') {
          errors.push(`Line ${line}: unexpected identifier immediately after string literal (possible unescaped quote)`);
        }
        const start = i;
        while (i < src.length && /[A-Za-z0-9_$]/.test(src[i])) i++;
        prevWord = src.slice(start, i);
        prevToken = 'IDENT';
        continue;
      }
      if (/[0-9]/.test(ch)) {
        while (i < src.length && /[0-9A-Za-z._]/.test(src[i])) i++;
        prevToken = 'NUM';
        prevWord = '';
        continue;
      }

      if (ch === '{') braceDepth++;
      else if (ch === '}') braceDepth--;
      else if (ch === '(') parenDepth++;
      else if (ch === ')') parenDepth--;
      else if (ch === '[') bracketDepth++;
      else if (ch === ']') bracketDepth--;

      prevToken = ch;
      prevWord = '';
      i++;
    }

    if (braceDepth !== 0 || parenDepth !== 0 || bracketDepth !== 0) {
      errors.push(`Unbalanced delimiters (braces=${braceDepth}, parens=${parenDepth}, brackets=${bracketDepth})`);
    }

    if (errors.length > 0) {
      throw new Error(`Java syntax check failed in ${fileName}:\n  - ${errors.join('\n  - ')}`);
    }
  }

  console.log(`Verified ${javaFiles.length} generated Java source files with 0 syntax/quote errors.`);
}

ensureVariablesGradle();
ensureAppVersion();
ensureConsistentDebugSigning();
ensureFileProviderPaths();
installAndroidIcons();
writeAccessibilityResources();
ensureManifestPermissionsAndService();
patchMainActivity();
verifyGeneratedJavaFiles();
