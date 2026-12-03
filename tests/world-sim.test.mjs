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
