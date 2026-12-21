import {
  DEFAULT_HAND_MAPPINGS,
  DEFAULT_SETTINGS,
  DEFAULT_TOUCH_MAPPINGS,
  type ActionId,
  type AppSettings,
  type InputSource,
} from '../types/control';

const SETTINGS_STORAGE_KEY = 'touchair_settings_v1';
const ROOM_STORAGE_KEY = 'touchair_last_room_v1';

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      touchpad: {
        ...DEFAULT_SETTINGS.touchpad,
        ...(parsed.touchpad ?? {}),
      },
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
      phoneHandMappings: {
        ...DEFAULT_HAND_MAPPINGS,
        ...(parsed.phoneHandMappings ?? {}),
      },
      tabletHandMappings: {
        ...DEFAULT_HAND_MAPPINGS,
        ...(parsed.tabletHandMappings ?? {}),
      },
    };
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
 * Dispatches structured events so an Android Capacitor native bridge or
 * AccessibilityService wrapper can intercept TouchAir actions natively.
 */
export function dispatchNativeActionBridge(payload: {
  action: ActionId;
  source: InputSource;
  gestureLabel: string;
  customLabel?: string;
}): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('touchair:action', { detail: payload }));
    const nativeBridge = (window as unknown as { TouchAirAndroid?: { onAction?: (json: string) => void } })
      .TouchAirAndroid;
    if (nativeBridge && typeof nativeBridge.onAction === 'function') {
      nativeBridge.onAction(JSON.stringify(payload));
    }
  } catch {
    // ignore
  }
}
