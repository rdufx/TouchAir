import { memo } from 'react';
import {
  ArrowLeft,
  Bell,
  Columns2,
  Home,
  Layers,
  Lock,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AppLauncherPanel } from './AppLauncherPanel';
import { HandTrackerCamera } from './HandTrackerCamera';
import {
  getActionDefinition,
  type ActionId,
  type AppSettings,
  type CameraTrackingSettings,
  type CursorState,
  type ExecutedActionEvent,
  type InputSource,
  type RemoteAppInfo,
} from '../types/control';

interface TabletWorkspaceProps {
  cursor: CursorState;
  settings: AppSettings;
  recentEvents: ExecutedActionEvent[];
  incomingText: string;
  lastActionTick: ExecutedActionEvent | null;
  scannedApps: RemoteAppInfo[];
  scannedAt: number;
  isScanningApps: boolean;
  scanStatusText?: string | null;
  lastLaunchedAppLabel?: string | null;
  onScanApps: () => void;
  onLaunchApp: (packageName: string, label: string, aliasKey?: string) => void;
  onUpdateTabletCameraSettings: (patch: Partial<CameraTrackingSettings>) => void;
  onTriggerAction: (action: ActionId, source: InputSource, gestureLabel: string) => void;
  onAirCursorMove: (x: number, y: number, source: InputSource) => void;
  onPointerStateChange: (
    state: 'down' | 'up',
    x: number | undefined,
    y: number | undefined,
    source: InputSource
  ) => void;
  onVolumeSet?: (level: number, source: InputSource) => void;
  onOpenTabletCameraSettings: () => void;
}

const SOURCE_LABELS: Record<InputSource, string> = {
  touchpad: 'Dokunmatik Yüzey',
  phone_camera: 'Telefon Kamerası',
  tablet_camera: 'Tablet Kamerası',
  keyboard: 'Klavye',
};

export const TabletWorkspace = memo(function TabletWorkspace({
  cursor,
  settings,
  recentEvents,
  incomingText,
  lastActionTick,
  scannedApps,
  scannedAt,
  isScanningApps,
  scanStatusText = null,
  lastLaunchedAppLabel = null,
  onScanApps,
  onLaunchApp,
  onUpdateTabletCameraSettings,
  onTriggerAction,
  onAirCursorMove,
  onPointerStateChange,
  onVolumeSet,
  onOpenTabletCameraSettings,
}: TabletWorkspaceProps) {
  const effectiveTabletMappings = settings.syncCameraMappings
    ? settings.phoneHandMappings
    : settings.tabletHandMappings;

  const quickActions: Array<{ id: ActionId; label: string; icon: typeof Home }> = [
    { id: 'back', label: 'Geri', icon: ArrowLeft },
    { id: 'home', label: 'Ana Ekran', icon: Home },
    { id: 'recents', label: 'Son Uygulamalar', icon: Layers },
    { id: 'notifications', label: 'Bildirimler', icon: Bell },
    { id: 'split_screen', label: 'Bölünmüş', icon: Columns2 },
    { id: 'media_play_pause', label: 'Oynat / Durdur', icon: Play },
    { id: 'volume_up', label: 'Ses +', icon: Volume2 },
    { id: 'volume_mute', label: 'Sessiz', icon: VolumeX },
    { id: 'lock_screen', label: 'Kilitle', icon: Lock },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left: Tablet Receiver Controls & Live Command Feed (no mock screen preview) */}
      <div className="lg:col-span-6 flex flex-col gap-4">
        <div className="rounded-2xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#262B35] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Tablet Alıcı Kontrol Merkezi
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Tüm dokunma, çizim ve hareket komutları doğrudan Android tablet ekranında uygulanır.
              </p>
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              X:{Math.round(cursor.x * 100)}% · Y:{Math.round(cursor.y * 100)}%
            </div>
          </div>

          {(cursor.pressed || cursor.dragLocked || incomingText) && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {cursor.pressed && (
                <span className="px-2.5 py-1 rounded-lg bg-emerald-950/90 text-emerald-300 border border-emerald-700/60 font-medium">
                  Çizim / Basılı Tutarak Hareket Aktif
                </span>
              )}
              {cursor.dragLocked && (
                <span className="px-2.5 py-1 rounded-lg bg-amber-950/80 text-amber-300 border border-amber-700/60 font-medium">
                  Basılı Tutma Kilidi Açık
                </span>
              )}
              {incomingText && (
                <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#1D222C] text-slate-700 dark:text-slate-300 truncate max-w-full">
                  Son Metin: &quot;{incomingText}&quot;
                </span>
              )}
            </div>
          )}

          {/* Quick System Actions */}
          <div className="grid grid-cols-3 gap-2">
            {quickActions.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onTriggerAction(item.id, 'touchpad', 'Tablet Kısayol')}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-[#1C212A] dark:hover:bg-[#232936] border border-slate-200 dark:border-[#2A303C] text-xs font-medium text-slate-800 dark:text-slate-200 flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Icon className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>

          {lastActionTick && (
            <div className="pt-2 border-t border-slate-100 dark:border-[#232832] flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>Son Çalıştırılan Komut</span>
              <span className="font-medium text-slate-900 dark:text-slate-200 truncate">
                {lastActionTick.action === 'custom_shortcut'
                  ? lastActionTick.customLabel || settings.customShortcutLabel
                  : getActionDefinition(lastActionTick.action).label}{' '}
                · {SOURCE_LABELS[lastActionTick.source]}
              </span>
            </div>
          )}
        </div>

        {/* Tablet Quick App Launcher & Scanner */}
        <AppLauncherPanel
          scannedApps={scannedApps}
          scannedAt={scannedAt}
          isScanning={isScanningApps}
          scanStatusText={scanStatusText}
          lastLaunchedLabel={lastLaunchedAppLabel}
          targetLabel="Bu Tablet"
          onScanApps={onScanApps}
          onLaunchApp={onLaunchApp}
        />

        {/* Recent Command Feed */}
        <div className="rounded-2xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#262B35] p-4 sm:p-5">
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
              {recentEvents.slice(0, 8).map((evt) => {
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
      </div>

      {/* Right: Controlled Device Camera Hand Tracking Panel */}
      <div className="lg:col-span-6 flex flex-col gap-4">
        <HandTrackerCamera
          source="tablet_camera"
          title="Kontrol Edilen Cihaz Kamerası (Tablet)"
          subtitle="Kıstırma: Sol Tık · Zafer: Taşı/Çiz · 4 Parmak + 2. El: Zoom · Rock + 2. El: Ses & Oynat"
          settings={settings.tabletCamera}
          mappings={effectiveTabletMappings}
          customShortcutLabel={settings.customShortcutLabel}
          onUpdateSettings={onUpdateTabletCameraSettings}
          onTriggerAction={onTriggerAction}
          onAirCursorMove={onAirCursorMove}
          onPointerStateChange={onPointerStateChange}
          onVolumeSet={onVolumeSet}
          onOpenSettings={onOpenTabletCameraSettings}
        />
      </div>
    </div>
  );
});
