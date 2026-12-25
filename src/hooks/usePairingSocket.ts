import { useCallback, useEffect, useRef, useState } from 'react';
import {
  connectAndroidLanClient,
  decodeBase64Utf8,
  disconnectAndroidLanClient,
  getAndroidLanPort,
  getAndroidNetworkInfo,
  isAndroidLanBridgeAvailable,
  loadSavedTailscaleTargets,
  removeTailscaleTarget,
  saveTailscaleTarget,
  sendAndroidLanMessage,
  startAndroidLanServer,
  stopAndroidLanServer,
  triggerAndroidLanDiscovery,
  type AndroidNetworkInfo,
  type LanDiscoveredHost,
} from '../lib/storage';
import type {
  ActionId,
  AppSettings,
  DeviceRole,
  InputSource,
  NahEffectSettings,
  RemoteAppInfo,
  RoomPeer,
  WsClientMessage,
  WsServerMessage,
} from '../types/control';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';
export type TransportMode = 'lan_host' | 'lan_client' | 'websocket';

interface UsePairingSocketOptions {
  roomCode: string;
  role: DeviceRole;
  deviceName: string;
  customServerUrl: string;
  lanHost: string;
  lanMatchRoomCode?: boolean;
  onRoomCodeSynced?: (code: string) => void;
  onCursorDelta?: (dx: number, dy: number, source: InputSource) => void;
  onCursorAbsolute?: (x: number, y: number, source: InputSource) => void;
  onPointerDown?: (x: number | undefined, y: number | undefined, source: InputSource) => void;
  onPointerUp?: (x: number | undefined, y: number | undefined, source: InputSource) => void;
  onCursorScroll?: (dx: number, dy: number) => void;
  onVolumeSet?: (level: number, source: InputSource) => void;
  onRemoteAction?: (
    action: ActionId,
    source: InputSource,
    gestureLabel: string,
    customLabel?: string,
    pin?: string,
    nahEffect?: NahEffectSettings
  ) => void;
  onTextInput?: (text: string) => void;
  onSettingsSync?: (settings: Partial<AppSettings>) => void;
  onAppsScanRequest?: () => void;
  onAppsList?: (apps: RemoteAppInfo[], scannedAt: number) => void;
  onAppLaunch?: (packageName: string, label: string, aliasKey?: string) => void;
}

interface TouchAirLanWindowCallbacks {
  __touchAirLanMessage?: (b64: string) => void;
  __touchAirLanState?: (b64: string) => void;
  __touchAirLanHosts?: (b64: string) => void;
}

function resolveWebSocketUrl(customServerUrl: string): string {
  const trimmed = customServerUrl.trim();
  if (trimmed) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'ws:' || parsed.protocol === 'wss:') {
        return parsed.pathname && parsed.pathname !== '/' ? parsed.toString() : `${parsed.origin}/ws`;
      }
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        const wsProtocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
        return `${wsProtocol}//${parsed.host}/ws`;
      }
    } catch {
      // fallback to window location
    }
  }

  if (typeof window === 'undefined') return 'ws://localhost:3000/ws';
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

export function usePairingSocket(options: UsePairingSocketOptions) {
  const { roomCode, role, deviceName, customServerUrl, lanHost, lanMatchRoomCode = true } = options;

  const hasAndroidLan = isAndroidLanBridgeAvailable();
  const useAndroidLan = hasAndroidLan && !customServerUrl.trim();
  const transportMode: TransportMode = useAndroidLan
    ? role === 'tablet'
      ? 'lan_host'
      : 'lan_client'
    : 'websocket';

  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [peers, setPeers] = useState<RoomPeer[]>([]);
  const [clientId, setClientId] = useState<string | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [networkInfo, setNetworkInfo] = useState<AndroidNetworkInfo>(() =>
    hasAndroidLan
      ? getAndroidNetworkInfo()
      : { tailscaleIp: '', wifiIp: '', primaryIp: '', port: 8765 }
  );
  const [lanPort] = useState<number>(() => (hasAndroidLan ? getAndroidLanPort() : 8765));
  const [discoveredHosts, setDiscoveredHosts] = useState<LanDiscoveredHost[]>([]);
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [savedTailscaleTargets, setSavedTailscaleTargets] = useState<string[]>(() =>
    loadSavedTailscaleTargets()
  );

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const discoveryTimeoutRef = useRef<number | null>(null);
  const transportModeRef = useRef<TransportMode>(transportMode);
  transportModeRef.current = transportMode;
  const savedTargetsRef = useRef<string[]>(savedTailscaleTargets);
  savedTargetsRef.current = savedTailscaleTargets;
  const lanHostRef = useRef<string>(lanHost);
  lanHostRef.current = lanHost;
  const callbacksRef = useRef(options);
  callbacksRef.current = options;

  const handleIncomingMessage = useCallback((data: WsServerMessage) => {
    switch (data.type) {
      case 'room:joined':
        setClientId(data.clientId);
        setPeers(data.peers);
        setErrorMsg(null);
        if (data.roomCode && /^[A-Z0-9]{6}$/.test(data.roomCode)) {
          callbacksRef.current.onRoomCodeSynced?.(data.roomCode);
        }
        break;
      case 'room:peers':
        setPeers(data.peers);
        break;
      case 'cursor:delta':
        callbacksRef.current.onCursorDelta?.(data.dx, data.dy, data.source);
        break;
      case 'cursor:absolute':
        callbacksRef.current.onCursorAbsolute?.(data.x, data.y, data.source);
        break;
      case 'pointer:down':
        callbacksRef.current.onPointerDown?.(data.x, data.y, data.source);
        break;
      case 'pointer:up':
        callbacksRef.current.onPointerUp?.(data.x, data.y, data.source);
        break;
      case 'cursor:scroll':
        callbacksRef.current.onCursorScroll?.(data.dx, data.dy);
        break;
      case 'volume:set':
        callbacksRef.current.onVolumeSet?.(data.level, data.source);
        break;
      case 'action:trigger':
        callbacksRef.current.onRemoteAction?.(
          data.action,
          data.source,
          data.gestureLabel,
          data.customLabel,
          data.pin,
          data.nahEffect
        );
        break;
      case 'text:input':
        callbacksRef.current.onTextInput?.(data.text);
        break;
      case 'settings:sync':
        callbacksRef.current.onSettingsSync?.(data.settings);
        break;
      case 'apps:scan':
        callbacksRef.current.onAppsScanRequest?.();
        break;
      case 'apps:list':
        callbacksRef.current.onAppsList?.(data.apps, data.scannedAt);
        break;
      case 'app:launch':
        callbacksRef.current.onAppLaunch?.(data.packageName, data.label, data.aliasKey);
        break;
      case 'pong':
        setLatencyMs(Math.max(1, Date.now() - data.ts));
        break;
      case 'error':
        setErrorMsg(data.message);
        break;
    }
  }, []);

  const sendMessage = useCallback((msg: WsClientMessage) => {
    const serialized = JSON.stringify(msg);
    if (transportModeRef.current !== 'websocket') {
      sendAndroidLanMessage(serialized);
      return;
    }
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    }
  }, []);

  const refreshLocalLanIp = useCallback(() => {
    if (!isAndroidLanBridgeAvailable()) return;
    setNetworkInfo(getAndroidNetworkInfo());
  }, []);

  const discoverLanHosts = useCallback((extraTargets: string[] = []) => {
    if (!isAndroidLanBridgeAvailable()) return;
    setIsDiscovering(true);
    setNetworkInfo(getAndroidNetworkInfo());
    if (discoveryTimeoutRef.current) {
      window.clearTimeout(discoveryTimeoutRef.current);
    }
    const combined = Array.from(
      new Set(
        [...savedTargetsRef.current, lanHostRef.current, ...extraTargets]
          .map((item) => item.trim())
          .filter(Boolean)
      )
    );
    triggerAndroidLanDiscovery(combined);
    discoveryTimeoutRef.current = window.setTimeout(() => {
      setIsDiscovering(false);
    }, 2600);
  }, []);

  const addTailscaleTarget = useCallback((target: string) => {
    const next = saveTailscaleTarget(target);
    setSavedTailscaleTargets(next);
    return next;
  }, []);

  const deleteTailscaleTarget = useCallback((target: string) => {
    const next = removeTailscaleTarget(target);
    setSavedTailscaleTargets(next);
    return next;
  }, []);

  // Android Native Tailscale + Wi-Fi LAN Transport Effect
  useEffect(() => {
    if (!useAndroidLan) return;

    let disposed = false;
    let ipRefreshTimer: number | null = null;
    let clientRetryAttempt = 0;

    const win = window as unknown as TouchAirLanWindowCallbacks;

    win.__touchAirLanMessage = (b64: string) => {
      if (disposed) return;
      try {
        const decoded = decodeBase64Utf8(b64);
        const data = JSON.parse(decoded) as WsServerMessage;
        handleIncomingMessage(data);
      } catch {
        // ignore malformed frames
      }
    };

    win.__touchAirLanHosts = (b64: string) => {
      if (disposed) return;
      setIsDiscovering(false);
      if (discoveryTimeoutRef.current) {
        window.clearTimeout(discoveryTimeoutRef.current);
        discoveryTimeoutRef.current = null;
      }
      try {
        const decoded = decodeBase64Utf8(b64);
        const hosts = JSON.parse(decoded) as LanDiscoveredHost[];
        if (Array.isArray(hosts)) {
          setDiscoveredHosts(hosts);
          // Automatically remember any discovered Tailscale IP so remote reconnect works seamlessly later
          let updatedTargets: string[] | null = null;
          for (const h of hosts) {
            if (h.tailscaleIp) {
              updatedTargets = saveTailscaleTarget(h.tailscaleIp);
            }
          }
          if (updatedTargets) {
            setSavedTailscaleTargets(updatedTargets);
          }
        }
      } catch {
        // ignore malformed discovery payload
      }
    };

    win.__touchAirLanState = (b64: string) => {
      if (disposed) return;
      try {
        const decoded = decodeBase64Utf8(b64);
        const state = JSON.parse(decoded) as { status?: string; detail?: string };
        const nextStatus = state.status;
        const detail = state.detail ?? '';

        if (nextStatus === 'connected') {
          clientRetryAttempt = 0;
          setStatus('connected');
          setErrorMsg(null);
          setNetworkInfo(getAndroidNetworkInfo());
          if (role === 'phone') {
            if (pingTimerRef.current) window.clearInterval(pingTimerRef.current);
            sendAndroidLanMessage(JSON.stringify({ type: 'ping', ts: Date.now() } satisfies WsClientMessage));
            pingTimerRef.current = window.setInterval(() => {
              sendAndroidLanMessage(JSON.stringify({ type: 'ping', ts: Date.now() } satisfies WsClientMessage));
            }, 6000);
          }
        } else if (nextStatus === 'connecting') {
          setStatus('connecting');
          setErrorMsg(null);
        } else if (nextStatus === 'error') {
          setStatus('error');
          setErrorMsg(detail || 'Ağ bağlantısı kurulamadı.');
          if (pingTimerRef.current) {
            window.clearInterval(pingTimerRef.current);
            pingTimerRef.current = null;
          }
        } else {
          setStatus('disconnected');
          setLatencyMs(null);
          if (pingTimerRef.current) {
            window.clearInterval(pingTimerRef.current);
            pingTimerRef.current = null;
          }
          // Auto-retry Tailscale / LAN client connection if user has selected a Tablet host
          if (role === 'phone' && lanHost.trim() && !disposed) {
            const delay = Math.min(8000, 2000 * Math.pow(1.4, clientRetryAttempt));
            clientRetryAttempt += 1;
            if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
            reconnectTimerRef.current = window.setTimeout(() => {
              if (!disposed && lanHost.trim()) {
                connectAndroidLanClient(
                  lanHost.trim(),
                  lanPort,
                  lanMatchRoomCode ? roomCode : '',
                  role,
                  deviceName
                );
              }
            }, delay);
          }
        }
      } catch {
        // ignore malformed state payload
      }
    };

    if (role === 'tablet') {
      disconnectAndroidLanClient();
      setStatus('connecting');
      setErrorMsg(null);
      startAndroidLanServer(roomCode, deviceName);
      setNetworkInfo(getAndroidNetworkInfo());
      setStatus('connected');

      ipRefreshTimer = window.setInterval(() => {
        if (!disposed) {
          setNetworkInfo(getAndroidNetworkInfo());
        }
      }, 5000);
    } else {
      stopAndroidLanServer();
      setPeers([]);
      setClientId(null);
      setLatencyMs(null);
      setNetworkInfo(getAndroidNetworkInfo());
      if (lanHost.trim()) {
        setStatus('connecting');
        setErrorMsg(null);
        connectAndroidLanClient(
          lanHost.trim(),
          lanPort,
          lanMatchRoomCode ? roomCode : '',
          role,
          deviceName
        );
      } else {
        disconnectAndroidLanClient();
        setStatus('disconnected');
        setErrorMsg(null);
        discoverLanHosts();
      }
    }

    return () => {
      disposed = true;
      if (ipRefreshTimer) window.clearInterval(ipRefreshTimer);
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (pingTimerRef.current) {
        window.clearInterval(pingTimerRef.current);
        pingTimerRef.current = null;
      }
      if (discoveryTimeoutRef.current) {
        window.clearTimeout(discoveryTimeoutRef.current);
        discoveryTimeoutRef.current = null;
      }
      delete win.__touchAirLanMessage;
      delete win.__touchAirLanState;
      delete win.__touchAirLanHosts;
      if (role === 'tablet') {
        stopAndroidLanServer();
      } else {
        disconnectAndroidLanClient();
      }
    };
  }, [
    useAndroidLan,
    role,
    roomCode,
    deviceName,
    lanHost,
    lanPort,
    lanMatchRoomCode,
    handleIncomingMessage,
    discoverLanHosts,
  ]);

  // Web Browser / Custom Server WebSocket Transport Effect
  useEffect(() => {
    if (useAndroidLan) return;

    let disposed = false;
    let attempt = 0;

    const connect = () => {
      if (disposed) return;
      const wsUrl = resolveWebSocketUrl(customServerUrl);
      setStatus('connecting');
      setErrorMsg(null);

      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        setStatus('error');
        setErrorMsg('WebSocket sunucusuna bağlanılamadı.');
        return;
      }

      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) {
          ws.close();
          return;
        }
        attempt = 0;
        setStatus('connected');
        setErrorMsg(null);
        ws.send(
          JSON.stringify({
            type: 'room:join',
            roomCode,
            role,
            deviceName,
          } satisfies WsClientMessage)
        );

        pingTimerRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping', ts: Date.now() } satisfies WsClientMessage));
          }
        }, 8000);
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data as string) as WsServerMessage;
          handleIncomingMessage(data);
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (pingTimerRef.current) {
          window.clearInterval(pingTimerRef.current);
          pingTimerRef.current = null;
        }
        if (disposed) return;
        setStatus('disconnected');
        const delay = Math.min(8000, 900 * Math.pow(1.6, attempt));
        attempt += 1;
        reconnectTimerRef.current = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        if (!disposed) {
          setErrorMsg('Bağlantı kesildi, yeniden bağlanılıyor...');
        }
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (pingTimerRef.current) window.clearInterval(pingTimerRef.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [useAndroidLan, roomCode, role, deviceName, customServerUrl, handleIncomingMessage]);

  const otherPeers = peers.filter((p) => p.id !== clientId);

  return {
    status,
    peers,
    otherPeers,
    clientId,
    latencyMs,
    errorMsg,
    transportMode,
    localLanIp: networkInfo.primaryIp,
    networkInfo,
    lanPort,
    discoveredHosts,
    isDiscovering,
    savedTailscaleTargets,
    addTailscaleTarget,
    deleteTailscaleTarget,
    discoverLanHosts,
    refreshLocalLanIp,
    sendMessage,
  };
}
