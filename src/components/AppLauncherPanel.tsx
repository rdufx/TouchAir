import { memo, useMemo, useState } from 'react';
import {
  Calculator,
  Calendar,
  Camera,
  ChevronDown,
  ChevronUp,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  LayoutGrid,
  Mail,
  MapPin,
  MessageCircle,
  Music,
  PlaySquare,
  RefreshCw,
  Search,
  Send,
  Settings,
  Smartphone,
  StickyNote,
  Tv,
  X,
} from 'lucide-react';
import type { RemoteAppCategory, RemoteAppInfo } from '../types/control';

interface EssentialAppPreset {
  aliasKey: string;
  label: string;
  defaultPackage: string;
  matchPackages: string[];
  matchKeywords: string[];
  category: RemoteAppCategory;
  icon: typeof Search;
  accentClass: string;
}

const ESSENTIAL_APPS: EssentialAppPreset[] = [
  {
    aliasKey: 'google',
    label: 'Google',
    defaultPackage: 'com.google.android.googlequicksearchbox',
    matchPackages: ['com.google.android.googlequicksearchbox'],
    matchKeywords: ['google'],
    category: 'core',
    icon: Search,
    accentClass: 'text-blue-600 dark:text-blue-400 bg-blue-500/12',
  },
  {
    aliasKey: 'youtube',
    label: 'YouTube',
    defaultPackage: 'com.google.android.youtube',
    matchPackages: ['com.google.android.youtube', 'app.revanced.android.youtube'],
    matchKeywords: ['youtube'],
    category: 'media',
    icon: PlaySquare,
    accentClass: 'text-red-600 dark:text-red-400 bg-red-500/12',
  },
  {
    aliasKey: 'whatsapp',
    label: 'WhatsApp',
    defaultPackage: 'com.whatsapp',
    matchPackages: ['com.whatsapp', 'com.whatsapp.w4b'],
    matchKeywords: ['whatsapp'],
    category: 'social',
    icon: MessageCircle,
    accentClass: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/12',
  },
  {
    aliasKey: 'notes',
    label: 'Notlar',
    defaultPackage: 'com.samsung.android.app.notes',
    matchPackages: [
      'com.samsung.android.app.notes',
      'com.google.android.keep',
      'com.miui.notes',
      'com.microsoft.office.onenote',
      'notion.id',
      'com.sec.android.app.memo',
      'com.huawei.notepad',
      'com.coloros.note',
    ],
    matchKeywords: ['notlar', 'notes', 'keep', 'memo', 'onenote', 'notion'],
    category: 'notes',
    icon: StickyNote,
    accentClass: 'text-amber-600 dark:text-amber-400 bg-amber-500/12',
  },
  {
    aliasKey: 'chrome',
    label: 'Chrome',
    defaultPackage: 'com.android.chrome',
    matchPackages: ['com.android.chrome', 'com.sec.android.app.sbrowser', 'org.mozilla.firefox'],
    matchKeywords: ['chrome', 'internet', 'tarayıcı', 'browser'],
    category: 'core',
    icon: Globe,
    accentClass: 'text-sky-600 dark:text-sky-400 bg-sky-500/12',
  },
  {
    aliasKey: 'spotify',
    label: 'Spotify',
    defaultPackage: 'com.spotify.music',
    matchPackages: ['com.spotify.music', 'com.google.android.apps.youtube.music'],
    matchKeywords: ['spotify', 'müzik', 'music'],
    category: 'media',
    icon: Music,
    accentClass: 'text-green-600 dark:text-green-400 bg-green-500/12',
  },
  {
    aliasKey: 'gallery',
    label: 'Galeri',
    defaultPackage: 'com.sec.android.gallery3d',
    matchPackages: [
      'com.sec.android.gallery3d',
      'com.google.android.apps.photos',
      'com.miui.gallery',
      'com.coloros.gallery3d',
    ],
    matchKeywords: ['galeri', 'gallery', 'fotoğraflar', 'photos'],
    category: 'media',
    icon: ImageIcon,
    accentClass: 'text-violet-600 dark:text-violet-400 bg-violet-500/12',
  },
  {
    aliasKey: 'settings',
    label: 'Ayarlar',
    defaultPackage: 'com.android.settings',
    matchPackages: ['com.android.settings'],
    matchKeywords: ['ayarlar', 'settings'],
    category: 'core',
    icon: Settings,
    accentClass: 'text-slate-600 dark:text-slate-300 bg-slate-500/12',
  },
];

const EXTRA_ESSENTIAL_APPS: EssentialAppPreset[] = [
  {
    aliasKey: 'files',
    label: 'Dosyalar',
    defaultPackage: 'com.sec.android.app.myfiles',
    matchPackages: [
      'com.sec.android.app.myfiles',
      'com.google.android.apps.nbu.files',
      'com.mi.android.globalFileexplorer',
      'com.android.documentsui',
    ],
    matchKeywords: ['dosya', 'files'],
    category: 'tools',
    icon: FolderOpen,
    accentClass: 'text-amber-600 dark:text-amber-400 bg-amber-500/12',
  },
  {
    aliasKey: 'gmail',
    label: 'Gmail',
    defaultPackage: 'com.google.android.gm',
    matchPackages: ['com.google.android.gm', 'com.microsoft.office.outlook'],
    matchKeywords: ['gmail', 'e-posta', 'mail'],
    category: 'core',
    icon: Mail,
    accentClass: 'text-rose-600 dark:text-rose-400 bg-rose-500/12',
  },
  {
    aliasKey: 'maps',
    label: 'Haritalar',
    defaultPackage: 'com.google.android.apps.maps',
    matchPackages: ['com.google.android.apps.maps'],
    matchKeywords: ['harita', 'maps'],
    category: 'core',
    icon: MapPin,
    accentClass: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/12',
  },
  {
    aliasKey: 'calendar',
    label: 'Takvim',
    defaultPackage: 'com.samsung.android.calendar',
    matchPackages: ['com.samsung.android.calendar', 'com.google.android.calendar'],
    matchKeywords: ['takvim', 'calendar'],
    category: 'tools',
    icon: Calendar,
    accentClass: 'text-blue-600 dark:text-blue-400 bg-blue-500/12',
  },
  {
    aliasKey: 'calculator',
    label: 'Hesap Mak.',
    defaultPackage: 'com.sec.android.app.popupcalculator',
    matchPackages: [
      'com.sec.android.app.popupcalculator',
      'com.google.android.calculator',
      'com.miui.calculator',
    ],
    matchKeywords: ['hesap', 'calc'],
    category: 'tools',
    icon: Calculator,
    accentClass: 'text-cyan-600 dark:text-cyan-400 bg-cyan-500/12',
  },
  {
    aliasKey: 'camera',
    label: 'Kamera',
    defaultPackage: 'com.sec.android.app.camera',
    matchPackages: ['com.sec.android.app.camera', 'com.google.android.GoogleCamera'],
    matchKeywords: ['kamera', 'camera'],
    category: 'media',
    icon: Camera,
    accentClass: 'text-slate-700 dark:text-slate-300 bg-slate-500/12',
  },
  {
    aliasKey: 'telegram',
    label: 'Telegram',
    defaultPackage: 'org.telegram.messenger',
    matchPackages: ['org.telegram.messenger', 'org.telegram.messenger.web'],
    matchKeywords: ['telegram'],
    category: 'social',
    icon: Send,
    accentClass: 'text-sky-600 dark:text-sky-400 bg-sky-500/12',
  },
  {
    aliasKey: 'netflix',
    label: 'Netflix',
    defaultPackage: 'com.netflix.mediaclient',
    matchPackages: ['com.netflix.mediaclient'],
    matchKeywords: ['netflix'],
    category: 'media',
    icon: Tv,
    accentClass: 'text-red-600 dark:text-red-400 bg-red-500/12',
  },
];

const CATEGORY_TABS: Array<{ id: 'all' | RemoteAppCategory; label: string }> = [
  { id: 'all', label: 'Tümü' },
  { id: 'core', label: 'Temel' },
  { id: 'notes', label: 'Notlar' },
  { id: 'media', label: 'Medya' },
  { id: 'social', label: 'İletişim' },
  { id: 'tools', label: 'Araçlar' },
];

function findMatchingScannedApp(preset: EssentialAppPreset, scannedApps: RemoteAppInfo[]): RemoteAppInfo | null {
  if (scannedApps.length === 0) return null;
  for (const pkg of preset.matchPackages) {
    const exact = scannedApps.find((a) => a.packageName.toLowerCase() === pkg.toLowerCase());
    if (exact) return exact;
  }
  for (const kw of preset.matchKeywords) {
    const fuzzy = scannedApps.find(
      (a) => a.label.toLowerCase().includes(kw) || a.packageName.toLowerCase().includes(kw)
    );
    if (fuzzy) return fuzzy;
  }
  return null;
}

interface AppLauncherPanelProps {
  scannedApps: RemoteAppInfo[];
  scannedAt: number;
  isScanning: boolean;
  scanStatusText?: string | null;
  lastLaunchedLabel?: string | null;
  targetLabel?: string;
  onScanApps: () => void;
  onLaunchApp: (packageName: string, label: string, aliasKey?: string) => void;
}

export const AppLauncherPanel = memo(function AppLauncherPanel({
  scannedApps,
  scannedAt,
  isScanning,
  scanStatusText = null,
  lastLaunchedLabel = null,
  targetLabel = 'Karşı Cihaz',
  onScanApps,
  onLaunchApp,
}: AppLauncherPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<'all' | RemoteAppCategory>('all');

  const resolvedPrimaryEssentials = useMemo(
    () =>
      ESSENTIAL_APPS.map((preset) => {
        const matched = findMatchingScannedApp(preset, scannedApps);
        return {
          preset,
          matched,
          packageName: matched?.packageName ?? preset.defaultPackage,
          displayName: matched?.label ?? preset.label,
        };
      }),
    [scannedApps]
  );

  const resolvedExtraEssentials = useMemo(
    () =>
      EXTRA_ESSENTIAL_APPS.map((preset) => {
        const matched = findMatchingScannedApp(preset, scannedApps);
        return {
          preset,
          matched,
          packageName: matched?.packageName ?? preset.defaultPackage,
          displayName: matched?.label ?? preset.label,
        };
      }),
    [scannedApps]
  );

  const filteredScannedApps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scannedApps.filter((app) => {
      if (activeCategory !== 'all' && (app.category ?? 'other') !== activeCategory) {
        return false;
      }
      if (!q) return true;
      return app.label.toLowerCase().includes(q) || app.packageName.toLowerCase().includes(q);
    });
  }, [scannedApps, searchQuery, activeCategory]);

  const scannedTimeText =
    scannedAt > 0
      ? new Date(scannedAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
      : null;

  return (
    <section className="rounded-2xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#262B35] p-3.5 sm:p-4 space-y-3">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100">
              Hızlı Uygulamalar ({targetLabel})
            </h2>
            {scannedApps.length > 0 && (
              <span className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {scannedApps.length} uygulama{scannedTimeText ? ` · ${scannedTimeText}` : ''}
              </span>
            )}
          </div>
          {(lastLaunchedLabel || scanStatusText) && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {scanStatusText || `Açma komutu gönderildi: ${lastLaunchedLabel}`}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={isScanning}
            onClick={onScanApps}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`} />
            {isScanning ? 'Taranıyor...' : 'Uygulamaları Tara'}
          </button>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#1D222B] dark:hover:bg-[#252B36] border border-slate-200 dark:border-[#2B313D] text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>{expanded ? 'Daralt' : 'Tümü'}</span>
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Primary Essential Apps Grid (Google, YouTube, WhatsApp, Notlar, Chrome, Spotify, Galeri, Ayarlar) */}
      <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
        {resolvedPrimaryEssentials.map(({ preset, matched, packageName, displayName }) => {
          const Icon = preset.icon;
          return (
            <button
              key={preset.aliasKey}
              type="button"
              onClick={() => onLaunchApp(packageName, displayName, preset.aliasKey)}
              title={matched ? `${matched.label} (${matched.packageName})` : `${preset.label} uygulamasını aç`}
              className="group min-h-[62px] px-1.5 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-[#1B2029] dark:hover:bg-[#232A36] border border-slate-200/90 dark:border-[#2A303C] hover:border-emerald-500/60 flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${preset.accentClass}`}>
                <Icon className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-medium text-slate-800 dark:text-slate-200 truncate w-full text-center leading-tight">
                {preset.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Expandable Extra Essentials + Full Scanned App Directory */}
      {expanded && (
        <div className="pt-2.5 border-t border-slate-200/80 dark:border-[#242934] space-y-3">
          {/* Secondary Useful Shortcuts */}
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
            {resolvedExtraEssentials.map(({ preset, matched, packageName, displayName }) => {
              const Icon = preset.icon;
              return (
                <button
                  key={preset.aliasKey}
                  type="button"
                  onClick={() => onLaunchApp(packageName, displayName, preset.aliasKey)}
                  title={matched ? `${matched.label} (${matched.packageName})` : `${preset.label} uygulamasını aç`}
                  className="min-h-[58px] px-1.5 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-[#1A1E26] dark:hover:bg-[#232A36] border border-slate-200/80 dark:border-[#272D38] hover:border-emerald-500/60 flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer"
                >
                  <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${preset.accentClass}`}>
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                  <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300 truncate w-full text-center leading-tight">
                    {preset.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Search & Category Filter for All Scanned Apps */}
          <div className="space-y-2.5">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Taranan uygulamalarda ara (örn: Notlar, Drive, PDF)..."
                  className="w-full min-h-[38px] pl-8 pr-8 rounded-xl bg-slate-50 dark:bg-[#0E1013] border border-slate-200 dark:border-[#2A303C] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Aramayı temizle"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                {CATEGORY_TABS.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveCategory(cat.id)}
                    className={`min-h-[36px] px-2.5 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      activeCategory === cat.id
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 dark:bg-[#1B2029] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            {scannedApps.length === 0 ? (
              <div className="rounded-xl bg-slate-50 dark:bg-[#11141A] border border-slate-200/80 dark:border-[#232832] p-4 text-center space-y-1">
                <div className="flex items-center justify-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200">
                  <Smartphone className="w-4 h-4 text-emerald-500" />
                  <span>Karşı cihazdaki uygulamalar henüz taranmadı</span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Tablet bağlıyken yukarıdaki &quot;Uygulamaları Tara&quot; butonuna basarak kurulu tüm uygulamaları
                  listeleyebilirsiniz. Üstteki temel uygulama tuşları tarama yapmadan da doğrudan çalışır.
                </p>
              </div>
            ) : filteredScannedApps.length === 0 ? (
              <div className="rounded-xl bg-slate-50 dark:bg-[#11141A] border border-slate-200/80 dark:border-[#232832] p-3 text-center text-xs text-slate-500 dark:text-slate-400">
                Bu filtreyle eşleşen uygulama bulunamadı.
              </div>
            ) : (
              <div className="max-h-56 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5 pr-0.5">
                {filteredScannedApps.map((app) => (
                  <button
                    key={app.packageName}
                    type="button"
                    onClick={() => onLaunchApp(app.packageName, app.label)}
                    title={app.packageName}
                    className="min-h-[42px] px-2.5 py-2 rounded-xl bg-slate-50 hover:bg-emerald-50 dark:bg-[#1B2029] dark:hover:bg-emerald-950/30 border border-slate-200/80 dark:border-[#282E3A] hover:border-emerald-500/60 text-left flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <span className="w-6 h-6 rounded-lg bg-emerald-600/12 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 text-[11px] font-bold flex items-center justify-center shrink-0 uppercase">
                      {app.label.charAt(0)}
                    </span>
                    <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                      {app.label}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
});
