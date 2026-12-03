import { Server, matchMaker } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import http from 'node:http';
import { createStaticRequestHandler } from '../server.mjs';
import { openDatabase, resolveDefaultDbPath } from './db.mjs';
import { LiftRoom } from './lift-room.mjs';
import { ProfileRepository } from './profile-repository.mjs';
import { ReportStore } from './report-store.mjs';
import { roomRegistry } from './room-registry.mjs';

function readJsonBody(req, maxBytes = 65536) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return Promise.resolve(req.body);
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('Invalid JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

/**
 * Create a unified HTTP + Colyseus WebSocket server serving static simulator assets,
 * /health, /api/rooms/resolve, /api/profile/*, and isolated 10-player LiftRoom sessions on a single port.
 */
export async function createMultiplayerServer({
  port = Number(process.env.PORT) || 4173,
  host = process.env.HOST || '0.0.0.0',
  greet = false,
  registry = roomRegistry,
  reportStore = null,
  dbPath = resolveDefaultDbPath(),
} = {}) {
  const db = openDatabase(dbPath);
  const profileRepo = new ProfileRepository(db);
  const activeReportStore = reportStore || new ReportStore({ db });
  const startedAt = Date.now();
  let shuttingDown = false;

  const httpServer = http.createServer();
  const staticHandler = createStaticRequestHandler();

  const gameServer = new Server({
    transport: new WebSocketTransport({ server: httpServer }),
    greet,
    gracefullyShutdown: false,
    express: (app) => {
      app.get('/health', async (_req, res) => {
        const uptimeSec = Math.floor((Date.now() - startedAt) / 1000);
        const memoryMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
        try {
          db.prepare('SELECT 1 AS ok').get();
          const rooms = await matchMaker.query({ name: 'lift' });
          const clients = rooms.reduce((sum, r) => sum + (Number(r.clients) || 0), 0);
          res.json({
            ok: true,
            status: 'ok',
            db: 'ok',
            rooms: rooms.length,
            clients,
            uptimeSec,
            memoryMb,
            shuttingDown,
          });
        } catch {
          res.status(500).json({
            ok: false,
            status: 'error',
            db: 'error',
            rooms: 0,
            clients: 0,
            uptimeSec,
            memoryMb,
            shuttingDown,
          });
        }
      });

      app.get('/ready', (_req, res) => {
        if (shuttingDown) {
          res.status(503).json({ ok: false, ready: false, db: 'closing' });
          return;
        }
        try {
          db.prepare('SELECT 1 AS ok').get();
          res.json({ ok: true, ready: true, db: 'ok' });
        } catch {
          res.status(503).json({ ok: false, ready: false, db: 'error' });
        }
      });

      app.get('/api/rooms/resolve', (req, res) => {
        const entry = registry.resolve(req.query?.code);
        if (!entry) {
          res.status(404).json({ ok: false, error: '해당 코드의 비공개 세션을 찾을 수 없습니다.' });
          return;
        }
        res.json({
          ok: true,
          roomId: entry.roomId,
          roomCode: entry.roomCode,
          clients: entry.clients,
          maxClients: entry.maxClients,
        });
      });

      app.post('/api/profile/guest', async (req, res) => {
        try {
          const body = await readJsonBody(req);
          const headerToken = typeof req.headers['x-guest-token'] === 'string' ? req.headers['x-guest-token'] : null;
          const profile = profileRepo.issueOrLoad(body?.token ?? headerToken, {
            avatarPreset: body?.avatarPreset ?? 0,
          });
          res.json({ ok: true, profile });
        } catch (err) {
          res.status(err?.status || 400).json({ ok: false, error: err?.message || 'Bad request' });
        }
      });

      app.put('/api/profile/save', async (req, res) => {
        try {
          const body = await readJsonBody(req);
          const token =
            (typeof req.headers['x-guest-token'] === 'string' && req.headers['x-guest-token']) || body?.token;
          const saved = profileRepo.saveProgress(token, {
            avatarPreset: body?.avatarPreset,
            stay: body?.stay,
            room: body?.room,
          });
          if (!saved) {
            res.status(401).json({ ok: false, error: '유효하지 않은 게스트 토큰입니다.' });
            return;
          }
          res.json({ ok: true, updatedAt: saved.updatedAt, profile: saved });
        } catch (err) {
          res.status(err?.status || 400).json({ ok: false, error: err?.message || 'Bad request' });
        }
      });

      app.get('/', staticHandler);
      app.use(staticHandler);
    },
  });

  gameServer.define('lift', LiftRoom, { registry, reportStore: activeReportStore, profileRepo });

  await gameServer.listen(port, host);
  const address = httpServer.address();
  const boundPort = typeof address === 'object' && address ? address.port : port;

  return {
    httpServer,
    gameServer,
    db,
    profileRepo,
    registry,
    reportStore: activeReportStore,
    port: boundPort,
    async close() {
      shuttingDown = true;
      await gameServer.gracefullyShutdown(false);
      await new Promise((resolve) => {
        if (!httpServer.listening) {
          resolve();
          return;
        }
        httpServer.close(() => resolve());
      });
      try {
        db.close();
      } catch {}
    },
  };
}
