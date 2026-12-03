import { MALL_MAX_FLOOR, MALL_VALID_FLOORS } from '../building.js';
import { LiftController } from '../controller.js';
import { Escalators } from '../escalator.js';
import { HotelNPCSystem } from '../hotel-npcs.js';
import { HotelWorld, MALL_LIFT_2_X } from '../hotel-world.js';
import { ServiceRobot } from '../service-robot.js';

/**
 * Deterministic shared-world simulation container holding all elevators,
 * escalators, building door/gate state, autonomous NPCs, and the service robot.
 */
export class WorldSim {
  constructor({
    controller = null,
    mallController = null,
    mallControllerB = null,
    escalators = null,
    world = null,
    npcs = null,
    robot = null,
  } = {}) {
    const hotel = controller || new LiftController();
    const mall =
      mallController ||
      new LiftController({
        minFloor: 0,
        maxFloor: MALL_MAX_FLOOR,
        id: 'mall',
        label: '몰 전망 엘리베이터 A호기',
        startFloor: 5,
        allowedFloors: MALL_VALID_FLOORS,
      });
    const mallB =
      mallControllerB ||
      new LiftController({
        minFloor: 0,
        maxFloor: MALL_MAX_FLOOR,
        id: 'mall-b',
        label: '몰 전망 엘리베이터 B호기',
        startFloor: 9,
        allowedFloors: MALL_VALID_FLOORS,
      });

    this.lifts = { hotel, mall, mallB };
    this.escalators = escalators || new Escalators();
    this.world = world || new HotelWorld();
    this.npcs = npcs || new HotelNPCSystem(this.world);
    this.robot = robot || new ServiceRobot(null);
    this.mallBManualUntil = 0;
    this.mallBNextAmbient = 10;
  }

  /** Return controller instance by lift id ('hotel' | 'mall' | 'mallB'). */
  lift(id) {
    return this.lifts[id] ?? null;
  }

  /** Return lift id ('hotel' | 'mall' | 'mallB') for a controller reference. */
  liftIdOf(ctrl) {
    if (!ctrl) return null;
    if (ctrl === this.lifts.hotel) return 'hotel';
    if (ctrl === this.lifts.mall) return 'mall';
    if (ctrl === this.lifts.mallB) return 'mallB';
    return null;
  }

  /** Defer Mall B ambient patrol for 45s after manual user operation. */
  markMallBManual() {
    this.mallBManualUntil = this.lifts.hotel.time + 45;
  }

  /** Reset Mall B ambient patrol timers to initial defaults. */
  resetAmbient() {
    this.mallBManualUntil = 0;
    this.mallBNextAmbient = 10;
  }

  /** Reset all shared world simulation subsystems. */
  reset() {
    const { hotel, mall, mallB } = this.lifts;
    hotel.reset();
    mall.reset();
    mallB.reset();
    this.escalators.stopped = false;
    this.world.openRooms?.clear?.();
    this.world.cinemaGateOpen = false;
    this.npcs.reset(hotel);
    this.robot.reset(hotel);
    this.resetAmbient();
  }

  /** Advance shared world state deterministically by dt seconds. */
  step(dt, players = []) {
    if (!Number.isFinite(dt) || dt < 0) return;
    const { hotel, mall, mallB } = this.lifts;
    const playerList = Array.isArray(players) ? players : players ? [players] : [];

    this.npcs.update(dt, hotel, playerList);
    this.robot.update(dt, hotel);
    hotel.tick(dt);
    mall.tick(dt);
    mallB.tick(dt);

    if (
      !hotel.paused &&
      mallB.state === 'idle' &&
      mallB.door === 0 &&
      mallB.car.size === 0 &&
      mallB.up.size === 0 &&
      mallB.down.size === 0 &&
      hotel.time >= this.mallBManualUntil &&
      hotel.time >= this.mallBNextAmbient
    ) {
      const nearCarB = playerList.some(
        (p) =>
          (p?.zone === 'mallCabin' && p.activeMallCar === 'B') ||
          (p && Math.abs(p.x - MALL_LIFT_2_X) < 3.0 && p.z >= 9.0 && p.z <= 14.5)
      );
      if (!nearCarB) {
        const patrolStops = [4, 5, 7, 9, 11, 13];
        const candidates = patrolStops.filter((f) => f !== mallB.floor);
        const nextF = candidates[Math.floor(hotel.time) % candidates.length] ?? 5;
        mallB.callCar(nextF);
      }
      this.mallBNextAmbient = hotel.time + 16;
    }
  }

  /** Produce a JSON-serializable snapshot of the complete shared simulation state. */
  snapshot() {
    return {
      lifts: {
        hotel: this.lifts.hotel.serialize(),
        mall: this.lifts.mall.serialize(),
        mallB: this.lifts.mallB.serialize(),
      },
      escalators: {
        stopped: Boolean(this.escalators.stopped),
      },
      world: {
        cinemaGateOpen: Boolean(this.world.cinemaGateOpen),
        openRooms: [...(this.world.openRooms ?? [])],
      },
      npcs: this.npcs.serialize(),
      robot: this.robot.serialize(),
      mallB: {
        manualUntil: this.mallBManualUntil,
        nextAmbient: this.mallBNextAmbient,
      },
    };
  }

  /** Apply a snapshot produced by snapshot() onto this WorldSim instance. */
  applySnapshot(s) {
    if (!s || typeof s !== 'object') return false;
    if (s.lifts && typeof s.lifts === 'object') {
      if (s.lifts.hotel) this.lifts.hotel.restore(s.lifts.hotel);
      if (s.lifts.mall) this.lifts.mall.restore(s.lifts.mall);
      if (s.lifts.mallB) this.lifts.mallB.restore(s.lifts.mallB);
    }
    if (s.escalators && typeof s.escalators === 'object') {
      this.escalators.stopped = Boolean(s.escalators.stopped);
    }
    if (s.world && typeof s.world === 'object') {
      this.world.cinemaGateOpen = Boolean(s.world.cinemaGateOpen);
      this.world.openRooms = new Set(
        Array.isArray(s.world.openRooms) ? s.world.openRooms.filter((r) => typeof r === 'string') : []
      );
    }
    if (s.npcs) this.npcs.restore(s.npcs);
    if (s.robot) this.robot.restore(s.robot);
    if (s.mallB && typeof s.mallB === 'object') {
      if (Number.isFinite(s.mallB.manualUntil)) this.mallBManualUntil = s.mallB.manualUntil;
      if (Number.isFinite(s.mallB.nextAmbient)) this.mallBNextAmbient = s.mallB.nextAmbient;
    }
    return true;
  }
}
