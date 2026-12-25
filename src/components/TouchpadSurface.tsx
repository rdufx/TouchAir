import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, Lock, MousePointerClick, PenTool, ScrollText, Send, SlidersHorizontal, Unlock } from 'lucide-react';
import { triggerHaptic } from '../lib/storage';
import {
  getActionDefinition,
  type ActionId,
  type AppSettings,
  type InputSource,
  type PointerAccelerationMode,
  type TouchGestureId,
  type TouchpadSettings,
} from '../types/control';

interface TouchpadSurfaceProps {
  settings: AppSettings;
  onCursorDelta: (dx: number, dy: number, source: InputSource) => void;
  onPointerStateChange: (
    state: 'down' | 'up',
    x: number | undefined,
    y: number | undefined,
    source: InputSource
  ) => void;
  onScroll: (dx: number, dy: number) => void;
  onTriggerAction: (action: ActionId, source: InputSource, gestureLabel: string) => void;
  onSendText: (text: string) => void;
  onOpenSettings: () => void;
  onUpdateTouchpadSettings?: (patch: Partial<TouchpadSettings>) => void;
}

interface ActivePointer {
  id: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  lastTs: number;
  startRelX: number;
  startRelY: number;
}

interface TouchRipple {
  id: number;
  x: number;
  y: number;
}

type ActiveDragSource = 'tap_drag' | 'two_finger_draw' | 'three_finger_drag' | 'left_button' | 'drag_lock' | null;
type TwoFingerSubMode = 'undecided' | 'scroll' | 'pinch' | 'draw';
type ScrollAxisLock = 'none' | 'x' | 'y' | 'free';

function computePointerAcceleration(speedPxPerMs: number, mode: PointerAccelerationMode): number {
  if (mode === 'off') return 1.0;
  if (mode === 'precision') {
    if (speedPxPerMs < 0.22) {
      return 0.65 + (speedPxPerMs / 0.22) * 0.35;
    }
    if (speedPxPerMs < 0.95) {
      return 1.0 + ((speedPxPerMs - 0.22) / 0.73) * 1.08;
    }
    return Math.min(3.65, 2.08 + Math.pow(speedPxPerMs - 0.95, 0.86) * 1.15);
  }
  // 'balanced' — MacBook / precision laptop S-curve
  if (speedPxPerMs < 0.28) {
    return 0.58 + (speedPxPerMs / 0.28) * 0.42;
  }
  if (speedPxPerMs < 1.1) {
    return 1.0 + ((speedPxPerMs - 0.28) / 0.82) * 0.88;
  }
  return Math.min(3.15, 1.88 + Math.pow(speedPxPerMs - 1.1, 0.82) * 0.95);
}

export const TouchpadSurface = React.memo(function TouchpadSurface({
  settings,
  onCursorDelta,
  onPointerStateChange,
  onScroll,
  onTriggerAction,
  onSendText,
  onOpenSettings,
  onUpdateTouchpadSettings,
}: TouchpadSurfaceProps) {
  const padRef = useRef<HTMLDivElement | null>(null);
  const pointersRef = useRef<Map<number, ActivePointer>>(new Map());
  const ignoredPointersRef = useRef<Set<number>>(new Set());

  const gestureSessionRef = useRef<{
    maxFingers: number;
    startTime: number;
    swipeTriggered: boolean;
    totalTravel: number;
    centroidStartX: number;
    centroidStartY: number;
    centroidLastX: number;
    centroidLastY: number;
    centroidLastTs: number;
    pinchAnchorDist: number;
    pinchInitialDist: number;
    twoFingerSubMode: TwoFingerSubMode;
    scrollAxisLock: ScrollAxisLock;
    scrollAccumX: number;
    scrollAccumY: number;
    edgeScrollActive: boolean;
    startedInRightClickCorner: boolean;
    tapDragArmed: boolean;
    twoFingerTravelAfterStart: number;
    threeFingerDragEngaged: boolean;
  }>({
    maxFingers: 0,
    startTime: 0,
    swipeTriggered: false,
    totalTravel: 0,
    centroidStartX: 0,
    centroidStartY: 0,
    centroidLastX: 0,
    centroidLastY: 0,
    centroidLastTs: 0,
    pinchAnchorDist: 0,
    pinchInitialDist: 0,
    twoFingerSubMode: 'undecided',
    scrollAxisLock: 'none',
    scrollAccumX: 0,
    scrollAccumY: 0,
    edgeScrollActive: false,
    startedInRightClickCorner: false,
    tapDragArmed: false,
    twoFingerTravelAfterStart: 0,
    threeFingerDragEngaged: false,
  });

  // Double-tap-and-drag + continuation state
  const lastSingleTapRef = useRef<{ ts: number; x: number; y: number } | null>(null);
  const tapDragHoldTimerRef = useRef<number | null>(null);
  const dragContinueTimerRef = useRef<number | null>(null);
  const dragContinuePendingRef = useRef<boolean>(false);

  // Active pointer-down source tracking (ensures pointer:up is ALWAYS paired cleanly)
  const activeDragSourceRef = useRef<ActiveDragSource>(null);

  // Physical bottom Left mouse button hold-to-drag state
  const leftBtnPressedRef = useRef<boolean>(false);
  const leftBtnPointerIdRef = useRef<number | null>(null);
  const leftBtnHoldTimerRef = useRef<number | null>(null);

  // Kinetic scroll momentum state
  const scrollVelRef = useRef<{ vx: number; vy: number; lastTs: number }>({ vx: 0, vy: 0, lastTs: 0 });
  const inertiaRafRef = useRef<number | null>(null);
  const inertiaLastFrameRef = useRef<number>(0);

  // rAF batched cursor delta accumulator (prevents excess network/bridge messages on 120Hz phones)
  const pendingDeltaRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const deltaRafRef = useRef<number | null>(null);

  // UI feedback states (only updated on state transitions, never 60Hz cursor moves)
  const [ripples, setRipples] = useState<TouchRipple[]>([]);
  const [fingerCount, setFingerCount] = useState(0);
  const [hudLabel, setHudLabel] = useState<string>('');
  const [activeDragUi, setActiveDragUi] = useState<ActiveDragSource>(null);
  const [edgeScrollUi, setEdgeScrollUi] = useState(false);
  const [inertiaActiveUi, setInertiaActiveUi] = useState(false);
  const [leftButtonDownUi, setLeftButtonDownUi] = useState(false);
  const [showKeyboard, setShowKeyboard] = useState(false);
  const [textDraft, setTextDraft] = useState('');
  const hudTimerRef = useRef<number | null>(null);

  const tp = settings.touchpad;

  const flashHud = useCallback((label: string, durationMs = 1050) => {
    setHudLabel(label);
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => {
      setHudLabel('');
      hudTimerRef.current = null;
    }, durationMs);
  }, []);

  const stopScrollInertia = useCallback(() => {
    if (inertiaRafRef.current !== null) {
      window.cancelAnimationFrame(inertiaRafRef.current);
      inertiaRafRef.current = null;
    }
    scrollVelRef.current.vx = 0;
    scrollVelRef.current.vy = 0;
    setInertiaActiveUi(false);
  }, []);

  const clearTapDragTimers = useCallback(() => {
    if (tapDragHoldTimerRef.current !== null) {
      window.clearTimeout(tapDragHoldTimerRef.current);
      tapDragHoldTimerRef.current = null;
    }
    if (dragContinueTimerRef.current !== null) {
      window.clearTimeout(dragContinueTimerRef.current);
      dragContinueTimerRef.current = null;
    }
    dragContinuePendingRef.current = false;
  }, []);

  const engageDrag = useCallback(
    (source: Exclude<ActiveDragSource, null>, label: string, hapticMs = 14) => {
      if (activeDragSourceRef.current === source) return;
      if (activeDragSourceRef.current === null) {
        onPointerStateChange('down', undefined, undefined, 'touchpad');
      }
      activeDragSourceRef.current = source;
      setActiveDragUi(source);
      if (hapticMs > 0) {
        triggerHaptic(tp.hapticFeedback, hapticMs);
      }
      if (label) {
        flashHud(label, 1200);
      }
    },
    [flashHud, onPointerStateChange, tp.hapticFeedback]
  );

  const releaseDrag = useCallback(
    (expectedSource?: ActiveDragSource, silent = false) => {
      if (expectedSource && activeDragSourceRef.current !== expectedSource) return;
      if (activeDragSourceRef.current !== null) {
        onPointerStateChange('up', undefined, undefined, 'touchpad');
        activeDragSourceRef.current = null;
        setActiveDragUi(null);
        if (!silent) {
          triggerHaptic(tp.hapticFeedback, 8);
        }
      }
      dragContinuePendingRef.current = false;
      if (dragContinueTimerRef.current !== null) {
        window.clearTimeout(dragContinueTimerRef.current);
        dragContinueTimerRef.current = null;
      }
    },
    [onPointerStateChange, tp.hapticFeedback]
  );

  const queueCursorDelta = useCallback(
    (dx: number, dy: number) => {
      pendingDeltaRef.current.dx += dx;
      pendingDeltaRef.current.dy += dy;
      if (deltaRafRef.current !== null) return;
      deltaRafRef.current = window.requestAnimationFrame(() => {
        deltaRafRef.current = null;
        const { dx: outDx, dy: outDy } = pendingDeltaRef.current;
        pendingDeltaRef.current.dx = 0;
        pendingDeltaRef.current.dy = 0;
        if (Math.abs(outDx) > 0.00005 || Math.abs(outDy) > 0.00005) {
          onCursorDelta(outDx, outDy, 'touchpad');
        }
      });
    },
    [onCursorDelta]
  );

  const startScrollInertia = useCallback(() => {
    if (!tp.scrollInertia) return;
    const now = performance.now();
    // Only coast if the last scroll movement happened within the last 85ms (a genuine flick, not a paused release)
    if (now - scrollVelRef.current.lastTs > 85) {
      scrollVelRef.current.vx = 0;
      scrollVelRef.current.vy = 0;
      return;
    }
    const speed = Math.hypot(scrollVelRef.current.vx, scrollVelRef.current.vy);
    if (speed < 1.35) {
      scrollVelRef.current.vx = 0;
      scrollVelRef.current.vy = 0;
      return;
    }

    // Clamp peak coast velocity for natural control
    const maxCoast = 38;
    if (speed > maxCoast) {
      const scale = maxCoast / speed;
      scrollVelRef.current.vx *= scale;
      scrollVelRef.current.vy *= scale;
    }

    setInertiaActiveUi(true);
    inertiaLastFrameRef.current = now;

    const tick = (frameTs: number) => {
      const dt = Math.max(8, Math.min(40, frameTs - inertiaLastFrameRef.current));
      inertiaLastFrameRef.current = frameTs;

      const dtFactor = dt / 16.67;
      const stepX = scrollVelRef.current.vx * dtFactor;
      const stepY = scrollVelRef.current.vy * dtFactor;

      if (Math.abs(stepX) > 0.25 || Math.abs(stepY) > 0.25) {
        onScroll(stepX, stepY);
      }

      // Exponential laptop trackpad friction curve
      const decay = Math.pow(0.905, dtFactor);
      scrollVelRef.current.vx *= decay;
      scrollVelRef.current.vy *= decay;

      if (Math.hypot(scrollVelRef.current.vx, scrollVelRef.current.vy) < 0.35) {
        inertiaRafRef.current = null;
        scrollVelRef.current.vx = 0;
        scrollVelRef.current.vy = 0;
        setInertiaActiveUi(false);
        return;
      }

      inertiaRafRef.current = window.requestAnimationFrame(tick);
    };

    if (inertiaRafRef.current !== null) {
      window.cancelAnimationFrame(inertiaRafRef.current);
    }
    inertiaRafRef.current = window.requestAnimationFrame(tick);
  }, [onScroll, tp.scrollInertia]);

  // Cleanup timers, rAF loops, and active pointer press on unmount
  useEffect(() => {
    return () => {
      stopScrollInertia();
      clearTapDragTimers();
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
      if (leftBtnHoldTimerRef.current) window.clearTimeout(leftBtnHoldTimerRef.current);
      if (deltaRafRef.current !== null) window.cancelAnimationFrame(deltaRafRef.current);
      if (activeDragSourceRef.current !== null) {
        onPointerStateChange('up', undefined, undefined, 'touchpad');
        activeDragSourceRef.current = null;
      }
    };
  }, [clearTapDragTimers, onPointerStateChange, stopScrollInertia]);

  const fireGesture = useCallback(
    (gestureId: TouchGestureId, labelOverride?: string) => {
      const action = settings.touchMappings[gestureId];
      if (!action || action === 'none') return;
      const def = getActionDefinition(action);
      triggerHaptic(tp.hapticFeedback, gestureId.startsWith('swipe') ? [10, 18, 12] : 14);
      flashHud(labelOverride ?? def.label);
      onTriggerAction(action, 'touchpad', labelOverride ?? def.label);
    },
    [flashHud, onTriggerAction, settings.touchMappings, tp.hapticFeedback]
  );

  const syncRipples = useCallback(() => {
    const pad = padRef.current;
    if (!pad) return;
    const rect = pad.getBoundingClientRect();
    const list: TouchRipple[] = [];
    pointersRef.current.forEach((p) => {
      list.push({
        id: p.id,
        x: p.lastX - rect.left,
        y: p.lastY - rect.top,
      });
    });
    setRipples(tp.showTouchRipples ? list : []);
    setFingerCount(pointersRef.current.size);
  }, [tp.showTouchRipples]);

  const computeCentroid = () => {
    const pts = Array.from(pointersRef.current.values());
    if (pts.length === 0) return { x: 0, y: 0 };
    let sx = 0;
    let sy = 0;
    for (const p of pts) {
      sx += p.lastX;
      sy += p.lastY;
    }
    return { x: sx / pts.length, y: sy / pts.length };
  };

  const computeTwoFingerDistance = () => {
    const pts = Array.from(pointersRef.current.values());
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].lastX - pts[1].lastX, pts[0].lastY - pts[1].lastY);
  };

  const scaleRawDeltaToCursor = (rawDx: number, rawDy: number, dtMs: number) => {
    const pad = padRef.current;
    const rect = pad?.getBoundingClientRect();
    const width = Math.max(260, rect?.width ?? 360);
    const height = Math.max(220, Math.min(rect?.height ?? 320, width * 0.68));
    const rawDist = Math.hypot(rawDx, rawDy);
    // Micro-jitter deadzone prevents sub-pixel wobble while finger rests on glass
    if (rawDist < 0.35) return { dx: 0, dy: 0 };

    const safeDt = Math.max(4, Math.min(42, dtMs));
    const speedPxPerMs = rawDist / safeDt;
    const accel = computePointerAcceleration(speedPxPerMs, tp.pointerAcceleration ?? 'balanced');
    const mult = tp.sensitivity * accel;
    return {
      dx: (rawDx * mult) / width,
      dy: (rawDy * mult) / height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('button') || target.closest('input') || target.closest('textarea')) {
      return;
    }

    const pad = padRef.current;
    if (!pad) return;
    const rect = pad.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const relY = (e.clientY - rect.top) / Math.max(1, rect.height);

    // Palm rejection: ignore oversized capacitive contacts (palm / heel of hand)
    if (tp.palmRejection && e.pointerType === 'touch') {
      const contactW = e.width || 0;
      const contactH = e.height || 0;
      const isPalmSize = contactW > 44 || contactH > 44 || contactW * contactH > 1650;
      const isAccidentalOuterEdgeRest =
        pointersRef.current.size >= 1 &&
        (relY > 0.92 && (relX < 0.08 || relX > 0.92)) &&
        (contactW > 26 || contactH > 26);
      if (isPalmSize || isAccidentalOuterEdgeRest) {
        ignoredPointersRef.current.add(e.pointerId);
        return;
      }
    }

    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);

    // Real laptop behavior: touching the trackpad immediately halts kinetic scroll inertia
    stopScrollInertia();

    const now = performance.now();
    pointersRef.current.set(e.pointerId, {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      lastTs: now,
      startRelX: relX,
      startRelY: relY,
    });

    const count = pointersRef.current.size;
    const session = gestureSessionRef.current;

    // If user is holding the physical bottom Left mouse button while placing a finger on the glass,
    // engage two-handed laptop click-and-drag immediately!
    if (leftBtnPressedRef.current && activeDragSourceRef.current !== 'left_button') {
      if (leftBtnHoldTimerRef.current !== null) {
        window.clearTimeout(leftBtnHoldTimerRef.current);
        leftBtnHoldTimerRef.current = null;
      }
      engageDrag('left_button', 'Sürükle & Bırak (Sol Tuş)', 12);
    }

    if (count === 1) {
      session.maxFingers = 1;
      session.startTime = now;
      session.swipeTriggered = false;
      session.totalTravel = 0;
      session.twoFingerSubMode = 'undecided';
      session.scrollAxisLock = 'none';
      session.scrollAccumX = 0;
      session.scrollAccumY = 0;
      session.twoFingerTravelAfterStart = 0;
      session.threeFingerDragEngaged = false;
      session.tapDragArmed = false;

      // Edge Scroll zone (rightmost 11% strip when enabled)
      session.edgeScrollActive = Boolean(tp.edgeScroll && relX >= 0.89 && activeDragSourceRef.current === null);
      if (session.edgeScrollActive) {
        setEdgeScrollUi(true);
      }

      // Bottom-Right Corner physical right-click zone
      session.startedInRightClickCorner = Boolean(
        tp.bottomRightClickZone && relX >= 0.68 && relY >= 0.72 && activeDragSourceRef.current === null
      );

      // Case A: User is resuming a tap-and-drag across the touchpad edge (Drag Lock Continuation)
      if (dragContinuePendingRef.current && activeDragSourceRef.current === 'tap_drag') {
        if (dragContinueTimerRef.current !== null) {
          window.clearTimeout(dragContinueTimerRef.current);
          dragContinueTimerRef.current = null;
        }
        dragContinuePendingRef.current = false;
        flashHud('Sürükleme devam ediyor', 700);
      }
      // Case B: Second tap within 275ms of a crisp 1-finger tap → arm Double-Tap & Drag
      else if (
        tp.tapAndDrag &&
        activeDragSourceRef.current === null &&
        !session.startedInRightClickCorner &&
        !session.edgeScrollActive &&
        lastSingleTapRef.current !== null &&
        now - lastSingleTapRef.current.ts <= 275 &&
        Math.hypot(e.clientX - lastSingleTapRef.current.x, e.clientY - lastSingleTapRef.current.y) <= 52
      ) {
        session.tapDragArmed = true;
        if (tapDragHoldTimerRef.current !== null) {
          window.clearTimeout(tapDragHoldTimerRef.current);
        }
        tapDragHoldTimerRef.current = window.setTimeout(() => {
          tapDragHoldTimerRef.current = null;
          if (
            pointersRef.current.size === 1 &&
            gestureSessionRef.current.tapDragArmed &&
            activeDragSourceRef.current === null
          ) {
            engageDrag('tap_drag', 'Çift Dokun & Sürükle', 14);
          }
        }, 145);
      }
    } else {
      // Multi-finger touch cancels single-finger tap-drag arming & edge scroll
      if (tapDragHoldTimerRef.current !== null) {
        window.clearTimeout(tapDragHoldTimerRef.current);
        tapDragHoldTimerRef.current = null;
      }
      session.tapDragArmed = false;
      session.edgeScrollActive = false;
      session.startedInRightClickCorner = false;
      setEdgeScrollUi(false);

      if (dragContinuePendingRef.current) {
        releaseDrag('tap_drag', true);
      }

      session.maxFingers = Math.max(session.maxFingers, count);
      const centroid = computeCentroid();
      session.centroidStartX = centroid.x;
      session.centroidStartY = centroid.y;
      session.centroidLastX = centroid.x;
      session.centroidLastY = centroid.y;
      session.centroidLastTs = now;
      session.twoFingerSubMode = 'undecided';
      session.scrollAxisLock = 'none';
      session.scrollAccumX = 0;
      session.scrollAccumY = 0;
      session.twoFingerTravelAfterStart = 0;

      if (count === 2) {
        const dist = computeTwoFingerDistance();
        session.pinchInitialDist = dist;
        session.pinchAnchorDist = dist;
      } else if (count >= 3 && activeDragSourceRef.current === 'two_finger_draw') {
        releaseDrag('two_finger_draw', true);
      }
    }

    syncRipples();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (ignoredPointersRef.current.has(e.pointerId)) return;
    const prev = pointersRef.current.get(e.pointerId);
    if (!prev) return;

    e.preventDefault();
    const now = performance.now();
    const rawDx = e.clientX - prev.lastX;
    const rawDy = e.clientY - prev.lastY;
    const dtMs = now - prev.lastTs;

    prev.lastX = e.clientX;
    prev.lastY = e.clientY;
    prev.lastTs = now;

    const session = gestureSessionRef.current;
    const count = pointersRef.current.size;

    // ─── 1-FINGER MODE (Cursor Move, Tap-Drag, Left-Button Drag, Edge Scroll) ───
    if (count === 1 && session.maxFingers === 1) {
      const moveDist = Math.hypot(rawDx, rawDy);
      session.totalTravel += moveDist;

      // Edge vertical scroll strip
      if (session.edgeScrollActive) {
        if (session.totalTravel >= 5) {
          const dir = tp.naturalScroll ? -1 : 1;
          const scrollDy = rawDy * tp.scrollSpeed * 1.65 * dir;
          if (Math.abs(scrollDy) > 0.25) {
            onScroll(0, scrollDy);
            const normDt = Math.max(8, Math.min(35, dtMs)) / 16.67;
            const instVy = scrollDy / normDt;
            scrollVelRef.current.vx = 0;
            scrollVelRef.current.vy = scrollVelRef.current.vy * 0.45 + instVy * 0.55;
            scrollVelRef.current.lastTs = now;
          }
          if (!hudLabel) flashHud('Kenar Kaydırma', 650);
        }
        syncRipples();
        return;
      }

      // If Double-Tap & Drag was armed and finger starts gliding >= 4.5px, immediately engage drag!
      if (session.tapDragArmed && activeDragSourceRef.current === null && session.totalTravel >= 4.5) {
        if (tapDragHoldTimerRef.current !== null) {
          window.clearTimeout(tapDragHoldTimerRef.current);
          tapDragHoldTimerRef.current = null;
        }
        engageDrag('tap_drag', 'Çift Dokun & Sürükle', 12);
      }

      const { dx, dy } = scaleRawDeltaToCursor(rawDx, rawDy, dtMs);
      if (dx !== 0 || dy !== 0) {
        queueCursorDelta(dx, dy);
      }
      syncRipples();
      return;
    }

    // ─── 2-FINGER MODE (Pinch-to-Zoom, Laptop Scroll + Axis Lock + Inertia, OR 2-Finger Draw) ───
    if (count === 2 && session.maxFingers === 2) {
      const centroid = computeCentroid();
      const cdx = centroid.x - session.centroidLastX;
      const cdy = centroid.y - session.centroidLastY;
      const cDt = Math.max(4, now - session.centroidLastTs);
      session.centroidLastX = centroid.x;
      session.centroidLastY = centroid.y;
      session.centroidLastTs = now;

      const centroidStep = Math.hypot(cdx, cdy);
      session.totalTravel += centroidStep;
      session.twoFingerTravelAfterStart += centroidStep;

      const currentDist = computeTwoFingerDistance();
      const pinchDeltaFromInitial = currentDist - session.pinchInitialDist;
      const pinchDeltaFromAnchor = currentDist - session.pinchAnchorDist;

      // 1) Decide between Pinch-to-Zoom vs Scroll/Draw if undecided
      if (session.twoFingerSubMode === 'undecided') {
        if (Math.abs(pinchDeltaFromInitial) >= 24 && Math.abs(pinchDeltaFromInitial) > session.twoFingerTravelAfterStart * 1.15) {
          session.twoFingerSubMode = 'pinch';
        } else if (session.twoFingerTravelAfterStart >= 7) {
          session.twoFingerSubMode = tp.twoFingerDrawMode ? 'draw' : 'scroll';
        }
      }

      // 2) Continuous Multi-Step Pinch-to-Zoom
      if (session.twoFingerSubMode === 'pinch') {
        const PINCH_STEP_PX = 34;
        if (Math.abs(pinchDeltaFromAnchor) >= PINCH_STEP_PX) {
          if (pinchDeltaFromAnchor > 0) {
            fireGesture('pinch_out', 'Yakınlaştır (+)');
          } else {
            fireGesture('pinch_in', 'Uzaklaştır (-)');
          }
          // Reset anchor so user can smoothly zoom multiple steps without lifting fingers
          session.pinchAnchorDist = currentDist;
        }
        syncRipples();
        return;
      }

      // 3) 2-Finger Draw / Continuous Press-and-Hold Drag Mode (when toggled ON)
      if (session.twoFingerSubMode === 'draw') {
        if (activeDragSourceRef.current !== 'two_finger_draw') {
          engageDrag('two_finger_draw', '2 Parmak Çizim / Sürükleme', 14);
        }
        const { dx, dy } = scaleRawDeltaToCursor(cdx, cdy, cDt);
        if (dx !== 0 || dy !== 0) {
          queueCursorDelta(dx, dy);
        }
        syncRipples();
        return;
      }

      // 4) True Laptop 2-Finger Scroll (Axis-Locked Vertical/Horizontal + Kinetic Velocity Feed)
      if (session.twoFingerSubMode === 'scroll') {
        session.scrollAccumX += cdx;
        session.scrollAccumY += cdy;

        if (session.scrollAxisLock === 'none' && Math.hypot(session.scrollAccumX, session.scrollAccumY) >= 8) {
          const ax = Math.abs(session.scrollAccumX);
          const ay = Math.abs(session.scrollAccumY);
          if (ay > ax * 1.45) {
            session.scrollAxisLock = 'y';
          } else if (ax > ay * 1.45) {
            session.scrollAxisLock = 'x';
          } else {
            session.scrollAxisLock = 'free';
          }
        } else if (session.scrollAxisLock === 'y' && Math.abs(cdx) > Math.abs(cdy) * 1.9 && Math.abs(cdx) > 8) {
          session.scrollAxisLock = 'free';
        } else if (session.scrollAxisLock === 'x' && Math.abs(cdy) > Math.abs(cdx) * 1.9 && Math.abs(cdy) > 8) {
          session.scrollAxisLock = 'free';
        }

        const dir = tp.naturalScroll ? -1 : 1;
        const speedMult = tp.scrollSpeed * 1.55;
        let outDx = session.scrollAxisLock === 'y' ? 0 : cdx * speedMult * dir;
        let outDy = session.scrollAxisLock === 'x' ? 0 : cdy * speedMult * dir;

        // Slight acceleration for fast 2-finger flicks
        const flickBoost = Math.min(2.1, 1 + centroidStep * 0.025);
        outDx *= flickBoost;
        outDy *= flickBoost;

        if (Math.abs(outDx) > 0.25 || Math.abs(outDy) > 0.25) {
          onScroll(outDx, outDy);
          const normDt = Math.max(8, Math.min(35, cDt)) / 16.67;
          const instVx = outDx / normDt;
          const instVy = outDy / normDt;
          scrollVelRef.current.vx = scrollVelRef.current.vx * 0.42 + instVx * 0.58;
          scrollVelRef.current.vy = scrollVelRef.current.vy * 0.42 + instVy * 0.58;
          scrollVelRef.current.lastTs = now;
        }
      }

      syncRipples();
      return;
    }

    // ─── 3-FINGER MODE (MacBook 3-Finger Drag OR Directional Swipes) ───
    if (count === 3 && session.maxFingers === 3) {
      const centroid = computeCentroid();
      const cdx = centroid.x - session.centroidLastX;
      const cdy = centroid.y - session.centroidLastY;
      const cDt = Math.max(4, now - session.centroidLastTs);
      session.centroidLastX = centroid.x;
      session.centroidLastY = centroid.y;
      session.centroidLastTs = now;
      session.totalTravel += Math.hypot(cdx, cdy);

      if (tp.threeFingerDrag) {
        if (!session.threeFingerDragEngaged && session.totalTravel >= 6) {
          session.threeFingerDragEngaged = true;
          engageDrag('three_finger_drag', '3 Parmak Sürükleme (MacBook)', 14);
        }
        if (session.threeFingerDragEngaged) {
          const { dx, dy } = scaleRawDeltaToCursor(cdx, cdy, cDt);
          if (dx !== 0 || dy !== 0) {
            queueCursorDelta(dx, dy);
          }
        }
        syncRipples();
        return;
      }

      // Standard 3-finger directional swipes
      if (!session.swipeTriggered) {
        const totalDx = centroid.x - session.centroidStartX;
        const totalDy = centroid.y - session.centroidStartY;
        const SWIPE_THRESHOLD = 42;
        if (Math.hypot(totalDx, totalDy) >= SWIPE_THRESHOLD) {
          session.swipeTriggered = true;
          if (Math.abs(totalDx) > Math.abs(totalDy)) {
            fireGesture(totalDx > 0 ? 'swipe_3_right' : 'swipe_3_left');
          } else {
            fireGesture(totalDy > 0 ? 'swipe_3_down' : 'swipe_3_up');
          }
        }
      }
      syncRipples();
      return;
    }

    // ─── 4-FINGER MODE (Workspace / Media Swipes) ───
    if (count >= 4 && !session.swipeTriggered) {
      const centroid = computeCentroid();
      const totalDx = centroid.x - session.centroidStartX;
      const totalDy = centroid.y - session.centroidStartY;
      session.totalTravel += Math.hypot(rawDx, rawDy);
      if (Math.abs(totalDx) >= 44 && Math.abs(totalDx) > Math.abs(totalDy) * 1.15) {
        session.swipeTriggered = true;
        fireGesture(totalDx > 0 ? 'swipe_4_right' : 'swipe_4_left');
      }
      syncRipples();
    }
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (ignoredPointersRef.current.has(e.pointerId)) {
      ignoredPointersRef.current.delete(e.pointerId);
      return;
    }
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.delete(e.pointerId);

    const remaining = pointersRef.current.size;
    const session = gestureSessionRef.current;

    // Release 2-finger draw when fewer than 2 fingers remain
    if (activeDragSourceRef.current === 'two_finger_draw' && remaining < 2) {
      releaseDrag('two_finger_draw');
      flashHud('Bırakıldı', 650);
    }

    // Release 3-finger MacBook drag when all fingers lift (or drop below 2)
    if (activeDragSourceRef.current === 'three_finger_drag' && remaining < 2) {
      releaseDrag('three_finger_drag');
      flashHud('3 Parmak Bırakıldı', 650);
    }

    // All fingers lifted from the glass surface
    if (remaining === 0) {
      const now = performance.now();
      const elapsed = now - session.startTime;

      if (tapDragHoldTimerRef.current !== null) {
        window.clearTimeout(tapDragHoldTimerRef.current);
        tapDragHoldTimerRef.current = null;
      }

      // Edge scroll release → optional kinetic inertia
      if (session.edgeScrollActive) {
        setEdgeScrollUi(false);
        if (session.totalTravel >= 6) {
          startScrollInertia();
        }
      }

      // 2-Finger laptop scroll release → smooth kinetic inertia coast!
      if (session.maxFingers === 2 && session.twoFingerSubMode === 'scroll') {
        startScrollInertia();
      }

      // Handle Tap-and-Drag release (with optional Edge Continuation grace window)
      if (activeDragSourceRef.current === 'tap_drag') {
        if (tp.dragLockContinuation && session.totalTravel >= 6) {
          dragContinuePendingRef.current = true;
          flashHud('Sürükleme devamı aktif...', 420);
          if (dragContinueTimerRef.current !== null) {
            window.clearTimeout(dragContinueTimerRef.current);
          }
          dragContinueTimerRef.current = window.setTimeout(() => {
            dragContinueTimerRef.current = null;
            if (dragContinuePendingRef.current && activeDragSourceRef.current === 'tap_drag') {
              releaseDrag('tap_drag');
            }
          }, 400);
        } else {
          releaseDrag('tap_drag');
        }
      } else {
        // Evaluate clean multi-finger & single-finger taps
        const isTapTiming =
          session.maxFingers === 1 ? elapsed <= 245 : elapsed <= 310;
        const isTapTravel =
          session.maxFingers === 1
            ? session.totalTravel <= 11
            : session.maxFingers === 2
              ? session.totalTravel <= 18 && session.twoFingerSubMode !== 'pinch'
              : session.totalTravel <= 22;

        if (!session.swipeTriggered && isTapTiming && isTapTravel) {
          if (session.maxFingers === 1) {
            // If user tapped quickly while a drag-lock was active, unlock & drop cleanly
            if (activeDragSourceRef.current === 'drag_lock') {
              releaseDrag('drag_lock');
              flashHud('Sürükleme Kilidi Kapandı', 800);
            } else if (session.startedInRightClickCorner) {
              // Physical bottom-right corner laptop right-click
              const rightAction = settings.touchMappings.tap_2 !== 'none' ? settings.touchMappings.tap_2 : 'right_click';
              triggerHaptic(tp.hapticFeedback, [10, 18, 10]);
              flashHud('Sağ Tık (Köşe)');
              onTriggerAction(rightAction, 'touchpad', 'Sağ Tık (Köşe)');
              lastSingleTapRef.current = null;
            } else if (tp.tapToClick) {
              if (session.tapDragArmed) {
                // Fast 2nd tap without drag → fires second crisp left click (native double-click!)
                lastSingleTapRef.current = null;
                fireGesture('tap_1', 'Çift Tık');
              } else {
                lastSingleTapRef.current = { ts: now, x: e.clientX, y: e.clientY };
                fireGesture('tap_1');
              }
            }
          } else if (session.maxFingers === 2 && tp.tapToClick) {
            lastSingleTapRef.current = null;
            fireGesture('tap_2');
          } else if (session.maxFingers === 3 && tp.tapToClick) {
            lastSingleTapRef.current = null;
            fireGesture('tap_3');
          } else if (session.maxFingers >= 4 && tp.tapToClick) {
            lastSingleTapRef.current = null;
            fireGesture('tap_4');
          }
        } else if (session.totalTravel > 12) {
          lastSingleTapRef.current = null;
        }
      }

      // Reset session cleanly
      session.maxFingers = 0;
      session.swipeTriggered = false;
      session.totalTravel = 0;
      session.twoFingerSubMode = 'undecided';
      session.scrollAxisLock = 'none';
      session.scrollAccumX = 0;
      session.scrollAccumY = 0;
      session.edgeScrollActive = false;
      session.startedInRightClickCorner = false;
      session.tapDragArmed = false;
      session.twoFingerTravelAfterStart = 0;
      session.threeFingerDragEngaged = false;
    }

    syncRipples();
  };

  // ─── Physical Laptop Bottom Left Mouse Button (Supports Tap Click AND Hold-to-Drag with Thumb!) ───
  const handleLeftMouseButtonDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    stopScrollInertia();
    leftBtnPressedRef.current = true;
    leftBtnPointerIdRef.current = e.pointerId;
    setLeftButtonDownUi(true);

    // If a finger is already on the glass surface, engage drag immediately!
    if (pointersRef.current.size > 0) {
      engageDrag('left_button', 'Sürükle & Bırak (Sol Tuş)', 12);
      return;
    }

    // Otherwise engage hold-to-drag if button stays held >= 145ms
    if (leftBtnHoldTimerRef.current !== null) {
      window.clearTimeout(leftBtnHoldTimerRef.current);
    }
    leftBtnHoldTimerRef.current = window.setTimeout(() => {
      leftBtnHoldTimerRef.current = null;
      if (leftBtnPressedRef.current) {
        engageDrag('left_button', 'Sol Tuş Basılı (Sürükle)', 12);
      }
    }, 145);
  };

  const handleLeftMouseButtonUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (leftBtnPointerIdRef.current !== null && leftBtnPointerIdRef.current !== e.pointerId) return;
    leftBtnPressedRef.current = false;
    leftBtnPointerIdRef.current = null;
    setLeftButtonDownUi(false);

    if (leftBtnHoldTimerRef.current !== null) {
      window.clearTimeout(leftBtnHoldTimerRef.current);
      leftBtnHoldTimerRef.current = null;
    }

    if (activeDragSourceRef.current === 'left_button') {
      releaseDrag('left_button');
      flashHud('Bırakıldı', 650);
    } else if (activeDragSourceRef.current === 'drag_lock') {
      releaseDrag('drag_lock');
      flashHud('Sürükleme Kilidi Kapandı', 800);
    } else {
      triggerHaptic(tp.hapticFeedback, 12);
      flashHud('Sol Tık', 700);
      onTriggerAction('left_click', 'touchpad', 'Sol Tık');
    }
  };

  const handleToggleDragLock = () => {
    if (activeDragSourceRef.current === 'drag_lock') {
      releaseDrag('drag_lock');
      flashHud('Sürükleme Kilidi Kapandı', 850);
    } else {
      engageDrag('drag_lock', 'Sürükleme Kilidi Açık', 16);
    }
  };

  const handleRightMouseButtonClick = () => {
    triggerHaptic(tp.hapticFeedback, [10, 18, 10]);
    flashHud('Sağ Tık', 800);
    onTriggerAction('right_click', 'touchpad', 'Sağ Tık');
  };

  const handleTextSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = textDraft.trim();
    if (!cleaned) return;
    onSendText(cleaned);
    setTextDraft('');
    flashHud('Metin gönderildi');
  };

  const isDragActive = activeDragUi !== null;
  const isDragLockActive = activeDragUi === 'drag_lock';

  return (
    <div className="flex flex-col gap-3 w-full">
      {/* Main Precision Laptop Glass Trackpad */}
      <div
        ref={padRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onContextMenu={(e) => e.preventDefault()}
        className={`relative w-full h-[56vh] min-h-[340px] max-h-[600px] rounded-2xl border select-none touch-none overflow-hidden transition-colors shadow-inner ${
          isDragActive
            ? 'bg-gradient-to-b from-[#0E1815] to-[#0A110F] border-emerald-500/65 shadow-[inset_0_0_32px_rgba(16,185,129,0.14)]'
            : 'bg-gradient-to-b from-[#171B22] to-[#11141A] border-[#29303D]'
        }`}
      >
        {/* Subtle Precision Trackpad Micro-Grid */}
        <div
          className="absolute inset-0 pointer-events-none opacity-25"
          style={{
            backgroundImage: 'radial-gradient(rgba(148,163,184,0.38) 1px, transparent 1px)',
            backgroundSize: '26px 26px',
          }}
        />

        {/* Optional Right-Edge Vertical Scroll Strip */}
        {tp.edgeScroll && (
          <div
            className={`absolute top-3 bottom-3 right-0 w-[11%] max-w-[44px] border-l pointer-events-none flex flex-col items-center justify-center gap-1 transition-colors ${
              edgeScrollUi
                ? 'border-cyan-400/55 bg-cyan-500/12 text-cyan-300'
                : 'border-white/10 bg-white/[0.02] text-slate-500/55'
            }`}
          >
            <span className="text-[10px] font-mono leading-none">▲</span>
            <span className="w-[2px] h-10 rounded-full bg-current opacity-40" />
            <span className="text-[10px] font-mono leading-none">▼</span>
          </div>
        )}

        {/* Optional Bottom-Right Corner Click Zone Etching (Real Laptop Clickpad Cue) */}
        {tp.bottomRightClickZone && (
          <div className="absolute right-0 bottom-0 w-[32%] h-[28%] border-t border-l border-white/[0.07] rounded-tl-xl pointer-events-none flex items-end justify-end p-2.5">
            <span className="text-[10px] font-medium tracking-wide text-slate-500/55 select-none">
              Sağ Tık
            </span>
          </div>
        )}

        {/* Top-Center Live Mechanic HUD */}
        <div className="absolute top-3 left-1/2 -translate-x-1/2 pointer-events-none z-10 flex items-center gap-2">
          {hudLabel ? (
            <div
              className={`px-3 py-1 rounded-full backdrop-blur-md border text-xs font-semibold tracking-tight whitespace-nowrap shadow-sm ${
                isDragActive
                  ? 'bg-emerald-950/85 border-emerald-400/50 text-emerald-200'
                  : 'bg-[#0B0E13]/85 border-white/12 text-slate-100'
              }`}
            >
              {hudLabel}
            </div>
          ) : isDragActive ? (
            <div className="px-3 py-1 rounded-full bg-emerald-950/85 border border-emerald-400/45 text-emerald-200 text-xs font-semibold whitespace-nowrap">
              {isDragLockActive ? 'Sürükleme Kilidi Aktif' : 'Sürükleniyor...'}
            </div>
          ) : inertiaActiveUi ? (
            <div className="px-2.5 py-0.5 rounded-full bg-cyan-950/75 border border-cyan-400/35 text-cyan-200 text-[11px] font-medium whitespace-nowrap">
              Akıcı Kaydırma
            </div>
          ) : null}
        </div>

        {/* Center Subtle Laptop Guide (Visible only when idle) */}
        {fingerCount === 0 && !isDragActive && (
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-6 text-center">
            <div className="w-10 h-10 rounded-xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-slate-400 mb-2.5">
              <MousePointerClick className="w-4 h-4" />
            </div>
            <p className="text-xs sm:text-sm font-medium text-slate-300/80">
              {tp.twoFingerDrawMode
                ? '1 Parmak: İmleç · 2 Parmak: Çizim / Sürükle'
                : '1 Parmak: İmleç · 2 Parmak: Kaydır & Zoom'}
            </p>
            <p className="text-[11px] text-slate-500 mt-1 max-w-sm leading-relaxed">
              {tp.tapAndDrag ? 'Çift dokun-sürükle ile taşı' : 'Sol tuşa basılı tutarak sürükle'}
              {' · '}
              {tp.threeFingerDrag ? '3 parmak: MacBook sürükleme' : '3 parmak kaydır: Sistem kısayolları'}
            </p>
          </div>
        )}

        {/* Active Touch Contact Ripples */}
        {ripples.map((r) => (
          <div
            key={r.id}
            style={{ transform: `translate3d(${r.x - 24}px, ${r.y - 24}px, 0)` }}
            className={`absolute top-0 left-0 w-12 h-12 rounded-full border-2 pointer-events-none flex items-center justify-center transition-colors ${
              isDragActive
                ? 'border-emerald-400 bg-emerald-400/20'
                : edgeScrollUi || (fingerCount === 2 && !tp.twoFingerDrawMode)
                  ? 'border-cyan-400 bg-cyan-400/18'
                  : 'border-emerald-300/80 bg-emerald-400/12'
            }`}
          >
            <div
              className={`w-2 h-2 rounded-full ${
                edgeScrollUi || (fingerCount === 2 && !tp.twoFingerDrawMode) ? 'bg-cyan-300' : 'bg-emerald-300'
              }`}
            />
          </div>
        ))}

        {/* Bottom-Left Compact In-Pad Controls (Instant Mode Switch + Keyboard + Settings) */}
        <div className="absolute bottom-3 left-3 flex flex-wrap items-center gap-1.5 z-10 max-w-[66%]">
          {onUpdateTouchpadSettings && (
            <button
              type="button"
              onClick={() => {
                const nextDraw = !tp.twoFingerDrawMode;
                onUpdateTouchpadSettings({ twoFingerDrawMode: nextDraw });
                triggerHaptic(tp.hapticFeedback, 10);
                flashHud(nextDraw ? '2 Parmak: Çizim / Sürükle' : '2 Parmak: Laptop Kaydırma');
              }}
              className={`min-h-[34px] px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer backdrop-blur-md ${
                tp.twoFingerDrawMode
                  ? 'bg-emerald-600/90 border-emerald-400/60 text-white'
                  : 'bg-[#0B0E13]/80 border-white/10 text-slate-200 hover:border-cyan-400/50'
              }`}
            >
              {tp.twoFingerDrawMode ? (
                <>
                  <PenTool className="w-3.5 h-3.5" />
                  <span>2P: Çizim</span>
                </>
              ) : (
                <>
                  <ScrollText className="w-3.5 h-3.5 text-cyan-400" />
                  <span>2P: Kaydır</span>
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowKeyboard((v) => !v)}
            className={`min-h-[34px] px-2.5 py-1.5 rounded-xl border text-[11px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer backdrop-blur-md ${
              showKeyboard
                ? 'bg-emerald-600 border-emerald-500 text-white'
                : 'bg-[#0B0E13]/80 border-white/10 text-slate-200 hover:border-slate-500'
            }`}
          >
            <Keyboard className="w-3.5 h-3.5" />
            <span>Klavye</span>
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="min-h-[34px] px-2.5 py-1.5 rounded-xl bg-[#0B0E13]/80 border border-white/10 text-[11px] font-medium text-slate-200 hover:border-slate-500 flex items-center gap-1.5 transition-colors cursor-pointer backdrop-blur-md"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Ayarlar</span>
          </button>
        </div>
      </div>

      {/* Physical Laptop Mouse Buttons Row (Hold Left + Glide on Pad = True 2-Handed Drag!) */}
      {tp.showMouseButtons && (
        <div className="grid grid-cols-12 gap-2">
          <button
            type="button"
            onPointerDown={handleLeftMouseButtonDown}
            onPointerUp={handleLeftMouseButtonUp}
            onPointerCancel={handleLeftMouseButtonUp}
            onContextMenu={(e) => e.preventDefault()}
            className={`col-span-5 min-h-[50px] rounded-xl border text-sm font-semibold transition-all cursor-pointer select-none touch-none flex flex-col items-center justify-center leading-tight ${
              leftButtonDownUi || activeDragUi === 'left_button'
                ? 'bg-emerald-600 border-emerald-400 text-white scale-[0.99]'
                : 'bg-white dark:bg-[#171A21] border-slate-200 dark:border-[#282E3A] text-slate-800 dark:text-slate-100 hover:border-emerald-500/60'
            }`}
          >
            <span>Sol Tık</span>
            <span
              className={`text-[10px] font-normal ${
                leftButtonDownUi || activeDragUi === 'left_button'
                  ? 'text-emerald-100'
                  : 'text-slate-400 dark:text-slate-500'
              }`}
            >
              Basılı tut + sürükle
            </span>
          </button>

          <button
            type="button"
            onClick={handleToggleDragLock}
            title="Tek elle sürüklemek için basılı tutma kilidini aç/kapa"
            className={`col-span-2 min-h-[50px] rounded-xl border text-[11px] font-semibold transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
              isDragLockActive
                ? 'bg-emerald-600 border-emerald-400 text-white'
                : 'bg-white dark:bg-[#171A21] border-slate-200 dark:border-[#282E3A] text-slate-600 dark:text-slate-300 hover:border-emerald-500/60'
            }`}
          >
            {isDragLockActive ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5 opacity-75" />}
            <span>{isDragLockActive ? 'Kilitli' : 'Kilit'}</span>
          </button>

          <button
            type="button"
            onClick={handleRightMouseButtonClick}
            onContextMenu={(e) => e.preventDefault()}
            className="col-span-5 min-h-[50px] rounded-xl bg-white dark:bg-[#171A21] border border-slate-200 dark:border-[#282E3A] text-sm font-semibold text-slate-800 dark:text-slate-100 hover:border-emerald-500/60 active:scale-[0.99] transition-all cursor-pointer flex flex-col items-center justify-center leading-tight"
          >
            <span>Sağ Tık</span>
            <span className="text-[10px] font-normal text-slate-400 dark:text-slate-500">Bağlam menüsü</span>
          </button>
        </div>
      )}

      {/* Remote Text / Keyboard Input Drawer */}
      {showKeyboard && (
        <form
          onSubmit={handleTextSubmit}
          className="flex items-center gap-2 p-2.5 rounded-xl bg-white dark:bg-[#171A21] border border-slate-200 dark:border-[#282E3A]"
        >
          <input
            type="text"
            value={textDraft}
            onChange={(e) => setTextDraft(e.target.value)}
            placeholder="Tablete gönderilecek metni yazın..."
            className="flex-1 min-h-[42px] px-3 rounded-lg bg-slate-100 dark:bg-[#0E1013] border border-slate-200 dark:border-[#2A303C] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
          />
          <button
            type="submit"
            className="min-h-[42px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            Gönder
          </button>
        </form>
      )}

      {/* Quick Gesture Shortcuts Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {(
          [
            { id: 'swipe_3_up', title: '3 Parmak ↑' },
            { id: 'swipe_3_down', title: '3 Parmak ↓' },
            { id: 'swipe_3_left', title: '3 Parmak ←' },
            { id: 'swipe_3_right', title: '3 Parmak →' },
          ] as Array<{ id: TouchGestureId; title: string }>
        ).map((item) => {
          const actionId = settings.touchMappings[item.id];
          const def = getActionDefinition(actionId);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => fireGesture(item.id)}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-[#171A21] border border-slate-200 dark:border-[#282E3A] hover:border-emerald-500/50 text-left transition-colors cursor-pointer"
            >
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{item.title}</div>
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">{def.label}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
});
