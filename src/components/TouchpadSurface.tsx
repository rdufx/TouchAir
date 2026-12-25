import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  Lock,
  Send,
  SlidersHorizontal,
  Unlock,
} from 'lucide-react';
import { triggerHaptic } from '../lib/storage';
import {
  getActionDefinition,
  TOUCH_GESTURES,
  type ActionId,
  type AppSettings,
  type InputSource,
  type TouchGestureId,
} from '../types/control';

interface TouchpadSurfaceProps {
  settings: AppSettings;
  onCursorDelta: (dx: number, dy: number, source: InputSource) => void;
  onPointerStateChange: (state: 'down' | 'up', x: number | undefined, y: number | undefined, source: InputSource) => void;
  onScroll: (dx: number, dy: number) => void;
  onTriggerAction: (action: ActionId, source: InputSource, gestureLabel: string) => void;
  onSendText: (text: string) => void;
  onOpenSettings: () => void;
}

interface ActivePointer {
  id: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
}

const TOUCH_GESTURE_LABEL_MAP = Object.fromEntries(
  TOUCH_GESTURES.map((g) => [g.id, g.label])
) as Record<TouchGestureId, string>;

export function TouchpadSurface({
  settings,
  onCursorDelta,
  onPointerStateChange,
  onScroll,
  onTriggerAction,
  onSendText,
  onOpenSettings,
}: TouchpadSurfaceProps) {
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const pointersRef = useRef<Map<number, ActivePointer>>(new Map());
  const gestureStateRef = useRef<{
    startTs: number;
    twoFingerStartTs: number;
    maxFingers: number;
    totalTravel: number;
    singleStartX: number;
    singleStartY: number;
    singleMaxDisp: number;
    singleMoveArmed: boolean;
    twoFingerStartCentroidX: number;
    twoFingerStartCentroidY: number;
    twoFingerMaxDisp: number;
    twoFingerDrawing: boolean;
    gestureFired: boolean;
    initialPinchDist: number | null;
    centroidStartX: number;
    centroidStartY: number;
    lastCentroidX: number;
    lastCentroidY: number;
  }>({
    startTs: 0,
    twoFingerStartTs: 0,
    maxFingers: 0,
    totalTravel: 0,
    singleStartX: 0,
    singleStartY: 0,
    singleMaxDisp: 0,
    singleMoveArmed: false,
    twoFingerStartCentroidX: 0,
    twoFingerStartCentroidY: 0,
    twoFingerMaxDisp: 0,
    twoFingerDrawing: false,
    gestureFired: false,
    initialPinchDist: null,
    centroidStartX: 0,
    centroidStartY: 0,
    lastCentroidX: 0,
    lastCentroidY: 0,
  });

  const [visualPointers, setVisualPointers] = useState<Array<{ id: number; x: number; y: number }>>([]);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [dragLocked, setDragLocked] = useState(false);
  const [twoFingerDrawing, setTwoFingerDrawing] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [keyboardText, setKeyboardText] = useState('');
  const feedbackTimerRef = useRef<number | null>(null);
  const twoFingerHoldTimerRef = useRef<number | null>(null);
  const lastTap2TsRef = useRef<number>(0);
  const pendingDeltaRef = useRef<{ dx: number; dy: number; rafId: number | null }>({
    dx: 0,
    dy: 0,
    rafId: null,
  });
  const onPointerStateRef = useRef(onPointerStateChange);
  onPointerStateRef.current = onPointerStateChange;

  const clearTwoFingerHoldTimer = useCallback(() => {
    if (twoFingerHoldTimerRef.current !== null) {
      window.clearTimeout(twoFingerHoldTimerRef.current);
      twoFingerHoldTimerRef.current = null;
    }
  }, []);

  const flushPendingCursorDelta = useCallback(() => {
    const pending = pendingDeltaRef.current;
    if (pending.rafId !== null) {
      window.cancelAnimationFrame(pending.rafId);
      pending.rafId = null;
    }
    const sendDx = pending.dx;
    const sendDy = pending.dy;
    pending.dx = 0;
    pending.dy = 0;
    if (Math.abs(sendDx) > 0.05 || Math.abs(sendDy) > 0.05) {
      onCursorDelta(sendDx, sendDy, 'touchpad');
    }
  }, [onCursorDelta]);

  const engageTwoFingerDraw = useCallback(() => {
    const gs = gestureStateRef.current;
    if (gs.twoFingerDrawing || gs.gestureFired || pointersRef.current.size !== 2) return;
    clearTwoFingerHoldTimer();
    flushPendingCursorDelta();
    gs.twoFingerDrawing = true;
    setTwoFingerDrawing(true);
    triggerHaptic(settings.touchpad.hapticFeedback, 10);
    onPointerStateRef.current('down', undefined, undefined, 'touchpad');
  }, [clearTwoFingerHoldTimer, flushPendingCursorDelta, settings.touchpad.hapticFeedback]);

  const endTwoFingerDrawIfActive = useCallback(() => {
    clearTwoFingerHoldTimer();
    const gs = gestureStateRef.current;
    if (!gs.twoFingerDrawing) return;
    flushPendingCursorDelta();
    gs.twoFingerDrawing = false;
    setTwoFingerDrawing(false);
    onPointerStateRef.current('up', undefined, undefined, 'touchpad');
  }, [clearTwoFingerHoldTimer, flushPendingCursorDelta]);

  useEffect(() => {
    return () => {
      clearTwoFingerHoldTimer();
      endTwoFingerDrawIfActive();
      if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
      if (pendingDeltaRef.current.rafId !== null) {
        window.cancelAnimationFrame(pendingDeltaRef.current.rafId);
      }
    };
  }, [clearTwoFingerHoldTimer, endTwoFingerDrawIfActive]);

  const queueCursorDelta = useCallback(
    (dx: number, dy: number) => {
      const pending = pendingDeltaRef.current;
      pending.dx += dx;
      pending.dy += dy;
      if (pending.rafId === null) {
        pending.rafId = window.requestAnimationFrame(() => {
          const sendDx = pending.dx;
          const sendDy = pending.dy;
          pending.dx = 0;
          pending.dy = 0;
          pending.rafId = null;
          if (Math.abs(sendDx) > 0.05 || Math.abs(sendDy) > 0.05) {
            onCursorDelta(sendDx, sendDy, 'touchpad');
          }
        });
      }
    },
    [onCursorDelta]
  );

  const showFeedback = useCallback((text: string) => {
    setFeedbackBanner(text);
    if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedbackBanner(null);
    }, 1400);
  }, []);

  const fireTouchGesture = useCallback(
    (gestureId: TouchGestureId) => {
      const actionId = settings.touchMappings[gestureId];
      if (!actionId || actionId === 'none') return;
      const gestureLabel = TOUCH_GESTURE_LABEL_MAP[gestureId];
      const actionDef = getActionDefinition(actionId);
      const displayAction = actionId === 'custom_shortcut' ? settings.customShortcutLabel : actionDef.label;

      if (actionId === 'drag_lock') {
        setDragLocked((prev) => !prev);
      }
      if (gestureId === 'tap_2') {
        lastTap2TsRef.current = performance.now();
      }
      triggerHaptic(settings.touchpad.hapticFeedback, gestureId.startsWith('tap_') ? 12 : [14, 24, 14]);
      showFeedback(`${gestureLabel} → ${displayAction}`);
      onTriggerAction(actionId, 'touchpad', gestureLabel);
    },
    [settings.touchMappings, settings.touchpad.hapticFeedback, settings.customShortcutLabel, onTriggerAction, showFeedback]
  );

  const getCentroid = (map: Map<number, ActivePointer>) => {
    let sx = 0;
    let sy = 0;
    for (const p of map.values()) {
      sx += p.x;
      sy += p.y;
    }
    const count = Math.max(1, map.size);
    return { x: sx / count, y: sy / count };
  };

  const getPinchDistance = (map: Map<number, ActivePointer>): number | null => {
    if (map.size !== 2) return null;
    const pts = Array.from(map.values());
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  };

  const syncVisualPointers = () => {
    const rect = surfaceRef.current?.getBoundingClientRect();
    if (!rect) return;
    setVisualPointers(
      Array.from(pointersRef.current.values()).map((p) => ({
        id: p.id,
        x: p.x - rect.left,
        y: p.y - rect.top,
      }))
    );
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const map = pointersRef.current;
    const now = performance.now();

    if (map.size === 0) {
      clearTwoFingerHoldTimer();
      gestureStateRef.current = {
        startTs: now,
        twoFingerStartTs: 0,
        maxFingers: 1,
        totalTravel: 0,
        singleStartX: e.clientX,
        singleStartY: e.clientY,
        singleMaxDisp: 0,
        singleMoveArmed: false,
        twoFingerStartCentroidX: e.clientX,
        twoFingerStartCentroidY: e.clientY,
        twoFingerMaxDisp: 0,
        twoFingerDrawing: false,
        gestureFired: false,
        initialPinchDist: null,
        centroidStartX: e.clientX,
        centroidStartY: e.clientY,
        lastCentroidX: e.clientX,
        lastCentroidY: e.clientY,
      };
    }

    map.set(e.pointerId, {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
    });

    const gs = gestureStateRef.current;
    gs.maxFingers = Math.max(gs.maxFingers, map.size);

    // If a 3rd finger joins mid-draw, cleanly lift held touch first
    if (map.size >= 3) {
      clearTwoFingerHoldTimer();
      if (gs.twoFingerDrawing) {
        endTwoFingerDrawIfActive();
      }
    }

    const centroid = getCentroid(map);
    gs.centroidStartX = centroid.x;
    gs.centroidStartY = centroid.y;
    gs.lastCentroidX = centroid.x;
    gs.lastCentroidY = centroid.y;

    if (map.size === 2) {
      // Drop any queued single-finger micro-nudge from the 20-50ms gap before finger 2 landed
      pendingDeltaRef.current.dx = 0;
      pendingDeltaRef.current.dy = 0;
      gs.twoFingerStartTs = now;
      gs.twoFingerStartCentroidX = centroid.x;
      gs.twoFingerStartCentroidY = centroid.y;
      gs.twoFingerMaxDisp = 0;
      gs.initialPinchDist = getPinchDistance(map);

      // Stationary 2-finger press-and-hold (380ms) still activates draw/hold,
      // while any normal 2-finger tap (< 360ms) fires tap_2 cleanly without interference!
      clearTwoFingerHoldTimer();
      if ((settings.touchpad.twoFingerDrawMode ?? true) && !gs.gestureFired && !gs.twoFingerDrawing) {
        twoFingerHoldTimerRef.current = window.setTimeout(() => {
          twoFingerHoldTimerRef.current = null;
          if (pointersRef.current.size === 2 && !gestureStateRef.current.gestureFired) {
            engageTwoFingerDraw();
          }
        }, 380);
      }
    }

    syncVisualPointers();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const map = pointersRef.current;
    const existing = map.get(e.pointerId);
    if (!existing) return;

    const prevX = existing.x;
    const prevY = existing.y;
    existing.x = e.clientX;
    existing.y = e.clientY;

    const gs = gestureStateRef.current;
    const count = map.size;

    if (count === 1 && gs.maxFingers === 1) {
      const rawDx = e.clientX - prevX;
      const rawDy = e.clientY - prevY;
      const speed = Math.hypot(rawDx, rawDy);
      gs.totalTravel += speed;

      const netSingleDisp = Math.hypot(e.clientX - gs.singleStartX, e.clientY - gs.singleStartY);
      if (netSingleDisp > gs.singleMaxDisp) {
        gs.singleMaxDisp = netSingleDisp;
      }

      // Brief 45ms / 4px landing deadzone prevents 2-finger taps from nudging the cursor
      // when finger 1 touches the glass a fraction of a second before finger 2.
      if (!gs.singleMoveArmed) {
        if (netSingleDisp >= 4 || performance.now() - gs.startTs >= 55) {
          gs.singleMoveArmed = true;
        } else {
          syncVisualPointers();
          return;
        }
      }

      // Subtle pointer acceleration for crisp precision + fast cross-screen sweep
      const accel = 1 + Math.min(0.85, speed * 0.035);
      const scale = settings.touchpad.sensitivity * accel;
      if (Math.abs(rawDx) > 0.15 || Math.abs(rawDy) > 0.15) {
        queueCursorDelta(rawDx * scale, rawDy * scale);
      }
    } else if (count === 2) {
      const centroid = getCentroid(map);
      const dCx = centroid.x - gs.lastCentroidX;
      const dCy = centroid.y - gs.lastCentroidY;
      gs.lastCentroidX = centroid.x;
      gs.lastCentroidY = centroid.y;
      const stepDist = Math.hypot(dCx, dCy);
      gs.totalTravel += stepDist;

      const netTwoDisp = Math.hypot(
        centroid.x - gs.twoFingerStartCentroidX,
        centroid.y - gs.twoFingerStartCentroidY
      );
      if (netTwoDisp > gs.twoFingerMaxDisp) {
        gs.twoFingerMaxDisp = netTwoDisp;
      }

      // Pinch zoom only before draw/drag mode engages (requires finger distance change to dominate centroid shift)
      const currentPinch = getPinchDistance(map);
      if (currentPinch !== null && gs.initialPinchDist !== null && !gs.twoFingerDrawing) {
        const pinchDelta = currentPinch - gs.initialPinchDist;
        if (Math.abs(pinchDelta) >= 36 && Math.abs(pinchDelta) >= netTwoDisp * 1.1) {
          clearTwoFingerHoldTimer();
          gs.gestureFired = true;
          gs.initialPinchDist = currentPinch;
          fireTouchGesture(pinchDelta > 0 ? 'pinch_out' : 'pinch_in');
          syncVisualPointers();
          return;
        }
      }

      if (!gs.gestureFired) {
        const isDrawMode = settings.touchpad.twoFingerDrawMode ?? true;
        if (isDrawMode) {
          // Engage 2-Finger Draw / Drag ONLY after deliberate >= 14px net displacement (never on a 2-finger tap!)
          if (!gs.twoFingerDrawing && netTwoDisp >= 14) {
            engageTwoFingerDraw();
          }
          if (gs.twoFingerDrawing && (Math.abs(dCx) > 0.15 || Math.abs(dCy) > 0.15)) {
            const drawAccel = 1 + Math.min(0.35, stepDist * 0.015);
            const drawScale = settings.touchpad.sensitivity * drawAccel;
            queueCursorDelta(dCx * drawScale, dCy * drawScale);
          }
        } else if (netTwoDisp >= 10 && (Math.abs(dCx) > 0.5 || Math.abs(dCy) > 0.5)) {
          clearTwoFingerHoldTimer();
          gs.gestureFired = true;
          const dir = settings.touchpad.naturalScroll ? 1 : -1;
          const speed = settings.touchpad.scrollSpeed * 1.4;
          onScroll(dCx * speed * dir, dCy * speed * dir);
        }
      } else if (!(settings.touchpad.twoFingerDrawMode ?? true) && (Math.abs(dCx) > 0.5 || Math.abs(dCy) > 0.5)) {
        // Continue smooth 2-finger scrolling once scroll gesture has started
        const dir = settings.touchpad.naturalScroll ? 1 : -1;
        const speed = settings.touchpad.scrollSpeed * 1.4;
        onScroll(dCx * speed * dir, dCy * speed * dir);
      }
    } else if ((count === 3 || count === 4) && !gs.gestureFired) {
      const centroid = getCentroid(map);
      const totalDx = centroid.x - gs.centroidStartX;
      const totalDy = centroid.y - gs.centroidStartY;
      gs.totalTravel = Math.max(gs.totalTravel, Math.hypot(totalDx, totalDy));

      const threshold = 48;
      if (Math.abs(totalDx) > threshold || Math.abs(totalDy) > threshold) {
        gs.gestureFired = true;
        if (count === 3) {
          if (Math.abs(totalDy) >= Math.abs(totalDx)) {
            fireTouchGesture(totalDy < 0 ? 'swipe_3_up' : 'swipe_3_down');
          } else {
            fireTouchGesture(totalDx < 0 ? 'swipe_3_left' : 'swipe_3_right');
          }
        } else {
          fireTouchGesture(totalDx < 0 ? 'swipe_4_left' : 'swipe_4_right');
        }
      }
    }

    syncVisualPointers();
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    const map = pointersRef.current;
    map.delete(e.pointerId);
    const gs = gestureStateRef.current;

    if (map.size < 2) {
      clearTwoFingerHoldTimer();
      // Immediately lift held pen/finger when user lifts either finger from 2-finger draw mode
      if (gs.twoFingerDrawing) {
        endTwoFingerDrawIfActive();
        gs.gestureFired = true; // Prevent accidental tap_2 after drawing/dragging
      }
    }

    if (map.size === 0) {
      const now = performance.now();
      const elapsed = now - gs.startTs;
      if (!gs.gestureFired) {
        if (gs.maxFingers === 1 && settings.touchpad.tapToClick && elapsed < 280 && gs.singleMaxDisp < 14) {
          fireTouchGesture('tap_1');
        } else if (
          gs.maxFingers === 2 &&
          gs.twoFingerStartTs > 0 &&
          now - gs.twoFingerStartTs < 380 &&
          elapsed < 460 &&
          gs.twoFingerMaxDisp < 22
        ) {
          fireTouchGesture('tap_2');
        } else if (gs.maxFingers === 3 && elapsed < 380 && gs.totalTravel < 28) {
          fireTouchGesture('tap_3');
        } else if (gs.maxFingers >= 4 && elapsed < 420 && gs.totalTravel < 32) {
          fireTouchGesture('tap_4');
        }
      }
      gs.initialPinchDist = null;
      gs.twoFingerMaxDisp = 0;
      gs.twoFingerStartTs = 0;
    }

    syncVisualPointers();
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const dir = settings.touchpad.naturalScroll ? -1 : 1;
    onScroll(e.deltaX * 0.45 * dir, e.deltaY * 0.45 * dir);
  };

  const handleSendKeyboard = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = keyboardText.trim();
    if (!cleaned) return;
    onSendText(cleaned);
    showFeedback(`Metin gönderildi: "${cleaned.slice(0, 24)}"`);
    setKeyboardText('');
  };

  return (
    <div className="flex flex-col gap-3 h-full">
      {/* Main Precision Touch Surface */}
      <div
        ref={surfaceRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUpOrCancel}
        onPointerCancel={handlePointerUpOrCancel}
        onWheel={handleWheel}
        onContextMenu={(e) => {
          e.preventDefault();
          if (pointersRef.current.size === 0 && performance.now() - lastTap2TsRef.current > 450) {
            fireTouchGesture('tap_2');
          }
        }}
        role="application"
        aria-label="Çoklu parmak destekli dokunmatik yüzey"
        className="touch-surface touchpad-grid relative flex-1 min-h-[320px] sm:min-h-[380px] lg:min-h-[440px] rounded-2xl bg-white dark:bg-[#15181E] border border-slate-200 dark:border-[#272C36] overflow-hidden cursor-crosshair select-none"
      >
        {/* Top subtle surface bar */}
        <div className="absolute inset-x-0 top-0 px-4 py-3 flex items-center justify-between pointer-events-none">
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
            <span>Dokunmatik Yüzey</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {twoFingerDrawing
                ? 'Çizim / Basılı Hareket Aktif'
                : visualPointers.length > 0
                  ? `${visualPointers.length} parmak`
                  : '1–4 parmak'}
            </span>
          </div>
          <div className="text-xs text-slate-400 dark:text-slate-500 font-mono tabular-nums">
            {settings.touchpad.sensitivity.toFixed(1)}×
          </div>
        </div>

        {/* Center quiet guide when idle */}
        {visualPointers.length === 0 && !feedbackBanner && (
          <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center pointer-events-none">
            <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
              1 parmak: İmleç · Dokun: Sol Tık
            </p>
            <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
              {(settings.touchpad.twoFingerDrawMode ?? true)
                ? '2 parmak sürükleme: Çizim / Basılı Tutarak Hareket · 3–4 parmak: Özel hareketler'
                : '2 parmak kaydırma & kıstırma · 3 ve 4 parmak özel hareketler'}
            </p>
          </div>
        )}

        {/* Active Draw Mode or Gesture Feedback */}
        {(twoFingerDrawing || feedbackBanner) && (
          <div className="absolute inset-x-0 top-12 flex justify-center px-4 pointer-events-none">
            <div className="px-3.5 py-1.5 rounded-xl bg-emerald-900/95 text-emerald-50 border border-emerald-500/60 text-xs font-medium shadow-sm">
              {twoFingerDrawing ? 'Çizim / Basılı Tutarak Hareket Aktif' : feedbackBanner}
            </div>
          </div>
        )}

        {/* Touch Point Ripples */}
        {settings.touchpad.showTouchRipples &&
          visualPointers.map((pt, idx) => (
            <div
              key={pt.id}
              style={{
                transform: `translate3d(${pt.x - 28}px, ${pt.y - 28}px, 0)`,
              }}
              className={`absolute top-0 left-0 w-14 h-14 rounded-full border-2 pointer-events-none flex items-center justify-center transition-none ${
                twoFingerDrawing
                  ? 'border-emerald-400 bg-emerald-500/25 ring-4 ring-emerald-500/20'
                  : 'border-emerald-700 bg-emerald-700/15'
              }`}
            >
              <span className="text-[11px] font-mono font-semibold text-emerald-800 dark:text-emerald-300">
                {idx + 1}
              </span>
            </div>
          ))}

        {/* Bottom quick toolbar inside pad corner */}
        <div
          className="absolute bottom-3 right-3 flex items-center gap-1.5"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => setKeyboardOpen((v) => !v)}
            className={`min-h-[40px] min-w-[40px] px-3 rounded-xl text-xs font-medium flex items-center gap-1.5 border transition-colors cursor-pointer ${
              keyboardOpen
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-slate-100/90 dark:bg-[#1E232D]/90 border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-200 hover:border-blue-500'
            }`}
            title="Tablete metin gönder"
          >
            <Keyboard className="w-4 h-4" />
            <span className="hidden sm:inline">Klavye</span>
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="min-h-[40px] min-w-[40px] px-3 rounded-xl text-xs font-medium flex items-center gap-1.5 bg-slate-100/90 dark:bg-[#1E232D]/90 border border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-200 hover:border-blue-500 transition-colors cursor-pointer"
            title="Hareket atamalarını düzenle"
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span className="hidden sm:inline">Atamalar</span>
          </button>
        </div>
      </div>

      {/* Optional Remote Keyboard Input */}
      {keyboardOpen && (
        <form
          onSubmit={handleSendKeyboard}
          className="flex items-center gap-2 p-2 rounded-2xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#262B35]"
        >
          <input
            type="text"
            value={keyboardText}
            onChange={(e) => setKeyboardText(e.target.value)}
            placeholder="Tablete gönderilecek metni yazın..."
            className="flex-1 min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-[#0E1013] border border-slate-200 dark:border-[#2A303B] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            Gönder
          </button>
        </form>
      )}

      {/* Tactile Hardware Mouse Buttons */}
      {settings.touchpad.showMouseButtons && (
        <div className="grid grid-cols-12 gap-2">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(settings.touchpad.hapticFeedback, 12);
              showFeedback('Sol Tık');
              onTriggerAction('left_click', 'touchpad', 'Sol Tuş');
            }}
            className="col-span-5 min-h-[52px] rounded-2xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#272C36] active:scale-[0.98] active:bg-slate-100 dark:active:bg-[#1E232D] text-xs font-semibold text-slate-800 dark:text-slate-200 transition-transform cursor-pointer"
          >
            Sol Tık
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !dragLocked;
              setDragLocked(next);
              triggerHaptic(settings.touchpad.hapticFeedback, 16);
              showFeedback(next ? 'Basılı Tutma Kilidi Açık (Çiz / Taşı)' : 'Basılı Tutma Kilidi Kapalı');
              onTriggerAction('drag_lock', 'touchpad', 'Basılı Tutma Kilidi');
            }}
            className={`col-span-2 min-h-[52px] rounded-2xl border flex items-center justify-center transition-colors cursor-pointer ${
              dragLocked
                ? 'bg-emerald-700 border-emerald-600 text-white'
                : 'bg-white dark:bg-[#16191F] border-slate-200 dark:border-[#272C36] text-slate-600 dark:text-slate-300 hover:border-emerald-500'
            }`}
            title="Çizim / Basılı Tutma Kilidi"
            aria-label="Çizim ve basılı tutma kilidi"
          >
            {dragLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(settings.touchpad.hapticFeedback, 12);
              showFeedback('Sağ Tık');
              onTriggerAction('right_click', 'touchpad', 'Sağ Tuş');
            }}
            className="col-span-5 min-h-[52px] rounded-2xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#272C36] active:scale-[0.98] active:bg-slate-100 dark:active:bg-[#1E232D] text-xs font-semibold text-slate-800 dark:text-slate-200 transition-transform cursor-pointer"
          >
            Sağ Tık
          </button>
        </div>
      )}

      {/* Quick Multi-Finger Trigger Row (great for 1-handed reach & desktop testing) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {(['swipe_3_up', 'swipe_3_down', 'swipe_3_left', 'swipe_3_right'] as TouchGestureId[]).map((gid) => {
          const actionId = settings.touchMappings[gid];
          const def = getActionDefinition(actionId);
          return (
            <button
              key={gid}
              type="button"
              onClick={() => fireTouchGesture(gid)}
              className="min-h-[48px] px-3 py-2 rounded-xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#262B35] hover:border-blue-500/60 text-left transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {TOUCH_GESTURE_LABEL_MAP[gid]}
              </div>
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate mt-0.5">
                {actionId === 'custom_shortcut' ? settings.customShortcutLabel : def.label}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
