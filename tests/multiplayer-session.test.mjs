import assert from 'node:assert/strict';
import test from 'node:test';
import { Client } from '@colyseus/sdk';
import { createMultiplayerServer } from '../server/index.mjs';
import { LiftController } from '../src/controller.js';
import { HotelNPCSystem } from '../src/hotel-npcs.js';
import { MultiplayerClient, RECONNECT_STORAGE_KEY } from '../src/net/multiplayer-client.js';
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

function attachStateTracker(room) {
  const tracker = {
    welcome: null,
    latestState: null,
    cmdResults: new Map(),
    joined: [],
    removed: [],
  };
  room.onMessage('welcome', (msg) => {
    tracker.welcome = msg;
    tracker.latestState = { world: msg.world, players: msg.players };
  });
  room.onMessage('state', (msg) => {
    tracker.latestState = msg;
  });
  room.onMessage('cmdResult', ({ reqId, result }) => {
    tracker.cmdResults.set(reqId, result);
  });
  room.onMessage('playerJoined', ({ player }) => tracker.joined.push(player));
  room.onMessage('playerRemoved', ({ sessionId }) => tracker.removed.push(sessionId));
  return tracker;
}

test('Multiplayer server: health, shared elevator sync, 10-player cap & isolation, private rooms, sensor cleanup, reconnect, and security', async (t) => {
  const srv = await createMultiplayerServer({ port: 0, host: '127.0.0.1', greet: false, dbPath: ':memory:' });
  const httpBase = `http://127.0.0.1:${srv.port}`;
  const wsBase = `ws://127.0.0.1:${srv.port}`;
  const openRooms = [];

  const joinPublic = async (opts = {}) => {
    const client = new Client(wsBase);
    const room = await client.joinOrCreate('lift', { private: false, ...opts });
    const tracker = attachStateTracker(room);
    openRooms.push(room);
    await waitFor(() => tracker.welcome);
    return { client, room, tracker };
  };

  t.after(async () => {
    for (const r of openRooms) {
      await r.leave(true).catch(() => {});
    }
    await srv.close();
  });

  // 8. /health endpoint check
  {
    const res = await fetch(`${httpBase}/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.status, 'ok');
  }

  // 1 & 6. Shared elevator sync + nickname enforcement + resetLifts rejection + pose clamping
  const p1 = await joinPublic({ nickname: '해킹닉네임', avatarPreset: 2 });
  const p2 = await joinPublic({ avatarPreset: 4 });
  assert.equal(p1.room.roomId, p2.room.roomId);
  assert.ok(isValidGeneratedNickname(p1.tracker.welcome.player.nickname));
  assert.notEqual(p1.tracker.welcome.player.nickname, '해킹닉네임');
  assert.equal(p1.tracker.welcome.player.avatarPreset, 2);
  assert.equal(p2.tracker.welcome.player.avatarPreset, 4);

  // Security: resetLifts disabled in multiplayer
  p1.room.send('cmd', { type: 'resetLifts', reqId: 'r1' });
  const resetRes = await waitFor(() => p1.tracker.cmdResults.get('r1'));
  assert.equal(resetRes.ok, false);

  // Security: out-of-range pose gets clamped and invalid zone ignored
  p1.room.send('pose', { x: 9999, y: 9999, z: -9999, floor: 99, zone: 'hackedZone', fastTravel: true });
  await waitFor(() => {
    const me = p1.tracker.latestState?.players?.find((p) => p.sessionId === p1.room.sessionId);
    return me && me.x === 35 && me.z === -35 && me.floor === 14 && me.zone === 'lobby';
  });

  // Shared elevator call: p1 calls floor 6 (2F), both p1 and p2 observe arrival at floor 6
  p1.room.send('cmd', { type: 'callCar', lift: 'hotel', floor: 6, reqId: 'c1' });
  await waitFor(
    () =>
      p1.tracker.latestState?.world?.lifts?.hotel?.floor === 6 &&
      ['open', 'opening'].includes(p1.tracker.latestState?.world?.lifts?.hotel?.state) &&
      p2.tracker.latestState?.world?.lifts?.hotel?.floor === 6 &&
      ['open', 'opening'].includes(p2.tracker.latestState?.world?.lifts?.hotel?.state),
    9000
  );

  // 4. Door obstruction ownership & leave cleanup
  p1.room.send('cmd', { type: 'setObstruction', lift: 'hotel', on: true, source: 'player:spoofed' });
  await waitFor(() => {
    const sources = p1.tracker.latestState?.world?.lifts?.hotel?.obstructionSources || [];
    return sources.includes(`player:${p1.room.sessionId}`) && !sources.includes('player:spoofed');
  });

  // p2 tries to clear p1's sensor -> server forces source='player:'+p2.sessionId, so p1's remains!
  p2.room.send('cmd', { type: 'setObstruction', lift: 'hotel', on: false, source: `player:${p1.room.sessionId}` });
  await new Promise((r) => setTimeout(r, 150));
  assert.ok(p2.tracker.latestState.world.lifts.hotel.obstructionSources.includes(`player:${p1.room.sessionId}`));

  // When p1 leaves cleanly, server clears player:p1 automatically
  const p1Sid = p1.room.sessionId;
  await p1.room.leave(true);
  await waitFor(() => {
    const sources = p2.tracker.latestState?.world?.lifts?.hotel?.obstructionSources || [];
    return !sources.includes(`player:${p1Sid}`);
  });

  // Re-fill room 1 up to 10 players (p2 is 1, add 9 more -> 10 total)
  const room1Peers = [p2];
  for (let i = 0; i < 9; i++) {
    const px = await joinPublic();
    assert.equal(px.room.roomId, p2.room.roomId, `Client ${i + 2} should join room 1`);
    room1Peers.push(px);
  }
  assert.equal(room1Peers.length, 10);

  // 2. 11th public user gets placed into an isolated 2nd room
  const room2User = await joinPublic();
  assert.notEqual(room2User.room.roomId, p2.room.roomId, '11th client must be isolated in a new room');
  assert.equal(room2User.tracker.latestState.players.length, 1);

  // Room 2 action does not leak to Room 1
  room2User.room.send('cmd', { type: 'callCar', lift: 'hotel', floor: 12 });
  await waitFor(() => room2User.tracker.latestState?.world?.lifts?.hotel?.car?.includes(12));
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(p2.tracker.latestState.world.lifts.hotel.car.includes(12), false);

  // 3. Private room with 6-char code: hidden from quickJoin, joinable via /api/rooms/resolve
  const privClient = new Client(wsBase);
  const privRoom = await privClient.create('lift', { private: true, avatarPreset: 7 });
  const privTracker = attachStateTracker(privRoom);
  openRooms.push(privRoom);
  await waitFor(() => privTracker.welcome);

  const code = privTracker.welcome.roomCode;
  assert.equal(typeof code, 'string');
  assert.equal(code.length, 6);
  assert.equal(privTracker.welcome.isPrivate, true);

  // A new public quickJoin must NOT enter the private room
  const anotherPublic = await joinPublic();
  assert.notEqual(anotherPublic.room.roomId, privRoom.roomId);

  // Resolve private room code (lowercase test) and join
  const resolveResp = await fetch(`${httpBase}/api/rooms/resolve?code=${code.toLowerCase()}`);
  assert.equal(resolveResp.status, 200);
  const resolved = await resolveResp.json();
  assert.equal(resolved.roomId, privRoom.roomId);

  const guestClient = new Client(wsBase);
  const guestRoom = await guestClient.joinById(resolved.roomId, { avatarPreset: 1 });
  const guestTracker = attachStateTracker(guestRoom);
  openRooms.push(guestRoom);
  await waitFor(() => guestTracker.welcome);
  assert.equal(guestTracker.welcome.players.length, 2);

  // 5. Abnormal drop & 30s reconnection restores same roomId and sessionId
  const token = guestRoom.reconnectionToken;
  const origSessionId = guestRoom.sessionId;
  const origRoomId = guestRoom.roomId;
  await guestRoom.leave(false);

  const reconnected = await guestClient.reconnect(token);
  const reTracker = attachStateTracker(reconnected);
  openRooms.push(reconnected);
  await waitFor(() => reTracker.welcome);
  assert.equal(reconnected.roomId, origRoomId);
  assert.equal(reconnected.sessionId, origSessionId);

  // Cleanup all test rooms
  for (const r of openRooms) {
    await r.leave(true).catch(() => {});
  }
  openRooms.length = 0;
});

test('HotelNPCSystem yields to any player in a multi-player array', () => {
  const npcs = new HotelNPCSystem();
  const ctrl = new LiftController();
  const npc = npcs.npcs[0];
  npc.state = 'roaming';
  npc.floor = 5;
  npc.zone = 'lobby';
  npc.x = 0;
  npc.z = 12;
  npc.waypoints = [{ x: 0, z: 20 }];

  const farPlayer = { floor: 5, zone: 'lobby', x: 10, z: 10 };
  const blockingPlayer = { floor: 5, zone: 'lobby', x: 0.2, z: 12.2 };

  npcs.update(0.05, ctrl, [farPlayer, blockingPlayer]);
  assert.equal(npc.moving, false);
  assert.equal(npc.x, 0);
  assert.equal(npc.z, 12);
});

test('MultiplayerClient recovers logged-in sessions on drop and resumes from sessionStorage', async (t) => {
  const srv = await createMultiplayerServer({ port: 0, host: '127.0.0.1', greet: false, dbPath: ':memory:' });
  const httpBase = `http://127.0.0.1:${srv.port}`;
  const wsBase = `ws://127.0.0.1:${srv.port}`;

  const storageMap = new Map();
  const prevStorage = globalThis.sessionStorage;
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k),
    },
  });

  const clientsToCleanup = [];
  t.after(async () => {
    for (const c of clientsToCleanup) {
      await c.leave({ silent: true }).catch(() => {});
    }
    if (prevStorage === undefined) {
      delete globalThis.sessionStorage;
    } else {
      Object.defineProperty(globalThis, 'sessionStorage', {
        configurable: true,
        value: prevStorage,
      });
    }
    await srv.close();
  });

  // Register a member user and obtain authToken
  const regRes = await fetch(`${httpBase}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'reconnect-member@example.com',
      password: 'Password123!',
      nickname: '재접속테스터',
    }),
  });
  assert.equal(regRes.status, 201);
  const { authToken } = await regRes.json();
  assert.ok(authToken);

  // 1. quickJoin sets _reconnectStop === false and connects as member
  const statuses1 = [];
  const mp1 = new MultiplayerClient({
    endpoint: wsBase,
    onStateChange: (status) => statuses1.push(status),
  });
  clientsToCleanup.push(mp1);

  await mp1.quickJoin(0, null, { authToken });
  await waitFor(() => mp1.status === 'connected' && mp1.selfPlayer);
  assert.equal(mp1._reconnectStop, false);
  assert.equal(mp1.selfPlayer.isMember, true);

  const origRoomId = mp1.roomId;
  const origSessionId = mp1.sessionId;
  const origRoomCode = mp1.roomCode;

  // Verify sessionStorage saved reconnect payload
  const storedRaw = globalThis.sessionStorage.getItem(RECONNECT_STORAGE_KEY);
  assert.ok(storedRaw);
  const stored = JSON.parse(storedRaw);
  assert.ok(stored.reconnectionToken);
  assert.equal(stored.roomCode, origRoomCode);

  // 2. Simulate abnormal drop -> enters 'reconnecting' and automatically recovers to 'connected'
  statuses1.length = 0;
  await mp1.room.leave(false);
  await waitFor(() => statuses1.includes('reconnecting') && mp1.status === 'connected', 8000);
  assert.equal(mp1.roomId, origRoomId);
  assert.equal(mp1.sessionId, origSessionId);
  assert.equal(mp1.selfPlayer.isMember, true);
  assert.equal(mp1._reconnectStop, false);

  // 3. Simulate page reload: drop mp1's underlying socket and resume from a fresh MultiplayerClient
  mp1._reconnectStop = true;
  const droppedSocketRoom = mp1.room;
  mp1.room = null; // Prevent mp1.onLeave from clearing sessionStorage or starting its own loop
  await droppedSocketRoom.leave(false);

  const mp2 = new MultiplayerClient({ endpoint: wsBase });
  clientsToCleanup.push(mp2);

  const resumed = await mp2.tryResumeFromStorage({ expectedRoomCode: origRoomCode });
  assert.ok(resumed, 'expected tryResumeFromStorage to return resumed room');
  await waitFor(() => mp2.status === 'connected' && mp2.selfPlayer);
  assert.equal(mp2.roomId, origRoomId);
  assert.equal(mp2.sessionId, origSessionId);
  assert.equal(mp2.selfPlayer.isMember, true);

  // 4. Expired reconnect token returns null and clears storage
  const mp3 = new MultiplayerClient({ endpoint: wsBase });
  clientsToCleanup.push(mp3);
  globalThis.sessionStorage.setItem(
    RECONNECT_STORAGE_KEY,
    JSON.stringify({
      reconnectionToken: 'expired:token',
      roomCode: origRoomCode,
      isPrivate: false,
      savedAt: Date.now() - 60_000,
    })
  );
  const expiredResult = await mp3.tryResumeFromStorage({ maxAgeMs: 28000 });
  assert.equal(expiredResult, null);
  assert.equal(globalThis.sessionStorage.getItem(RECONNECT_STORAGE_KEY), null);
});
