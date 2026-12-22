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
  pinchRatio: number;
  indexTip: { x: number; y: number };
  pinchPoint: { x: number; y: number };
  twoFingerPoint: { x: number; y: number };
  palmCenter: { x: number; y: number };
  extendedCount: number;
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

function isThumbExtended(landmarks: NormalizedLandmark[]): boolean {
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

  return tipToIndexMcp > palmWidth * 0.58 && tipToWrist > ipToWrist * 1.03 && tipToWrist > mcpToWrist * 1.1;
}

export function classifyHandLandmarks(
  landmarks: NormalizedLandmark[],
  wasPinching = false,
  wasTwoFingerDraw = false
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

  // Hysteresis for smooth continuous 2-finger drawing when hand tilts/moves quickly
  const indexOpenRelaxed = wasTwoFingerDraw ? isFingerExtended(landmarks, 5, 6, 8, 1.01, 1.08) : indexOpen;
  const middleOpenRelaxed = wasTwoFingerDraw ? isFingerExtended(landmarks, 9, 10, 12, 1.01, 1.08) : middleOpen;
  const ringOpenStrict = wasTwoFingerDraw ? isFingerExtended(landmarks, 13, 14, 16, 1.14, 1.26) : ringOpen;
  const pinkyOpenStrict = wasTwoFingerDraw ? isFingerExtended(landmarks, 17, 18, 20, 1.14, 1.26) : pinkyOpen;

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

  // Hysteresis prevents accidental drop-and-regrab jitter while dragging across the screen:
  // Engage pinch cleanly (< 0.37), stay pinched while moving across viewing angles until clearly opened (>= 0.52).
  const isClosedFistPose = !indexOpen && !middleOpen && !ringOpen && !pinkyOpen && !thumbOpen;
  const isPinching = wasPinching
    ? pinchDist < 0.52 && !(thumbOpen && indexOpen && middleOpen && ringOpen && pinkyOpen && pinchDist > 0.42)
    : pinchDist < (wasTwoFingerDraw ? 0.23 : 0.37) && !isClosedFistPose;

  const isTwoFingerDraw = !isPinching && indexOpenRelaxed && middleOpenRelaxed && !ringOpenStrict && !pinkyOpenStrict;

  let gesture: HandGestureId | 'pointing' | null = null;
  let confidence = 0.85;

  // 1. Pinch detection (thumb tip + index tip brought together for click & continuous drag)
  if (isPinching) {
    gesture = 'pinch_click';
    confidence = Math.min(0.98, 0.78 + Math.max(0, 0.42 - pinchDist) * 0.8);
  }
  // 2. Two-finger draw / press-and-hold mode (index + middle open)
  else if (isTwoFingerDraw) {
    gesture = 'victory';
    confidence = 0.93;
  }
  // 3. Open Palm (all 5 fingers open)
  else if (thumbOpen && indexOpen && middleOpen && ringOpen && pinkyOpen) {
    gesture = 'open_palm';
    confidence = 0.94;
  }
  // 4. Four Fingers (thumb tucked, 4 fingers up)
  else if (!thumbOpen && indexOpen && middleOpen && ringOpen && pinkyOpen) {
    gesture = 'four_fingers';
    confidence = 0.9;
  }
  // 5. Three Fingers (index + middle + ring)
  else if (indexOpen && middleOpen && ringOpen && !pinkyOpen) {
    gesture = 'three_fingers';
    confidence = 0.89;
  }
  // 6. Rock sign (index + pinky)
  else if (indexOpen && !middleOpen && !ringOpen && pinkyOpen) {
    gesture = 'rock_sign';
    confidence = 0.9;
  }
  // 7. Pointing (only index open -> Air Cursor)
  else if (indexOpen && !middleOpen && !ringOpen && !pinkyOpen) {
    gesture = 'pointing';
    confidence = 0.91;
  }
  // 8. Thumbs Up / Thumbs Down (only thumb open, vertical orientation)
  else if (thumbOpen && !indexOpen && !middleOpen && !ringOpen && !pinkyOpen) {
    const verticalDelta = thumbMcp.y - thumbTip.y; // positive = thumb pointing UP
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
    pinchRatio: pinchDist,
    indexTip: { x: indexTip.x, y: indexTip.y },
    pinchPoint,
    twoFingerPoint,
    palmCenter,
    extendedCount,
  };
}
