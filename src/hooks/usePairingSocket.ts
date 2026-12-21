import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ActionId,
  AppSettings,
  DeviceRole,
  InputSource,
  RoomPeer,
  WsClientMessage,
  WsServerMessage,
} from '../types/control';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

interface UsePairingSocketOptions {
  roomCode: string;
  role: DeviceRole;
  deviceName: string;
  customServerUrl: string;
  onCursorDelta?: (dx: number, dy: number, source: InputSource) => void;
  onCursorAbsolute?: (x: number, y: number, source: InputSource) => void;
  onCursorScroll?: (dx: number, dy: number) => void;
  onRemoteAction?: (action: ActionId, source: InputSource, gestureLabel: string, customLabel?: string) => void;
  onTextInput?: (text: string) => void;
  onSettingsSync?: (settings: Partial<AppSettings>) => void;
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
  const { roomCode, role, deviceName, customServerUrl } = options;

  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [peers, setPeers] = useState<RoomPeer[]>([]);
  const [clientId, setClientId] = useState<string | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const callbacksRef = useRef(options);
  callbacksRef.current = options;

  const sendMessage = useCallback((msg: WsClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  useEffect(() => {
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
          switch (data.type) {
            case 'room:joined':
              setClientId(data.clientId);
              setPeers(data.peers);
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
            case 'cursor:scroll':
              callbacksRef.current.onCursorScroll?.(data.dx, data.dy);
              break;
            case 'action:trigger':
              callbacksRef.current.onRemoteAction?.(data.action, data.source, data.gestureLabel, data.customLabel);
              break;
            case 'text:input':
              callbacksRef.current.onTextInput?.(data.text);
              break;
            case 'settings:sync':
              callbacksRef.current.onSettingsSync?.(data.settings);
              break;
            case 'pong':
              setLatencyMs(Math.max(1, Date.now() - data.ts));
              break;
            case 'error':
              setErrorMsg(data.message);
              break;
          }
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
  }, [roomCode, role, deviceName, customServerUrl]);

  const otherPeers = peers.filter((p) => p.id !== clientId);

  return {
    status,
    peers,
    otherPeers,
    clientId,
    latencyMs,
    errorMsg,
    sendMessage,
  };
}
