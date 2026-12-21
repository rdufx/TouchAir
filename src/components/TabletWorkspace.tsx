import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Camera,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Home,
  Lock,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Unlock,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { HandTrackerCamera } from './HandTrackerCamera';
import {
  getActionDefinition,
  type ActionId,
  type AppSettings,
  type CameraTrackingSettings,
  type CursorState,
  type ExecutedActionEvent,
  type InputSource,
} from '../types/control';

interface TabletWorkspaceProps {
  cursor: CursorState;
  scrollOffset: number;
  settings: AppSettings;
  recentEvents: ExecutedActionEvent[];
  incomingText: string;
  lastActionTick: ExecutedActionEvent | null;
  onUpdateTabletCameraSettings: (patch: Partial<CameraTrackingSettings>) => void;
  onTriggerAction: (action: ActionId, source: InputSource, gestureLabel: string) => void;
  onAirCursorMove: (x: number, y: number, source: InputSource) => void;
  onOpenTabletCameraSettings: () => void;
  compactPreview?: boolean;
}

const SLIDES = [
  {
    title: '01. AsafAir Çoklu Parmak Kontrolü',
    body: 'Telefonunuzun ekranını düşük gecikmeli kapasitif bir dokunmatik yüzeye çevirin. 1–4 parmak hareketleri ile tabletinizi uzaktan yönetin.',
    meta: 'Slayt 1 / 4 · İmleç ve Kaydırma Hazır',
  },
  {
    title: '02. Telefon Kamerası El Takibi',
    body: 'Telefon kamerası 21 el eklem noktasını gerçek zamanlı takip ederek özel el işaretlerini tanımlı komutlara dönüştürür.',
    meta: 'Slayt 2 / 4 · Telefon Kamerası Aktif Edilebilir',
  },
  {
    title: '03. Kontrol Edilen Cihaz Kamerası',
    body: 'Tabletin kendi kamerası da el takibi yapar. Telefonu elinize almadan doğrudan tablet kamerasına işaret vererek sunum veya medya yönetin.',
    meta: 'Slayt 3 / 4 · Çift Kamera Desteği',
  },
  {
    title: '04. Android APK ve GitHub Actions',
    body: 'Capacitor yapılandırması ve otomatik GitHub Actions derleme hattı sayesinde tek tıkla güncel Android APK çıktısı alın.',
    meta: 'Slayt 4 / 4 · Android Derlemeye Hazır',
  },
];

const TRACKS = [
  { title: 'Gece Stüdyo Kaydı', artist: 'Analog Sessions', duration: '03:42' },
  { title: 'Minimalist Akış', artist: 'Nordic Synth Lab', duration: '04:15' },
  { title: 'Sakin Odaklanma', artist: 'Kuzey Akustik', duration: '02:58' },
];

const SOURCE_LABELS: Record<InputSource, string> = {
  touchpad: 'Dokunmatik Yüzey',
  phone_camera: 'Telefon Kamerası',
  tablet_camera: 'Tablet Kamerası',
  keyboard: 'Klavye',
};

export function TabletWorkspace({
  cursor,
  scrollOffset,
  settings,
  recentEvents,
  incomingText,
  lastActionTick,
  onUpdateTabletCameraSettings,
  onTriggerAction,
  onAirCursorMove,
  onOpenTabletCameraSettings,
  compactPreview = false,
}: TabletWorkspaceProps) {
  const [slideIndex, setSlideIndex] = useState(0);
  const [zoomLevel, setZoomLevel] = useState(100);
  const [isPlaying, setIsPlaying] = useState(true);
  const [trackIndex, setTrackIndex] = useState(0);
  const [volume, setVolume] = useState(65);
  const [muted, setMuted] = useState(false);
  const [activeOverlay, setActiveOverlay] = useState<'none' | 'recents' | 'notifications' | 'locked'>('none');
  const [splitScreen, setSplitScreen] = useState(false);
  const [screenshotFlash, setScreenshotFlash] = useState(false);
  const [clickPulse, setClickPulse] = useState<{ x: number; y: number; key: number } | null>(null);
  const [notesLog, setNotesLog] = useState<string[]>([
    'Touchpad veya kamera el hareketi ile bu alanı canlı test edebilirsiniz.',
  ]);
  const [clipboardText, setClipboardText] = useState<string>('');

  const lastHandledEventIdRef = useRef<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  // Sync incoming remote text
  useEffect(() => {
    if (!incomingText) return;
    setNotesLog((prev) => [incomingText, ...prev].slice(0, 6));
  }, [incomingText]);

  // Sync scroll offset
  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = Math.max(0, scrollOffset);
    }
  }, [scrollOffset]);

  // Execute every incoming or local action visibly on the tablet workspace
  useEffect(() => {
    if (!lastActionTick || lastActionTick.id === lastHandledEventIdRef.current) return;
    lastHandledEventIdRef.current = lastActionTick.id;

    switch (lastActionTick.action) {
      case 'left_click':
      case 'right_click':
      case 'middle_click':
      case 'double_click':
        setClickPulse({ x: cursor.x, y: cursor.y, key: Date.now() });
        if (activeOverlay === 'locked') {
          setActiveOverlay('none');
        }
        break;
      case 'slide_next':
      case 'next_tab':
        setSlideIndex((i) => (i + 1) % SLIDES.length);
        break;
      case 'slide_prev':
      case 'prev_tab':
        setSlideIndex((i) => (i - 1 + SLIDES.length) % SLIDES.length);
        break;
      case 'zoom_in':
        setZoomLevel((z) => Math.min(160, z + 15));
        break;
      case 'zoom_out':
        setZoomLevel((z) => Math.max(70, z - 15));
        break;
      case 'media_play_pause':
        setIsPlaying((p) => !p);
        break;
      case 'media_next':
        setTrackIndex((i) => (i + 1) % TRACKS.length);
        break;
      case 'media_prev':
        setTrackIndex((i) => (i - 1 + TRACKS.length) % TRACKS.length);
        break;
      case 'volume_up':
        setMuted(false);
        setVolume((v) => Math.min(100, v + 10));
        break;
      case 'volume_down':
        setMuted(false);
        setVolume((v) => Math.max(0, v - 10));
        break;
      case 'volume_mute':
        setMuted((m) => !m);
        break;
      case 'home':
        setActiveOverlay('none');
        setSlideIndex(0);
        setZoomLevel(100);
        break;
      case 'back':
        setActiveOverlay('none');
        break;
      case 'recents':
        setActiveOverlay((cur) => (cur === 'recents' ? 'none' : 'recents'));
        break;
      case 'notifications':
        setActiveOverlay((cur) => (cur === 'notifications' ? 'none' : 'notifications'));
        break;
      case 'split_screen':
        setSplitScreen((s) => !s);
        break;
      case 'lock_screen':
        setActiveOverlay((cur) => (cur === 'locked' ? 'none' : 'locked'));
        break;
      case 'screenshot':
        setScreenshotFlash(true);
        setNotesLog((prev) => [`Ekran görüntüsü kaydedildi (${new Date().toLocaleTimeString('tr-TR')})`, ...prev].slice(0, 6));
        window.setTimeout(() => setScreenshotFlash(false), 320);
        break;
      case 'copy':
        setClipboardText(SLIDES[slideIndex].title);
        setNotesLog((prev) => [`Kopyalandı: ${SLIDES[slideIndex].title}`, ...prev].slice(0, 6));
        break;
      case 'paste':
        if (clipboardText) {
          setNotesLog((prev) => [`Yapıştırıldı: ${clipboardText}`, ...prev].slice(0, 6));
        }
        break;
      case 'undo':
        setNotesLog((prev) => (prev.length > 1 ? prev.slice(1) : prev));
        break;
      case 'scroll_up':
        if (scrollContainerRef.current) scrollContainerRef.current.scrollTop -= 80;
        break;
      case 'scroll_down':
        if (scrollContainerRef.current) scrollContainerRef.current.scrollTop += 80;
        break;
    }
  }, [lastActionTick, cursor.x, cursor.y, activeOverlay, slideIndex, clipboardText]);

  const currentSlide = SLIDES[slideIndex];
  const currentTrack = TRACKS[trackIndex];
  const effectiveTabletMappings = settings.syncCameraMappings
    ? settings.phoneHandMappings
    : settings.tabletHandMappings;

  return (
    <div className={compactPreview ? 'flex flex-col gap-4' : 'grid grid-cols-1 lg:grid-cols-12 gap-5'}>
      {/* Interactive Tablet Screen / Virtual Cursor Stage */}
      <div className={compactPreview ? 'w-full' : 'lg:col-span-7 flex flex-col gap-4'}>
        <div className="relative rounded-2xl bg-white dark:bg-[#14171D] border border-slate-200 dark:border-[#262B35] overflow-hidden">
          {/* Tablet Top Bar */}
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-200 dark:border-[#262B35] bg-slate-50 dark:bg-[#101318]">
            <div className="text-xs font-medium text-slate-700 dark:text-slate-300 flex items-center gap-2">
              <span>Tablet Ekranı</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                X:{Math.round(cursor.x * 100)}% Y:{Math.round(cursor.y * 100)}%
              </span>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              <span>{zoomLevel}%</span>
              <span>Ses %{muted ? 0 : volume}</span>
            </div>
          </div>

          {/* Stage Canvas with Virtual Cursor */}
          <div
            className={`relative overflow-hidden select-none ${
              compactPreview ? 'min-h-[300px]' : 'min-h-[420px] sm:min-h-[460px]'
            } p-4 bg-[#F8F9FB] dark:bg-[#0D1014]`}
          >
            {/* Screenshot Flash */}
            {screenshotFlash && (
              <div className="absolute inset-0 z-40 bg-white/80 pointer-events-none transition-opacity" />
            )}

            {/* Main Tablet App Content */}
            <div
              className={`grid gap-3 transition-transform duration-150 ${
                splitScreen ? 'grid-cols-2' : 'grid-cols-1'
              }`}
              style={{
                transform: `scale(${zoomLevel / 100})`,
                transformOrigin: 'top center',
              }}
            >
              {/* Slide / Document Viewer */}
              <div className="rounded-xl bg-white dark:bg-[#171B22] border border-slate-200 dark:border-[#272D38] p-4">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-xs text-slate-500 dark:text-slate-400">{currentSlide.meta}</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setSlideIndex((i) => (i - 1 + SLIDES.length) % SLIDES.length)}
                      className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#232934] text-slate-600 dark:text-slate-300 cursor-pointer"
                      aria-label="Önceki slayt"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSlideIndex((i) => (i + 1) % SLIDES.length)}
                      className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#232934] text-slate-600 dark:text-slate-300 cursor-pointer"
                      aria-label="Sonraki slayt"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{currentSlide.title}</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                  {currentSlide.body}
                </p>
              </div>

              {/* Media & Volume Bar + Scrollable Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Media Controller */}
                <div className="rounded-xl bg-white dark:bg-[#171B22] border border-slate-200 dark:border-[#272D38] p-3.5 flex flex-col justify-between gap-3">
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">Medya Oynatıcı</div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5 truncate">
                      {currentTrack.title}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {currentTrack.artist} · {currentTrack.duration}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setTrackIndex((i) => (i - 1 + TRACKS.length) % TRACKS.length)}
                        className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-[#232934] text-slate-700 dark:text-slate-300 cursor-pointer"
                        aria-label="Önceki parça"
                      >
                        <SkipBack className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsPlaying((p) => !p)}
                        className="p-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
                        aria-label={isPlaying ? 'Duraklat' : 'Oynat'}
                      >
                        {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => setTrackIndex((i) => (i + 1) % TRACKS.length)}
                        className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-[#232934] text-slate-700 dark:text-slate-300 cursor-pointer"
                        aria-label="Sonraki parça"
                      >
                        <SkipForward className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      <button
                        type="button"
                        onClick={() => setMuted((m) => !m)}
                        className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                        aria-label="Sesi kapat"
                      >
                        {muted ? <VolumeX className="w-4 h-4 text-red-500" /> : <Volume2 className="w-4 h-4" />}
                      </button>
                      <span>{muted ? '0%' : `${volume}%`}</span>
                    </div>
                  </div>
                </div>

                {/* Scrollable Remote Notes Feed */}
                <div
                  ref={scrollContainerRef}
                  className="rounded-xl bg-white dark:bg-[#171B22] border border-slate-200 dark:border-[#272D38] p-3.5 max-h-[136px] overflow-y-auto"
                >
                  <div className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                    Kaydırma ve Metin Alanı
                  </div>
                  <ul className="space-y-1.5">
                    {notesLog.map((note, idx) => (
                      <li
                        key={`${idx}-${note}`}
                        className="text-xs text-slate-700 dark:text-slate-300 pb-1.5 border-b border-slate-100 dark:border-[#222731] last:border-b-0"
                      >
                        {note}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>

            {/* System Overlays (Notifications, Recents, Lock Screen) */}
            {activeOverlay === 'notifications' && (
              <div className="absolute inset-x-4 top-4 z-20 rounded-2xl bg-slate-900/95 text-white border border-slate-700 p-4 shadow-xl">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <Bell className="w-4 h-4 text-blue-400" />
                    Bildirim ve Hızlı Ayarlar Paneli
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveOverlay('none')}
                    className="text-xs text-slate-400 hover:text-white cursor-pointer"
                  >
                    Kapat
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-slate-800">Ses: %{muted ? 0 : volume}</div>
                  <div className="p-2.5 rounded-xl bg-slate-800">Yakınlaştırma: %{zoomLevel}</div>
                  <div className="p-2.5 rounded-xl bg-slate-800">Bölünmüş: {splitScreen ? 'Açık' : 'Kapalı'}</div>
                </div>
              </div>
            )}

            {activeOverlay === 'recents' && (
              <div className="absolute inset-0 z-20 bg-slate-950/85 backdrop-blur-sm p-5 flex flex-col justify-between">
                <div className="flex items-center justify-between text-white">
                  <span className="text-sm font-semibold">Son Uygulamalar</span>
                  <button
                    type="button"
                    onClick={() => setActiveOverlay('none')}
                    className="text-xs text-slate-300 hover:text-white cursor-pointer"
                  >
                    Dön
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-3 my-auto">
                  {['Sunum Görünümü', 'Medya Stüdyo', 'Not Defteri'].map((appTitle, idx) => (
                    <button
                      key={appTitle}
                      type="button"
                      onClick={() => {
                        setSlideIndex(idx);
                        setActiveOverlay('none');
                      }}
                      className="h-28 rounded-xl bg-[#1A1F29] border border-slate-700 hover:border-blue-500 p-3 text-left flex flex-col justify-between cursor-pointer"
                    >
                      <span className="text-xs font-semibold text-white">{appTitle}</span>
                      <span className="text-[11px] text-slate-400">Açmak için dokun</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeOverlay === 'locked' && (
              <div className="absolute inset-0 z-30 bg-[#0B0D11]/95 flex flex-col items-center justify-center text-center p-6">
                <Lock className="w-8 h-8 text-slate-300 mb-3" />
                <p className="text-sm font-semibold text-white">Tablet Ekranı Kilitli</p>
                <p className="text-xs text-slate-400 mt-1">Kilidi açmak için tıklayın veya el hareketi gönderin</p>
                <button
                  type="button"
                  onClick={() => setActiveOverlay('none')}
                  className="mt-4 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  Kilidi Aç
                </button>
              </div>
            )}

            {/* Click Pulse Ripple */}
            {clickPulse && (
              <div
                key={clickPulse.key}
                style={{
                  left: `${clickPulse.x * 100}%`,
                  top: `${clickPulse.y * 100}%`,
                }}
                className="absolute -translate-x-1/2 -translate-y-1/2 w-11 h-11 rounded-full border-2 border-emerald-800 dark:border-emerald-500 opacity-85 pointer-events-none animate-ping"
              />
            )}

            {/* Virtual Hardware Cursor / Laser Pointer (Dark Green AsafAir Cursor) */}
            <div
              style={{
                left: `${cursor.x * 100}%`,
                top: `${cursor.y * 100}%`,
              }}
              className="absolute z-30 pointer-events-none transition-[left,top] duration-75 ease-out"
            >
              {cursor.laserMode ? (
                <div className="-translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-red-500 ring-4 ring-red-500/35 shadow-lg" />
              ) : (
                <svg
                  width="30"
                  height="34"
                  viewBox="0 0 26 30"
                  fill="none"
                  className="-translate-x-[2px] -translate-y-[2px] drop-shadow-[0_2px_4px_rgba(2,28,20,0.65)]"
                >
                  {cursor.dragLocked && (
                    <circle
                      cx="3"
                      cy="3"
                      r="8"
                      stroke="#F59E0B"
                      strokeWidth="2"
                      fill="none"
                    />
                  )}
                  <path
                    d="M3 2L3 24.5L9.1 19.3L13.7 28L17.2 26.2L12.6 17.5L20.2 17.5L3 2Z"
                    fill={cursor.dragLocked ? '#047857' : '#065F46'}
                    stroke={cursor.dragLocked ? '#FEF3C7' : '#ECFDF5'}
                    strokeWidth="2"
                    strokeLinejoin="round"
                  />
                  <circle cx="3.6" cy="3.6" r="1.2" fill="#A7F3D0" />
                </svg>
              )}
            </div>
          </div>

          {/* Tablet Quick Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-t border-slate-200 dark:border-[#262B35] bg-slate-50 dark:bg-[#101318]">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onTriggerAction('home', 'touchpad', 'Tablet Alt Bar')}
                className="p-2 rounded-lg hover:bg-slate-200/70 dark:hover:bg-[#1E232D] text-slate-600 dark:text-slate-300 cursor-pointer"
                title="Ana Ekran"
              >
                <Home className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onTriggerAction('split_screen', 'touchpad', 'Tablet Alt Bar')}
                className="p-2 rounded-lg hover:bg-slate-200/70 dark:hover:bg-[#1E232D] text-slate-600 dark:text-slate-300 cursor-pointer"
                title="Bölünmüş Ekran"
              >
                <Columns2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onTriggerAction('zoom_out', 'touchpad', 'Tablet Alt Bar')}
                className="p-2 rounded-lg hover:bg-slate-200/70 dark:hover:bg-[#1E232D] text-slate-600 dark:text-slate-300 cursor-pointer"
                title="Uzaklaştır"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onTriggerAction('zoom_in', 'touchpad', 'Tablet Alt Bar')}
                className="p-2 rounded-lg hover:bg-slate-200/70 dark:hover:bg-[#1E232D] text-slate-600 dark:text-slate-300 cursor-pointer"
                title="Yakınlaştır"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onTriggerAction('screenshot', 'touchpad', 'Tablet Alt Bar')}
                className="p-2 rounded-lg hover:bg-slate-200/70 dark:hover:bg-[#1E232D] text-slate-600 dark:text-slate-300 cursor-pointer"
                title="Ekran Görüntüsü"
              >
                <Camera className="w-4 h-4" />
              </button>
            </div>

            {lastActionTick && (
              <div className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[260px]">
                <span className="font-medium text-slate-900 dark:text-slate-200">
                  {lastActionTick.action === 'custom_shortcut'
                    ? lastActionTick.customLabel || settings.customShortcutLabel
                    : getActionDefinition(lastActionTick.action).label}
                </span>
                <span aria-hidden="true"> · </span>
                <span>{SOURCE_LABELS[lastActionTick.source]}</span>
              </div>
            )}
          </div>
        </div>

        {/* Recent Command Feed */}
        {!compactPreview && (
          <div className="rounded-2xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#262B35] p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Son Komut Geçmişi</h3>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {recentEvents.length} kayıt
              </span>
            </div>

            {recentEvents.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Henüz bir komut alınmadı. Telefon touchpad yüzeyini veya kamera el takibini kullanın.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#232832]">
                {recentEvents.slice(0, 6).map((evt) => {
                  const def = getActionDefinition(evt.action);
                  return (
                    <div key={evt.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {evt.action === 'custom_shortcut'
                            ? evt.customLabel || settings.customShortcutLabel
                            : def.label}
                        </span>
                        <span className="text-slate-400 mx-1.5" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">{evt.gestureLabel}</span>
                      </div>
                      <div className="shrink-0 text-slate-500 dark:text-slate-400 flex items-center gap-2">
                        <span>{SOURCE_LABELS[evt.source]}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {new Date(evt.timestamp).toLocaleTimeString('tr-TR', {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Controlled Device Camera Hand Tracking Panel */}
      {!compactPreview && (
        <div className="lg:col-span-5 flex flex-col gap-4">
          <HandTrackerCamera
            source="tablet_camera"
            title="Kontrol Edilen Cihaz Kamerası (Tablet)"
            subtitle="Doğrudan tablet kamerası üzerinden el hareketleriyle komut çalıştırın"
            settings={settings.tabletCamera}
            mappings={effectiveTabletMappings}
            customShortcutLabel={settings.customShortcutLabel}
            compact
            onUpdateSettings={onUpdateTabletCameraSettings}
            onTriggerAction={onTriggerAction}
            onAirCursorMove={onAirCursorMove}
            onOpenSettings={onOpenTabletCameraSettings}
          />
        </div>
      )}
    </div>
  );
}
