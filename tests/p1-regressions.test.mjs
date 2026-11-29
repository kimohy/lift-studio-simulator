import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { MALL_MAX_FLOOR, MALL_VALID_FLOORS } from '../src/building.js';
import { LiftController, PITCH } from '../src/controller.js';
import { computeElevatorAudioGain } from '../src/elevator-audio.js';
import { AutomaticDoorSystem } from '../src/automatic-doors.js';
import { Escalators } from '../src/escalator.js';
import { decorateFloor } from '../src/floor-interiors.js';
import { GameMode } from '../src/game-mode.js';
import { HotelNPCSystem } from '../src/hotel-npcs.js';
import { HotelScene } from '../src/hotel-scene.js';
import { HotelStay } from '../src/hotel-stay.js';
import { HotelWorld, MALL_LIFT_2_X, MALL_LIFT_X, MALL_LIFT_Z } from '../src/hotel-world.js';
import { MallScene } from '../src/mall-scene.js';
import { WalkingPlayer } from '../src/player.js';
import { batchStaticMeshes } from '../src/render-optimization.js';
import { RooftopPool } from '../src/rooftop-pool.js';
import { RooftopPoolView } from '../src/rooftop-pool-view.js';
import { LiftScene } from '../src/scene.js';
import { ServiceRobot } from '../src/service-robot.js';
import { ServiceRobotView } from '../src/service-robot-view.js';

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

test('P1-1: hotel & mall cabin fronts do not overlap doorway obstacle sensors', () => {
  const hotelCtrl = new LiftController();
  const mallCtrlA = makeMallController(5, 'mall');
  const mallCtrlB = makeMallController(5, 'mall-b');
  const p = new WalkingPlayer(null, new HotelWorld(), null, null, null, mallCtrlA, mallCtrlB);

  p.x = 0;
  p.z = 0.66;
  p.zone = 'cabin';
  assert.equal(p.inDoorway(), false);
  assert.equal(p.blocksDoor(hotelCtrl), false);

  p.z = 0.72;
  assert.equal(p.inDoorway(), true);

  p.zone = 'mallCabin';
  p.x = MALL_LIFT_X;
  p.z = MALL_LIFT_Z + 0.85;
  assert.equal(p.inMallDoorway('A'), false);
  assert.equal(p.blocksMallDoor(mallCtrlA, 'A'), false);

  p.x = MALL_LIFT_2_X;
  p.z = MALL_LIFT_Z + 0.85;
  assert.equal(p.inMallDoorway('B'), false);
  assert.equal(p.blocksMallDoor(mallCtrlB, 'B'), false);

  p.z = MALL_LIFT_Z + 0.95;
  assert.equal(p.inMallDoorway('B'), true);
});

test('P1-2: computeElevatorAudioGain supports Mall Car A and B spatial audio and inside-cabin playback', () => {
  const hotelCtrl = new LiftController({ startFloor: 5 });
  const mallA = makeMallController(5, 'mall');
  const mallB = makeMallController(9, 'mall-b');
  const player = new WalkingPlayer(null, new HotelWorld(), null, null, null, mallA, mallB);

  // Inside Mall Cabin A or B
  player.zone = 'mallCabin';
  player.x = MALL_LIFT_X;
  player.z = MALL_LIFT_Z;
  assert.equal(
    computeElevatorAudioGain({ gameActive: true, player, mallController: mallA, mallControllerB: mallB }, hotelCtrl),
    1
  );

  // Near Mall Car A on M1F landing
  player.zone = 'lobby';
  player.floor = 5;
  player.x = MALL_LIFT_X;
  player.z = MALL_LIFT_Z + 2.0;
  const nearAGain = computeElevatorAudioGain(
    { gameActive: true, player, mallController: mallA, mallControllerB: mallB },
    hotelCtrl
  );
  assert.ok(nearAGain > 0.9, `expected near-full gain near Mall Car A, got ${nearAGain}`);

  // Near Mall Car B on M3F (floor 9), while hotel car is at 1F (floor 5)
  player.floor = 9;
  player.x = MALL_LIFT_2_X;
  player.z = MALL_LIFT_Z + 5.0;
  const nearBGain = computeElevatorAudioGain(
    { gameActive: true, player, mallController: mallA, mallControllerB: mallB },
    hotelCtrl
  );
  assert.ok(nearBGain > 0.1 && nearBGain < 1.0, `expected attenuated gain near Car B, got ${nearBGain}`);

  // Backwards-compatible 2-arg call without mall controllers still returns 0 in Mall wing
  assert.equal(computeElevatorAudioGain({ gameActive: true, player }, hotelCtrl), 0);
});

test('P1-4 & P1-5: automaticDoors batching preserves per-floor visibility and occlusion cache includes hotel exterior', () => {
  withMockCanvas(() => {
    const scene = new THREE.Scene();
    const pickables = [];
    const doors = new AutomaticDoorSystem(scene, null, pickables);
    for (const d of doors.doors) batchStaticMeshes(d.group);

    doors.applyVisibility(5, null, true);
    assert.equal(doors.root.visible, true);
    assert.equal(doors.doors.find((d) => d.floorIndex === 5).group.visible, true);
    assert.equal(doors.doors.find((d) => d.floorIndex === 14).group.visible, false);

    // Hidden in controller/shaft views
    doors.applyVisibility(5, null, false);
    assert.equal(doors.root.visible, false);
    assert.equal(doors.doors.every((d) => !d.group.visible), true);

    const ls = Object.create(LiftScene.prototype);
    ls.scene = scene;
    ls.hotelScene = new HotelScene(scene, new HotelWorld(), []);
    ls.hotelScene.exterior.visible = true;
    ls.rebuildOcclusionCache();
    const extMesh = ls.hotelScene.exterior.children.find((c) => c.isMesh);
    assert.ok(extMesh);
    assert.equal(ls.cachedStaticOcclusionMeshes.includes(extMesh), true);
  });
});

test('P1-7: HotelStay queues quest completions across checkIn/cafe/milestones without swallowing them', () => {
  const stay = new HotelStay();
  stay.checkIn('reception-a', '301');
  stay.completeMilestone('room301');
  const q1 = stay.consumeQuestNotifications();
  assert.ok(q1.some((q) => q.id === 'quest-checkin'));
  assert.equal(stay.consumeQuestNotifications().length, 0);

  stay.orderCafe();
  stay.sitAtCafe(null);
  const q2 = stay.consumeQuestNotifications();
  assert.ok(q2.some((q) => q.id === 'quest-gourmet'));
});

test('P1-8 & P1-10 & P1-12: spiral slide lands safely on M1F pad, minimap FOV/plaza fixed, and reset clears all state', () => {
  const world = new HotelWorld();
  const escalators = new Escalators();
  const stay = new HotelStay();
  const player = new WalkingPlayer(null, world, escalators);
  player.floor = 13;
  stay.interactMall('mallSpiralSlide', { floorIndex: 13 }, player);
  assert.equal(player.floor, 5);
  assert.equal(player.x, -35.2);
  assert.equal(player.z, 14.9);
  assert.equal(escalators.contains(player.x, player.z, 5), false);
  assert.equal(world.canOccupy(5, player.x, player.z), true);

  // Minimap: outdoor plaza stays inMall and FOV uses -sin(yaw)
  const gm = Object.create(GameMode.prototype);
  gm.player = new WalkingPlayer(null, world);
  gm.player.floor = 5;
  gm.player.x = -32.0;
  gm.player.z = 41.0; // Mall outdoor plaza
  gm.player.yaw = Math.PI / 2; // facing -X (West)
  gm.controller = new LiftController();
  gm.mallController = makeMallController(5);
  gm.mallControllerB = makeMallController(5, 'mall-b');
  gm.npcs = { npcs: [] };
  gm.robot = null;
  gm.view = { mallScene: { mallPeople: [] } };

  let captionText = '';
  let arcArgs = null;
  const prevDoc = globalThis.document;
  globalThis.document = {
    getElementById: (id) => {
      if (id === 'minimap-caption') {
        return {
          set textContent(v) {
            captionText = v;
          },
        };
      }
      if (id === 'game-minimap') {
        return {
          width: 144,
          height: 144,
          getContext: () => ({
            clearRect() {},
            fillRect() {},
            strokeRect() {},
            beginPath() {},
            moveTo() {},
            closePath() {},
            fill() {},
            stroke() {},
            arc(x, y, r, a0, a1) {
              if (r === 16) arcArgs = { x, y, mid: (a0 + a1) / 2 };
            },
          }),
        };
      }
      return null;
    },
  };
  try {
    gm.renderMinimap();
  } finally {
    globalThis.document = prevDoc;
  }
  assert.ok(captionText.includes('로비') || captionText.includes('M1F') || captionText.includes('아트리움'), captionText);
  assert.ok(arcArgs);
  // Facing West (-X) -> screenAngle should point left (Math.PI / -Math.PI)
  assert.ok(Math.abs(Math.abs(arcArgs.mid) - Math.PI) < 0.05, `expected West (-X) cone angle ~±PI, got ${arcArgs.mid}`);
  assert.ok(arcArgs.y <= 138 && arcArgs.y >= 6, `plaza marker must stay inside minimap bounds, got y=${arcArgs.y}`);

  // GameMode.reset clears openRooms, cinemaGateOpen, escalators.stopped, slideRide, stay, and calls updateCameraFOV
  let fovUpdates = 0;
  let mallResetCalls = 0;
  gm.stay = stay;
  gm.stay.keycard = { room: '301', floor: '3', hotel: 'GRAND HOTEL' };
  gm.room = { reset() {} };
  gm.pool = { reset() {} };
  gm.stairs = { reset() {} };
  gm.escalators = escalators;
  gm.escalators.stopped = true;
  gm.world = world;
  gm.world.setRoomOpen('501', true);
  gm.world.cinemaGateOpen = true;
  gm.npcs = { reset() {} };
  gm.robot = { reset() {} };
  gm.keys = new Set();
  gm.virtualKeys = new Set();
  gm._touchPointerSets = [new Set([99])];
  gm.slideRide = { t: 0.5, duration: 2.1, startY: 28 };
  gm.telescopeZoom = true;
  gm.active = false;
  gm.view = {
    canvas: {},
    camera: { fov: 22, updateProjectionMatrix() {} },
    updateCameraFOV() {
      fovUpdates++;
      this.camera.fov = 58;
    },
    mallScene: {
      reset() {
        mallResetCalls++;
      },
    },
    hotelScene: { resetTimers() {} },
    rooftopPoolView: { resetTimers() {} },
  };
  gm.reset();
  assert.equal(gm.slideRide, null);
  assert.equal(gm.escalators.stopped, false);
  assert.equal(gm.world.isRoomOpen('501'), false);
  assert.equal(gm.world.cinemaGateOpen, false);
  assert.equal(gm.stay.keycard, null);
  assert.equal(gm._touchPointerSets[0].size, 0);
  assert.equal(gm.telescopeZoom, false);
  assert.equal(fovUpdates, 1);
  assert.equal(gm.view.camera.fov, 58);
  assert.equal(mallResetCalls, 1);
});

test('P1-13 & P1-14 & P1-15 & P1-16: robot food non-respawn, closed-door exit safety, 10F NPC pool routing, & robot face orientation', () => {
  // ServiceRobot: delivered food is NOT re-delivered when player eats it
  const stay = new HotelStay();
  const room = {
    foodItem: null,
    deliverFood(item) {
      this.foodItem = item;
    },
  };
  const robot = new ServiceRobot(room);
  const ctrl = new LiftController({ startFloor: 5 });
  robot.orderRoomService();
  const ordered = robot.orderItem;
  robot.orderState = 'arrived_at_room';
  robot.floor = 7;
  robot.zone = 'lobby';
  robot.x = -0.95;
  robot.z = 2.85;
  room.deliverFood(ordered);
  robot.foodDelivered = true;
  robot.carryingOrder = false;
  // Player eats the food
  room.foodItem = null;
  robot.update(1 / 60, ctrl);
  assert.equal(room.foodItem, null, 'consumed meal must NOT respawn on desk');
  assert.equal(robot.orderState, 'going_to_lift_down');

  // Robot does not walk through closed moving doors in exiting_at_room_floor
  robot.orderState = 'exiting_at_room_floor';
  robot.z = 0.2;
  ctrl.floor = 7;
  ctrl.position = 7 * PITCH;
  ctrl.state = 'idle';
  ctrl.door = 0; // door closed!
  robot.update(0.1, ctrl);
  assert.equal(robot.orderState, 'riding_up', 'robot must abort exit and reopen door when doors are closed');
  assert.ok(ctrl.state === 'opening' || ctrl.door > 0);

  // NPC does not walk through closed doors & does not stay trapped at target floor
  const world = new HotelWorld();
  const npcs = new HotelNPCSystem(world);
  const npc = npcs.npcs[0];
  npc.state = 'exiting';
  npc.targetFloor = 8;
  npc.z = 0.2;
  ctrl.floor = 8;
  ctrl.position = 8 * PITCH;
  ctrl.state = 'idle';
  ctrl.door = 0;
  npcs.update(0.1, ctrl, null);
  assert.equal(npc.state, 'riding');
  assert.ok(ctrl.state === 'opening' || ctrl.door > 0);

  // NPC 10F rooftop routing avoids infinity pool basin [-6.1, 6.1] x [14.6, 23.1]
  npc.floor = 14;
  npc.x = 0.0;
  npc.z = 13.8;
  const wps = [];
  npcs.appendPerimeterRoute(wps, 0.0, 13.8, 0.0, 23.8);
  assert.ok(wps.length >= 2);
  let prevX = 0.0;
  let prevZ = 13.8;
  for (const pt of [...wps, { x: 0.0, z: 23.8 }]) {
    assert.equal(
      npcs.segmentHitsRect(prevX, prevZ, pt.x, pt.z, -6.1, 6.1, 14.6, 23.1),
      false,
      `10F NPC segment (${prevX},${prevZ})->(${pt.x},${pt.z}) must not cross pool water`
    );
    prevX = pt.x;
    prevZ = pt.z;
  }

  // ServiceRobotView faceScreen faces -Z
  withMockCanvas(() => {
    const rView = new ServiceRobotView(new THREE.Scene(), robot, []);
    assert.equal(rView.faceScreen.rotation.y, Math.PI);
  });
});

test('P1-17..P1-22 & P1-25: Jacuzzi visibility, teamLab walkthrough, M2F Z-fighting, cloned LEDs/water, piano, and shared textures', () => {
  withMockCanvas(() => {
    const pool = new RooftopPool();
    const pView = new RooftopPoolView(new THREE.Scene(), pool, []);
    const rim = pView.root.getObjectByName('Jacuzzi_inner_rim');
    const rimBox = new THREE.Box3().setFromObject(rim);
    const waterBox = new THREE.Box3().setFromObject(pView.jacuzziWater);
    assert.ok(waterBox.max.y > rimBox.max.y, 'Jacuzzi water must sit visibly above inner rim');

    const player = new WalkingPlayer(null, new HotelWorld(), null, null, pool);
    player.floor = 14;
    player.x = 6.5;
    player.z = 17.5;
    pool.toggleJacuzzi(player);
    const hyerin = pView.root.getObjectByName('Swimmer_hyerin');
    assert.ok(Math.hypot(player.x - hyerin.position.x, player.z - hyerin.position.z) > 1.0);

    const world = new HotelWorld();
    const mall = new MallScene(new THREE.Scene(), world, []);

    // P1-18: teamLab room is an open Group with floor/walls, not one solid opaque cube
    const tl = mall.root.getObjectByName('Mall_teamlab_room');
    assert.ok(tl && !tl.isMesh && tl.children.length >= 6);

    // P1-19: M1F ceiling stays strictly below M2F gallery floor bottom (y=6.80)
    const ceilS = mall.root.getObjectByName('Mall_M1F_ceil_S');
    const ceilBox = new THREE.Box3().setFromObject(ceilS);
    assert.ok(ceilBox.max.y < 6.8, `M1F ceiling max.y=${ceilBox.max.y} must be < 6.80`);

    // Counterweight clears rear car glass
    const cw = mall.elevatorGroup.getObjectByName('Mall_counterweight');
    assert.ok(cw.position.z <= MALL_LIFT_Z - 0.99);

    // P1-20: fountain jets & waterfall sheets use cloned materials
    for (const jet of mall.fountainJets) assert.notEqual(jet.material, mall.m.cyanLed);
    for (const sheet of mall.waterfallSheets) assert.notEqual(sheet.material, mall.m.water);

    // P1-21: auditorium sign faces -Z into lobby
    const audSign = mall.root.getObjectByName('Cinema_auditorium_sign');
    assert.equal(audSign.rotation.y, Math.PI);

    // P1-22: Mall_grand_piano must not register phantom obstacle near hotel shaft (0, 0)
    assert.equal(
      world.obstacles.some((o) => o.floor === 5 && o.minX <= 0 && o.maxX >= 0 && o.minZ <= 0 && o.maxZ >= 0),
      false
    );
    assert.equal(world.canOccupy(5, 0, 3.6), true);
    assert.equal(world.canOccupy(5, -31.0, 28.5), false);

    // P1-25: button texture cache & 1 shared landing display texture per car
    assert.ok(mall._copButtonTexCache.size <= 25);
    assert.equal(mall.mallCarUnits[0].landingDisplays[5], mall.mallCarUnits[0].landingDisplays[13]);
    assert.notEqual(mall.mallCarUnits[0].landingDisplays[5], mall.mallCarUnits[1].landingDisplays[5]);
  });
});

test('P1-23 & P1-24: suite furniture layout/colliders preserve seat walkability, 901 plaque exposed, and B5-B1 valet wall matches', () => {
  withMockCanvas(() => {
    const world = new HotelWorld();
    const pickables = [];

    for (let f = 6; f <= 13; f++) {
      const g = new THREE.Group();
      decorateFloor(g, f, { expanded: false, pickables, world });
    }

    // 901 door plaque sits in front of gold door trim (z=-0.032)
    const g9 = new THREE.Group();
    decorateFloor(g9, 13, { expanded: false, pickables: [], world: null });
    const trim901 = g9.getObjectByName('Door_trim_901_L');
    const sign901 = g9.getObjectByName('Room_number_901');
    assert.ok(sign901.position.z < -trim901.scale.z / 2);

    // Verify every suite/lounge interactive seat passes world.canOccupy()
    for (const p of pickables) {
      if (['suiteAmenity', 'hotelLounge'].includes(p.userData?.action) && Number.isFinite(p.userData.seatX)) {
        const f = p.userData.floorIndex;
        if (p.userData.room) world.setRoomOpen(p.userData.room, true);
        assert.equal(
          world.canOccupy(f, p.userData.seatX, p.userData.seatZ),
          true,
          `seat for ${p.userData.action} room=${p.userData.room} on floor=${f} (${p.userData.seatX}, ${p.userData.seatZ}) must be walkable`
        );
      }
    }

    // B5-B1 Valet lounge west wall stops at -10.65, while 1F Gallery stays open to -11.4
    assert.equal(world.canOccupy(4, -10.9, 5.0), false);
    assert.equal(world.canOccupy(4, -10.5, 5.0), true);
    assert.equal(world.canOccupy(5, -11.0, 5.0), true);
  });
});
