import assert from 'node:assert/strict';
import test from 'node:test';
import { GuestRoom } from '../src/guest-room.js';
import { HotelStay } from '../src/hotel-stay.js';
import { ProfileStore } from '../src/profile-store.js';

test('HotelStay toJSON/loadJSON round-trip preserves Sets, keycard, points, and mall state', () => {
  const stay = new HotelStay();
  stay.checkIn('reception-a', '901');
  stay.orderCafe();
  stay.completeMilestone('verticalTransit');
  stay.recordRoomAction('roomTv');
  stay.recordRooftopAction('poolSwim');
  stay.useFloorAmenity(7);
  stay.recordSocial('npc:doyun');
  stay.interactMall('mallCinemaTicket');
  stay.interactMall('mallCinemaSnack');
  stay.interactMall('mallCinemaGate');
  stay.interactMall('mallDjBooth');
  stay.interactMall('mallBowling');

  const raw = JSON.parse(JSON.stringify(stay.toJSON()));
  const restored = new HotelStay();
  assert.equal(restored.loadJSON(raw), true);

  assert.deepEqual(restored.keycard, stay.keycard);
  assert.equal(restored.points, stay.points);
  assert.equal(restored.energy, stay.energy);
  assert.deepEqual([...restored.completed], [...stay.completed]);
  assert.deepEqual([...restored.completedQuests], [...stay.completedQuests]);
  assert.deepEqual([...restored.roomActionsUsed], [...stay.roomActionsUsed]);
  assert.deepEqual([...restored.rooftopActionsUsed], [...stay.rooftopActionsUsed]);
  assert.deepEqual([...restored.visitedFloorAmenities], [...stay.visitedFloorAmenities]);
  assert.deepEqual([...restored.socialContacts], [...stay.socialContacts]);
  assert.deepEqual([...restored.rewardedActions], [...stay.rewardedActions]);
  assert.deepEqual(restored.cinemaTicket, stay.cinemaTicket);
  assert.equal(restored.cinemaSnack, stay.cinemaSnack);
  assert.equal(restored.cinemaGateOpen, true);
  assert.equal(restored.djTrackIndex, stay.djTrackIndex);
  assert.equal(restored.bowlingStrikes, stay.bowlingStrikes);
  assert.deepEqual(restored.pendingQuestNotifications, []);
});

test('GuestRoom toJSON/loadJSON round-trip preserves room fixture states', () => {
  const stay = new HotelStay();
  const room = new GuestRoom(stay);
  room.open = 1;
  room.target = 1;
  room.tvIndex = 2;
  room.lightIndex = 1;
  room.curtainOpen = 0;
  room.curtainTarget = 0;
  room.showerOn = true;
  room.foodItem = '트러플 파스타';
  room.coffeeBrewed = true;
  room.wearingRobe = true;
  room.workLaptopOn = false;

  const raw = JSON.parse(JSON.stringify(room.toJSON()));
  const restored = new GuestRoom(stay);
  assert.equal(restored.loadJSON(raw), true);
  assert.deepEqual(restored.toJSON(), room.toJSON());
});

test('HotelStay and GuestRoom handle empty or malformed JSON gracefully', () => {
  const stay = new HotelStay();
  assert.equal(stay.loadJSON(null), false);
  assert.equal(stay.loadJSON({}), true);
  assert.equal(
    stay.loadJSON({
      points: -500,
      energy: 999,
      keycard: 'broken',
      completed: [123, null, 'lobby'],
      cinemaMovieIndex: 99,
    }),
    true
  );
  assert.equal(stay.points, 0);
  assert.equal(stay.energy, 100);
  assert.equal(stay.keycard, null);
  assert.deepEqual([...stay.completed], ['lobby']);

  const room = new GuestRoom(stay);
  assert.equal(room.loadJSON(null), false);
  assert.equal(room.loadJSON({ tvIndex: -2, showerOn: 'yes', open: 'bad' }), true);
  assert.equal(room.tvIndex, 0);
  assert.equal(room.showerOn, false);
  assert.equal(room.open, 0);
});

test('ProfileStore saves, loads, clears, and guards against storage errors', () => {
  const map = new Map();
  const mockStorage = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };

  const store = new ProfileStore({ storage: mockStorage });
  const stay = new HotelStay();
  const room = new GuestRoom(stay);
  stay.checkIn('reception-a', '301');
  room.showerOn = true;

  assert.equal(store.save(stay, room), true);

  const stay2 = new HotelStay();
  const room2 = new GuestRoom(stay2);
  assert.equal(store.load(stay2, room2), true);
  assert.equal(stay2.keycard?.room, '301');
  assert.equal(room2.showerOn, true);

  assert.equal(store.clear(), true);
  assert.equal(store.load(new HotelStay(), new GuestRoom()), false);

  const brokenStorage = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('quota');
    },
    removeItem() {
      throw new Error('blocked');
    },
  };
  const brokenStore = new ProfileStore({ storage: brokenStorage });
  assert.equal(brokenStore.save(stay, room), false);
  assert.equal(brokenStore.load(stay, room), false);
  assert.equal(brokenStore.clear(), false);
});
