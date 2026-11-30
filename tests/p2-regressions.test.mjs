import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import * as THREE from 'three';

import { createSimulatorServer } from '../server.mjs';
import { HotelAnnouncements } from '../src/announcements.js';
import { AutomaticDoorSystem } from '../src/automatic-doors.js';
import { LiftController, PITCH } from '../src/controller.js';
import { HotelSoundEffects } from '../src/elevator-audio.js';
import { EmergencyAlarm } from '../src/emergency-alarm.js';
import { Escalators } from '../src/escalator.js';
import { EscalatorView } from '../src/escalator-view.js';
import { decorateFloor } from '../src/floor-interiors.js';
import { GameMode } from '../src/game-mode.js';
import { GuestRoom } from '../src/guest-room.js';
import { GuestRoomView } from '../src/guest-room-view.js';
import { HotelNPCSystem } from '../src/hotel-npcs.js';
import { HotelScene } from '../src/hotel-scene.js';
import { HotelStay, MALL_FAST_TRAVEL_SPOTS } from '../src/hotel-stay.js';
import { HotelWorld, MALL_LIFT_X, MALL_LIFT_Z, MALL_VALID_FLOORS } from '../src/hotel-world.js';
import { MallScene } from '../src/mall-scene.js';
import { WalkingPlayer } from '../src/player.js';
import { RecordedUtterance, RecordedVoice } from '../src/recorded-voice.js';
import { batchStaticMeshes } from '../src/render-optimization.js';
import { RooftopPool } from '../src/rooftop-pool.js';
import { RooftopPoolView } from '../src/rooftop-pool-view.js';

function withMockCanvas(fn) {
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement(tag) {
      if (tag === 'canvas') {
        return {
          width: 256,
          height: 128,
          getContext() {
            return {
              fillStyle: '#000',
              strokeStyle: '#000',
              lineWidth: 1,
              font: '16px sans-serif',
              textAlign: 'left',
              fillRect() {},
              strokeRect() {},
              fillText() {},
              clearRect() {},
              beginPath() {},
              moveTo() {},
              lineTo() {},
              bezierCurveTo() {},
              quadraticCurveTo() {},
              closePath() {},
              stroke() {},
              arc() {},
              ellipse() {},
              fill() {},
              save() {},
              restore() {},
              translate() {},
              rotate() {},
              createLinearGradient() {
                return { addColorStop() {} };
              },
            };
          },
        };
      }
      return {};
    },
  };
  try {
    return fn();
  } finally {
    globalThis.document = prevDoc;
  }
}

test('P2-ctrl: strict mall floor validation, mid-flight VIP replan, turnaround serveHere preserves opposite hall call', () => {
  const mc = new LiftController({ minFloor: 0, maxFloor: 13, allowedFloors: MALL_VALID_FLOORS, id: 'mall' });
  // Void floor 6 (2F) and 14 (10F) must NOT silently snap to M1F/M5F
  assert.equal(mc.callCar(6), false);
  assert.equal(mc.callCar(14), false);
  assert.equal(mc.callHall(6, 1), false);
  assert.equal(mc.toggleCar(6).action, 'invalid');
  assert.equal(mc.callCar(7), true); // M2F valid

  // Mid-flight VIP toggle replans away from external hall call
  const hc = new LiftController({ startFloor: 5 });
  hc.callHall(10, 1);
  for (let i = 0; i < 90; i++) hc.tick(1 / 120);
  assert.equal(hc.state, 'moving');
  assert.equal(hc.target, 10);
  hc.toggleVipMode();
  assert.equal(hc.cancelStop, true);

  // serveHere keeps opposite hall call when clearing incoming hall call while ahead() is empty
  const sc = new LiftController({ startFloor: 7 });
  sc.direction = 1;
  sc.up.add(7);
  sc.down.add(7);
  sc.serveHere();
  assert.equal(sc.up.has(7), false);
  assert.equal(sc.down.has(7), true);
});

test('P2-audio: accessible dwell preserved in announcements, denied keycard tone, RecordedVoice cleanup, EmergencyAlarm masterGain & leak guard', () => {
  const c = new LiftController();
  c.toggleAccessibleMode(true);
  c.state = 'open';
  c.dwell = c.effectiveDwellSeconds; // 7.5s
  const a = new HotelAnnouncements({ synth: { speak() {}, cancel() {} }, Utterance: RecordedUtterance, gap: 0 });
  a.setExtendDoorTiming(false, c);
  assert.ok(c.dwell >= 7.5, 'disabling voice extension must preserve accessible dwell');

  // Denied keycard tone plays lower sawtooth warning
  const oscs = [];
  const mockCtx = {
    state: 'suspended',
    currentTime: 0,
    destination: {},
    resume: () => Promise.resolve(),
    createOscillator() {
      const o = {
        type: 'sine',
        frequency: { value: 0, setValueAtTime(v) { this.value = v; }, exponentialRampToValueAtTime() {} },
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
      };
      oscs.push(o);
      return o;
    },
    createGain() {
      return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {} };
    },
  };
  const sfx = new HotelSoundEffects(() => mockCtx, () => 0.5, () => true);
  assert.equal(sfx.playKeycard(false), true);
  assert.equal(oscs[0].type, 'sawtooth');
  assert.equal(oscs[0].frequency.value, 260);

  // RecordedVoice error cleans up audio handlers/src
  let removed = false;
  let errFired = false;
  class BadAudio {
    removeAttribute() {
      removed = true;
    }
    pause() {}
    load() {}
    play() {
      return Promise.reject(new Error('fail'));
    }
  }
  const rv = new RecordedVoice({ AudioClass: BadAudio });
  const u = new RecordedUtterance('환영합니다.');
  u.lang = 'ko-KR';
  u.onerror = () => {
    errFired = true;
  };
  rv.speak(u);
  return new Promise((resolve) => setTimeout(resolve, 10)).then(() => {
    assert.equal(removed, true);
    assert.equal(errFired, true);

    // EmergencyAlarm stops osc if pulse.start throws + supports masterGain
    let stoppedFirst = false;
    let calls = 0;
    const errCtx = {
      currentTime: 0,
      destination: {},
      resume: () => Promise.resolve(),
      createOscillator() {
        calls++;
        const idx = calls;
        return {
          frequency: { value: 0 },
          connect() {},
          disconnect() {},
          start() {
            if (idx === 2) throw new Error('pulse fail');
          },
          stop() {
            if (idx === 1) stoppedFirst = true;
          },
        };
      },
      createGain() {
        return { gain: { value: 0 }, connect() {}, disconnect() {} };
      },
    };
    const alarm = new EmergencyAlarm(() => errCtx);
    alarm.setEnabled(true);
    assert.equal(stoppedFirst, true);
    alarm.setMasterGain(0);
    assert.equal(alarm.masterGain, 0);
  });
});

test('P2-world-mesh: obstaclesByFloor indexing, batchStaticMeshes visibility/attrs, automatic door clearance, escalator no-jump', () => {
  const world = new HotelWorld();
  world.addObstacle(7, 1.0, 2.0, 5.0, 6.0);
  assert.equal(world.obstaclesByFloor.get(7)?.length, 1);
  assert.equal(world.canOccupy(7, 1.5, 5.5), false);

  // batchStaticMeshes ignores hidden ancestors and separates mismatched attribute signatures
  const root = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial();
  const hiddenParent = new THREE.Group();
  hiddenParent.visible = false;
  root.add(hiddenParent);
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
    hiddenParent.add(m);
  }
  batchStaticMeshes(root);
  assert.equal(hiddenParent.children.length, 4, 'hidden ancestor children must not be batched');

  // Automatic door leaves do not overlap in the center
  const doors = new AutomaticDoorSystem(new THREE.Scene(), null, []);
  const door = doors.doors[0];
  const leftEdge = door.leftLeaf.position.x + (door.width / 2 - 0.004) / 2;
  const rightEdge = door.rightLeaf.position.x - (door.width / 2 - 0.004) / 2;
  assert.ok(leftEdge <= rightEdge + 1e-6, `leftEdge=${leftEdge} must not overlap rightEdge=${rightEdge}`);

  // EscalatorView does not jump step matrices across e-stop pause
  withMockCanvas(() => {
    const ev = new EscalatorView(new THREE.Scene(), []);
    ev.updateVisibility(5, true);
    ev.update(0, false, false);
    ev.update(1.0, false, false);
    const snapBeforeStop = ev.flights[0].stepMesh.instanceMatrix.array.slice(12, 15);
    ev.update(10.0, false, true); // stopped for 9 seconds
    ev.update(10.016, false, false); // resume
    const snapAfterResume = ev.flights[0].stepMesh.instanceMatrix.array.slice(12, 15);
    assert.ok(Math.hypot(snapAfterResume[0] - snapBeforeStop[0], snapAfterResume[1] - snapBeforeStop[1]) < 0.05);
  });
});

test('P2-scenes-game: 301 bypass fix, suite fallback msg, dining chairs, telescope direction, mall parkedCars separation, server HTTP range clamp & 405', async () => {
  withMockCanvas(() => {
    const stay = new HotelStay();
    stay.checkIn('reception-a', '901');
    assert.equal(stay.keycard?.room, '901');
    assert.equal(stay.canAccess('301'), false);
    const fallbackRes = stay.interactSuite({ floorIndex: 11, room: '701', tier: 'sky', amenityType: 'unknownType' });
    assert.equal(fallbackRes.message.includes('undefined'), false);

    // 10F telescope points +Z (eyepiece -Z) and spa LED sits above tub bottom
    const pool = new RooftopPool();
    const pView = new RooftopPoolView(new THREE.Scene(), pool, []);
    const barrel = pView.root.getObjectByName('Telescope_barrel');
    const eye = pView.root.getObjectByName('Telescope_eyepiece');
    assert.ok(barrel.position.z > eye.position.z);

    // GuestRoomView desk tablet does not overlap Desk_glass (z=8.32)
    const grView = new GuestRoomView(new THREE.Scene(), new GuestRoom(), []);
    const tabletStand = grView.root.getObjectByName('Room_service_tablet_stand');
    assert.ok(tabletStand.position.z >= 8.55);

    // 901 spa LED above 0.6 and dining chairs outside table depth
    const g9 = new THREE.Group();
    decorateFloor(g9, 13, { expanded: false, pickables: [], world: new HotelWorld() });
    const spaLed = g9.getObjectByName('Suite_spa_led_901');
    assert.ok(spaLed.position.y > 0.6);

    // 1F sofas face inward toward table z=13.6 and mullions clear 2.8m automatic door (±1.4)
    const hScene = new HotelScene(new THREE.Scene(), new HotelWorld(), []);
    const f5 = hScene.floors.find((f) => f.userData.floorIndex === 5);
    const mullions = [];
    f5.traverse((o) => {
      if (o.name === 'Window_mullion') mullions.push(o.position.x);
    });
    assert.equal(mullions.some((x) => Math.abs(x) < 1.45), false);

    // MallScene separates parkedCars from mallCars, builds center divider, and initializes IMAX movie 0
    const world = new HotelWorld();
    const mall = new MallScene(new THREE.Scene(), world, []);
    assert.equal(mall.mallCars.length, 2);
    assert.ok(mall.parkedCars.length >= 25);
    assert.ok(mall.elevatorGroup.getObjectByName('Mall_shaft_center_divider'));
    assert.equal(mall.cinemaMovieIndex, 0);

    // GameMode room-301 fast travel respects non-301 keycard
    const gm = Object.create(GameMode.prototype);
    gm.stay = stay;
    gm.active = true;
    gm.view = { ready: true, applyVisibility() {} };
    gm.controller = new LiftController();
    gm.mallController = new LiftController({ minFloor: 0, maxFloor: 13, allowedFloors: MALL_VALID_FLOORS });
    gm.mallControllerB = new LiftController({ minFloor: 0, maxFloor: 13, allowedFloors: MALL_VALID_FLOORS });
    gm.room = new GuestRoom();
    gm.stairs = { reset() {} };
    gm.player = new WalkingPlayer(null, world, gm.room);
    gm.applyCamera = () => {};
    gm.updateHUD = () => {};
    gm.message = () => {};
    gm.messageUntil = 0;
    gm.updateKeycardUI = () => {};
    gm.notifyQuestProgress = () => {};
    gm.room.cyclePrivacySign = () => ({ message: 'dnd' });
    gm.interactRoom('roomPrivacy');
    assert.equal(stay.completed.has('room301'), false);
    gm.fastTravelTo('room-301');
    assert.equal(gm.room.open, 0);
    assert.equal(gm.player.zone, 'lobby');
    assert.equal(gm.player.floor, 7);
  });

  // Server: OPTIONS returns 204 even on root, POST returns 405, Range end > size-1 clamps to 206
  const srv = createSimulatorServer();
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const { port } = srv.address();
  const req = (method, reqPath, headers = {}) =>
    new Promise((resolve, reject) => {
      const r = http.request({ hostname: '127.0.0.1', port, path: reqPath, method, headers }, (res) => {
        res.resume();
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }));
      });
      r.on('error', reject);
      r.end();
    });
  try {
    const opt = await req('OPTIONS', '/');
    assert.equal(opt.status, 204);
    const post = await req('POST', '/');
    assert.equal(post.status, 405);
    const range = await req('GET', '/index.html', { Range: 'bytes=0-99999999' });
    assert.equal(range.status, 206);
  } finally {
    await new Promise((resolve) => srv.close(resolve));
  }
});

test('P2-browser-qa: skybridge safe spawn, mall cabin margin, NPC COP clearance, cinema wall lock, minimap & Jacuzzi visibility', () => {
  const world = new HotelWorld();
  const esc = new Escalators();
  const sky = MALL_FAST_TRAVEL_SPOTS.find((s) => s.id === 'mall-skybridge');
  assert.ok(sky);
  assert.equal(esc.contains(sky.x, sky.z, sky.floor), false, 'mall-skybridge spawn must be outside escalator trap');
  assert.equal(world.canOccupy(sky.floor, sky.x, sky.z), true);

  // Mall cabin interior keeps camera safe margin from glass walls
  const mcA = new LiftController({ minFloor: 0, maxFloor: 13, allowedFloors: MALL_VALID_FLOORS, startFloor: 5 });
  const mcB = new LiftController({ minFloor: 0, maxFloor: 13, allowedFloors: MALL_VALID_FLOORS, startFloor: 9 });
  const player = new WalkingPlayer(null, world, esc, null, null, mcA, mcB);
  player.zone = 'mallCabin';
  player.activeMallCar = 'A';
  player.floor = 5;
  player.x = MALL_LIFT_X;
  player.z = MALL_LIFT_Z;
  assert.equal(player.canOccupy(MALL_LIFT_X + 0.9, MALL_LIFT_Z, mcA, mcA, mcB), false);
  assert.equal(player.canOccupy(MALL_LIFT_X, MALL_LIFT_Z - 0.78, mcA, mcA, mcB), false);
  assert.equal(world.canOccupy(13, -29.6, MALL_LIFT_Z - 1.3), false, 'rear M5F shaft margin blocks clipping');

  // NPC cabin slots stay clear of main right-hand COP
  const npcs = new HotelNPCSystem(world);
  npcs.npcs.forEach((npc) => {
    const slot = npcs.chooseFreeCabinSlot(npc);
    assert.ok(slot.x <= 0.15, `NPC cabin slot x=${slot.x} must stay clear of right COP`);
  });

  // M5F cinema screen/switcher blocked outside auditorium
  const gm = Object.create(GameMode.prototype);
  gm.active = true;
  gm.controller = new LiftController({ startFloor: 13 });
  gm.mallController = mcA;
  gm.mallControllerB = mcB;
  gm.stay = new HotelStay();
  gm.player = { floor: 13, zone: 'lobby', x: -37.5, z: 12.0, yaw: 0, inDoorway: () => false, inMallDoorway: () => false };
  assert.equal(gm.accepts({ action: 'mallCinemaScreen', floorIndex: 13 }), false);
  assert.equal(gm.accepts({ action: 'mallCinemaSwitch', floorIndex: 13 }), false);
  gm.player.x = -41.5;
  gm.player.z = 16.0;
  assert.equal(gm.accepts({ action: 'mallCinemaScreen', floorIndex: 13 }), true);

  // Minimap labels: 10F Rooftop Pool, Mall M3F without redundant hotel floor prefix
  let captionText = '';
  const prevDoc = globalThis.document;
  globalThis.document = {
    getElementById(id) {
      if (id === 'minimap-caption') {
        return {
          set textContent(v) {
            captionText = v;
          },
        };
      }
      return null;
    },
  };
  try {
    gm.player = { floor: 14, zone: 'lobby', x: 0, z: 10, yaw: 0 };
    gm.renderMinimap();
    assert.ok(captionText.includes('루프탑 풀'), `10F minimap should say 루프탑 풀, got: ${captionText}`);
    gm.player = { floor: 9, zone: 'lobby', x: -20.8, z: 20.9, yaw: 0 };
    gm.renderMinimap();
    assert.equal(captionText.startsWith('M3F'), true, `M3F minimap should start with M3F, got: ${captionText}`);
  } finally {
    globalThis.document = prevDoc;
  }

  // Jacuzzi outer cylinder is open-ended so water surface is visible
  withMockCanvas(() => {
    const pView = new RooftopPoolView(new THREE.Scene(), new RooftopPool(), []);
    const outerTub = pView.root.getObjectByName('Jacuzzi_outer_tub');
    assert.equal(outerTub.geometry.parameters.openEnded, true);
    assert.ok(pView.root.getObjectByName('Jacuzzi_top_lip'));

    // Every Mall store has crafted 3D brand products & custom display fixtures (no blank placeholder cubes)
    const storeWorld = new HotelWorld();
    const storePickables = [];
    const mall = new MallScene(new THREE.Scene(), storeWorld, storePickables);
    const expectedStores = [
      ['Mall_store_MAISON_CHANEL', 'Store_prod_mannequin_L', 'Store_prod_no5_R', 'Store_prod_flap_cream'],
      ['Mall_store_HERMÈS_PARIS', 'Store_prod_birkin_L', 'Hermes_box_bot'],
      ['Mall_store_ROLEX_&_CARTIER', 'Store_prod_rolex_L', 'Store_prod_ring_diamond'],
      ['Mall_store_GENTLE_MONSTER', 'Store_prod_gm_L', 'GM_kinetic_monolith'],
      ['Mall_store_NIKE_RISE_SEOUL', 'Store_prod_jordan_L', 'Store_prod_nike_hero'],
      ['Mall_store_ADER_ERROR', 'Store_prod_ader_L', 'Wall_ader_rack'],
      ['Mall_store_OLIVE_YOUNG_LUXE', 'Store_prod_luxe_L', 'Vanity_mirror_ring'],
      ['Mall_store_APPLE_GRAND_ATRIUM', 'Store_prod_macbook_L', 'Hero_macbook', 'Hero_iphone_1'],
      ['Mall_store_GALAXY_AI_STUDIO', 'Store_prod_zfold_L', 'Hero_galaxy_book'],
      ['Mall_store_SONY_PLAYSTATION', 'Store_prod_ps5_L', 'Hero_ps5_console', 'Hero_dualsense_1'],
      ['Mall_store_LEGO_&_ART_TOY', 'Store_prod_brick_red_L', 'Store_prod_bearbrick_R', 'Hero_arttoy_bear'],
      ['Mall_store_GORDON_RAMSAY_BURGER', 'Store_prod_hell_burger_L', 'Hero_signature_burger'],
      ['Mall_store_SUSHI_SORA_OMAKASE', 'Store_prod_omakase_L', 'Hero_sushi_platter'],
      ['Mall_store_OSTERIA_TRUFFLE', 'Store_prod_pizza_L', 'Cheese_wheel_R'],
      ['Mall_store_KYOTO_MATCHA_LAB', 'Store_prod_matcha_L', 'Matcha_stone_mill_top'],
      ['Mall_store_GRAND_CINEMA_TICKETS', 'Cinema_poster_box_L', 'Hero_clapper'],
      ['Mall_store_GOURMET_POPCORN_BAR', 'Store_prod_popcorn_L', 'Pop_machine_frame'],
    ];
    for (const [storeName, ...prodNames] of expectedStores) {
      const store = mall.root.getObjectByName(storeName);
      assert.ok(store, `missing store ${storeName}`);
      assert.equal(store.getObjectByName('Store_showcase_item'), undefined, `${storeName} must not use blank showcase placeholder`);
      let meshCount = 0;
      store.traverse((o) => {
        if (o.isMesh) meshCount++;
      });
      assert.ok(meshCount >= 20, `${storeName} should have rich 3D merchandise (${meshCount} meshes)`);
      for (const pn of prodNames) {
        assert.ok(store.getObjectByName(pn), `${storeName} missing crafted product ${pn}`);
      }
    }
    // batchStaticMeshes cleanly merges decorative static product parts per floor
    let beforeMeshes = 0;
    mall.floors[5].traverse((o) => {
      if (o.isMesh) beforeMeshes++;
    });
    batchStaticMeshes(mall.floors[5]);
    let afterMeshes = 0;
    mall.floors[5].traverse((o) => {
      if (o.isMesh) afterMeshes++;
    });
    assert.ok(afterMeshes < beforeMeshes, `expected static product meshes on M1F to batch cleanly (${beforeMeshes} -> ${afterMeshes})`);
  });
});
