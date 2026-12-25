import {
  DEFAULT_HAND_MAPPINGS,
  DEFAULT_SETTINGS,
  DEFAULT_TOUCH_MAPPINGS,
  type ActionId,
  type AppSettings,
  type InputSource,
  type NahEffectSettings,
  type RemoteAppInfo,
} from '../types/control';

const SETTINGS_STORAGE_KEY = 'touchair_settings_v1';
const FOUR_FINGERS_ZOOM_MIGRATION_KEY = 'asafair_migrated_4f_zoom_v2';
const FIST_PALM_MIGRATION_KEY = 'asafair_migrated_fist_palm_v1';
const LAPTOP_TOUCHPAD_MIGRATION_KEY = 'asafair_migrated_laptop_touchpad_v1';
const ROOM_STORAGE_KEY = 'touchair_last_room_v1';
const LAN_HOST_STORAGE_KEY = 'touchair_lan_host_v1';
const TAILSCALE_TARGETS_STORAGE_KEY = 'asafair_tailscale_targets_v1';
const REMOTE_APPS_STORAGE_KEY = 'asafair_remote_apps_v1';

export interface LanDiscoveredHost {
  ip: string;
  port: number;
  roomCode: string;
  name: string;
  networkType?: 'tailscale' | 'lan';
  tailscaleIp?: string;
  wifiIp?: string;
  hostname?: string;
}

export interface AndroidNetworkInfo {
  tailscaleIp: string;
  wifiIp: string;
  primaryIp: string;
  port: number;
}

interface TouchAirAndroidBridge {
  onAction?: (json: string) => void;
  onCursorMove?: (x: number, y: number) => void;
  onPointerDown?: (x: number, y: number) => void;
  onPointerUp?: (x: number, y: number) => void;
  onScrollDelta?: (dx: number, dy: number) => void;
  onVolumeSet?: (percent: number) => void;
  onTextInput?: (text: string) => void;
  setUnlockPin?: (pin: string) => void;
  getInstalledApps?: () => string;
  launchApp?: (packageName: string, fallbackQuery: string) => boolean;
  isAccessibilityEnabled?: () => boolean;
  isCursorOverlayAttached?: () => boolean;
  canDrawOverlays?: () => boolean;
  openOverlaySettings?: () => void;
  showCursorTest?: () => void;
  openAccessibilitySettings?: () => void;
  openAppDetailsSettings?: () => void;
  getLocalIp?: () => string;
  getNetworkInfo?: () => string;
  getLanPort?: () => number;
  startLanServer?: (roomCode: string, deviceName: string) => string;
  stopLanServer?: () => void;
  connectLanClient?: (hostIp: string, port: number, roomCode: string, role: string, deviceName: string) => void;
  disconnectLanClient?: () => void;
  sendLanMessage?: (json: string) => void;
  discoverLanHosts?: (extraTargetsCsv?: string) => void;
  startBackgroundService?: (withCamera: boolean) => void;
  stopBackgroundService?: () => void;
  setCameraActive?: (active: boolean) => void;
  isBackgroundServiceRunning?: () => boolean;
  setBackgroundKeepAlive?: (enabled: boolean) => void;
}

function getAndroidBridge(): TouchAirAndroidBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { TouchAirAndroid?: TouchAirAndroidBridge }).TouchAirAndroid;
  return bridge ?? null;
}

export function isTailscaleIpAddress(ip: string): boolean {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return false;
  const first = Number(parts[0]);
  const second = Number(parts[1]);
  return Number.isInteger(first) && Number.isInteger(second) && first === 100 && second >= 64 && second <= 127;
}

export function isAndroidNativeBridgeAvailable(): boolean {
  return getAndroidBridge() !== null;
}

export function isAndroidLanBridgeAvailable(): boolean {
  const bridge = getAndroidBridge();
  return Boolean(
    bridge &&
      typeof bridge.startLanServer === 'function' &&
      typeof bridge.connectLanClient === 'function' &&
      typeof bridge.sendLanMessage === 'function'
  );
}

export function getAndroidLocalIp(): string {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.getLocalIp === 'function') {
      return String(bridge.getLocalIp() ?? '').trim();
    }
  } catch {
    // ignore
  }
  return '';
}

export function getAndroidLanPort(): number {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.getLanPort === 'function') {
      const p = Number(bridge.getLanPort());
      if (Number.isFinite(p) && p > 0) return p;
    }
  } catch {
    // ignore
  }
  return 8765;
}

export function getAndroidNetworkInfo(): AndroidNetworkInfo {
  const fallbackPort = getAndroidLanPort();
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.getNetworkInfo === 'function') {
      const raw = bridge.getNetworkInfo();
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AndroidNetworkInfo>;
        return {
          tailscaleIp: String(parsed.tailscaleIp ?? '').trim(),
          wifiIp: String(parsed.wifiIp ?? '').trim(),
          primaryIp: String(parsed.primaryIp ?? '').trim(),
          port: Number.isFinite(Number(parsed.port)) && Number(parsed.port) > 0 ? Number(parsed.port) : fallbackPort,
        };
      }
    }
  } catch {
    // ignore
  }
  const ip = getAndroidLocalIp();
  return {
    tailscaleIp: isTailscaleIpAddress(ip) ? ip : '',
    wifiIp: isTailscaleIpAddress(ip) ? '' : ip,
    primaryIp: ip,
    port: fallbackPort,
  };
}

export function startAndroidLanServer(roomCode: string, deviceName: string): string {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.startLanServer === 'function') {
      return String(bridge.startLanServer(roomCode, deviceName) ?? '').trim();
    }
  } catch {
    // ignore
  }
  return '';
}

export function stopAndroidLanServer(): void {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.stopLanServer === 'function') {
      bridge.stopLanServer();
    }
  } catch {
    // ignore
  }
}

export function connectAndroidLanClient(
  hostIp: string,
  port: number,
  roomCode: string,
  role: string,
  deviceName: string
): void {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.connectLanClient === 'function') {
      bridge.connectLanClient(hostIp, port, roomCode, role, deviceName);
    }
  } catch {
    // ignore
  }
}

export function disconnectAndroidLanClient(): void {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.disconnectLanClient === 'function') {
      bridge.disconnectLanClient();
    }
  } catch {
    // ignore
  }
}

export function sendAndroidLanMessage(json: string): void {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.sendLanMessage === 'function') {
      bridge.sendLanMessage(json);
    }
  } catch {
    // ignore
  }
}

export function triggerAndroidLanDiscovery(extraTargets: string[] = []): void {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.discoverLanHosts === 'function') {
      const csv = extraTargets
        .map((t) => t.trim())
        .filter(Boolean)
        .join(',');
      bridge.discoverLanHosts(csv);
    }
  } catch {
    // ignore
  }
}

export function startAndroidBackgroundService(withCamera: boolean): void {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.startBackgroundService === 'function') {
      bridge.startBackgroundService(withCamera);
    }
  } catch {
    // ignore
  }
}

export function stopAndroidBackgroundService(): void {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.stopBackgroundService === 'function') {
      bridge.stopBackgroundService();
    }
  } catch {
    // ignore
  }
}

export function setAndroidCameraActive(active: boolean): void {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.setCameraActive === 'function') {
      bridge.setCameraActive(active);
    } else if (active && bridge && typeof bridge.startBackgroundService === 'function') {
      bridge.startBackgroundService(true);
    }
  } catch {
    // ignore
  }
}

export function isAndroidBackgroundServiceRunning(): boolean {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.isBackgroundServiceRunning === 'function') {
      return Boolean(bridge.isBackgroundServiceRunning());
    }
  } catch {
    // ignore
  }
  return false;
}

export function decodeBase64Utf8(b64: string): string {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

export function loadSavedLanHost(): string {
  try {
    return (localStorage.getItem(LAN_HOST_STORAGE_KEY) ?? '').trim();
  } catch {
    return '';
  }
}

export function saveLanHost(ip: string): void {
  try {
    const clean = ip.trim();
    if (clean) {
      localStorage.setItem(LAN_HOST_STORAGE_KEY, clean);
    } else {
      localStorage.removeItem(LAN_HOST_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

export function loadSavedTailscaleTargets(): string[] {
  try {
    const raw = localStorage.getItem(TAILSCALE_TARGETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => String(item ?? '').trim())
      .filter((item, idx, arr) => Boolean(item) && arr.indexOf(item) === idx)
      .slice(0, 12);
  } catch {
    return [];
  }
}

export function saveTailscaleTarget(target: string): string[] {
  const clean = target.trim();
  const current = loadSavedTailscaleTargets();
  if (!clean) return current;
  const next = [clean, ...current.filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(0, 12);
  try {
    localStorage.setItem(TAILSCALE_TARGETS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function removeTailscaleTarget(target: string): string[] {
  const clean = target.trim().toLowerCase();
  const next = loadSavedTailscaleTargets().filter((item) => item.toLowerCase() !== clean);
  try {
    localStorage.setItem(TAILSCALE_TARGETS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function isAndroidAccessibilityEnabled(): boolean {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.isAccessibilityEnabled === 'function') {
      return Boolean(bridge.isAccessibilityEnabled());
    }
  } catch {
    // ignore
  }
  return false;
}

export function isAndroidCursorOverlayAttached(): boolean {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.isCursorOverlayAttached === 'function') {
      return Boolean(bridge.isCursorOverlayAttached());
    }
  } catch {
    // ignore
  }
  return false;
}

export function canAndroidDrawOverlays(): boolean {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.canDrawOverlays === 'function') {
      return Boolean(bridge.canDrawOverlays());
    }
  } catch {
    // ignore
  }
  return false;
}

export function openAndroidOverlaySettings(): boolean {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.openOverlaySettings === 'function') {
      bridge.openOverlaySettings();
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

export function showAndroidCursorTest(): void {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.showCursorTest === 'function') {
      bridge.showCursorTest();
    }
  } catch {
    // ignore
  }
}

export function openAndroidAccessibilitySettings(): boolean {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.openAccessibilitySettings === 'function') {
      bridge.openAccessibilitySettings();
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

export function openAndroidAppDetailsSettings(): boolean {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.openAppDetailsSettings === 'function') {
      bridge.openAppDetailsSettings();
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const phoneHandMappings = {
      ...DEFAULT_HAND_MAPPINGS,
      ...(parsed.phoneHandMappings ?? {}),
    };
    const tabletHandMappings = {
      ...DEFAULT_HAND_MAPPINGS,
      ...(parsed.tabletHandMappings ?? {}),
    };
    if (phoneHandMappings.victory === 'screenshot') {
      phoneHandMappings.victory = 'draw_mode';
    }
    if (tabletHandMappings.victory === 'screenshot') {
      tabletHandMappings.victory = 'draw_mode';
    }
    if (phoneHandMappings.rock_sign === 'toggle_laser') {
      phoneHandMappings.rock_sign = 'two_hand_mode';
    }
    if (tabletHandMappings.rock_sign === 'toggle_laser') {
      tabletHandMappings.rock_sign = 'two_hand_mode';
    }
    const needsFourFingersZoomMigration = !localStorage.getItem(FOUR_FINGERS_ZOOM_MIGRATION_KEY);
    if (
      needsFourFingersZoomMigration ||
      phoneHandMappings.four_fingers === 'notifications' ||
      phoneHandMappings.four_fingers === 'scroll_down'
    ) {
      phoneHandMappings.four_fingers = 'two_hand_zoom_mode';
    }
    if (
      needsFourFingersZoomMigration ||
      tabletHandMappings.four_fingers === 'notifications' ||
      tabletHandMappings.four_fingers === 'scroll_down'
    ) {
      tabletHandMappings.four_fingers = 'two_hand_zoom_mode';
    }

    const needsFistPalmMigration = !localStorage.getItem(FIST_PALM_MIGRATION_KEY);
    if (needsFistPalmMigration || phoneHandMappings.closed_fist === 'volume_mute') {
      phoneHandMappings.closed_fist = 'lock_screen';
    }
    if (needsFistPalmMigration || tabletHandMappings.closed_fist === 'volume_mute') {
      tabletHandMappings.closed_fist = 'lock_screen';
    }
    if (needsFistPalmMigration || phoneHandMappings.open_palm === 'media_play_pause') {
      phoneHandMappings.open_palm = 'home';
    }
    if (needsFistPalmMigration || tabletHandMappings.open_palm === 'media_play_pause') {
      tabletHandMappings.open_palm = 'home';
    }

    const needsLaptopTouchpadMigration = !localStorage.getItem(LAPTOP_TOUCHPAD_MIGRATION_KEY);
    const mergedTouchpad = {
      ...DEFAULT_SETTINGS.touchpad,
      ...(parsed.touchpad ?? {}),
    };
    if (needsLaptopTouchpadMigration) {
      mergedTouchpad.twoFingerDrawMode = false;
      mergedTouchpad.pointerAcceleration = 'balanced';
      mergedTouchpad.scrollInertia = true;
      mergedTouchpad.tapAndDrag = true;
      mergedTouchpad.dragLockContinuation = true;
      mergedTouchpad.bottomRightClickZone = true;
      mergedTouchpad.palmRejection = true;
    }

    const mergedSettings: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...parsed,
      githubRepo: (parsed.githubRepo ?? '').trim() || DEFAULT_SETTINGS.githubRepo,
      tabletUnlockPin: typeof parsed.tabletUnlockPin === 'string' ? parsed.tabletUnlockPin.slice(0, 32) : '',
      nahEffect: {
        ...DEFAULT_SETTINGS.nahEffect,
        ...(parsed.nahEffect ?? {}),
      },
      touchpad: mergedTouchpad,
      phoneCamera: {
        ...DEFAULT_SETTINGS.phoneCamera,
        ...(parsed.phoneCamera ?? {}),
      },
      tabletCamera: {
        ...DEFAULT_SETTINGS.tabletCamera,
        ...(parsed.tabletCamera ?? {}),
      },
      touchMappings: {
        ...DEFAULT_TOUCH_MAPPINGS,
        ...(parsed.touchMappings ?? {}),
      },
      phoneHandMappings,
      tabletHandMappings,
    };

    if (needsFourFingersZoomMigration || needsFistPalmMigration || needsLaptopTouchpadMigration) {
      try {
        if (needsFourFingersZoomMigration) {
          localStorage.setItem(FOUR_FINGERS_ZOOM_MIGRATION_KEY, '1');
        }
        if (needsFistPalmMigration) {
          localStorage.setItem(FIST_PALM_MIGRATION_KEY, '1');
        }
        if (needsLaptopTouchpadMigration) {
          localStorage.setItem(LAPTOP_TOUCHPAD_MIGRATION_KEY, '1');
        }
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(mergedSettings));
      } catch {
        // ignore storage errors
      }
    }

    return mergedSettings;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage quota or private mode
  }
}

export function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return code;
}

export function loadSavedRoomCode(): string {
  try {
    const saved = localStorage.getItem(ROOM_STORAGE_KEY);
    if (saved && /^[A-Z0-9]{6}$/.test(saved)) return saved;
  } catch {
    // ignore
  }
  const generated = generateRoomCode();
  saveRoomCode(generated);
  return generated;
}

export function saveRoomCode(code: string): void {
  try {
    localStorage.setItem(ROOM_STORAGE_KEY, code.toUpperCase());
  } catch {
    // ignore
  }
}

export function triggerHaptic(enabled: boolean, pattern: number | number[] = 12): void {
  if (!enabled) return;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // ignore
  }
}

/**
 * Forwards normalized cursor coordinates (0..1) to the native Android Accessibility bridge.
 */
export function dispatchNativeCursorBridge(x: number, y: number): void {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.onCursorMove === 'function') {
      bridge.onCursorMove(x, y);
    }
  } catch {
    // ignore
  }
}

export function dispatchNativePointerDownBridge(x = -1, y = -1): void {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.onPointerDown === 'function') {
      bridge.onPointerDown(x, y);
    }
  } catch {
    // ignore
  }
}

export function dispatchNativePointerUpBridge(x = -1, y = -1): void {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.onPointerUp === 'function') {
      bridge.onPointerUp(x, y);
    }
  } catch {
    // ignore
  }
}

export function dispatchNativeScrollBridge(dx: number, dy: number): void {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.onScrollDelta === 'function') {
      bridge.onScrollDelta(dx, dy);
    }
  } catch {
    // ignore
  }
}

export function dispatchNativeVolumeBridge(percent: number): void {
  try {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.onVolumeSet === 'function') {
      bridge.onVolumeSet(clamped);
    }
  } catch {
    // ignore
  }
}

export function dispatchNativeTextBridge(text: string): void {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.onTextInput === 'function') {
      bridge.onTextInput(text);
    }
  } catch {
    // ignore
  }
}

export function setAndroidUnlockPin(pin: string): void {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.setUnlockPin === 'function') {
      bridge.setUnlockPin(pin.trim().slice(0, 32));
    }
  } catch {
    // ignore
  }
}

export function getAndroidInstalledApps(): RemoteAppInfo[] {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.getInstalledApps === 'function') {
      const raw = bridge.getInstalledApps();
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((item): item is RemoteAppInfo => Boolean(item && typeof item.packageName === 'string' && typeof item.label === 'string'))
        .map((item) => ({
          packageName: item.packageName.trim(),
          label: item.label.trim(),
          category: item.category,
        }))
        .filter((item) => item.packageName.length > 0 && item.label.length > 0)
        .slice(0, 180);
    }
  } catch {
    // ignore
  }
  return [];
}

export function launchAndroidApp(packageName: string, fallbackQuery = ''): boolean {
  try {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.launchApp === 'function') {
      return Boolean(bridge.launchApp(packageName.trim(), fallbackQuery.trim()));
    }
  } catch {
    // ignore
  }
  return false;
}

export function loadCachedRemoteApps(): { apps: RemoteAppInfo[]; scannedAt: number } {
  try {
    const raw = localStorage.getItem(REMOTE_APPS_STORAGE_KEY);
    if (!raw) return { apps: [], scannedAt: 0 };
    const parsed = JSON.parse(raw) as { apps?: RemoteAppInfo[]; scannedAt?: number };
    if (!Array.isArray(parsed.apps)) return { apps: [], scannedAt: 0 };
    const clean = parsed.apps
      .filter((item) => item && typeof item.packageName === 'string' && typeof item.label === 'string')
      .slice(0, 180);
    return {
      apps: clean,
      scannedAt: typeof parsed.scannedAt === 'number' ? parsed.scannedAt : 0,
    };
  } catch {
    return { apps: [], scannedAt: 0 };
  }
}

export function saveCachedRemoteApps(apps: RemoteAppInfo[], scannedAt: number): void {
  try {
    localStorage.setItem(
      REMOTE_APPS_STORAGE_KEY,
      JSON.stringify({ apps: apps.slice(0, 180), scannedAt })
    );
  } catch {
    // ignore
  }
}

/**
 * Dispatches structured events so the Android Capacitor native AccessibilityService
 * can execute AsafAir actions system-wide on the controlled tablet.
 */
export function dispatchNativeActionBridge(payload: {
  action: ActionId;
  source: InputSource;
  gestureLabel: string;
  customLabel?: string;
  pin?: string;
  nahEffect?: NahEffectSettings;
}): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('touchair:action', { detail: payload }));
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.onAction === 'function') {
      bridge.onAction(JSON.stringify(payload));
    }
  } catch {
    // ignore
  }
}
