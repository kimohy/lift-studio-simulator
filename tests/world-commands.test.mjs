import assert from 'node:assert/strict';
import test from 'node:test';
import { LiftController } from '../src/controller.js';
import { HotelNPCSystem } from '../src/hotel-npcs.js';
import { LocalCommands, applyWorldCommand } from '../src/shared/world-commands.js';
import { WorldSim } from '../src/shared/world-sim.js';

test('applyWorldCommand rejects unknown commands, unknown lifts, and invalid arguments', () => {
  const sim = new WorldSim();

  assert.equal(applyWorldCommand(sim, null).ok, false);
  assert.equal(applyWorldCommand(sim, { type: 'unknownCommand' }).ok, false);
  assert.equal(applyWorldCommand(sim, { type: 'callCar', lift: 'invalidLift', floor: 5 }).ok, false);
  assert.equal(applyWorldCommand(sim, { type: 'callCar', lift: 'hotel', floor: 5.5 }).ok, false);
  assert.equal(applyWorldCommand(sim, { type: 'callHall', lift: 'hotel', floor: '5', dir: 1 }).ok, false);
  assert.equal(applyWorldCommand(sim, { type: 'callHall', lift: 'hotel', floor: 5, dir: 2 }).ok, false);
  assert.equal(applyWorldCommand(sim, { type: 'setRoomOpen', room: '', open: true }).ok, false);
  assert.equal(applyWorldCommand(sim, { type: 'setObstruction', lift: 'hotel', on: 'yes' }).ok, false);
});

test('LocalCommands produces identical results to direct LiftController calls', () => {
  const sim = new WorldSim();
  const commands = new LocalCommands(sim);
  const direct = new LiftController();

  assert.equal(commands.send({ type: 'callHall', lift: 'hotel', floor: 7, dir: 1 }), direct.callHall(7, 1));
  assert.deepEqual(
    commands.send({ type: 'toggleCar', lift: 'hotel', floor: 10, allowCancel: true }),
    direct.toggleCar(10, { allowCancel: true })
  );
  assert.deepEqual(commands.send({ type: 'cycleCabinLight', lift: 'hotel' }), direct.cycleCabinLight());

  const dt = 1 / 60;
  for (let i = 0; i < 60 * 5; i++) {
    sim.lifts.hotel.tick(dt);
    direct.tick(dt);
  }
  assert.deepEqual(sim.lifts.hotel.serialize(), direct.serialize());
});

test('independent player:<id> obstruction sources hold doors until every player clears', () => {
  const sim = new WorldSim({ npcs: new HotelNPCSystem(null, { profiles: [] }) });
  const commands = new LocalCommands(sim);
  const hotel = sim.lifts.hotel;

  assert.equal(commands.send({ type: 'openDoor', lift: 'hotel' }), true);
  for (let i = 0; i < 60 * 2; i++) sim.step(1 / 60, []);
  assert.equal(hotel.state, 'open');

  commands.send({ type: 'setObstruction', lift: 'hotel', on: true, source: 'player:a' });
  commands.send({ type: 'setObstruction', lift: 'hotel', on: true, source: 'player:b' });
  assert.equal(hotel.obstruction, true);

  commands.send({ type: 'setObstruction', lift: 'hotel', on: false, source: 'player:a' });
  assert.equal(hotel.obstruction, true);

  for (let i = 0; i < 60 * 8; i++) sim.step(1 / 60, []);
  assert.equal(hotel.state, 'open');
  assert.equal(hotel.door, 1);

  commands.send({ type: 'setObstruction', lift: 'hotel', on: false, source: 'player:b' });
  assert.equal(hotel.obstruction, false);

  for (let i = 0; i < 60 * 8; i++) sim.step(1 / 60, []);
  assert.equal(hotel.state, 'idle');
  assert.equal(hotel.door, 0);
});

test('manual Mall B command defers ambient patrol for 45 seconds', () => {
  const sim = new WorldSim();
  const commands = new LocalCommands(sim);
  commands.send({ type: 'callCar', lift: 'mallB', floor: 11 });
  assert.equal(sim.mallBManualUntil, 45);
});
