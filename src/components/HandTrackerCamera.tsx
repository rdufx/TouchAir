import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  FlipHorizontal2,
  Gauge,
  Hand,
  MousePointer2,
  Pause,
  Play,
  RefreshCw,
  Sliders,
  Sparkles,
  SwitchCamera,
  ZoomIn,
} from 'lucide-react';
import {
  classifyHandLandmarks,
  classifySecondaryHandLandmarks,
  HAND_CONNECTIONS,
  isHandMakingFourFingers,
  isHandMakingRockSign,
  isHandMakingShaka,
  isHandMakingVictory,
  type NormalizedLandmark,
  type SecondaryHandMode,
} from '../lib/handGestures';
import { setAndroidCameraActive, startAndroidBackgroundService } from '../lib/storage';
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
  onPointerStateChange?: (state: 'down' | 'up', x: number, y: number, source: InputSource) => void;
  onVolumeSet?: (level: number, source: InputSource) => void;
  onOpenSettings?: () => void;
}

type TrackerLoadState = 'idle' | 'loading' | 'ready' | 'error';

const PERFORMANCE_PRESETS: Record<
  CameraPerformanceMode,
  { width: number; height: number; fps: number; label: string }
> = {
  fast: { width: 320, height: 240, fps: 30, label: 'Hızlı (320p · 30fps)' },
  balanced: { width: 480, height: 360, fps: 24, label: 'Dengeli (480p)' },
  quality: { width: 640, height: 480, fps: 30, label: 'Yüksek (640p)' },
};

const PERFORMANCE_ORDER: CameraPerformanceMode[] = ['fast', 'balanced', 'quality'];
const ZOOM_SENSITIVITY_STEPS = [0.5, 0.8, 1.0, 1.4, 1.8, 2.5];
const DOUBLE_ROCK_HOLD_MS = 420;
const DOUBLE_ROCK_COOLDOWN_MS = 900;
const DOUBLE_ROCK_POST_WAKE_GUARD_MS = 550;

const GESTURE_LABELS: Record<HandGestureId | 'pointing', string> = {
  open_palm: 'Açık Avuç',
  closed_fist: 'Kapalı Yumruk',
  pinch_click: 'Kıstırma (Sol Tık)',
  victory: 'Zafer İşareti (Taşı / Çiz / Kaydır)',
  thumbs_up: 'Başparmak Yukarı',
  thumbs_down: 'Başparmak Aşağı',
  three_fingers: 'Üç Parmak',
  four_fingers: 'Dört Parmak (2. Çift El Modu · Zoom)',
  rock_sign: 'Rock İşareti (1. Çift El Modu · Ses/Oynat)',
  nah_sign: 'Nah İşareti (İkonik Efekt)',
  pointing: 'İşaret Parmağı (Hava İmleci)',
};

const SECONDARY_MODE_LABELS: Record<SecondaryHandMode, string> = {
  volume_caliper: 'Ses Seviyesi (Baş + İşaret Mesafesi)',
  victory_play_pause: 'Zafer → Oynat / Duraklat',
  none: '2. El Hazır (Ses · Zafer Oynat/Duraklat)',
};

const LOCAL_MODEL_ASSET_URL = '/mediapipe/hand_landmarker.task';
const REMOTE_MODEL_ASSET_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

// Singleton cached HandLandmarker configured for up to 2 hands (Primary + Rock-gated Secondary)
let sharedLandmarkerPromise: Promise<import('@mediapipe/tasks-vision').HandLandmarker> | null = null;
let sharedCpuLandmarkerPromise: Promise<import('@mediapipe/tasks-vision').HandLandmarker> | null = null;
let resolvedModelAssetUrl: string | null = null;

async function resolveVisionFileset() {
  const vision = await import('@mediapipe/tasks-vision');
  let filesetResolver;
  try {
    filesetResolver = await vision.FilesetResolver.forVisionTasks('/mediapipe/wasm');
  } catch {
    filesetResolver = await vision.FilesetResolver.forVisionTasks(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm'
    );
  }
  return { vision, filesetResolver };
}

/**
 * Velocity-adaptive cursor smoothing (lightweight One-Euro inspired filter):
 * - Tiny hand micro-jitter gets strong damping (0.20) for pinpoint button clicks
 * - Fast hand sweeps open up immediately (0.80) for zero sluggish trailing
 */
function smoothAdaptiveCursor(
  prev: { x: number; y: number } | null,
  target: { x: number; y: number },
  minAlpha = 0.20,
  maxAlpha = 0.80
): { x: number; y: number } {
  if (!prev) return { x: target.x, y: target.y };
  const speed = Math.hypot(target.x - prev.x, target.y - prev.y);
  const t = Math.max(0, Math.min(1, (speed - 0.004) / 0.030));
  const alpha = minAlpha + (maxAlpha - minAlpha) * t;
  return {
    x: prev.x + (target.x - prev.x) * alpha,
    y: prev.y + (target.y - prev.y) * alpha,
  };
}

async function createLandmarkerWithFallback(
  vision: typeof import('@mediapipe/tasks-vision'),
  filesetResolver: Awaited<ReturnType<typeof vision.FilesetResolver.forVisionTasks>>,
  delegate: 'GPU' | 'CPU'
): Promise<import('@mediapipe/tasks-vision').HandLandmarker> {
  const baseOpts = {
    runningMode: 'VIDEO' as const,
    numHands: 2,
    minHandDetectionConfidence: 0.55,
    minHandPresenceConfidence: 0.55,
    minTrackingConfidence: 0.5,
  };

  const urls = resolvedModelAssetUrl
    ? [resolvedModelAssetUrl]
    : [LOCAL_MODEL_ASSET_URL, REMOTE_MODEL_ASSET_URL];

  let lastErr: unknown;
  for (const url of urls) {
    try {
      const lm = await vision.HandLandmarker.createFromOptions(filesetResolver, {
        baseOptions: { modelAssetPath: url, delegate },
        ...baseOpts,
      });
      resolvedModelAssetUrl = url;
      return lm;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

async function getSharedHandLandmarker(): Promise<import('@mediapipe/tasks-vision').HandLandmarker> {
  if (sharedLandmarkerPromise) return sharedLandmarkerPromise;

  sharedLandmarkerPromise = (async () => {
    const { vision, filesetResolver } = await resolveVisionFileset();
    try {
      return await createLandmarkerWithFallback(vision, filesetResolver, 'GPU');
    } catch {
      return await createLandmarkerWithFallback(vision, filesetResolver, 'CPU');
    }
  })().catch((err) => {
    sharedLandmarkerPromise = null;
    throw err;
  });

  return sharedLandmarkerPromise;
}

async function getSharedCpuHandLandmarker(): Promise<import('@mediapipe/tasks-vision').HandLandmarker> {
  if (sharedCpuLandmarkerPromise) return sharedCpuLandmarkerPromise;

  sharedCpuLandmarkerPromise = (async () => {
    const { vision, filesetResolver } = await resolveVisionFileset();
    return await createLandmarkerWithFallback(vision, filesetResolver, 'CPU');
  })().catch((err) => {
    sharedCpuLandmarkerPromise = null;
    throw err;
  });

  return sharedCpuLandmarkerPromise;
}

function drawHandSkeleton(
  ctx: CanvasRenderingContext2D,
  lm: NormalizedLandmark[],
  w: number,
  h: number,
  strokeColor: string,
  lineWidth: number,
  tipColor: string
) {
  ctx.beginPath();
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = lineWidth;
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
  ctx.fillStyle = tipColor;
  const tips = [4, 8, 12, 16, 20];
  for (let t = 0; t < tips.length; t++) {
    const pt = lm[tips[t]];
    const x = pt.x * w;
    const y = pt.y * h;
    ctx.moveTo(x + 4, y);
    ctx.arc(x, y, 4, 0, Math.PI * 2);
  }
  ctx.fill();
}

export const HandTrackerCamera = memo(function HandTrackerCamera({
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
  onPointerStateChange,
  onVolumeSet,
  onOpenSettings,
}: HandTrackerCameraProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const bgTimerRef = useRef<number | null>(null);

  const holdStateRef = useRef<{
    gesture: HandGestureId | null;
    startTs: number;
    triggered: boolean;
  }>({ gesture: null, startTs: 0, triggered: false });
  const lastTriggerTsRef = useRef<number>(0);
  const smoothedCursorRef = useRef<{ x: number; y: number } | null>(null);
  const primaryWristRef = useRef<{ x: number; y: number } | null>(null);

  // Clean Click-Only Pinch state machine (NO hold-to-drag; dragging belongs 100% to Victory!)
  const pinchClickRef = useRef<{
    engaged: boolean;
    triggered: boolean;
    confirmFrames: number;
    releaseFrames: number;
    lastClickTs: number;
  }>({
    engaged: false,
    triggered: false,
    confirmFrames: 0,
    releaseFrames: 0,
    lastClickTs: 0,
  });

  // Victory (Index + Middle open) continuous Press-and-Hold / Drag / Draw / Left-Right Swipe state machine
  const drawStateRef = useRef<{
    active: boolean;
    confirmFrames: number;
    releaseFrames: number;
    lostHandSinceTs: number;
    offsetX: number;
    offsetY: number;
    startCursorX: number;
    startCursorY: number;
  }>({
    active: false,
    confirmFrames: 0,
    releaseFrames: 0,
    lostHandSinceTs: 0,
    offsetX: 0,
    offsetY: 0,
    startCursorX: 0.5,
    startCursorY: 0.5,
  });

  // Primary Hand Four-Finger Gate -> Secondary Hand Thumb–Index Distance Zoom state machine
  const fourFingerZoomRef = useRef<{
    active: boolean;
    confirmFrames: number;
    releaseFrames: number;
    smoothedRatio: number | null;
    anchorRatio: number;
    lastZoomTs: number;
    lastDir: 'in' | 'out' | null;
  }>({
    active: false,
    confirmFrames: 0,
    releaseFrames: 0,
    smoothedRatio: null,
    anchorRatio: 0,
    lastZoomTs: 0,
    lastDir: null,
  });

  // Rock-Sign Gated Two-Hand Mode state machine
  const twoHandRef = useRef<{
    active: boolean;
    confirmFrames: number;
    releaseFrames: number;
    secondaryMode: SecondaryHandMode;
    secConfirmFrames: number;
    playPauseLocked: boolean;
    lastPlayPauseTs: number;
    smoothedVolume: number | null;
    lastSentVolume: number;
    lastVolumeSentTs: number;
  }>({
    active: false,
    confirmFrames: 0,
    releaseFrames: 0,
    secondaryMode: 'none',
    secConfirmFrames: 0,
    playPauseLocked: false,
    lastPlayPauseTs: 0,
    smoothedVolume: null,
    lastSentVolume: -1,
    lastVolumeSentTs: 0,
  });

  // Shaka (Thumb + Pinky) Primary Gate -> Secondary Hand 3-Step Auto-Unlock Combo (Rock -> Victory -> Shaka)
  const shakaUnlockRef = useRef<{
    active: boolean;
    confirmFrames: number;
    releaseFrames: number;
    step: 0 | 1 | 2 | 3; // 0=waiting Rock, 1=waiting Victory, 2=waiting Shaka, 3=triggered
    candidatePose: 'rock' | 'victory' | 'shaka' | null;
    candidateFrames: number;
    lastUnlockTs: number;
  }>({
    active: false,
    confirmFrames: 0,
    releaseFrames: 0,
    step: 0,
    candidatePose: null,
    candidateFrames: 0,
    lastUnlockTs: 0,
  });

  // Double-Rock (BOTH hands making Rock Sign simultaneously) Passive/Standby toggle:
  // 1st Double-Rock pauses all camera tracking; while paused ONLY a 2nd Double-Rock wakes it back up.
  const doubleRockRef = useRef<{
    paused: boolean;
    holding: boolean;
    holdStartTs: number;
    releaseFrames: number;
    latched: boolean;
    lastToggleTs: number;
    postWakeGuardUntilTs: number;
  }>({
    paused: false,
    holding: false,
    holdStartTs: 0,
    releaseFrames: 0,
    latched: false,
    lastToggleTs: 0,
    postWakeGuardUntilTs: 0,
  });

  // Deduplication refs to avoid unnecessary React re-renders in the hot video loop
  const uiStateRef = useRef<{
    handDetected: boolean;
    activeGesture: HandGestureId | 'pointing' | null;
    holdBucket: number;
    twoFingerDrawing: boolean;
    fourFingerZoomActive: boolean;
    fourFingerZoomDir: 'in' | 'out' | 'ready' | null;
    twoHandActive: boolean;
    secondaryDetected: boolean;
    secondaryMode: SecondaryHandMode;
    secondaryVolume: number | null;
    cameraPaused: boolean;
    doubleRockHolding: boolean;
    shakaUnlockActive: boolean;
    shakaUnlockStep: 0 | 1 | 2 | 3;
  }>({
    handDetected: false,
    activeGesture: null,
    holdBucket: 0,
    twoFingerDrawing: false,
    fourFingerZoomActive: false,
    fourFingerZoomDir: null,
    twoHandActive: false,
    secondaryDetected: false,
    secondaryMode: 'none',
    secondaryVolume: null,
    cameraPaused: false,
    doubleRockHolding: false,
    shakaUnlockActive: false,
    shakaUnlockStep: 0,
  });

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const mappingsRef = useRef(mappings);
  mappingsRef.current = mappings;
  const onTriggerRef = useRef(onTriggerAction);
  onTriggerRef.current = onTriggerAction;
  const onAirCursorRef = useRef(onAirCursorMove);
  onAirCursorRef.current = onAirCursorMove;
  const onPointerStateRef = useRef(onPointerStateChange);
  onPointerStateRef.current = onPointerStateChange;
  const onVolumeSetRef = useRef(onVolumeSet);
  onVolumeSetRef.current = onVolumeSet;

  const [loadState, setLoadState] = useState<TrackerLoadState>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeGesture, setActiveGesture] = useState<HandGestureId | 'pointing' | null>(null);
  const [holdProgress, setHoldProgress] = useState<number>(0);
  const [twoFingerDrawing, setTwoFingerDrawing] = useState(false);
  const [fourFingerZoomActive, setFourFingerZoomActive] = useState(false);
  const [fourFingerZoomDir, setFourFingerZoomDir] = useState<'in' | 'out' | 'ready' | null>(null);
  const [twoHandActive, setTwoHandActive] = useState(false);
  const [secondaryDetected, setSecondaryDetected] = useState(false);
  const [secondaryMode, setSecondaryMode] = useState<SecondaryHandMode>('none');
  const [secondaryVolume, setSecondaryVolume] = useState<number | null>(null);
  const [cameraPaused, setCameraPaused] = useState(false);
  const [doubleRockHolding, setDoubleRockHolding] = useState(false);
  const [shakaUnlockActive, setShakaUnlockActive] = useState(false);
  const [shakaUnlockStep, setShakaUnlockStep] = useState<0 | 1 | 2 | 3>(0);
  const [lastTriggeredText, setLastTriggeredText] = useState<string | null>(null);
  const [handDetected, setHandDetected] = useState(false);

  const syncUiIfChanged = useCallback(
    (
      detected: boolean,
      gesture: HandGestureId | 'pointing' | null,
      progress: number,
      isTwoFingerDraw = false,
      isTwoHand = false,
      isSecDetected = false,
      secMode: SecondaryHandMode = 'none',
      secVol: number | null = null,
      isFourFingerZoom = false,
      ffZoomDir: 'in' | 'out' | 'ready' | null = null,
      isCameraPaused = false,
      isDoubleRockHolding = false,
      isShakaUnlock = false,
      unlockStep: 0 | 1 | 2 | 3 = 0
    ) => {
      const bucket = Math.round(progress * 20) / 20;
      const volBucket = secVol === null ? null : Math.round(secVol);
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
      if (prev.twoFingerDrawing !== isTwoFingerDraw) {
        prev.twoFingerDrawing = isTwoFingerDraw;
        setTwoFingerDrawing(isTwoFingerDraw);
      }
      if (prev.fourFingerZoomActive !== isFourFingerZoom) {
        prev.fourFingerZoomActive = isFourFingerZoom;
        setFourFingerZoomActive(isFourFingerZoom);
      }
      if (prev.fourFingerZoomDir !== ffZoomDir) {
        prev.fourFingerZoomDir = ffZoomDir;
        setFourFingerZoomDir(ffZoomDir);
      }
      if (prev.twoHandActive !== isTwoHand) {
        prev.twoHandActive = isTwoHand;
        setTwoHandActive(isTwoHand);
      }
      if (prev.secondaryDetected !== isSecDetected) {
        prev.secondaryDetected = isSecDetected;
        setSecondaryDetected(isSecDetected);
      }
      if (prev.secondaryMode !== secMode) {
        prev.secondaryMode = secMode;
        setSecondaryMode(secMode);
      }
      if (prev.secondaryVolume !== volBucket) {
        prev.secondaryVolume = volBucket;
        setSecondaryVolume(volBucket);
      }
      if (prev.cameraPaused !== isCameraPaused) {
        prev.cameraPaused = isCameraPaused;
        setCameraPaused(isCameraPaused);
      }
      if (prev.doubleRockHolding !== isDoubleRockHolding) {
        prev.doubleRockHolding = isDoubleRockHolding;
        setDoubleRockHolding(isDoubleRockHolding);
      }
      if (prev.shakaUnlockActive !== isShakaUnlock) {
        prev.shakaUnlockActive = isShakaUnlock;
        setShakaUnlockActive(isShakaUnlock);
      }
      if (prev.shakaUnlockStep !== unlockStep) {
        prev.shakaUnlockStep = unlockStep;
        setShakaUnlockStep(unlockStep);
      }
    },
    []
  );

  const releaseActiveDrawIfNeeded = useCallback(
    (reportAction = true) => {
      const ds = drawStateRef.current;
      if (!ds.active) return;
      ds.active = false;
      ds.confirmFrames = 0;
      ds.releaseFrames = 0;
      ds.lostHandSinceTs = 0;

      const pos = smoothedCursorRef.current ?? { x: ds.startCursorX, y: ds.startCursorY };
      onPointerStateRef.current?.('up', pos.x, pos.y, source);
      if (reportAction) {
        setLastTriggeredText('Zafer İşareti → Taşı / Çiz');
      }
    },
    [source]
  );

  const resetFourFingerZoomState = useCallback(() => {
    const ffz = fourFingerZoomRef.current;
    ffz.active = false;
    ffz.confirmFrames = 0;
    ffz.releaseFrames = 0;
    ffz.smoothedRatio = null;
    ffz.anchorRatio = 0;
    ffz.lastDir = null;
  }, []);

  const resetTwoHandState = useCallback(() => {
    const th = twoHandRef.current;
    th.active = false;
    th.confirmFrames = 0;
    th.releaseFrames = 0;
    th.secondaryMode = 'none';
    th.secConfirmFrames = 0;
    th.playPauseLocked = false;
    th.smoothedVolume = null;
    th.lastSentVolume = -1;
  }, []);

  const resetShakaUnlockState = useCallback(() => {
    const su = shakaUnlockRef.current;
    su.active = false;
    su.confirmFrames = 0;
    su.releaseFrames = 0;
    su.step = 0;
    su.candidatePose = null;
    su.candidateFrames = 0;
  }, []);

  const resetDoubleRockState = useCallback(() => {
    const dr = doubleRockRef.current;
    dr.paused = false;
    dr.holding = false;
    dr.holdStartTs = 0;
    dr.releaseFrames = 0;
    dr.latched = false;
    dr.lastToggleTs = 0;
    dr.postWakeGuardUntilTs = 0;
  }, []);

  const stopCamera = useCallback(() => {
    releaseActiveDrawIfNeeded(false);
    resetFourFingerZoomState();
    resetTwoHandState();
    resetShakaUnlockState();
    resetDoubleRockState();
    setAndroidCameraActive(false);
    const win = window as unknown as { __asafAirBgTick?: () => void };
    delete win.__asafAirBgTick;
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
    holdStateRef.current = { gesture: null, startTs: 0, triggered: false };
    pinchClickRef.current = {
      engaged: false,
      triggered: false,
      confirmFrames: 0,
      releaseFrames: 0,
      lastClickTs: 0,
    };
    drawStateRef.current.confirmFrames = 0;
    drawStateRef.current.releaseFrames = 0;
    drawStateRef.current.lostHandSinceTs = 0;
    smoothedCursorRef.current = null;
    primaryWristRef.current = null;
    syncUiIfChanged(false, null, 0, false, false, false, 'none', null, false, null, false, false, false, 0);
  }, [
    releaseActiveDrawIfNeeded,
    resetDoubleRockState,
    resetFourFingerZoomState,
    resetShakaUnlockState,
    resetTwoHandState,
    syncUiIfChanged,
  ]);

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
        startAndroidBackgroundService(true);
        setAndroidCameraActive(true);

        const videoTrack = stream.getVideoTracks()[0];
        let imageCapture: { grabFrame: () => Promise<ImageBitmap> } | null = null;
        const ImageCaptureCtor = (
          window as unknown as {
            ImageCapture?: new (track: MediaStreamTrack) => { grabFrame: () => Promise<ImageBitmap> };
          }
        ).ImageCapture;
        if (videoTrack && typeof ImageCaptureCtor === 'function') {
          try {
            imageCapture = new ImageCaptureCtor(videoTrack);
          } catch {
            imageCapture = null;
          }
        }

        let activeLandmarker = landmarker;
        let switchingToCpu = false;
        let lastVideoTime = -1;
        let lastVideoTimeAdvanceTs = performance.now();
        let lastInferenceTs = 0;
        let lastDetectTs = 0;
        let grabInFlight = false;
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
            if (bgTimerRef.current !== null) {
              window.clearTimeout(bgTimerRef.current);
            }
            bgTimerRef.current = window.setTimeout(() => runFrame(false), minFrameIntervalMs);
          } else {
            if (bgTimerRef.current !== null) {
              window.clearTimeout(bgTimerRef.current);
              bgTimerRef.current = null;
            }
            rafRef.current = requestAnimationFrame(() => runFrame(false));
          }
        };

        const detectFrameSafely = (
          frameSource: HTMLVideoElement | ImageBitmap,
          nowMs: number
        ): import('@mediapipe/tasks-vision').HandLandmarkerResult | null => {
          const ts = Math.max(lastDetectTs + 1, Math.round(nowMs));
          lastDetectTs = ts;
          try {
            return activeLandmarker.detectForVideo(frameSource, ts);
          } catch {
            if (!switchingToCpu) {
              switchingToCpu = true;
              getSharedCpuHandLandmarker()
                .then((cpuModel) => {
                  if (!cancelled) {
                    activeLandmarker = cpuModel;
                  }
                })
                .catch(() => {
                  switchingToCpu = false;
                });
            }
            return null;
          }
        };

        const mapCameraPointToScreen = (pt: { x: number; y: number }, mirror: boolean) => {
          const rawX = mirror ? 1 - pt.x : pt.x;
          const rawY = pt.y;
          return {
            x: Math.max(0.01, Math.min(0.99, (rawX - 0.14) / 0.72)),
            y: Math.max(0.01, Math.min(0.99, (rawY - 0.14) / 0.72)),
          };
        };

        const pickPrimaryAndSecondaryHands = (
          hands: NormalizedLandmark[][],
          rockIsTwoHandGate: boolean,
          wasTwoHandActive: boolean,
          fourFingersIsZoomGate: boolean,
          wasFourFingerZoomActive: boolean,
          wasShakaUnlockActive: boolean
        ): { primary: NormalizedLandmark[]; secondary: NormalizedLandmark[] | null } => {
          if (hands.length === 1) {
            primaryWristRef.current = { x: hands[0][0].x, y: hands[0][0].y };
            return { primary: hands[0], secondary: null };
          }

          const h0 = hands[0];
          const h1 = hands[1];

          // Rule A0 (HIGHEST PRIORITY): Shaka Auto-Unlock Gate.
          // Checked BEFORE Rock so when Primary holds Shaka and Secondary forms Rock in Step 1,
          // Secondary NEVER steals Primary role! If BOTH hands form Shaka during Step 3, fall through
          // to Rule B (wrist continuity) so Primary stays locked to Hand A.
          const s0 = isHandMakingShaka(h0, wasShakaUnlockActive);
          const s1 = isHandMakingShaka(h1, wasShakaUnlockActive);
          if (wasShakaUnlockActive) {
            if (s0 && !s1) {
              primaryWristRef.current = { x: h0[0].x, y: h0[0].y };
              return { primary: h0, secondary: h1 };
            }
            if (s1 && !s0) {
              primaryWristRef.current = { x: h1[0].x, y: h1[0].y };
              return { primary: h1, secondary: h0 };
            }
            // Both hands making Shaka (Step 3) or momentary drop -> stay locked via wrist continuity!
            const prevWrist = primaryWristRef.current;
            if (prevWrist) {
              const d0 = Math.hypot(h0[0].x - prevWrist.x, h0[0].y - prevWrist.y);
              const d1 = Math.hypot(h1[0].x - prevWrist.x, h1[0].y - prevWrist.y);
              if (d1 < d0) {
                primaryWristRef.current = { x: h1[0].x, y: h1[0].y };
                return { primary: h1, secondary: h0 };
              }
            }
            primaryWristRef.current = { x: h0[0].x, y: h0[0].y };
            return { primary: h0, secondary: h1 };
          } else if (!wasTwoHandActive && !wasFourFingerZoomActive) {
            if (s0 && !s1) {
              primaryWristRef.current = { x: h0[0].x, y: h0[0].y };
              return { primary: h0, secondary: h1 };
            }
            if (s1 && !s0) {
              primaryWristRef.current = { x: h1[0].x, y: h1[0].y };
              return { primary: h1, secondary: h0 };
            }
          }

          // Rule A1: If Rock-sign gate is enabled and exactly ONE hand is making the Rock sign,
          // that hand is unambiguously the Primary Gate Hand and the other is the Secondary Command Hand!
          if (rockIsTwoHandGate) {
            const r0 = isHandMakingRockSign(h0, wasTwoHandActive);
            const r1 = isHandMakingRockSign(h1, wasTwoHandActive);
            if (r0 && !r1) {
              primaryWristRef.current = { x: h0[0].x, y: h0[0].y };
              return { primary: h0, secondary: h1 };
            }
            if (r1 && !r0) {
              primaryWristRef.current = { x: h1[0].x, y: h1[0].y };
              return { primary: h1, secondary: h0 };
            }
          }

          // Rule A2: If Four-Fingers Zoom gate is enabled and exactly ONE hand is holding 4 Fingers,
          // that hand is unambiguously the Primary Gate Hand and the other drives Thumb-Index Zoom!
          if (fourFingersIsZoomGate) {
            const f0 = isHandMakingFourFingers(h0, wasFourFingerZoomActive);
            const f1 = isHandMakingFourFingers(h1, wasFourFingerZoomActive);
            if (f0 && !f1) {
              primaryWristRef.current = { x: h0[0].x, y: h0[0].y };
              return { primary: h0, secondary: h1 };
            }
            if (f1 && !f0) {
              primaryWristRef.current = { x: h1[0].x, y: h1[0].y };
              return { primary: h1, secondary: h0 };
            }
          }

          // Rule B: Maintain continuity with the previously tracked Primary Hand wrist
          const prevWrist = primaryWristRef.current;
          if (prevWrist) {
            const d0 = Math.hypot(h0[0].x - prevWrist.x, h0[0].y - prevWrist.y);
            const d1 = Math.hypot(h1[0].x - prevWrist.x, h1[0].y - prevWrist.y);
            if (d1 < d0) {
              primaryWristRef.current = { x: h1[0].x, y: h1[0].y };
              return { primary: h1, secondary: h0 };
            }
          }

          primaryWristRef.current = { x: h0[0].x, y: h0[0].y };
          return { primary: h0, secondary: h1 };
        };

        const processDetectionResult = (
          result: import('@mediapipe/tasks-vision').HandLandmarkerResult,
          now: number,
          shouldDrawSkeleton: boolean
        ) => {
          const cfg = settingsRef.current;
          const th = twoHandRef.current;
          const ffz = fourFingerZoomRef.current;
          const su = shakaUnlockRef.current;
          const dr = doubleRockRef.current;
          const pc = pinchClickRef.current;
          const ds = drawStateRef.current;

          if (shouldDrawSkeleton && canvas && ctx) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
          }

          const landmarks = result.landmarks ?? [];

          // =========================================================================
          // DOUBLE-ROCK (🤘🤘 BOTH HANDS) PASSIVE / WAKE TOGGLE (HIGHEST PRIORITY)
          // When passive, ONLY a second Double-Rock wakes the camera back up!
          // =========================================================================
          const bothHandsRock =
            landmarks.length >= 2 &&
            isHandMakingRockSign(landmarks[0], dr.holding) &&
            isHandMakingRockSign(landmarks[1], dr.holding);

          const drawStandbySkeletons = (hands: NormalizedLandmark[][], strokeColor: string, tipColor: string, width = 2) => {
            if (!shouldDrawSkeleton || !canvas || !ctx || hands.length === 0) return;
            const w = canvas.width;
            const h = canvas.height;
            ctx.save();
            if (cfg.mirror) {
              ctx.translate(w, 0);
              ctx.scale(-1, 1);
            }
            for (let i = 0; i < hands.length; i++) {
              drawHandSkeleton(ctx, hands[i], w, h, strokeColor, width, tipColor);
            }
            ctx.restore();
          };

          if (bothHandsRock) {
            // Immediately cancel any active single-hand or two-hand action when both hands form Rock
            releaseActiveDrawIfNeeded(false);
            resetTwoHandState();
            resetFourFingerZoomState();
            resetShakaUnlockState();
            pc.engaged = false;
            pc.triggered = false;
            pc.confirmFrames = 0;
            pc.releaseFrames = 0;
            holdStateRef.current = { gesture: null, startTs: 0, triggered: false };

            dr.releaseFrames = 0;
            if (!dr.holding) {
              dr.holding = true;
              dr.holdStartTs = now;
            }

            const pct = dr.latched ? 1 : Math.min(1, (now - dr.holdStartTs) / DOUBLE_ROCK_HOLD_MS);
            if (!dr.latched && pct >= 1 && now - dr.lastToggleTs >= DOUBLE_ROCK_COOLDOWN_MS) {
              dr.latched = true;
              dr.lastToggleTs = now;
              dr.paused = !dr.paused;
              if (!dr.paused) {
                dr.postWakeGuardUntilTs = now + DOUBLE_ROCK_POST_WAKE_GUARD_MS;
                setLastTriggeredText('Çift El Rock → Kamera Aktif');
              } else {
                setLastTriggeredText('Çift El Rock → Kamera Pasif (Uyku)');
              }
              try {
                navigator.vibrate?.(dr.paused ? [35, 35, 35] : 50);
              } catch {
                // ignore
              }
            }

            // Highlight both hands: emerald when waking up, rose/amber when going passive
            const isWakingVisual = (!dr.latched && dr.paused) || (dr.latched && !dr.paused);
            drawStandbySkeletons(
              landmarks,
              isWakingVisual ? 'rgba(16, 185, 129, 0.95)' : 'rgba(244, 63, 94, 0.95)',
              isWakingVisual ? '#34D399' : '#FB7185',
              2.8
            );

            syncUiIfChanged(true, 'rock_sign', pct, false, false, true, 'none', null, false, null, dr.paused, true);
            return;
          }

          // Update Double-Rock release latch with short drop tolerance
          if (dr.holding || dr.latched) {
            dr.releaseFrames += 1;
            if (dr.releaseFrames >= 4) {
              dr.holding = false;
              dr.latched = false;
              dr.holdStartTs = 0;
              dr.releaseFrames = 0;
            } else if (dr.latched) {
              drawStandbySkeletons(
                landmarks,
                dr.paused ? 'rgba(148, 163, 184, 0.35)' : 'rgba(16, 185, 129, 0.7)',
                dr.paused ? '#94A3B8' : '#34D399',
                2
              );
              syncUiIfChanged(
                landmarks.length > 0,
                null,
                0,
                false,
                false,
                landmarks.length >= 2,
                'none',
                null,
                false,
                null,
                dr.paused,
                false
              );
              return;
            }
          }

          // PASSIVE / STANDBY MODE: Ignore ALL cursor moves, clicks, drags, gestures, and two-hand modes
          // until a second Double-Rock arrives!
          if (dr.paused) {
            drawStandbySkeletons(landmarks, 'rgba(148, 163, 184, 0.35)', '#94A3B8', 1.8);
            syncUiIfChanged(
              landmarks.length > 0,
              null,
              0,
              false,
              false,
              landmarks.length >= 2,
              'none',
              null,
              false,
              null,
              true,
              false
            );
            return;
          }

          // Brief post-wake guard so lowering one hand slightly before the other never triggers 1-hand Rock mode
          if (now < dr.postWakeGuardUntilTs && landmarks.some((h) => isHandMakingRockSign(h, true))) {
            drawStandbySkeletons(landmarks, 'rgba(16, 185, 129, 0.75)', '#34D399', 2);
            syncUiIfChanged(true, null, 0, false, false, landmarks.length >= 2, 'none', null, false, null, false, false);
            return;
          }

          if (landmarks.length > 0) {
            const rockAction = mappingsRef.current.rock_sign;
            const rockIsTwoHandGate = rockAction === 'two_hand_mode';
            const fourFingersAction = mappingsRef.current.four_fingers;
            const fourFingersIsZoomGate = fourFingersAction === 'two_hand_zoom_mode';

            const { primary: lm, secondary: secondaryLm } = pickPrimaryAndSecondaryHands(
              landmarks,
              rockIsTwoHandGate,
              th.active,
              fourFingersIsZoomGate,
              ffz.active,
              su.active
            );

            ds.lostHandSinceTs = 0;

            const pinchAction = mappingsRef.current.pinch_click;
            const pinchIsLeftClick = pinchAction === 'left_click';
            const victoryAction = mappingsRef.current.victory;
            const twoFingerIsDrawMode = victoryAction === 'draw_mode' || victoryAction === 'drag_lock';

            const classified = classifyHandLandmarks(lm, pc.engaged, ds.active, th.active, ffz.active, su.active);

            // Evaluate Primary Hand Gate 1: Rock Sign (Two-Hand Volume & Play/Pause)
            if (rockIsTwoHandGate && !su.active) {
              if (classified.isRockSign) {
                th.releaseFrames = 0;
                if (!th.active) {
                  th.confirmFrames += 1;
                  if (th.confirmFrames >= 2) {
                    th.active = true;
                    resetFourFingerZoomState();
                    resetShakaUnlockState();
                    releaseActiveDrawIfNeeded(false);
                    pc.engaged = false;
                    pc.triggered = false;
                    pc.confirmFrames = 0;
                    pc.releaseFrames = 0;
                    holdStateRef.current = { gesture: null, startTs: 0, triggered: false };
                  }
                }
              } else if (th.active) {
                th.releaseFrames += 1;
                if (th.releaseFrames >= 4) {
                  resetTwoHandState();
                }
              } else {
                th.confirmFrames = 0;
              }
            } else if (th.active) {
              resetTwoHandState();
            }

            // Evaluate Primary Hand Gate 2: Four Fingers (Two-Hand 2nd-Hand Thumb-Index Zoom)
            if (fourFingersIsZoomGate && !th.active && !su.active) {
              if (classified.isFourFingers) {
                ffz.releaseFrames = 0;
                if (!ffz.active) {
                  ffz.confirmFrames += 1;
                  if (ffz.confirmFrames >= 2) {
                    ffz.active = true;
                    ffz.smoothedRatio = null;
                    ffz.anchorRatio = 0;
                    ffz.lastDir = null;
                    resetShakaUnlockState();
                    releaseActiveDrawIfNeeded(false);
                    pc.engaged = false;
                    pc.triggered = false;
                    pc.confirmFrames = 0;
                    pc.releaseFrames = 0;
                    holdStateRef.current = { gesture: null, startTs: 0, triggered: false };
                  }
                }
              } else if (ffz.active) {
                ffz.releaseFrames += 1;
                if (ffz.releaseFrames >= 4) {
                  resetFourFingerZoomState();
                }
              } else {
                ffz.confirmFrames = 0;
              }
            } else if (ffz.active) {
              resetFourFingerZoomState();
            }

            // Evaluate Primary Hand Gate 3: Shaka (Thumb + Pinky) -> Auto-Unlock Combo (2nd Hand: Rock -> Victory -> Shaka)
            if (!th.active && !ffz.active) {
              if (classified.isShaka) {
                su.releaseFrames = 0;
                if (!su.active) {
                  su.confirmFrames += 1;
                  if (su.confirmFrames >= 2) {
                    su.active = true;
                    su.step = 0;
                    su.candidatePose = null;
                    su.candidateFrames = 0;
                    releaseActiveDrawIfNeeded(false);
                    pc.engaged = false;
                    pc.triggered = false;
                    pc.confirmFrames = 0;
                    pc.releaseFrames = 0;
                    holdStateRef.current = { gesture: null, startTs: 0, triggered: false };
                  }
                }
              } else if (su.active) {
                su.releaseFrames += 1;
                const maxDropFrames = su.step > 0 ? 14 : 8;
                if (su.releaseFrames >= maxDropFrames) {
                  resetShakaUnlockState();
                }
              } else {
                su.confirmFrames = 0;
              }
            } else if (su.active) {
              resetShakaUnlockState();
            }

            // Classify Secondary Hand when either Rock Mode or 4-Finger Zoom Mode is active
            const anyTwoHandGateActive = th.active || ffz.active || su.active;
            const secClassified =
              (th.active || ffz.active) && secondaryLm
                ? classifySecondaryHandLandmarks(
                    secondaryLm,
                    ffz.active || th.secondaryMode === 'volume_caliper'
                  )
                : null;

            // Classify Secondary Hand pose for Shaka Auto-Unlock sequence
            let shakaSecPose: 'rock' | 'victory' | 'shaka' | null = null;
            if (su.active && secondaryLm) {
              if (isHandMakingRockSign(secondaryLm, su.candidatePose === 'rock')) {
                shakaSecPose = 'rock';
              } else if (isHandMakingVictory(secondaryLm, su.candidatePose === 'victory')) {
                shakaSecPose = 'victory';
              } else if (isHandMakingShaka(secondaryLm, su.candidatePose === 'shaka')) {
                shakaSecPose = 'shaka';
              }
            }

            // Batched skeleton rendering (skipped while in background to save battery)
            if (shouldDrawSkeleton && canvas && ctx) {
              const w = canvas.width;
              const h = canvas.height;
              ctx.save();
              if (cfg.mirror) {
                ctx.translate(w, 0);
                ctx.scale(-1, 1);
              }

              // Primary hand skeleton
              const primaryStroke = th.active
                ? 'rgba(168, 85, 247, 0.95)' // violet when Rock gate active
                : ffz.active
                  ? 'rgba(6, 182, 212, 0.95)' // cyan when 4-Finger Zoom gate active
                  : su.active
                    ? 'rgba(245, 158, 11, 0.95)' // amber/gold when Shaka Unlock gate active
                    : classified.isNahSign
                      ? 'rgba(244, 63, 94, 0.96)' // crimson when Nah sign is held
                      : ds.active
                        ? 'rgba(16, 185, 129, 0.95)' // emerald when Victory dragging/drawing
                        : pc.engaged
                          ? 'rgba(245, 158, 11, 0.92)' // amber when pinching click
                          : 'rgba(59, 130, 246, 0.85)'; // blue default
              drawHandSkeleton(
                ctx,
                lm,
                w,
                h,
                primaryStroke,
                anyTwoHandGateActive || ds.active ? 2.6 : 2,
                '#F59E0B'
              );

              // Primary hand single-hand overlays (Pinch click or pure Victory drag/draw)
              if (!anyTwoHandGateActive) {
                if (classified.isPinching || pc.engaged) {
                  const px = classified.pinchPoint.x * w;
                  const py = classified.pinchPoint.y * h;
                  ctx.beginPath();
                  ctx.strokeStyle = '#F59E0B';
                  ctx.fillStyle = 'rgba(245, 158, 11, 0.32)';
                  ctx.lineWidth = 3;
                  ctx.arc(px, py, 12, 0, Math.PI * 2);
                  ctx.fill();
                  ctx.stroke();
                } else if (twoFingerIsDrawMode && (classified.isTwoFingerDraw || ds.active)) {
                  const dx = classified.twoFingerPoint.x * w;
                  const dy = classified.twoFingerPoint.y * h;
                  ctx.beginPath();
                  ctx.strokeStyle = '#10B981';
                  ctx.fillStyle = 'rgba(6, 95, 70, 0.45)';
                  ctx.lineWidth = 3;
                  ctx.arc(dx, dy, 15, 0, Math.PI * 2);
                  ctx.fill();
                  ctx.stroke();
                }
              }

              // Secondary hand skeleton for Shaka Unlock sequence
              if (su.active && secondaryLm) {
                const secMatched =
                  (su.step === 0 && shakaSecPose === 'rock') ||
                  (su.step === 1 && shakaSecPose === 'victory') ||
                  (su.step === 2 && shakaSecPose === 'shaka') ||
                  su.step === 3;
                drawHandSkeleton(
                  ctx,
                  secondaryLm,
                  w,
                  h,
                  secMatched ? 'rgba(16, 185, 129, 0.95)' : 'rgba(245, 158, 11, 0.85)',
                  2.6,
                  secMatched ? '#34D399' : '#FBBF24'
                );
              }

              // Secondary hand skeleton + live Thumb-Index caliper bar for Volume (Rock) or Zoom (4 Fingers)
              if ((th.active || ffz.active) && secondaryLm && secClassified) {
                const showCaliper = ffz.active || secClassified.mode === 'volume_caliper';
                const secStroke = ffz.active
                  ? 'rgba(34, 211, 238, 0.95)'
                  : secClassified.mode === 'volume_caliper'
                    ? 'rgba(6, 182, 212, 0.95)'
                    : secClassified.mode === 'victory_play_pause'
                      ? 'rgba(16, 185, 129, 0.95)'
                      : 'rgba(148, 163, 184, 0.75)';
                drawHandSkeleton(ctx, secondaryLm, w, h, secStroke, 2.5, '#22D3EE');

                if (showCaliper) {
                  const tx = secClassified.thumbTip.x * w;
                  const ty = secClassified.thumbTip.y * h;
                  const ix = secClassified.indexTip.x * w;
                  const iy = secClassified.indexTip.y * h;
                  ctx.beginPath();
                  ctx.strokeStyle = '#22D3EE';
                  ctx.lineWidth = 3.5;
                  ctx.moveTo(tx, ty);
                  ctx.lineTo(ix, iy);
                  ctx.stroke();

                  ctx.beginPath();
                  ctx.fillStyle = '#06B6D4';
                  ctx.arc(tx, ty, 6.5, 0, Math.PI * 2);
                  ctx.arc(ix, iy, 6.5, 0, Math.PI * 2);
                  ctx.fill();
                }
              }

              ctx.restore();
            }

            // =========================================================================
            // TWO-HAND MODE 3: SHAKA AUTO-UNLOCK COMBO (Primary Hand 🤙 Baş+Serçe)
            // Secondary Hand sequential combo: Step 1 Rock -> Step 2 Victory -> Step 3 Shaka
            // =========================================================================
            if (su.active) {
              if (secondaryLm && shakaSecPose) {
                if (su.candidatePose === shakaSecPose) {
                  su.candidateFrames += 1;
                } else {
                  su.candidatePose = shakaSecPose;
                  su.candidateFrames = 1;
                }

                if (su.candidateFrames >= 2) {
                  if (su.step === 0 && shakaSecPose === 'rock') {
                    su.step = 1;
                    try {
                      navigator.vibrate?.(25);
                    } catch {
                      // ignore
                    }
                  } else if (su.step === 1 && shakaSecPose === 'victory') {
                    su.step = 2;
                    try {
                      navigator.vibrate?.(25);
                    } catch {
                      // ignore
                    }
                  } else if (
                    su.step === 2 &&
                    shakaSecPose === 'shaka' &&
                    now - su.lastUnlockTs >= 2500
                  ) {
                    su.step = 3;
                    su.lastUnlockTs = now;
                    try {
                      navigator.vibrate?.([40, 40, 70]);
                    } catch {
                      // ignore
                    }
                    setLastTriggeredText('Kilit Açma Dizisi → Tablet Şifresi Giriliyor');
                    onTriggerRef.current(
                      'unlock_tablet',
                      source,
                      'Kilit Açma Dizisi (Baş+Serçe → Rock · Zafer · Baş+Serçe)'
                    );
                  }
                }
              } else {
                su.candidatePose = null;
                su.candidateFrames = 0;
              }

              const stepPct = su.step === 0 ? 0.12 : su.step === 1 ? 0.38 : su.step === 2 ? 0.72 : 1;
              syncUiIfChanged(
                true,
                null,
                stepPct,
                false,
                false,
                Boolean(secondaryLm),
                'none',
                null,
                false,
                null,
                false,
                false,
                true,
                su.step
              );
              return;
            }

            // =========================================================================
            // TWO-HAND MODE 1: ROCK SIGN (Primary Hand 🤘)
            // Secondary Hand: Thumb+Index distance = Volume, Victory = Play/Pause
            // =========================================================================
            if (th.active) {
              if (secClassified) {
                const mode = secClassified.mode;
                if (mode !== th.secondaryMode) {
                  th.secondaryMode = mode;
                  th.secConfirmFrames = 1;
                  if (mode !== 'victory_play_pause') {
                    th.playPauseLocked = false;
                  }
                } else {
                  th.secConfirmFrames += 1;
                }

                if (mode === 'volume_caliper') {
                  th.smoothedVolume =
                    th.smoothedVolume === null
                      ? secClassified.volumePercent
                      : th.smoothedVolume + (secClassified.volumePercent - th.smoothedVolume) * 0.36;
                  const roundedVol = Math.max(0, Math.min(100, Math.round(th.smoothedVolume)));
                  const significantDelta =
                    th.lastSentVolume < 0 ||
                    Math.abs(roundedVol - th.lastSentVolume) >= 4 ||
                    (roundedVol === 0 && th.lastSentVolume !== 0) ||
                    (roundedVol === 100 && th.lastSentVolume !== 100);

                  if (significantDelta && now - th.lastVolumeSentTs >= 85) {
                    th.lastSentVolume = roundedVol;
                    th.lastVolumeSentTs = now;
                    onVolumeSetRef.current?.(roundedVol, source);
                    setLastTriggeredText(`2. El Ses → %${roundedVol}`);
                  }
                  syncUiIfChanged(true, 'rock_sign', roundedVol / 100, false, true, true, mode, roundedVol, false, null);
                } else if (mode === 'victory_play_pause') {
                  const pct = Math.min(1, th.secConfirmFrames / 3);
                  if (th.secConfirmFrames >= 3 && !th.playPauseLocked && now - th.lastPlayPauseTs >= 900) {
                    th.playPauseLocked = true;
                    th.lastPlayPauseTs = now;
                    setLastTriggeredText('2. El Zafer → Oynat / Duraklat');
                    onTriggerRef.current('media_play_pause', source, '2. El · Zafer (Oynat/Duraklat)');
                  }
                  syncUiIfChanged(true, 'rock_sign', pct, false, true, true, mode, th.smoothedVolume, false, null);
                } else {
                  syncUiIfChanged(true, 'rock_sign', 1, false, true, true, 'none', th.smoothedVolume, false, null);
                }
              } else {
                th.secondaryMode = 'none';
                th.secConfirmFrames = 0;
                th.playPauseLocked = false;
                syncUiIfChanged(true, 'rock_sign', 1, false, true, false, 'none', null, false, null);
              }
              return;
            }

            // =========================================================================
            // TWO-HAND MODE 2: FOUR FINGERS (Primary Hand 4 Parmak)
            // Secondary Hand: Thumb Tip <-> Index Tip distance drives Zoom (+) / (-)
            // =========================================================================
            if (ffz.active) {
              if (secClassified) {
                const rawRatio = secClassified.thumbIndexRatio;
                if (ffz.smoothedRatio === null) {
                  ffz.smoothedRatio = rawRatio;
                  ffz.anchorRatio = rawRatio;
                } else {
                  ffz.smoothedRatio = ffz.smoothedRatio + (rawRatio - ffz.smoothedRatio) * 0.4;
                }

                const sens = Math.max(0.4, Math.min(2.5, cfg.zoomSensitivity ?? 1.0));
                const stepThreshold = Math.max(0.055, Math.min(0.28, 0.14 / sens));
                const minIntervalMs = Math.round(Math.max(175, Math.min(420, 275 / Math.sqrt(sens))));
                const delta = ffz.smoothedRatio - ffz.anchorRatio;

                if (delta >= stepThreshold && now - ffz.lastZoomTs >= minIntervalMs) {
                  ffz.lastZoomTs = now;
                  ffz.anchorRatio = ffz.smoothedRatio;
                  ffz.lastDir = 'in';
                  onTriggerRef.current('zoom_in', source, '2. El · 4 Parmak Zoom (+)');
                  setLastTriggeredText('2. El Zoom → Yakınlaştır (+)');
                } else if (delta <= -stepThreshold && now - ffz.lastZoomTs >= minIntervalMs) {
                  ffz.lastZoomTs = now;
                  ffz.anchorRatio = ffz.smoothedRatio;
                  ffz.lastDir = 'out';
                  onTriggerRef.current('zoom_out', source, '2. El · 4 Parmak Zoom (-)');
                  setLastTriggeredText('2. El Zoom → Uzaklaştır (-)');
                }

                const zoomMeter = Math.max(0.08, Math.min(1, (ffz.smoothedRatio - 0.18) / 1.05));
                syncUiIfChanged(
                  true,
                  'four_fingers',
                  zoomMeter,
                  false,
                  false,
                  true,
                  'none',
                  null,
                  true,
                  ffz.lastDir ?? 'ready'
                );
              } else {
                ffz.smoothedRatio = null;
                ffz.anchorRatio = 0;
                ffz.lastDir = null;
                syncUiIfChanged(true, 'four_fingers', 1, false, false, false, 'none', null, true, 'ready');
              }
              return;
            }

            // =========================================================================
            // SINGLE-HAND MODE (Primary Hand Only — active when neither Rock nor 4-Fingers is held)
            // =========================================================================

            // 1. PURE VICTORY (Index + Middle open) -> Drag, Move, Draw, and Left/Right Swipe ONLY
            if (twoFingerIsDrawMode && !pc.engaged && (classified.isTwoFingerDraw || ds.active)) {
              holdStateRef.current = { gesture: null, startTs: 0, triggered: false };
              pc.confirmFrames = 0;
              pc.releaseFrames = 0;

              const mappedDraw = mapCameraPointToScreen(classified.twoFingerPoint, cfg.mirror);

              if (classified.isTwoFingerDraw) {
                ds.releaseFrames = 0;

                if (!ds.active) {
                  ds.confirmFrames += 1;
                  if (ds.confirmFrames >= 2) {
                    const anchor = smoothedCursorRef.current ?? mappedDraw;
                    ds.active = true;
                    ds.startCursorX = anchor.x;
                    ds.startCursorY = anchor.y;
                    ds.offsetX = anchor.x - mappedDraw.x;
                    ds.offsetY = anchor.y - mappedDraw.y;
                    smoothedCursorRef.current = { x: anchor.x, y: anchor.y };
                    onPointerStateRef.current?.('down', anchor.x, anchor.y, source);
                    syncUiIfChanged(true, 'victory', 1, true, false, false, 'none', null, false, null);
                  } else {
                    syncUiIfChanged(true, 'victory', 0.45, false, false, false, 'none', null, false, null);
                  }
                } else {
                  const targetX = Math.max(0.01, Math.min(0.99, mappedDraw.x + ds.offsetX));
                  const targetY = Math.max(0.01, Math.min(0.99, mappedDraw.y + ds.offsetY));
                  const nextPos = smoothAdaptiveCursor(smoothedCursorRef.current, { x: targetX, y: targetY }, 0.34, 0.86);
                  smoothedCursorRef.current = nextPos;
                  onAirCursorRef.current?.(nextPos.x, nextPos.y, source);
                  syncUiIfChanged(true, 'victory', 1, true, false, false, 'none', null, false, null);
                }
              } else if (ds.active) {
                ds.releaseFrames += 1;
                if (ds.releaseFrames >= 6) {
                  releaseActiveDrawIfNeeded(true);
                  syncUiIfChanged(true, null, 0, false, false, false, 'none', null, false, null);
                } else {
                  const targetX = Math.max(0.01, Math.min(0.99, mappedDraw.x + ds.offsetX));
                  const targetY = Math.max(0.01, Math.min(0.99, mappedDraw.y + ds.offsetY));
                  const nextPos = smoothAdaptiveCursor(smoothedCursorRef.current, { x: targetX, y: targetY }, 0.30, 0.80);
                  smoothedCursorRef.current = nextPos;
                  onAirCursorRef.current?.(nextPos.x, nextPos.y, source);
                  syncUiIfChanged(true, 'victory', 1, true, false, false, 'none', null, false, null);
                }
              }
              return;
            } else {
              ds.confirmFrames = 0;
              ds.releaseFrames = 0;
              if (ds.active) {
                releaseActiveDrawIfNeeded(true);
              }
            }

            // 2. PINCH CLICK -> Pure single Left Click ONLY (long-hold drag removed!)
            if (pinchIsLeftClick && (classified.isPinching || pc.engaged)) {
              holdStateRef.current = { gesture: null, startTs: 0, triggered: false };

              if (classified.isPinching) {
                pc.releaseFrames = 0;
                pc.confirmFrames += 1;
                if (pc.confirmFrames >= 2) {
                  pc.engaged = true;
                  if (!pc.triggered && now - pc.lastClickTs >= 280) {
                    pc.triggered = true;
                    pc.lastClickTs = now;
                    const mappedPinch = mapCameraPointToScreen(classified.pinchPoint, cfg.mirror);
                    const clickPos = smoothedCursorRef.current ?? mappedPinch;
                    onAirCursorRef.current?.(clickPos.x, clickPos.y, source);
                    onTriggerRef.current('left_click', source, 'Kıstırma (Sol Tık)');
                    setLastTriggeredText('Kıstırma → Sol Tık');
                  }
                }
                syncUiIfChanged(true, 'pinch_click', pc.triggered ? 1 : 0.5, false, false, false, 'none', null, false, null);
              } else {
                pc.releaseFrames += 1;
                if (pc.releaseFrames >= 2) {
                  pc.engaged = false;
                  pc.triggered = false;
                  pc.confirmFrames = 0;
                  pc.releaseFrames = 0;
                  syncUiIfChanged(true, null, 0, false, false, false, 'none', null, false, null);
                }
              }
              return;
            } else {
              pc.engaged = false;
              pc.triggered = false;
              pc.confirmFrames = 0;
              pc.releaseFrames = 0;
            }

            // 3. Air cursor mode when pointing with index finger (velocity-adaptive anti-jitter filter)
            if (classified.isPointing && cfg.airCursorEnabled) {
              const mapped = mapCameraPointToScreen(classified.indexTip, cfg.mirror);
              const nextPos = smoothAdaptiveCursor(smoothedCursorRef.current, mapped, 0.20, 0.80);
              smoothedCursorRef.current = nextPos;

              onAirCursorRef.current?.(nextPos.x, nextPos.y, source);
              holdStateRef.current = { gesture: null, startTs: 0, triggered: false };
              syncUiIfChanged(true, 'pointing', 0, false, false, false, 'none', null, false, null);
            } else if (
              classified.gesture &&
              classified.gesture !== 'pointing' &&
              !(classified.gesture === 'rock_sign' && rockIsTwoHandGate) &&
              !(classified.gesture === 'four_fingers' && fourFingersIsZoomGate) &&
              classified.confidence >= cfg.confidenceThreshold
            ) {
              const detectedId = classified.gesture;
              const mappedAction = mappingsRef.current[detectedId];

              if (
                mappedAction &&
                mappedAction !== 'none' &&
                mappedAction !== 'two_hand_mode' &&
                mappedAction !== 'two_hand_zoom_mode'
              ) {
                if (holdStateRef.current.gesture !== detectedId) {
                  holdStateRef.current = { gesture: detectedId, startTs: now, triggered: false };
                  syncUiIfChanged(true, detectedId, 0, false, false, false, 'none', null, false, null);
                } else if (!holdStateRef.current.triggered) {
                  const elapsed = now - holdStateRef.current.startTs;
                  const pct = Math.min(1, elapsed / cfg.holdDurationMs);
                  syncUiIfChanged(true, detectedId, pct, false, false, false, 'none', null, false, null);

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
                syncUiIfChanged(true, detectedId, 0, false, false, false, 'none', null, false, null);
              }
            } else {
              holdStateRef.current = { gesture: null, startTs: 0, triggered: false };
              syncUiIfChanged(true, null, 0, false, false, false, 'none', null, false, null);
            }
          } else {
            // No hand visible in frame
            pc.engaged = false;
            pc.triggered = false;
            pc.confirmFrames = 0;
            pc.releaseFrames = 0;
            ds.confirmFrames = 0;

            if (th.active) {
              th.releaseFrames += 1;
              if (th.releaseFrames >= 5) {
                resetTwoHandState();
              }
            } else {
              th.confirmFrames = 0;
            }

            if (ffz.active) {
              ffz.releaseFrames += 1;
              if (ffz.releaseFrames >= 5) {
                resetFourFingerZoomState();
              }
            } else {
              ffz.confirmFrames = 0;
            }

            if (su.active) {
              su.releaseFrames += 1;
              if (su.releaseFrames >= 6) {
                resetShakaUnlockState();
              }
            } else {
              su.confirmFrames = 0;
            }

            if (ds.active) {
              if (ds.lostHandSinceTs === 0) {
                ds.lostHandSinceTs = now;
              } else if (now - ds.lostHandSinceTs > 480) {
                releaseActiveDrawIfNeeded(true);
              }
            }
            holdStateRef.current = { gesture: null, startTs: 0, triggered: false };
            const stillDrawing = ds.active;
            syncUiIfChanged(
              false,
              stillDrawing ? 'victory' : null,
              stillDrawing ? 1 : 0,
              stillDrawing,
              false,
              false,
              'none',
              null,
              false,
              null
            );
          }
        };

        const runFrame = (fromNativeBgTick: boolean) => {
          if (cancelled) return;
          const v = videoRef.current;
          const now = performance.now();
          // Drop to 8 FPS power-saving scan rate while in Double-Rock Passive/Standby Mode
          const effectiveIntervalMs = doubleRockRef.current.paused ? 125 : minFrameIntervalMs;

          if (!fromNativeBgTick && now - lastInferenceTs < effectiveIntervalMs) {
            scheduleNext();
            return;
          }
          if (fromNativeBgTick && now - lastInferenceTs < Math.max(26, effectiveIntervalMs - 5)) {
            return;
          }

          if (v && v.paused && v.srcObject) {
            v.play().catch(() => {});
          }

          const videoAdvancing = Boolean(v && v.readyState >= 2 && v.currentTime !== lastVideoTime);
          if (videoAdvancing && v) {
            lastInferenceTs = now;
            lastVideoTime = v.currentTime;
            lastVideoTimeAdvanceTs = now;

            const cfg = settingsRef.current;
            const shouldDrawSkeleton = Boolean(cfg.showSkeleton && !document.hidden && !fromNativeBgTick && canvas && ctx);
            if (shouldDrawSkeleton && canvas && (canvas.width !== v.videoWidth || canvas.height !== v.videoHeight)) {
              canvas.width = v.videoWidth || preset.width;
              canvas.height = v.videoHeight || preset.height;
            }

            const result = detectFrameSafely(v, now);
            if (result) {
              processDetectionResult(result, now, shouldDrawSkeleton);
            }
            if (!fromNativeBgTick) {
              scheduleNext();
            }
            return;
          }

          if (
            (fromNativeBgTick || document.hidden) &&
            imageCapture &&
            !grabInFlight &&
            now - lastVideoTimeAdvanceTs >= 110
          ) {
            grabInFlight = true;
            lastInferenceTs = now;
            imageCapture
              .grabFrame()
              .then((bitmap) => {
                grabInFlight = false;
                if (cancelled) {
                  bitmap.close();
                  return;
                }
                const grabNow = performance.now();
                const result = detectFrameSafely(bitmap, grabNow);
                bitmap.close();
                if (result) {
                  processDetectionResult(result, grabNow, false);
                }
              })
              .catch(() => {
                grabInFlight = false;
              });
          }

          if (!fromNativeBgTick) {
            scheduleNext();
          }
        };

        const win = window as unknown as { __asafAirBgTick?: () => void };
        win.__asafAirBgTick = () => runFrame(true);

        const handleVisibilityChange = () => {
          if (cancelled) return;
          if (videoRef.current && videoRef.current.paused && videoRef.current.srcObject) {
            videoRef.current.play().catch(() => {});
          }
          scheduleNext();
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);
        scheduleNext();
        return () => {
          document.removeEventListener('visibilitychange', handleVisibilityChange);
          delete win.__asafAirBgTick;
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
    releaseActiveDrawIfNeeded,
    resetDoubleRockState,
    resetFourFingerZoomState,
    resetShakaUnlockState,
    resetTwoHandState,
    stopCamera,
    syncUiIfChanged,
    source,
    customShortcutLabel,
  ]);

  const zoomSensitivity = Math.max(0.4, Math.min(2.5, settings.zoomSensitivity ?? 1.0));

  const handleToggleCameraPaused = () => {
    const dr = doubleRockRef.current;
    const nextPaused = !dr.paused;
    dr.paused = nextPaused;
    dr.holding = false;
    dr.latched = false;
    dr.holdStartTs = 0;
    dr.releaseFrames = 0;
    dr.lastToggleTs = performance.now();
    if (nextPaused) {
      releaseActiveDrawIfNeeded(false);
      resetTwoHandState();
      resetFourFingerZoomState();
      resetShakaUnlockState();
      holdStateRef.current = { gesture: null, startTs: 0, triggered: false };
      setLastTriggeredText('Kamera Pasif (Uyku Modu)');
    } else {
      setLastTriggeredText('Kamera Aktif');
    }
    syncUiIfChanged(false, null, 0, false, false, false, 'none', null, false, null, nextPaused, false, false, 0);
  };

  const handleCyclePerformance = () => {
    const idx = PERFORMANCE_ORDER.indexOf(perfMode);
    const next = PERFORMANCE_ORDER[(idx + 1) % PERFORMANCE_ORDER.length];
    onUpdateSettings({ performanceMode: next });
  };

  const handleCycleZoomSensitivity = () => {
    const next =
      ZOOM_SENSITIVITY_STEPS.find((step) => step > zoomSensitivity + 0.05) ?? ZOOM_SENSITIVITY_STEPS[0];
    onUpdateSettings({ zoomSensitivity: next });
  };

  const handleSimulateGesture = (gestureId: HandGestureId) => {
    const action = mappings[gestureId];
    if (!action || action === 'none' || action === 'two_hand_mode' || action === 'two_hand_zoom_mode') return;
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
            <p className="text-sm font-medium text-slate-100">Çift El Destekli Kamera Takibi Hazır</p>
            <p className="text-xs text-slate-400 mt-1 max-w-xs">
              Ana elde Kıstırma = Tık, Zafer = Taşı/Çiz. 4 Parmak + 2. El Baş-İşaret = Zoom. Rock + 2. El = Ses ve Oynat/Duraklat.
            </p>
          </div>
        )}

        {settings.enabled && loadState === 'loading' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-black/70">
            <RefreshCw className="w-6 h-6 text-blue-400 animate-spin mb-3" />
            <p className="text-sm font-medium text-white">Çift el takip modeli ve kamera hazırlanıyor...</p>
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

        {/* Standby / Passive Mode Dimming Veil */}
        {settings.enabled && loadState === 'ready' && cameraPaused && (
          <div className="absolute inset-0 bg-slate-950/55 flex flex-col items-center justify-center p-6 text-center pointer-events-none">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-400/40 flex items-center justify-center mb-2.5">
              <Pause className="w-5 h-5 text-rose-300" />
            </div>
            <p className="text-sm font-semibold text-white">Kamera Pasif (Uyku Modu)</p>
            <p className="text-xs text-slate-300 mt-1 max-w-xs">
              Diğer tüm komutlar kilitli. Tekrar aktifleştirmek için iki elinizle aynı anda Rock yapın.
            </p>
          </div>
        )}

        {/* Active Live HUD overlay (measured contrast scrim) */}
        {settings.enabled && loadState === 'ready' && (
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/88 via-black/50 to-transparent p-3.5 flex items-end justify-between gap-3 pointer-events-none">
            <div className="min-w-0">
              <div className="text-[11px] text-slate-300 flex items-center gap-2">
                <span>
                  {doubleRockHolding
                    ? cameraPaused
                      ? 'Çift El Rock — Uyandırılıyor...'
                      : 'Çift El Rock — Pasife Alınıyor...'
                    : cameraPaused
                      ? 'Pasif Mod (Sadece Çift El Rock)'
                      : shakaUnlockActive
                        ? secondaryDetected
                          ? `Kilit Açma Modu · Adım ${Math.min(3, shakaUnlockStep + 1)}/3`
                          : 'Kilit Açma Modu · Baş+Serçe (2. El Bekleniyor)'
                        : twoHandActive
                          ? secondaryDetected
                            ? '1. Çift El Modu · Rock (2 El Aktif)'
                            : '1. Çift El Modu · Rock (2. El Bekleniyor)'
                          : fourFingerZoomActive
                            ? secondaryDetected
                              ? '2. Çift El Modu · Zoom (2 El Aktif)'
                              : '2. Çift El Modu · Zoom (2. El Bekleniyor)'
                            : handDetected
                              ? 'Ana El Algılandı'
                              : 'El Bekleniyor'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{settings.facingMode === 'user' ? 'Ön Kamera' : 'Arka Kamera'}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{preset.fps} FPS</span>
              </div>
              <div className="text-sm font-semibold text-white truncate mt-0.5">
                {doubleRockHolding
                  ? cameraPaused
                    ? 'Kamera Aktifleştiriliyor (Çift El Rock)'
                    : 'Kamera Pasife Alınıyor (Çift El Rock)'
                  : cameraPaused
                    ? 'Kamera Pasif — 2. Çift El Rock Bekleniyor'
                    : shakaUnlockActive
                      ? shakaUnlockStep === 3
                        ? 'Kilit Açma Tetiklendi — Tablet Şifresi Giriliyor'
                        : shakaUnlockStep === 2
                          ? 'Adım 3/3: 2. Elde Başparmak + Serçe Yapın'
                          : shakaUnlockStep === 1
                            ? 'Adım 2/3: 2. Elde Zafer İşareti Yapın'
                            : 'Adım 1/3: 2. Elde Rock İşareti Yapın'
                      : twoHandActive
                        ? secondaryDetected
                          ? secondaryMode === 'volume_caliper' && secondaryVolume !== null
                            ? `2. El Ses Seviyesi: %${secondaryVolume}`
                            : SECONDARY_MODE_LABELS[secondaryMode]
                          : 'Rock İşareti Tutuluyor — 2. Eli Gösterin'
                        : fourFingerZoomActive
                          ? secondaryDetected
                            ? fourFingerZoomDir === 'in'
                              ? `2. El Zoom — Yakınlaştırılıyor (+) · ${zoomSensitivity.toFixed(1)}×`
                              : fourFingerZoomDir === 'out'
                                ? `2. El Zoom — Uzaklaştırılıyor (-) · ${zoomSensitivity.toFixed(1)}×`
                                : `2. El Zoom — Baş & İşaret Mesafesi · ${zoomSensitivity.toFixed(1)}×`
                            : '4 Parmak Tutuluyor — 2. Eli Gösterin'
                          : twoFingerDrawing
                            ? 'Zafer İşareti — Taşı / Çiz / Kaydır'
                            : activeGesture === 'pinch_click'
                              ? 'Kıstırma — Sol Tık'
                              : activeGesture
                                ? GESTURE_LABELS[activeGesture]
                                : 'Kameraya el işareti gösterin'}
              </div>
              {doubleRockHolding ? (
                <div className={`text-xs truncate ${cameraPaused ? 'text-emerald-300' : 'text-rose-300'}`}>
                  {cameraPaused
                    ? 'Kısa süre sabit tutun — normal takip geri açılacak'
                    : 'Kısa süre sabit tutun — tüm komutlar pasife alınacak'}
                </div>
              ) : cameraPaused ? (
                <div className="text-xs text-rose-300 truncate">
                  Sadece çift el Rock algılanır · İmleç, tık, çizim ve diğer komutlar kapalı
                </div>
              ) : shakaUnlockActive ? (
                <div className={`text-xs truncate ${shakaUnlockStep === 3 ? 'text-emerald-300' : 'text-amber-300'}`}>
                  {shakaUnlockStep === 3
                    ? 'Şifre girişi başlatıldı · Ana eli bırakabilirsiniz'
                    : 'Ana el Baş+Serçe sabitken 2. el sırayla: 1) Rock → 2) Zafer → 3) Baş+Serçe'}
                </div>
              ) : twoHandActive ? (
                <div className="text-xs text-purple-300 truncate">
                  Baş+İşaret: Ses · Zafer: Oynat/Duraklat · Rock bozulunca tek ele döner
                </div>
              ) : fourFingerZoomActive ? (
                <div className="text-xs text-cyan-300 truncate">
                  2. el baş+işaret parmağını aç: Yakınlaştır (+) · Yaklaştır: Uzaklaştır (-)
                </div>
              ) : twoFingerDrawing ? (
                <div className="text-xs text-emerald-300 truncate">
                  Saf taşıma ve çizim modu aktif · Parmağı indirince bırakılır
                </div>
              ) : activeGesture === 'pinch_click' ? (
                <div className="text-xs text-amber-300 truncate">
                  Tek Sol Tık · Taşımak veya çizmek için Zafer işaretini kullanın
                </div>
              ) : (
                activeMappedAction &&
                activeMappedAction.id !== 'none' && (
                  <div className="text-xs text-blue-300 truncate">
                    Komut: {activeMappedAction.id === 'custom_shortcut' ? customShortcutLabel : activeMappedAction.label}
                  </div>
                )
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
                    stroke={
                      doubleRockHolding
                        ? cameraPaused
                          ? '#10B981'
                          : '#F43F5E'
                        : shakaUnlockActive
                          ? shakaUnlockStep === 3
                            ? '#10B981'
                            : '#F59E0B'
                          : twoHandActive
                            ? secondaryMode === 'volume_caliper'
                              ? '#06B6D4'
                              : '#A855F7'
                            : fourFingerZoomActive
                              ? '#06B6D4'
                              : twoFingerDrawing
                                ? '#10B981'
                                : '#3B82F6'
                    }
                    strokeWidth="4"
                    strokeDasharray={113.1}
                    strokeDashoffset={113.1 * (1 - holdProgress)}
                    strokeLinecap="round"
                  />
                </svg>
                <span className="absolute text-[10px] font-mono tabular-nums text-white font-semibold">
                  {doubleRockHolding
                    ? cameraPaused
                      ? 'AÇ'
                      : 'PASİF'
                    : shakaUnlockActive
                      ? shakaUnlockStep === 3
                        ? 'AÇIK'
                        : `${shakaUnlockStep}/3`
                      : twoHandActive
                        ? secondaryMode === 'volume_caliper' && secondaryVolume !== null
                          ? `%${secondaryVolume}`
                          : '2 EL'
                        : fourFingerZoomActive
                          ? fourFingerZoomDir === 'in'
                            ? 'Z+'
                            : fourFingerZoomDir === 'out'
                              ? 'Z-'
                              : 'ZOOM'
                          : twoFingerDrawing
                            ? 'TAŞI'
                            : `${Math.round(holdProgress * 100)}%`}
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

          <button
            type="button"
            onClick={handleCycleZoomSensitivity}
            className="min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium bg-cyan-600/10 border border-cyan-500/40 text-cyan-700 dark:text-cyan-300 hover:border-cyan-400 flex items-center gap-1.5 whitespace-nowrap cursor-pointer tabular-nums"
            title="4 Parmak + 2. El Zoom hassasiyetini hızlıca değiştir"
          >
            <ZoomIn className="w-3.5 h-3.5" />
            Zoom {zoomSensitivity.toFixed(1)}×
          </button>

          {settings.enabled && loadState === 'ready' && (
            <button
              type="button"
              onClick={handleToggleCameraPaused}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                cameraPaused
                  ? 'bg-rose-600/15 border-rose-500/50 text-rose-600 dark:text-rose-300 hover:border-rose-400'
                  : 'bg-white dark:bg-[#1B2029] border-slate-200 dark:border-[#2B313D] text-slate-600 dark:text-slate-300 hover:border-rose-400'
              }`}
              title="İki elle Rock yaparak da pasif/aktif arasında geçiş yapabilirsiniz"
            >
              {cameraPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              {cameraPaused ? 'Pasif (Aç)' : 'Pasife Al'}
            </button>
          )}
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

      {/* Two-Hand Reference Strip + Quick Gesture Test Strip */}
      <div className="px-4 py-3 border-t border-slate-200 dark:border-[#262B35] space-y-2.5">
        <div className="rounded-xl bg-slate-50 dark:bg-[#12161E] border border-slate-200/80 dark:border-[#242A36] px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-semibold text-rose-600 dark:text-rose-400">
            İki El Rock:
          </span>
          <span>Kamerayı Pasife Al / Aç</span>
          <span>·</span>
          <span className="font-semibold text-amber-600 dark:text-amber-400">
            Kilit Açma (Ana El: Baş+Serçe):
          </span>
          <span>2. El sırayla Rock → Zafer → Baş+Serçe</span>
          <span>·</span>
          <span className="font-semibold text-cyan-700 dark:text-cyan-400">
            2. Çift El Modu (Ana El: 4 Parmak):
          </span>
          <span>2. El Baş+İşaret → Zoom +/- ({zoomSensitivity.toFixed(1)}×)</span>
          <span>·</span>
          <span className="font-semibold text-purple-600 dark:text-purple-400">
            1. Çift El Modu (Ana El: Rock):
          </span>
          <span>2. El Baş+İşaret → Ses · Zafer → Oynat/Duraklat</span>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-slate-500 dark:text-slate-400">Tek El Hareket Testi ve Atamalar</span>
          {lastTriggeredText && (
            <span className="font-medium text-blue-600 dark:text-blue-400 truncate max-w-[60%]">
              Son: {lastTriggeredText}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {HAND_GESTURES.slice(0, compact ? 7 : 10).map((g) => {
            const actionId = mappings[g.id as HandGestureId];
            const actionDef = getActionDefinition(actionId);
            const isDisabled =
              actionId === 'none' || actionId === 'two_hand_mode' || actionId === 'two_hand_zoom_mode';
            return (
              <button
                key={g.id}
                type="button"
                disabled={isDisabled}
                onClick={() => handleSimulateGesture(g.id as HandGestureId)}
                className={`text-left px-3 py-2 rounded-xl border transition-colors min-h-[48px] cursor-pointer ${
                  isDisabled
                    ? 'opacity-65 cursor-default bg-slate-50 dark:bg-[#12151B] border-slate-200 dark:border-[#242933]'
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
});
