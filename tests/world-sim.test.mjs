import assert from 'node:assert/strict';
import test from 'node:test';
import { MALL_LIFT_2_X } from '../src/hotel-world.js';
import { applyWorldCommand } from '../src/shared/world-commands.js';
import { WorldSim } from '../src/shared/world-sim.js';

function issueSampleCommands(sim) {
  applyWorldCommand(sim, { type: 'callHall', lift: 'hotel', floor: 8, dir: -1 });
  applyWorldCommand(sim, { type: 'callCar', lift: 'hotel', floor: 11 });
  applyWorldCommand(sim, { type: 'callHall', lift: 'mall', floor: 9, dir: 1 });
  applyWorldCommand(sim, { type: 'setRoomOpen', room: '501', open: true });
  applyWorldCommand(sim, { type: 'setCinemaGate', open: true });
  applyWorldCommand(sim, { type: 'toggleEscalatorStop' });
  applyWorldCommand(sim, { type: 'orderRoomService' });
}

test('WorldSim advances deterministically across two independent instances', () => {
  const simA = new WorldSim();
  const simB = new WorldSim();

  issueSampleCommands(simA);
  issueSampleCommands(simB);

  const dt = 1 / 60;
  for (let i = 0; i < 600; i++) {
    simA.step(dt, []);
    simB.step(dt, []);
  }

  assert.equal(JSON.stringify(simA.snapshot()), JSON.stringify(simB.snapshot()));
});

test('WorldSim snapshot/applySnapshot JSON round-trip preserves future simulation trajectory', () => {
  const simA = new WorldSim();
  issueSampleCommands(simA);

  const dt = 1 / 60;
  for (let i = 0; i < 300; i++) {
    simA.step(dt, []);
  }

  const serialized = JSON.parse(JSON.stringify(simA.snapshot()));
  const simB = new WorldSim();
  assert.equal(simB.applySnapshot(serialized), true);
  assert.equal(JSON.stringify(simA.snapshot()), JSON.stringify(simB.snapshot()));

  applyWorldCommand(simA, { type: 'callCar', lift: 'hotel', floor: 2 });
  applyWorldCommand(simB, { type: 'callCar', lift: 'hotel', floor: 2 });
  applyWorldCommand(simA, { type: 'callCar', lift: 'mall', floor: 7 });
  applyWorldCommand(simB, { type: 'callCar', lift: 'mall', floor: 7 });

  for (let i = 0; i < 300; i++) {
    simA.step(dt, []);
    simB.step(dt, []);
  }

  assert.equal(JSON.stringify(simA.snapshot()), JSON.stringify(simB.snapshot()));
});

test('Mall B ambient patrol pauses when any player is near or inside Mall B', () => {
  const simNear = new WorldSim();
  const simEmpty = new WorldSim();

  const nearPlayer = { zone: 'lobby', x: MALL_LIFT_2_X, z: 11.0 };
  const farPlayer = { zone: 'lobby', x: 0, z: 2.65 };

  const dt = 1 / 60;
  for (let i = 0; i < 60 * 12; i++) {
    simNear.step(dt, [farPlayer, nearPlayer]);
    simEmpty.step(dt, [farPlayer]);
  }

  assert.equal(simNear.lifts.mallB.state, 'idle');
  assert.equal(simNear.lifts.mallB.car.size, 0);
  assert.ok(simEmpty.lifts.mallB.car.size > 0 || simEmpty.lifts.mallB.state !== 'idle');
});

test('WorldSim.reconcileSnapshot blends small continuous drifts and hard-snaps large jumps or floor changes', () => {
  const simClient = new WorldSim();
  const simServer = new WorldSim();
  applyWorldCommand(simClient, { type: 'callCar', lift: 'hotel', floor: 9 });
  applyWorldCommand(simServer, { type: 'callCar', lift: 'hotel', floor: 9 });

  for (let i = 0; i < 60; i++) {
    simClient.step(1 / 60, []);
    simServer.step(1 / 60, []);
  }

  // Advance server slightly (~0.1s ahead) -> client should softly blend without teleporting
  for (let i = 0; i < 6; i++) {
    simServer.step(1 / 60, []);
  }
  const clientPosBefore = simClient.lifts.hotel.position;
  const serverPos = simServer.lifts.hotel.position;
  const clientTimeBefore = simClient.lifts.hotel.time;
  const snap = JSON.parse(JSON.stringify(simServer.snapshot()));

  snap.npcs.npcs[0].floor = simClient.npcs.npcs[0].floor;
  snap.npcs.npcs[0].zone = simClient.npcs.npcs[0].zone;
  snap.npcs.npcs[0].x = simClient.npcs.npcs[0].x + 0.4;
  snap.robot.floor = simClient.robot.floor;
  snap.robot.zone = simClient.robot.zone;
  snap.robot.x = simClient.robot.x + 0.4;

  const npcBeforeX = simClient.npcs.npcs[0].x;
  const robotBeforeX = simClient.robot.x;

  assert.equal(simClient.reconcileSnapshot(snap), true);
  assert.ok(simClient.lifts.hotel.position > clientPosBefore && simClient.lifts.hotel.position < serverPos);
  assert.ok(simClient.lifts.hotel.time >= clientTimeBefore);
  assert.ok(Math.abs(simClient.npcs.npcs[0].x - (npcBeforeX + 0.4 * 0.35)) < 1e-6);
  assert.ok(Math.abs(simClient.robot.x - (robotBeforeX + 0.4 * 0.35)) < 1e-6);

  // Large drift (>1.5m) or floor change hard-snaps immediately
  snap.lifts.hotel.position = clientPosBefore + 3.0;
  snap.npcs.npcs[0].floor = simClient.npcs.npcs[0].floor + 1;
  snap.npcs.npcs[0].x = npcBeforeX + 10.0;
  assert.equal(simClient.reconcileSnapshot(snap), true);
  assert.equal(simClient.lifts.hotel.position, clientPosBefore + 3.0);
  assert.equal(simClient.npcs.npcs[0].x, npcBeforeX + 10.0);
});
