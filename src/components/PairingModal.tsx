import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, RefreshCw, Smartphone, Tablet, X } from 'lucide-react';
import type { ConnectionStatus } from '../hooks/usePairingSocket';
import type { DeviceRole, RoomPeer } from '../types/control';

interface PairingModalProps {
  open: boolean;
  onClose: () => void;
  roomCode: string;
  role: DeviceRole;
  status: ConnectionStatus;
  peers: RoomPeer[];
  latencyMs: number | null;
  errorMsg: string | null;
  onChangeRole: (role: DeviceRole) => void;
  onJoinRoomCode: (code: string) => void;
  onRegenerateRoom: () => void;
}

export function PairingModal({
  open,
  onClose,
  roomCode,
  role,
  status,
  peers,
  latencyMs,
  errorMsg,
  onChangeRole,
  onJoinRoomCode,
  onRegenerateRoom,
}: PairingModalProps) {
  const [joinInput, setJoinInput] = useState('');
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const targetRole: DeviceRole = role === 'tablet' ? 'phone' : 'tablet';
  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}?room=${roomCode}&role=${targetRole}`
      : `?room=${roomCode}&role=${targetRole}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinInput.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (cleaned.length === 6) {
      onJoinRoomCode(cleaned);
      setJoinInput('');
    }
  };

  const statusText =
    status === 'connected'
      ? latencyMs
        ? `Bağlı · ${latencyMs} ms`
        : 'Sunucuya Bağlı'
      : status === 'connecting'
        ? 'Bağlanıyor...'
        : 'Bağlantı Kesildi';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#272D38] p-5 sm:p-6 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-[#262B35]">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Cihaz Eşleştirme</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{statusText}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#232833] cursor-pointer"
            aria-label="Kapat"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-5 pt-4">
          {/* Device Role Switcher */}
          <div>
            <div className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">Bu Cihazın Rolü</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onChangeRole('phone')}
                className={`min-h-[48px] px-3 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  role === 'phone'
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'bg-slate-50 dark:bg-[#0E1013] border-slate-200 dark:border-[#2A303C] text-slate-700 dark:text-slate-300'
                }`}
              >
                <Smartphone className="w-4 h-4" />
                Telefon (Kontrolcü)
              </button>
              <button
                type="button"
                onClick={() => onChangeRole('tablet')}
                className={`min-h-[48px] px-3 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  role === 'tablet'
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'bg-slate-50 dark:bg-[#0E1013] border-slate-200 dark:border-[#2A303C] text-slate-700 dark:text-slate-300'
                }`}
              >
                <Tablet className="w-4 h-4" />
                Tablet (Alıcı)
              </button>
            </div>
          </div>

          {/* Room Code + QR */}
          <div className="flex flex-col sm:flex-row items-center gap-4 p-4 rounded-2xl bg-slate-50 dark:bg-[#0E1013] border border-slate-200 dark:border-[#252A34]">
            <div className="p-2.5 rounded-xl bg-white shrink-0">
              <QRCodeSVG value={shareUrl} size={116} level="M" />
            </div>

            <div className="flex-1 min-w-0 text-center sm:text-left space-y-2">
              <div className="text-xs text-slate-500 dark:text-slate-400">Aktif Eşleştirme Kodu</div>
              <div className="text-2xl font-bold font-mono tracking-[0.18em] tabular-nums text-slate-900 dark:text-white">
                {roomCode}
              </div>
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="min-h-[36px] px-3 rounded-lg bg-white dark:bg-[#1B2029] border border-slate-200 dark:border-[#2C323F] text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Kopyalandı' : 'Bağlantıyı Kopyala'}
                </button>
                <button
                  type="button"
                  onClick={onRegenerateRoom}
                  className="min-h-[36px] px-3 rounded-lg bg-white dark:bg-[#1B2029] border border-slate-200 dark:border-[#2C323F] text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Yeni Kod
                </button>
              </div>
            </div>
          </div>

          {/* Join Another Room Code */}
          <form onSubmit={handleJoinSubmit} className="space-y-1.5">
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Başka Cihazın Koduna Katıl
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                maxLength={6}
                value={joinInput}
                onChange={(e) => setJoinInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                placeholder="6 haneli kod (örn: K7M9P2)"
                className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-[#0E1013] border border-slate-200 dark:border-[#2A303C] text-sm font-mono uppercase tracking-widest text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={joinInput.length !== 6}
                className="min-h-[44px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                Bağlan
              </button>
            </div>
          </form>

          {errorMsg && <p className="text-xs text-red-500">{errorMsg}</p>}

          {/* Connected Peers List */}
          <div className="pt-3 border-t border-slate-200 dark:border-[#262B35]">
            <div className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
              Odadaki Cihazlar ({peers.length})
            </div>
            {peers.length === 0 ? (
              <p className="text-xs text-slate-500">Bağlı cihaz bekleniyor...</p>
            ) : (
              <div className="space-y-1.5">
                {peers.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#111419] text-xs"
                  >
                    <span className="font-medium text-slate-900 dark:text-slate-100">{p.name}</span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {p.role === 'tablet' ? 'Tablet (Alıcı)' : 'Telefon (Kontrolcü)'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
