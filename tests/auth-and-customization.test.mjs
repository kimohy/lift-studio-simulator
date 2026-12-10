import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Client } from '@colyseus/sdk';
import { loadLocalEnv } from '../server/env.mjs';
import { createMultiplayerServer } from '../server/index.mjs';
import { buildStylizedHuman } from '../src/character-builder.js';
import { GuestRoom } from '../src/guest-room.js';
import { HotelStay } from '../src/hotel-stay.js';
import { ProfileStore } from '../src/profile-store.js';
import {
  avatarConfigFromPreset,
  avatarConfigToBuildOptions,
  BAG_STYLES,
  BOTTOM_STYLES,
  EYE_STYLES,
  FACIAL_HAIR_STYLES,
  GLASSES_STYLES,
  HAIR_STYLES,
  HAT_STYLES,
  MOUTH_STYLES,
  normalizeAvatarConfig,
  PROP_STYLES,
  randomizeAvatarConfig,
  serializeAvatarConfigKey,
  SHOE_STYLES,
  TOP_STYLES,
} from '../src/shared/avatar-config.js';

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

test('avatar-config normalizes presets, hex strings, rejects invalid enums, and randomizes safely', () => {
  const fromPreset = avatarConfigFromPreset(3);
  assert.equal(fromPreset.preset, 3);
  assert.equal(fromPreset.hat, 'bellhop');

  const normalized = normalizeAvatarConfig({
    preset: 2,
    hairStyle: 'twinBuns',
    hairColor: '#ff4488',
    topStyle: 'hoodie',
    topColor: '#112233',
    bottomStyle: 'pleatedSkirt',
    shoeStyle: 'sneakers',
    glasses: 'sunglasses',
    eyeStyle: 'wink',
    mouthStyle: 'cat',
    blush: 'rosy',
    facialHair: 'mustache',
    hat: 'crown',
    prop: 'umbrella',
    bag: 'backpack',
    bagColor: '#abcdef',
  });
  assert.equal(normalized.hairStyle, 'twinBuns');
  assert.equal(normalized.hairColor, 0xff4488);
  assert.equal(normalized.topColor, 0x112233);
  assert.equal(normalized.bottomStyle, 'pleatedSkirt');
  assert.equal(normalized.shoeStyle, 'sneakers');
  assert.equal(normalized.glasses, 'sunglasses');
  assert.equal(normalized.eyeStyle, 'wink');
  assert.equal(normalized.mouthStyle, 'cat');
  assert.equal(normalized.blush, 'rosy');
  assert.equal(normalized.facialHair, 'mustache');
  assert.equal(normalized.hat, 'crown');
  assert.equal(normalized.prop, 'umbrella');
  assert.equal(normalized.bag, 'backpack');
  assert.equal(normalized.bagColor, 0xabcdef);

  // Invalid values safely fall back to preset defaults
  const sanitized = normalizeAvatarConfig({
    preset: 999,
    hairStyle: 'invalid_hair',
    topStyle: '<script>',
    shoeStyle: 'rollerblades',
    hairColor: 'not-a-color',
    topColor: -50,
  });
  assert.equal(sanitized.preset, 0);
  assert.equal(sanitized.hairStyle, 'short');
  assert.equal(sanitized.topStyle, 'suit');
  assert.equal(sanitized.shoeStyle, 'dress');
  assert.equal(sanitized.hairColor, avatarConfigFromPreset(0).hairColor);
  assert.equal(sanitized.topColor, avatarConfigFromPreset(0).topColor);

  const keyA = serializeAvatarConfigKey(normalized);
  const keyB = serializeAvatarConfigKey({ ...normalized });
  assert.equal(keyA, keyB);

  for (let i = 0; i < 10; i++) {
    const r = randomizeAvatarConfig();
    assert.ok(HAIR_STYLES.some((h) => h.id === r.hairStyle));
    assert.ok(TOP_STYLES.some((t) => t.id === r.topStyle));
    assert.ok(BOTTOM_STYLES.some((b) => b.id === r.bottomStyle));
    assert.ok(SHOE_STYLES.some((s) => s.id === r.shoeStyle));
  }
});

test('character-builder constructs all face, hair, outfit, shoe, hat, and prop combinations cleanly', () => {
  // Legacy call signature continues to work unchanged
  const legacyRig = buildStylizedHuman({
    name: 'LegacyNPC',
    coatColor: 0x334455,
    longHair: true,
    hat: 'bellhop',
    prop: 'cup',
    bagColor: 0x55aa88,
    seated: true,
  });
  assert.ok(legacyRig.root);
  assert.equal(legacyRig.arms.length, 2);
  assert.equal(legacyRig.legs.length, 2);

  // Exercise every variant across all catalogs
  const maxVariants = Math.max(
    HAIR_STYLES.length,
    TOP_STYLES.length,
    BOTTOM_STYLES.length,
    SHOE_STYLES.length,
    HAT_STYLES.length,
    PROP_STYLES.length,
    BAG_STYLES.length,
    EYE_STYLES.length,
    MOUTH_STYLES.length,
    GLASSES_STYLES.length,
    FACIAL_HAIR_STYLES.length
  );

  for (let i = 0; i < maxVariants; i++) {
    const cfg = normalizeAvatarConfig({
      hairStyle: HAIR_STYLES[i % HAIR_STYLES.length].id,
      topStyle: TOP_STYLES[i % TOP_STYLES.length].id,
      bottomStyle: BOTTOM_STYLES[i % BOTTOM_STYLES.length].id,
      shoeStyle: SHOE_STYLES[i % SHOE_STYLES.length].id,
      hat: HAT_STYLES[i % HAT_STYLES.length].id,
      prop: PROP_STYLES[i % PROP_STYLES.length].id,
      bag: BAG_STYLES[i % BAG_STYLES.length].id,
      eyeStyle: EYE_STYLES[i % EYE_STYLES.length].id,
      mouthStyle: MOUTH_STYLES[i % MOUTH_STYLES.length].id,
      glasses: GLASSES_STYLES[i % GLASSES_STYLES.length].id,
      facialHair: FACIAL_HAIR_STYLES[i % FACIAL_HAIR_STYLES.length].id,
      eyeColor: 0x2b5a84,
      shoeColor: 0x2f435a,
    });
    const rig = buildStylizedHuman({
      name: `Custom_${i}`,
      ...avatarConfigToBuildOptions(cfg),
    });
    assert.ok(rig.root.children.length > 0);
    let ownDisposableCount = 0;
    rig.root.traverse((obj) => {
      if (obj.material?.userData?.ownDisposable) ownDisposableCount++;
    });
    assert.ok(ownDisposableCount > 0);
  }
});

test('ProfileStore safely persists custom avatarConfig alongside preset', () => {
  const map = new Map();
  const store = new ProfileStore({
    storage: {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
      removeItem: (k) => map.delete(k),
    },
  });

  const cfg = normalizeAvatarConfig({ hairStyle: 'ponytail', topStyle: 'hoodie', shoeStyle: 'sneakers', glasses: 'round' });
  assert.equal(store.setAvatarConfig(cfg), true);
  const loaded = store.getAvatarConfig();
  assert.equal(loaded.hairStyle, 'ponytail');
  assert.equal(loaded.topStyle, 'hoodie');
  assert.equal(loaded.shoeStyle, 'sneakers');
  assert.equal(loaded.glasses, 'round');
});

test('Email signup/login/logout, custom avatar persistence across restart, and multiplayer member sync', async (t) => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'lift-auth-'));
  const dbPath = path.join(tmpDir, 'lift-studio.sqlite');

  let srv1 = await createMultiplayerServer({ port: 0, host: '127.0.0.1', greet: false, dbPath });
  let srv2 = null;
  const openRooms = [];

  t.after(async () => {
    for (const r of openRooms) await r.leave(true).catch(() => {});
    await srv1?.close().catch(() => {});
    await srv2?.close().catch(() => {});
    rmSync(tmpDir, { recursive: true, force: true });
  });

  const base1 = `http://127.0.0.1:${srv1.port}`;

  // Prepare a guest profile with stay progress to verify guest -> member migration
  const guestRes = await fetch(`${base1}/api/profile/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ avatarPreset: 2 }),
  });
  const { profile: guestProfile } = await guestRes.json();
  const stay = new HotelStay();
  stay.checkIn('reception-a', '702');
  stay.completeMilestone('lobby');
  const roomModel = new GuestRoom(stay);
  roomModel.tvIndex = 1;

  await fetch(`${base1}/api/profile/save`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Guest-Token': guestProfile.token },
    body: JSON.stringify({ stay: stay.toJSON(), room: roomModel.toJSON() }),
  });

  // Register member with custom avatar & migrated guest progress
  const customAvatar = normalizeAvatarConfig({
    preset: 4,
    hairStyle: 'twinBuns',
    hairColor: '#ff77aa',
    topStyle: 'hoodie',
    topColor: '#224466',
    bottomStyle: 'pleatedSkirt',
    shoeStyle: 'sneakers',
    glasses: 'round',
    eyeStyle: 'wink',
    hat: 'beret',
  });

  const regRes = await fetch(`${base1}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'StyleUser@Example.COM',
      password: 'Password123!',
      nickname: '스타일리스트',
      avatarPreset: customAvatar.preset,
      avatarConfig: customAvatar,
      guestToken: guestProfile.token,
    }),
  });
  assert.equal(regRes.status, 201);
  const regSetCookie = regRes.headers.get('set-cookie') || '';
  assert.ok(regSetCookie.includes('lift_session='));
  const regBody = await regRes.json();
  assert.equal(regBody.ok, true);
  assert.equal(regBody.user.email, 'styleuser@example.com');
  assert.equal(regBody.user.nickname, '스타일리스트');
  assert.equal(regBody.user.avatarConfig.hairStyle, 'twinBuns');
  assert.equal(regBody.user.stay.keycard.room, '702');
  assert.equal(regBody.user.room.tvIndex, 1);

  // Duplicate email rejected
  const dupRes = await fetch(`${base1}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'styleuser@example.com', password: 'Password123!' }),
  });
  assert.equal(dupRes.status, 409);

  // /api/auth/me works with Bearer token or Cookie
  const cookieHeader = regSetCookie.split(';')[0];
  const meRes = await fetch(`${base1}/api/auth/me`, { headers: { Cookie: cookieHeader } });
  const meBody = await meRes.json();
  assert.equal(meBody.authenticated, true);
  assert.equal(meBody.user.nickname, '스타일리스트');

  // Wrong password rejected
  const badLogin = await fetch(`${base1}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'styleuser@example.com', password: 'wrong-password' }),
  });
  assert.equal(badLogin.status, 401);

  // Logout invalidates session
  const logoutRes = await fetch(`${base1}/api/auth/logout`, {
    method: 'POST',
    headers: { Cookie: cookieHeader },
  });
  assert.equal(logoutRes.status, 200);
  const meAfterLogout = await fetch(`${base1}/api/auth/me`, { headers: { Cookie: cookieHeader } });
  assert.equal((await meAfterLogout.json()).authenticated, false);

  // Close server 1 and restart server 2 on same SQLite file
  await srv1.close();
  srv1 = null;
  srv2 = await createMultiplayerServer({ port: 0, host: '127.0.0.1', greet: false, dbPath });
  const base2 = `http://127.0.0.1:${srv2.port}`;

  // Login again after restart
  const loginRes = await fetch(`${base2}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'styleuser@example.com', password: 'Password123!' }),
  });
  assert.equal(loginRes.status, 200);
  const loginBody = await loginRes.json();
  assert.equal(loginBody.user.avatarConfig.hairStyle, 'twinBuns');
  assert.equal(loginBody.user.avatarConfig.hat, 'beret');
  const authToken = loginBody.authToken;

  // Join multiplayer room as authenticated member + guest observer
  const sdkMember = new Client(`ws://127.0.0.1:${srv2.port}`);
  const sdkObserver = new Client(`ws://127.0.0.1:${srv2.port}`);
  const roomMember = await sdkMember.joinOrCreate('lift', { authToken, private: false });
  openRooms.push(roomMember);

  let welcomeMember = null;
  roomMember.onMessage('welcome', (m) => {
    welcomeMember = m;
  });

  const roomObserver = await sdkObserver.joinById(roomMember.roomId, { avatarPreset: 0 });
  openRooms.push(roomObserver);

  let stateObserver = null;
  let updatedObserver = null;
  roomObserver.onMessage('state', (m) => {
    stateObserver = m;
  });
  roomObserver.onMessage('playerUpdated', (m) => {
    updatedObserver = m;
  });

  await waitFor(() => welcomeMember && stateObserver);
  assert.equal(welcomeMember.player.nickname, '스타일리스트');
  assert.equal(welcomeMember.player.isMember, true);
  assert.equal(welcomeMember.player.avatarConfig.hairStyle, 'twinBuns');

  // Privacy check: other players see avatarConfig but never email, userId, or token
  const memberInState = stateObserver.players.find((p) => p.sessionId === roomMember.sessionId);
  assert.ok(memberInState);
  assert.equal(memberInState.avatarConfig.hairStyle, 'twinBuns');
  assert.equal(memberInState.email, undefined);
  assert.equal(memberInState.userId, undefined);
  assert.equal(memberInState.guestToken, undefined);

  // Live avatar customization update broadcasts & persists to member account
  const newCfg = normalizeAvatarConfig({ ...customAvatar, hairStyle: 'spiky', glasses: 'visor', prop: 'cup' });
  roomMember.send('setAvatar', { preset: newCfg.preset, config: newCfg });
  await waitFor(() => updatedObserver?.player?.avatarConfig?.hairStyle === 'spiky');
  assert.equal(updatedObserver.player.avatarConfig.glasses, 'visor');

  const checkMe = await fetch(`${base2}/api/auth/me`, {
    headers: { Authorization: `Bearer ${authToken}` },
  });
  const checkMeJson = await checkMe.json();
  assert.equal(checkMeJson.user.avatarConfig.hairStyle, 'spiky');
  assert.equal(checkMeJson.user.avatarConfig.prop, 'cup');
});

test('Google OAuth flow handles providers, PKCE redirect, state validation, callback login, and guest migration', async (t) => {
  const mockFetch = async (url, init = {}) => {
    if (String(url).startsWith('https://oauth2.googleapis.com/token')) {
      assert.equal(init.method, 'POST');
      return new Response(JSON.stringify({ access_token: 'mock_google_access_token' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (String(url).startsWith('https://openidconnect.googleapis.com/v1/userinfo')) {
      return new Response(
        JSON.stringify({
          sub: 'google-sub-123456',
          email: 'google.guest@gmail.com',
          email_verified: true,
          name: '구글투숙객',
          picture: 'https://lh3.googleusercontent.com/a/mock-avatar',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  const srv = await createMultiplayerServer({
    port: 0,
    host: '127.0.0.1',
    greet: false,
    dbPath: ':memory:',
    googleOAuth: {
      clientId: 'mock-client-id.apps.googleusercontent.com',
      clientSecret: 'mock-client-secret',
      fetchImpl: mockFetch,
    },
  });
  t.after(async () => {
    await srv.close();
  });

  const base = `http://127.0.0.1:${srv.port}`;

  const provRes = await fetch(`${base}/api/auth/providers`);
  const provJson = await provRes.json();
  assert.equal(provJson.google.enabled, true);

  // Create guest profile with progress first
  const guestRes = await fetch(`${base}/api/profile/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      avatarPreset: 5,
      avatarConfig: normalizeAvatarConfig({ preset: 5, hairStyle: 'curly', glasses: 'sunglasses' }),
    }),
  });
  const { profile: guest } = await guestRes.json();

  // Start Google OAuth -> returns 302 redirect with PKCE code_challenge and state
  const startRes = await fetch(`${base}/api/auth/google?guestToken=${encodeURIComponent(guest.token)}`, {
    redirect: 'manual',
  });
  assert.equal(startRes.status, 302);
  const location = startRes.headers.get('location');
  const authUrl = new URL(location);
  assert.equal(authUrl.origin, 'https://accounts.google.com');
  assert.equal(authUrl.searchParams.get('client_id'), 'mock-client-id.apps.googleusercontent.com');
  assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(authUrl.searchParams.get('code_challenge'));
  const state = authUrl.searchParams.get('state');
  assert.ok(state);

  // Invalid state fails cleanly
  const badCb = await fetch(`${base}/api/auth/google/callback?code=abc&state=tampered`, {
    redirect: 'manual',
  });
  assert.equal(badCb.status, 302);
  assert.ok(badCb.headers.get('location').includes('auth_error=invalid_state'));

  // Valid callback exchanges code, migrates guest avatar, sets session cookie, and redirects
  const cbRes = await fetch(`${base}/api/auth/google/callback?code=valid_code&state=${encodeURIComponent(state)}`, {
    redirect: 'manual',
  });
  assert.equal(cbRes.status, 302);
  assert.ok(cbRes.headers.get('location').includes('auth=google_ok'));
  const cookie = (cbRes.headers.get('set-cookie') || '').split(';')[0];
  assert.ok(cookie.startsWith('lift_session='));

  const meRes = await fetch(`${base}/api/auth/me`, { headers: { Cookie: cookie } });
  const meJson = await meRes.json();
  assert.equal(meJson.authenticated, true);
  assert.equal(meJson.user.googleLinked, true);
  assert.equal(meJson.user.googleEmail, 'google.guest@gmail.com');
  assert.equal(meJson.user.nickname, '구글투숙객');
  assert.equal(meJson.user.avatarConfig.hairStyle, 'curly');
  assert.equal(meJson.user.avatarConfig.glasses, 'sunglasses');
});

test('loadLocalEnv parses .env and Google client_secret JSON without overwriting explicit env vars', () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'lift-env-'));
  try {
    writeFileSync(
      path.join(tmpDir, '.env'),
      [
        '# comment',
        'PORT=5173',
        'GOOGLE_CLIENT_ID="from-dotenv-id"',
        "PUBLIC_BASE_URL='http://localhost:5173'",
      ].join('\n'),
      'utf8'
    );
    writeFileSync(
      path.join(tmpDir, 'client_secret_12345.apps.googleusercontent.com.json'),
      JSON.stringify({
        web: {
          client_id: 'from-json-id',
          client_secret: 'from-json-secret',
          redirect_uris: ['http://localhost:4173/api/auth/google/callback'],
        },
      }),
      'utf8'
    );

    const env = { PORT: '9999' };
    loadLocalEnv({ cwd: tmpDir, env });

    assert.equal(env.PORT, '9999');
    assert.equal(env.PUBLIC_BASE_URL, 'http://localhost:5173');
    assert.equal(env.GOOGLE_CLIENT_ID, 'from-dotenv-id');
    assert.equal(env.GOOGLE_CLIENT_SECRET, 'from-json-secret');
    assert.equal(env.GOOGLE_REDIRECT_URI, 'http://localhost:4173/api/auth/google/callback');
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
