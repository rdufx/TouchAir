import fs from 'fs';
import path from 'path';

const androidRoot = path.resolve(process.cwd(), 'android');
const appMainDir = path.join(androidRoot, 'app', 'src', 'main');
const manifestPath = path.join(appMainDir, 'AndroidManifest.xml');
const resDir = path.join(appMainDir, 'res');
const javaSrcRoot = path.join(appMainDir, 'java');
const variablesGradlePath = path.join(androidRoot, 'variables.gradle');
const appBuildGradlePath = path.join(androidRoot, 'app', 'build.gradle');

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
  let content = fs.readFileSync(variablesGradlePath, 'utf8');
  // AccessibilityService.dispatchGesture requires minSdkVersion >= 24 (Android 7.0)
  const updated = content.replace(/minSdkVersion\s*=\s*\d+/, 'minSdkVersion = 24');
  if (updated !== content) {
    fs.writeFileSync(variablesGradlePath, updated, 'utf8');
    console.log('Set minSdkVersion = 24 in android/variables.gradle (Android 7.0+).');
  }
}

function ensureSigningConfig() {
  if (!fs.existsSync(appBuildGradlePath)) return;
  let gradle = fs.readFileSync(appBuildGradlePath, 'utf8');

  // Ensure both v1 and v2 signing are enabled on debug builds for broad Android 7-16 install compatibility
  if (!gradle.includes('TouchAir signing compatibility')) {
    const signingBlock = `
    // TouchAir signing compatibility
    signingConfigs {
        debug {
            v1SigningEnabled true
            v2SigningEnabled true
        }
    }
`;
    if (gradle.includes('buildTypes {')) {
      gradle = gradle.replace('buildTypes {', `${signingBlock}\n    buildTypes {`);
    }
    // Make release build sign with debug keystore by default so --release APKs are always installable
    if (!gradle.includes('signingConfig signingConfigs.debug')) {
      gradle = gradle.replace(
        /release\s*\{/,
        'release {\n            signingConfig signingConfigs.debug'
      );
    }
    fs.writeFileSync(appBuildGradlePath, gradle, 'utf8');
    console.log('Configured APK v1+v2 signing in android/app/build.gradle.');
  }
}

function writeAccessibilityResources() {
  const xmlDir = path.join(resDir, 'xml');
  const valuesDir = path.join(resDir, 'values');
  fs.mkdirSync(xmlDir, { recursive: true });
  fs.mkdirSync(valuesDir, { recursive: true });

  const accessibilityXml = `<?xml version="1.0" encoding="utf-8"?>
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityEventTypes="typeWindowStateChanged"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:accessibilityFlags="flagDefault"
    android:canPerformGestures="true"
    android:canRetrieveWindowContent="false"
    android:description="@string/touchair_accessibility_description"
    android:notificationTimeout="100" />
`;
  fs.writeFileSync(path.join(xmlDir, 'touchair_accessibility_service.xml'), accessibilityXml, 'utf8');

  const stringsXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="touchair_accessibility_description">TouchAir uzak touchpad ve el hareketlerinin tablet genelinde tıklama, kaydırma ve sistem tuşlarını çalıştırabilmesi için kullanılır.</string>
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
    '<uses-permission android:name="android.permission.CAMERA" />',
    '<uses-permission android:name="android.permission.VIBRATE" />',
    '<uses-permission android:name="android.permission.WAKE_LOCK" />',
    '<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />',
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
  console.log('Updated AndroidManifest.xml with Camera, Audio, Vibrate permissions and AccessibilityService.');
}

function writeAccessibilityServiceJava(packageDir, packageLine) {
  const serviceCode = `${packageLine}

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.Context;
import android.graphics.Path;
import android.media.AudioManager;
import android.os.Build;
import android.util.DisplayMetrics;
import android.view.KeyEvent;
import android.view.accessibility.AccessibilityEvent;

public class TouchAirAccessibilityService extends AccessibilityService {
    private static volatile TouchAirAccessibilityService instance;
    private static volatile float cursorX = 0.5f;
    private static volatile float cursorY = 0.5f;

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        // No window scraping required; TouchAir only dispatches user-initiated actions.
    }

    @Override
    public void onInterrupt() {
        // Required override.
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        if (instance == this) {
            instance = null;
        }
    }

    public static boolean isServiceActive() {
        return instance != null;
    }

    public static void updateCursor(float normX, float normY) {
        cursorX = Math.max(0.01f, Math.min(0.99f, normX));
        cursorY = Math.max(0.01f, Math.min(0.99f, normY));
    }

    public static void executeAction(Context context, String action) {
        if (action == null) return;

        AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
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

        TouchAirAccessibilityService svc = instance;
        if (svc == null) return;

        switch (action) {
            case "home":
                svc.performGlobalAction(GLOBAL_ACTION_HOME);
                break;
            case "back":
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
            case "left_click":
                svc.performTapAtCursor(60);
                break;
            case "double_click":
                svc.performTapAtCursor(50);
                break;
            case "scroll_up":
                svc.performSwipe(0.5f, 0.35f, 0.5f, 0.72f, 220);
                break;
            case "scroll_down":
                svc.performSwipe(0.5f, 0.72f, 0.5f, 0.35f, 220);
                break;
            case "slide_next":
            case "next_tab":
                svc.performSwipe(0.8f, 0.5f, 0.2f, 0.5f, 200);
                break;
            case "slide_prev":
            case "prev_tab":
                svc.performSwipe(0.2f, 0.5f, 0.8f, 0.5f, 200);
                break;
            default:
                break;
        }
    }

    private static void dispatchMediaKey(AudioManager audio, int keyCode) {
        audio.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, keyCode));
        audio.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, keyCode));
    }

    private void performTapAtCursor(long durationMs) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;
        DisplayMetrics dm = getResources().getDisplayMetrics();
        float px = cursorX * dm.widthPixels;
        float py = cursorY * dm.heightPixels;
        Path path = new Path();
        path.moveTo(px, py);
        GestureDescription.Builder builder = new GestureDescription.Builder();
        builder.addStroke(new GestureDescription.StrokeDescription(path, 0, durationMs));
        dispatchGesture(builder.build(), null, null);
    }

    private void performSwipe(float x1, float y1, float x2, float y2, long durationMs) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;
        DisplayMetrics dm = getResources().getDisplayMetrics();
        Path path = new Path();
        path.moveTo(x1 * dm.widthPixels, y1 * dm.heightPixels);
        path.lineTo(x2 * dm.widthPixels, y2 * dm.heightPixels);
        GestureDescription.Builder builder = new GestureDescription.Builder();
        builder.addStroke(new GestureDescription.StrokeDescription(path, 0, durationMs));
        dispatchGesture(builder.build(), null, null);
    }
}
`;

  fs.writeFileSync(path.join(packageDir, 'TouchAirAccessibilityService.java'), serviceCode, 'utf8');
  console.log('Created TouchAirAccessibilityService.java.');
}

function patchMainActivity() {
  const mainActivityPath = findMainActivity(javaSrcRoot);
  if (!mainActivityPath) {
    throw new Error('MainActivity.java not found under android/app/src/main/java.');
  }

  const current = fs.readFileSync(mainActivityPath, 'utf8');
  const packageMatch = current.match(/^package\s+[\w.]+;/m);
  const packageLine = packageMatch ? packageMatch[0] : 'package com.touchair.pad;';
  const packageDir = path.dirname(mainActivityPath);

  writeAccessibilityServiceJava(packageDir, packageLine);

  const patched = `${packageLine}

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int CAMERA_PERMISSION_REQUEST_CODE = 1001;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
                != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(
                this,
                new String[]{Manifest.permission.CAMERA},
                CAMERA_PERMISSION_REQUEST_CODE
            );
        }

        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            webView.addJavascriptInterface(new TouchAirJsBridge(), "TouchAirAndroid");
            webView.setWebChromeClient(new BridgeWebChromeClient(this.bridge) {
                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    runOnUiThread(() -> request.grant(request.getResources()));
                }
            });
        }
    }

    private class TouchAirJsBridge {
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
        public void onAction(String json) {
            try {
                JSONObject obj = new JSONObject(json);
                String action = obj.optString("action", "");
                if (!action.isEmpty()) {
                    TouchAirAccessibilityService.executeAction(getApplicationContext(), action);
                }
            } catch (Exception ignored) {
                // ignore malformed bridge payloads
            }
        }
    }
}
`;

  fs.writeFileSync(mainActivityPath, patched, 'utf8');
  console.log('Patched MainActivity.java with TouchAirAndroid JS bridge and WebView camera grant.');
}

ensureVariablesGradle();
ensureSigningConfig();
writeAccessibilityResources();
ensureManifestPermissionsAndService();
patchMainActivity();
