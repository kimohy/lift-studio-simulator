import { Room } from '@colyseus/core';
import { avatarConfigFromPreset, normalizeAvatarConfig } from '../src/shared/avatar-config.js';
import { normalizeAvatarPreset } from '../src/shared/avatar-presets.js';
import { generateNickname } from '../src/shared/nicknames.js';
import { getEmote, getPhrase, getReportReason, getTourSpot } from '../src/shared/phrases.js';
import { applyWorldCommand } from '../src/shared/world-commands.js';
import { WorldSim } from '../src/shared/world-sim.js';
import { reportStore } from './report-store.mjs';
import { roomRegistry } from './room-registry.mjs';

const ALLOWED_ZONES = new Set([
  'lobby',
  'cabin',
  'mallCabin',
  'stairs',
  'ramp',
  'escalator',
  'room',
  'pool',
]);

const MAX_CMD_PER_SECOND = 20;
const COMM_COOLDOWN_MS = 2000;
const REPORT_COOLDOWN_MS = 10000;
const SAVE_COOLDOWN_MS = 2000;
const RALLY_COOLDOWN_MS = 5000;
const RECONNECT_WINDOW_SECONDS = 30;
const SIMULATION_TICK_MS = 50; // 20 Hz simulation, 10 Hz state broadcast

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function wrapAngle(a) {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

export class LiftRoom extends Room {
  maxClients = 10;
  autoDispose = true;

  async onCreate(options = {}) {
    this.maxClients = 10;
    this.autoDispose = true;
    this.sim = new WorldSim();
    this.players = new Map();
    this.registry = options?.registry || roomRegistry;
    this.reportStore = options?.reportStore || reportStore;
    this.profileRepo = options?.profileRepo || null;
    this.authRepo = options?.authRepo || null;
    this.isPrivate = Boolean(options?.private);
    this.roomCode = this.registry.register(this.roomId, {
      clients: 0,
      maxClients: this.maxClients,
      code: options?.roomCode ?? null,
    });
    this.hostSessionId = null;
    this._tickCount = 0;
    this._worldDirty = false;

    await this.setPrivate(this.isPrivate);
    await this.setMetadata({ isPrivate: this.isPrivate, roomCode: this.roomCode });

    this.onMessage('pose', (client, msg) => this.handlePose(client, msg));
    this.onMessage('cmd', (client, msg) => this.handleCmd(client, msg));
    this.onMessage('setAvatar', (client, msg) => this.handleSetAvatar(client, msg));
    this.onMessage('saveProfile', (client, msg) => this.handleSaveProfile(client, msg));
    this.onMessage('phrase', (client, msg) => this.handlePhrase(client, msg));
    this.onMessage('emote', (client, msg) => this.handleEmote(client, msg));
    this.onMessage('report', (client, msg) => this.handleReport(client, msg));
    this.onMessage('tourRally', (client, msg) => this.handleTourRally(client, msg));

    this.setSimulationInterval((deltaMs) => this.tick(deltaMs), SIMULATION_TICK_MS);
  }

  tick(deltaMs) {
    const dt = Math.min(Math.max((Number(deltaMs) || SIMULATION_TICK_MS) / 1000, 0), 0.1);
    const activePlayers = [];
    for (const p of this.players.values()) {
      if (p.connected) activePlayers.push(p);
    }

    this.sim.step(dt, activePlayers);
    this._tickCount++;

    if (this._tickCount % 2 === 0) {
      const includeWorld = this._tickCount % 4 === 0 || this._worldDirty;
      const players = this.serializePlayers();
      if (includeWorld) {
        this._worldDirty = false;
        this.broadcast('state', {
          t: Date.now(),
          world: this.sim.snapshot(),
          players,
        });
      } else {
        this.broadcast('poses', {
          t: Date.now(),
          players,
        });
      }
    }
  }

  handlePose(client, msg) {
    const p = this.players.get(client.sessionId);
    if (!p || !msg || typeof msg !== 'object') return;

    const prevFloor = p.floor;
    const prevZone = p.zone;

    const floor = Number.isInteger(msg.floor) ? clamp(msg.floor, 0, 14) : p.floor;
    const zone = typeof msg.zone === 'string' && ALLOWED_ZONES.has(msg.zone) ? msg.zone : p.zone;
    const activeMallCar = msg.activeMallCar === 'B' ? 'B' : msg.activeMallCar === 'A' ? 'A' : p.activeMallCar;

    let nx = Number.isFinite(msg.x) ? clamp(msg.x, -65, 35) : p.x;
    let nz = Number.isFinite(msg.z) ? clamp(msg.z, -35, 55) : p.z;
    const ny = Number.isFinite(msg.y) ? clamp(msg.y, -22, 42) : p.y;
    const yaw = Number.isFinite(msg.yaw) ? wrapAngle(msg.yaw) : p.yaw;
    const pitch = Number.isFinite(msg.pitch) ? clamp(msg.pitch, -1.35, 1.35) : p.pitch;

    const now = Date.now();
    const canSpeedCheck =
      !msg.fastTravel &&
      floor === prevFloor &&
      zone === prevZone &&
      zone !== 'cabin' &&
      zone !== 'mallCabin' &&
      zone !== 'escalator';

    if (canSpeedCheck) {
      const elapsed = clamp((now - p.lastPoseAt) / 1000, 0.05, 1.0);
      const maxStep = elapsed * 7.5 + 0.75;
      const dx = nx - p.x;
      const dz = nz - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist > maxStep && dist > 1e-6) {
        const scale = maxStep / dist;
        nx = p.x + dx * scale;
        nz = p.z + dz * scale;
      }
    }

    p.floor = floor;
    p.zone = zone;
    p.activeMallCar = activeMallCar;
    p.x = nx;
    p.y = ny;
    p.z = nz;
    p.yaw = yaw;
    p.pitch = pitch;
    p.moving = Boolean(msg.moving);
    p.lastPoseAt = now;
  }

  handleCmd(client, msg) {
    const p = this.players.get(client.sessionId);
    if (!p || !msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
      return;
    }

    const now = Date.now();
    if (now - p.cmdWindowStart >= 1000) {
      p.cmdWindowStart = now;
      p.cmdCount = 0;
    }
    p.cmdCount++;
    if (p.cmdCount > MAX_CMD_PER_SECOND) {
      if (msg.reqId !== undefined) {
        client.send('cmdResult', { reqId: msg.reqId, result: { ok: false, error: 'rate_limited' } });
      }
      return;
    }

    if (msg.type === 'resetLifts') {
      if (msg.reqId !== undefined) {
        client.send('cmdResult', {
          reqId: msg.reqId,
          result: { ok: false, error: 'resetLifts disabled in multiplayer' },
        });
      }
      return;
    }

    const safeCmd = { ...msg };
    delete safeCmd.reqId;

    if (safeCmd.type === 'setObstruction') {
      safeCmd.source = `player:${client.sessionId}`;
    } else if (safeCmd.type === 'orderRoomService') {
      safeCmd.playerId = client.sessionId;
    }

    const result = applyWorldCommand(this.sim, safeCmd);
    this._worldDirty = true;
    if (msg.reqId !== undefined) {
      client.send('cmdResult', { reqId: msg.reqId, result });
    }
  }

  handleSetAvatar(client, msg) {
    const p = this.players.get(client.sessionId);
    if (!p) return;
    const preset = normalizeAvatarPreset(msg?.preset ?? msg?.config?.preset ?? p.avatarPreset);
    const config = msg?.config
      ? normalizeAvatarConfig(msg.config, preset)
      : avatarConfigFromPreset(preset);
    p.avatarPreset = config.preset;
    p.avatarConfig = config;

    if (p.userId && this.authRepo) {
      this.authRepo.updateProfile(p.userId, { avatarPreset: p.avatarPreset, avatarConfig: p.avatarConfig });
    } else if (this.profileRepo && p.guestToken) {
      this.profileRepo.updateAvatar(p.guestToken, p.avatarPreset, p.avatarConfig);
    }
    this.broadcast('playerUpdated', { player: this.serializePlayer(p) });
  }

  handleSaveProfile(client, msg) {
    const p = this.players.get(client.sessionId);
    if (!p || (!p.userId && (!this.profileRepo || !p.guestToken))) {
      this._replyComm(client, msg?.reqId, { ok: false, error: 'profile_unavailable' });
      return;
    }
    const now = Date.now();
    if (!msg?.force && now - p.lastSaveAt < SAVE_COOLDOWN_MS) {
      this._replyComm(client, msg?.reqId, { ok: false, error: 'rate_limited' });
      return;
    }
    p.lastSaveAt = now;

    if (p.userId && this.authRepo) {
      const savedUser = this.authRepo.updateProfile(p.userId, {
        avatarPreset: msg?.avatarPreset !== undefined ? msg.avatarPreset : p.avatarPreset,
        avatarConfig: msg?.avatarConfig !== undefined ? msg.avatarConfig : p.avatarConfig,
        stay: msg?.stay,
        room: msg?.room,
      });
      this._replyComm(client, msg?.reqId, savedUser ? { ok: true, updatedAt: savedUser.updatedAt } : { ok: false, error: 'save_failed' });
      return;
    }

    const saved = this.profileRepo.saveProgress(p.guestToken, {
      avatarPreset: msg?.avatarPreset !== undefined ? msg.avatarPreset : p.avatarPreset,
      avatarConfig: msg?.avatarConfig !== undefined ? msg.avatarConfig : p.avatarConfig,
      stay: msg?.stay,
      room: msg?.room,
    });
    this._replyComm(client, msg?.reqId, saved ? { ok: true, updatedAt: saved.updatedAt } : { ok: false, error: 'save_failed' });
  }

  _replyComm(client, reqId, result) {
    if (reqId !== undefined) {
      client.send('commResult', { reqId, result });
    }
  }

  handlePhrase(client, msg) {
    const p = this.players.get(client.sessionId);
    if (!p) return;
    const phrase = getPhrase(msg?.phraseId);
    if (!phrase) {
      this._replyComm(client, msg?.reqId, { ok: false, error: 'invalid_phrase' });
      return;
    }
    const now = Date.now();
    if (now - p.lastCommAt < COMM_COOLDOWN_MS) {
      this._replyComm(client, msg?.reqId, {
        ok: false,
        error: 'rate_limited',
        retryAfterMs: COMM_COOLDOWN_MS - (now - p.lastCommAt),
      });
      return;
    }
    p.lastCommAt = now;
    this.broadcast('phrase', {
      id: `${p.sessionId}:${now}`,
      sessionId: p.sessionId,
      nickname: p.nickname,
      phraseId: phrase.id,
      at: now,
    });
    this._replyComm(client, msg?.reqId, { ok: true, phraseId: phrase.id });
  }

  handleEmote(client, msg) {
    const p = this.players.get(client.sessionId);
    if (!p) return;
    const emote = getEmote(msg?.emoteId);
    if (!emote) {
      this._replyComm(client, msg?.reqId, { ok: false, error: 'invalid_emote' });
      return;
    }
    const now = Date.now();
    if (now - p.lastCommAt < COMM_COOLDOWN_MS) {
      this._replyComm(client, msg?.reqId, {
        ok: false,
        error: 'rate_limited',
        retryAfterMs: COMM_COOLDOWN_MS - (now - p.lastCommAt),
      });
      return;
    }
    p.lastCommAt = now;
    this.broadcast('emote', {
      id: `${p.sessionId}:emote:${now}`,
      sessionId: p.sessionId,
      nickname: p.nickname,
      emoteId: emote.id,
      at: now,
    });
    this._replyComm(client, msg?.reqId, { ok: true, emoteId: emote.id });
  }

  handleReport(client, msg) {
    const p = this.players.get(client.sessionId);
    if (!p) return;
    const targetId = typeof msg?.targetSessionId === 'string' ? msg.targetSessionId : '';
    const target = targetId ? this.players.get(targetId) : null;
    if (!target || target.sessionId === p.sessionId) {
      this._replyComm(client, msg?.reqId, { ok: false, error: 'invalid_target' });
      return;
    }
    const reason = getReportReason(msg?.reasonId);
    if (!reason) {
      this._replyComm(client, msg?.reqId, { ok: false, error: 'invalid_reason' });
      return;
    }
    const now = Date.now();
    if (now - p.lastReportAt < REPORT_COOLDOWN_MS) {
      this._replyComm(client, msg?.reqId, {
        ok: false,
        error: 'report_rate_limited',
        retryAfterMs: REPORT_COOLDOWN_MS - (now - p.lastReportAt),
      });
      return;
    }
    p.lastReportAt = now;
    const entry = this.reportStore.record({
      roomId: this.roomId,
      reporterId: p.sessionId,
      reporterName: p.nickname,
      targetId: target.sessionId,
      targetName: target.nickname,
      reasonId: reason.id,
      createdAt: now,
    });
    this._replyComm(client, msg?.reqId, { ok: true, reportId: entry.id });
  }

  ensureHost() {
    if (this.hostSessionId && this.players.has(this.hostSessionId)) {
      return false;
    }
    let nextHostId = null;
    for (const p of this.players.values()) {
      if (p.connected) {
        nextHostId = p.sessionId;
        break;
      }
    }
    if (!nextHostId) {
      const first = this.players.values().next().value;
      nextHostId = first ? first.sessionId : null;
    }
    if (nextHostId === this.hostSessionId) return false;
    this.hostSessionId = nextHostId;
    return true;
  }

  handleTourRally(client, msg) {
    const p = this.players.get(client.sessionId);
    if (!p) return;
    if (client.sessionId !== this.hostSessionId) {
      this._replyComm(client, msg?.reqId, { ok: false, error: 'not_host' });
      return;
    }
    const spot = getTourSpot(msg?.spotId);
    if (!spot) {
      this._replyComm(client, msg?.reqId, { ok: false, error: 'invalid_spot' });
      return;
    }
    const now = Date.now();
    if (now - p.lastRallyAt < RALLY_COOLDOWN_MS) {
      this._replyComm(client, msg?.reqId, {
        ok: false,
        error: 'rally_rate_limited',
        retryAfterMs: RALLY_COOLDOWN_MS - (now - p.lastRallyAt),
      });
      return;
    }
    p.lastRallyAt = now;
    this.broadcast('tourRally', {
      id: `${p.sessionId}:rally:${now}`,
      sessionId: p.sessionId,
      nickname: p.nickname,
      spotId: spot.id,
      label: spot.label,
      at: now,
    });
    this._replyComm(client, msg?.reqId, { ok: true, spotId: spot.id });
  }

  clearClientObstructions(sessionId) {
    const src = `player:${sessionId}`;
    for (const lift of ['hotel', 'mall', 'mallB']) {
      applyWorldCommand(this.sim, { type: 'setObstruction', lift, on: false, source: src });
    }
  }

  serializePlayer(p) {
    return {
      sessionId: p.sessionId,
      nickname: p.nickname,
      isMember: Boolean(p.isMember),
      avatarPreset: p.avatarPreset,
      avatarConfig: p.avatarConfig,
      floor: p.floor,
      zone: p.zone,
      activeMallCar: p.activeMallCar,
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      pitch: p.pitch,
      moving: p.moving,
      connected: p.connected,
      isHost: p.sessionId === this.hostSessionId,
    };
  }

  serializePlayers() {
    const list = [];
    for (const p of this.players.values()) {
      list.push(this.serializePlayer(p));
    }
    return list;
  }

  buildWelcomePayload(player, profile = null) {
    return {
      sessionId: player.sessionId,
      roomId: this.roomId,
      roomCode: this.roomCode,
      isPrivate: this.isPrivate,
      maxClients: this.maxClients,
      hostSessionId: this.hostSessionId,
      guestToken: player.guestToken || null,
      profile: profile
        ? {
            nickname: profile.nickname,
            avatarPreset: profile.avatarPreset,
            avatarConfig: profile.avatarConfig,
            stay: profile.stay,
            room: profile.room,
            isMember: Boolean(player.isMember),
          }
        : null,
      player: this.serializePlayer(player),
      players: this.serializePlayers(),
      world: this.sim.snapshot(),
    };
  }

  _deduplicateNickname(baseNickname, usedNames) {
    let nickname = baseNickname;
    if (usedNames.has(nickname)) {
      for (let n = 2; n <= 99; n++) {
        const candidate = `${baseNickname}#${String(n).padStart(2, '0')}`;
        if (!usedNames.has(candidate)) {
          nickname = candidate;
          break;
        }
      }
    }
    return nickname;
  }

  onJoin(client, options = {}) {
    const usedNames = new Set();
    for (const existing of this.players.values()) {
      usedNames.add(existing.nickname);
    }

    let profile = null;
    let userId = null;
    let isMember = false;
    let guestToken = null;
    let nickname = generateNickname(usedNames);
    let avatarPreset = normalizeAvatarPreset(options?.avatarPreset);
    let avatarConfig = options?.avatarConfig
      ? normalizeAvatarConfig(options.avatarConfig, avatarPreset)
      : avatarConfigFromPreset(avatarPreset);

    const authUser =
      this.authRepo && typeof options?.authToken === 'string' && options.authToken
        ? this.authRepo.getUserBySessionToken(options.authToken)
        : null;

    if (authUser) {
      userId = authUser.id;
      isMember = true;
      profile = authUser;
      avatarPreset = authUser.avatarPreset;
      avatarConfig = authUser.avatarConfig || avatarConfigFromPreset(avatarPreset);
      if (options?.avatarConfig) {
        const nextCfg = normalizeAvatarConfig(options.avatarConfig, options?.avatarPreset ?? avatarPreset);
        profile = this.authRepo.updateProfile(authUser.id, {
          avatarPreset: nextCfg.preset,
          avatarConfig: nextCfg,
        }) || profile;
        avatarPreset = profile.avatarPreset;
        avatarConfig = profile.avatarConfig;
      }
      nickname = this._deduplicateNickname(profile.nickname, usedNames);
    } else if (this.profileRepo) {
      profile = this.profileRepo.issueOrLoad(options?.guestToken ?? null, {
        avatarPreset,
        avatarConfig: options?.avatarConfig ?? null,
      });
      if (
        options?.avatarConfig ||
        (options?.avatarPreset !== undefined &&
          Number.isInteger(Number(options.avatarPreset)) &&
          normalizeAvatarPreset(options.avatarPreset) !== profile.avatarPreset)
      ) {
        const nextPreset = normalizeAvatarPreset(options?.avatarPreset ?? profile.avatarPreset);
        const nextCfg = options?.avatarConfig
          ? normalizeAvatarConfig(options.avatarConfig, nextPreset)
          : avatarConfigFromPreset(nextPreset);
        profile = this.profileRepo.updateAvatar(profile.token, nextPreset, nextCfg) || profile;
      }
      guestToken = profile.token;
      avatarPreset = profile.avatarPreset;
      avatarConfig = profile.avatarConfig || avatarConfigFromPreset(avatarPreset);
      nickname = this._deduplicateNickname(profile.nickname, usedNames);
    }

    const player = {
      sessionId: client.sessionId,
      userId,
      isMember,
      guestToken,
      nickname,
      avatarPreset,
      avatarConfig,
      floor: 5,
      zone: 'lobby',
      activeMallCar: 'A',
      x: 0,
      y: 0,
      z: 2.65,
      yaw: 0,
      pitch: -0.12,
      moving: false,
      connected: true,
      lastPoseAt: Date.now(),
      cmdWindowStart: Date.now(),
      cmdCount: 0,
      lastCommAt: 0,
      lastReportAt: 0,
      lastSaveAt: 0,
      lastRallyAt: 0,
    };

    this.players.set(client.sessionId, player);
    this.ensureHost();
    if (this.roomCode) {
      this.registry.updateCount(this.roomCode, this.players.size);
    }

    client.send('welcome', this.buildWelcomePayload(player, profile));
    this.broadcast('playerJoined', { player: this.serializePlayer(player) }, { except: client });
  }

  onDrop(client) {
    this.clearClientObstructions(client.sessionId);
    const p = this.players.get(client.sessionId);
    if (p) {
      p.connected = false;
      this.broadcast('playerDisconnected', { sessionId: client.sessionId }, { except: client });
    }
    this.allowReconnection(client, RECONNECT_WINDOW_SECONDS);
  }

  onReconnect(client) {
    const p = this.players.get(client.sessionId);
    if (!p) return;
    p.connected = true;
    p.lastPoseAt = Date.now();
    let profile = null;
    if (p.userId && this.authRepo) {
      const row = this.authRepo.stmtFindById.get(p.userId);
      profile = this.authRepo.sanitizeUserForClient(row);
    } else if (this.profileRepo && p.guestToken) {
      profile = this.profileRepo.getByToken(p.guestToken);
    }
    client.send('welcome', this.buildWelcomePayload(p, profile));
    this.broadcast('playerUpdated', { player: this.serializePlayer(p) }, { except: client });
  }

  onLeave(client) {
    this.clearClientObstructions(client.sessionId);
    this.players.delete(client.sessionId);
    if (this.roomCode) {
      this.registry.updateCount(this.roomCode, this.players.size);
    }
    const hostChanged = this.ensureHost();
    this.broadcast('playerRemoved', { sessionId: client.sessionId });
    if (hostChanged) {
      this.broadcast('hostChanged', { hostSessionId: this.hostSessionId });
    }
  }

  onDispose() {
    if (this.roomCode) {
      this.registry.unregister(this.roomCode);
    }
  }
}
