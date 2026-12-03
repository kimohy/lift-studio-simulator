const LIFT_COMMANDS = new Set([
  'callHall',
  'callCar',
  'toggleCar',
  'pressTenKey',
  'openDoor',
  'closeDoor',
  'toggleAlarm',
  'cycleCabinLight',
  'cycleCabinFan',
  'cycleCabinMusic',
  'callIntercom',
  'toggleAccessibleMode',
  'toggleVipMode',
  'clearCarCalls',
  'setObstruction',
]);

/**
 * Validate and apply a single command against a WorldSim instance.
 * Returns the underlying method return value (preserving `.message` / `.ok` contracts),
 * or `{ ok: false, error }` when the command or arguments are invalid.
 */
export function applyWorldCommand(sim, cmd) {
  if (!sim || !cmd || typeof cmd !== 'object' || typeof cmd.type !== 'string') {
    return { ok: false, error: 'Invalid command payload' };
  }

  const { type } = cmd;

  if (LIFT_COMMANDS.has(type)) {
    const ctrl = sim.lift(cmd.lift);
    if (!ctrl) {
      return { ok: false, error: `Unknown lift: ${String(cmd.lift)}` };
    }

    if (cmd.lift === 'mallB' && type !== 'setObstruction') {
      sim.markMallBManual();
    }

    switch (type) {
      case 'callHall': {
        if (!Number.isInteger(cmd.floor)) return { ok: false, error: 'Invalid floor' };
        if (cmd.dir !== 1 && cmd.dir !== -1) return { ok: false, error: 'Invalid direction' };
        return ctrl.callHall(cmd.floor, cmd.dir);
      }
      case 'callCar': {
        if (!Number.isInteger(cmd.floor)) return { ok: false, error: 'Invalid floor' };
        return ctrl.callCar(cmd.floor);
      }
      case 'toggleCar': {
        if (!Number.isInteger(cmd.floor)) return { ok: false, error: 'Invalid floor' };
        return ctrl.toggleCar(cmd.floor, { allowCancel: Boolean(cmd.allowCancel) });
      }
      case 'pressTenKey': {
        if (cmd.key === undefined || cmd.key === null) return { ok: false, error: 'Missing tenKey key' };
        return ctrl.pressTenKey(cmd.key);
      }
      case 'openDoor':
        return ctrl.openDoor();
      case 'closeDoor':
        return ctrl.closeDoor();
      case 'toggleAlarm':
        return ctrl.toggleAlarm();
      case 'cycleCabinLight':
        return ctrl.cycleCabinLight();
      case 'cycleCabinFan':
        return ctrl.cycleCabinFan();
      case 'cycleCabinMusic':
        return ctrl.cycleCabinMusic();
      case 'callIntercom':
        return ctrl.callIntercom();
      case 'toggleAccessibleMode':
        return ctrl.toggleAccessibleMode(typeof cmd.force === 'boolean' ? cmd.force : undefined);
      case 'toggleVipMode':
        return ctrl.toggleVipMode();
      case 'clearCarCalls':
        return ctrl.clearCarCalls();
      case 'setObstruction': {
        if (typeof cmd.on !== 'boolean') return { ok: false, error: 'Invalid obstruction flag' };
        const source = typeof cmd.source === 'string' && cmd.source.length > 0 ? cmd.source : 'manual';
        return ctrl.setObstruction(cmd.on, source);
      }
      default:
        return { ok: false, error: `Unsupported lift command: ${type}` };
    }
  }

  switch (type) {
    case 'toggleEscalatorStop':
      return sim.escalators.toggleStop();
    case 'setCinemaGate':
      sim.world.cinemaGateOpen = Boolean(cmd.open);
      return { ok: true, cinemaGateOpen: sim.world.cinemaGateOpen };
    case 'setRoomOpen': {
      if (typeof cmd.room !== 'string' || !cmd.room) {
        return { ok: false, error: 'Invalid room number' };
      }
      sim.world.setRoomOpen(cmd.room, Boolean(cmd.open));
      return { ok: true, room: cmd.room, open: sim.world.isRoomOpen(cmd.room) };
    }
    case 'orderRoomService':
      return sim.robot.orderRoomService(cmd.playerId ?? null);
    case 'resetLifts':
      sim.reset();
      return { ok: true };
    default:
      return { ok: false, error: `Unknown command type: ${type}` };
  }
}

/**
 * Local synchronous command dispatcher for offline single-player mode.
 * Phase 2 will introduce a NetCommands peer sharing the same send(cmd) interface.
 */
export class LocalCommands {
  constructor(sim) {
    this.sim = sim;
  }

  send(cmd) {
    return applyWorldCommand(this.sim, cmd);
  }
}
