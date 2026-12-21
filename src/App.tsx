import { useCallback, useEffect, useState } from 'react';
import {
  Camera,
  Hand,
  Moon,
  SlidersHorizontal,
  Sun,
  Tablet,
} from 'lucide-react';
import { HandTrackerCamera } from './components/HandTrackerCamera';
import { PairingModal } from './components/PairingModal';
import { SettingsView, type SettingsSection } from './components/SettingsView';
import { TabletWorkspace } from './components/TabletWorkspace';
import { TouchpadSurface } from './components/TouchpadSurface';
import { usePairingSocket } from './hooks/usePairingSocket';
import {
  canAndroidDrawOverlays,
  dispatchNativeActionBridge,
  dispatchNativeCursorBridge,
  dispatchNativePointerDownBridge,
  dispatchNativePointerUpBridge,
  dispatchNativeScrollBridge,
  dispatchNativeTextBridge,
  generateRoomCode,
  isAndroidAccessibilityEnabled,
  isAndroidCursorOverlayAttached,
  isAndroidLanBridgeAvailable,
  isAndroidNativeBridgeAvailable,
  loadSavedLanHost,
  loadSavedRoomCode,
  loadSettings,
  openAndroidAccessibilitySettings,
  openAndroidOverlaySettings,
  saveLanHost,
  saveRoomCode,
  saveSettings,
  showAndroidCursorTest,
} from './lib/storage';
import {
  checkGithubForUpdate,
  formatBytes,
  isNativeUpdaterAvailable,
  openNativeExternalUrl,
  openNativeInstallPermissionSettings,
  resolveEffectiveGithubRepo,
  subscribeNativeUpdateProgress,
  triggerNativeApkDownloadAndInstall,
  triggerNativeInstallPendingApk,
  type GithubUpdateCheckResult,
  type NativeUpdateProgress,
} from './lib/updater';
import type {
  ActionId,
  AppSettings,
  CameraTrackingSettings,
  CursorState,
  DeviceRole,
  ExecutedActionEvent,
  InputSource,
  NavigationTab,
} from './types/control';

function getInitialUrlParams(): { room?: string; role?: DeviceRole; lanIp?: string } {
  if (typeof window === 'undefined') return {};
  const params = new URLSearchParams(window.location.search);
  const rawRoom = params.get('room')?.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const rawRole = params.get('role');
  const rawLanIp = params.get('lanIp')?.trim();
  return {
    room: rawRoom && rawRoom.length === 6 ? rawRoom : undefined,
    role: rawRole === 'tablet' || rawRole === 'phone' ? rawRole : undefined,
    lanIp: rawLanIp || undefined,
  };
}

export default function App() {
  const initialParams = getInitialUrlParams();

  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [role, setRole] = useState<DeviceRole>(() => initialParams.role ?? 'phone');
  const [activeTab, setActiveTab] = useState<NavigationTab>(() =>
    initialParams.role === 'tablet' ? 'tablet' : 'touchpad'
  );
  const [settingsInitialSection, setSettingsInitialSection] = useState<SettingsSection>('touch');
  const [roomCode, setRoomCode] = useState<string>(() => {
    if (initialParams.room) {
      saveRoomCode(initialParams.room);
      return initialParams.room;
    }
    return loadSavedRoomCode();
  });
  const [lanHost, setLanHost] = useState<string>(() => {
    if (initialParams.lanIp) {
      saveLanHost(initialParams.lanIp);
      return initialParams.lanIp;
    }
    return loadSavedLanHost();
  });
  const [lanMatchRoomCode, setLanMatchRoomCode] = useState<boolean>(() => Boolean(initialParams.room));
  const [pairingOpen, setPairingOpen] = useState(false);

  const [cursor, setCursor] = useState<CursorState>({
    x: 0.5,
    y: 0.48,
    pressed: false,
    dragLocked: false,
    laserMode: false,
  });
  const [recentEvents, setRecentEvents] = useState<ExecutedActionEvent[]>([]);
  const [lastActionTick, setLastActionTick] = useState<ExecutedActionEvent | null>(null);
  const [incomingText, setIncomingText] = useState('');
  const [isNativeAndroid] = useState(() => isAndroidNativeBridgeAvailable());
  const [accessibilityActive, setAccessibilityActive] = useState(() => isAndroidAccessibilityEnabled());
  const [cursorOverlayAttached, setCursorOverlayAttached] = useState(() => isAndroidCursorOverlayAttached());
  const [canDrawOverlays, setCanDrawOverlays] = useState(() => canAndroidDrawOverlays());
  const [accessibilityBannerDismissed, setAccessibilityBannerDismissed] = useState(false);

  const [updateInfo, setUpdateInfo] = useState<GithubUpdateCheckResult | null>(null);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<NativeUpdateProgress>({
    status: 'idle',
    progress: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    message: '',
  });

  const handleCheckForUpdates = useCallback(
    async (silent = false) => {
      const repo = resolveEffectiveGithubRepo(settings.githubRepo);
      if (!repo && silent) return;
      setUpdateChecking(true);
      try {
        const result = await checkGithubForUpdate(settings.githubRepo);
        setUpdateInfo(result);
        if (result.status === 'update_available') {
          setUpdateBannerDismissed(false);
        }
      } finally {
        setUpdateChecking(false);
      }
    },
    [settings.githubRepo]
  );

  const handleStartUpdateDownload = useCallback(() => {
    if (!updateInfo?.downloadUrl) {
      if (updateInfo?.releaseHtmlUrl) {
        openNativeExternalUrl(updateInfo.releaseHtmlUrl);
      }
      return;
    }
    const fileName = updateInfo.fileName || `AsafAir-${updateInfo.latestTag || 'latest'}.apk`;
    if (isNativeUpdaterAvailable()) {
      setUpdateProgress({
        status: 'downloading',
        progress: 1,
        downloadedBytes: 0,
        totalBytes: updateInfo.sizeBytes ?? 0,
        message: "GitHub'dan APK indiriliyor...",
      });
      triggerNativeApkDownloadAndInstall(updateInfo.downloadUrl, fileName);
    } else {
      const a = document.createElement('a');
      a.href = updateInfo.downloadUrl;
      a.download = fileName;
      a.rel = 'noopener noreferrer';
      a.click();
    }
  }, [updateInfo]);

  const handleInstallPendingUpdate = useCallback(() => {
    triggerNativeInstallPendingApk();
  }, []);

  // Subscribe to native Android APK download/install progress callbacks
  useEffect(() => {
    return subscribeNativeUpdateProgress((prog) => {
      setUpdateProgress(prog);
    });
  }, []);

  // Automatically check GitHub Releases for a newer AsafAir version on startup
  useEffect(() => {
    if (!settings.autoCheckUpdates) return;
    const repo = resolveEffectiveGithubRepo(settings.githubRepo);
    if (!repo) return;
    const timer = window.setTimeout(() => {
      void handleCheckForUpdates(true);
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [settings.autoCheckUpdates, settings.githubRepo, handleCheckForUpdates]);

  // Refresh native Android Accessibility & dark green cursor overlay status when returning from System Settings
  useEffect(() => {
    if (!isNativeAndroid) return;
    const refresh = () => {
      setAccessibilityActive(isAndroidAccessibilityEnabled());
      setCursorOverlayAttached(isAndroidCursorOverlayAttached());
      setCanDrawOverlays(canAndroidDrawOverlays());
    };
    refresh();
    const poll = window.setInterval(refresh, 3000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(poll);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [isNativeAndroid]);

  // Sync theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', settings.theme === 'dark' ? '#0E1013' : '#F6F7F9');
    }
  }, [settings.theme]);

  // Persist settings
  const handleUpdateSettings = useCallback((next: AppSettings) => {
    setSettings(next);
    saveSettings(next);
  }, []);

  const isNativeLanHost = role === 'tablet' && isAndroidLanBridgeAvailable() && !settings.customServerUrl.trim();
  const shouldForwardRemoteToNative = role === 'tablet' && !isNativeLanHost;

  const applyActionLocally = useCallback(
    (
      action: ActionId,
      source: InputSource,
      gestureLabel: string,
      customLabel?: string,
      forwardToNative = false
    ) => {
      if (action === 'none') return;

      if (action === 'drag_lock') {
        setCursor((prev) => ({ ...prev, dragLocked: !prev.dragLocked }));
      } else if (action === 'toggle_laser') {
        setCursor((prev) => ({ ...prev, laserMode: !prev.laserMode }));
      }

      const evt: ExecutedActionEvent = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        action,
        source,
        gestureLabel,
        timestamp: Date.now(),
        customLabel,
      };

      setLastActionTick(evt);
      setRecentEvents((prev) => [evt, ...prev].slice(0, 20));
      if (forwardToNative) {
        dispatchNativeActionBridge({ action, source, gestureLabel, customLabel });
      }
    },
    []
  );

  const applyCursorDeltaLocally = useCallback((dx: number, dy: number, forwardToNative = false) => {
    setCursor((prev) => {
      const nextX = Math.max(0.01, Math.min(0.99, prev.x + dx / 520));
      const nextY = Math.max(0.01, Math.min(0.99, prev.y + dy / 360));
      if (forwardToNative) {
        dispatchNativeCursorBridge(nextX, nextY);
      }
      return { ...prev, x: nextX, y: nextY };
    });
  }, []);

  const applyCursorAbsoluteLocally = useCallback((x: number, y: number, forwardToNative = false) => {
    const nextX = Math.max(0.01, Math.min(0.99, x));
    const nextY = Math.max(0.01, Math.min(0.99, y));
    if (forwardToNative) {
      dispatchNativeCursorBridge(nextX, nextY);
    }
    setCursor((prev) => ({
      ...prev,
      x: nextX,
      y: nextY,
    }));
  }, []);

  const applyScrollLocally = useCallback((dx: number, dy: number, forwardToNative = false) => {
    if (forwardToNative) {
      dispatchNativeScrollBridge(dx, dy);
    }
  }, []);

  const applyPointerStateLocally = useCallback(
    (
      state: 'down' | 'up',
      x: number | undefined,
      y: number | undefined,
      source: InputSource,
      forwardToNative = false
    ) => {
      const hasCoords = typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y);
      const clampedX = hasCoords ? Math.max(0.01, Math.min(0.99, x)) : undefined;
      const clampedY = hasCoords ? Math.max(0.01, Math.min(0.99, y)) : undefined;

      setCursor((prev) => ({
        ...prev,
        x: clampedX ?? prev.x,
        y: clampedY ?? prev.y,
        pressed: state === 'down',
      }));

      if (forwardToNative) {
        if (state === 'down') {
          dispatchNativePointerDownBridge(clampedX ?? -1, clampedY ?? -1);
        } else {
          dispatchNativePointerUpBridge(clampedX ?? -1, clampedY ?? -1);
        }
      }

      if (state === 'down') {
        const evt: ExecutedActionEvent = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          action: 'left_click',
          source,
          gestureLabel: source === 'touchpad' ? '2 Parmak (Çizim / Basılı Hareket)' : 'Kıstırma (Tut & Taşı)',
          timestamp: Date.now(),
        };
        setLastActionTick(evt);
        setRecentEvents((prev) => [evt, ...prev].slice(0, 20));
      }
    },
    []
  );

  const deviceName = role === 'tablet' ? 'Tablet (Alıcı)' : 'Telefon (Kontrolcü)';

  const handleRoomCodeSynced = useCallback((syncedCode: string) => {
    setRoomCode(syncedCode);
    saveRoomCode(syncedCode);
  }, []);

  const socket = usePairingSocket({
    roomCode,
    role,
    deviceName,
    customServerUrl: settings.customServerUrl,
    lanHost,
    lanMatchRoomCode,
    onRoomCodeSynced: handleRoomCodeSynced,
    onCursorDelta: (dx, dy) => applyCursorDeltaLocally(dx, dy, shouldForwardRemoteToNative),
    onCursorAbsolute: (x, y) => applyCursorAbsoluteLocally(x, y, shouldForwardRemoteToNative),
    onPointerDown: (x, y, source) => applyPointerStateLocally('down', x, y, source, shouldForwardRemoteToNative),
    onPointerUp: (x, y, source) => applyPointerStateLocally('up', x, y, source, shouldForwardRemoteToNative),
    onCursorScroll: (dx, dy) => applyScrollLocally(dx, dy, shouldForwardRemoteToNative),
    onRemoteAction: (action, source, gestureLabel, customLabel) =>
      applyActionLocally(action, source, gestureLabel, customLabel, shouldForwardRemoteToNative),
    onTextInput: (text) => {
      setIncomingText(text);
      if (shouldForwardRemoteToNative) {
        dispatchNativeTextBridge(text);
      }
    },
    onSettingsSync: (incoming) => {
      setSettings((prev) => {
        const merged: AppSettings = {
          ...prev,
          touchMappings: { ...prev.touchMappings, ...(incoming.touchMappings ?? {}) },
          phoneHandMappings: { ...prev.phoneHandMappings, ...(incoming.phoneHandMappings ?? {}) },
          tabletHandMappings: { ...prev.tabletHandMappings, ...(incoming.tabletHandMappings ?? {}) },
          syncCameraMappings:
            typeof incoming.syncCameraMappings === 'boolean'
              ? incoming.syncCameraMappings
              : prev.syncCameraMappings,
          customShortcutLabel: incoming.customShortcutLabel ?? prev.customShortcutLabel,
        };
        saveSettings(merged);
        return merged;
      });
    },
  });

  const handleCursorDelta = useCallback(
    (dx: number, dy: number, source: InputSource) => {
      applyCursorDeltaLocally(dx, dy, false);
      socket.sendMessage({ type: 'cursor:delta', dx, dy, source });
    },
    [applyCursorDeltaLocally, socket]
  );

  const handleAirCursorMove = useCallback(
    (x: number, y: number, source: InputSource) => {
      // Tablet's own camera hand tracking controls the real system cursor directly
      const forwardNative = role === 'tablet' && source === 'tablet_camera';
      applyCursorAbsoluteLocally(x, y, forwardNative);
      if (source === 'phone_camera') {
        socket.sendMessage({ type: 'cursor:absolute', x, y, source });
      }
    },
    [applyCursorAbsoluteLocally, role, socket]
  );

  const handlePointerStateChange = useCallback(
    (state: 'down' | 'up', x: number | undefined, y: number | undefined, source: InputSource) => {
      const forwardNative = role === 'tablet' && source === 'tablet_camera';
      applyPointerStateLocally(state, x, y, source, forwardNative);
      if (source !== 'tablet_camera') {
        socket.sendMessage({
          type: state === 'down' ? 'pointer:down' : 'pointer:up',
          x,
          y,
          source,
        });
      }
    },
    [applyPointerStateLocally, role, socket]
  );

  const handleScroll = useCallback(
    (dx: number, dy: number) => {
      applyScrollLocally(dx, dy, false);
      socket.sendMessage({ type: 'cursor:scroll', dx, dy });
    },
    [applyScrollLocally, socket]
  );

  const handleTriggerAction = useCallback(
    (action: ActionId, source: InputSource, gestureLabel: string) => {
      if (action === 'none') return;
      const customLabel = action === 'custom_shortcut' ? settings.customShortcutLabel : undefined;
      // Local tablet camera executes natively on tablet; phone sends to tablet over Tailscale/LAN
      const forwardNative = role === 'tablet' && source === 'tablet_camera';
      applyActionLocally(action, source, gestureLabel, customLabel, forwardNative);
      if (source !== 'tablet_camera') {
        socket.sendMessage({
          type: 'action:trigger',
          action,
          source,
          gestureLabel,
          customLabel,
        });
      }
    },
    [applyActionLocally, role, settings.customShortcutLabel, socket]
  );

  const handleSendText = useCallback(
    (text: string) => {
      setIncomingText(text);
      socket.sendMessage({ type: 'text:input', text });
    },
    [socket]
  );

  const handleUpdatePhoneCamera = useCallback(
    (patch: Partial<CameraTrackingSettings>) => {
      handleUpdateSettings({
        ...settings,
        phoneCamera: { ...settings.phoneCamera, ...patch },
      });
    },
    [settings, handleUpdateSettings]
  );

  const handleUpdateTabletCamera = useCallback(
    (patch: Partial<CameraTrackingSettings>) => {
      handleUpdateSettings({
        ...settings,
        tabletCamera: { ...settings.tabletCamera, ...patch },
      });
    },
    [settings, handleUpdateSettings]
  );

  const openSettingsSection = useCallback((section: SettingsSection) => {
    setSettingsInitialSection(section);
    setActiveTab('settings');
  }, []);

  const handleSyncSettingsToPeers = useCallback(() => {
    socket.sendMessage({
      type: 'settings:sync',
      settings: {
        touchMappings: settings.touchMappings,
        phoneHandMappings: settings.phoneHandMappings,
        tabletHandMappings: settings.tabletHandMappings,
        syncCameraMappings: settings.syncCameraMappings,
        customShortcutLabel: settings.customShortcutLabel,
      },
    });
  }, [settings, socket]);

  const handleChangeRole = useCallback((nextRole: DeviceRole) => {
    setRole(nextRole);
    setActiveTab(nextRole === 'tablet' ? 'tablet' : 'touchpad');
  }, []);

  const handleJoinRoom = useCallback((code: string) => {
    setRoomCode(code);
    saveRoomCode(code);
    setLanMatchRoomCode(true);
  }, []);

  const handleRegenerateRoom = useCallback(() => {
    const nextCode = generateRoomCode();
    setRoomCode(nextCode);
    saveRoomCode(nextCode);
  }, []);

  const handleConnectLanHost = useCallback((ip: string, targetRoomCode?: string) => {
    const cleanIp = ip.trim();
    setLanHost(cleanIp);
    saveLanHost(cleanIp);
    if (cleanIp) {
      socket.addTailscaleTarget(cleanIp);
    }
    if (targetRoomCode && /^[A-Z0-9]{6}$/.test(targetRoomCode)) {
      setRoomCode(targetRoomCode);
      saveRoomCode(targetRoomCode);
      setLanMatchRoomCode(true);
    } else {
      setLanMatchRoomCode(false);
    }
  }, [socket]);

  const handleDisconnectLanHost = useCallback(() => {
    setLanHost('');
    saveLanHost('');
    setLanMatchRoomCode(false);
  }, []);

  const navItems: Array<{ id: NavigationTab; label: string; shortLabel: string; icon: typeof Hand }> = [
    { id: 'touchpad', label: 'Touchpad', shortLabel: 'Touchpad', icon: Hand },
    { id: 'camera', label: 'El Takibi', shortLabel: 'El Takibi', icon: Camera },
    { id: 'tablet', label: 'Tablet Modu', shortLabel: 'Tablet', icon: Tablet },
    { id: 'settings', label: 'Ayarlar', shortLabel: 'Ayarlar', icon: SlidersHorizontal },
  ];

  const peerConnected = socket.otherPeers.length > 0;

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] dark:bg-[#0E1013] text-slate-900 dark:text-slate-100">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 flex items-center justify-between gap-8 bg-white/90 dark:bg-[#0E1013]/90 backdrop-blur-md border-b border-slate-200 dark:border-[#20242D] pt-safe">
        {/* Zone 1: Single-element Brand Wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab(role === 'tablet' ? 'tablet' : 'touchpad')}
          className="flex items-center gap-2 text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          <img
            src="/asafair-icon.png"
            alt="AsafAir"
            referrerPolicy="no-referrer"
            className="w-7 h-7 rounded-lg object-cover shrink-0 border border-emerald-500/30"
          />
          <span>
            Asaf<span className="text-emerald-600 dark:text-emerald-400">Air</span>
          </span>
        </button>

        {/* Zone 2: Clean single-line text nav links (desktop/tablet) */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
                  active
                    ? 'text-slate-950 dark:text-white border-emerald-600 dark:border-emerald-500'
                    : 'text-slate-500 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <button
          type="button"
          onClick={() => setPairingOpen(true)}
          className="min-h-[38px] px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          {peerConnected ? `Eşli · ${roomCode}` : 'Cihaz Bağla'}
        </button>
      </header>

      {/* Main Responsive Workspace */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-4 sm:py-6 pb-24 md:pb-8">
        {/* Quiet context bar below header (role + room + theme switch) */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-2">
            <span>{role === 'tablet' ? 'Tablet (Alıcı) Modu' : 'Telefon (Kontrolcü) Modu'}</span>
            <span aria-hidden="true">·</span>
            {socket.transportMode === 'lan_host' && socket.networkInfo.tailscaleIp ? (
              <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                Tailscale {socket.networkInfo.tailscaleIp}:{socket.lanPort}
              </span>
            ) : socket.transportMode === 'lan_host' && socket.networkInfo.wifiIp ? (
              <span className="font-mono tabular-nums">
                LAN {socket.networkInfo.wifiIp}:{socket.lanPort}
              </span>
            ) : (
              <span className="font-mono tabular-nums">Oda {roomCode}</span>
            )}
            <span aria-hidden="true">·</span>
            <span>
              {peerConnected
                ? `${socket.otherPeers.length} eşli cihaz bağlı`
                : socket.transportMode === 'lan_host'
                  ? 'Tailscale / LAN bekleniyor'
                  : socket.transportMode === 'lan_client'
                    ? lanHost
                      ? socket.status === 'connecting'
                        ? `Bağlanıyor (${lanHost})`
                        : `Bekleniyor (${lanHost})`
                      : 'Tailscale / Wi-Fi tableti seçilmedi'
                    : socket.status === 'connected'
                      ? 'Eşleşme bekleniyor'
                      : 'Sunucuya bağlanıyor'}
            </span>
          </div>

          <button
            type="button"
            onClick={() =>
              handleUpdateSettings({
                ...settings,
                theme: settings.theme === 'dark' ? 'light' : 'dark',
              })
            }
            className="min-h-[34px] px-2.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-[#1B2029] text-slate-600 dark:text-slate-300 flex items-center gap-1.5 transition-colors cursor-pointer"
            aria-label="Temayı değiştir"
          >
            {settings.theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{settings.theme === 'dark' ? 'Açık Tema' : 'Koyu Tema'}</span>
          </button>
        </div>

        {/* GitHub Releases Automatic Update Banner */}
        {updateInfo?.status === 'update_available' && !updateBannerDismissed && (
          <div className="mb-4 rounded-2xl bg-emerald-950/95 dark:bg-[#0D1E18] border border-emerald-600/50 p-4 text-emerald-50 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 text-xs">
                <div className="font-semibold text-emerald-200">
                  Yeni AsafAir sürümü hazır: v{updateInfo.latestVersion}
                  <span className="font-normal text-emerald-400/90 ml-2 font-mono tabular-nums">
                    (Mevcut: v{updateInfo.currentVersion}
                    {updateInfo.sizeBytes ? ` · ${formatBytes(updateInfo.sizeBytes)}` : ''})
                  </span>
                </div>
                {updateInfo.releaseNotes && (
                  <p className="text-emerald-100/80 mt-0.5 line-clamp-2">{updateInfo.releaseNotes}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {updateProgress.status === 'needs_install_permission' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => openNativeInstallPermissionSettings()}
                      className="min-h-[36px] px-3.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                    >
                      Kurulum İzni Ver
                    </button>
                    <button
                      type="button"
                      onClick={handleInstallPendingUpdate}
                      className="min-h-[36px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                    >
                      Kurulumu Başlat
                    </button>
                  </>
                ) : updateProgress.status === 'ready_to_install' ? (
                  <button
                    type="button"
                    onClick={handleInstallPendingUpdate}
                    className="min-h-[36px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    Tekrar Kur
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={updateProgress.status === 'downloading'}
                    onClick={handleStartUpdateDownload}
                    className="min-h-[36px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    {updateProgress.status === 'downloading'
                      ? `İndiriliyor %${updateProgress.progress}`
                      : 'İndir ve Kur'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setUpdateBannerDismissed(true)}
                  className="min-h-[36px] px-3 rounded-xl text-xs font-medium text-emerald-300 hover:text-white cursor-pointer"
                >
                  Sonra
                </button>
              </div>
            </div>

            {updateProgress.status === 'downloading' && (
              <div className="space-y-1">
                <div className="w-full h-1.5 rounded-full bg-emerald-900 overflow-hidden">
                  <div
                    className="h-full bg-emerald-400 transition-all duration-150"
                    style={{ width: `${Math.max(4, Math.min(100, updateProgress.progress))}%` }}
                  />
                </div>
                <div className="text-[11px] font-mono tabular-nums text-emerald-300/90">
                  {updateProgress.message}
                  {updateProgress.totalBytes > 0
                    ? ` · ${formatBytes(updateProgress.downloadedBytes)} / ${formatBytes(updateProgress.totalBytes)}`
                    : ''}
                </div>
              </div>
            )}

            {(updateProgress.status === 'needs_install_permission' ||
              updateProgress.status === 'ready_to_install' ||
              updateProgress.status === 'error') &&
              updateProgress.message && (
                <p
                  className={`text-[11px] ${
                    updateProgress.status === 'error' ? 'text-red-300' : 'text-emerald-200/90'
                  }`}
                >
                  {updateProgress.message}
                </p>
              )}
          </div>
        )}

        {/* Android APK Accessibility Status / Prompt Banner on Tablet Receiver */}
        {isNativeAndroid && role === 'tablet' && !accessibilityActive && !accessibilityBannerDismissed && (
          <div className="mb-4 rounded-2xl bg-white dark:bg-[#16191F] border border-emerald-500/40 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-slate-700 dark:text-slate-300">
              <span className="font-semibold text-slate-900 dark:text-white">
                Tüm tablet ekranında yüzen imleç ve kontrol için Erişilebilirlik izni gerekli.
              </span>{' '}
              Açtığınızda Ana Ekran, YouTube, Chrome ve tüm Android uygulamalarında gerçek fare imleci, tıklama,
              kaydırma ve yakınlaştırma çalışır.
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => openAndroidAccessibilitySettings()}
                className="min-h-[36px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                İzin Ver
              </button>
              <button
                type="button"
                onClick={() => setAccessibilityBannerDismissed(true)}
                className="min-h-[36px] px-3 rounded-xl text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                Sonra
              </button>
            </div>
          </div>
        )}

        {isNativeAndroid && role === 'tablet' && accessibilityActive && (
          <div className="mb-4 rounded-2xl bg-white dark:bg-[#16191F] border border-emerald-700/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-300">
            <div>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                {cursorOverlayAttached
                  ? 'Koyu Yeşil Sistem İmleci Aktif:'
                  : 'Erişilebilirlik Açık (İmleç Katmanı Bekleniyor):'}
              </span>{' '}
              {cursorOverlayAttached
                ? "AsafAir'i alta alıp Ana Ekran, YouTube veya Chrome'a geçebilirsin; koyu yeşil fare imleci ve tüm hareketler doğrudan Android ekranında görünür."
                : 'Cihazın varsayılan katmanı engelliyorsa aşağıdaki "Üstte Göster İzni" butonundan izin verip "İmleci Göster"e dokun.'}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {!cursorOverlayAttached && !canDrawOverlays && (
                <button
                  type="button"
                  onClick={() => openAndroidOverlaySettings()}
                  className="min-h-[34px] px-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  Üstte Göster İzni
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  showAndroidCursorTest();
                  window.setTimeout(() => {
                    setCursorOverlayAttached(isAndroidCursorOverlayAttached());
                  }, 200);
                }}
                className="min-h-[34px] px-3 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                İmleci Göster
              </button>
            </div>
          </div>
        )}

        {/* TAB 1: TOUCHPAD (Full-width precision surface without simulated screen preview) */}
        {activeTab === 'touchpad' && (
          <div className="max-w-4xl mx-auto">
            <TouchpadSurface
              settings={settings}
              onCursorDelta={handleCursorDelta}
              onPointerStateChange={handlePointerStateChange}
              onScroll={handleScroll}
              onTriggerAction={handleTriggerAction}
              onSendText={handleSendText}
              onOpenSettings={() => openSettingsSection('touch')}
            />
          </div>
        )}

        {/* TAB 2: PHONE CAMERA HAND TRACKING (Full-width camera workspace) */}
        {activeTab === 'camera' && (
          <div className="max-w-4xl mx-auto">
            <HandTrackerCamera
              source="phone_camera"
              title="Telefon Kamerası — El Takibi"
              subtitle="Kısa kıstırma: Sol Tık · Uzatıp veya kaydırarak tutma: Basılı tutarak çiz ve taşı"
              settings={settings.phoneCamera}
              mappings={settings.phoneHandMappings}
              customShortcutLabel={settings.customShortcutLabel}
              onUpdateSettings={handleUpdatePhoneCamera}
              onTriggerAction={handleTriggerAction}
              onAirCursorMove={handleAirCursorMove}
              onPointerStateChange={handlePointerStateChange}
              onOpenSettings={() => openSettingsSection('phone_camera')}
            />
          </div>
        )}

        {/* TAB 3: TABLET RECEIVER + CONTROLLED DEVICE CAMERA */}
        {activeTab === 'tablet' && (
          <TabletWorkspace
            cursor={cursor}
            settings={settings}
            recentEvents={recentEvents}
            incomingText={incomingText}
            lastActionTick={lastActionTick}
            onUpdateTabletCameraSettings={handleUpdateTabletCamera}
            onTriggerAction={handleTriggerAction}
            onAirCursorMove={handleAirCursorMove}
            onPointerStateChange={handlePointerStateChange}
            onOpenTabletCameraSettings={() => openSettingsSection('tablet_camera')}
          />
        )}

        {/* TAB 4: SETTINGS & FUNCTION MAPPING */}
        {activeTab === 'settings' && (
          <SettingsView
            key={settingsInitialSection}
            settings={settings}
            initialSection={settingsInitialSection}
            onChangeSettings={handleUpdateSettings}
            onSyncToPeers={handleSyncSettingsToPeers}
            updateInfo={updateInfo}
            updateChecking={updateChecking}
            updateProgress={updateProgress}
            onCheckForUpdates={() => void handleCheckForUpdates(false)}
            onStartUpdateDownload={handleStartUpdateDownload}
            onInstallPendingUpdate={handleInstallPendingUpdate}
          />
        )}
      </main>

      {/* Mobile Fixed Bottom Tab Bar (< 768px, ergonomic thumb zone) */}
      <nav
        aria-label="Ana gezinme"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#11141A]/95 backdrop-blur-md border-t border-slate-200 dark:border-[#222731] pb-safe"
      >
        <div className="grid grid-cols-4 h-15 items-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                  active
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] font-medium tracking-tight">{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Pairing Modal */}
      <PairingModal
        open={pairingOpen}
        onClose={() => setPairingOpen(false)}
        roomCode={roomCode}
        role={role}
        status={socket.status}
        transportMode={socket.transportMode}
        networkInfo={socket.networkInfo}
        lanPort={socket.lanPort}
        lanHost={lanHost}
        discoveredHosts={socket.discoveredHosts}
        isDiscovering={socket.isDiscovering}
        savedTailscaleTargets={socket.savedTailscaleTargets}
        peers={socket.peers}
        latencyMs={socket.latencyMs}
        errorMsg={socket.errorMsg}
        onChangeRole={handleChangeRole}
        onJoinRoomCode={handleJoinRoom}
        onRegenerateRoom={handleRegenerateRoom}
        onDiscoverLan={socket.discoverLanHosts}
        onRefreshLocalIp={socket.refreshLocalLanIp}
        onConnectLanHost={handleConnectLanHost}
        onDisconnectLanHost={handleDisconnectLanHost}
        onRemoveTailscaleTarget={socket.deleteTailscaleTarget}
      />
    </div>
  );
}
