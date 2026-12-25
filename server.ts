import express from 'express';
import http from 'http';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import type { DeviceRole, RoomPeer, WsClientMessage, WsServerMessage } from './src/types/control.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

const ROOM_CODE_REGEX = /^[A-Z0-9]{6}$/;
const MAX_ROOMS = 500;
const MAX_PEERS_PER_ROOM = 6;
const ROOM_TTL_MS = 2 * 60 * 60 * 1000;

interface ConnectedClient {
  id: string;
  ws: WebSocket;
  roomCode: string | null;
  role: DeviceRole;
  name: string;
  connectedAt: number;
}

interface RoomState {
  code: string;
  clients: Map<string, ConnectedClient>;
  lastActivity: number;
}

const rooms = new Map<string, RoomState>();

function safeSend(ws: WebSocket, payload: WsServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function getPeerList(room: RoomState): RoomPeer[] {
  return Array.from(room.clients.values()).map((c) => ({
    id: c.id,
    role: c.role,
    name: c.name,
    connectedAt: c.connectedAt,
  }));
}

function broadcastToRoom(room: RoomState, payload: WsServerMessage, excludeClientId?: string): void {
  const encoded = JSON.stringify(payload);
  for (const [id, client] of room.clients.entries()) {
    if (excludeClientId && id === excludeClientId) continue;
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(encoded);
    }
  }
}

function leaveCurrentRoom(client: ConnectedClient): void {
  if (!client.roomCode) return;
  const room = rooms.get(client.roomCode);
  if (room) {
    room.clients.delete(client.id);
    if (room.clients.size === 0) {
      rooms.delete(client.roomCode);
    } else {
      room.lastActivity = Date.now();
      broadcastToRoom(room, { type: 'room:peers', peers: getPeerList(room) });
    }
  }
  client.roomCode = null;
}

function clampNumber(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(min, Math.min(max, value));
}

function sanitizeLabel(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

// Periodically evict stale rooms
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    if (room.clients.size === 0 || now - room.lastActivity > ROOM_TTL_MS) {
      rooms.delete(code);
    }
  }
}, 5 * 60 * 1000);

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeRooms: rooms.size, uptimeSec: Math.floor(process.uptime()) });
  });

  const mpWasmDir = path.resolve(__dirname, 'node_modules/@mediapipe/tasks-vision/wasm');
  app.use('/mediapipe/wasm', express.static(mpWasmDir, { maxAge: '7d' }));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = http.createServer(app);

  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 128 * 1024,
  });

  wss.on('connection', (ws) => {
    const client: ConnectedClient = {
      id: crypto.randomUUID(),
      ws,
      roomCode: null,
      role: 'phone',
      name: 'Cihaz',
      connectedAt: Date.now(),
    };

    ws.on('message', (raw) => {
      let msg: WsClientMessage;
      try {
        msg = JSON.parse(raw.toString('utf8')) as WsClientMessage;
      } catch {
        safeSend(ws, { type: 'error', message: 'Geçersiz veri formatı.' });
        return;
      }

      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'ping') {
        safeSend(ws, { type: 'pong', ts: typeof msg.ts === 'number' ? msg.ts : Date.now() });
        return;
      }

      if (msg.type === 'room:join') {
        const normalizedCode = sanitizeLabel(msg.roomCode, 10).toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (!ROOM_CODE_REGEX.test(normalizedCode)) {
          safeSend(ws, { type: 'error', message: 'Oda kodu 6 karakterli harf ve rakamlardan oluşmalıdır.' });
          return;
        }

        const role: DeviceRole = msg.role === 'tablet' ? 'tablet' : 'phone';
        const deviceName = sanitizeLabel(msg.deviceName, 40) || (role === 'tablet' ? 'Tablet' : 'Telefon');

        leaveCurrentRoom(client);

        let room = rooms.get(normalizedCode);
        if (!room) {
          if (rooms.size >= MAX_ROOMS) {
            safeSend(ws, { type: 'error', message: 'Sunucu kapasitesi dolu, lütfen daha sonra tekrar deneyin.' });
            return;
          }
          room = { code: normalizedCode, clients: new Map(), lastActivity: Date.now() };
          rooms.set(normalizedCode, room);
        }

        if (room.clients.size >= MAX_PEERS_PER_ROOM) {
          safeSend(ws, { type: 'error', message: 'Bu eşleştirme odası dolu.' });
          return;
        }

        client.roomCode = normalizedCode;
        client.role = role;
        client.name = deviceName;
        room.clients.set(client.id, client);
        room.lastActivity = Date.now();

        const peers = getPeerList(room);
        safeSend(ws, { type: 'room:joined', roomCode: normalizedCode, clientId: client.id, peers });
        broadcastToRoom(room, { type: 'room:peers', peers }, client.id);
        return;
      }

      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room) return;
      room.lastActivity = Date.now();

      switch (msg.type) {
        case 'cursor:delta': {
          broadcastToRoom(
            room,
            {
              type: 'cursor:delta',
              dx: clampNumber(msg.dx, -500, 500),
              dy: clampNumber(msg.dy, -500, 500),
              source: msg.source === 'phone_camera' || msg.source === 'tablet_camera' ? msg.source : 'touchpad',
              senderId: client.id,
            },
            client.id
          );
          break;
        }
        case 'cursor:absolute': {
          broadcastToRoom(
            room,
            {
              type: 'cursor:absolute',
              x: clampNumber(msg.x, 0, 1),
              y: clampNumber(msg.y, 0, 1),
              source: msg.source === 'phone_camera' || msg.source === 'tablet_camera' ? msg.source : 'touchpad',
              senderId: client.id,
            },
            client.id
          );
          break;
        }
        case 'pointer:down':
        case 'pointer:up': {
          broadcastToRoom(
            room,
            {
              type: msg.type,
              x: typeof msg.x === 'number' && Number.isFinite(msg.x) ? clampNumber(msg.x, 0, 1) : undefined,
              y: typeof msg.y === 'number' && Number.isFinite(msg.y) ? clampNumber(msg.y, 0, 1) : undefined,
              source: msg.source === 'phone_camera' || msg.source === 'tablet_camera' ? msg.source : 'touchpad',
              senderId: client.id,
            },
            client.id
          );
          break;
        }
        case 'cursor:scroll': {
          broadcastToRoom(
            room,
            {
              type: 'cursor:scroll',
              dx: clampNumber(msg.dx, -400, 400),
              dy: clampNumber(msg.dy, -400, 400),
              senderId: client.id,
            },
            client.id
          );
          break;
        }
        case 'volume:set': {
          broadcastToRoom(
            room,
            {
              type: 'volume:set',
              level: Math.round(clampNumber(msg.level, 0, 100)),
              source:
                msg.source === 'phone_camera' || msg.source === 'tablet_camera' || msg.source === 'keyboard'
                  ? msg.source
                  : 'touchpad',
              senderId: client.id,
            },
            client.id
          );
          break;
        }
        case 'action:trigger': {
          const action = sanitizeLabel(msg.action, 40);
          if (!action) return;
          const validPresets = new Set(['nah_stamp', 'error_403', 'confetti_troll', 'custom']);
          const validColors = new Set(['crimson', 'amber', 'emerald', 'violet']);
          let nahEffect:
            | {
                preset: 'nah_stamp' | 'error_403' | 'confetti_troll' | 'custom';
                headline: string;
                subtitle: string;
                color: 'crimson' | 'amber' | 'emerald' | 'violet';
                durationMs: number;
                soundEnabled: boolean;
              }
            | undefined;
          if (msg.nahEffect && typeof msg.nahEffect === 'object') {
            const raw = msg.nahEffect;
            nahEffect = {
              preset:
                typeof raw.preset === 'string' && validPresets.has(raw.preset)
                  ? (raw.preset as 'nah_stamp' | 'error_403' | 'confetti_troll' | 'custom')
                  : 'nah_stamp',
              headline: sanitizeLabel(raw.headline, 32) || 'NAH ALIRSIN!',
              subtitle: sanitizeLabel(raw.subtitle, 60),
              color:
                typeof raw.color === 'string' && validColors.has(raw.color)
                  ? (raw.color as 'crimson' | 'amber' | 'emerald' | 'violet')
                  : 'crimson',
              durationMs: Math.round(clampNumber(raw.durationMs, 1200, 5000) || 2400),
              soundEnabled: raw.soundEnabled !== false,
            };
          }
          broadcastToRoom(
            room,
            {
              type: 'action:trigger',
              action: action as WsServerMessage extends { type: 'action:trigger'; action: infer A } ? A : never,
              source:
                msg.source === 'phone_camera' || msg.source === 'tablet_camera' || msg.source === 'keyboard'
                  ? msg.source
                  : 'touchpad',
              gestureLabel: sanitizeLabel(msg.gestureLabel, 80),
              customLabel: msg.customLabel ? sanitizeLabel(msg.customLabel, 40) : undefined,
              pin: msg.pin ? sanitizeLabel(msg.pin, 32) : undefined,
              nahEffect,
              senderId: client.id,
            },
            client.id
          );
          break;
        }
        case 'text:input': {
          const text = sanitizeLabel(msg.text, 200);
          if (!text) return;
          broadcastToRoom(room, { type: 'text:input', text, senderId: client.id }, client.id);
          break;
        }
        case 'settings:sync': {
          if (msg.settings && typeof msg.settings === 'object') {
            broadcastToRoom(room, { type: 'settings:sync', settings: msg.settings, senderId: client.id }, client.id);
          }
          break;
        }
        case 'apps:scan': {
          broadcastToRoom(room, { type: 'apps:scan', senderId: client.id }, client.id);
          break;
        }
        case 'apps:list': {
          if (Array.isArray(msg.apps)) {
            const validCats = new Set(['core', 'media', 'social', 'notes', 'tools', 'other']);
            const apps = msg.apps
              .slice(0, 180)
              .map((item) => {
                const packageName = sanitizeLabel(item?.packageName, 120);
                const label = sanitizeLabel(item?.label, 60);
                const category =
                  typeof item?.category === 'string' && validCats.has(item.category)
                    ? (item.category as 'core' | 'media' | 'social' | 'notes' | 'tools' | 'other')
                    : undefined;
                return packageName && label ? { packageName, label, category } : null;
              })
              .filter((item): item is NonNullable<typeof item> => item !== null);
            const scannedAt = typeof msg.scannedAt === 'number' && Number.isFinite(msg.scannedAt)
              ? msg.scannedAt
              : Date.now();
            broadcastToRoom(room, { type: 'apps:list', apps, scannedAt, senderId: client.id }, client.id);
          }
          break;
        }
        case 'app:launch': {
          const packageName = sanitizeLabel(msg.packageName, 120);
          const label = sanitizeLabel(msg.label, 60);
          const aliasKey = msg.aliasKey ? sanitizeLabel(msg.aliasKey, 40) : undefined;
          if (!packageName && !aliasKey && !label) return;
          broadcastToRoom(
            room,
            { type: 'app:launch', packageName, label: label || packageName, aliasKey, senderId: client.id },
            client.id
          );
          break;
        }
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom(client);
    });

    ws.on('error', () => {
      leaveCurrentRoom(client);
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`TouchAir server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start TouchAir server:', err);
  process.exit(1);
});
