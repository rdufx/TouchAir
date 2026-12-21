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
    android:accessibilityEventTypes="typeWindowStateChanged|typeViewFocused"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:accessibilityFlags="flagDefault|flagRetrieveInteractiveWindows"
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
    '<uses-feature android:name="android.hardware.camera" android:required="false" />',
    '<uses-feature android:name="android.hardware.camera.front" android:required="false" />',
    '<uses-feature android:name="android.hardware.camera.autofocus" android:required="false" />',
  ];

  const missing = permissions.filter((entry) => !xml.includes(entry));
  if (missing.length > 0) {
    xml = xml.replace(/<application\b/, `${missing.join('\n    ')}\n\n    <application`);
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
  console.log('Updated AndroidManifest.xml with Tailscale/LAN, Camera, ForegroundService, and AccessibilityService.');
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
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Point;
import android.graphics.Rect;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

/**
 * Full system-wide Android tablet controller:
 * - Renders a real floating cursor over ALL Android apps via TYPE_ACCESSIBILITY_OVERLAY (no extra permission needed).
 * - Executes taps, double-taps, long-press right-click, drag-and-drop, 2-finger pinch zoom, smooth scrolling,
 *   remote keyboard text input, volume/media keys, and global system actions across the entire tablet screen.
 */
public class TouchAirAccessibilityService extends AccessibilityService {
    private static volatile TouchAirAccessibilityService instance;
    private static volatile float cursorX = 0.5f;
    private static volatile float cursorY = 0.5f;
    private static volatile boolean laserMode = false;
    private static volatile boolean dragLocked = false;
    private static volatile float dragStartX = 0.5f;
    private static volatile float dragStartY = 0.5f;
    private static volatile boolean clickPulse = false;

    private static final Handler mainHandler = new Handler(Looper.getMainLooper());
    private static final long CURSOR_IDLE_HIDE_MS = 15000L;

    // Scroll delta accumulator so 60Hz touchpad scroll frames become smooth system swipes
    private static final Object scrollLock = new Object();
    private static double pendingScrollX = 0;
    private static double pendingScrollY = 0;
    private static boolean scrollScheduled = false;

    private WindowManager windowManager;
    private CursorOverlayView cursorView;
    private WindowManager.LayoutParams cursorParams;
    private boolean overlayAttached = false;
    private int hotspotPx = 12;

    private final Runnable hideCursorRunnable = () -> {
        if (cursorView != null) {
            cursorView.setVisibility(View.INVISIBLE);
        }
    };

    private final Runnable clearClickPulseRunnable = () -> {
        clickPulse = false;
        if (cursorView != null) {
            cursorView.invalidate();
        }
    };

    private static class CursorOverlayView extends View {
        private final Paint fillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint strokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint ringPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path arrowPath = new Path();
        private final float density;

        CursorOverlayView(Context context) {
            super(context);
            this.density = context.getResources().getDisplayMetrics().density;

            fillPaint.setStyle(Paint.Style.FILL);
            strokePaint.setStyle(Paint.Style.STROKE);
            strokePaint.setStrokeCap(Paint.Cap.ROUND);
            strokePaint.setStrokeJoin(Paint.Join.ROUND);
            ringPaint.setStyle(Paint.Style.STROKE);
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float d = density;
            float ox = 5f * d;
            float oy = 5f * d;

            if (laserMode) {
                fillPaint.setColor(Color.argb(95, 239, 68, 68));
                canvas.drawCircle(ox + 9f * d, oy + 9f * d, 11f * d, fillPaint);
                fillPaint.setColor(Color.rgb(239, 68, 68));
                canvas.drawCircle(ox + 9f * d, oy + 9f * d, 5.5f * d, fillPaint);
                strokePaint.setColor(Color.WHITE);
                strokePaint.setStrokeWidth(1.6f * d);
                canvas.drawCircle(ox + 9f * d, oy + 9f * d, 5.5f * d, strokePaint);
                return;
            }

            // Click pulse or drag-lock ring around pointer tip
            if (clickPulse || dragLocked) {
                ringPaint.setColor(dragLocked ? Color.rgb(245, 158, 11) : Color.rgb(16, 185, 129));
                ringPaint.setStrokeWidth(2.4f * d);
                canvas.drawCircle(ox, oy, (clickPulse ? 11f : 9f) * d, ringPaint);
            }

            // Crisp classic mouse arrow with AsafAir emerald trim
            arrowPath.reset();
            arrowPath.moveTo(ox, oy);
            arrowPath.lineTo(ox, oy + 20f * d);
            arrowPath.lineTo(ox + 5.2f * d, oy + 15.6f * d);
            arrowPath.lineTo(ox + 9.2f * d, oy + 23.2f * d);
            arrowPath.lineTo(ox + 12.2f * d, oy + 21.6f * d);
            arrowPath.lineTo(ox + 8.3f * d, oy + 14.0f * d);
            arrowPath.lineTo(ox + 14.8f * d, oy + 14.0f * d);
            arrowPath.close();

            // Outer high-contrast dark outline
            strokePaint.setColor(Color.argb(235, 6, 10, 14));
            strokePaint.setStrokeWidth(3.2f * d);
            canvas.drawPath(arrowPath, strokePaint);

            // Inner white/emerald pointer fill
            fillPaint.setColor(dragLocked ? Color.rgb(254, 243, 199) : Color.WHITE);
            canvas.drawPath(arrowPath, fillPaint);

            // Crisp emerald inner accent border
            strokePaint.setColor(dragLocked ? Color.rgb(245, 158, 11) : Color.rgb(16, 185, 129));
            strokePaint.setStrokeWidth(1.3f * d);
            canvas.drawPath(arrowPath, strokePaint);
        }
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
        mainHandler.post(this::attachCursorOverlay);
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
        mainHandler.post(this::detachCursorOverlay);
        if (instance == this) {
            instance = null;
        }
        super.onDestroy();
    }

    public static boolean isServiceActive() {
        return instance != null;
    }

    private void attachCursorOverlay() {
        if (overlayAttached) return;
        try {
            windowManager = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
            if (windowManager == null) return;

            float density = getResources().getDisplayMetrics().density;
            int viewSizePx = Math.round(38f * density);
            hotspotPx = Math.round(5f * density);

            cursorView = new CursorOverlayView(this);
            int flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS;

            cursorParams = new WindowManager.LayoutParams(
                viewSizePx,
                viewSizePx,
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                flags,
                PixelFormat.TRANSLUCENT
            );
            cursorParams.gravity = Gravity.TOP | Gravity.START;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                cursorParams.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            }

            Point size = getRealScreenSize();
            cursorParams.x = Math.round(cursorX * size.x) - hotspotPx;
            cursorParams.y = Math.round(cursorY * size.y) - hotspotPx;

            windowManager.addView(cursorView, cursorParams);
            overlayAttached = true;
            scheduleIdleHide();
        } catch (Exception ignored) {
            overlayAttached = false;
        }
    }

    private void detachCursorOverlay() {
        mainHandler.removeCallbacks(hideCursorRunnable);
        mainHandler.removeCallbacks(clearClickPulseRunnable);
        if (overlayAttached && windowManager != null && cursorView != null) {
            try {
                windowManager.removeView(cursorView);
            } catch (Exception ignored) {
            }
        }
        overlayAttached = false;
        cursorView = null;
    }

    private void scheduleIdleHide() {
        mainHandler.removeCallbacks(hideCursorRunnable);
        mainHandler.postDelayed(hideCursorRunnable, CURSOR_IDLE_HIDE_MS);
    }

    private Point getRealScreenSize() {
        if (windowManager != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Rect bounds = windowManager.getMaximumWindowMetrics().getBounds();
            if (bounds.width() > 0 && bounds.height() > 0) {
                return new Point(bounds.width(), bounds.height());
            }
        }
        DisplayMetrics dm = new DisplayMetrics();
        if (windowManager != null) {
            try {
                windowManager.getDefaultDisplay().getRealMetrics(dm);
                if (dm.widthPixels > 0 && dm.heightPixels > 0) {
                    return new Point(dm.widthPixels, dm.heightPixels);
                }
            } catch (Exception ignored) {
            }
        }
        DisplayMetrics fallback = getResources().getDisplayMetrics();
        return new Point(Math.max(1, fallback.widthPixels), Math.max(1, fallback.heightPixels));
    }

    private void refreshCursorOverlayPosition(boolean pulseClick) {
        if (!overlayAttached) {
            attachCursorOverlay();
        }
        if (!overlayAttached || windowManager == null || cursorView == null || cursorParams == null) return;

        Point size = getRealScreenSize();
        cursorParams.x = Math.round(cursorX * size.x) - hotspotPx;
        cursorParams.y = Math.round(cursorY * size.y) - hotspotPx;
        if (cursorView.getVisibility() != View.VISIBLE) {
            cursorView.setVisibility(View.VISIBLE);
        }
        try {
            windowManager.updateViewLayout(cursorView, cursorParams);
        } catch (Exception ignored) {
        }
        if (pulseClick) {
            clickPulse = true;
            mainHandler.removeCallbacks(clearClickPulseRunnable);
            mainHandler.postDelayed(clearClickPulseRunnable, 180);
        }
        cursorView.invalidate();
        scheduleIdleHide();
    }

    public static void updateCursor(float normX, float normY) {
        cursorX = Math.max(0.005f, Math.min(0.995f, normX));
        cursorY = Math.max(0.005f, Math.min(0.995f, normY));
        final TouchAirAccessibilityService svc = instance;
        if (svc != null) {
            mainHandler.post(() -> svc.refreshCursorOverlayPosition(false));
        }
    }

    public static void moveCursorDelta(double dx, double dy) {
        cursorX = (float) Math.max(0.005, Math.min(0.995, cursorX + dx / 520.0));
        cursorY = (float) Math.max(0.005, Math.min(0.995, cursorY + dy / 360.0));
        final TouchAirAccessibilityService svc = instance;
        if (svc != null) {
            mainHandler.post(() -> svc.refreshCursorOverlayPosition(false));
        }
    }

    public static void performScrollDelta(double dx, double dy) {
        final TouchAirAccessibilityService svc = instance;
        if (svc == null) return;

        synchronized (scrollLock) {
            pendingScrollX += dx;
            pendingScrollY += dy;
            if (scrollScheduled) return;
            scrollScheduled = true;
        }

        mainHandler.postDelayed(() -> {
            double accX;
            double accY;
            synchronized (scrollLock) {
                accX = pendingScrollX;
                accY = pendingScrollY;
                pendingScrollX = 0;
                pendingScrollY = 0;
                scrollScheduled = false;
            }
            if (Math.abs(accX) < 3 && Math.abs(accY) < 3) return;
            svc.dispatchScrollAtCursor(accX, accY);
        }, 85);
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

    public static void executeAction(Context context, String action) {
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
                case "toggle_laser":
                    laserMode = !laserMode;
                    svc.refreshCursorOverlayPosition(false);
                    break;
                case "drag_lock":
                    if (!dragLocked) {
                        dragLocked = true;
                        dragStartX = cursorX;
                        dragStartY = cursorY;
                        svc.refreshCursorOverlayPosition(true);
                    } else {
                        dragLocked = false;
                        svc.performSwipe(dragStartX, dragStartY, cursorX, cursorY, 340);
                        svc.refreshCursorOverlayPosition(true);
                    }
                    break;
                case "left_click":
                    if (dragLocked) {
                        dragLocked = false;
                        svc.performSwipe(dragStartX, dragStartY, cursorX, cursorY, 340);
                        svc.refreshCursorOverlayPosition(true);
                    } else {
                        svc.refreshCursorOverlayPosition(true);
                        svc.performTapAtCursor(55);
                    }
                    break;
                case "double_click":
                    svc.refreshCursorOverlayPosition(true);
                    svc.performDoubleTapAtCursor();
                    break;
                case "right_click":
                    // Long press at cursor opens context menus across Android apps
                    svc.refreshCursorOverlayPosition(true);
                    svc.performTapAtCursor(550);
                    break;
                case "zoom_in":
                    svc.refreshCursorOverlayPosition(true);
                    svc.performPinchZoom(true);
                    break;
                case "zoom_out":
                    svc.refreshCursorOverlayPosition(true);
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
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;
        Point size = getRealScreenSize();
        float cx = Math.max(size.x * 0.12f, Math.min(size.x * 0.88f, cursorX * size.x));
        float cy = Math.max(size.y * 0.18f, Math.min(size.y * 0.82f, cursorY * size.y));

        float distX;
        float distY;
        if (Math.abs(accY) >= Math.abs(accX)) {
            distX = 0f;
            float mag = (float) Math.max(120.0, Math.min(size.y * 0.42, Math.abs(accY) * 4.5));
            // Positive scroll dy = scroll page down = finger drags upward on Android screen
            distY = accY > 0 ? -mag : mag;
        } else {
            distY = 0f;
            float mag = (float) Math.max(120.0, Math.min(size.x * 0.42, Math.abs(accX) * 4.5));
            distX = accX > 0 ? -mag : mag;
        }

        float endX = Math.max(24f, Math.min(size.x - 24f, cx + distX));
        float endY = Math.max(24f, Math.min(size.y - 24f, cy + distY));

        Path path = new Path();
        path.moveTo(cx, cy);
        path.lineTo(endX, endY);
        GestureDescription.Builder builder = new GestureDescription.Builder();
        builder.addStroke(new GestureDescription.StrokeDescription(path, 0, 170));
        dispatchGesture(builder.build(), null, null);
    }

    private void performTapAtCursor(long durationMs) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;
        Point size = getRealScreenSize();
        float px = Math.max(2f, Math.min(size.x - 2f, cursorX * size.x));
        float py = Math.max(2f, Math.min(size.y - 2f, cursorY * size.y));
        Path path = new Path();
        path.moveTo(px, py);
        GestureDescription.Builder builder = new GestureDescription.Builder();
        builder.addStroke(new GestureDescription.StrokeDescription(path, 0, durationMs));
        dispatchGesture(builder.build(), null, null);
    }

    private void performDoubleTapAtCursor() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;
        Point size = getRealScreenSize();
        float px = Math.max(2f, Math.min(size.x - 2f, cursorX * size.x));
        float py = Math.max(2f, Math.min(size.y - 2f, cursorY * size.y));
        Path p1 = new Path();
        p1.moveTo(px, py);
        Path p2 = new Path();
        p2.moveTo(px, py);
        GestureDescription.Builder builder = new GestureDescription.Builder();
        builder.addStroke(new GestureDescription.StrokeDescription(p1, 0, 45));
        builder.addStroke(new GestureDescription.StrokeDescription(p2, 110, 45));
        dispatchGesture(builder.build(), null, null);
    }

    private void performPinchZoom(boolean zoomIn) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;
        Point size = getRealScreenSize();
        float cx = Math.max(size.x * 0.25f, Math.min(size.x * 0.75f, cursorX * size.x));
        float cy = Math.max(size.y * 0.25f, Math.min(size.y * 0.75f, cursorY * size.y));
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
        Point size = getRealScreenSize();
        float sx = Math.max(8f, Math.min(size.x - 8f, x1 * size.x));
        float sy = Math.max(8f, Math.min(size.y - 8f, y1 * size.y));
        float ex = Math.max(8f, Math.min(size.x - 8f, x2 * size.x));
        float ey = Math.max(8f, Math.min(size.y - 8f, y2 * size.y));
        if (Math.hypot(ex - sx, ey - sy) < 4f) {
            performTapAtCursor(55);
            return;
        }
        Path path = new Path();
        path.moveTo(sx, sy);
        path.lineTo(ex, ey);
        GestureDescription.Builder builder = new GestureDescription.Builder();
        builder.addStroke(new GestureDescription.StrokeDescription(path, 0, durationMs));
        dispatchGesture(builder.build(), null, null);
    }
}
`;

  fs.writeFileSync(path.join(packageDir, 'TouchAirAccessibilityService.java'), serviceCode, 'utf8');
  console.log('Created TouchAirAccessibilityService.java (system-wide floating cursor + full Android gestures).');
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
                case "cursor:scroll":
                    TouchAirAccessibilityService.performScrollDelta(msg.optDouble("dx", 0), msg.optDouble("dy", 0));
                    break;
                case "action:trigger":
                    TouchAirAccessibilityService.executeAction(appContext, msg.optString("action", ""));
                    break;
                case "text:input":
                    TouchAirAccessibilityService.performTextInput(appContext, msg.optString("text", ""));
                    break;
                default:
                    break;
            }

            msg.put("senderId", peer.id);
            String enriched = msg.toString();
            listener.onMessage(enriched);
            for (PeerConnection other : serverPeers) {
                if (!other.id.equals(peer.id)) {
                    other.sendLine(enriched);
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

  const patched = `${packageLine}

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int REQ_POST_NOTIFICATIONS = 9012;
    private TouchAirLanTransport lanTransport;
    private volatile boolean backgroundKeepAlive = true;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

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
            webView.addJavascriptInterface(new TouchAirJsBridge(), "TouchAirAndroid");
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        // Keep WebView JS timers & camera MediaPipe hand tracking active when running in background
        if (backgroundKeepAlive && this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            webView.onResume();
            webView.resumeTimers();
        }
    }

    @Override
    public void onDestroy() {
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
        public void onScrollDelta(double dx, double dy) {
            TouchAirAccessibilityService.performScrollDelta(dx, dy);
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
                if (!action.isEmpty()) {
                    TouchAirAccessibilityService.executeAction(getApplicationContext(), action);
                }
            } catch (Exception ignored) {
            }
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
            ensureNotificationPermissionIfNeeded();
            AsafAirBackgroundService.start(getApplicationContext(), withCamera);
        }

        @JavascriptInterface
        public void stopBackgroundService() {
            backgroundKeepAlive = false;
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
    }
}
`;

  fs.writeFileSync(mainActivityPath, patched, 'utf8');
  console.log('Patched MainActivity.java with AsafAir Tailscale/LAN + Camera Background Service + Accessibility JS bridge.');
}

ensureVariablesGradle();
installAndroidIcons();
writeAccessibilityResources();
ensureManifestPermissionsAndService();
patchMainActivity();
