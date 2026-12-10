import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Client } from '@colyseus/sdk';
import { createMultiplayerServer } from '../server/index.mjs';
import { HotelStay, mergeStayShopState } from '../src/hotel-stay.js';
import {
  BAG_STYLES,
  BLUSH_STYLES,
  BOTTOM_STYLES,
  EYEBROW_STYLES,
  EYE_STYLES,
  FACIAL_HAIR_STYLES,
  FACE_SHAPES,
  GLASSES_STYLES,
  HAIR_STYLES,
  HAT_STYLES,
  MOUTH_STYLES,
  PROP_STYLES,
  SHOE_STYLES,
  TOP_STYLES,
  normalizeAvatarConfig,
} from '../src/shared/avatar-config.js';
import {
  DEFAULT_OWNED_ITEMS,
  SHOP_CATALOG,
  STARTING_COINS,
  canEquipAvatarAtLocation,
  getItemKey,
  getShopItem,
  getUnownedItemsInConfig,
  isItemOwned,
  isPlayerInMall,
  sanitizeEquippedConfig,
  shopThemeToStudioTab,
} from '../src/shared/avatar-shop.js';

test('SHOP_CATALOG covers every style option across all 14 avatar customization categories', () => {
  const expectedByCat = [
    ['faceShape', FACE_SHAPES],
    ['eyeStyle', EYE_STYLES],
    ['eyebrowStyle', EYEBROW_STYLES],
    ['mouthStyle', MOUTH_STYLES],
    ['blush', BLUSH_STYLES],
    ['glasses', GLASSES_STYLES],
    ['facialHair', FACIAL_HAIR_STYLES],
    ['hairStyle', HAIR_STYLES],
    ['topStyle', TOP_STYLES],
    ['bottomStyle', BOTTOM_STYLES],
    ['shoeStyle', SHOE_STYLES],
    ['hat', HAT_STYLES],
    ['prop', PROP_STYLES],
    ['bag', BAG_STYLES],
  ];

  let total = 0;
  for (const [cat, list] of expectedByCat) {
    total += list.length;
    for (const opt of list) {
      const item = getShopItem(cat, opt.id);
      assert.ok(item, `Missing shop item for ${cat}:${opt.id}`);
      assert.equal(item.label, opt.label);
      assert.ok(item.price >= 0);
    }
  }
  assert.equal(SHOP_CATALOG.length, total);

  // Starter items are free and owned by default; paid items require purchase
  assert.equal(isItemOwned(DEFAULT_OWNED_ITEMS, 'topStyle', 'suit'), true);
  assert.equal(isItemOwned(DEFAULT_OWNED_ITEMS, 'shoeStyle', 'dress'), true);
  assert.equal(isItemOwned(DEFAULT_OWNED_ITEMS, 'topStyle', 'hoodie'), false);
  assert.equal(isItemOwned(DEFAULT_OWNED_ITEMS, 'hat', 'crown'), false);
});

test('HotelStay starts with STARTING_COINS, earns coins from points, and supports single and bundle purchases', () => {
  const stay = new HotelStay();
  assert.equal(stay.coins, STARTING_COINS);
  assert.equal(stay.hasAvatarItem('topStyle', 'suit'), true);
  assert.equal(stay.hasAvatarItem('topStyle', 'hoodie'), false);

  // Earning VIP points also grants coins
  stay.addPoints(150, 'test-bonus');
  assert.equal(stay.points, 150);
  assert.equal(stay.coins, STARTING_COINS + 150);

  // Single purchase deducts coins and unlocks item
  const hoodieCost = getShopItem('topStyle', 'hoodie').price;
  const res1 = stay.purchaseAvatarItem('topStyle', 'hoodie');
  assert.equal(res1.ok, true);
  assert.equal(res1.purchased, true);
  assert.equal(res1.price, hoodieCost);
  assert.equal(stay.hasAvatarItem('topStyle', 'hoodie'), true);
  assert.equal(stay.coins, STARTING_COINS + 150 - hoodieCost);

  // Re-purchasing owned item costs 0 and leaves coins unchanged
  const coinsAfterFirst = stay.coins;
  const dup = stay.purchaseAvatarItem('topStyle', 'hoodie');
  assert.equal(dup.ok, true);
  assert.equal(dup.alreadyOwned, true);
  assert.equal(dup.price, 0);
  assert.equal(stay.coins, coinsAfterFirst);

  // Insufficient coins rejects purchase without modifying balance or ownership
  stay.coins = 50;
  const failSingle = stay.purchaseAvatarItem('hat', 'crown');
  assert.equal(failSingle.ok, false);
  assert.equal(failSingle.insufficientCoins, true);
  assert.equal(stay.hasAvatarItem('hat', 'crown'), false);
  assert.equal(stay.coins, 50);

  // Bundle purchase succeeds atomically when coins are sufficient and rejects atomically when not
  const failBundle = stay.purchaseAvatarItems([
    { category: 'shoeStyle', id: 'sneakers' },
    { category: 'glasses', id: 'sunglasses' },
  ]);
  assert.equal(failBundle.ok, false);
  assert.equal(failBundle.insufficientCoins, true);
  assert.equal(stay.hasAvatarItem('shoeStyle', 'sneakers'), false);
  assert.equal(stay.hasAvatarItem('glasses', 'sunglasses'), false);

  stay.coins = 500;
  const okBundle = stay.purchaseAvatarItems([
    { category: 'shoeStyle', id: 'sneakers' },
    { category: 'glasses', id: 'sunglasses' },
    { category: 'shoeStyle', id: 'sneakers' }, // duplicate ignored
  ]);
  assert.equal(okBundle.ok, true);
  assert.equal(okBundle.purchased.length, 2);
  assert.equal(
    okBundle.totalCost,
    getShopItem('shoeStyle', 'sneakers').price + getShopItem('glasses', 'sunglasses').price
  );
  assert.equal(stay.hasAvatarItem('shoeStyle', 'sneakers'), true);
  assert.equal(stay.hasAvatarItem('glasses', 'sunglasses'), true);
  assert.equal(stay.coins, 500 - okBundle.totalCost);
});

test('getUnownedItemsInConfig and sanitizeEquippedConfig enforce ownership cleanly', () => {
  const stay = new HotelStay();
  stay.purchaseAvatarItem('hairStyle', 'ponytail');

  const draft = normalizeAvatarConfig({
    hairStyle: 'ponytail', // owned
    topStyle: 'coat', // unowned (180)
    hat: 'beret', // unowned (130)
  });

  const { items, totalCost } = getUnownedItemsInConfig(draft, stay.ownedAvatarItems);
  assert.equal(items.length, 2);
  assert.equal(totalCost, getShopItem('topStyle', 'coat').price + getShopItem('hat', 'beret').price);

  const sanitized = sanitizeEquippedConfig(draft, stay.ownedAvatarItems);
  assert.equal(sanitized.hairStyle, 'ponytail');
  assert.equal(sanitized.topStyle, 'suit');
  assert.equal(sanitized.hat, 'none');
});

test('HotelStay toJSON/loadJSON preserves coins and ownedAvatarItems and migrates legacy saves', () => {
  const stay = new HotelStay();
  stay.addPoints(200, 'quest-sim');
  stay.purchaseAvatarItem('hat', 'cap');
  stay.purchaseAvatarItem('shoeStyle', 'sneakers');

  const json = JSON.parse(JSON.stringify(stay.toJSON()));
  const restored = new HotelStay();
  assert.equal(restored.loadJSON(json), true);
  assert.equal(restored.coins, stay.coins);
  assert.equal(restored.hasAvatarItem('hat', 'cap'), true);
  assert.equal(restored.hasAvatarItem('shoeStyle', 'sneakers'), true);
  assert.equal(restored.hasAvatarItem('hat', 'crown'), false);

  // Legacy save without coins/ownedAvatarItems receives STARTING_COINS + points
  const legacy = new HotelStay();
  legacy.loadJSON({ points: 250 });
  assert.equal(legacy.coins, STARTING_COINS + 250);
  assert.equal(legacy.hasAvatarItem('topStyle', 'suit'), true);
  assert.equal(legacy.ownedAvatarItems.has(getItemKey('topStyle', 'suit')), true);
});

test('shopThemeToStudioTab maps mall storefront themes to matching studio tabs', () => {
  assert.equal(shopThemeToStudioTab('eyewear'), 'face');
  assert.equal(shopThemeToStudioTab('beauty'), 'hair');
  assert.equal(shopThemeToStudioTab('sneakers'), 'shoes');
  assert.equal(shopThemeToStudioTab('chanel'), 'outfit');
  assert.equal(shopThemeToStudioTab('streetwear'), 'outfit');
  assert.equal(shopThemeToStudioTab('hermes'), 'accessories');
  assert.equal(shopThemeToStudioTab('watchJewelry'), 'accessories');
  assert.equal(shopThemeToStudioTab('unknown'), 'shop');
});

test('equipping is restricted to the Hotel while Mall shops only allow try-on and wardrobe purchase', () => {
  // Hotel lobby, hotel room, rooftop pool are NOT in Mall
  assert.equal(isPlayerInMall({ zone: 'lobby', x: 0 }), false);
  assert.equal(isPlayerInMall({ zone: 'room', x: -1.38 }), false);
  assert.equal(isPlayerInMall({ zone: 'pool', x: 0 }), false);
  assert.equal(isPlayerInMall(null), false);

  // Mall atrium / stores (x <= -12) and mall elevator cabin ARE in Mall
  assert.equal(isPlayerInMall({ zone: 'lobby', x: -18.5 }), true);
  assert.equal(isPlayerInMall({ zone: 'mallCabin', x: 0 }), true);

  // Equipping allowed only when in Hotel and not opened from a boutique shop
  assert.equal(canEquipAvatarAtLocation({ inMall: false, fromShop: false }), true);
  assert.equal(canEquipAvatarAtLocation({ inMall: true, fromShop: false }), false);
  assert.equal(canEquipAvatarAtLocation({ inMall: false, fromShop: true }), false);
  assert.equal(canEquipAvatarAtLocation({ inMall: true, fromShop: true }), false);
});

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

test('HotelStay records purchaseHistory and mergeStayShopState preserves purchases monotonically', () => {
  const stay = new HotelStay();
  const r1 = stay.purchaseAvatarItem('topStyle', 'hoodie', { shopName: '아더에러' });
  assert.equal(r1.ok, true);
  assert.equal(r1.record.itemKey, 'topStyle:hoodie');
  assert.equal(r1.record.shopName, '아더에러');
  assert.equal(stay.purchaseHistory.length, 1);

  const r2 = stay.purchaseAvatarItems(
    [
      { category: 'shoeStyle', id: 'sneakers' },
      { category: 'glasses', id: 'round' },
    ],
    { shopName: '나이키' }
  );
  assert.equal(r2.ok, false); // only 180 coins left, needs 210
  stay.addPoints(100, 'shop-bonus');
  const r2Retry = stay.purchaseAvatarItems(
    [
      { category: 'shoeStyle', id: 'sneakers' },
      { category: 'glasses', id: 'round' },
    ],
    { shopName: '나이키' }
  );
  assert.equal(r2Retry.ok, true);
  assert.equal(stay.purchaseHistory.length, 3);

  const restored = new HotelStay();
  restored.loadJSON(JSON.parse(JSON.stringify(stay.toJSON())));
  assert.equal(restored.purchaseHistory.length, 3);
  assert.equal(restored.hasAvatarItem('topStyle', 'hoodie'), true);
  assert.equal(restored.hasAvatarItem('shoeStyle', 'sneakers'), true);
  assert.equal(restored.hasAvatarItem('glasses', 'round'), true);

  // Stale client snapshot without the latest purchases cannot erase server purchaseHistory or owned items
  const staleClient = new HotelStay();
  staleClient.addPoints(50, 'cafe');
  const merged = mergeStayShopState(stay.toJSON(), staleClient.toJSON());
  assert.equal(merged.purchaseHistory.length, 3);
  assert.ok(merged.ownedAvatarItems.includes('topStyle:hoodie'));
  assert.ok(merged.ownedAvatarItems.includes('shoeStyle:sneakers'));
  assert.ok(merged.ownedAvatarItems.includes('glasses:round'));
});

test('Server persists coins, owned items, and purchaseHistory across restarts and different channels for guests and members', async (t) => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'lift-shop-'));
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

  // 1. Guest issues token, buys items, and saves via HTTP
  const guestRes = await fetch(`${base1}/api/profile/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ avatarPreset: 0 }),
  });
  const { profile: guestProfile } = await guestRes.json();
  const guestToken = guestProfile.token;

  const stay = new HotelStay();
  stay.addPoints(200, 'mall-tour');
  stay.purchaseAvatarItem('topStyle', 'hoodie', { shopName: '아더에러' });
  stay.purchaseAvatarItem('shoeStyle', 'sneakers', { shopName: '나이키' });
  const expectedCoins = stay.coins;

  const saveResp = await fetch(`${base1}/api/profile/save`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Guest-Token': guestToken },
    body: JSON.stringify({ stay: stay.toJSON() }),
  });
  assert.equal(saveResp.status, 200);

  // Even if a stale snapshot tries to overwrite stay without the hoodie/sneakers, server preserves them
  const stale = new HotelStay();
  stale.addPoints(220, 'extra');
  await fetch(`${base1}/api/profile/save`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Guest-Token': guestToken },
    body: JSON.stringify({ stay: stale.toJSON() }),
  });

  // 2. Restart server on the same SQLite database
  await srv1.close();
  srv1 = null;
  srv2 = await createMultiplayerServer({ port: 0, host: '127.0.0.1', greet: false, dbPath });
  const base2 = `http://127.0.0.1:${srv2.port}`;

  // Guest joins Channel A (public room) -> receives preserved items & purchaseHistory
  const sdkGuest1 = new Client(`ws://127.0.0.1:${srv2.port}`);
  const roomChannelA = await sdkGuest1.joinOrCreate('lift', { private: false, guestToken });
  openRooms.push(roomChannelA);
  let welcomeA = null;
  roomChannelA.onMessage('welcome', (m) => {
    welcomeA = m;
  });
  await waitFor(() => welcomeA);

  assert.equal(welcomeA.profile.stay.purchaseHistory.length, 2);
  assert.ok(welcomeA.profile.stay.ownedAvatarItems.includes('topStyle:hoodie'));
  assert.ok(welcomeA.profile.stay.ownedAvatarItems.includes('shoeStyle:sneakers'));
  assert.ok(welcomeA.profile.stay.coins <= expectedCoins);

  // Guest buys another item in Channel A and saves via WebSocket
  const stayInA = new HotelStay();
  stayInA.loadJSON(welcomeA.profile.stay);
  stayInA.purchaseAvatarItem('hat', 'cap', { shopName: '셀렉트샵' });
  roomChannelA.send('saveProfile', { reqId: 'sp-chA', force: true, stay: stayInA.toJSON() });
  let saveAck = null;
  roomChannelA.onMessage('commResult', (m) => {
    if (m.reqId === 'sp-chA') saveAck = m.result;
  });
  await waitFor(() => saveAck?.ok);
  await roomChannelA.leave(true);

  // Guest creates & enters a DIFFERENT Channel B (private room) -> all 3 purchases & history remain
  const sdkGuest2 = new Client(`ws://127.0.0.1:${srv2.port}`);
  const roomChannelB = await sdkGuest2.create('lift', { private: true, guestToken });
  openRooms.push(roomChannelB);
  let welcomeB = null;
  roomChannelB.onMessage('welcome', (m) => {
    welcomeB = m;
  });
  await waitFor(() => welcomeB);
  assert.notEqual(welcomeB.roomId, welcomeA.roomId);
  assert.equal(welcomeB.profile.stay.purchaseHistory.length, 3);
  assert.ok(welcomeB.profile.stay.ownedAvatarItems.includes('hat:cap'));
  assert.ok(welcomeB.profile.stay.ownedAvatarItems.includes('topStyle:hoodie'));
  await roomChannelB.leave(true);

  // 3. Upgrade guest to member account -> purchases migrate & persist across member channels
  const regRes = await fetch(`${base2}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'shopper@example.com',
      password: 'Password123!',
      nickname: '패션리더',
      guestToken,
    }),
  });
  assert.equal(regRes.status, 201);
  const regJson = await regRes.json();
  assert.equal(regJson.user.stay.purchaseHistory.length, 3);
  assert.ok(regJson.user.stay.ownedAvatarItems.includes('hat:cap'));

  const sdkMember = new Client(`ws://127.0.0.1:${srv2.port}`);
  const memberChannel = await sdkMember.create('lift', { private: true, authToken: regJson.authToken });
  openRooms.push(memberChannel);
  let welcomeMember = null;
  memberChannel.onMessage('welcome', (m) => {
    welcomeMember = m;
  });
  await waitFor(() => welcomeMember);
  assert.equal(welcomeMember.profile.stay.purchaseHistory.length, 3);
  assert.ok(welcomeMember.profile.stay.ownedAvatarItems.includes('shoeStyle:sneakers'));
});
