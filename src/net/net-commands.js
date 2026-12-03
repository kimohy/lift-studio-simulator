import { applyWorldCommand } from '../shared/world-commands.js';

/**
 * Multiplayer command dispatcher sharing LocalCommands' synchronous send(cmd) API.
 * Optimistically applies safe local feedback while forwarding commands to the Colyseus room.
 */
export class NetCommands {
  constructor(sim, room) {
    this.sim = sim;
    this.room = room;
    this.lastObstruction = new Map();
  }

  send(cmd) {
    if (!cmd || typeof cmd !== 'object' || typeof cmd.type !== 'string') {
      return { ok: false, error: 'Invalid command payload' };
    }

    if (cmd.type === 'resetLifts') {
      return { ok: false, error: '멀티세션에서는 전체 초기화를 사용할 수 없습니다.' };
    }

    if (cmd.type === 'setObstruction') {
      const lift = cmd.lift;
      const on = Boolean(cmd.on);
      const localRes = applyWorldCommand(this.sim, cmd);
      if (this.lastObstruction.get(lift) !== on) {
        this.lastObstruction.set(lift, on);
        this.room?.send?.('cmd', { type: 'setObstruction', lift, on });
      }
      return localRes;
    }

    const res = applyWorldCommand(this.sim, cmd);
    this.room?.send?.('cmd', cmd);
    return res;
  }
}
