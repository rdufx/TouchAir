import { useEffect, useRef, useState } from 'react';
import {
  Eraser,
  FileText,
  Folder,
  Home,
  Image as ImageIcon,
  Layers,
  Lock,
  MousePointer2,
  Music,
  Pause,
  Play,
  RotateCcw,
  Target,
  Unlock,
  Volume2,
  ZoomIn,
} from 'lucide-react';
import type { CursorState, ExecutedActionEvent } from '../types/control';

type SandboxMode = 'auto' | 'drag' | 'draw';

interface DraggableObject {
  id: string;
  label: string;
  sublabel: string;
  x: number; // normalized 0..1 center
  y: number; // normalized 0..1 center
  w: number; // normalized width
  h: number; // normalized height
  z: number;
  tone: 'emerald' | 'blue' | 'amber' | 'rose' | 'violet';
  icon: 'note' | 'folder' | 'photo' | 'media' | 'box';
  clicks: number;
}

interface Stroke {
  points: Array<{ x: number; y: number }>;
  color: string;
}

interface ClickRipple {
  id: number;
  x: number;
  y: number;
}

const INITIAL_OBJECTS: DraggableObject[] = [
  {
    id: 'note',
    label: 'Not Kartı',
    sublabel: 'Sürükle veya tıkla',
    x: 0.22,
    y: 0.28,
    w: 0.24,
    h: 0.2,
    z: 1,
    tone: 'amber',
    icon: 'note',
    clicks: 0,
  },
  {
    id: 'folder',
    label: 'Belgeler',
    sublabel: 'Klasör',
    x: 0.52,
    y: 0.26,
    w: 0.22,
    h: 0.18,
    z: 2,
    tone: 'blue',
    icon: 'folder',
    clicks: 0,
  },
  {
    id: 'photo',
    label: 'Görsel',
    sublabel: 'Çizim örneği',
    x: 0.24,
    y: 0.62,
    w: 0.22,
    h: 0.18,
    z: 3,
    tone: 'emerald',
    icon: 'photo',
    clicks: 0,
  },
  {
    id: 'media',
    label: 'Müzik',
    sublabel: 'Oynatıcı',
    x: 0.54,
    y: 0.64,
    w: 0.22,
    h: 0.18,
    z: 4,
    tone: 'violet',
    icon: 'media',
    clicks: 0,
  },
  {
    id: 'box',
    label: 'Kutu',
    sublabel: 'Taşınabilir',
    x: 0.38,
    y: 0.45,
    w: 0.2,
    h: 0.17,
    z: 5,
    tone: 'rose',
    icon: 'box',
    clicks: 0,
  },
];

// Target drop zone on right side of virtual tablet
const DROP_ZONE = {
  x1: 0.72,
  y1: 0.16,
  x2: 0.95,
  y2: 0.86,
};

const TONE_CLASSES: Record<
  DraggableObject['tone'],
  { surface: string; border: string; iconBg: string; iconText: string }
> = {
  emerald: {
    surface: 'bg-emerald-50/95 dark:bg-emerald-950/70',
    border: 'border-emerald-300 dark:border-emerald-700/80',
    iconBg: 'bg-emerald-600/15 dark:bg-emerald-500/20',
    iconText: 'text-emerald-700 dark:text-emerald-300',
  },
  blue: {
    surface: 'bg-blue-50/95 dark:bg-blue-950/70',
    border: 'border-blue-300 dark:border-blue-700/80',
    iconBg: 'bg-blue-600/15 dark:bg-blue-500/20',
    iconText: 'text-blue-700 dark:text-blue-300',
  },
  amber: {
    surface: 'bg-amber-50/95 dark:bg-amber-950/70',
    border: 'border-amber-300 dark:border-amber-700/80',
    iconBg: 'bg-amber-600/15 dark:bg-amber-500/20',
    iconText: 'text-amber-700 dark:text-amber-300',
  },
  rose: {
    surface: 'bg-rose-50/95 dark:bg-rose-950/70',
    border: 'border-rose-300 dark:border-rose-700/80',
    iconBg: 'bg-rose-600/15 dark:bg-rose-500/20',
    iconText: 'text-rose-700 dark:text-rose-300',
  },
  violet: {
    surface: 'bg-violet-50/95 dark:bg-violet-950/70',
    border: 'border-violet-300 dark:border-violet-700/80',
    iconBg: 'bg-violet-600/15 dark:bg-violet-500/20',
    iconText: 'text-violet-700 dark:text-violet-300',
  },
};

function renderObjectIcon(icon: DraggableObject['icon'], className: string) {
  switch (icon) {
    case 'note':
      return <FileText className={className} />;
    case 'folder':
      return <Folder className={className} />;
    case 'photo':
      return <ImageIcon className={className} />;
    case 'media':
      return <Music className={className} />;
    case 'box':
      return <Layers className={className} />;
  }
}

interface CameraTestSandboxProps {
  cursor: CursorState;
  lastActionTick: ExecutedActionEvent | null;
  volumeLevel?: number;
  zoomSensitivity?: number;
}

export function CameraTestSandbox({
  cursor,
  lastActionTick,
  volumeLevel = 50,
  zoomSensitivity = 1.0,
}: CameraTestSandboxProps) {
  const [mode, setMode] = useState<SandboxMode>('auto');
  const [objects, setObjects] = useState<DraggableObject[]>(() => INITIAL_OBJECTS.map((o) => ({ ...o })));
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [strokeCount, setStrokeCount] = useState(0);
  const [ripples, setRipples] = useState<ClickRipple[]>([]);
  const [zoomScale, setZoomScale] = useState<number>(1);
  const [mediaPlaying, setMediaPlaying] = useState<boolean>(false);
  const [screenLocked, setScreenLocked] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<{ kind: 'unlock' | 'home'; text: string } | null>(null);

  const screenRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const objectsRef = useRef(objects);
  objectsRef.current = objects;

  const modeRef = useRef(mode);
  modeRef.current = mode;

  const strokesRef = useRef<Stroke[]>([]);
  const activeStrokeRef = useRef<Stroke | null>(null);
  const prevPressedRef = useRef<boolean>(false);
  const dragSessionRef = useRef<{
    id: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const topZRef = useRef<number>(10);
  const lastHandledTickIdRef = useRef<string | null>(null);

  const redrawCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const drawStroke = (stroke: Stroke) => {
      if (stroke.points.length === 0) return;
      ctx.beginPath();
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = Math.max(2.8, Math.min(4.5, w * 0.006));
      if (stroke.points.length === 1) {
        const pt = stroke.points[0];
        ctx.fillStyle = stroke.color;
        ctx.arc(pt.x * w, pt.y * h, ctx.lineWidth * 0.55, 0, Math.PI * 2);
        ctx.fill();
        return;
      }
      ctx.moveTo(stroke.points[0].x * w, stroke.points[0].y * h);
      for (let i = 1; i < stroke.points.length; i++) {
        const prev = stroke.points[i - 1];
        const curr = stroke.points[i];
        const midX = ((prev.x + curr.x) * 0.5) * w;
        const midY = ((prev.y + curr.y) * 0.5) * h;
        ctx.quadraticCurveTo(prev.x * w, prev.y * h, midX, midY);
      }
      const last = stroke.points[stroke.points.length - 1];
      ctx.lineTo(last.x * w, last.y * h);
      ctx.stroke();
    };

    for (const s of strokesRef.current) {
      drawStroke(s);
    }
    if (activeStrokeRef.current) {
      drawStroke(activeStrokeRef.current);
    }
  };

  // Resize backing canvas cleanly to match container
  useEffect(() => {
    const el = screenRef.current;
    const canvas = canvasRef.current;
    if (!el || !canvas) return;

    const syncSize = () => {
      const rect = el.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextW = Math.max(1, Math.round(rect.width * dpr));
      const nextH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
        redrawCanvas();
      }
    };

    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // React to hand-driven cursor movement & pointer press/release transitions
  useEffect(() => {
    const isPressed = cursor.pressed || cursor.dragLocked;
    const wasPressed = prevPressedRef.current;
    prevPressedRef.current = isPressed;

    const cx = cursor.x;
    const cy = cursor.y;

    const findHitObject = (x: number, y: number): DraggableObject | null => {
      // Check highest z-index first with slight generous hitbox (+0.015 margin)
      const sorted = [...objectsRef.current].sort((a, b) => b.z - a.z);
      for (const obj of sorted) {
        const halfW = obj.w * 0.5 + 0.012;
        const halfH = obj.h * 0.5 + 0.015;
        if (x >= obj.x - halfW && x <= obj.x + halfW && y >= obj.y - halfH && y <= obj.y + halfH) {
          return obj;
        }
      }
      return null;
    };

    // 1) Pointer just pressed down
    if (isPressed && !wasPressed) {
      const currentMode = modeRef.current;
      const hit = currentMode === 'draw' ? null : findHitObject(cx, cy);

      if (hit) {
        topZRef.current += 1;
        const nextZ = topZRef.current;
        dragSessionRef.current = {
          id: hit.id,
          offsetX: hit.x - cx,
          offsetY: hit.y - cy,
        };
        setDraggedId(hit.id);
        setObjects((prev) => prev.map((o) => (o.id === hit.id ? { ...o, z: nextZ } : o)));
      } else if (currentMode !== 'drag') {
        activeStrokeRef.current = {
          points: [{ x: cx, y: cy }],
          color: '#10B981',
        };
        redrawCanvas();
      }
      return;
    }

    // 2) Pointer continuously held & moving
    if (isPressed && wasPressed) {
      if (dragSessionRef.current) {
        const { id, offsetX, offsetY } = dragSessionRef.current;
        setObjects((prev) =>
          prev.map((o) => {
            if (o.id !== id) return o;
            const minX = o.w * 0.5 + 0.015;
            const maxX = 1 - o.w * 0.5 - 0.015;
            const minY = o.h * 0.5 + 0.02;
            const maxY = 1 - o.h * 0.5 - 0.02;
            const nx = Math.max(minX, Math.min(maxX, cx + offsetX));
            const ny = Math.max(minY, Math.min(maxY, cy + offsetY));
            return { ...o, x: nx, y: ny };
          })
        );
      } else if (activeStrokeRef.current) {
        const pts = activeStrokeRef.current.points;
        const last = pts[pts.length - 1];
        if (!last || Math.hypot(cx - last.x, cy - last.y) >= 0.0025) {
          pts.push({ x: cx, y: cy });
          redrawCanvas();
        }
      }
      return;
    }

    // 3) Pointer just released
    if (!isPressed && wasPressed) {
      if (dragSessionRef.current) {
        dragSessionRef.current = null;
        setDraggedId(null);
      }
      if (activeStrokeRef.current) {
        strokesRef.current = [...strokesRef.current, activeStrokeRef.current].slice(-60);
        activeStrokeRef.current = null;
        setStrokeCount(strokesRef.current.length);
        redrawCanvas();
      }
    }
  }, [cursor.x, cursor.y, cursor.pressed, cursor.dragLocked]);

  // Visual click feedback on short left_click from camera
  useEffect(() => {
    if (!lastActionTick || lastActionTick.id === lastHandledTickIdRef.current) return;
    lastHandledTickIdRef.current = lastActionTick.id;

    if (lastActionTick.action === 'left_click') {
      const cx = cursor.x;
      const cy = cursor.y;
      const rippleId = Date.now() + Math.random();
      setRipples((prev) => [...prev.slice(-4), { id: rippleId, x: cx, y: cy }]);
      window.setTimeout(() => {
        setRipples((prev) => prev.filter((r) => r.id !== rippleId));
      }, 450);

      // Increment click count on topmost hit object only on crisp short click (not drag start)
      if (!dragSessionRef.current && !cursor.pressed && !cursor.dragLocked) {
        const sorted = [...objectsRef.current].sort((a, b) => b.z - a.z);
        const hit = sorted.find(
          (o) =>
            cx >= o.x - o.w * 0.5 - 0.012 &&
            cx <= o.x + o.w * 0.5 + 0.012 &&
            cy >= o.y - o.h * 0.5 - 0.015 &&
            cy <= o.y + o.h * 0.5 + 0.015
        );
        if (hit) {
          topZRef.current += 1;
          const nextZ = topZRef.current;
          setObjects((prev) =>
            prev.map((o) => (o.id === hit.id ? { ...o, clicks: o.clicks + 1, z: nextZ } : o))
          );
        }
      }
    } else if (lastActionTick.action === 'media_play_pause') {
      setMediaPlaying((prev) => !prev);
    } else if (lastActionTick.action === 'zoom_in') {
      const step = Math.max(0.06, Math.min(0.32, Math.round(0.12 * zoomSensitivity * 100) / 100));
      setZoomScale((prev) => Math.min(2.0, Math.round((prev + step) * 100) / 100));
    } else if (lastActionTick.action === 'zoom_out') {
      const step = Math.max(0.06, Math.min(0.32, Math.round(0.12 * zoomSensitivity * 100) / 100));
      setZoomScale((prev) => Math.max(0.6, Math.round((prev - step) * 100) / 100));
    } else if (lastActionTick.action === 'lock_screen') {
      setScreenLocked(true);
      setStatusNotice(null);
    } else if (lastActionTick.action === 'unlock_tablet') {
      setScreenLocked(false);
      setStatusNotice({ kind: 'unlock', text: 'Şifre Otomatik Girildi · Kilit Açıldı' });
      window.setTimeout(() => {
        setStatusNotice((prev) => (prev?.kind === 'unlock' ? null : prev));
      }, 2400);
    } else if (lastActionTick.action === 'home') {
      setStatusNotice({ kind: 'home', text: 'Ana Ekran Tuşu Tetiklendi' });
      window.setTimeout(() => {
        setStatusNotice((prev) => (prev?.kind === 'home' ? null : prev));
      }, 1800);
    }
  }, [lastActionTick, cursor.x, cursor.y, cursor.pressed, cursor.dragLocked, zoomSensitivity]);

  const handleClearDrawing = () => {
    strokesRef.current = [];
    activeStrokeRef.current = null;
    setStrokeCount(0);
    redrawCanvas();
  };

  const handleResetObjects = () => {
    dragSessionRef.current = null;
    setDraggedId(null);
    setObjects(INITIAL_OBJECTS.map((o) => ({ ...o })));
  };

  const isPressed = cursor.pressed || cursor.dragLocked;
  const itemsInDropZone = objects.filter(
    (o) => o.x >= DROP_ZONE.x1 && o.x <= DROP_ZONE.x2 && o.y >= DROP_ZONE.y1 && o.y <= DROP_ZONE.y2
  ).length;

  return (
    <section className="flex flex-col rounded-2xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#262B35] overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 dark:border-[#262B35]">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
            Sanal Tablet Test Ekranı
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
            Geçici test alanı · Kıstırma: Tık · Zafer: Taşı/Çiz · 4 Parmak + 2. El: Zoom · Rock + 2. El: Ses, Oynat
          </p>
        </div>

        {/* Mode Segmented Control */}
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#101318] border border-slate-200/80 dark:border-[#252A34]">
          {(
            [
              { id: 'auto', label: 'Otomatik' },
              { id: 'drag', label: 'Taşıma' },
              { id: 'draw', label: 'Çizim' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setMode(item.id)}
              className={`min-h-[32px] px-2.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                mode === item.id
                  ? 'bg-white dark:bg-[#232934] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tablet Bezel & Interactive Screen */}
      <div className="p-3 sm:p-4 bg-slate-100/70 dark:bg-[#0D1015]">
        <div className="rounded-[22px] p-2.5 bg-slate-900 dark:bg-[#07090C] border border-slate-700/70 shadow-inner">
          <div
            ref={screenRef}
            className="relative w-full aspect-[16/10] rounded-[14px] overflow-hidden select-none bg-[#F8FAFC] dark:bg-[#12161E] border border-slate-200/80 dark:border-[#232934]"
            style={{
              backgroundImage:
                'radial-gradient(circle, rgba(100,116,139,0.22) 1px, transparent 1px)',
              backgroundSize: '20px 20px',
            }}
          >
            {/* Target Drop Zone on the right side */}
            <div
              className="absolute rounded-xl border-2 border-dashed border-emerald-500/45 bg-emerald-500/[0.04] flex flex-col items-center justify-between py-2.5 px-2 pointer-events-none"
              style={{
                left: `${DROP_ZONE.x1 * 100}%`,
                top: `${DROP_ZONE.y1 * 100}%`,
                width: `${(DROP_ZONE.x2 - DROP_ZONE.x1) * 100}%`,
                height: `${(DROP_ZONE.y2 - DROP_ZONE.y1) * 100}%`,
              }}
            >
              <div className="flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                <Target className="w-3.5 h-3.5 shrink-0" />
                <span>Hedef Alan</span>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-emerald-700/80 dark:text-emerald-400/80">
                {itemsInDropZone} / {objects.length}
              </span>
            </div>

            {/* Draggable Objects */}
            {objects.map((obj) => {
              const tone = TONE_CLASSES[obj.tone];
              const isHeld = draggedId === obj.id;
              const isHovered =
                !isHeld &&
                cursor.x >= obj.x - obj.w * 0.5 &&
                cursor.x <= obj.x + obj.w * 0.5 &&
                cursor.y >= obj.y - obj.h * 0.5 &&
                cursor.y <= obj.y + obj.h * 0.5;

              return (
                <div
                  key={obj.id}
                  style={{
                    left: `${obj.x * 100}%`,
                    top: `${obj.y * 100}%`,
                    width: `${obj.w * 100}%`,
                    height: `${obj.h * 100}%`,
                    zIndex: obj.z,
                    transform: `translate(-50%, -50%) scale(${(isHeld ? 1.06 : 1) * zoomScale})`,
                  }}
                  className={`absolute rounded-xl border px-2.5 py-2 flex items-center gap-2 transition-[box-shadow,border-color,transform] duration-100 pointer-events-none ${
                    tone.surface
                  } ${
                    isHeld
                      ? 'border-emerald-500 ring-2 ring-emerald-500/40 shadow-lg'
                      : isHovered
                        ? 'border-emerald-500/70 shadow-sm'
                        : tone.border
                  }`}
                >
                  <div
                    className={`w-7 h-7 sm:w-8 sm:h-8 rounded-lg shrink-0 flex items-center justify-center ${tone.iconBg}`}
                  >
                    {renderObjectIcon(obj.icon, `w-4 h-4 ${tone.iconText}`)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] sm:text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {obj.label}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                      {isHeld
                        ? 'Taşınıyor...'
                        : obj.clicks > 0
                          ? `${obj.clicks} tık`
                          : obj.sublabel}
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Freehand Drawing Layer */}
            <canvas
              ref={canvasRef}
              className="absolute inset-0 w-full h-full pointer-events-none z-30"
            />

            {/* Short Click Ripples */}
            {ripples.map((r) => (
              <div
                key={r.id}
                style={{
                  left: `${r.x * 100}%`,
                  top: `${r.y * 100}%`,
                }}
                className="absolute -translate-x-1/2 -translate-y-1/2 w-9 h-9 rounded-full border-2 border-emerald-500 bg-emerald-500/20 animate-ping pointer-events-none z-40"
              />
            ))}

            {/* Live Virtual Dark-Green AsafAir Cursor */}
            <div
              style={{
                left: `${cursor.x * 100}%`,
                top: `${cursor.y * 100}%`,
              }}
              className="absolute pointer-events-none z-50 -translate-x-[3px] -translate-y-[3px] will-change-transform"
            >
              {isPressed && (
                <span className="absolute -left-2.5 -top-2.5 w-7 h-7 rounded-full border-2 border-emerald-500/80 bg-emerald-500/20" />
              )}
              <MousePointer2
                className={`w-6 h-6 drop-shadow-[0_2px_4px_rgba(0,0,0,0.45)] transition-transform duration-75 ${
                  isPressed
                    ? 'text-emerald-900 fill-emerald-500 scale-90'
                    : 'text-emerald-950 fill-emerald-700'
                }`}
              />
            </div>

            {/* Simulated Lock Screen Overlay (Fist -> Lock, Shaka+Rock->Victory->Shaka -> Unlock) */}
            {screenLocked && (
              <div className="absolute inset-0 z-[55] bg-slate-950/88 backdrop-blur-sm flex flex-col items-center justify-center p-5 text-center">
                <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center mb-2.5">
                  <Lock className="w-5 h-5 text-amber-300" />
                </div>
                <div className="text-sm font-semibold text-white">Tablet Kilitli (Test)</div>
                <div className="text-[11px] text-slate-300 mt-1 max-w-xs">
                  Açmak için: Ana El Baş+Serçe tutarken 2. Elde sırayla Rock → Zafer → Baş+Serçe yapın
                </div>
                <button
                  type="button"
                  onClick={() => setScreenLocked(false)}
                  className="mt-3 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-200 cursor-pointer"
                >
                  Kilidi Elle Aç
                </button>
              </div>
            )}

            {/* Brief Unlock / Home Confirmation Toast */}
            {!screenLocked && statusNotice && (
              <div
                className={`absolute top-3 left-1/2 -translate-x-1/2 z-[56] px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 shadow-lg pointer-events-none ${
                  statusNotice.kind === 'unlock'
                    ? 'bg-emerald-950/90 border-emerald-500/50 text-emerald-200'
                    : 'bg-blue-950/90 border-blue-500/50 text-blue-200'
                }`}
              >
                {statusNotice.kind === 'unlock' ? (
                  <Unlock className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Home className="w-3.5 h-3.5 text-blue-400" />
                )}
                <span>{statusNotice.text}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Footer Info & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-t border-slate-200 dark:border-[#262B35] bg-slate-50/70 dark:bg-[#12151B]">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
            X:{Math.round(cursor.x * 100)}% Y:{Math.round(cursor.y * 100)}%
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1 font-mono tabular-nums text-cyan-700 dark:text-cyan-400">
            <Volume2 className="w-3.5 h-3.5" />%{Math.round(volumeLevel)}
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
            {mediaPlaying ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
            {mediaPlaying ? 'Oynuyor' : 'Duraklatıldı'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1 font-mono tabular-nums text-amber-700 dark:text-amber-400">
            <ZoomIn className="w-3.5 h-3.5" />%{Math.round(zoomScale * 100)}
          </span>
          <span aria-hidden="true">·</span>
          <span className={isPressed ? 'font-semibold text-emerald-600 dark:text-emerald-400' : ''}>
            {draggedId ? 'Cisim Tutuluyor' : isPressed ? 'Basılı / Çiziliyor' : 'Serbest İmleç'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{strokeCount} çizgi</span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleClearDrawing}
            className="min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-[#1B2029] border border-slate-200 dark:border-[#2B313D] text-slate-700 dark:text-slate-200 hover:border-emerald-500 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Eraser className="w-3.5 h-3.5" />
            Çizimi Temizle
          </button>
          <button
            type="button"
            onClick={handleResetObjects}
            className="min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-[#1B2029] border border-slate-200 dark:border-[#2B313D] text-slate-700 dark:text-slate-200 hover:border-emerald-500 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Cisimleri Sıfırla
          </button>
        </div>
      </div>
    </section>
  );
}
