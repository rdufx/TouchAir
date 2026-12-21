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
  indexTip: { x: number; y: number };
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
  tipIdx: number
): boolean {
  const wrist = landmarks[0];
  const mcp = landmarks[mcpIdx];
  const pip = landmarks[pipIdx];
  const tip = landmarks[tipIdx];

  const distTip = dist2D(wrist, tip);
  const distPip = dist2D(wrist, pip);
  const distMcp = dist2D(wrist, mcp);

  return distTip > distPip * 1.07 && distTip > distMcp * 1.18;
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

export function classifyHandLandmarks(landmarks: NormalizedLandmark[]): HandDetectionResult {
  const wrist = landmarks[0];
  const thumbTip = landmarks[4];
  const thumbIp = landmarks[3];
  const thumbMcp = landmarks[2];
  const indexMcp = landmarks[5];
  const indexTip = landmarks[8];
  const middleMcp = landmarks[9];
  const pinkyMcp = landmarks[17];

  const palmScale = Math.max(dist2D(wrist, middleMcp), dist2D(indexMcp, pinkyMcp), 0.05);
  const pinchDist = dist2D(thumbTip, indexTip) / palmScale;

  const thumbOpen = isThumbExtended(landmarks);
  const indexOpen = isFingerExtended(landmarks, 5, 6, 8);
  const middleOpen = isFingerExtended(landmarks, 9, 10, 12);
  const ringOpen = isFingerExtended(landmarks, 13, 14, 16);
  const pinkyOpen = isFingerExtended(landmarks, 17, 18, 20);

  const extendedCount = [thumbOpen, indexOpen, middleOpen, ringOpen, pinkyOpen].filter(Boolean).length;

  const palmCenter = {
    x: (wrist.x + indexMcp.x + middleMcp.x + pinkyMcp.x) / 4,
    y: (wrist.y + indexMcp.y + middleMcp.y + pinkyMcp.y) / 4,
  };

  let gesture: HandGestureId | 'pointing' | null = null;
  let confidence = 0.85;

  // 1. Pinch detection (thumb tip close to index tip)
  if (pinchDist < 0.28 && (middleOpen || ringOpen || !pinkyOpen)) {
    gesture = 'pinch_click';
    confidence = Math.min(0.98, 0.72 + (0.28 - pinchDist) * 1.2);
  }
  // 2. Open Palm (all 5 fingers open)
  else if (thumbOpen && indexOpen && middleOpen && ringOpen && pinkyOpen) {
    gesture = 'open_palm';
    confidence = 0.94;
  }
  // 3. Four Fingers (thumb tucked, 4 fingers up)
  else if (!thumbOpen && indexOpen && middleOpen && ringOpen && pinkyOpen) {
    gesture = 'four_fingers';
    confidence = 0.9;
  }
  // 4. Three Fingers (index + middle + ring)
  else if (indexOpen && middleOpen && ringOpen && !pinkyOpen) {
    gesture = 'three_fingers';
    confidence = 0.89;
  }
  // 5. Victory / Peace (index + middle)
  else if (indexOpen && middleOpen && !ringOpen && !pinkyOpen) {
    gesture = 'victory';
    confidence = 0.92;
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
    indexTip: { x: indexTip.x, y: indexTip.y },
    palmCenter,
    extendedCount,
  };
}

export interface MotionSample {
  x: number;
  y: number;
  ts: number;
}

export class AirSwipeTracker {
  private samples: MotionSample[] = [];
  private lastSwipeTs = 0;

  push(x: number, y: number, ts: number, mirrored: boolean): 'air_swipe_left' | 'air_swipe_right' | null {
    this.samples.push({ x, y, ts });
    const cutoff = ts - 260;
    while (this.samples.length > 0 && this.samples[0].ts < cutoff) {
      this.samples.shift();
    }

    if (this.samples.length < 4 || ts - this.lastSwipeTs < 750) {
      return null;
    }

    const first = this.samples[0];
    const last = this.samples[this.samples.length - 1];
    const dt = last.ts - first.ts;
    if (dt < 80) return null;

    let dx = last.x - first.x;
    const dy = Math.abs(last.y - first.y);

    // If mirrored video, horizontal visual movement is inverted relative to raw normalized x
    if (mirrored) {
      dx = -dx;
    }

    if (Math.abs(dx) > 0.24 && Math.abs(dx) > dy * 1.65) {
      this.lastSwipeTs = ts;
      this.samples = [];
      return dx > 0 ? 'air_swipe_right' : 'air_swipe_left';
    }

    return null;
  }

  reset(): void {
    this.samples = [];
  }
}
