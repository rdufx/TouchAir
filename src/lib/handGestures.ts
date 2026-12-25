import type { HandGestureId } from '../types/control';

export interface NormalizedLandmark {
  x: number;
  y: number;
  z: number;
}

export const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [13, 17],
  [17, 18],
  [18, 19],
  [19, 20],
  [0, 17],
];

export interface HandDetectionResult {
  gesture: HandGestureId | 'pointing' | null;
  confidence: number;
  isPointing: boolean;
  isPinching: boolean;
  isTwoFingerDraw: boolean;
  isRockSign: boolean;
  isFourFingers: boolean;
  isShaka: boolean;
  isNahSign: boolean;
  pinchRatio: number;
  indexTip: { x: number; y: number };
  pinchPoint: { x: number; y: number };
  twoFingerPoint: { x: number; y: number };
  palmCenter: { x: number; y: number };
  extendedCount: number;
}

export type SecondaryHandMode = 'victory_play_pause' | 'volume_caliper' | 'none';

export interface SecondaryHandDetectionResult {
  mode: SecondaryHandMode;
  volumePercent: number; // 0..100 mapped from thumb-index distance
  thumbIndexRatio: number;
  thumbTip: { x: number; y: number };
  indexTip: { x: number; y: number };
  palmCenter: { x: number; y: number };
}

function dist2D(a: NormalizedLandmark, b: NormalizedLandmark): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

function isFingerExtended(
  landmarks: NormalizedLandmark[],
  mcpIdx: number,
  pipIdx: number,
  tipIdx: number,
  pipFactor = 1.07,
  mcpFactor = 1.18
): boolean {
  const wrist = landmarks[0];
  const mcp = landmarks[mcpIdx];
  const pip = landmarks[pipIdx];
  const tip = landmarks[tipIdx];

  const distTip = dist2D(wrist, tip);
  const distPip = dist2D(wrist, pip);
  const distMcp = dist2D(wrist, mcp);

  return distTip > distPip * pipFactor && distTip > distMcp * mcpFactor;
}

function isThumbExtended(landmarks: NormalizedLandmark[], spreadFactor = 0.58): boolean {
  const wrist = landmarks[0];
  const indexMcp = landmarks[5];
  const pinkyMcp = landmarks[17];
  const thumbMcp = landmarks[2];
  const thumbIp = landmarks[3];
  const thumbTip = landmarks[4];

  const palmWidth = Math.max(dist2D(indexMcp, pinkyMcp), 0.04);
  const tipToIndexMcp = dist2D(thumbTip, indexMcp);
  const tipToWrist = dist2D(thumbTip, wrist);
  const ipToWrist = dist2D(thumbIp, wrist);
  const mcpToWrist = dist2D(thumbMcp, wrist);

  return tipToIndexMcp > palmWidth * spreadFactor && tipToWrist > ipToWrist * 1.03 && tipToWrist > mcpToWrist * 1.1;
}

/**
 * Checks whether a hand is holding the Rock sign (index + pinky up, middle + ring curled)
 * with generous hold hysteresis so Two-Hand Mode stays rock-solid while active.
 */
export function isHandMakingRockSign(landmarks: NormalizedLandmark[], wasRockSign = false): boolean {
  const indexUp = wasRockSign
    ? isFingerExtended(landmarks, 5, 6, 8, 0.97, 1.05)
    : isFingerExtended(landmarks, 5, 6, 8, 1.05, 1.16);
  const pinkyUp = wasRockSign
    ? isFingerExtended(landmarks, 17, 18, 20, 0.95, 1.04)
    : isFingerExtended(landmarks, 17, 18, 20, 1.04, 1.14);
  const middleUp = wasRockSign
    ? isFingerExtended(landmarks, 9, 10, 12, 1.17, 1.3)
    : isFingerExtended(landmarks, 9, 10, 12, 1.07, 1.18);
  const ringUp = wasRockSign
    ? isFingerExtended(landmarks, 13, 14, 16, 1.17, 1.3)
    : isFingerExtended(landmarks, 13, 14, 16, 1.07, 1.18);

  return indexUp && pinkyUp && !middleUp && !ringUp;
}

/**
 * Checks whether a hand is holding Four Fingers up (index + middle + ring + pinky extended, thumb tucked)
 * with hold hysteresis so 4-Finger Two-Hand Zoom Mode stays super steady.
 */
export function isHandMakingFourFingers(landmarks: NormalizedLandmark[], wasFourFingers = false): boolean {
  const wrist = landmarks[0];
  const thumbMcp = landmarks[2];
  const thumbTip = landmarks[4];
  const indexMcp = landmarks[5];
  const pinkyMcp = landmarks[17];
  const palmWidth = Math.max(dist2D(indexMcp, pinkyMcp), 0.04);

  const pipF = wasFourFingers ? 0.96 : 1.04;
  const mcpF = wasFourFingers ? 1.04 : 1.14;
  const indexUp = isFingerExtended(landmarks, 5, 6, 8, pipF, mcpF);
  const middleUp = isFingerExtended(landmarks, 9, 10, 12, pipF, mcpF);
  const ringUp = isFingerExtended(landmarks, 13, 14, 16, pipF, mcpF);
  const pinkyUp = isFingerExtended(landmarks, 17, 18, 20, wasFourFingers ? 0.94 : 1.02, wasFourFingers ? 1.02 : 1.12);

  // Thumb is tucked (4-finger pose) whenever folded across palm or not splayed wide out to the side
  const thumbTuckedAcrossPalm =
    dist2D(thumbTip, pinkyMcp) < palmWidth * (wasFourFingers ? 1.24 : 1.14) ||
    dist2D(thumbTip, wrist) < dist2D(thumbMcp, wrist) * 1.15;
  const thumbWideOpen = !thumbTuckedAcrossPalm && isThumbExtended(landmarks, wasFourFingers ? 0.88 : 0.74);

  return indexUp && middleUp && ringUp && pinkyUp && !thumbWideOpen;
}

/**
 * Checks whether a hand is making the Shaka sign (Thumb + Pinky open, Index + Middle + Ring curled)
 * with generous hold hysteresis so the Tablet Auto-Unlock gate stays rock-solid.
 */
export function isHandMakingShaka(landmarks: NormalizedLandmark[], wasShaka = false): boolean {
  const wrist = landmarks[0];
  const indexMcp = landmarks[5];
  const pinkyMcp = landmarks[17];
  const thumbMcp = landmarks[2];
  const thumbTip = landmarks[4];
  const palmWidth = Math.max(dist2D(indexMcp, pinkyMcp), 0.04);
  const thumbSpread = dist2D(thumbTip, indexMcp) > palmWidth * (wasShaka ? 0.42 : 0.50);
  const thumbOutFromBase = dist2D(thumbTip, wrist) > dist2D(thumbMcp, wrist) * (wasShaka ? 1.03 : 1.08);
  const thumbUp = thumbSpread && thumbOutFromBase;

  const pinkyUp = wasShaka
    ? isFingerExtended(landmarks, 17, 18, 20, 0.93, 1.02)
    : isFingerExtended(landmarks, 17, 18, 20, 1.02, 1.12);
  const indexUp = wasShaka
    ? isFingerExtended(landmarks, 5, 6, 8, 1.18, 1.32)
    : isFingerExtended(landmarks, 5, 6, 8, 1.08, 1.19);
  const middleUp = wasShaka
    ? isFingerExtended(landmarks, 9, 10, 12, 1.18, 1.32)
    : isFingerExtended(landmarks, 9, 10, 12, 1.08, 1.19);
  const ringUp = wasShaka
    ? isFingerExtended(landmarks, 13, 14, 16, 1.18, 1.32)
    : isFingerExtended(landmarks, 13, 14, 16, 1.08, 1.19);

  return thumbUp && pinkyUp && !indexUp && !middleUp && !ringUp;
}

/**
 * Checks whether a hand is making a clean Victory sign (Index + Middle open, Ring + Pinky curled).
 */
export function isHandMakingVictory(landmarks: NormalizedLandmark[], wasVictory = false): boolean {
  const indexUp = wasVictory
    ? isFingerExtended(landmarks, 5, 6, 8, 0.96, 1.04)
    : isFingerExtended(landmarks, 5, 6, 8, 1.05, 1.16);
  const middleUp = wasVictory
    ? isFingerExtended(landmarks, 9, 10, 12, 0.96, 1.04)
    : isFingerExtended(landmarks, 9, 10, 12, 1.05, 1.16);
  const ringUp = wasVictory
    ? isFingerExtended(landmarks, 13, 14, 16, 1.17, 1.3)
    : isFingerExtended(landmarks, 13, 14, 16, 1.07, 1.18);
  const pinkyUp = wasVictory
    ? isFingerExtended(landmarks, 17, 18, 20, 1.17, 1.3)
    : isFingerExtended(landmarks, 17, 18, 20, 1.07, 1.18);

  return indexUp && middleUp && !ringUp && !pinkyUp;
}

/**
 * Checks whether a hand is making the iconic "Nah" (fig) gesture:
 * - All 4 fingers (Index, Middle, Ring, Pinky) curled tightly into a fist
 * - Thumb tip (4) wedged directly between Index PIP (6) and Middle PIP (10), peeking out
 *   of the index-middle knuckle gap (distinct from a normal closed fist where the thumb rests
 *   outside the index finger or wraps down across the lower curled fingertips).
 */
export function isHandMakingNahSign(landmarks: NormalizedLandmark[]): boolean {
  const indexUp = isFingerExtended(landmarks, 5, 6, 8, 1.06, 1.16);
  const middleUp = isFingerExtended(landmarks, 9, 10, 12, 1.06, 1.16);
  const ringUp = isFingerExtended(landmarks, 13, 14, 16, 1.06, 1.16);
  const pinkyUp = isFingerExtended(landmarks, 17, 18, 20, 1.06, 1.16);
  if (indexUp || middleUp || ringUp || pinkyUp) return false;

  const wrist = landmarks[0];
  const thumbTip = landmarks[4];
  const indexMcp = landmarks[5];
  const indexPip = landmarks[6];
  const middleMcp = landmarks[9];
  const middlePip = landmarks[10];
  const middleTip = landmarks[12];
  const ringTip = landmarks[16];
  const pinkyMcp = landmarks[17];

  const palmWidth = Math.max(dist2D(indexMcp, pinkyMcp), 0.04);
  const palmScale = Math.max(dist2D(wrist, middleMcp), palmWidth, 0.05);

  // Thumb must be tucked in (not sticking out sideways like thumbs-up/down)
  if (dist2D(thumbTip, indexMcp) > palmWidth * 0.82) return false;

  // Midpoint of the index-middle PIP wedge
  const gapX = (indexPip.x + middlePip.x) * 0.5;
  const gapY = (indexPip.y + middlePip.y) * 0.5;
  const distToGap = Math.hypot(thumbTip.x - gapX, thumbTip.y - gapY) / palmScale;
  if (distToGap > 0.36) return false;

  // Thumb tip must be close to BOTH index PIP and middle PIP
  const distIndexPip = dist2D(thumbTip, indexPip) / palmScale;
  const distMiddlePip = dist2D(thumbTip, middlePip) / palmScale;
  if (distIndexPip > 0.46 || distMiddlePip > 0.46) return false;

  // Lateral projection along knuckle axis (indexMcp -> pinkyMcp) must sit in the index-middle slot [0.12 .. 0.64]
  const ax = pinkyMcp.x - indexMcp.x;
  const ay = pinkyMcp.y - indexMcp.y;
  const aLenSq = Math.max(ax * ax + ay * ay, 1e-5);
  const tKnuckle = ((thumbTip.x - indexMcp.x) * ax + (thumbTip.y - indexMcp.y) * ay) / aLenSq;
  if (tKnuckle < 0.12 || tKnuckle > 0.64) return false;

  // Projection specifically along indexPip -> middlePip
  const vx = middlePip.x - indexPip.x;
  const vy = middlePip.y - indexPip.y;
  const vLenSq = Math.max(vx * vx + vy * vy, 1e-5);
  const tPip = ((thumbTip.x - indexPip.x) * vx + (thumbTip.y - indexPip.y) * vy) / vLenSq;
  if (tPip < 0.04 || tPip > 1.08) return false;

  // Distinguish from normal fist where thumb wraps low over the curled middle/ring fingertips
  const distToLowerTips = Math.min(dist2D(thumbTip, middleTip), dist2D(thumbTip, ringTip)) / palmScale;
  if (distToGap > distToLowerTips + 0.08) return false;

  return true;
}

export function classifyHandLandmarks(
  landmarks: NormalizedLandmark[],
  wasPinching = false,
  wasTwoFingerDraw = false,
  wasRockSign = false,
  wasFourFingers = false,
  wasShaka = false
): HandDetectionResult {
  const wrist = landmarks[0];
  const thumbTip = landmarks[4];
  const thumbIp = landmarks[3];
  const thumbMcp = landmarks[2];
  const indexMcp = landmarks[5];
  const indexTip = landmarks[8];
  const middleMcp = landmarks[9];
  const middleTip = landmarks[12];
  const pinkyMcp = landmarks[17];

  const palmScale = Math.max(dist2D(wrist, middleMcp), dist2D(indexMcp, pinkyMcp), 0.05);
  const pinchDist = dist2D(thumbTip, indexTip) / palmScale;

  const thumbOpen = isThumbExtended(landmarks);
  const indexOpen = isFingerExtended(landmarks, 5, 6, 8);
  const middleOpen = isFingerExtended(landmarks, 9, 10, 12);
  const ringOpen = isFingerExtended(landmarks, 13, 14, 16);
  const pinkyOpen = isFingerExtended(landmarks, 17, 18, 20);

  // Generous hysteresis for pure continuous Victory (2-finger) drag/draw/left-right swipe
  const indexOpenRelaxed = wasTwoFingerDraw ? isFingerExtended(landmarks, 5, 6, 8, 0.96, 1.03) : indexOpen;
  const middleOpenRelaxed = wasTwoFingerDraw ? isFingerExtended(landmarks, 9, 10, 12, 0.96, 1.03) : middleOpen;
  const ringOpenStrict = wasTwoFingerDraw ? isFingerExtended(landmarks, 13, 14, 16, 1.18, 1.32) : ringOpen;
  const pinkyOpenStrict = wasTwoFingerDraw ? isFingerExtended(landmarks, 17, 18, 20, 1.18, 1.32) : pinkyOpen;

  const extendedCount = [thumbOpen, indexOpen, middleOpen, ringOpen, pinkyOpen].filter(Boolean).length;

  const palmCenter = {
    x: (wrist.x + indexMcp.x + middleMcp.x + pinkyMcp.x) / 4,
    y: (wrist.y + indexMcp.y + middleMcp.y + pinkyMcp.y) / 4,
  };

  const pinchPoint = {
    x: (thumbTip.x + indexTip.x) * 0.5,
    y: (thumbTip.y + indexTip.y) * 0.5,
  };

  const twoFingerPoint = {
    x: (indexTip.x + middleTip.x) * 0.5,
    y: (indexTip.y + middleTip.y) * 0.5,
  };

  const isRockSign = isHandMakingRockSign(landmarks, wasRockSign);
  const isShaka = !isRockSign && isHandMakingShaka(landmarks, wasShaka);
  const isFourFingers = !isRockSign && !isShaka && isHandMakingFourFingers(landmarks, wasFourFingers);
  const isNahSign = !isRockSign && !isShaka && !isFourFingers && isHandMakingNahSign(landmarks);
  const isClosedFistPose = !indexOpen && !middleOpen && !ringOpen && !pinkyOpen && !thumbOpen;
  const twoFingerPoseActive = indexOpenRelaxed && middleOpenRelaxed && !ringOpenStrict && !pinkyOpenStrict;

  // Never let thumb crossing trigger pinch while Rock Sign, Shaka, Four Fingers, Nah, or Victory draw/drag is active
  const isPinching =
    isRockSign || isShaka || isFourFingers || isNahSign || (wasTwoFingerDraw && twoFingerPoseActive)
      ? false
      : wasPinching
        ? pinchDist < 0.48 && !(thumbOpen && indexOpen && middleOpen && ringOpen && pinkyOpen && pinchDist > 0.4)
        : pinchDist < 0.36 && !isClosedFistPose;

  const isTwoFingerDraw = !isRockSign && !isShaka && !isFourFingers && !isNahSign && !isPinching && twoFingerPoseActive;

  let gesture: HandGestureId | 'pointing' | null = null;
  let confidence = 0.85;

  // 1. Rock Sign (Primary Hand gate for Two-Hand Volume / Play-Pause Mode)
  if (isRockSign) {
    gesture = 'rock_sign';
    confidence = 0.94;
  }
  // 1b. Shaka Sign (Thumb + Pinky -> reserved for Tablet Auto-Unlock sequence gate; never triggers single-hand actions)
  else if (isShaka) {
    gesture = null;
    confidence = 0.93;
  }
  // 2. Four Fingers (Primary Hand gate for Two-Hand Zoom Mode)
  else if (isFourFingers) {
    gesture = 'four_fingers';
    confidence = 0.93;
  }
  // 3. Pinch detection (thumb tip + index tip brought together -> clean Left Click)
  else if (isPinching) {
    gesture = 'pinch_click';
    confidence = Math.min(0.98, 0.78 + Math.max(0, 0.42 - pinchDist) * 0.8);
  }
  // 4. Victory / Two-finger press-and-hold drag, draw, and left/right swipe
  else if (isTwoFingerDraw) {
    gesture = 'victory';
    confidence = 0.93;
  }
  // 5. Open Palm (all 5 fingers open)
  else if (thumbOpen && indexOpen && middleOpen && ringOpen && pinkyOpen) {
    gesture = 'open_palm';
    confidence = 0.94;
  }
  // 6. Three Fingers (index + middle + ring)
  else if (indexOpen && middleOpen && ringOpen && !pinkyOpen) {
    gesture = 'three_fingers';
    confidence = 0.89;
  }
  // 7. Pointing (only index open -> Air Cursor)
  else if (indexOpen && !middleOpen && !ringOpen && !pinkyOpen) {
    gesture = 'pointing';
    confidence = 0.91;
  }
  // 8. Thumbs Up / Thumbs Down (only thumb open, vertical orientation)
  else if (thumbOpen && !indexOpen && !middleOpen && !ringOpen && !pinkyOpen) {
    const verticalDelta = thumbMcp.y - thumbTip.y;
    const horizontalDelta = Math.abs(thumbTip.x - thumbMcp.x);
    if (verticalDelta > palmScale * 0.35 && thumbTip.y < thumbIp.y && verticalDelta > horizontalDelta * 0.7) {
      gesture = 'thumbs_up';
      confidence = 0.91;
    } else if (verticalDelta < -palmScale * 0.35 && thumbTip.y > thumbIp.y && Math.abs(verticalDelta) > horizontalDelta * 0.7) {
      gesture = 'thumbs_down';
      confidence = 0.91;
    } else {
      gesture = 'closed_fist';
      confidence = 0.8;
    }
  }
  // 8b. Nah Sign (Thumb wedged between Index & Middle knuckles — checked BEFORE Closed Fist so it never locks screen!)
  else if (isNahSign) {
    gesture = 'nah_sign';
    confidence = 0.92;
  }
  // 9. Closed Fist (all fingers curled)
  else if (!indexOpen && !middleOpen && !ringOpen && !pinkyOpen) {
    gesture = 'closed_fist';
    confidence = 0.9;
  }

  return {
    gesture,
    confidence,
    isPointing: gesture === 'pointing',
    isPinching,
    isTwoFingerDraw,
    isRockSign,
    isFourFingers,
    isShaka,
    isNahSign,
    pinchRatio: pinchDist,
    indexTip: { x: indexTip.x, y: indexTip.y },
    pinchPoint,
    twoFingerPoint,
    palmCenter,
    extendedCount,
  };
}

/**
 * Classifies the Secondary Hand for Two-Hand Modes:
 * - Under Primary Hand Rock Sign: Victory -> Play/Pause, Thumb–Index Caliper -> Volume 0..100%
 * - Under Primary Hand Four Fingers: thumbIndexRatio + thumbTip/indexTip directly drive Zoom (+/-)
 */
export function classifySecondaryHandLandmarks(
  landmarks: NormalizedLandmark[],
  wasVolumeCaliper = false
): SecondaryHandDetectionResult {
  const wrist = landmarks[0];
  const thumbTip = landmarks[4];
  const indexMcp = landmarks[5];
  const indexPip = landmarks[6];
  const indexTip = landmarks[8];
  const middleMcp = landmarks[9];
  const pinkyMcp = landmarks[17];

  const palmScale = Math.max(dist2D(wrist, middleMcp), dist2D(indexMcp, pinkyMcp), 0.05);
  const thumbIndexRatio = dist2D(thumbTip, indexTip) / palmScale;

  // Map thumb-index normalized gap [0.22 .. 1.18] -> 0..100% volume smoothly
  const normalizedVol = (thumbIndexRatio - 0.22) / (1.18 - 0.22);
  const volumePercent = Math.max(0, Math.min(100, Math.round(normalizedVol * 100)));

  const indexOpen = isFingerExtended(landmarks, 5, 6, 8);
  const middleOpen = isFingerExtended(landmarks, 9, 10, 12);
  const ringOpen = isFingerExtended(landmarks, 13, 14, 16);
  const pinkyOpen = isFingerExtended(landmarks, 17, 18, 20);

  const palmCenter = {
    x: (wrist.x + indexMcp.x + middleMcp.x + pinkyMcp.x) / 4,
    y: (wrist.y + indexMcp.y + middleMcp.y + pinkyMcp.y) / 4,
  };

  const indexTipToWrist = dist2D(wrist, indexTip);
  const indexPipToWrist = dist2D(wrist, indexPip);
  const indexRaisedForward = indexTipToWrist >= indexPipToWrist * 0.96;

  let mode: SecondaryHandMode = 'none';

  // 1. Victory (index + middle open, ring + pinky curled) -> Play / Pause
  if (indexOpen && middleOpen && !ringOpen && !pinkyOpen) {
    mode = 'victory_play_pause';
  }
  // 2. Thumb–Index Distance Caliper -> Live Volume Control (0..100%)
  else if (!middleOpen && !ringOpen && !pinkyOpen && (indexOpen || indexRaisedForward || wasVolumeCaliper)) {
    mode = 'volume_caliper';
  }

  return {
    mode,
    volumePercent,
    thumbIndexRatio,
    thumbTip: { x: thumbTip.x, y: thumbTip.y },
    indexTip: { x: indexTip.x, y: indexTip.y },
    palmCenter,
  };
}
