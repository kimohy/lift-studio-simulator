import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { MALL_MAX_FLOOR, MALL_VALID_FLOORS } from '../src/building.js';
import { buildStylizedHuman } from '../src/character-builder.js';
import { LiftController, PITCH } from '../src/controller.js';
import { Escalators } from '../src/escalator.js';
import { GameMode } from '../src/game-mode.js';
import { HotelNPCSystem } from '../src/hotel-npcs.js';
import { HotelScene } from '../src/hotel-scene.js';
import { HotelStay } from '../src/hotel-stay.js';
import { HotelWorld, MALL_LIFT_2_X, MALL_LIFT_X, MALL_LIFT_Z } from '../src/hotel-world.js';
import { MallScene } from '../src/mall-scene.js';
import { NPCView } from '../src/npc-view.js';
import { WalkingPlayer } from '../src/player.js';
import { batchStaticMeshes } from '../src/render-optimization.js';
import { RooftopPool } from '../src/rooftop-pool.js';
import { RooftopPoolView } from '../src/rooftop-pool-view.js';
import { LiftScene } from '../src/scene.js';

function withMockCanvas(fn) {
  const prev = globalThis.document;
  globalThis.document = {
    getElementById: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    body: { classList: { add() {}, remove() {}, toggle() {}, contains: () => false } },
    createElement: () => ({
      width: 512,
      height: 192,
      getContext: () => ({
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        textAlign: '',
        fillRect() {},
        strokeRect() {},
        clearRect() {},
        fillText() {},
        beginPath() {},
        moveTo() {},
        bezierCurveTo() {},
        stroke() {},
      }),
    }),
  };
  try {
    return fn();
  } finally {
    globalThis.document = prev;
  }
}

function makeMallController(startFloor = 5, id = 'mall') {
  return new LiftController({
    minFloor: 0,
    maxFloor: MALL_MAX_FLOOR,
    id,
    startFloor,
    allowedFloors: MALL_VALID_FLOORS,
  });
}

function advanceLift(ctrl, seconds, stepDt = 1 / 60) {
  const steps = Math.ceil(seconds / stepDt);
  for (let i = 0; i < steps; i++) ctrl.tick(stepDt);
}

test('P0-1: M2F library and M4F terrace seats land clear of obstacles, allow walking away, and interactMall rolls back blocked poses', () => {
  withMockCanvas(() => {
    const world = new HotelWorld();
    const pickables = [];
    const mall = new MallScene(new THREE.Scene(), world, pickables);
    const stay = new HotelStay();
    const hotelCtrl = new LiftController();
    const mallCtrl = makeMallController(7);

    // M2F library desk seat metadata & walkability
    const libDesk = mall.root.getObjectByName('Mall_library_desk');
    assert.ok(libDesk);
    assert.equal(libDesk.userData.seatX, -42.5);
    assert.equal(libDesk.userData.seatZ, 20.0);
    assert.equal(libDesk.userData.seatYaw, Math.PI / 2);
    assert.equal(world.canOccupy(7, -42.5, 20.0), true);

    const pLib = new WalkingPlayer(null, world, null, null, null, mallCtrl);
    pLib.floor = 7;
    pLib.zone = 'lobby';
    pLib.x = -41.5;
    pLib.z = 19.0;
    // Also verify fallback coordinates when seatX/seatZ omitted
    stay.interactMall('mallLibrarySeat', { floorIndex: 7 }, pLib);
    assert.equal(pLib.x, -42.5);
    assert.equal(pLib.z, 20.0);
    assert.equal(world.canOccupy(7, pLib.x, pLib.z), true);
    // Walk East away from the desk
    pLib.yaw = -Math.PI / 2;
    for (let i = 0; i < 15; i++) pLib.move(1, 0, 0.08, hotelCtrl, false, mallCtrl);
    assert.ok(pLib.x > -41.8, `player should walk freely away from library seat, got x=${pLib.x}`);

    // M4F terrace dining table seat metadata & walkability
    const terraceTable = mall.root.getObjectByName('Mall_dining_table_terrace');
    assert.ok(terraceTable);
    assert.equal(terraceTable.userData.seatX, -32.3);
    assert.equal(terraceTable.userData.seatZ, 11.8);
    assert.ok(Math.abs(terraceTable.userData.seatYaw - -Math.PI * 0.6) < 1e-9);
    assert.equal(world.canOccupy(11, -32.3, 11.8), true);

    const pTerrace = new WalkingPlayer(null, world, null, null, null, mallCtrl);
    pTerrace.floor = 11;
    pTerrace.zone = 'lobby';
    pTerrace.x = -33.5;
    pTerrace.z = 11.5;
    stay.interactMall('mallDiningSeat', terraceTable.userData, pTerrace);
    assert.equal(pTerrace.x, -32.3);
    assert.equal(pTerrace.z, 11.8);
    assert.equal(world.canOccupy(11, pTerrace.x, pTerrace.z), true);
    // Walk West away from the terrace table
    pTerrace.yaw = Math.PI / 2;
    for (let i = 0; i < 15; i++) pTerrace.move(1, 0, 0.08, hotelCtrl, false, mallCtrl);
    assert.ok(pTerrace.x < -33.0, `player should walk freely away from terrace seat, got x=${pTerrace.x}`);

    // GameMode.interactMall snapshot rollback when seat target is inside an obstacle
    const gm = Object.create(GameMode.prototype);
    gm.active = true;
    gm.world = world;
    gm.stay = stay;
    gm.controller = hotelCtrl;
    gm.view = { mallScene: null, applyVisibility() {} };
    gm.player = { floor: 7, x: -41.2, z: 18.5, yaw: 0.4, pitch: -0.1, zone: 'lobby' };
    gm.message = () => {};
    gm.applyCamera = () => {};
    gm.updateHUD = () => {};
    gm.notifyQuestProgress = () => {};

    // Bad coordinates directly inside Mall_library_desk obstacle (-43.5, 20.0)
    assert.equal(world.canOccupy(7, -43.5, 20.0), false);
    gm.interactMall('mallLibrarySeat', { floorIndex: 7, seatX: -43.5, seatZ: 20.0, seatYaw: 1.5 });
    assert.equal(gm.player.x, -41.2);
    assert.equal(gm.player.z, 18.5);
    assert.equal(gm.player.yaw, 0.4);
    assert.equal(gm.player.pitch, -0.1);
    assert.equal(gm.player.zone, 'lobby');

    // Valid coordinates succeed and do not roll back
    gm.interactMall('mallLibrarySeat', { floorIndex: 7, seatX: -42.5, seatZ: 20.0, seatYaw: Math.PI / 2 });
    assert.equal(gm.player.x, -42.5);
    assert.equal(gm.player.z, 20.0);
  });
});

test('P0-2: mall elevator exit prevents doorway strafe softlock and transitions to lobby immediately past z=11.45', () => {
  const world = new HotelWorld();
  const hotelCtrl = new LiftController();

  for (const [car, liftX, floor] of [
    ['A', MALL_LIFT_X, 5],
    ['B', MALL_LIFT_2_X, 9],
  ]) {
    const mallCtrlA = makeMallController(5, 'mall');
    const mallCtrlB = makeMallController(9, 'mall-b');
    const activeMc = car === 'A' ? mallCtrlA : mallCtrlB;
    activeMc.openDoor();
    advanceLift(activeMc, 1.5);
    assert.ok(activeMc.door >= 0.95);

    const player = new WalkingPlayer(null, world, null, null, null, mallCtrlA, mallCtrlB);
    player.floor = floor;
    player.zone = 'mallCabin';
    player.activeMallCar = car;
    player.x = liftX;
    player.z = MALL_LIFT_Z + 0.5;
    player.yaw = Math.PI; // facing +z (out of cabin)

    // Exit diagonally (forward + full strafe) through the doorway
    let sawLobbyAtLanding = false;
    for (let i = 0; i < 40; i++) {
      player.move(1, 1, 0.05, hotelCtrl, false, mallCtrlA, mallCtrlB);
      if (player.zone === 'mallCabin' && player.z > MALL_LIFT_Z + 0.85) {
        assert.ok(
          Math.abs(player.x - liftX) <= 0.45 + 1e-6,
          `Car ${car}: must not strafe outside doorway while in mallCabin (x=${player.x}, z=${player.z})`
        );
        assert.ok(
          player.z <= MALL_LIFT_Z + 1.45 + 1e-5,
          `Car ${car}: must not remain in mallCabin past landing z=11.45 (z=${player.z})`
        );
      }
      if (player.z > MALL_LIFT_Z + 1.45 + 0.01 && player.z < MALL_LIFT_Z + 1.58) {
        assert.equal(player.zone, 'lobby', `Car ${car}: must transition to lobby immediately on landing at z=${player.z}`);
        sawLobbyAtLanding = true;
      }
    }
    assert.equal(sawLobbyAtLanding, true, `Car ${car}: should pass through z∈(11.46,11.58) in lobby zone`);
    assert.equal(player.zone, 'lobby');

    // Close door & send the mall car to another floor: player must NOT levitate or change floor
    const dest = floor === 5 ? 13 : 5;
    activeMc.callCar(dest);
    activeMc.closeDoor();
    advanceLift(activeMc, 25);
    player.sync(hotelCtrl, mallCtrlA, mallCtrlB);
    assert.equal(activeMc.floor, dest);
    assert.equal(player.floor, floor);
    assert.equal(player.zone, 'lobby');
    assert.equal(player.groundY(hotelCtrl, mallCtrlA, mallCtrlB), (floor - 5) * PITCH);

    // Verify mallDoorwayCar upper bound is MALL_LIFT_Z + 1.50
    player.x = liftX;
    player.z = MALL_LIFT_Z + 1.48;
    assert.equal(player.mallDoorwayCar(), car);
    player.z = MALL_LIFT_Z + 1.52;
    assert.equal(player.mallDoorwayCar(), null);
  }
});

test('P0-3: cancelCar avoids instant reversal, ghost stops, accessibleTripDone corruption, and over-braking teleport', () => {
  // 1) Active target cancelled while opposite-direction call is pending: smooth forward deceleration, no ghost open, then reverse
  {
    const c = new LiftController();
    c.callCar(14); // 10F
    c.callCar(2); // B3 (behind)
    // Accelerate upward to around 4F
    for (let i = 0; i < 600 && c.position < 8 * PITCH; i++) c.tick(1 / 120);
    assert.equal(c.state, 'moving');
    assert.equal(c.direction, 1);
    assert.ok(c.velocity > 1.0);

    const prevVel = c.velocity;
    assert.equal(c.cancelCar(14), true);
    assert.equal(c.direction, 1, 'cancelCar must never instantaneously flip direction mid-flight');
    assert.equal(c.cancelStop, true);

    let lastPos = c.position;
    let lastVel = prevVel;
    let stoppedQuietly = false;
    for (let i = 0; i < 120 * 60; i++) {
      c.tick(1 / 120);
      assert.ok(Math.abs(c.position - lastPos) <= 0.05, `no teleport jump: Δpos=${Math.abs(c.position - lastPos)}`);
      assert.ok(Math.abs(c.velocity - lastVel) <= 0.05, `no velocity discontinuity: Δv=${Math.abs(c.velocity - lastVel)}`);
      if (!stoppedQuietly && c.state === 'idle' && c.velocity === 0) {
        stoppedQuietly = true;
        assert.equal(c.door, 0, 'cancelled stop must not open doors');
        assert.equal(c.stops.length, 0, 'cancelled stop must not record a ghost arrival');
      }
      lastPos = c.position;
      lastVel = c.velocity;
      if (c.pending().length === 0 && c.state === 'idle') break;
    }
    assert.equal(stoppedQuietly, true);
    assert.deepEqual(c.stops, [2], 'only B3 should be served as an arrival');
    assert.equal(c.floor, 2);
  }

  // 2) Sole active target cancelled in accessibleMode: stops cleanly in idle, direction=0, accessibleTripDone untouched
  {
    const c = new LiftController();
    c.toggleAccessibleMode();
    c.callCar(14);
    for (let i = 0; i < 600 && c.position < 7 * PITCH; i++) c.tick(1 / 120);
    assert.equal(c.cancelCar(14), true);
    for (let i = 0; i < 120 * 15 && c.state !== 'idle'; i++) c.tick(1 / 120);
    assert.equal(c.state, 'idle');
    assert.equal(c.direction, 0);
    assert.equal(c.door, 0);
    assert.equal(c.stops.length, 0);
    assert.equal(c.accessibleMode, true);
    assert.equal(c.accessibleTripDone, false);
  }

  // 3) New brakeable ahead call during cancelStop immediately retargets and arrives normally
  {
    const c = new LiftController();
    c.callCar(14);
    for (let i = 0; i < 600 && c.position < 7 * PITCH; i++) c.tick(1 / 120);
    assert.equal(c.cancelCar(14), true);
    assert.equal(c.cancelStop, true);
    c.callCar(12); // 8F ahead and brakeable
    c.tick(1 / 120);
    assert.equal(c.cancelStop, false);
    assert.equal(c.target, 12);
    for (let i = 0; i < 120 * 40 && !(c.pending().length === 0 && c.state === 'idle'); i++) c.tick(1 / 120);
    assert.deepEqual(c.stops, [12]);
  }

  // 4) Mall lift with allowedFloors respects valid floors during cancelStop
  {
    const mc = makeMallController(5);
    mc.callCar(13);
    for (let i = 0; i < 600 && mc.position < 6.5 * PITCH; i++) mc.tick(1 / 120);
    assert.equal(mc.cancelCar(13), true);
    assert.ok(MALL_VALID_FLOORS.includes(mc.target), `stopFloor ${mc.target} must be in MALL_VALID_FLOORS`);
    for (let i = 0; i < 120 * 20 && mc.state !== 'idle'; i++) mc.tick(1 / 120);
    assert.equal(mc.state, 'idle');
    assert.ok(MALL_VALID_FLOORS.includes(mc.floor));
    assert.equal(mc.stops.length, 0);
  }

  // 5) planMotion over-braking (distance < u^2/(2a)) & zero-distance safety
  {
    const c = new LiftController();
    c.state = 'moving';
    c.direction = 1;
    c.target = 6;
    c.position = 6 * PITCH - 0.5;
    c.velocity = 1.75; // braking dist = 1.75^2 / 1.6 = 1.914 > 0.5
    c.planMotion();
    assert.ok(Math.abs(c.motion.decel - (1.75 * 1.75) / (2 * 0.5)) < 1e-6);
    assert.ok(c.motion.total > 0 && Number.isFinite(c.motion.total));
    let prevPos = c.position;
    let prevVel = c.velocity;
    for (let i = 0; i < 500 && c.state === 'moving'; i++) {
      c.tick(1 / 120);
      assert.ok(Math.abs(c.position - prevPos) <= 0.02, `smooth over-braking step, Δpos=${Math.abs(c.position - prevPos)}`);
      assert.ok(c.velocity <= prevVel + 1e-6 && c.velocity >= -1e-6);
      prevPos = c.position;
      prevVel = c.velocity;
    }
    assert.equal(c.position, 6 * PITCH);
    assert.equal(c.velocity, 0);

    // Zero distance returns total: 0 without NaN
    c.state = 'moving';
    c.direction = 1;
    c.target = 6;
    c.position = 6 * PITCH;
    c.velocity = 0;
    c.planMotion();
    assert.equal(c.motion.total, 0);
    assert.equal(Number.isNaN(c.motion.tc), false);
  }

  // 6) Downward travel (direction === -1) cancel with opposite-direction call pending (hotel + mall)
  {
    const c = new LiftController({ startFloor: 14 });
    c.callCar(0);
    for (let i = 0; i < 600 && c.position > 10 * PITCH; i++) c.tick(1 / 120);
    c.callCar(13);
    assert.equal(c.direction, -1);
    assert.equal(c.cancelCar(0), true);
    assert.equal(c.direction, -1, 'downward cancelCar must never flip direction mid-flight');
    assert.equal(c.cancelStop, true);
    let lastPos = c.position;
    let lastVel = c.velocity;
    let sawIdle = false;
    for (let i = 0; i < 120 * 60; i++) {
      c.tick(1 / 120);
      assert.ok(Math.abs(c.position - lastPos) <= 0.05);
      assert.ok(Math.abs(c.velocity - lastVel) <= 0.05);
      if (!sawIdle && c.state === 'idle') {
        sawIdle = true;
        assert.equal(c.stops.length, 0);
        assert.equal(c.door, 0);
      }
      lastPos = c.position;
      lastVel = c.velocity;
      if (c.pending().length === 0 && c.state === 'idle') break;
    }
    assert.equal(sawIdle, true);
    assert.deepEqual(c.stops, [13]);

    const mc = makeMallController(13);
    mc.callCar(0);
    for (let i = 0; i < 600 && mc.position > 10.5 * PITCH; i++) mc.tick(1 / 120);
    assert.equal(mc.cancelCar(0), true);
    assert.ok(MALL_VALID_FLOORS.includes(mc.target));
    for (let i = 0; i < 120 * 20 && mc.state !== 'idle'; i++) mc.tick(1 / 120);
    assert.equal(mc.state, 'idle');
    assert.ok(MALL_VALID_FLOORS.includes(mc.floor));
    assert.equal(mc.stops.length, 0);
  }

  // 7) VIP mode ignores pending hall calls ahead when sole car call is cancelled
  {
    const c = new LiftController({ startFloor: 5 });
    c.callHall(10, 1);
    c.callHall(12, -1);
    c.toggleVipMode();
    c.callCar(14);
    for (let i = 0; i < 600 && c.position < 7.5 * PITCH; i++) c.tick(1 / 120);
    assert.equal(c.cancelCar(14), true);
    assert.equal(c.cancelStop, true);
    for (let i = 0; i < 120 * 20 && c.state !== 'idle'; i++) c.tick(1 / 120);
    assert.equal(c.state, 'idle');
    assert.equal(c.direction, 0);
    assert.equal(c.stops.length, 0);
    assert.equal(c.door, 0);
  }
});

test('P0-4: 10F rooftop infinity pool water mesh retains 11.86m x 8.46m base scale during shimmer animation', () => {
  withMockCanvas(() => {
    const pool = new RooftopPool();
    const view = new RooftopPoolView(new THREE.Scene(), pool, []);
    view.updateVisibility(14, true);

    assert.ok(Math.abs(view.waterBaseScale.x - 11.86) < 1e-6);
    assert.ok(Math.abs(view.waterBaseScale.z - 8.46) < 1e-6);

    for (const t of [0, 0.75, 2.3, 8.9, 17.4]) {
      view.update(t);
      assert.ok(
        Math.abs(view.waterMesh.scale.x - 11.86) <= 11.86 * 0.006,
        `waterMesh.scale.x collapsed at t=${t}: got ${view.waterMesh.scale.x}`
      );
      assert.ok(
        Math.abs(view.waterMesh.scale.z - 8.46) <= 8.46 * 0.005,
        `waterMesh.scale.z collapsed at t=${t}: got ${view.waterMesh.scale.z}`
      );
    }
  });
});

test('P0-5: NPCView rebinds to fresh NPC instances after HotelNPCSystem.reset()', () => {
  const world = new HotelWorld();
  const ctrl = new LiftController();
  const npcs = new HotelNPCSystem(world);
  const view = new NPCView(new THREE.Scene(), npcs, []);

  // Advance before reset so NPCs move away from start positions
  for (let i = 0; i < 180; i++) npcs.update(1 / 60, ctrl, null);
  view.update(3.0, 5, 'game');
  const oldEmily = npcs.getNPC('guest-emily');
  assert.ok(oldEmily);

  // Reset creates brand-new NPC objects
  npcs.reset(ctrl);
  const newEmily = npcs.getNPC('guest-emily');
  assert.notEqual(newEmily, oldEmily);

  // Advance post-reset NPCs and update view
  for (let i = 0; i < 120; i++) npcs.update(1 / 60, ctrl, null);
  view.update(5.0, 5, 'game');

  for (const rig of view.rigs) {
    const live = npcs.getNPC(rig.npcId);
    assert.equal(rig.npc, live, `rig ${rig.npcId} must track the new post-reset NPC instance`);
  }
  const emilyRig = view.rigs.find((r) => r.npcId === 'guest-emily');
  assert.ok(Math.abs(emilyRig.root.position.x - newEmily.x) < 1e-6);
  assert.ok(Math.abs(emilyRig.root.position.z - newEmily.z) < 1e-6);
});

test('P0-6: Mall visibility culling, elevatorGroup/atriumFeatures batching, single occlusion pass, and character hit proxy', () => {
  withMockCanvas(() => {
    const ls = Object.create(LiftScene.prototype);
    ls.scene = new THREE.Scene();
    ls.camera = new THREE.PerspectiveCamera(60, 1.5, 0.1, 200);
    ls.ray = new THREE.Raycaster();
    ls.pickables = [];
    ls.ready = true;
    const world = new HotelWorld();
    const mall = new MallScene(ls.scene, world, ls.pickables);
    ls.mallScene = mall;

    // Atrium feature tracking
    assert.equal(mall.atriumFeatures.length, 4);
    assert.equal(mall.waterfallFeature?.name, 'Mall_12m_Waterfall_Garden');

    // Non-game interior modes hide all 4 roots
    for (const mode of ['cabin', 'lobby', 'controller', 'shaft']) {
      mall.updateVisibility(mode, 5, false);
      assert.equal(mall.root.visible, false, `${mode}: root hidden`);
      assert.equal(mall.elevatorGroup.visible, false, `${mode}: elevatorGroup hidden`);
      assert.equal(mall.exterior.visible, false, `${mode}: exterior hidden`);
      assert.equal(mall.crowdGroup.visible, false, `${mode}: crowdGroup hidden`);
    }

    // Closed hotel interiors hide all 4 roots
    for (const [f, player] of [
      [5, { x: 0, z: 2.65, zone: 'lobby' }],
      [5, { x: 0, z: 0, zone: 'cabin' }],
      [7, { x: -4, z: 5, zone: 'room' }],
      [9, { x: 4, z: 3, zone: 'stairs' }],
      [8, { x: 0, z: 2.65, zone: 'lobby' }],
      [2, { x: 0, z: 15, zone: 'lobby' }],
      [2, { x: -8, z: 5, zone: 'lobby' }],
    ]) {
      mall.updateVisibility('game', f, true, player);
      assert.equal(mall.root.visible, false);
      assert.equal(mall.exterior.visible, false);
      assert.equal(mall.elevatorGroup.visible, false);
      assert.equal(mall.crowdGroup.visible, false);
    }

    // 10F rooftop: only exterior silhouette visible
    mall.updateVisibility('game', 14, true, { x: 0, z: 16, zone: 'pool' });
    assert.equal(mall.exterior.visible, true);
    assert.equal(mall.root.visible, false);
    assert.equal(mall.elevatorGroup.visible, false);
    assert.equal(mall.crowdGroup.visible, false);

    // 1F hotel lobby (x > -9.0, z ∈ [8.3, 25.5)): only M1F + Waterfall visible, hidden floors skip update
    mall.updateVisibility('game', 5, true, { x: 0, z: 15, zone: 'lobby' });
    assert.equal(mall.root.visible, true);
    assert.equal(mall.exterior.visible, false);
    assert.equal(mall.elevatorGroup.visible, false);
    assert.equal(mall.crowdGroup.visible, false);
    assert.equal(mall.floorByIndex.get(5).visible, true);
    assert.equal(mall.floorByIndex.get(7).visible, false);
    assert.equal(mall.floorByIndex.get(11).visible, false);
    assert.equal(mall.waterfallFeature.visible, true);
    assert.equal(mall.atriumFeatures.filter((g) => g.visible).length, 1);

    const mc = makeMallController(5);
    const sushiBefore = mall.sushiPlates[0].position.x;
    const djBefore = mall.djPlatters[0].rotation.y;
    mall.update(mc, 4.2, { floor: 5, x: 0, z: 15 });
    assert.equal(mall.sushiPlates[0].position.x, sushiBefore, 'hidden M4F sushi belt must skip update');
    assert.equal(mall.djPlatters[0].rotation.y, djBefore, 'hidden M2F DJ platter must skip update');

    // 1F lobby approaching vestibule (x <= -9.0): pre-reveals mall connection continuously across z=25.5
    for (const z of [16, 25.4, 25.6, 28.0]) {
      mall.updateVisibility('game', 5, true, { x: -10.0, z, zone: 'lobby' });
      assert.equal(mall.root.visible, true, `x=-10,z=${z}: root stays visible`);
      assert.equal(mall.exterior.visible, true, `x=-10,z=${z}: exterior stays visible`);
      assert.equal(mall.elevatorGroup.visible, true, `x=-10,z=${z}: elevatorGroup must not pop out across z=25.5`);
      assert.equal(mall.crowdGroup.visible, true, `x=-10,z=${z}: crowdGroup must not pop out across z=25.5`);
    }

    // 1F outdoor plaza (x > -9.0, z >= 25.5): exterior + M1F + Waterfall
    mall.updateVisibility('game', 5, true, { x: 0, z: 30, zone: 'lobby' });
    assert.equal(mall.exterior.visible, true);
    assert.equal(mall.root.visible, true);
    assert.equal(mall.elevatorGroup.visible, false);
    assert.equal(mall.crowdGroup.visible, false);
    assert.equal(mall.floorByIndex.get(5).visible, true);
    assert.equal(mall.floorByIndex.get(9).visible, false);
    assert.equal(mall.waterfallFeature.visible, true);

    // Basement portal approach (-11.5 < x <= -6.0, z >= 10.0): only matching basement floor
    mall.updateVisibility('game', 3, true, { x: -8.0, z: 16, zone: 'lobby' });
    assert.equal(mall.root.visible, true);
    assert.equal(mall.exterior.visible, false);
    assert.equal(mall.floorByIndex.get(3).visible, true);
    assert.equal(mall.floorByIndex.get(4).visible, false);
    assert.equal(mall.floorByIndex.get(5).visible, false);

    // Inside mall M3F: floor-based crowd culling hides distant floors
    mall.updateVisibility('game', 9, true, { x: -25, z: 12, zone: 'lobby' });
    const b1Person = mall.mallPeople.find((p) => p.floor === 4);
    const m3Person = mall.mallPeople.find((p) => p.floor === 9);
    const m5Person = mall.mallPeople.find((p) => p.floor === 13);
    assert.equal(b1Person.root.visible, false);
    assert.equal(m3Person.root.visible, true);
    assert.equal(m5Person.root.visible, false);

    // Static batching on elevatorGroup and atriumFeatures reduces mesh count cleanly
    const countMeshes = (g) => {
      let n = 0;
      g.traverse((o) => {
        if (o.isMesh) n++;
      });
      return n;
    };
    mall.updateVisibility('mall', 5, false);
    const elevBefore = countMeshes(mall.elevatorGroup);
    const libGroup = mall.atriumFeatures.find((g) => g.name === 'Mall_Starfield_Atrium_Library');
    const libBefore = countMeshes(libGroup);
    batchStaticMeshes(mall.elevatorGroup);
    for (const feat of mall.atriumFeatures) batchStaticMeshes(feat);
    assert.ok(countMeshes(mall.elevatorGroup) < elevBefore, 'elevatorGroup static meshes should batch');
    assert.ok(countMeshes(libGroup) < libBefore, 'atriumFeatures static meshes should batch');
    assert.equal(ls.pickables.filter((p) => !p.parent).length, 0, 'batching must not orphan any pickable meshes');
    assert.equal(mall.waterfallSheets.filter((s) => !s.parent).length, 0, 'batching must not orphan waterfall sheets');
    assert.equal(mall.kineticOrbs.filter((o) => !o.parent).length, 0, 'batching must not orphan kinetic orbs');
    assert.equal(mall.ropeMeshes.filter((r) => !r.mesh.parent).length, 0, 'batching must not orphan hoist ropes');

    // LiftScene.update mallVisKey transitions, no redundant applyVisibility, and mallScene.update skip when fully culled
    let applyCalls = 0;
    let mallUpdateCalls = 0;
    const origApply = LiftScene.prototype.applyVisibility;
    const origMallUpdate = mall.update.bind(mall);
    const upScene = Object.create(LiftScene.prototype);
    upScene.ready = true;
    upScene.view = 'game';
    upScene.scene = new THREE.Scene();
    upScene.camera = new THREE.PerspectiveCamera();
    upScene.controls = { target: new THREE.Vector3(), update() {} };
    upScene.car = new THREE.Group();
    upScene.carBase = new THREE.Vector3();
    upScene.weight = new THREE.Group();
    upScene.weightBase = new THREE.Vector3();
    upScene.cabinLight = new THREE.PointLight();
    upScene.cabinet = new THREE.Group();
    upScene.parts = [];
    upScene.landings = [];
    upScene.doors = [];
    upScene.ropes = [];
    upScene.buttonPickables = [];
    upScene.pickables = [];
    upScene.mallScene = mall;
    upScene.game = {
      active: true,
      player: { floor: 5, x: 0, z: 2.65, zone: 'lobby' },
      mallController: mc,
      mallControllerB: makeMallController(9, 'mall-b'),
    };
    upScene.applyVisibility = function (ctrlArg) {
      applyCalls++;
      return origApply.call(this, ctrlArg);
    };
    mall.update = (...args) => {
      mallUpdateCalls++;
      return origMallUpdate(...args);
    };
    upScene.lcdctx = document.createElement('canvas').getContext('2d');
    upScene.lcdtex = { needsUpdate: false };
    upScene.floorCtx = document.createElement('canvas').getContext('2d');
    upScene.floorTex = { needsUpdate: false };
    upScene.updateWeatherParticles = () => {};
    const hCtrl = new LiftController();

    upScene.applyVisibility(hCtrl);
    assert.equal(applyCalls, 1);
    assert.equal(mall.root.visible, false);
    upScene.lastInMainLobby = true;
    upScene.lastInMallWing = false;
    // Same bucket: update() must NOT redundantly re-run applyVisibility and MUST skip mallScene.update()
    upScene.update(hCtrl);
    assert.equal(applyCalls, 1, 'synced lastMallVisKey must avoid redundant applyVisibility on next update()');
    assert.equal(mallUpdateCalls, 0, 'mallScene.update must be skipped when all 4 mall roots are hidden');
    // Crossing z >= 8.3 into 1F Hotel Lobby must trigger applyVisibility and run mallScene.update()
    upScene.game.player.z = 15.0;
    upScene.update(hCtrl);
    assert.equal(applyCalls, 2);
    assert.equal(mall.root.visible, true);
    assert.equal(mall.exterior.visible, false);
    assert.equal(mallUpdateCalls, 1);
    // Crossing x <= -9.0 into pre-reveal vestibule must trigger applyVisibility
    upScene.game.player.x = -9.5;
    upScene.update(hCtrl);
    assert.equal(applyCalls, 3);
    assert.equal(mall.elevatorGroup.visible, true);
    mall.update = origMallUpdate;

    // rebuildOcclusionCache excludes elevatorGroup (no double raycast) and excludes isHitProxy
    ls.rebuildOcclusionCache();
    const elevMeshSet = new Set();
    mall.elevatorGroup.traverse((o) => {
      if (o.isMesh) elevMeshSet.add(o);
    });
    assert.equal(
      ls.cachedStaticOcclusionMeshes.some((m) => elevMeshSet.has(m)),
      false,
      'elevatorGroup must not be duplicated in cachedStaticOcclusionMeshes'
    );
    assert.equal(
      ls.cachedStaticOcclusionMeshes.some((m) => m.userData?.isHitProxy),
      false,
      'hit proxies must not be included in occlusion cache'
    );

    // Character hit proxy: exactly 1 Char_hitbox registered in pickables with right dimensions & occlusion behavior
    const charPickables = [];
    const standing = buildStylizedHuman({
      name: 'Test_Standing',
      pickableData: { action: 'npc', npcId: 'test-1' },
      pickables: charPickables,
    });
    assert.equal(charPickables.length, 1);
    const sHit = charPickables[0];
    assert.equal(sHit.name, 'Char_hitbox');
    assert.equal(sHit.material.visible, false);
    assert.equal(sHit.userData.isHitProxy, true);
    assert.equal(sHit.userData.ownerRoot, standing.root);
    assert.deepEqual(sHit.position.toArray(), [0, 0.88, 0]);
    assert.deepEqual(sHit.scale.toArray(), [0.52, 1.76, 0.38]);

    const seatedPickables = [];
    const seated = buildStylizedHuman({
      name: 'Test_Seated',
      seated: true,
      facingDir: 1,
      pickableData: { action: 'mallPerson', personId: 'seat-1' },
      pickables: seatedPickables,
    });
    assert.equal(seatedPickables.length, 1);
    assert.deepEqual(seatedPickables[0].position.toArray(), [0, 0.72, 0.14]);
    assert.deepEqual(seatedPickables[0].scale.toArray(), [0.54, 1.44, 0.58]);
    assert.equal(seatedPickables[0].userData.ownerRoot, seated.root);

    // LiftScene.getInteraction hits character proxy cleanly (not self-occluded), yet still blocked by an intervening wall
    const pickScene = Object.create(LiftScene.prototype);
    pickScene.scene = new THREE.Scene();
    pickScene.camera = new THREE.PerspectiveCamera(60, 1.5, 0.1, 100);
    pickScene.ray = new THREE.Raycaster();
    pickScene.pickables = charPickables;
    pickScene.ready = true;
    pickScene.npcView = { root: standing.root };
    pickScene.scene.add(standing.root);
    pickScene.rebuildOcclusionCache();

    pickScene.camera.position.set(0, 1.2, 2.0);
    pickScene.camera.lookAt(0, 1.2, 0);
    pickScene.scene.updateMatrixWorld(true);
    const directHit = pickScene.getInteraction({ x: 0, y: 0 }, 5);
    assert.equal(directHit, sHit, 'raycast directly at character should return Char_hitbox without self-occlusion');

    // Add an opaque wall in front of the character at z = 1.0
    const wallRoot = new THREE.Group();
    const wallMesh = new THREE.Mesh(new THREE.BoxGeometry(3, 3, 0.2), new THREE.MeshBasicMaterial());
    wallMesh.position.set(0, 1.2, 1.0);
    wallRoot.add(wallMesh);
    pickScene.scene.add(wallRoot);
    pickScene.hotelScene = { root: wallRoot };
    pickScene.rebuildOcclusionCache();
    pickScene.scene.updateMatrixWorld(true);
    const blockedHit = pickScene.getInteraction({ x: 0, y: 0 }, 5);
    assert.equal(blockedHit, null, 'solid wall in front of character must still block interaction');
  });
});

test('P0-7: M5F escalator west landing cannot penetrate IMAX acoustic wall at x=-39.6 while north foyer portal stays open', () => {
  const world = new HotelWorld();
  const escalators = new Escalators();
  const hotelCtrl = new LiftController();
  const mallCtrl = makeMallController(13);

  assert.equal(escalators.contains(-39.6, 20.9, 13), false);
  assert.equal(escalators.contains(-39.38, 20.9, 13), true);
  assert.equal(escalators.contains(-39.6, 20.9, 11), true);
  assert.equal(escalators.surfaceAt(-39.6, 20.9, (13 - 5) * PITCH), null);
  assert.notEqual(escalators.surfaceAt(-39.6, 20.9, (11 - 5) * PITCH), null);

  // Attempt to walk West through the IMAX acoustic wall from M5F escalator landing
  const player = new WalkingPlayer(null, world, escalators, null, null, mallCtrl);
  player.floor = 13;
  player.zone = 'escalator';
  player.escalatorY = (13 - 5) * PITCH;
  player.worldY = player.escalatorY;
  player.x = -38.0;
  player.z = 20.9;
  player.yaw = Math.PI / 2; // facing -x
  for (let i = 0; i < 40; i++) player.move(1, 0, 0.1, hotelCtrl, true, mallCtrl);
  assert.ok(player.x >= -39.38 - 1e-6, `M5F escalator must block west penetration into IMAX, got x=${player.x}`);

  // Walking North through M5F west-north foyer portal still works
  player.x = -38.2;
  player.z = 17.35;
  player.yaw = 0; // facing -z
  for (let i = 0; i < 15; i++) player.move(1, 0, 0.1, hotelCtrl, false, mallCtrl);
  assert.ok(player.z < 16.5, `M5F west-north foyer portal should stay open, got z=${player.z}`);
  assert.equal(player.zone, 'lobby');

  // Walking East from inside IMAX auditorium cannot penetrate acoustic wall into M5F escalator landing
  player.x = -40.5;
  player.z = 20.9;
  player.zone = 'lobby';
  player.yaw = -Math.PI / 2; // facing +x
  for (let i = 0; i < 40; i++) player.move(1, 0, 0.1, hotelCtrl, true, mallCtrl);
  assert.ok(player.x <= -39.82 + 1e-6, `IMAX interior must block east penetration through acoustic wall, got x=${player.x}`);
});

test('P0-8: pointer release over HUD or lost capture never sticks camera drag or stale canvas clicks', () => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;

  const makeTarget = () => {
    const map = new Map();
    const captureFlags = new Map();
    return {
      addEventListener(type, fn, opts) {
        if (!map.has(type)) map.set(type, []);
        map.get(type).push(fn);
        if (!captureFlags.has(type)) captureFlags.set(type, []);
        captureFlags.get(type).push(Boolean(typeof opts === 'boolean' ? opts : opts?.capture));
      },
      dispatch(type, evt) {
        for (const fn of map.get(type) ?? []) fn(evt);
      },
      hasCapture(type) {
        return (captureFlags.get(type) ?? []).some(Boolean);
      },
    };
  };

  const mockWindow = makeTarget();
  const mockCanvas = makeTarget();
  const captured = new Set();
  mockCanvas.focus = () => {};
  mockCanvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 });
  mockCanvas.setPointerCapture = (id) => captured.add(id);
  mockCanvas.hasPointerCapture = (id) => captured.has(id);
  mockCanvas.releasePointerCapture = (id) => captured.delete(id);

  const mockDocument = {
    ...makeTarget(),
    pointerLockElement: null,
    hidden: false,
    body: { classList: { add() {}, remove() {}, toggle() {}, contains: () => false } },
    getElementById: () => null,
    querySelectorAll: () => [],
  };

  globalThis.window = mockWindow;
  globalThis.document = mockDocument;

  try {
    const ctrl = new LiftController();
    const view = {
      canvas: mockCanvas,
      ready: true,
      camera: new THREE.PerspectiveCamera(),
      applyVisibility() {},
      getInteraction: () => null,
    };
    const gm = new GameMode(view, ctrl);
    gm.active = true;
    gm.updateHUD = () => {};
    gm.applyCamera = () => {};

    // Scenario A: Left pointerdown on canvas -> pointerup on window (HUD) clears pointerDownInfo
    const yaw0 = gm.player.yaw;
    mockCanvas.dispatch('pointerdown', { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 100, clientY: 100 });
    assert.ok(gm.pointerDownInfo);
    mockWindow.dispatch('pointerup', { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 102, clientY: 100 });
    assert.equal(gm.pointerDownInfo, null);
    assert.equal(gm.dragging, false);
    mockCanvas.dispatch('pointermove', {
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 0,
      clientX: 250,
      clientY: 100,
      movementX: 150,
      movementY: 0,
    });
    assert.equal(gm.player.yaw, yaw0, 'moving mouse after HUD pointerup must not drag camera');

    // Scenario B: Missed pointerup caught immediately by pointermove buttons === 0
    mockCanvas.dispatch('pointerdown', { button: 0, pointerId: 2, pointerType: 'mouse', clientX: 100, clientY: 100 });
    mockCanvas.dispatch('pointermove', {
      pointerId: 2,
      pointerType: 'mouse',
      buttons: 0,
      clientX: 220,
      clientY: 100,
      movementX: 120,
      movementY: 0,
    });
    assert.equal(gm.pointerDownInfo, null);
    assert.equal(gm.dragging, false);
    assert.equal(gm.player.yaw, yaw0, 'pointermove with buttons===0 must clear stuck drag without rotating camera');

    // Scenario C: Right drag + lostpointercapture clears drag & capture
    mockCanvas.dispatch('pointerdown', { button: 2, pointerId: 3, pointerType: 'mouse', clientX: 100, clientY: 100 });
    assert.equal(gm.dragging, true);
    assert.equal(captured.has(3), true);
    mockCanvas.dispatch('lostpointercapture', { pointerId: 3 });
    assert.equal(gm.dragging, false);
    assert.equal(gm.pointerDownInfo, null);
    assert.equal(captured.has(3), false);

    // Scenario D: clearInput releases active capture safely
    mockCanvas.dispatch('pointerdown', { button: 2, pointerId: 4, pointerType: 'mouse', clientX: 100, clientY: 100 });
    assert.equal(captured.has(4), true);
    gm.clearInput();
    assert.equal(captured.has(4), false);
    assert.equal(gm.dragging, false);
    assert.equal(gm.pointerDownInfo, null);

    // Scenario E: GameMode registers window pointerup/pointercancel in capture phase so HUD stopPropagation cannot stick drag
    assert.equal(mockWindow.hasCapture('pointerup'), true);
    assert.equal(mockWindow.hasCapture('pointercancel'), true);

    // Scenario F: LiftScene.bindPointerClick clears stale click state on window pointerup/pointercancel/blur
    const sceneCanvas = makeTarget();
    sceneCanvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 });
    const sceneWin = makeTarget();
    globalThis.window = sceneWin;
    const actions = [];
    const clickScene = Object.create(LiftScene.prototype);
    clickScene.ready = true;
    clickScene.game = { active: false };
    clickScene.getInteraction = () => ({ userData: { action: 'hall', floorIndex: 5, direction: 1 } });
    clickScene.onAction = (...args) => actions.push(args);
    clickScene.bindPointerClick(sceneCanvas);

    // Press on canvas, release on HUD (window only) -> later pointerup on canvas must NOT fire ghost click
    sceneCanvas.dispatch('pointerdown', { button: 0, pointerId: 10, pointerType: 'mouse', clientX: 50, clientY: 50 });
    sceneWin.dispatch('pointerup', { button: 0, pointerId: 10, pointerType: 'mouse', clientX: 200, clientY: 50 });
    sceneCanvas.dispatch('pointerup', { button: 0, pointerId: 10, pointerType: 'mouse', clientX: 50, clientY: 50 });
    assert.equal(actions.length, 0, 'HUD pointerup must clear LiftScene down state');

    // Press on canvas, window blur -> later pointerup on canvas must NOT fire ghost click
    sceneCanvas.dispatch('pointerdown', { button: 0, pointerId: 11, pointerType: 'mouse', clientX: 50, clientY: 50 });
    sceneWin.dispatch('blur', {});
    sceneCanvas.dispatch('pointerup', { button: 0, pointerId: 11, pointerType: 'mouse', clientX: 50, clientY: 50 });
    assert.equal(actions.length, 0, 'window blur must clear LiftScene down state');

    // Legitimate click directly on canvas still invokes onAction
    sceneCanvas.dispatch('pointerdown', { button: 0, pointerId: 12, pointerType: 'mouse', clientX: 50, clientY: 50 });
    sceneCanvas.dispatch('pointerup', { button: 0, pointerId: 12, pointerType: 'mouse', clientX: 51, clientY: 50 });
    assert.equal(actions.length, 1);
    assert.equal(actions[0][0], 'hall');
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
});

test('P0-9: closed 5F/6F rooms 501/601 block vestibule penetration and inspectOtherRoom exits safely from z>3.42 threshold', () => {
  const world = new HotelWorld();
  const ctrl = new LiftController();

  // Closed 501 (5F, floor 9) & 601 (6F, floor 10) cannot be entered from vestibule at x=-2.28..x=-2.35
  for (const f of [9, 10]) {
    assert.equal(world.canOccupy(f, -2.3, 4.5), false, `closed room on floor ${f} must block x=-2.3, z=4.5`);
    assert.equal(world.canOccupy(f, -2.3, 6.0), false, `closed room on floor ${f} must block x=-2.3, z=6.0`);
    // West Wing Executive Lounge & its doorway stay walkable
    assert.equal(world.canOccupy(f, -4.0, 5.0), true, `West Wing Lounge on floor ${f} must stay walkable`);
    assert.equal(world.canOccupy(f, -2.5, 2.35), true, `West Wing Lounge doorway on floor ${f} must stay walkable`);

    // Walking South from vestibule along x=-2.28 stops at corridor edge z <= 3.42
    const p = new WalkingPlayer(null, world);
    p.floor = f;
    p.zone = 'lobby';
    p.x = -2.28;
    p.z = 2.65;
    p.yaw = Math.PI; // facing +z
    for (let i = 0; i < 25; i++) p.move(1, 0, 0.08, ctrl);
    assert.ok(p.z <= 3.42 + 1e-6, `player on floor ${f} must not penetrate closed suite wall, got z=${p.z}`);
  }

  // inspectOtherRoom when standing in threshold (3.42 < z <= 4.2) moves player to corridor before closing door
  const makeStubGame = () => {
    const gm = Object.create(GameMode.prototype);
    gm.active = true;
    gm.world = world;
    gm.stay = new HotelStay();
    gm.view = { gameRoom: null };
    gm.captureCameraPose = () => null;
    gm.commitCameraLerp = () => {};
    gm.applyCamera = () => {};
    gm.message = () => {};
    gm.updateHUD = () => {};
    return gm;
  };

  for (const [room, floorIndex, startX, startZ, expectedCorridorX, expectedCorridorZ] of [
    ['501', 9, -1.38, 3.85, -1.38, 2.85],
    ['502', 9, 1.38, 3.7, 1.38, 2.85],
    ['901', 13, 0, 3.8, 0, 2.65],
  ]) {
    const gm = makeStubGame();
    world.setRoomOpen(room, true);
    gm.player = new WalkingPlayer(null, world);
    gm.player.floor = floorIndex;
    gm.player.zone = 'lobby';
    gm.player.x = startX;
    gm.player.z = startZ;

    gm.inspectOtherRoom({ room, floorIndex });
    assert.equal(world.isRoomOpen(room), false, `room ${room} should close`);
    assert.equal(gm.player.x, expectedCorridorX);
    assert.equal(gm.player.z, expectedCorridorZ);
    assert.equal(
      gm.player.canOccupy(gm.player.x, gm.player.z, ctrl),
      true,
      `player must be in valid corridor space after closing ${room}`
    );
  }

  // Standing in West Executive Lounge (x <= -2.68, z <= 7.55) does NOT get teleported when closing 501
  const gmLounge = makeStubGame();
  world.setRoomOpen('501', true);
  gmLounge.player = new WalkingPlayer(null, world);
  gmLounge.player.floor = 9;
  gmLounge.player.zone = 'lobby';
  gmLounge.player.x = -4.0;
  gmLounge.player.z = 5.0;
  gmLounge.inspectOtherRoom({ room: '501', floorIndex: 9 });
  assert.equal(world.isRoomOpen('501'), false);
  assert.equal(gmLounge.player.x, -4.0);
  assert.equal(gmLounge.player.z, 5.0);
});

test('P0-10: 10F exterior stone spandrel stays below 10F rooftop infinity pool deck and water', () => {
  withMockCanvas(() => {
    const scene = new THREE.Scene();
    const hs = new HotelScene(scene, new HotelWorld(), []);
    hs.exterior.updateMatrixWorld(true);

    const spandrels10F = [];
    hs.exterior.traverse((o) => {
      if (o.isMesh && o.name.startsWith('Guest_floor_spandrel_')) {
        const box = new THREE.Box3().setFromObject(o);
        if (box.min.y > 30.0) spandrels10F.push(box);
      }
    });
    assert.ok(spandrels10F.length > 0, 'expected 10F Guest_floor_spandrel segments');
    for (const box of spandrels10F) {
      assert.ok(box.max.y <= 31.30 + 1e-4, `10F spandrel max.y=${box.max.y} must stay <= 31.30 (below pool deck 31.50)`);
      assert.ok(Math.abs(box.min.y - 30.78) < 1e-3, `10F spandrel min.y=${box.min.y} expected ~30.78`);
    }

    // Vertical raycast over the infinity pool center (0, 18.85) must not hit stone above y = 31.35
    const hits = new THREE.Raycaster(new THREE.Vector3(0, 32.5, 18.85), new THREE.Vector3(0, -1, 0), 0, 5).intersectObjects(
      hs.exterior.children,
      true
    );
    assert.ok(hits.length > 0);
    assert.ok(
      hits[0].point.y <= 31.30 + 1e-3,
      `10F exterior spandrel must not bury infinity pool water (y=31.55..31.73), hit y=${hits[0].point.y}`
    );
  });
});
