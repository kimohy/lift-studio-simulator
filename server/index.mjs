import { Server, matchMaker } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { createStaticRequestHandler } from '../server.mjs';
import { getReportReason } from '../src/shared/phrases.js';
import { AuthRepository } from './auth-repository.mjs';
import { openDatabase, resolveDefaultDbPath } from './db.mjs';
import { GoogleOAuthService } from './google-oauth.mjs';
import { LiftRoom } from './lift-room.mjs';
import { ProfileRepository } from './profile-repository.mjs';
import { ReportStore } from './report-store.mjs';
import { roomRegistry } from './room-registry.mjs';

const SESSION_COOKIE_NAME = 'lift_session';
const SESSION_MAX_AGE_SEC = 30 * 24 * 60 * 60;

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

function parseCookies(req) {
  const header = req.headers?.cookie;
  const out = {};
  if (typeof header !== 'string' || !header) return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isHttpsRequest(req) {
  const forwarded = String(req.headers?.['x-forwarded-proto'] || '').toLowerCase();
  return Boolean(req.socket?.encrypted) || forwarded.includes('https');
}

function setSessionCookie(res, token, req) {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_MAX_AGE_SEC}`,
  ];
  if (isHttpsRequest(req)) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(res, req) {
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isHttpsRequest(req)) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function resolveSessionToken(req) {
  const auth = String(req.headers?.authorization || '');
  if (auth.startsWith('Bearer ')) {
    const bearer = auth.slice(7).trim();
    if (bearer) return bearer;
  }
  const headerToken = req.headers?.['x-auth-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }
  const cookies = parseCookies(req);
  return cookies[SESSION_COOKIE_NAME] || null;
}

function resolveRequestOrigin(req) {
  const proto = String(req.headers?.['x-forwarded-proto'] || '').split(',')[0].trim() || (req.socket?.encrypted ? 'https' : 'http');
  const host = req.headers?.['x-forwarded-host'] || req.headers?.host || 'localhost:4173';
  return `${proto}://${host}`;
}

function appendQueryParam(basePath, key, value) {
  const sep = basePath.includes('?') ? '&' : '?';
  return `${basePath}${sep}${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
}

/**
 * Create a unified HTTP + Colyseus WebSocket server serving static simulator assets,
 * /health, /api/rooms/resolve, /api/profile/*, /api/auth/*, and isolated 10-player LiftRoom sessions on a single port.
 */
export async function createMultiplayerServer({
  port = Number(process.env.PORT) || 4173,
  host = process.env.HOST || '0.0.0.0',
  greet = false,
  registry = roomRegistry,
  reportStore = null,
  dbPath = resolveDefaultDbPath(),
  adminToken = process.env.ADMIN_TOKEN || '',
  googleOAuth = null,
} = {}) {
  const db = openDatabase(dbPath);
  const profileRepo = new ProfileRepository(db);
  const authRepo = new AuthRepository(db);
  const googleService =
    googleOAuth instanceof GoogleOAuthService
      ? googleOAuth
      : new GoogleOAuthService(googleOAuth || {});
  const activeReportStore = reportStore || new ReportStore({ db });
  const startedAt = Date.now();
  let shuttingDown = false;

  const isAdminAuthorized = (req) => {
    if (typeof adminToken === 'string' && adminToken.length > 0) {
      const auth = String(req.headers?.authorization || '');
      const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
      const candidate = String(req.headers?.['x-admin-token'] || bearer || '');
      const expectedBuf = Buffer.from(adminToken, 'utf8');
      const actualBuf = Buffer.from(candidate, 'utf8');
      if (expectedBuf.length !== actualBuf.length) return false;
      return crypto.timingSafeEqual(expectedBuf, actualBuf);
    }
    const addr = req.socket?.remoteAddress || '';
    return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
  };

  const httpServer = http.createServer();
  const staticHandler = createStaticRequestHandler();

  const gameServer = new Server({
    transport: new WebSocketTransport({
      server: httpServer,
      pingInterval: 10000,
      pingMaxRetries: 4,
    }),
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

      // Auth & Member Profile APIs
      app.get('/api/auth/providers', (_req, res) => {
        res.json({
          ok: true,
          google: {
            enabled: googleService.isEnabled(),
          },
        });
      });

      app.get('/api/auth/me', (req, res) => {
        const token = resolveSessionToken(req);
        const user = token ? authRepo.getUserBySessionToken(token) : null;
        if (!user) {
          res.json({ ok: true, authenticated: false, user: null, authToken: null });
          return;
        }
        res.json({ ok: true, authenticated: true, user, authToken: token });
      });

      app.post('/api/auth/register', async (req, res) => {
        try {
          const body = await readJsonBody(req);
          const guestToken =
            (typeof body?.guestToken === 'string' && body.guestToken) ||
            (typeof req.headers['x-guest-token'] === 'string' && req.headers['x-guest-token']) ||
            null;
          const guestProfile = guestToken ? profileRepo.getByToken(guestToken) : null;

          const result = authRepo.registerWithPassword({
            email: body?.email,
            password: body?.password,
            nickname: body?.nickname,
            avatarPreset: body?.avatarPreset,
            avatarConfig: body?.avatarConfig,
            stay: body?.stay,
            room: body?.room,
            guestProfile,
          });
          if (!result.ok) {
            res.status(result.status || 400).json({ ok: false, error: result.error });
            return;
          }

          const session = authRepo.createSession(result.user.id);
          setSessionCookie(res, session.token, req);
          res.status(201).json({
            ok: true,
            user: result.user,
            authToken: session.token,
          });
        } catch (err) {
          res.status(err?.status || 400).json({ ok: false, error: err?.message || 'Bad request' });
        }
      });

      app.post('/api/auth/login', async (req, res) => {
        try {
          const body = await readJsonBody(req);
          const result = authRepo.loginWithPassword({
            email: body?.email,
            password: body?.password,
          });
          if (!result.ok) {
            res.status(result.status || 401).json({ ok: false, error: result.error });
            return;
          }
          const session = authRepo.createSession(result.user.id);
          setSessionCookie(res, session.token, req);
          res.json({
            ok: true,
            user: result.user,
            authToken: session.token,
          });
        } catch (err) {
          res.status(err?.status || 400).json({ ok: false, error: err?.message || 'Bad request' });
        }
      });

      app.post('/api/auth/logout', (req, res) => {
        const token = resolveSessionToken(req);
        if (token) {
          authRepo.deleteSession(token);
        }
        clearSessionCookie(res, req);
        res.json({ ok: true });
      });

      app.put('/api/auth/profile', async (req, res) => {
        try {
          const token = resolveSessionToken(req);
          const user = token ? authRepo.getUserBySessionToken(token) : null;
          if (!user) {
            res.status(401).json({ ok: false, error: '로그인이 필요합니다.' });
            return;
          }
          const body = await readJsonBody(req);
          const updated = authRepo.updateProfile(user.id, {
            nickname: body?.nickname,
            avatarPreset: body?.avatarPreset,
            avatarConfig: body?.avatarConfig,
            stay: body?.stay,
            room: body?.room,
          });
          if (!updated) {
            res.status(404).json({ ok: false, error: '회원 정보를 찾을 수 없습니다.' });
            return;
          }
          res.json({ ok: true, user: updated });
        } catch (err) {
          res.status(err?.status || 400).json({ ok: false, error: err?.message || 'Bad request' });
        }
      });

      app.get('/api/auth/google', (req, res) => {
        if (!googleService.isEnabled()) {
          const wantsJson = String(req.headers?.accept || '').includes('application/json');
          if (wantsJson) {
            res.status(503).json({
              ok: false,
              error: 'Google OAuth 환경변수(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET)가 설정되지 않았습니다.',
            });
            return;
          }
          res
            .status(503)
            .type('html')
            .send(`<!doctype html><html lang="ko"><meta charset="utf-8"><title>Google OAuth 미설정</title><body style="font-family:sans-serif;background:#10171d;color:#e7f2f7;padding:32px"><h2>Google OAuth 연동이 아직 설정되지 않았습니다.</h2><p>서버 환경변수 <code>GOOGLE_CLIENT_ID</code> 와 <code>GOOGLE_CLIENT_SECRET</code> 을 설정하면 Google 계정 로그인을 사용할 수 있습니다.</p><p><a href="/" style="color:#7ef7e1">← 시뮬레이터로 돌아가기</a></p></body></html>`);
          return;
        }
        const origin = resolveRequestOrigin(req);
        const guestToken = typeof req.query?.guestToken === 'string' ? req.query.guestToken : null;
        const returnTo = typeof req.query?.returnTo === 'string' ? req.query.returnTo : '/';
        const { url } = googleService.createAuthorizationUrl({ origin, guestToken, returnTo });
        res.redirect(302, url);
      });

      app.get('/api/auth/google/callback', async (req, res) => {
        if (req.query?.error) {
          res.redirect(302, appendQueryParam('/', 'auth_error', String(req.query.error)));
          return;
        }
        const callbackRes = await googleService.handleCallback({
          code: typeof req.query?.code === 'string' ? req.query.code : '',
          state: typeof req.query?.state === 'string' ? req.query.state : '',
        });
        const returnTo = callbackRes.returnTo || '/';
        if (!callbackRes.ok) {
          res.redirect(302, appendQueryParam(returnTo, 'auth_error', callbackRes.reason || 'google_oauth_failed'));
          return;
        }

        const guestProfile = callbackRes.guestToken ? profileRepo.getByToken(callbackRes.guestToken) : null;
        const upserted = authRepo.upsertGoogleUser({
          ...callbackRes.googleUser,
          guestProfile,
        });
        if (!upserted.ok) {
          res.redirect(302, appendQueryParam(returnTo, 'auth_error', 'account_upsert_failed'));
          return;
        }

        const session = authRepo.createSession(upserted.user.id);
        setSessionCookie(res, session.token, req);
        res.redirect(302, appendQueryParam(returnTo, 'auth', 'google_ok'));
      });

      app.post('/api/profile/guest', async (req, res) => {
        try {
          const body = await readJsonBody(req);
          const headerToken = typeof req.headers['x-guest-token'] === 'string' ? req.headers['x-guest-token'] : null;
          const profile = profileRepo.issueOrLoad(body?.token ?? headerToken, {
            avatarPreset: body?.avatarPreset ?? 0,
            avatarConfig: body?.avatarConfig ?? null,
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
            avatarConfig: body?.avatarConfig,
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

      app.get('/admin', async (_req, res) => {
        try {
          const html = await readFile(path.resolve(import.meta.dirname, '../dist/admin.html'), 'utf8');
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
          res.send(html);
        } catch {
          res.status(404).send('Admin dashboard not found');
        }
      });

      app.get('/api/admin/overview', async (req, res) => {
        if (!isAdminAuthorized(req)) {
          res.status(401).json({ ok: false, error: '운영자 인증이 필요합니다.' });
          return;
        }
        try {
          const rooms = await matchMaker.query({ name: 'lift' });
          const reports = activeReportStore.list(200);
          res.json({
            ok: true,
            uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
            memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
            profileCount: profileRepo.count(),
            userCount: authRepo.countUsers(),
            reportCount: reports.length,
            totalClients: rooms.reduce((sum, r) => sum + (Number(r.clients) || 0), 0),
            rooms: rooms.map((r) => ({
              roomId: r.roomId,
              clients: Number(r.clients) || 0,
              maxClients: Number(r.maxClients) || 10,
              isPrivate: Boolean(r.metadata?.isPrivate),
              roomCode: r.metadata?.roomCode || null,
            })),
          });
        } catch {
          res.status(500).json({ ok: false, error: '관리자 요약을 불러오지 못했습니다.' });
        }
      });

      app.get('/api/admin/reports', (req, res) => {
        if (!isAdminAuthorized(req)) {
          res.status(401).json({ ok: false, error: '운영자 인증이 필요합니다.' });
          return;
        }
        const limit = Math.max(1, Math.min(200, Number(req.query?.limit) || 50));
        const reports = activeReportStore.list(limit).map((r) => ({
          ...r,
          reasonLabel: getReportReason(r.reasonId)?.label || r.reasonId,
        }));
        res.json({ ok: true, reports });
      });

      app.get('/', staticHandler);
      app.use(staticHandler);
    },
  });

  gameServer.define('lift', LiftRoom, { registry, reportStore: activeReportStore, profileRepo, authRepo });

  await gameServer.listen(port, host);
  const address = httpServer.address();
  const boundPort = typeof address === 'object' && address ? address.port : port;

  return {
    httpServer,
    gameServer,
    db,
    profileRepo,
    authRepo,
    googleOAuth: googleService,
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
