import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, Globe, Radio, RefreshCw, Smartphone, Tablet, Trash2, Wifi, X } from 'lucide-react';
import type { ConnectionStatus, TransportMode } from '../hooks/usePairingSocket';
import { isTailscaleIpAddress, type AndroidNetworkInfo, type LanDiscoveredHost } from '../lib/storage';
import type { DeviceRole, RoomPeer } from '../types/control';

interface PairingModalProps {
  open: boolean;
  onClose: () => void;
  roomCode: string;
  role: DeviceRole;
  status: ConnectionStatus;
  transportMode: TransportMode;
  networkInfo: AndroidNetworkInfo;
  lanPort: number;
  lanHost: string;
  discoveredHosts: LanDiscoveredHost[];
  isDiscovering: boolean;
  savedTailscaleTargets: string[];
  peers: RoomPeer[];
  latencyMs: number | null;
  errorMsg: string | null;
  onChangeRole: (role: DeviceRole) => void;
  onJoinRoomCode: (code: string) => void;
  onRegenerateRoom: () => void;
  onDiscoverLan: (extraTargets?: string[]) => void;
  onRefreshLocalIp: () => void;
  onConnectLanHost: (ip: string, roomCode?: string) => void;
  onDisconnectLanHost: () => void;
  onRemoveTailscaleTarget: (target: string) => void;
}

export function PairingModal({
  open,
  onClose,
  roomCode,
  role,
  status,
  transportMode,
  networkInfo,
  lanPort,
  lanHost,
  discoveredHosts,
  isDiscovering,
  savedTailscaleTargets,
  peers,
  latencyMs,
  errorMsg,
  onChangeRole,
  onJoinRoomCode,
  onRegenerateRoom,
  onDiscoverLan,
  onRefreshLocalIp,
  onConnectLanHost,
  onDisconnectLanHost,
  onRemoveTailscaleTarget,
}: PairingModalProps) {
  const [joinInput, setJoinInput] = useState('');
  const [lanIpInput, setLanIpInput] = useState(lanHost);
  const [copiedKey, setCopiedKey] = useState<'url' | 'ts' | 'wifi' | null>(null);

  useEffect(() => {
    setLanIpInput(lanHost);
  }, [lanHost]);

  useEffect(() => {
    if (!open) return;
    if (transportMode === 'lan_host') {
      onRefreshLocalIp();
    } else if (transportMode === 'lan_client') {
      onDiscoverLan();
    }
  }, [open, transportMode, onRefreshLocalIp, onDiscoverLan]);

  if (!open) return null;

  const targetRole: DeviceRole = role === 'tablet' ? 'phone' : 'tablet';
  const preferredHostIp = networkInfo.tailscaleIp || networkInfo.wifiIp;
  const lanIpParam =
    transportMode === 'lan_host' && preferredHostIp ? `&lanIp=${encodeURIComponent(preferredHostIp)}` : '';
  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}?room=${roomCode}&role=${targetRole}${lanIpParam}`
      : `?room=${roomCode}&role=${targetRole}${lanIpParam}`;

  const handleCopy = async (text: string, key: 'url' | 'ts' | 'wifi') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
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

  const handleManualHostSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedTarget = lanIpInput.trim();
    if (!cleanedTarget) return;
    const cleanedCode = joinInput.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    onConnectLanHost(cleanedTarget, cleanedCode.length === 6 ? cleanedCode : undefined);
  };

  const handleProbeTypedTarget = () => {
    const cleaned = lanIpInput.trim();
    onDiscoverLan(cleaned ? [cleaned] : []);
  };

  const statusText =
    transportMode === 'lan_host'
      ? networkInfo.tailscaleIp
        ? `Tailscale & LAN Aktif · ${networkInfo.tailscaleIp}:${lanPort}`
        : networkInfo.wifiIp
          ? `Yerel Wi-Fi Sunucusu · ${networkInfo.wifiIp}:${lanPort}`
          : 'Sunucu Aktif · Tailscale veya Wi-Fi bekleniyor'
      : transportMode === 'lan_client'
        ? status === 'connected'
          ? latencyMs
            ? `${isTailscaleIpAddress(lanHost) ? 'Tailscale' : 'Ağ'} Bağlı (${lanHost}) · ${latencyMs} ms`
            : `Bağlı (${lanHost})`
          : status === 'connecting'
            ? `Bağlanılıyor (${lanHost})...`
            : 'Tailscale veya Wi-Fi tableti seçin'
        : status === 'connected'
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
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">AsafAir Cihaz Eşleştirme</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate tabular-nums">{statusText}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#232833] cursor-pointer shrink-0"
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
                    ? 'bg-emerald-600 border-emerald-600 text-white'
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
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'bg-slate-50 dark:bg-[#0E1013] border-slate-200 dark:border-[#2A303C] text-slate-700 dark:text-slate-300'
                }`}
              >
                <Tablet className="w-4 h-4" />
                Tablet (Alıcı)
              </button>
            </div>
          </div>

          {/* ANDROID APK: TABLET EMBEDDED TAILSCALE + LAN HOST PANEL */}
          {transportMode === 'lan_host' && (
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0E1013] border border-emerald-500/35 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                  <Globe className="w-4 h-4 text-emerald-500" />
                  Tailscale ve Yerel Ağ (LAN) Sunucusu Aktif
                </div>
                <button
                  type="button"
                  onClick={onRefreshLocalIp}
                  className="min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-[#1B2029] border border-slate-200 dark:border-[#2C323F] text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  IP Yenile
                </button>
              </div>

              {/* Tailscale IP Row */}
              <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#262B35]">
                <div className="min-w-0">
                  <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                    Tailscale IP (100.x.x.x)
                  </div>
                  <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white truncate">
                    {networkInfo.tailscaleIp ? `${networkInfo.tailscaleIp}:${lanPort}` : 'Tailscale VPN algılanmadı'}
                  </div>
                </div>
                {networkInfo.tailscaleIp && (
                  <button
                    type="button"
                    onClick={() => handleCopy(networkInfo.tailscaleIp, 'ts')}
                    className="min-h-[36px] px-3 rounded-lg bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    {copiedKey === 'ts' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedKey === 'ts' ? 'Kopyalandı' : 'Kopyala'}
                  </button>
                )}
              </div>

              {/* Local Wi-Fi LAN IP Row */}
              <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#262B35]">
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                    <Wifi className="w-3 h-3" />
                    Yerel Wi-Fi / Hotspot IP
                  </div>
                  <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-white truncate">
                    {networkInfo.wifiIp ? `${networkInfo.wifiIp}:${lanPort}` : 'Wi-Fi / Hotspot bulunamadı'}
                  </div>
                </div>
                {networkInfo.wifiIp && (
                  <button
                    type="button"
                    onClick={() => handleCopy(networkInfo.wifiIp, 'wifi')}
                    className="min-h-[36px] px-3 rounded-lg bg-slate-100 dark:bg-[#232833] text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    {copiedKey === 'wifi' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedKey === 'wifi' ? 'Kopyalandı' : 'Kopyala'}
                  </button>
                )}
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Sunucu hem Tailscale hem de Wi-Fi arayüzünü aynı anda dinler. Telefonda yukarıdaki Tailscale IP&apos;sini
                (veya tabletin Tailscale MagicDNS cihaz adını) bir kez eklediğinizde sonraki taramalarda otomatik bulunur.
              </p>
            </div>
          )}

          {/* ANDROID APK: PHONE TAILSCALE + LAN DISCOVERY & DIRECT CONNECT */}
          {transportMode === 'lan_client' && (
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0E1013] border border-emerald-500/35 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                    <Radio className="w-4 h-4 text-emerald-500 shrink-0" />
                    Tailscale ve Wi-Fi Cihaz Bulma
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {networkInfo.tailscaleIp
                      ? `Bu telefon Tailscale: ${networkInfo.tailscaleIp}`
                      : 'Tailscale VPN kapalı (sadece yerel Wi-Fi aktif)'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleProbeTypedTarget}
                  disabled={isDiscovering}
                  className="min-h-[36px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isDiscovering ? 'animate-spin' : ''}`} />
                  {isDiscovering ? 'Taranıyor...' : 'Ağı Tara'}
                </button>
              </div>

              {/* Discovered Live Tablets (Tailscale + Wi-Fi) */}
              {discoveredHosts.length > 0 ? (
                <div className="space-y-2">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Çevrimiçi AsafAir Tabletleri (Tek dokunuşla bağlan)
                  </div>
                  {discoveredHosts.map((host) => {
                    const connectIp = host.tailscaleIp || host.ip;
                    const isCurrent = (lanHost === connectIp || lanHost === host.ip) && status === 'connected';
                    const isTs = host.networkType === 'tailscale' || Boolean(host.tailscaleIp);
                    return (
                      <div
                        key={`${host.ip}:${host.port}`}
                        className={`w-full px-3.5 py-2.5 rounded-xl border transition-colors ${
                          isCurrent
                            ? 'bg-emerald-600/10 border-emerald-500'
                            : 'bg-white dark:bg-[#16191F] border-slate-200 dark:border-[#2A303C]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                              {host.name || 'AsafAir Tablet'}
                            </div>
                            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                              {isTs ? 'Tailscale' : 'Wi-Fi LAN'} · {connectIp}:{host.port}
                              {host.roomCode ? ` · Oda ${host.roomCode}` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onConnectLanHost(connectIp, host.roomCode || undefined)}
                            className="min-h-[36px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shrink-0 cursor-pointer"
                          >
                            {isCurrent ? 'Bağlı' : 'Bağlan'}
                          </button>
                        </div>
                        {host.tailscaleIp && host.wifiIp && host.tailscaleIp !== host.wifiIp && (
                          <div className="flex items-center gap-3 mt-2 pt-2 border-t border-slate-100 dark:border-[#232833] text-[11px]">
                            <button
                              type="button"
                              onClick={() => onConnectLanHost(host.tailscaleIp!, host.roomCode || undefined)}
                              className="text-emerald-600 dark:text-emerald-400 hover:underline font-mono tabular-nums cursor-pointer"
                            >
                              Tailscale: {host.tailscaleIp}
                            </button>
                            <span aria-hidden="true" className="text-slate-400">·</span>
                            <button
                              type="button"
                              onClick={() => onConnectLanHost(host.wifiIp!, host.roomCode || undefined)}
                              className="text-slate-600 dark:text-slate-300 hover:underline font-mono tabular-nums cursor-pointer"
                            >
                              Wi-Fi: {host.wifiIp}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {isDiscovering
                    ? 'Yerel Wi-Fi ve kayıtlı Tailscale cihazları taranıyor...'
                    : 'Tailscale VPN yayın (broadcast) paketlerini geçirmediği için tabletin 100.x.x.x Tailscale IP adresini veya MagicDNS cihaz adını aşağıdan bir kez ekleyin; sonraki taramalarda otomatik bulunur.'}
                </p>
              )}

              {/* Tailscale IP / MagicDNS / LAN IP Input */}
              <form onSubmit={handleManualHostSubmit} className="space-y-2 pt-2 border-t border-slate-200 dark:border-[#242933]">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400 block">
                  Tailscale IP (100.x.x.x), MagicDNS Adı veya Wi-Fi IP
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={lanIpInput}
                    onChange={(e) => setLanIpInput(e.target.value)}
                    placeholder="Örn: 100.84.12.5 veya galaxy-tab"
                    className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#2A303C] text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="submit"
                    disabled={!lanIpInput.trim()}
                    className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    Bağlan
                  </button>
                </div>
                {lanHost && (
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
                    <span className="font-mono tabular-nums">Hedef: {lanHost}:{lanPort}</span>
                    <button
                      type="button"
                      onClick={onDisconnectLanHost}
                      className="text-red-500 hover:underline font-medium cursor-pointer"
                    >
                      Bağlantıyı Kes
                    </button>
                  </div>
                )}
              </form>

              {/* Saved Tailscale / LAN Devices */}
              {savedTailscaleTargets.length > 0 && (
                <div className="pt-2 border-t border-slate-200 dark:border-[#242933] space-y-1.5">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Kayıtlı Tailscale / Ağ Cihazları (Taramada otomatik kontrol edilir)
                  </div>
                  <div className="space-y-1.5">
                    {savedTailscaleTargets.map((target) => (
                      <div
                        key={target}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-[#16191F] border border-slate-200 dark:border-[#262B35]"
                      >
                        <button
                          type="button"
                          onClick={() => onConnectLanHost(target)}
                          className="flex-1 text-left text-xs font-mono tabular-nums text-slate-800 dark:text-slate-200 hover:text-emerald-500 truncate cursor-pointer"
                        >
                          {target}
                        </button>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onConnectLanHost(target)}
                            className="min-h-[30px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#232833] text-[11px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                          >
                            Bağlan
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveTailscaleTarget(target)}
                            className="min-h-[30px] min-w-[30px] rounded-lg flex items-center justify-center text-slate-400 hover:text-red-500 cursor-pointer"
                            aria-label={`${target} kaydını sil`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Room Code + QR (shown for Tablet Host and WebSocket Preview) */}
          {transportMode !== 'lan_client' && (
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
                    onClick={() => handleCopy(shareUrl, 'url')}
                    className="min-h-[36px] px-3 rounded-lg bg-white dark:bg-[#1B2029] border border-slate-200 dark:border-[#2C323F] text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedKey === 'url' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedKey === 'url' ? 'Kopyalandı' : 'Bağlantıyı Kopyala'}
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
          )}

          {/* Join Another Room Code (WebSocket mode only) */}
          {transportMode === 'websocket' && (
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
                  className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-[#0E1013] border border-slate-200 dark:border-[#2A303C] text-sm font-mono uppercase tracking-widest text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  disabled={joinInput.length !== 6}
                  className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  Bağlan
                </button>
              </div>
            </form>
          )}

          {errorMsg && <p className="text-xs text-red-500">{errorMsg}</p>}

          {/* Connected Peers List */}
          <div className="pt-3 border-t border-slate-200 dark:border-[#262B35]">
            <div className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
              Bağlı Cihazlar ({peers.length})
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

          {transportMode === 'websocket' && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
              Android APK kurulumunda harici sunucu gerekmez; AsafAir hem Tailscale (100.x.x.x / MagicDNS) hem de yerel Wi-Fi üzerinden doğrudan bağlanır.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
