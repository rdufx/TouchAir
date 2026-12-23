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

export function classifyHandLandmarks(
  landmarks: NormalizedLandmark[],
  wasPinching = false,
  wasTwoFingerDraw = false,
  wasRockSign = false,
  wasFourFingers = false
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
  const isFourFingers = !isRockSign && isHandMakingFourFingers(landmarks, wasFourFingers);
  const isClosedFistPose = !indexOpen && !middleOpen && !ringOpen && !pinkyOpen && !thumbOpen;
  const twoFingerPoseActive = indexOpenRelaxed && middleOpenRelaxed && !ringOpenStrict && !pinkyOpenStrict;

  // Never let thumb crossing trigger pinch while Rock Sign, Four Fingers, or Victory draw/drag is active
  const isPinching =
    isRockSign || isFourFingers || (wasTwoFingerDraw && twoFingerPoseActive)
      ? false
      : wasPinching
        ? pinchDist < 0.48 && !(thumbOpen && indexOpen && middleOpen && ringOpen && pinkyOpen && pinchDist > 0.4)
        : pinchDist < 0.36 && !isClosedFistPose;

  const isTwoFingerDraw = !isRockSign && !isFourFingers && !isPinching && twoFingerPoseActive;

  let gesture: HandGestureId | 'pointing' | null = null;
  let confidence = 0.85;

  // 1. Rock Sign (Primary Hand gate for Two-Hand Volume / Play-Pause Mode)
  if (isRockSign) {
    gesture = 'rock_sign';
    confidence = 0.94;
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
