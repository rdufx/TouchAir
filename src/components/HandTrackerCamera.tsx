import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  FlipHorizontal2,
  Gauge,
  Hand,
  MousePointer2,
  RefreshCw,
  Sliders,
  Sparkles,
  SwitchCamera,
} from 'lucide-react';
import { AirSwipeTracker, classifyHandLandmarks, HAND_CONNECTIONS } from '../lib/handGestures';
import { startAndroidBackgroundService } from '../lib/storage';
import {
  getActionDefinition,
  HAND_GESTURES,
  type ActionId,
  type CameraPerformanceMode,
  type CameraTrackingSettings,
  type HandGestureId,
  type InputSource,
} from '../types/control';

interface HandTrackerCameraProps {
  source: 'phone_camera' | 'tablet_camera';
  title: string;
  subtitle: string;
  settings: CameraTrackingSettings;
  mappings: Record<HandGestureId, ActionId>;
  customShortcutLabel: string;
  compact?: boolean;
  onUpdateSettings: (patch: Partial<CameraTrackingSettings>) => void;
  onTriggerAction: (action: ActionId, source: InputSource, gestureLabel: string) => void;
  onAirCursorMove?: (x: number, y: number, source: InputSource) => void;
  onOpenSettings?: () => void;
}

type TrackerLoadState = 'idle' | 'loading' | 'ready' | 'error';

const PERFORMANCE_PRESETS: Record<
  CameraPerformanceMode,
  { width: number; height: number; fps: number; label: string }
> = {
  fast: { width: 320, height: 240, fps: 20, label: 'Hızlı (320p)' },
  balanced: { width: 480, height: 360, fps: 24, label: 'Dengeli (480p)' },
  quality: { width: 640, height: 480, fps: 30, label: 'Yüksek (640p)' },
};

const PERFORMANCE_ORDER: CameraPerformanceMode[] = ['fast', 'balanced', 'quality'];

const GESTURE_LABELS: Record<HandGestureId | 'pointing', string> = {
  open_palm: 'Açık Avuç',
  closed_fist: 'Kapalı Yumruk',
  pinch_click: 'Kıstırma (Pinch)',
  victory: 'Zafer İşareti (V)',
  thumbs_up: 'Başparmak Yukarı',
  thumbs_down: 'Başparmak Aşağı',
  three_fingers: 'Üç Parmak',
  four_fingers: 'Dört Parmak',
  rock_sign: 'Rock İşareti',
  air_swipe_left: 'Havada Sola Kaydır',
  air_swipe_right: 'Havada Sağa Kaydır',
  pointing: 'İşaret Parmağı (Hava İmleci)',
};

const MODEL_ASSET_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

// Singleton cached HandLandmarker so switching tabs or cameras never reloads WASM/model
let sharedLandmarkerPromise: Promise<import('@mediapipe/tasks-vision').HandLandmarker> | null = null;

async function getSharedHandLandmarker(): Promise<import('@mediapipe/tasks-vision').HandLandmarker> {
  if (sharedLandmarkerPromise) return sharedLandmarkerPromise;

  sharedLandmarkerPromise = (async () => {
    const vision = await import('@mediapipe/tasks-vision');

    // Prefer local bundled WASM (0ms offline load in APK), fall back to matching CDN version
    let filesetResolver;
    try {
      filesetResolver = await vision.FilesetResolver.forVisionTasks('/mediapipe/wasm');
    } catch {
      filesetResolver = await vision.FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm'
      );
    }

    const baseOpts = {
      runningMode: 'VIDEO' as const,
      numHands: 1,
      minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.55,
      minTrackingConfidence: 0.5,
    };

    try {
      return await vision.HandLandmarker.createFromOptions(filesetResolver, {
        baseOptions: { modelAssetPath: MODEL_ASSET_URL, delegate: 'GPU' },
        ...baseOpts,
      });
    } catch {
      return await vision.HandLandmarker.createFromOptions(filesetResolver, {
        baseOptions: { modelAssetPath: MODEL_ASSET_URL, delegate: 'CPU' },
        ...baseOpts,
      });
    }
  })().catch((err) => {
    sharedLandmarkerPromise = null;
    throw err;
  });

  return sharedLandmarkerPromise;
}

export function HandTrackerCamera({
  source,
  title,
  subtitle,
  settings,
  mappings,
  customShortcutLabel,
  compact = false,
  onUpdateSettings,
  onTriggerAction,
  onAirCursorMove,
  onOpenSettings,
}: HandTrackerCameraProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const bgTimerRef = useRef<number | null>(null);
  const swipeTrackerRef = useRef(new AirSwipeTracker());

  const holdStateRef = useRef<{
    gesture: HandGestureId | null;
    startTs: number;
    triggered: boolean;
  }>({ gesture: null, startTs: 0, triggered: false });
  const lastTriggerTsRef = useRef<number>(0);
  const smoothedCursorRef = useRef<{ x: number; y: number } | null>(null);

  // Deduplication refs to eliminate unnecessary React re-renders during the video loop
  const uiStateRef = useRef<{
    handDetected: boolean;
    activeGesture: HandGestureId | 'pointing' | null;
    holdBucket: number;
  }>({
    handDetected: false,
    activeGesture: null,
    holdBucket: 0,
  });

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const mappingsRef = useRef(mappings);
  mappingsRef.current = mappings;
  const onTriggerRef = useRef(onTriggerAction);
  onTriggerRef.current = onTriggerAction;
  const onAirCursorRef = useRef(onAirCursorMove);
  onAirCursorRef.current = onAirCursorMove;

  const [loadState, setLoadState] = useState<TrackerLoadState>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeGesture, setActiveGesture] = useState<HandGestureId | 'pointing' | null>(null);
  const [holdProgress, setHoldProgress] = useState<number>(0);
  const [lastTriggeredText, setLastTriggeredText] = useState<string | null>(null);
  const [handDetected, setHandDetected] = useState(false);

  const syncUiIfChanged = useCallback(
    (detected: boolean, gesture: HandGestureId | 'pointing' | null, progress: number) => {
      const bucket = Math.round(progress * 20) / 20; // 5% steps
      const prev = uiStateRef.current;

      if (prev.handDetected !== detected) {
        prev.handDetected = detected;
        setHandDetected(detected);
      }
      if (prev.activeGesture !== gesture) {
        prev.activeGesture = gesture;
        setActiveGesture(gesture);
      }
      if (prev.holdBucket !== bucket) {
        prev.holdBucket = bucket;
        setHoldProgress(bucket);
      }
    },
    []
  );

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (bgTimerRef.current !== null) {
      window.clearTimeout(bgTimerRef.current);
      bgTimerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    swipeTrackerRef.current.reset();
    holdStateRef.current = { gesture: null, startTs: 0, triggered: false };
    smoothedCursorRef.current = null;
    syncUiIfChanged(false, null, 0);
  }, [syncUiIfChanged]);

  const perfMode: CameraPerformanceMode = settings.performanceMode ?? 'fast';
  const preset = PERFORMANCE_PRESETS[perfMode] ?? PERFORMANCE_PRESETS.fast;

  useEffect(() => {
    if (!settings.enabled) {
      stopCamera();
      setLoadState('idle');
      setErrorMessage(null);
      return;
    }

    let cancelled = false;

    const startTracking = async () => {
      setLoadState('loading');
      setErrorMessage(null);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setLoadState('error');
        setErrorMessage('Bu tarayıcı veya cihaz ortamı kamera erişimini desteklemiyor.');
        return;
      }

      try {
        // Start camera stream and warm up MediaPipe model in parallel for faster startup
        const [stream, landmarker] = await Promise.all([
          navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: settings.facingMode },
              width: { ideal: preset.width },
              height: { ideal: preset.height },
              frameRate: { ideal: preset.fps, max: 30 },
            },
            audio: false,
          }),
          getSharedHandLandmarker(),
        ]);

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;

        video.srcObject = stream;
        await video.play();
        if (cancelled) return;

        setLoadState('ready');
        // Keep Android camera + Tailscale/LAN alive when app moves to background
        startAndroidBackgroundService(true);

        let lastVideoTime = -1;
        let lastInferenceTs = 0;
        const minFrameIntervalMs = Math.round(1000 / preset.fps);
        const canvas = canvasRef.current;
        const ctx = canvas ? canvas.getContext('2d', { alpha: true, desynchronized: true }) : null;

        const scheduleNext = () => {
          if (cancelled) return;
          if (document.hidden) {
            if (rafRef.current !== null) {
              cancelAnimationFrame(rafRef.current);
              rafRef.current = null;
            }
            bgTimerRef.current = window.setTimeout(renderFrame, minFrameIntervalMs);
          } else {
            if (bgTimerRef.current !== null) {
              window.clearTimeout(bgTimerRef.current);
              bgTimerRef.current = null;
            }
            rafRef.current = requestAnimationFrame(renderFrame);
          }
        };

        const renderFrame = () => {
          if (cancelled) return;
          const v = videoRef.current;
          if (!v || !canvas || !ctx || v.readyState < 2) {
            scheduleNext();
            return;
          }

          const now = performance.now();
          if (now - lastInferenceTs < minFrameIntervalMs || v.currentTime === lastVideoTime) {
            scheduleNext();
            return;
          }

          lastInferenceTs = now;
          lastVideoTime = v.currentTime;

          const cfg = settingsRef.current;
          const shouldDrawSkeleton = cfg.showSkeleton && !document.hidden;

          if (shouldDrawSkeleton && (canvas.width !== v.videoWidth || canvas.height !== v.videoHeight)) {
            canvas.width = v.videoWidth || preset.width;
            canvas.height = v.videoHeight || preset.height;
          }

          const result = landmarker.detectForVideo(v, now);

          if (shouldDrawSkeleton) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
          }

          if (result.landmarks && result.landmarks.length > 0) {
            const lm = result.landmarks[0];
            const classified = classifyHandLandmarks(lm);

            // Batched skeleton rendering (skipped while in background to save battery)
            if (shouldDrawSkeleton) {
              const w = canvas.width;
              const h = canvas.height;
              ctx.save();
              if (cfg.mirror) {
                ctx.translate(w, 0);
                ctx.scale(-1, 1);
              }

              ctx.beginPath();
              ctx.strokeStyle = 'rgba(59, 130, 246, 0.85)';
              ctx.lineWidth = 2;
              for (let c = 0; c < HAND_CONNECTIONS.length; c++) {
                const [sIdx, eIdx] = HAND_CONNECTIONS[c];
                ctx.moveTo(lm[sIdx].x * w, lm[sIdx].y * h);
                ctx.lineTo(lm[eIdx].x * w, lm[eIdx].y * h);
              }
              ctx.stroke();

              // Joints pass
              ctx.beginPath();
              ctx.fillStyle = '#FFFFFF';
              for (let i = 0; i < lm.length; i++) {
                if (i === 4 || i === 8 || i === 12 || i === 16 || i === 20) continue;
                const x = lm[i].x * w;
                const y = lm[i].y * h;
                ctx.moveTo(x + 2.5, y);
                ctx.arc(x, y, 2.5, 0, Math.PI * 2);
              }
              ctx.fill();

              // Fingertips pass
              ctx.beginPath();
              ctx.fillStyle = '#F59E0B';
              const tips = [4, 8, 12, 16, 20];
              for (let t = 0; t < tips.length; t++) {
                const pt = lm[tips[t]];
                const x = pt.x * w;
                const y = pt.y * h;
                ctx.moveTo(x + 4, y);
                ctx.arc(x, y, 4, 0, Math.PI * 2);
              }
              ctx.fill();

              ctx.restore();
            }

            // Air swipe tracking (when open palm or four fingers)
            if (classified.gesture === 'open_palm' || classified.gesture === 'four_fingers') {
              const swipe = swipeTrackerRef.current.push(
                classified.palmCenter.x,
                classified.palmCenter.y,
                now,
                cfg.mirror
              );
              if (swipe && now - lastTriggerTsRef.current >= cfg.cooldownMs) {
                const action = mappingsRef.current[swipe];
                if (action && action !== 'none') {
                  lastTriggerTsRef.current = now;
                  holdStateRef.current = { gesture: null, startTs: 0, triggered: false };
                  syncUiIfChanged(true, swipe, 0);
                  const def = getActionDefinition(action);
                  setLastTriggeredText(`${GESTURE_LABELS[swipe]} → ${def.label}`);
                  onTriggerRef.current(action, source, GESTURE_LABELS[swipe]);
                }
              }
            } else {
              swipeTrackerRef.current.reset();
            }

            // Air cursor mode when pointing with index finger
            if (classified.isPointing && cfg.airCursorEnabled) {
              const rawX = cfg.mirror ? 1 - classified.indexTip.x : classified.indexTip.x;
              const rawY = classified.indexTip.y;
              const mappedX = Math.max(0, Math.min(1, (rawX - 0.14) / 0.72));
              const mappedY = Math.max(0, Math.min(1, (rawY - 0.14) / 0.72));

              const prev = smoothedCursorRef.current ?? { x: mappedX, y: mappedY };
              const smoothX = prev.x + (mappedX - prev.x) * 0.4;
              const smoothY = prev.y + (mappedY - prev.y) * 0.4;
              smoothedCursorRef.current = { x: smoothX, y: smoothY };

              onAirCursorRef.current?.(smoothX, smoothY, source);
              holdStateRef.current = { gesture: null, startTs: 0, triggered: false };
              syncUiIfChanged(true, 'pointing', 0);
            } else if (
              classified.gesture &&
              classified.gesture !== 'pointing' &&
              classified.confidence >= cfg.confidenceThreshold
            ) {
              const detectedId = classified.gesture;
              const mappedAction = mappingsRef.current[detectedId];

              if (mappedAction && mappedAction !== 'none') {
                if (holdStateRef.current.gesture !== detectedId) {
                  holdStateRef.current = { gesture: detectedId, startTs: now, triggered: false };
                  syncUiIfChanged(true, detectedId, 0);
                } else if (!holdStateRef.current.triggered) {
                  const elapsed = now - holdStateRef.current.startTs;
                  const pct = Math.min(1, elapsed / cfg.holdDurationMs);
                  syncUiIfChanged(true, detectedId, pct);

                  if (pct >= 1 && now - lastTriggerTsRef.current >= cfg.cooldownMs) {
                    holdStateRef.current.triggered = true;
                    lastTriggerTsRef.current = now;
                    const def = getActionDefinition(mappedAction);
                    const label = mappedAction === 'custom_shortcut' ? customShortcutLabel : def.label;
                    setLastTriggeredText(`${GESTURE_LABELS[detectedId]} → ${label}`);
                    onTriggerRef.current(mappedAction, source, GESTURE_LABELS[detectedId]);
                  }
                }
              } else {
                syncUiIfChanged(true, detectedId, 0);
              }
            } else {
              holdStateRef.current = { gesture: null, startTs: 0, triggered: false };
              syncUiIfChanged(true, null, 0);
            }
          } else {
            holdStateRef.current = { gesture: null, startTs: 0, triggered: false };
            swipeTrackerRef.current.reset();
            syncUiIfChanged(false, null, 0);
          }

          scheduleNext();
        };

        const handleVisibilityChange = () => {
          if (cancelled) return;
          scheduleNext();
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);
        scheduleNext();
        return () => {
          document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
      } catch (err) {
        if (cancelled) return;
        setLoadState('error');
        const msg =
          err instanceof DOMException && err.name === 'NotAllowedError'
            ? 'Kamera izni reddedildi. Tarayıcı veya Android uygulama ayarlarından kamera izni verin.'
            : err instanceof DOMException && err.name === 'NotFoundError'
              ? 'Bu cihazda kullanılabilir kamera bulunamadı. Aşağıdaki hızlı test butonlarını kullanabilirsiniz.'
              : 'Kamera veya el takibi modeli başlatılamadı. İnternet bağlantısını veya kamera iznini kontrol edin.';
        setErrorMessage(msg);
      }
      return undefined;
    };

    let cleanupVisibility: (() => void) | undefined;
    startTracking().then((cleanup) => {
      if (cancelled) {
        cleanup?.();
      } else {
        cleanupVisibility = cleanup;
      }
    });

    return () => {
      cancelled = true;
      cleanupVisibility?.();
      stopCamera();
    };
  }, [
    settings.enabled,
    settings.facingMode,
    preset.width,
    preset.height,
    preset.fps,
    stopCamera,
    syncUiIfChanged,
    source,
    customShortcutLabel,
  ]);

  const handleCyclePerformance = () => {
    const idx = PERFORMANCE_ORDER.indexOf(perfMode);
    const next = PERFORMANCE_ORDER[(idx + 1) % PERFORMANCE_ORDER.length];
    onUpdateSettings({ performanceMode: next });
  };

  const handleSimulateGesture = (gestureId: HandGestureId) => {
    const action = mappings[gestureId];
    if (!action || action === 'none') return;
    const def = getActionDefinition(action);
    const label = action === 'custom_shortcut' ? customShortcutLabel : def.label;
    setLastTriggeredText(`${GESTURE_LABELS[gestureId]} → ${label}`);
    onTriggerAction(action, source, GESTURE_LABELS[gestureId]);
  };

  const activeMappedAction =
    activeGesture && activeGesture !== 'pointing' ? getActionDefinition(mappings[activeGesture]) : null;

  return (
    <div className="flex flex-col rounded-2xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#262B35] overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-[#262B35]">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{title}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{subtitle}</p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onUpdateSettings({ enabled: !settings.enabled })}
            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              settings.enabled
                ? 'bg-red-600 hover:bg-red-700 text-white'
                : 'bg-blue-600 hover:bg-blue-700 text-white'
            }`}
          >
            {settings.enabled ? (
              <>
                <CameraOff className="w-4 h-4" />
                Kamerayı Durdur
              </>
            ) : (
              <>
                <Camera className="w-4 h-4" />
                Kamerayı Başlat
              </>
            )}
          </button>
        </div>
      </div>

      {/* Video Viewport */}
      <div
        className={`relative w-full bg-[#0A0C0F] overflow-hidden ${
          compact ? 'aspect-[16/10]' : 'aspect-[4/3] sm:aspect-[16/10]'
        }`}
      >
        <video
          ref={videoRef}
          playsInline
          muted
          className={`w-full h-full object-cover ${settings.mirror ? 'scale-x-[-1]' : ''} ${
            settings.enabled && loadState === 'ready' ? 'opacity-100' : 'opacity-0'
          }`}
        />
        <canvas
          ref={canvasRef}
          className={`absolute inset-0 w-full h-full object-cover pointer-events-none ${
            settings.showSkeleton ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {/* Idle / Loading / Error states */}
        {!settings.enabled && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
            <div className="w-12 h-12 rounded-2xl bg-slate-800/80 border border-slate-700/70 flex items-center justify-center mb-3">
              <Hand className="w-6 h-6 text-slate-300" />
            </div>
            <p className="text-sm font-medium text-slate-100">El Takibi Kamerası Hazır</p>
            <p className="text-xs text-slate-400 mt-1 max-w-xs">
              Düşük gecikmeli 21 noktalı el takibini başlatın ({preset.label} · {preset.fps} FPS).
            </p>
          </div>
        )}

        {settings.enabled && loadState === 'loading' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-black/70">
            <RefreshCw className="w-6 h-6 text-blue-400 animate-spin mb-3" />
            <p className="text-sm font-medium text-white">El takibi modeli ve kamera hazırlanıyor...</p>
            <p className="text-xs text-slate-400 mt-1">Model önbelleğe alındıktan sonra anında açılır.</p>
          </div>
        )}

        {settings.enabled && loadState === 'error' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#0E1013]">
            <CameraOff className="w-7 h-7 text-amber-400 mb-2" />
            <p className="text-sm font-medium text-slate-100">Kamera Başlatılamadı</p>
            <p className="text-xs text-slate-400 mt-1 max-w-sm">{errorMessage}</p>
            <button
              type="button"
              onClick={() => onUpdateSettings({ enabled: false })}
              className="mt-4 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white cursor-pointer"
            >
              Kapat
            </button>
          </div>
        )}

        {/* Active Live HUD overlay (measured contrast scrim) */}
        {settings.enabled && loadState === 'ready' && (
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent p-3.5 flex items-end justify-between gap-3 pointer-events-none">
            <div className="min-w-0">
              <div className="text-[11px] text-slate-300 flex items-center gap-2">
                <span>{handDetected ? 'El algılandı' : 'El bekleniyor'}</span>
                <span aria-hidden="true">·</span>
                <span>{settings.facingMode === 'user' ? 'Ön Kamera' : 'Arka Kamera'}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{preset.fps} FPS</span>
              </div>
              <div className="text-sm font-semibold text-white truncate mt-0.5">
                {activeGesture ? GESTURE_LABELS[activeGesture] : 'Kameraya el işareti gösterin'}
              </div>
              {activeMappedAction && activeMappedAction.id !== 'none' && (
                <div className="text-xs text-blue-300 truncate">
                  Komut: {activeMappedAction.id === 'custom_shortcut' ? customShortcutLabel : activeMappedAction.label}
                </div>
              )}
            </div>

            {holdProgress > 0 && (
              <div className="relative w-11 h-11 shrink-0 flex items-center justify-center">
                <svg className="w-11 h-11 -rotate-90" viewBox="0 0 44 44">
                  <circle cx="22" cy="22" r="18" fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="4" />
                  <circle
                    cx="22"
                    cy="22"
                    r="18"
                    fill="none"
                    stroke="#3B82F6"
                    strokeWidth="4"
                    strokeDasharray={113.1}
                    strokeDashoffset={113.1 * (1 - holdProgress)}
                    strokeLinecap="round"
                  />
                </svg>
                <span className="absolute text-[10px] font-mono tabular-nums text-white font-semibold">
                  {Math.round(holdProgress * 100)}%
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Camera Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-t border-slate-200 dark:border-[#262B35] bg-slate-50/70 dark:bg-[#12151B]">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              onUpdateSettings({ facingMode: settings.facingMode === 'user' ? 'environment' : 'user' })
            }
            className="min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-[#1B2029] border border-slate-200 dark:border-[#2B313D] text-slate-700 dark:text-slate-200 hover:border-blue-500 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <SwitchCamera className="w-3.5 h-3.5" />
            {settings.facingMode === 'user' ? 'Ön' : 'Arka'}
          </button>

          <button
            type="button"
            onClick={handleCyclePerformance}
            className="min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-[#1B2029] border border-slate-200 dark:border-[#2B313D] text-slate-700 dark:text-slate-200 hover:border-blue-500 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            title="Kamera çözünürlük ve FPS performans modunu değiştir"
          >
            <Gauge className="w-3.5 h-3.5" />
            {preset.label}
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings({ mirror: !settings.mirror })}
            className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              settings.mirror
                ? 'bg-blue-600/10 border-blue-500/40 text-blue-600 dark:text-blue-400'
                : 'bg-white dark:bg-[#1B2029] border-slate-200 dark:border-[#2B313D] text-slate-600 dark:text-slate-300'
            }`}
          >
            <FlipHorizontal2 className="w-3.5 h-3.5" />
            Ayna
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings({ airCursorEnabled: !settings.airCursorEnabled })}
            className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              settings.airCursorEnabled
                ? 'bg-blue-600/10 border-blue-500/40 text-blue-600 dark:text-blue-400'
                : 'bg-white dark:bg-[#1B2029] border-slate-200 dark:border-[#2B313D] text-slate-600 dark:text-slate-300'
            }`}
          >
            <MousePointer2 className="w-3.5 h-3.5" />
            Hava İmleci
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings({ showSkeleton: !settings.showSkeleton })}
            className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              settings.showSkeleton
                ? 'bg-blue-600/10 border-blue-500/40 text-blue-600 dark:text-blue-400'
                : 'bg-white dark:bg-[#1B2029] border-slate-200 dark:border-[#2B313D] text-slate-600 dark:text-slate-300'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            İskelet
          </button>
        </div>

        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            className="min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Sliders className="w-3.5 h-3.5" />
            Komutları Düzenle
          </button>
        )}
      </div>

      {/* Last Triggered + Quick Gesture Test Strip */}
      <div className="px-4 py-3 border-t border-slate-200 dark:border-[#262B35] space-y-2.5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-slate-500 dark:text-slate-400">Hızlı Hareket Testi ve Atamalar</span>
          {lastTriggeredText && (
            <span className="font-medium text-blue-600 dark:text-blue-400 truncate max-w-[60%]">
              Son: {lastTriggeredText}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {HAND_GESTURES.slice(0, compact ? 6 : 9).map((g) => {
            const actionId = mappings[g.id as HandGestureId];
            const actionDef = getActionDefinition(actionId);
            const isDisabled = actionId === 'none';
            return (
              <button
                key={g.id}
                type="button"
                disabled={isDisabled}
                onClick={() => handleSimulateGesture(g.id as HandGestureId)}
                className={`text-left px-3 py-2 rounded-xl border transition-colors min-h-[48px] cursor-pointer ${
                  isDisabled
                    ? 'opacity-45 cursor-not-allowed bg-slate-50 dark:bg-[#12151B] border-slate-200 dark:border-[#242933]'
                    : 'bg-slate-50 hover:bg-blue-50 dark:bg-[#1B2029] dark:hover:bg-blue-950/30 border-slate-200 dark:border-[#2A303C] hover:border-blue-400 dark:hover:border-blue-500/60'
                }`}
              >
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">{g.label}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {actionId === 'custom_shortcut' ? customShortcutLabel : actionDef.label}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
