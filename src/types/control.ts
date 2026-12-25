export type DeviceRole = 'phone' | 'tablet';

export type NavigationTab = 'touchpad' | 'camera' | 'tablet' | 'settings';

export type TouchGestureId =
  | 'tap_1'
  | 'tap_2'
  | 'tap_3'
  | 'tap_4'
  | 'swipe_3_up'
  | 'swipe_3_down'
  | 'swipe_3_left'
  | 'swipe_3_right'
  | 'swipe_4_left'
  | 'swipe_4_right'
  | 'pinch_in'
  | 'pinch_out';

export type HandGestureId =
  | 'open_palm'
  | 'closed_fist'
  | 'pinch_click'
  | 'victory'
  | 'thumbs_up'
  | 'thumbs_down'
  | 'three_fingers'
  | 'four_fingers'
  | 'rock_sign'
  | 'nah_sign';

export type ActionId =
  | 'none'
  | 'left_click'
  | 'right_click'
  | 'middle_click'
  | 'double_click'
  | 'drag_lock'
  | 'draw_mode'
  | 'two_hand_mode'
  | 'two_hand_zoom_mode'
  | 'home'
  | 'back'
  | 'recents'
  | 'notifications'
  | 'screenshot'
  | 'split_screen'
  | 'lock_screen'
  | 'unlock_tablet'
  | 'zoom_in'
  | 'zoom_out'
  | 'scroll_up'
  | 'scroll_down'
  | 'prev_tab'
  | 'next_tab'
  | 'media_play_pause'
  | 'media_next'
  | 'media_prev'
  | 'volume_up'
  | 'volume_down'
  | 'volume_mute'
  | 'slide_next'
  | 'slide_prev'
  | 'toggle_laser'
  | 'copy'
  | 'paste'
  | 'undo'
  | 'nah_popup'
  | 'custom_shortcut';

export type ActionCategory =
  | 'İmleç ve Tıklama'
  | 'Sistem'
  | 'Gezinme ve Görünüm'
  | 'Medya ve Ses'
  | 'Sunum ve Kısayol';

export interface ActionDefinition {
  id: ActionId;
  label: string;
  category: ActionCategory;
  shortcutHint?: string;
}

export interface GestureMetadata {
  id: string;
  label: string;
  description: string;
  fingerCount?: number;
}

export type PointerAccelerationMode = 'off' | 'balanced' | 'precision';

export interface TouchpadSettings {
  sensitivity: number; // 0.4 - 3.5
  pointerAcceleration: PointerAccelerationMode; // Ballistic laptop pointer curve
  scrollSpeed: number; // 0.4 - 3.0
  scrollInertia: boolean; // Kinetic smooth scrolling momentum
  twoFingerDrawMode: boolean; // false = laptop 2-finger scroll (default), true = 2-finger press-and-hold draw/move
  naturalScroll: boolean;
  tapToClick: boolean;
  tapAndDrag: boolean; // Double-tap & hold to drag with 1 finger (MacBook / Windows Precision)
  dragLockContinuation: boolean; // Brief grace window at pad edge to lift and keep dragging
  threeFingerDrag: boolean; // MacBook 3-finger drag (moves pointer with press held)
  edgeScroll: boolean; // Right-edge 1-finger vertical scroll strip
  bottomRightClickZone: boolean; // Tapping bottom-right corner acts as right-click
  palmRejection: boolean; // Filters wide accidental palm contacts
  hapticFeedback: boolean;
  showMouseButtons: boolean;
  showTouchRipples: boolean;
}

export type CameraPerformanceMode = 'fast' | 'balanced' | 'quality';

export interface CameraTrackingSettings {
  enabled: boolean;
  facingMode: 'user' | 'environment';
  performanceMode: CameraPerformanceMode;
  mirror: boolean;
  showSkeleton: boolean;
  airCursorEnabled: boolean;
  confidenceThreshold: number; // 0.45 - 0.9
  holdDurationMs: number; // 200 - 1200
  cooldownMs: number; // 350 - 1800
  zoomSensitivity: number; // 0.4 - 2.5
}

export type NahEffectPreset = 'nah_stamp' | 'error_403' | 'confetti_troll' | 'custom';
export type NahEffectColor = 'crimson' | 'amber' | 'emerald' | 'violet';

export interface NahEffectSettings {
  preset: NahEffectPreset;
  headline: string;
  subtitle: string;
  color: NahEffectColor;
  durationMs: number;
  soundEnabled: boolean;
}

export interface AppSettings {
  touchpad: TouchpadSettings;
  phoneCamera: CameraTrackingSettings;
  tabletCamera: CameraTrackingSettings;
  touchMappings: Record<TouchGestureId, ActionId>;
  phoneHandMappings: Record<HandGestureId, ActionId>;
  tabletHandMappings: Record<HandGestureId, ActionId>;
  syncCameraMappings: boolean;
  customShortcutLabel: string;
  nahEffect: NahEffectSettings;
  tabletUnlockPin: string;
  customServerUrl: string;
  githubRepo: string;
  autoCheckUpdates: boolean;
  theme: 'dark' | 'light';
}

export type InputSource = 'touchpad' | 'phone_camera' | 'tablet_camera' | 'keyboard';

export interface ExecutedActionEvent {
  id: string;
  action: ActionId;
  source: InputSource;
  gestureLabel: string;
  timestamp: number;
  customLabel?: string;
}

export interface CursorState {
  x: number; // 0..1 normalized
  y: number; // 0..1 normalized
  pressed: boolean;
  dragLocked: boolean;
  laserMode: boolean;
}

export interface RoomPeer {
  id: string;
  role: DeviceRole;
  name: string;
  connectedAt: number;
}

export type RemoteAppCategory = 'core' | 'media' | 'social' | 'notes' | 'tools' | 'other';

export interface RemoteAppInfo {
  packageName: string;
  label: string;
  category?: RemoteAppCategory;
}

export type WsClientMessage =
  | { type: 'room:join'; roomCode: string; role: DeviceRole; deviceName: string }
  | { type: 'cursor:delta'; dx: number; dy: number; source: InputSource }
  | { type: 'cursor:absolute'; x: number; y: number; source: InputSource }
  | { type: 'pointer:down'; x?: number; y?: number; source: InputSource }
  | { type: 'pointer:up'; x?: number; y?: number; source: InputSource }
  | { type: 'cursor:scroll'; dx: number; dy: number }
  | { type: 'volume:set'; level: number; source: InputSource }
  | { type: 'action:trigger'; action: ActionId; source: InputSource; gestureLabel: string; customLabel?: string; pin?: string; nahEffect?: NahEffectSettings }
  | { type: 'text:input'; text: string }
  | { type: 'settings:sync'; settings: Partial<AppSettings> }
  | { type: 'apps:scan' }
  | { type: 'apps:list'; apps: RemoteAppInfo[]; scannedAt: number }
  | { type: 'app:launch'; packageName: string; label: string; aliasKey?: string }
  | { type: 'ping'; ts: number };

export type WsServerMessage =
  | { type: 'room:joined'; roomCode: string; clientId: string; peers: RoomPeer[] }
  | { type: 'room:peers'; peers: RoomPeer[] }
  | { type: 'cursor:delta'; dx: number; dy: number; source: InputSource; senderId: string }
  | { type: 'cursor:absolute'; x: number; y: number; source: InputSource; senderId: string }
  | { type: 'pointer:down'; x?: number; y?: number; source: InputSource; senderId: string }
  | { type: 'pointer:up'; x?: number; y?: number; source: InputSource; senderId: string }
  | { type: 'cursor:scroll'; dx: number; dy: number; senderId: string }
  | { type: 'volume:set'; level: number; source: InputSource; senderId: string }
  | { type: 'action:trigger'; action: ActionId; source: InputSource; gestureLabel: string; customLabel?: string; pin?: string; nahEffect?: NahEffectSettings; senderId: string }
  | { type: 'text:input'; text: string; senderId: string }
  | { type: 'settings:sync'; settings: Partial<AppSettings>; senderId: string }
  | { type: 'apps:scan'; senderId: string }
  | { type: 'apps:list'; apps: RemoteAppInfo[]; scannedAt: number; senderId: string }
  | { type: 'app:launch'; packageName: string; label: string; aliasKey?: string; senderId: string }
  | { type: 'pong'; ts: number }
  | { type: 'error'; message: string };

export const ACTION_CATALOG: ActionDefinition[] = [
  { id: 'none', label: 'Atama Yok (Devre Dışı)', category: 'İmleç ve Tıklama' },
  { id: 'left_click', label: 'Sol Tık', category: 'İmleç ve Tıklama', shortcutHint: 'LMB' },
  { id: 'right_click', label: 'Sağ Tık (Bağlam Menüsü)', category: 'İmleç ve Tıklama', shortcutHint: 'RMB' },
  { id: 'middle_click', label: 'Orta Tık', category: 'İmleç ve Tıklama', shortcutHint: 'MMB' },
  { id: 'double_click', label: 'Çift Tık', category: 'İmleç ve Tıklama', shortcutHint: '2× LMB' },
  { id: 'drag_lock', label: 'Sürükle Bırak Kilidi', category: 'İmleç ve Tıklama', shortcutHint: 'Hold' },
  { id: 'draw_mode', label: 'Çizim / Taşıma / Basılı Hareket Modu', category: 'İmleç ve Tıklama', shortcutHint: 'Draw' },
  { id: 'two_hand_mode', label: 'Çift El Modu 1 (Rock · Ses & Oynat)', category: 'İmleç ve Tıklama', shortcutHint: '2-El 1' },
  { id: 'two_hand_zoom_mode', label: 'Çift El Modu 2 (4 Parmak · Zoom)', category: 'İmleç ve Tıklama', shortcutHint: '2-El 2' },

  { id: 'home', label: 'Ana Ekran', category: 'Sistem', shortcutHint: 'Home' },
  { id: 'back', label: 'Geri Dön', category: 'Sistem', shortcutHint: 'Back' },
  { id: 'recents', label: 'Son Uygulamalar', category: 'Sistem', shortcutHint: 'Overview' },
  { id: 'notifications', label: 'Bildirim Paneli', category: 'Sistem', shortcutHint: 'Shade' },
  { id: 'screenshot', label: 'Ekran Görüntüsü Al', category: 'Sistem', shortcutHint: 'PrtSc' },
  { id: 'split_screen', label: 'Bölünmüş Ekran', category: 'Sistem', shortcutHint: 'Split' },
  { id: 'lock_screen', label: 'Ekranı Kilitle', category: 'Sistem', shortcutHint: 'Lock' },
  { id: 'unlock_tablet', label: 'Tableti Şifreyle Aç (Otomatik Kilit Aç)', category: 'Sistem', shortcutHint: 'Unlock' },

  { id: 'zoom_in', label: 'Yakınlaştır (+)', category: 'Gezinme ve Görünüm', shortcutHint: 'Ctrl +' },
  { id: 'zoom_out', label: 'Uzaklaştır (-)', category: 'Gezinme ve Görünüm', shortcutHint: 'Ctrl -' },
  { id: 'scroll_up', label: 'Sayfayı Yukarı Kaydır', category: 'Gezinme ve Görünüm', shortcutHint: 'PgUp' },
  { id: 'scroll_down', label: 'Sayfayı Aşağı Kaydır', category: 'Gezinme ve Görünüm', shortcutHint: 'PgDn' },
  { id: 'prev_tab', label: 'Önceki Sekme / Uygulama', category: 'Gezinme ve Görünüm', shortcutHint: 'Alt ←' },
  { id: 'next_tab', label: 'Sonraki Sekme / Uygulama', category: 'Gezinme ve Görünüm', shortcutHint: 'Alt →' },

  { id: 'media_play_pause', label: 'Oynat / Duraklat', category: 'Medya ve Ses', shortcutHint: 'Play' },
  { id: 'media_next', label: 'Sonraki Parça', category: 'Medya ve Ses', shortcutHint: 'Next' },
  { id: 'media_prev', label: 'Önceki Parça', category: 'Medya ve Ses', shortcutHint: 'Prev' },
  { id: 'volume_up', label: 'Sesi Artır', category: 'Medya ve Ses', shortcutHint: 'Vol +' },
  { id: 'volume_down', label: 'Sesi Azalt', category: 'Medya ve Ses', shortcutHint: 'Vol -' },
  { id: 'volume_mute', label: 'Sesi Kapat / Aç', category: 'Medya ve Ses', shortcutHint: 'Mute' },

  { id: 'slide_next', label: 'Sonraki Slayt', category: 'Sunum ve Kısayol', shortcutHint: '→' },
  { id: 'slide_prev', label: 'Önceki Slayt', category: 'Sunum ve Kısayol', shortcutHint: '←' },
  { id: 'toggle_laser', label: 'Lazer İşaretçi Aç / Kapa', category: 'Sunum ve Kısayol', shortcutHint: 'Laser' },
  { id: 'copy', label: 'Kopyala', category: 'Sunum ve Kısayol', shortcutHint: 'Ctrl+C' },
  { id: 'paste', label: 'Yapıştır', category: 'Sunum ve Kısayol', shortcutHint: 'Ctrl+V' },
  { id: 'undo', label: 'Geri Al', category: 'Sunum ve Kısayol', shortcutHint: 'Ctrl+Z' },
  { id: 'nah_popup', label: 'Nah! İkonik Ekran Efekti', category: 'Sunum ve Kısayol', shortcutHint: 'NAH!' },
  { id: 'custom_shortcut', label: 'Özel Kısayol Komutu', category: 'Sunum ve Kısayol', shortcutHint: 'Custom' },
];

export const TOUCH_GESTURES: GestureMetadata[] = [
  { id: 'tap_1', label: '1 Parmak Dokunuşu', description: 'Yüzeye tek parmakla kısa dokunma', fingerCount: 1 },
  { id: 'tap_2', label: '2 Parmak Dokunuşu', description: 'İki parmakla eşzamanlı kısa dokunma', fingerCount: 2 },
  { id: 'tap_3', label: '3 Parmak Dokunuşu', description: 'Üç parmakla eşzamanlı dokunma', fingerCount: 3 },
  { id: 'tap_4', label: '4 Parmak Dokunuşu', description: 'Dört parmakla eşzamanlı dokunma', fingerCount: 4 },
  { id: 'swipe_3_up', label: '3 Parmak Yukarı Kaydırma', description: 'Üç parmakla yukarı doğru hızlı kaydırma', fingerCount: 3 },
  { id: 'swipe_3_down', label: '3 Parmak Aşağı Kaydırma', description: 'Üç parmakla aşağı doğru hızlı kaydırma', fingerCount: 3 },
  { id: 'swipe_3_left', label: '3 Parmak Sola Kaydırma', description: 'Üç parmakla sola doğru kaydırma', fingerCount: 3 },
  { id: 'swipe_3_right', label: '3 Parmak Sağa Kaydırma', description: 'Üç parmakla sağa doğru kaydırma', fingerCount: 3 },
  { id: 'swipe_4_left', label: '4 Parmak Sola Kaydırma', description: 'Dört parmakla sola doğru geçiş', fingerCount: 4 },
  { id: 'swipe_4_right', label: '4 Parmak Sağa Kaydırma', description: 'Dört parmakla sağa doğru geçiş', fingerCount: 4 },
  { id: 'pinch_in', label: '2 Parmak Kıstırma (İçe)', description: 'İki parmağı birbirine yaklaştırma', fingerCount: 2 },
  { id: 'pinch_out', label: '2 Parmak Açma (Dışa)', description: 'İki parmağı birbirinden uzaklaştırma', fingerCount: 2 },
];

export const HAND_GESTURES: GestureMetadata[] = [
  { id: 'open_palm', label: 'Açık Avuç (5 Parmak)', description: 'Tüm parmaklar açık şekilde kameraya gösterme' },
  { id: 'closed_fist', label: 'Kapalı Yumruk', description: 'Tüm parmaklar kapalı yumruk pozisyonu' },
  {
    id: 'pinch_click',
    label: 'Başparmak-İşaret Kıstırma (Sol Tık)',
    description: 'Başparmak ve işaret parmağını birleştirerek tek Sol Tık yapar',
  },
  {
    id: 'victory',
    label: 'Zafer İşareti (Taşı / Çiz / Kaydır)',
    description: 'İşaret ve orta parmak açıkken basılı tutarak cisim taşır, çizer veya sola/sağa kaydırır',
  },
  { id: 'thumbs_up', label: 'Başparmak Yukarı', description: 'Sadece başparmak yukarı yönlü açık' },
  { id: 'thumbs_down', label: 'Başparmak Aşağı', description: 'Sadece başparmak aşağı yönlü açık' },
  { id: 'three_fingers', label: 'Üç Parmak', description: 'İşaret, orta ve yüzük parmağı açık' },
  {
    id: 'four_fingers',
    label: 'Dört Parmak (2. Çift El Modu · Zoom)',
    description: 'Ana elde 4 parmak açıkken 2. çift el modunu açar; 2. elin başparmak–işaret parmağı mesafesi Zoom yapar',
  },
  {
    id: 'rock_sign',
    label: 'Rock İşareti (1. Çift El Modu · Ses/Oynat)',
    description: 'İşaret ve serçe parmak açıkken 1. çift el modunu (Ses, Oynat/Duraklat) açar',
  },
  {
    id: 'nah_sign',
    label: 'Nah İşareti (İkonik Ekran Efekti)',
    description: 'Başparmak işaret ve orta parmak arasına sıkıştırıldığında ekranda aniden ikonik efekt çıkarır',
  },
];

export const DEFAULT_TOUCH_MAPPINGS: Record<TouchGestureId, ActionId> = {
  tap_1: 'left_click',
  tap_2: 'right_click',
  tap_3: 'middle_click',
  tap_4: 'notifications',
  swipe_3_up: 'recents',
  swipe_3_down: 'home',
  swipe_3_left: 'prev_tab',
  swipe_3_right: 'next_tab',
  swipe_4_left: 'media_prev',
  swipe_4_right: 'media_next',
  pinch_in: 'zoom_out',
  pinch_out: 'zoom_in',
};

export const DEFAULT_HAND_MAPPINGS: Record<HandGestureId, ActionId> = {
  open_palm: 'home',
  closed_fist: 'lock_screen',
  pinch_click: 'left_click',
  victory: 'draw_mode',
  thumbs_up: 'volume_up',
  thumbs_down: 'volume_down',
  three_fingers: 'recents',
  four_fingers: 'two_hand_zoom_mode',
  rock_sign: 'two_hand_mode',
  nah_sign: 'nah_popup',
};

export const DEFAULT_SETTINGS: AppSettings = {
  touchpad: {
    sensitivity: 1.45,
    pointerAcceleration: 'balanced',
    scrollSpeed: 1.25,
    scrollInertia: true,
    twoFingerDrawMode: false,
    naturalScroll: true,
    tapToClick: true,
    tapAndDrag: true,
    dragLockContinuation: true,
    threeFingerDrag: false,
    edgeScroll: false,
    bottomRightClickZone: true,
    palmRejection: true,
    hapticFeedback: true,
    showMouseButtons: true,
    showTouchRipples: true,
  },
  phoneCamera: {
    enabled: false,
    facingMode: 'user',
    performanceMode: 'fast',
    mirror: true,
    showSkeleton: true,
    airCursorEnabled: true,
    confidenceThreshold: 0.65,
    holdDurationMs: 420,
    cooldownMs: 700,
    zoomSensitivity: 1.0,
  },
  tabletCamera: {
    enabled: false,
    facingMode: 'user',
    performanceMode: 'fast',
    mirror: true,
    showSkeleton: true,
    airCursorEnabled: true,
    confidenceThreshold: 0.65,
    holdDurationMs: 420,
    cooldownMs: 700,
    zoomSensitivity: 1.0,
  },
  touchMappings: { ...DEFAULT_TOUCH_MAPPINGS },
  phoneHandMappings: { ...DEFAULT_HAND_MAPPINGS },
  tabletHandMappings: { ...DEFAULT_HAND_MAPPINGS },
  syncCameraMappings: false,
  customShortcutLabel: 'Ctrl+Shift+S',
  nahEffect: {
    preset: 'nah_stamp',
    headline: 'NAH ALIRSIN!',
    subtitle: 'Erişim Reddedildi · Özel Hareket',
    color: 'crimson',
    durationMs: 2400,
    soundEnabled: true,
  },
  tabletUnlockPin: '',
  customServerUrl: '',
  githubRepo: 'rdufx/TouchAir',
  autoCheckUpdates: false,
  theme: 'dark',
};

export function getActionDefinition(actionId: ActionId): ActionDefinition {
  return ACTION_CATALOG.find((a) => a.id === actionId) ?? ACTION_CATALOG[0];
}
