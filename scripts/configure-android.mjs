import fs from 'fs';
import path from 'path';

const androidRoot = path.resolve(process.cwd(), 'android');
const manifestPath = path.join(androidRoot, 'app', 'src', 'main', 'AndroidManifest.xml');
const javaSrcRoot = path.join(androidRoot, 'app', 'src', 'main', 'java');

function ensureManifestPermissions() {
  if (!fs.existsSync(manifestPath)) {
    console.warn('AndroidManifest.xml not found. Run `npx cap add android` first.');
    return;
  }

  let xml = fs.readFileSync(manifestPath, 'utf8');

  const permissions = [
    '<uses-permission android:name="android.permission.INTERNET" />',
    '<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
    '<uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />',
    '<uses-permission android:name="android.permission.CAMERA" />',
    '<uses-permission android:name="android.permission.VIBRATE" />',
    '<uses-permission android:name="android.permission.WAKE_LOCK" />',
    '<uses-feature android:name="android.hardware.camera" android:required="false" />',
    '<uses-feature android:name="android.hardware.camera.front" android:required="false" />',
    '<uses-feature android:name="android.hardware.camera.autofocus" android:required="false" />',
  ];

  const missing = permissions.filter((entry) => !xml.includes(entry));
  if (missing.length > 0) {
    xml = xml.replace('<application', `${missing.join('\n    ')}\n\n    <application`);
  }

  if (!xml.includes('android:usesCleartextTraffic')) {
    xml = xml.replace('<application', '<application android:usesCleartextTraffic="true"');
  }

  fs.writeFileSync(manifestPath, xml, 'utf8');
  console.log('Updated AndroidManifest.xml with Camera, Network, and Vibrate permissions.');
}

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

function patchMainActivity() {
  const mainActivityPath = findMainActivity(javaSrcRoot);
  if (!mainActivityPath) {
    console.warn('MainActivity.java not found; skipping WebView camera permission patch.');
    return;
  }

  const current = fs.readFileSync(mainActivityPath, 'utf8');
  if (current.includes('onPermissionRequest')) {
    console.log('MainActivity.java already configured for WebView camera permissions.');
    return;
  }

  const packageMatch = current.match(/^package\s+[\w.]+;/m);
  const packageLine = packageMatch ? packageMatch[0] : 'package com.touchair.pad;';

  const patched = `${packageLine}

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.webkit.PermissionRequest;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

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
            webView.setWebChromeClient(new BridgeWebChromeClient(this.bridge) {
                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    runOnUiThread(() -> request.grant(request.getResources()));
                }
            });
        }
    }
}
`;

  fs.writeFileSync(mainActivityPath, patched, 'utf8');
  console.log('Patched MainActivity.java to grant WebView camera permissions for Hand Tracking.');
}

ensureManifestPermissions();
patchMainActivity();
