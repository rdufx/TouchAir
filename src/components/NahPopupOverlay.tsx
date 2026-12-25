import { useEffect, useState, type CSSProperties } from 'react';
import { ShieldAlert, Sparkles, Zap } from 'lucide-react';
import type { NahEffectColor, NahEffectPreset, NahEffectSettings } from '../types/control';

export interface ActiveNahPopup {
  id: string;
  effect: NahEffectSettings;
}

const COLOR_THEMES: Record<
  NahEffectColor,
  {
    border: string;
    ring: string;
    glow: string;
    badgeBg: string;
    textAccent: string;
    bgCard: string;
    hex: string;
  }
> = {
  crimson: {
    border: 'border-rose-500',
    ring: 'border-rose-500/70',
    glow: 'shadow-[0_0_80px_rgba(244,63,94,0.55)]',
    badgeBg: 'bg-rose-600 text-white',
    textAccent: 'text-rose-400',
    bgCard: 'bg-[#160B0E]/95',
    hex: '#F43F5E',
  },
  amber: {
    border: 'border-amber-400',
    ring: 'border-amber-400/70',
    glow: 'shadow-[0_0_80px_rgba(245,158,11,0.55)]',
    badgeBg: 'bg-amber-500 text-slate-950',
    textAccent: 'text-amber-300',
    bgCard: 'bg-[#171208]/95',
    hex: '#F59E0B',
  },
  emerald: {
    border: 'border-emerald-400',
    ring: 'border-emerald-400/70',
    glow: 'shadow-[0_0_80px_rgba(16,185,129,0.55)]',
    badgeBg: 'bg-emerald-500 text-slate-950',
    textAccent: 'text-emerald-300',
    bgCard: 'bg-[#081712]/95',
    hex: '#10B981',
  },
  violet: {
    border: 'border-violet-400',
    ring: 'border-violet-400/70',
    glow: 'shadow-[0_0_80px_rgba(168,85,247,0.55)]',
    badgeBg: 'bg-violet-600 text-white',
    textAccent: 'text-violet-300',
    bgCard: 'bg-[#130C1B]/95',
    hex: '#A855F7',
  },
};

const CONFETTI_SHARDS = Array.from({ length: 16 }, (_, idx) => {
  const angle = (idx / 16) * Math.PI * 2;
  const dist = 120 + (idx % 3) * 52;
  const tx = Math.round(Math.cos(angle) * dist);
  const ty = Math.round(Math.sin(angle) * dist);
  const rot = Math.round(((idx % 2 === 0 ? 1 : -1) * (140 + idx * 17)) % 360);
  const colors = ['#F43F5E', '#F59E0B', '#10B981', '#38BDF8', '#A855F7', '#FACC15'];
  return { id: idx, tx, ty, rot, color: colors[idx % colors.length] };
});

export function playNahImpactSound(preset: NahEffectPreset): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    if (preset === 'confetti_troll') {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + i * 0.075);
        gain.gain.setValueAtTime(0.001, now + i * 0.075);
        gain.gain.exponentialRampToValueAtTime(0.22, now + i * 0.075 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.075 + 0.24);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now + i * 0.075);
        osc.stop(now + i * 0.075 + 0.26);
      });
    } else if (preset === 'error_403') {
      [0, 0.16].forEach((offset, idx) => {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(idx === 0 ? 195 : 145, now + offset);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(820, now + offset);
        gain.gain.setValueAtTime(0.24, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.14);
        osc.connect(filter).connect(gain).connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.16);
      });
    } else {
      // Iconic "Vine Boom / Stamp Slam" sub-bass drop + transient thump
      const sub = ctx.createOscillator();
      const subGain = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(140, now);
      sub.frequency.exponentialRampToValueAtTime(34, now + 0.42);
      subGain.gain.setValueAtTime(0.65, now);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.56);
      sub.connect(subGain).connect(ctx.destination);
      sub.start(now);
      sub.stop(now + 0.58);

      const punch = ctx.createOscillator();
      const punchGain = ctx.createGain();
      punch.type = 'triangle';
      punch.frequency.setValueAtTime(310, now);
      punch.frequency.exponentialRampToValueAtTime(55, now + 0.12);
      punchGain.gain.setValueAtTime(0.32, now);
      punchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      punch.connect(punchGain).connect(ctx.destination);
      punch.start(now);
      punch.stop(now + 0.16);
    }

    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 850);
  } catch {
    // ignore audio autoplay restrictions
  }
}

/** Crisp custom geometric vector emblem of the classic tucked-thumb fist ("Nah" stamp) */
function NahStampIcon({ accentHex }: { accentHex: string }) {
  return (
    <svg viewBox="0 0 88 88" className="w-16 h-16 sm:w-20 sm:h-20 shrink-0" aria-hidden="true">
      <circle cx="44" cy="44" r="40" fill="none" stroke={accentHex} strokeWidth="3.5" strokeDasharray="6 4" />
      <circle cx="44" cy="44" r="33" fill={accentHex} fillOpacity="0.16" />
      {/* Stylized clenched fist silhouette */}
      <rect x="24" y="34" width="40" height="30" rx="11" fill="#F8FAFC" stroke="#0F172A" strokeWidth="3" />
      {/* Index, middle, ring, pinky knuckles */}
      <rect x="25" y="25" width="11" height="18" rx="5.5" fill="#F8FAFC" stroke="#0F172A" strokeWidth="2.8" />
      <rect x="37" y="23" width="11" height="19" rx="5.5" fill="#F8FAFC" stroke="#0F172A" strokeWidth="2.8" />
      <rect x="48" y="25" width="10" height="18" rx="5" fill="#F8FAFC" stroke="#0F172A" strokeWidth="2.8" />
      <rect x="57" y="29" width="9" height="15" rx="4.5" fill="#F8FAFC" stroke="#0F172A" strokeWidth="2.8" />
      {/* Iconic thumb peeking boldly between index and middle finger */}
      <ellipse cx="36.5" cy="37" rx="6.2" ry="8.5" fill={accentHex} stroke="#0F172A" strokeWidth="2.8" />
      <path d="M34 34.5 C36 33, 38.5 33.5, 39 36" fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

interface NahPopupOverlayProps {
  popup: ActiveNahPopup | null;
  onDismiss: () => void;
}

export function NahPopupOverlay({ popup, onDismiss }: NahPopupOverlayProps) {
  const [fadingOut, setFadingOut] = useState(false);

  useEffect(() => {
    if (!popup) return;
    setFadingOut(false);

    if (popup.effect.soundEnabled) {
      playNahImpactSound(popup.effect.preset);
    }

    const totalMs = Math.max(1200, Math.min(5000, popup.effect.durationMs || 2400));
    const fadeTimer = window.setTimeout(() => setFadingOut(true), Math.max(800, totalMs - 320));
    const closeTimer = window.setTimeout(() => onDismiss(), totalMs);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(closeTimer);
    };
  }, [popup, onDismiss]);

  if (!popup) return null;

  const { effect } = popup;
  const theme = COLOR_THEMES[effect.color] ?? COLOR_THEMES.crimson;
  const headline = (effect.headline || 'NAH ALIRSIN!').trim();
  const subtitle = (effect.subtitle || '').trim();

  return (
    <div
      role="status"
      aria-live="assertive"
      onClick={onDismiss}
      className={`fixed inset-0 z-[90] flex items-center justify-center p-5 bg-slate-950/65 backdrop-blur-[3px] cursor-pointer transition-opacity duration-300 ${
        fadingOut ? 'opacity-0' : 'opacity-100'
      }`}
    >
      {/* Expanding shockwave rings */}
      <div
        className={`absolute w-52 h-52 sm:w-64 sm:h-64 rounded-full border-4 pointer-events-none animate-nah-shockwave ${theme.ring}`}
      />
      <div
        style={{ animationDelay: '90ms' }}
        className={`absolute w-40 h-40 sm:w-48 sm:h-48 rounded-full border-2 pointer-events-none animate-nah-shockwave ${theme.ring}`}
      />

      {/* Confetti shards for confetti_troll preset */}
      {effect.preset === 'confetti_troll' && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none overflow-hidden">
          {CONFETTI_SHARDS.map((s) => (
            <span
              key={s.id}
              style={
                {
                  '--tx': `${s.tx}px`,
                  '--ty': `${s.ty}px`,
                  '--rot': `${s.rot}deg`,
                  backgroundColor: s.color,
                } as CSSProperties
              }
              className="absolute w-3.5 h-2 rounded-xs animate-nah-shard"
            />
          ))}
        </div>
      )}

      {/* Main Iconic Slam Card */}
      <div
        key={popup.id}
        className={`relative max-w-md w-full rounded-3xl border-[3px] p-6 sm:p-7 text-center animate-nah-slam ${theme.border} ${theme.bgCard} ${theme.glow}`}
      >
        {/* Preset-specific top stamp / header */}
        {effect.preset === 'error_403' ? (
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-rose-600/20 border border-rose-500/50 text-rose-300 text-[11px] font-mono font-bold tracking-wider uppercase mb-3">
            <ShieldAlert className="w-3.5 h-3.5" />
            HATA 403 · YETKİ REDDEDİLDİ
          </div>
        ) : effect.preset === 'confetti_troll' ? (
          <div className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-bold tracking-wider uppercase mb-3 ${theme.badgeBg}`}>
            <Sparkles className="w-3.5 h-3.5" />
            SÜRPRİZ YANIT
          </div>
        ) : effect.preset === 'custom' ? (
          <div className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-bold tracking-wider uppercase mb-3 ${theme.badgeBg}`}>
            <Zap className="w-3.5 h-3.5" />
            ASAFAIR ÖZEL EFEKT
          </div>
        ) : (
          <div className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-black tracking-widest uppercase mb-3 ${theme.badgeBg}`}>
            RESMİ ONAY · NAH DAMGASI
          </div>
        )}

        <div className="flex flex-col items-center gap-3">
          {effect.preset === 'nah_stamp' && <NahStampIcon accentHex={theme.hex} />}

          <div className="text-3xl sm:text-5xl font-black tracking-tight text-white uppercase leading-none drop-shadow-[0_4px_16px_rgba(0,0,0,0.65)]">
            {headline}
          </div>

          {subtitle && (
            <div className={`text-xs sm:text-sm font-medium ${theme.textAccent} max-w-xs leading-snug`}>
              {subtitle}
            </div>
          )}
        </div>

        <div className="mt-4 pt-3 border-t border-white/10 text-[10px] font-mono uppercase tracking-widest text-slate-400">
          Kapatmak için dokunun
        </div>
      </div>
    </div>
  );
}
