const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export class RoomRegistry {
  constructor() {
    this.byCode = new Map();
  }

  normalizeCode(code) {
    return String(code ?? '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
  }

  generateCode(rng = Math.random) {
    for (let attempt = 0; attempt < 64; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += CODE_CHARS[Math.floor(rng() * CODE_CHARS.length) % CODE_CHARS.length];
      }
      if (!this.byCode.has(code)) return code;
    }
    const fallback = `${Date.now().toString(36).toUpperCase().slice(-6)}`.padStart(6, 'A');
    return fallback;
  }

  register(roomId, { clients = 0, maxClients = 10, code = null } = {}) {
    const requested = this.normalizeCode(code);
    const roomCode = requested.length === 6 && !this.byCode.has(requested) ? requested : this.generateCode();
    this.byCode.set(roomCode, {
      roomId,
      roomCode,
      clients,
      maxClients,
    });
    return roomCode;
  }

  updateCount(code, clients) {
    const key = this.normalizeCode(code);
    const entry = this.byCode.get(key);
    if (entry) {
      entry.clients = clients;
    }
  }

  resolve(code) {
    const key = this.normalizeCode(code);
    if (!key) return null;
    const entry = this.byCode.get(key);
    return entry ? { ...entry } : null;
  }

  unregister(code) {
    if (!code) return false;
    return this.byCode.delete(this.normalizeCode(code));
  }

  clear() {
    this.byCode.clear();
  }
}

export const roomRegistry = new RoomRegistry();
