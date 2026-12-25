import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Hand,
  KeyRound,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tablet,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  isAndroidAccessibilityEnabled,
  isAndroidNativeBridgeAvailable,
  openAndroidAccessibilitySettings,
  openAndroidAppDetailsSettings,
} from '../lib/storage';
import {
  BUILD_GITHUB_REPO,
  formatBytes,
  getInstalledAppVersion,
  openNativeExternalUrl,
  openNativeInstallPermissionSettings,
  resolveEffectiveGithubRepo,
  triggerNativeUninstallApp,
  type GithubUpdateCheckResult,
  type NativeUpdateProgress,
} from '../lib/updater';
import {
  ACTION_CATALOG,
  DEFAULT_SETTINGS,
  HAND_GESTURES,
  TOUCH_GESTURES,
  type ActionCategory,
  type ActionId,
  type AppSettings,
  type CameraPerformanceMode,
  type CameraTrackingSettings,
  type HandGestureId,
  type NahEffectColor,
  type NahEffectPreset,
  type NahEffectSettings,
  type PointerAccelerationMode,
  type TouchGestureId,
  type TouchpadSettings,
} from '../types/control';

export type SettingsSection = 'touch' | 'phone_camera' | 'tablet_camera' | 'android';

interface SettingsViewProps {
  settings: AppSettings;
  initialSection?: SettingsSection;
  onChangeSettings: (next: AppSettings) => void;
  onSyncToPeers: () => void;
  updateInfo?: GithubUpdateCheckResult | null;
  updateChecking?: boolean;
  updateProgress?: NativeUpdateProgress;
  onCheckForUpdates?: () => void;
  onStartUpdateDownload?: () => void;
  onInstallPendingUpdate?: () => void;
  onPreviewNahEffect?: () => void;
  onTestUnlockPin?: () => void;
}

const ACTION_CATEGORIES: ActionCategory[] = [
  'İmleç ve Tıklama',
  'Sistem',
  'Gezinme ve Görünüm',
  'Medya ve Ses',
  'Sunum ve Kısayol',
];

function ActionSelect({
  value,
  onChange,
  ariaLabel,
}: {
  value: ActionId;
  onChange: (next: ActionId) => void;
  ariaLabel: string;
}) {
  return (
    <select
      aria-label={ariaLabel}
      value={value}
      onChange={(e) => onChange(e.target.value as ActionId)}
      className="w-full sm:w-64 min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0E1013] border border-slate-200 dark:border-[#2A303C] text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 cursor-pointer"
    >
      {ACTION_CATEGORIES.map((category) => (
        <optgroup key={category} label={category}>
          {ACTION_CATALOG.filter((a) => a.category === category).map((act) => (
            <option key={act.id} value={act.id}>
              {act.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

function CameraTuningBlock({
  title,
  cameraSettings,
  onPatch,
}: {
  title: string;
  cameraSettings: CameraTrackingSettings;
  onPatch: (patch: Partial<CameraTrackingSettings>) => void;
}) {
  return (
    <div className="rounded-2xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#262B35] p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0E1013] border border-slate-200 dark:border-[#252A34]">
          {(
            [
              { id: 'fast', label: 'Hızlı (320p · 30fps)' },
              { id: 'balanced', label: 'Dengeli (480p)' },
              { id: 'quality', label: 'Yüksek (640p)' },
            ] as Array<{ id: CameraPerformanceMode; label: string }>
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => onPatch({ performanceMode: mode.id })}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                (cameraSettings.performanceMode ?? 'fast') === mode.id
                  ? 'bg-white dark:bg-[#222732] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <label className="block">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="text-slate-600 dark:text-slate-300">Algılama Güven Eşiği</span>
            <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
              %{Math.round(cameraSettings.confidenceThreshold * 100)}
            </span>
          </div>
          <input
            type="range"
            min={0.45}
            max={0.9}
            step={0.05}
            value={cameraSettings.confidenceThreshold}
            onChange={(e) => onPatch({ confidenceThreshold: Number(e.target.value) })}
            className="w-full accent-blue-600 cursor-pointer"
          />
        </label>

        <label className="block">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="text-slate-600 dark:text-slate-300">Hareket Tutma Süresi</span>
            <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {cameraSettings.holdDurationMs} ms
            </span>
          </div>
          <input
            type="range"
            min={200}
            max={1200}
            step={40}
            value={cameraSettings.holdDurationMs}
            onChange={(e) => onPatch({ holdDurationMs: Number(e.target.value) })}
            className="w-full accent-blue-600 cursor-pointer"
          />
        </label>

        <label className="block">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="text-slate-600 dark:text-slate-300">Tekrar Bekleme (Cooldown)</span>
            <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {cameraSettings.cooldownMs} ms
            </span>
          </div>
          <input
            type="range"
            min={350}
            max={1800}
            step={50}
            value={cameraSettings.cooldownMs}
            onChange={(e) => onPatch({ cooldownMs: Number(e.target.value) })}
            className="w-full accent-blue-600 cursor-pointer"
          />
        </label>

        <label className="block">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="text-slate-600 dark:text-slate-300">Zoom Hassasiyeti (4 Parmak)</span>
            <span className="font-mono tabular-nums text-cyan-700 dark:text-cyan-400 font-semibold">
              {(cameraSettings.zoomSensitivity ?? 1.0).toFixed(1)}×
            </span>
          </div>
          <input
            type="range"
            min={0.4}
            max={2.5}
            step={0.1}
            value={cameraSettings.zoomSensitivity ?? 1.0}
            onChange={(e) => onPatch({ zoomSensitivity: Number(e.target.value) })}
            className="w-full accent-cyan-600 cursor-pointer"
          />
        </label>
      </div>

      <div className="flex flex-wrap gap-3 pt-1">
        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={cameraSettings.airCursorEnabled}
            onChange={(e) => onPatch({ airCursorEnabled: e.target.checked })}
            className="w-4 h-4 rounded accent-blue-600"
          />
          İşaret parmağıyla hava imleci
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={cameraSettings.showSkeleton}
            onChange={(e) => onPatch({ showSkeleton: e.target.checked })}
            className="w-4 h-4 rounded accent-blue-600"
          />
          21 nokta el iskeleti çizimi
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={cameraSettings.mirror}
            onChange={(e) => onPatch({ mirror: e.target.checked })}
            className="w-4 h-4 rounded accent-blue-600"
          />
          Ayna görüntüsü
        </label>
      </div>
    </div>
  );
}

const NAH_PRESET_OPTIONS: Array<{
  id: NahEffectPreset;
  label: string;
  desc: string;
  defaultHeadline: string;
  defaultSubtitle: string;
  defaultColor: NahEffectColor;
}> = [
  {
    id: 'nah_stamp',
    label: 'Büyük Nah Damgası',
    desc: 'Ekrana çarpan resmi damga + şok dalgası',
    defaultHeadline: 'NAH ALIRSIN!',
    defaultSubtitle: 'İstek anında reddedildi',
    defaultColor: 'crimson',
  },
  {
    id: 'error_403',
    label: 'Yetki Yok · 403',
    desc: 'Terminal erişim reddedildi uyarısı',
    defaultHeadline: 'ERİŞİM YOK!',
    defaultSubtitle: 'Bu işlem için yetkin bulunmuyor',
    defaultColor: 'amber',
  },
  {
    id: 'confetti_troll',
    label: 'Sürpriz Patlama',
    desc: 'Renkli şeritler + retro sürpriz efekti',
    defaultHeadline: 'SÜRPRİZ: NAH!',
    defaultSubtitle: 'Beklediğin şey bu değildi',
    defaultColor: 'violet',
  },
  {
    id: 'custom',
    label: 'Özel Tema',
    desc: 'Kendi başlık, alt yazı ve rengini seç',
    defaultHeadline: 'OLMAZ ÖYLE ŞEY!',
    defaultSubtitle: 'Özel ekran mesajı',
    defaultColor: 'emerald',
  },
];

const NAH_COLOR_OPTIONS: Array<{ id: NahEffectColor; label: string; dotClass: string }> = [
  { id: 'crimson', label: 'Kırmızı', dotClass: 'bg-rose-600' },
  { id: 'amber', label: 'Altın', dotClass: 'bg-amber-500' },
  { id: 'emerald', label: 'Zümrüt', dotClass: 'bg-emerald-600' },
  { id: 'violet', label: 'Mor', dotClass: 'bg-violet-600' },
];

function NahEffectSettingsCard({
  effect,
  onPatch,
  onPreview,
}: {
  effect: NahEffectSettings;
  onPatch: (patch: Partial<NahEffectSettings>) => void;
  onPreview?: () => void;
}) {
  const handleSelectPreset = (presetItem: (typeof NAH_PRESET_OPTIONS)[number]) => {
    const knownDefaultHeadlines = new Set(NAH_PRESET_OPTIONS.map((p) => p.defaultHeadline));
    const knownDefaultSubtitles = new Set(NAH_PRESET_OPTIONS.map((p) => p.defaultSubtitle));
    onPatch({
      preset: presetItem.id,
      color: presetItem.defaultColor,
      headline: knownDefaultHeadlines.has(effect.headline) ? presetItem.defaultHeadline : effect.headline,
      subtitle: knownDefaultSubtitles.has(effect.subtitle) ? presetItem.defaultSubtitle : effect.subtitle,
    });
  };

  return (
    <div className="rounded-2xl bg-white dark:bg-[#16191F] border border-rose-500/35 p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-rose-500 shrink-0" />
            Nah İşareti · İkonik Ekran Efekti Özelleştirme
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Kameraya Nah işareti yapıldığında ekranda (ve Android tablette tüm uygulamaların üstünde) belirecek efekti
            seçip özelleştirin.
          </p>
        </div>
        {onPreview && (
          <button
            type="button"
            onClick={onPreview}
            className="min-h-[38px] px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            Efekti Şimdi Test Et
          </button>
        )}
      </div>

      {/* Preset Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
        {NAH_PRESET_OPTIONS.map((item) => {
          const selected = effect.preset === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectPreset(item)}
              className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                selected
                  ? 'bg-rose-500/10 border-rose-500 text-slate-900 dark:text-white'
                  : 'bg-slate-50 dark:bg-[#0E1013] border-slate-200 dark:border-[#262B35] text-slate-700 dark:text-slate-300 hover:border-rose-400/60'
              }`}
            >
              <div className="text-xs font-semibold">{item.label}</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">{item.desc}</div>
            </button>
          );
        })}
      </div>

      {/* Headline & Subtitle Inputs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Büyük Başlık Yazısı</span>
          <input
            type="text"
            maxLength={32}
            value={effect.headline}
            onChange={(e) => onPatch({ headline: e.target.value })}
            placeholder="NAH ALIRSIN!"
            className="mt-1.5 w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#0E1013] border border-slate-200 dark:border-[#2A303C] text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:border-rose-500"
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Alt Yazı (İsteğe Bağlı)</span>
          <input
            type="text"
            maxLength={60}
            value={effect.subtitle}
            onChange={(e) => onPatch({ subtitle: e.target.value })}
            placeholder="İstek anında reddedildi"
            className="mt-1.5 w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#0E1013] border border-slate-200 dark:border-[#2A303C] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-rose-500"
          />
        </label>
      </div>

      {/* Color, Duration, and Sound Controls */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center pt-1">
        <div>
          <div className="text-xs text-slate-600 dark:text-slate-300 mb-1.5">Vurgu Rengi</div>
          <div className="flex flex-wrap gap-1.5">
            {NAH_COLOR_OPTIONS.map((c) => {
              const active = effect.color === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onPatch({ color: c.id })}
                  className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 cursor-pointer transition-colors ${
                    active
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                      : 'bg-slate-50 dark:bg-[#0E1013] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-[#2A303C]'
                  }`}
                >
                  <span className={`w-2.5 h-2.5 rounded-full ${c.dotClass}`} />
                  {c.label}
                </button>
              );
            })}
          </div>
        </div>

        <label className="block">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="text-slate-600 dark:text-slate-300">Ekranda Kalma Süresi</span>
            <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {(effect.durationMs / 1000).toFixed(1)} sn
            </span>
          </div>
          <input
            type="range"
            min={1400}
            max={4500}
            step={100}
            value={effect.durationMs}
            onChange={(e) => onPatch({ durationMs: Number(e.target.value) })}
            className="w-full accent-rose-600 cursor-pointer"
          />
        </label>

        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer md:justify-end">
          <input
            type="checkbox"
            checked={effect.soundEnabled}
            onChange={(e) => onPatch({ soundEnabled: e.target.checked })}
            className="w-4 h-4 rounded accent-rose-600"
          />
          <Volume2 className="w-3.5 h-3.5 text-rose-500 shrink-0" />
          İkonik ses efekti (Boom / Uyarı)
        </label>
      </div>
    </div>
  );
}

export function SettingsView({
  settings,
  initialSection = 'touch',
  onChangeSettings,
  onSyncToPeers,
  updateInfo = null,
  updateChecking = false,
  updateProgress,
  onCheckForUpdates,
  onStartUpdateDownload,
  onInstallPendingUpdate,
  onPreviewNahEffect,
  onTestUnlockPin,
}: SettingsViewProps) {
  const [section, setSection] = useState<SettingsSection>(initialSection);
  const [syncedNotice, setSyncedNotice] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [showRepoEditor, setShowRepoEditor] = useState(false);
  const [showUnlockPin, setShowUnlockPin] = useState(false);
  const [isNativeAndroid] = useState(() => isAndroidNativeBridgeAvailable());
  const [accessibilityActive, setAccessibilityActive] = useState(() => isAndroidAccessibilityEnabled());
  const [installedVersion] = useState(() => getInstalledAppVersion());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const effectiveRepo = resolveEffectiveGithubRepo(settings.githubRepo);

  useEffect(() => {
    if (!isNativeAndroid) return;
    const refresh = () => setAccessibilityActive(isAndroidAccessibilityEnabled());
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [isNativeAndroid]);

  const handleTouchMappingChange = (gid: TouchGestureId, action: ActionId) => {
    onChangeSettings({
      ...settings,
      touchMappings: {
        ...settings.touchMappings,
        [gid]: action,
      },
    });
  };

  const handlePhoneHandMappingChange = (gid: HandGestureId, action: ActionId) => {
    onChangeSettings({
      ...settings,
      phoneHandMappings: {
        ...settings.phoneHandMappings,
        [gid]: action,
      },
    });
  };

  const handleTabletHandMappingChange = (gid: HandGestureId, action: ActionId) => {
    onChangeSettings({
      ...settings,
      tabletHandMappings: {
        ...settings.tabletHandMappings,
        [gid]: action,
      },
    });
  };

  const handleExportProfile = () => {
    const safeSettings: AppSettings = { ...settings, tabletUnlockPin: '' };
    const blob = new Blob([JSON.stringify(safeSettings, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'asafair-profil.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportProfile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as Partial<AppSettings>;
        onChangeSettings({
          ...DEFAULT_SETTINGS,
          ...parsed,
          touchpad: { ...DEFAULT_SETTINGS.touchpad, ...(parsed.touchpad ?? {}) },
          phoneCamera: { ...DEFAULT_SETTINGS.phoneCamera, ...(parsed.phoneCamera ?? {}) },
          tabletCamera: { ...DEFAULT_SETTINGS.tabletCamera, ...(parsed.tabletCamera ?? {}) },
          touchMappings: { ...DEFAULT_SETTINGS.touchMappings, ...(parsed.touchMappings ?? {}) },
          phoneHandMappings: { ...DEFAULT_SETTINGS.phoneHandMappings, ...(parsed.phoneHandMappings ?? {}) },
          tabletHandMappings: { ...DEFAULT_SETTINGS.tabletHandMappings, ...(parsed.tabletHandMappings ?? {}) },
          nahEffect: { ...DEFAULT_SETTINGS.nahEffect, ...(parsed.nahEffect ?? {}) },
        });
      } catch {
        setImportError('Profil dosyası okunamadı. Geçerli bir AsafAir JSON dosyası seçin.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleSyncClick = () => {
    onSyncToPeers();
    setSyncedNotice(true);
    window.setTimeout(() => setSyncedNotice(false), 1800);
  };

  return (
    <div className="space-y-5">
      {/* Header & Section Tabs */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Ayarlar ve Fonksiyon Atama
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Çoklu parmak hareketleri, telefon kamerası ve tablet kamerası komutlarını özelleştirin.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleSyncClick}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            {syncedNotice ? <Check className="w-4 h-4" /> : <Smartphone className="w-4 h-4" />}
            {syncedNotice ? 'Cihazlara Eşitlendi' : 'Eşli Cihaza Gönder'}
          </button>
          <button
            type="button"
            onClick={() => onChangeSettings({ ...DEFAULT_SETTINGS, theme: settings.theme })}
            className="min-h-[40px] px-3 py-2 rounded-xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#262B35] text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-red-500/60 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Sıfırla
          </button>
        </div>
      </div>

      {/* Segmented Category Selector */}
      <div className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl bg-slate-200/70 dark:bg-[#14171D] border border-slate-200/80 dark:border-[#232832]">
        {[
          { id: 'touch' as const, label: 'Çoklu Parmak', icon: Hand },
          { id: 'phone_camera' as const, label: 'Telefon Kamerası', icon: Camera },
          { id: 'tablet_camera' as const, label: 'Tablet Kamerası', icon: Tablet },
          { id: 'android' as const, label: 'Android & Profil', icon: Smartphone },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`flex-1 min-w-[130px] min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-white dark:bg-[#222732] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* SECTION 1: PRECISION LAPTOP TOUCHPAD & GESTURE MAPPINGS */}
      {section === 'touch' && (
        <div className="space-y-4">
          {/* Quick Laptop Trackpad Presets */}
          <div className="rounded-2xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#262B35] p-4 sm:p-5 space-y-3.5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Hazır Laptop Touchpad Profilleri
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Tek dokunuşla MacBook, Windows Precision veya Çizim odaklı trackpad mekaniklerine geçin.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {(
                [
                  {
                    id: 'macbook',
                    title: 'MacBook / Laptop',
                    desc: 'Dengeli ivme · 2P ataletli kaydırma · Çift dokun sürükle',
                    patch: {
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
                    },
                  },
                  {
                    id: 'windows',
                    title: 'Windows Precision',
                    desc: 'Hızlı ivme · Klasik kaydırma yönü · Sağ kenar şeridi',
                    patch: {
                      sensitivity: 1.6,
                      pointerAcceleration: 'precision',
                      scrollSpeed: 1.35,
                      scrollInertia: true,
                      twoFingerDrawMode: false,
                      naturalScroll: false,
                      tapToClick: true,
                      tapAndDrag: true,
                      dragLockContinuation: false,
                      threeFingerDrag: false,
                      edgeScroll: true,
                      bottomRightClickZone: true,
                      palmRejection: true,
                    },
                  },
                  {
                    id: 'mac3f',
                    title: 'MacBook 3-Parmak',
                    desc: '3 parmakla pencere/nesne sürükle · 2P kaydırma',
                    patch: {
                      sensitivity: 1.45,
                      pointerAcceleration: 'balanced',
                      scrollSpeed: 1.25,
                      scrollInertia: true,
                      twoFingerDrawMode: false,
                      naturalScroll: true,
                      tapToClick: true,
                      tapAndDrag: true,
                      dragLockContinuation: true,
                      threeFingerDrag: true,
                      edgeScroll: false,
                      bottomRightClickZone: true,
                      palmRejection: true,
                    },
                  },
                  {
                    id: 'draw',
                    title: 'Çizim & Not Modu',
                    desc: 'Doğrusal 1:1 imleç · 2P basılı çizim · Kenar kaydırma',
                    patch: {
                      sensitivity: 1.15,
                      pointerAcceleration: 'off',
                      scrollSpeed: 1.05,
                      scrollInertia: false,
                      twoFingerDrawMode: true,
                      naturalScroll: true,
                      tapToClick: true,
                      tapAndDrag: true,
                      dragLockContinuation: true,
                      threeFingerDrag: false,
                      edgeScroll: true,
                      bottomRightClickZone: false,
                      palmRejection: true,
                    },
                  },
                ] as Array<{ id: string; title: string; desc: string; patch: Partial<TouchpadSettings> }>
              ).map((preset) => {
                const isActive =
                  settings.touchpad.twoFingerDrawMode === preset.patch.twoFingerDrawMode &&
                  settings.touchpad.pointerAcceleration === preset.patch.pointerAcceleration &&
                  settings.touchpad.threeFingerDrag === preset.patch.threeFingerDrag &&
                  settings.touchpad.naturalScroll === preset.patch.naturalScroll &&
                  settings.touchpad.edgeScroll === preset.patch.edgeScroll;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      onChangeSettings({
                        ...settings,
                        touchpad: { ...settings.touchpad, ...preset.patch },
                      })
                    }
                    className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-emerald-500/10 border-emerald-500 text-slate-900 dark:text-white'
                        : 'bg-slate-50 dark:bg-[#0E1013] border-slate-200 dark:border-[#262B35] text-slate-700 dark:text-slate-300 hover:border-emerald-400/60'
                    }`}
                  >
                    <div className="text-xs font-semibold">{preset.title}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                      {preset.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Pointer Speed, Acceleration & 2-Finger Mode */}
          <div className="rounded-2xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#262B35] p-4 sm:p-5 space-y-5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              İmleç Fiziği, İvme ve 2 Parmak Davranışı
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="block">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-slate-600 dark:text-slate-300">İmleç Hassasiyeti</span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {settings.touchpad.sensitivity.toFixed(2)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={3.5}
                  step={0.05}
                  value={settings.touchpad.sensitivity}
                  onChange={(e) =>
                    onChangeSettings({
                      ...settings,
                      touchpad: { ...settings.touchpad, sensitivity: Number(e.target.value) },
                    })
                  }
                  className="w-full accent-emerald-600 cursor-pointer"
                />
              </label>

              <label className="block">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-slate-600 dark:text-slate-300">Kaydırma Hızı</span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {settings.touchpad.scrollSpeed.toFixed(2)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={3.0}
                  step={0.05}
                  value={settings.touchpad.scrollSpeed}
                  onChange={(e) =>
                    onChangeSettings({
                      ...settings,
                      touchpad: { ...settings.touchpad, scrollSpeed: Number(e.target.value) },
                    })
                  }
                  className="w-full accent-cyan-600 cursor-pointer"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Ballistic Acceleration Selector */}
              <div>
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  İmleç İvmesi (Laptop Hız Eğrisi)
                </div>
                <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0E1013] border border-slate-200 dark:border-[#252A34]">
                  {(
                    [
                      { id: 'off', label: 'Doğrusal' },
                      { id: 'balanced', label: 'Dengeli (Laptop)' },
                      { id: 'precision', label: 'Hassas (Hızlı)' },
                    ] as Array<{ id: PointerAccelerationMode; label: string }>
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() =>
                        onChangeSettings({
                          ...settings,
                          touchpad: { ...settings.touchpad, pointerAcceleration: mode.id },
                        })
                      }
                      className={`flex-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        (settings.touchpad.pointerAcceleration ?? 'balanced') === mode.id
                          ? 'bg-white dark:bg-[#222732] text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Yavaş harekette piksel hassasiyeti, hızlı savurmada geniş ekran geçişi sağlar.
                </p>
              </div>

              {/* 2-Finger Drag Mode Selector */}
              <div>
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  2 Parmak Sürükleme Davranışı
                </div>
                <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0E1013] border border-slate-200 dark:border-[#252A34]">
                  <button
                    type="button"
                    onClick={() =>
                      onChangeSettings({
                        ...settings,
                        touchpad: { ...settings.touchpad, twoFingerDrawMode: false },
                      })
                    }
                    className={`flex-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      !settings.touchpad.twoFingerDrawMode
                        ? 'bg-white dark:bg-[#222732] text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    Sayfa Kaydırma (Laptop)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeSettings({
                        ...settings,
                        touchpad: { ...settings.touchpad, twoFingerDrawMode: true },
                      })
                    }
                    className={`flex-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      settings.touchpad.twoFingerDrawMode
                        ? 'bg-white dark:bg-[#222732] text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    Çizim / Basılı Sürükle
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Dokunmatik yüzeyin sol altından da tek dokunuşla anında geçiş yapabilirsiniz.
                </p>
              </div>
            </div>

            {/* Laptop Trackpad Mechanics Checkboxes */}
            <div className="pt-2 border-t border-slate-100 dark:border-[#232832]">
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-3">
                Laptop Trackpad Mekanikleri
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {(
                  [
                    {
                      key: 'scrollInertia',
                      label: 'Ataletli Akıcı Kaydırma',
                      hint: 'Parmakları kaldırınca kaydırma yumuşakça süzülür',
                    },
                    {
                      key: 'tapAndDrag',
                      label: 'Çift Dokun & Sürükle',
                      hint: 'İki kez dokunup 2. dokunuşta basılı sürükleyin',
                    },
                    {
                      key: 'dragLockContinuation',
                      label: 'Kenarda Sürükleme Devamı',
                      hint: 'Sürüklerken kenarda parmak kaldırıp devam edin',
                    },
                    {
                      key: 'threeFingerDrag',
                      label: '3 Parmakla Sürükle (MacBook)',
                      hint: '3 parmak kaydırma yerine doğrudan nesne taşır',
                    },
                    {
                      key: 'bottomRightClickZone',
                      label: 'Sağ Alt Köşe Sağ Tık',
                      hint: 'Sağ alt köşeye dokunma fiziksel sağ tık yapar',
                    },
                    {
                      key: 'edgeScroll',
                      label: 'Sağ Kenar Kaydırma Şeridi',
                      hint: 'Tek parmakla sağ kenardan dikey kaydırma',
                    },
                    {
                      key: 'palmRejection',
                      label: 'Avuç İçi Reddetme',
                      hint: 'Kenara değen avuç / geniş temasları filtreler',
                    },
                    {
                      key: 'tapToClick',
                      label: 'Dokunarak Tıkla (Tap-to-Click)',
                      hint: '1/2/3/4 parmak kısa dokunuşlarını etkinleştirir',
                    },
                    {
                      key: 'naturalScroll',
                      label: 'Doğal Kaydırma Yönü',
                      hint: 'İçerik parmak yönünde kayar (MacBook tarzı)',
                    },
                    {
                      key: 'hapticFeedback',
                      label: 'Titreşim Geri Bildirimi',
                      hint: 'Tıklama ve hareketlerde ince dokunsal his',
                    },
                    {
                      key: 'showMouseButtons',
                      label: 'Alt Fiziksel Fare Tuşları',
                      hint: 'Sol tuşa basılı tut + yüzeyde sürükle + Kilit',
                    },
                    {
                      key: 'showTouchRipples',
                      label: 'Parmak Temas Halkaları',
                      hint: 'Yüzeydeki aktif parmak noktalarını gösterir',
                    },
                  ] as Array<{ key: keyof TouchpadSettings; label: string; hint: string }>
                ).map((item) => (
                  <label
                    key={item.key}
                    className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50/70 dark:bg-[#0E1013] border border-slate-200/80 dark:border-[#242933] cursor-pointer hover:border-emerald-500/45 transition-colors"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(settings.touchpad[item.key])}
                      onChange={(e) =>
                        onChangeSettings({
                          ...settings,
                          touchpad: { ...settings.touchpad, [item.key]: e.target.checked },
                        })
                      }
                      className="w-4 h-4 mt-0.5 rounded accent-emerald-600 shrink-0"
                    />
                    <span className="min-w-0">
                      <span className="block text-xs font-medium text-slate-800 dark:text-slate-200 leading-snug">
                        {item.label}
                      </span>
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                        {item.hint}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#262B35] overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-[#262B35]">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Çoklu Parmak Hareket Atamaları
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Her dokunma, çoklu kaydırma veya kıstırma hareketine istediğiniz tablet fonksiyonunu atayın.
              </p>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-[#232832]">
              {TOUCH_GESTURES.map((g) => (
                <div
                  key={g.id}
                  className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{g.label}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">{g.description}</div>
                  </div>
                  <ActionSelect
                    ariaLabel={`${g.label} komutu`}
                    value={settings.touchMappings[g.id as TouchGestureId]}
                    onChange={(next) => handleTouchMappingChange(g.id as TouchGestureId, next)}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: PHONE CAMERA HAND MAPPINGS */}
      {section === 'phone_camera' && (
        <div className="space-y-4">
          <CameraTuningBlock
            title="Telefon Kamerası El Takibi Ayarları"
            cameraSettings={settings.phoneCamera}
            onPatch={(patch) =>
              onChangeSettings({
                ...settings,
                phoneCamera: { ...settings.phoneCamera, ...patch },
              })
            }
          />

          <NahEffectSettingsCard
            effect={settings.nahEffect}
            onPatch={(patch) =>
              onChangeSettings({
                ...settings,
                nahEffect: { ...settings.nahEffect, ...patch },
              })
            }
            onPreview={onPreviewNahEffect}
          />

          <div className="rounded-2xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#262B35] overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-[#262B35]">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Telefon Kamerası El Hareketi Komutları
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Telefon kamerasına gösterilen özel el hareketleri eşli tablete bu komutları iletir.
              </p>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-[#232832]">
              {HAND_GESTURES.map((g) => (
                <div
                  key={g.id}
                  className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{g.label}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">{g.description}</div>
                  </div>
                  <ActionSelect
                    ariaLabel={`Telefon kamerası ${g.label} komutu`}
                    value={settings.phoneHandMappings[g.id as HandGestureId]}
                    onChange={(next) => handlePhoneHandMappingChange(g.id as HandGestureId, next)}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 3: CONTROLLED DEVICE (TABLET) CAMERA HAND MAPPINGS */}
      {section === 'tablet_camera' && (
        <div className="space-y-4">
          <CameraTuningBlock
            title="Kontrol Edilen Cihaz (Tablet) Kamerası Ayarları"
            cameraSettings={settings.tabletCamera}
            onPatch={(patch) =>
              onChangeSettings({
                ...settings,
                tabletCamera: { ...settings.tabletCamera, ...patch },
              })
            }
          />

          <NahEffectSettingsCard
            effect={settings.nahEffect}
            onPatch={(patch) =>
              onChangeSettings({
                ...settings,
                nahEffect: { ...settings.nahEffect, ...patch },
              })
            }
            onPreview={onPreviewNahEffect}
          />

          <div className="rounded-2xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#262B35] overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-[#262B35] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Tablet Kamerası El Hareketi Komutları
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Kontrol edilen cihazın kendi kamerasından algılanan el işaretlerine özel komutlar atayın.
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 shrink-0 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.syncCameraMappings}
                  onChange={(e) =>
                    onChangeSettings({
                      ...settings,
                      syncCameraMappings: e.target.checked,
                    })
                  }
                  className="w-4 h-4 rounded accent-blue-600"
                />
                Telefon kamerası ile aynı kullan
              </label>
            </div>

            {settings.syncCameraMappings ? (
              <div className="p-5 text-xs text-slate-500 dark:text-slate-400">
                Tablet kamerası şu anda Telefon Kamerası sekmesindeki el hareketi atamalarını kullanıyor. Bağımsız komut
                atamak için yukarıdaki kutucuğu kapatın.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#232832]">
                {HAND_GESTURES.map((g) => (
                  <div
                    key={g.id}
                    className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{g.label}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">{g.description}</div>
                    </div>
                    <ActionSelect
                      ariaLabel={`Tablet kamerası ${g.label} komutu`}
                      value={settings.tabletHandMappings[g.id as HandGestureId]}
                      onChange={(next) => handleTabletHandMappingChange(g.id as HandGestureId, next)}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 4: ANDROID APK, SERVER URL & PROFILE EXPORT */}
      {section === 'android' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-2xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#262B35] p-5 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Ağ Bağlantısı ve Özel Kısayol Ayarları
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Android APK varsayılan olarak yerleşik Tailscale (100.x.x.x / MagicDNS) ve yerel Wi-Fi (LAN)
                sunucusuyla doğrudan bağlanır.
              </p>
            </div>

            <label className="block">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                İsteğe Bağlı Harici WebSocket Sunucusu (Özel sunucu için)
              </span>
              <input
                type="url"
                value={settings.customServerUrl}
                onChange={(e) => onChangeSettings({ ...settings, customServerUrl: e.target.value })}
                placeholder="Boş bırakın = Doğrudan Tailscale / Wi-Fi LAN"
                className="mt-1.5 w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-[#0E1013] border border-slate-200 dark:border-[#2A303C] text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
              />
              <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Boş bırakıldığında Android APK içinde gömülü Tailscale & LAN (TCP 8765 / UDP 8766) otomatik
                kullanılır.
              </span>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Özel Kısayol Etiketi (&quot;Özel Kısayol Komutu&quot; seçildiğinde)
              </span>
              <input
                type="text"
                maxLength={40}
                value={settings.customShortcutLabel}
                onChange={(e) => onChangeSettings({ ...settings, customShortcutLabel: e.target.value })}
                placeholder="Örn: Ctrl+Shift+S"
                className="mt-1.5 w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-[#0E1013] border border-slate-200 dark:border-[#2A303C] text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </label>

            <div className="pt-2 border-t border-slate-100 dark:border-[#232832] space-y-2">
              <label className="block">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-amber-500" />
                  Tablet Otomatik Kilit Açma Şifresi (PIN / Şifre)
                </span>
                <div className="mt-1.5 flex items-center gap-2">
                  <div className="relative flex-1">
                    <input
                      type={showUnlockPin ? 'text' : 'password'}
                      maxLength={32}
                      autoComplete="off"
                      value={settings.tabletUnlockPin}
                      onChange={(e) => onChangeSettings({ ...settings, tabletUnlockPin: e.target.value })}
                      placeholder="Örn: 1234 veya şifreniz"
                      className="w-full min-h-[42px] pl-3 pr-10 rounded-xl bg-slate-50 dark:bg-[#0E1013] border border-slate-200 dark:border-[#2A303C] text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowUnlockPin((v) => !v)}
                      aria-label={showUnlockPin ? 'Şifreyi gizle' : 'Şifreyi göster'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showUnlockPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {settings.tabletUnlockPin && (
                    <button
                      type="button"
                      onClick={() => onChangeSettings({ ...settings, tabletUnlockPin: '' })}
                      className="min-h-[42px] px-3 rounded-xl bg-slate-100 dark:bg-[#1E232D] hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 whitespace-nowrap cursor-pointer"
                    >
                      Temizle
                    </button>
                  )}
                  {onTestUnlockPin && (
                    <button
                      type="button"
                      disabled={!settings.tabletUnlockPin.trim()}
                      onClick={onTestUnlockPin}
                      className="min-h-[42px] px-3 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-45 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                    >
                      Kilidi Aç (Test)
                    </button>
                  )}
                </div>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                  Ana elde <span className="font-semibold text-slate-700 dark:text-slate-300">Başparmak + Serçe</span>{' '}
                  açıkken 2. elde sırasıyla{' '}
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    Rock → Zafer → Başparmak + Serçe
                  </span>{' '}
                  yapıldığında tablet ekranı uyandırılıp bu şifre otomatik girilir. Yalnızca cihazda saklanır, JSON
                  yedeklere dahil edilmez.
                </span>
              </label>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-[#232832] space-y-2">
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300">Profil Yedekleme</div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleExportProfile}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-[#1E232D] hover:bg-slate-200 dark:hover:bg-[#272D39] text-xs font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  JSON Dışa Aktar
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-[#1E232D] hover:bg-slate-200 dark:hover:bg-[#272D39] text-xs font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  JSON İçe Aktar
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json"
                  onChange={handleImportProfile}
                  className="hidden"
                />
              </div>
              {importError && <p className="text-xs text-red-500">{importError}</p>}
            </div>
          </div>

          <div className="space-y-4">
            {/* Android Accessibility Permission Card */}
            <div className="rounded-2xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#262B35] p-5 space-y-3.5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-blue-500" />
                    Android Erişilebilirlik İzni (Sistem Geneli Kontrol)
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    Tabletinizde diğer uygulamaları (YouTube, Chrome, Ana Ekran) uzaktan kontrol etmek için Android
                    Erişilebilirlik servisinin açık olması gerekir.
                  </p>
                </div>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                  {isNativeAndroid ? (accessibilityActive ? 'Etkin' : 'Kapalı') : 'Web Önizleme'}
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!isNativeAndroid}
                  onClick={() => openAndroidAccessibilitySettings()}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-45 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Erişilebilirlik Ayarlarını Aç
                </button>
                <button
                  type="button"
                  disabled={!isNativeAndroid}
                  onClick={() => openAndroidAppDetailsSettings()}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-[#1E232D] hover:bg-slate-200 dark:hover:bg-[#272D39] disabled:opacity-45 text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap cursor-pointer"
                >
                  Kısıtlı Ayarlar (Uygulama Bilgisi)
                </button>
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Android 13+ cihazlarda APK ile kurulan uygulamalarda Erişilebilirlik gri görünürse önce &quot;Uygulama
                Bilgisi → Sağ üst ⋮ → Kısıtlı ayarlara izin ver&quot; adımını açıp ardından Erişilebilirlik servisini
                etkinleştirin.
              </p>
            </div>

            <div className="rounded-2xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#262B35] p-5 space-y-3.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                GitHub Actions ile Android APK Derleme
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Her push işleminde GitHub Actions yeni sürüm numarasını otomatik artırır, APK&apos;yı tutarlı imza ile
                derler ve GitHub Releases altında yayınlar.
              </p>
              <div className="space-y-2 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0E1013] border border-slate-200 dark:border-[#252A34]">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">1. Capacitor ve Özel Logo</div>
                  <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    capacitor.config.json · com.asafair.pad · AsafAir adaptif ikon
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0E1013] border border-slate-200 dark:border-[#252A34]">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    2. Tailscale / LAN + Arka Plan Kamera Servisi
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    AsafAirBackgroundService (camera|dataSync) + Erişilebilirlik Köprüsü
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0E1013] border border-slate-200 dark:border-[#252A34]">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    3. Manuel Sürüm Denetimi ve Kurulum
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    .github/workflows/android-build.yml → Releases → AsafAir-v1.0.x.apk
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ALWAYS AT THE VERY BOTTOM OF SETTINGS: MANUAL UPDATE CHECK & INSTALL */}
      <div className="rounded-2xl bg-white dark:bg-[#16191F] border border-emerald-700/40 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <RefreshCw
                className={`w-4 h-4 text-emerald-600 dark:text-emerald-400 ${updateChecking ? 'animate-spin' : ''}`}
              />
              Uygulama Güncellemesi (Manuel Kontrol)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Mevcut sürümü <span className="font-mono text-slate-700 dark:text-slate-300">{effectiveRepo}</span>{' '}
              deposundaki GitHub Releases ile karşılaştırır; yeni sürüm varsa otomatik indirip kurulumu başlatır.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
              Mevcut: v{installedVersion.versionName} (#{installedVersion.versionCode})
            </span>
            {effectiveRepo && (
              <button
                type="button"
                onClick={() => setShowRepoEditor((v) => !v)}
                className="text-[11px] text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200 underline cursor-pointer"
              >
                {showRepoEditor ? 'Gizle' : 'Depo Değiştir'}
              </button>
            )}
          </div>
        </div>

        {/* Show repo input automatically if no repo is configured yet, or if user clicked 'Depo Değiştir' */}
        {(!effectiveRepo || showRepoEditor) && (
          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              GitHub Depo Adresi (owner/repo)
            </span>
            <input
              type="text"
              value={settings.githubRepo}
              onChange={(e) => onChangeSettings({ ...settings, githubRepo: e.target.value })}
              placeholder={BUILD_GITHUB_REPO || 'rdufx/TouchAir'}
              className="mt-1.5 w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-[#0E1013] border border-slate-200 dark:border-[#2A303C] text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
            />
            <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              Varsayılan depo: <span className="font-mono">{BUILD_GITHUB_REPO}</span> (boş bırakılırsa otomatik bu depo
              kullanılır).
            </span>
          </label>
        )}

        {/* Download Progress Bar */}
        {updateProgress?.status === 'downloading' && (
          <div className="space-y-1.5">
            <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-[#232832] overflow-hidden">
              <div
                className="h-full bg-emerald-600 transition-all duration-150"
                style={{ width: `${Math.max(4, Math.min(100, updateProgress.progress))}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
              <span>
                {updateProgress.message} (%{updateProgress.progress})
              </span>
              {updateProgress.totalBytes > 0 && (
                <span>
                  {formatBytes(updateProgress.downloadedBytes)} / {formatBytes(updateProgress.totalBytes)}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Version Comparison & Result Feedback */}
        {updateInfo && (
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0E1013] border border-slate-200 dark:border-[#252A34] text-xs space-y-1.5">
            {updateInfo.status === 'update_available' && (
              <div className="text-emerald-700 dark:text-emerald-400 font-semibold">
                Yeni sürüm bulundu: v{updateInfo.currentVersion} → v{updateInfo.latestVersion}
                {updateInfo.sizeBytes ? ` (${formatBytes(updateInfo.sizeBytes)})` : ''}
              </div>
            )}
            {updateInfo.status === 'up_to_date' && (
              <div className="text-slate-700 dark:text-slate-300 font-medium">
                Uygulama güncel · Mevcut: v{updateInfo.currentVersion} · GitHub son sürüm: {updateInfo.latestTag}
              </div>
            )}
            {(updateInfo.status === 'error' || updateInfo.status === 'no_repo') && (
              <div className="text-amber-600 dark:text-amber-400 font-medium">{updateInfo.errorMessage}</div>
            )}
            {updateProgress?.message &&
              updateProgress.status !== 'idle' &&
              updateProgress.status !== 'downloading' && (
                <div
                  className={`text-[11px] leading-relaxed ${
                    updateProgress.status === 'error'
                      ? 'text-red-500'
                      : updateProgress.status === 'signature_mismatch'
                        ? 'text-amber-600 dark:text-amber-400 font-medium'
                        : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {updateProgress.message}
                </div>
              )}
          </div>
        )}

        {/* Primary Manual Check Button + Permission / Signature Mismatch / Retry Actions */}
        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2">
          <button
            type="button"
            disabled={updateChecking || updateProgress?.status === 'downloading'}
            onClick={() => onCheckForUpdates?.()}
            className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-55 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${updateChecking ? 'animate-spin' : ''}`} />
            {updateChecking
              ? 'Sürüm Kontrol Ediliyor...'
              : updateProgress?.status === 'downloading'
                ? `İndiriliyor (%${updateProgress.progress})...`
                : 'Yeni Sürümü Denetle'}
          </button>

          {updateProgress?.status === 'signature_mismatch' && (
            <>
              {(updateInfo?.downloadUrl || updateInfo?.releaseHtmlUrl) && (
                <button
                  type="button"
                  onClick={() => {
                    const target = updateInfo.downloadUrl || updateInfo.releaseHtmlUrl!;
                    if (!openNativeExternalUrl(target)) {
                      window.location.href = target;
                    }
                  }}
                  className="min-h-[46px] px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  1. APK&apos;yı Tarayıcıda İndir
                </button>
              )}
              <button
                type="button"
                onClick={() => triggerNativeUninstallApp()}
                className="min-h-[46px] px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                2. Mevcut AsafAir&apos;i Kaldır
              </button>
            </>
          )}

          {updateProgress?.status === 'needs_install_permission' && (
            <>
              <button
                type="button"
                onClick={() => openNativeInstallPermissionSettings()}
                className="min-h-[46px] px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                Kurulum İzni Ver
              </button>
              <button
                type="button"
                onClick={() => onInstallPendingUpdate?.()}
                className="min-h-[46px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                Kurulumu Başlat
              </button>
            </>
          )}

          {updateProgress?.status === 'ready_to_install' && (
            <button
              type="button"
              onClick={() => onInstallPendingUpdate?.()}
              className="min-h-[46px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              Kurulumu Tekrar Aç
            </button>
          )}

          {updateInfo?.status === 'update_available' && updateProgress?.status === 'error' && (
            <button
              type="button"
              onClick={() => onStartUpdateDownload?.()}
              className="min-h-[46px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Tekrar İndir ve Kur
            </button>
          )}

          {updateInfo?.releaseHtmlUrl && (
            <button
              type="button"
              onClick={() => {
                if (!openNativeExternalUrl(updateInfo.releaseHtmlUrl!)) {
                  window.location.href = updateInfo.releaseHtmlUrl!;
                }
              }}
              className="min-h-[46px] px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-[#1E232D] hover:bg-slate-200 dark:hover:bg-[#272D39] text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              GitHub Release
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
