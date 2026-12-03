import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Client } from '@colyseus/sdk';
import { createMultiplayerServer } from '../server/index.mjs';
import { GuestRoom } from '../src/guest-room.js';
import { HotelStay } from '../src/hotel-stay.js';
import { ProfileStore } from '../src/profile-store.js';
import { isValidGeneratedNickname } from '../src/shared/nicknames.js';

function waitFor(predicate, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      try {
        const val = predicate();
        if (val) {
          clearInterval(timer);
          resolve(val);
        } else if (Date.now() - start > timeoutMs) {
          clearInterval(timer);
          reject(new Error('waitFor timeout'));
        }
      } catch (err) {
        clearInterval(timer);
        reject(err);
      }
    }, 25);
  });
}

test('SQLite persistence survives server restart for guest token, nickname, avatar, stay/room progress, and reports', async (t) => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'lift-sqlite-'));
  const dbPath = path.join(tmpDir, 'lift-studio.sqlite');

  let srv1 = await createMultiplayerServer({ port: 0, host: '127.0.0.1', greet: false, dbPath });
  let srv2 = null;
  const openRooms = [];

  t.after(async () => {
    for (const r of openRooms) {
      await r.leave(true).catch(() => {});
    }
    await srv1?.close().catch(() => {});
    await srv2?.close().catch(() => {});
    rmSync(tmpDir, { recursive: true, force: true });
  });

  // 1. Server 1: join two players -> check token issuance, privacy, avatar change, progress save, and report
  const sdkA = new Client(`ws://127.0.0.1:${srv1.port}`);
  const sdkB = new Client(`ws://127.0.0.1:${srv1.port}`);
  const roomA = await sdkA.joinOrCreate('lift', { private: false, avatarPreset: 1, nickname: '악의적닉네임' });
  openRooms.push(roomA);

  let welcomeA = null;
  const commA = new Map();
  roomA.onMessage('welcome', (m) => {
    welcomeA = m;
  });
  roomA.onMessage('commResult', ({ reqId, result }) => commA.set(reqId, result));

  const roomB = await sdkB.joinById(roomA.roomId, { avatarPreset: 2 });
  openRooms.push(roomB);

  let stateB = null;
  let joinedB = null;
  roomB.onMessage('state', (m) => {
    stateB = m;
  });
  roomB.onMessage('playerJoined', (m) => {
    joinedB = m;
  });

  await waitFor(() => welcomeA && stateB);

  const guestToken = welcomeA.guestToken;
  const assignedNickname = welcomeA.player.nickname;
  assert.equal(typeof guestToken, 'string');
  assert.ok(guestToken.length >= 24);
  assert.ok(isValidGeneratedNickname(assignedNickname));
  assert.notEqual(assignedNickname, '악의적닉네임');

  // Security: guestToken must NEVER appear in state or playerJoined seen by other clients
  for (const p of stateB.players) {
    assert.equal(p.guestToken, undefined);
  }
  if (joinedB?.player) {
    assert.equal(joinedB.player.guestToken, undefined);
  }

  // Change avatar to 5 and save stay + room progress
  roomA.send('setAvatar', { preset: 5 });
  const stay = new HotelStay();
  stay.checkIn('reception-a', '901');
  stay.completeMilestone('verticalTransit');
  const roomModel = new GuestRoom(stay);
  roomModel.showerOn = true;
  roomModel.tvIndex = 2;

  roomA.send('saveProfile', {
    reqId: 'sp1',
    force: true,
    avatarPreset: 5,
    stay: stay.toJSON(),
    room: roomModel.toJSON(),
  });
  const saveRes = await waitFor(() => commA.get('sp1'));
  assert.equal(saveRes.ok, true);

  // Submit a report so report persistence across restart is also verified
  roomA.send('report', { targetSessionId: roomB.sessionId, reasonId: 'spam', reqId: 'rep1' });
  const repRes = await waitFor(() => commA.get('rep1'));
  assert.equal(repRes.ok, true);

  await roomA.leave(true);
  await roomB.leave(true);
  await srv1.close();
  srv1 = null;

  // 2. Server 2: restart on same SQLite file and rejoin using saved guestToken
  srv2 = await createMultiplayerServer({ port: 0, host: '127.0.0.1', greet: false, dbPath });

  const healthRes = await fetch(`http://127.0.0.1:${srv2.port}/health`);
  const health = await healthRes.json();
  assert.equal(health.ok, true);
  assert.equal(health.db, 'ok');

  // Reports persisted across restart
  const persistedReports = srv2.reportStore.list();
  assert.equal(persistedReports.length, 1);
  assert.equal(persistedReports[0].reasonId, 'spam');

  // Rejoin with guestToken (without overriding avatarPreset) -> restores nickname, avatar 5, stay, and room
  const sdkA2 = new Client(`ws://127.0.0.1:${srv2.port}`);
  const roomA2 = await sdkA2.joinOrCreate('lift', { private: false, guestToken });
  openRooms.push(roomA2);
  let welcomeA2 = null;
  roomA2.onMessage('welcome', (m) => {
    welcomeA2 = m;
  });
  await waitFor(() => welcomeA2);

  assert.equal(welcomeA2.guestToken, guestToken);
  assert.equal(welcomeA2.player.nickname, assignedNickname);
  assert.equal(welcomeA2.player.avatarPreset, 5);
  assert.equal(welcomeA2.profile.stay.keycard.room, '901');
  assert.ok(welcomeA2.profile.stay.completed.includes('verticalTransit'));
  assert.equal(welcomeA2.profile.room.showerOn, true);
  assert.equal(welcomeA2.profile.room.tvIndex, 2);

  await roomA2.leave(true);
});

test('HTTP guest profile API validates tokens, sanitizes progress, and rejects unauthorized saves', async (t) => {
  const srv = await createMultiplayerServer({ port: 0, host: '127.0.0.1', greet: false, dbPath: ':memory:' });
  const base = `http://127.0.0.1:${srv.port}`;

  t.after(async () => {
    await srv.close();
  });

  // Unauthenticated save returns 401
  const unauth = await fetch(`${base}/api/profile/save`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Guest-Token': 'invalid-short-token' },
    body: JSON.stringify({ avatarPreset: 3 }),
  });
  assert.equal(unauth.status, 401);

  // Issue new guest profile
  const issueRes = await fetch(`${base}/api/profile/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ avatarPreset: 4, nickname: '해킹시도' }),
  });
  assert.equal(issueRes.status, 200);
  const { profile } = await issueRes.json();
  assert.equal(profile.isNew, true);
  assert.equal(profile.avatarPreset, 4);
  assert.ok(isValidGeneratedNickname(profile.nickname));
  assert.notEqual(profile.nickname, '해킹시도');

  // Save malformed + valid fields -> sanitized safely
  const saveRes = await fetch(`${base}/api/profile/save`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Guest-Token': profile.token },
    body: JSON.stringify({
      avatarPreset: 99,
      stay: { points: -500, energy: 999, completed: [123, 'lobby'], keycard: { room: '301', floor: '3' } },
      room: { showerOn: true, tvIndex: -10 },
    }),
  });
  assert.equal(saveRes.status, 200);
  const savedBody = await saveRes.json();
  assert.equal(savedBody.profile.avatarPreset, 0);
  assert.equal(savedBody.profile.stay.points, 0);
  assert.equal(savedBody.profile.stay.energy, 100);
  assert.deepEqual(savedBody.profile.stay.completed, ['lobby']);
  assert.equal(savedBody.profile.room.showerOn, true);
  assert.equal(savedBody.profile.room.tvIndex, 0);

  // Reload same token via POST /api/profile/guest
  const reloadRes = await fetch(`${base}/api/profile/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: profile.token }),
  });
  const reloaded = await reloadRes.json();
  assert.equal(reloaded.profile.isNew, false);
  assert.equal(reloaded.profile.nickname, profile.nickname);
  assert.equal(reloaded.profile.stay.keycard.room, '301');
});

test('ProfileStore manages guest token and avatar preset safely', () => {
  const map = new Map();
  const mockStorage = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
  const store = new ProfileStore({ storage: mockStorage });
  assert.equal(store.getGuestToken(), null);
  assert.equal(store.getAvatarPreset(), 0);

  const token = 'AbCdEfGhIjKlMnOpQrStUvWxYz123456';
  assert.equal(store.setGuestToken(token), true);
  assert.equal(store.getGuestToken(), token);
  assert.equal(store.setAvatarPreset(6), true);
  assert.equal(store.getAvatarPreset(), 6);
  assert.equal(store.setAvatarPreset(999), true);
  assert.equal(store.getAvatarPreset(), 0);
  assert.equal(store.clearGuestToken(), true);
  assert.equal(store.getGuestToken(), null);
});
