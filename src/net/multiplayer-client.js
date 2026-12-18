import { Client, CloseCode } from '@colyseus/sdk';
import { normalizeAvatarConfig, serializeAvatarConfigKey } from '../shared/avatar-config.js';
import { normalizeAvatarPreset } from '../shared/avatar-presets.js';
import { getEmote, getPhrase, getReportReason, getTourSpot } from '../shared/phrases.js';

export const RECONNECT_STORAGE_KEY = 'liftStudio.reconnect.v1';
const MAX_FEED_ITEMS = 40;
const COMM_COOLDOWN_MS = 2000;

function defaultWsEndpoint() {
  if (typeof window === 'undefined' || !window.location) return 'ws://localhost:4173';
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}`;
}

function wsToHttpBase(wsUrl) {
  return String(wsUrl).replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:').replace(/\/+$/, '');
}

/**
 * Colyseus client wrapper handling quick-join, private code rooms,
 * pose throttling, world snapshot sync, and 30s automatic reconnection.
 */
export class MultiplayerClient {
  constructor({
    endpoint = null,
    onStateChange = null,
    onWorldSnapshot = null,
    onPlayersChange = null,
    onNotice = null,
    onCommEvent = null,
    onFeedChange = null,
    onProfileLoaded = null,
    onTourRally = null,
  } = {}) {
    this.endpoint = endpoint;
    this.onStateChange = onStateChange;
    this.onWorldSnapshot = onWorldSnapshot;
    this.onPlayersChange = onPlayersChange;
    this.onNotice = onNotice;
    this.onCommEvent = onCommEvent;
    this.onFeedChange = onFeedChange;
    this.onProfileLoaded = onProfileLoaded;
    this.onTourRally = onTourRally;

    this.client = null;
    this.room = null;
    this.sessionId = null;
    this.roomId = null;
    this.roomCode = null;
    this.guestToken = null;
    this.hostSessionId = null;
    this.isPrivate = false;
    this.maxClients = 10;
    this.selfPlayer = null;
    this.players = new Map();
    this.remotePlayers = new Map();
    this.mutedSessionIds = new Set();
    this.feed = [];
    this.status = 'offline';
    this._reconnectStop = false;
    this._reconnecting = false;
    this._lastPoseSentAt = 0;
    this._lastPose = null;
    this._lastClientCommAt = 0;
    this._commSeq = 1;
    this._pendingComm = new Map();
  }

  getEndpoint() {
    return this.endpoint || defaultWsEndpoint();
  }

  ensureClient() {
    const ep = this.getEndpoint();
    if (!this.client) {
      this.client = new Client(ep);
    }
    return this.client;
  }

  setStatus(status, detail = null) {
    this.status = status;
    this.onStateChange?.(status, detail);
  }

  saveReconnectToken(room) {
    try {
      if (typeof sessionStorage === 'undefined' || !room?.reconnectionToken) return;
      sessionStorage.setItem(
        RECONNECT_STORAGE_KEY,
        JSON.stringify({
          reconnectionToken: room.reconnectionToken,
          roomCode: this.roomCode,
          isPrivate: this.isPrivate,
          savedAt: Date.now(),
        })
      );
    } catch {}
  }

  clearReconnectToken() {
    try {
      sessionStorage?.removeItem?.(RECONNECT_STORAGE_KEY);
    } catch {}
  }

  readReconnectToken() {
    try {
      if (typeof sessionStorage === 'undefined') return null;
      const raw = sessionStorage.getItem(RECONNECT_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.reconnectionToken !== 'string' || !parsed.reconnectionToken) {
        return null;
      }
      return {
        reconnectionToken: parsed.reconnectionToken,
        roomCode: parsed.roomCode || null,
        isPrivate: Boolean(parsed.isPrivate),
        savedAt: Number(parsed.savedAt) || 0,
      };
    } catch {
      return null;
    }
  }

  async tryResumeFromStorage({ expectedRoomCode = null, maxAgeMs = 28000 } = {}) {
    const saved = this.readReconnectToken();
    if (!saved) return null;
    if (!saved.savedAt || Date.now() - saved.savedAt > maxAgeMs) {
      this.clearReconnectToken();
      return null;
    }
    if (expectedRoomCode && saved.roomCode && saved.roomCode !== expectedRoomCode) {
      return null;
    }

    await this.leave({ silent: true });
    this._reconnectStop = false;
    this.setStatus('reconnecting', '이전 멀티세션에 재연결하는 중...');
    try {
      const room = await this.ensureClient().reconnect(saved.reconnectionToken);
      if (this._reconnectStop) {
        await room.leave(true).catch(() => {});
        return null;
      }
      this._attachRoom(room);
      return room;
    } catch {
      this.clearReconnectToken();
      this.setStatus('offline');
      return null;
    }
  }

  async quickJoin(avatarPreset = 0, guestToken = null, { avatarConfig = null, authToken = null } = {}) {
    await this.leave({ silent: true });
    this._reconnectStop = false;
    this.setStatus('connecting', '공개 세션에 입장하는 중...');
    const client = this.ensureClient();
    const room = await client.joinOrCreate('lift', {
      avatarPreset: normalizeAvatarPreset(avatarPreset),
      avatarConfig: avatarConfig ? normalizeAvatarConfig(avatarConfig, avatarPreset) : undefined,
      guestToken: guestToken || undefined,
      authToken: authToken || undefined,
      private: false,
    });
    this._attachRoom(room);
    return room;
  }

  async createPrivateRoom(avatarPreset = 0, guestToken = null, { avatarConfig = null, authToken = null } = {}) {
    await this.leave({ silent: true });
    this._reconnectStop = false;
    this.setStatus('connecting', '비공개 방을 생성하는 중...');
    const client = this.ensureClient();
    const room = await client.create('lift', {
      avatarPreset: normalizeAvatarPreset(avatarPreset),
      avatarConfig: avatarConfig ? normalizeAvatarConfig(avatarConfig, avatarPreset) : undefined,
      guestToken: guestToken || undefined,
      authToken: authToken || undefined,
      private: true,
    });
    this._attachRoom(room);
    return room;
  }

  async joinByCode(code, avatarPreset = 0, guestToken = null, { avatarConfig = null, authToken = null } = {}) {
    const cleaned = String(code ?? '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    if (cleaned.length !== 6) {
      throw new Error('6자리 방 코드를 입력해 주세요.');
    }

    await this.leave({ silent: true });
    this._reconnectStop = false;
    this.setStatus('connecting', `코드 ${cleaned} 세션을 찾는 중...`);

    const base = wsToHttpBase(this.getEndpoint());
    const resp = await fetch(`${base}/api/rooms/resolve?code=${encodeURIComponent(cleaned)}`);
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.roomId) {
      this.setStatus('offline');
      throw new Error(data?.error || '해당 코드의 방을 찾을 수 없습니다.');
    }

    const client = this.ensureClient();
    const room = await client.joinById(data.roomId, {
      avatarPreset: normalizeAvatarPreset(avatarPreset),
      avatarConfig: avatarConfig ? normalizeAvatarConfig(avatarConfig, avatarPreset) : undefined,
      guestToken: guestToken || undefined,
      authToken: authToken || undefined,
    });
    this._attachRoom(room);
    return room;
  }

  setAvatar(preset, config = null) {
    if (!this.room || this.status !== 'connected') return;
    const normalizedPreset = normalizeAvatarPreset(preset ?? config?.preset ?? 0);
    this.room.send('setAvatar', {
      preset: normalizedPreset,
      config: config ? normalizeAvatarConfig(config, normalizedPreset) : undefined,
    });
  }

  saveProfile({ stay = undefined, room = undefined, avatarPreset = undefined, avatarConfig = undefined, force = false } = {}) {
    if (!this.room || !['connected', 'connecting', 'reconnecting'].includes(this.status)) return false;
    this.room.send('saveProfile', { stay, room, avatarPreset, avatarConfig, force: Boolean(force) });
    return true;
  }

  async flushProfileHttp({
    token = this.guestToken,
    stay = undefined,
    room = undefined,
    avatarPreset = undefined,
    avatarConfig = undefined,
    keepalive = false,
  } = {}) {
    if (!token) return false;
    try {
      const base = wsToHttpBase(this.getEndpoint());
      const resp = await fetch(`${base}/api/profile/save`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Guest-Token': token,
        },
        body: JSON.stringify({ avatarPreset, avatarConfig, stay, room }),
        keepalive: Boolean(keepalive),
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  getVisibleFeed() {
    return this.feed.filter((item) => !this.mutedSessionIds.has(item.sessionId));
  }

  isMuted(sessionId) {
    return this.mutedSessionIds.has(sessionId);
  }

  toggleMute(sessionId) {
    if (!sessionId || sessionId === this.sessionId) return false;
    if (this.mutedSessionIds.has(sessionId)) {
      this.mutedSessionIds.delete(sessionId);
    } else {
      this.mutedSessionIds.add(sessionId);
    }
    this.onFeedChange?.(this.getVisibleFeed());
    this._emitPlayers();
    return this.mutedSessionIds.has(sessionId);
  }

  getCommCooldownRemainingMs() {
    const elapsed = Date.now() - this._lastClientCommAt;
    return Math.max(0, COMM_COOLDOWN_MS - elapsed);
  }

  sendPhrase(phraseId) {
    if (!this.room || this.status !== 'connected') {
      return { ok: false, error: 'not_connected' };
    }
    const phrase = getPhrase(phraseId);
    if (!phrase) {
      return { ok: false, error: 'invalid_phrase' };
    }
    const remaining = this.getCommCooldownRemainingMs();
    if (remaining > 0) {
      return { ok: false, error: 'rate_limited', retryAfterMs: remaining };
    }
    this._lastClientCommAt = Date.now();
    this.room.send('phrase', { phraseId: phrase.id });
    return { ok: true, phraseId: phrase.id };
  }

  sendEmote(emoteId) {
    if (!this.room || this.status !== 'connected') {
      return { ok: false, error: 'not_connected' };
    }
    const emote = getEmote(emoteId);
    if (!emote) {
      return { ok: false, error: 'invalid_emote' };
    }
    const remaining = this.getCommCooldownRemainingMs();
    if (remaining > 0) {
      return { ok: false, error: 'rate_limited', retryAfterMs: remaining };
    }
    this._lastClientCommAt = Date.now();
    this.room.send('emote', { emoteId: emote.id });
    return { ok: true, emoteId: emote.id };
  }

  reportPlayer(targetSessionId, reasonId) {
    if (!this.room || this.status !== 'connected') {
      return Promise.resolve({ ok: false, error: 'not_connected' });
    }
    if (!targetSessionId || targetSessionId === this.sessionId) {
      return Promise.resolve({ ok: false, error: 'invalid_target' });
    }
    if (!getReportReason(reasonId)) {
      return Promise.resolve({ ok: false, error: 'invalid_reason' });
    }
    const reqId = `comm_${this._commSeq++}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this._pendingComm.delete(reqId);
        resolve({ ok: false, error: 'timeout' });
      }, 5000);
      this._pendingComm.set(reqId, (result) => {
        clearTimeout(timer);
        resolve(result);
      });
      this.room.send('report', { targetSessionId, reasonId, reqId });
    });
  }

  get isHost() {
    return Boolean(this.sessionId && this.hostSessionId && this.sessionId === this.hostSessionId);
  }

  sendTourRally(spotId) {
    if (!this.room || this.status !== 'connected') {
      return Promise.resolve({ ok: false, error: 'not_connected' });
    }
    const spot = getTourSpot(spotId);
    if (!spot) {
      return Promise.resolve({ ok: false, error: 'invalid_spot' });
    }
    const reqId = `comm_${this._commSeq++}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this._pendingComm.delete(reqId);
        resolve({ ok: false, error: 'timeout' });
      }, 5000);
      this._pendingComm.set(reqId, (result) => {
        clearTimeout(timer);
        resolve(result);
      });
      this.room.send('tourRally', { spotId: spot.id, reqId });
    });
  }

  _pushFeedItem(item) {
    this.feed.push(item);
    if (this.feed.length > MAX_FEED_ITEMS) {
      this.feed.splice(0, this.feed.length - MAX_FEED_ITEMS);
    }
    this.onFeedChange?.(this.getVisibleFeed());
  }

  sendPose(player, controller, mallController = null, mallControllerB = null, isMoving = false, force = false) {
    if (!this.room || this.status !== 'connected' || !player) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!force && now - this._lastPoseSentAt < 66) return;

    const y = player.groundY(controller, mallController, mallControllerB);
    const next = {
      x: Number(player.x) || 0,
      y: Number(y) || 0,
      z: Number(player.z) || 0,
      yaw: Number(player.yaw) || 0,
      pitch: Number(player.pitch) || 0,
      floor: Number.isInteger(player.floor) ? player.floor : 5,
      zone: player.zone || 'lobby',
      activeMallCar: player.activeMallCar === 'B' ? 'B' : 'A',
      moving: Boolean(isMoving),
      fastTravel: Boolean(force),
    };

    const prev = this._lastPose;
    if (
      !force &&
      prev &&
      now - this._lastPoseSentAt < 1000 &&
      Math.abs(next.x - prev.x) < 0.004 &&
      Math.abs(next.y - prev.y) < 0.004 &&
      Math.abs(next.z - prev.z) < 0.004 &&
      Math.abs(next.yaw - prev.yaw) < 0.01 &&
      Math.abs(next.pitch - prev.pitch) < 0.01 &&
      next.floor === prev.floor &&
      next.zone === prev.zone &&
      next.moving === prev.moving
    ) {
      return;
    }

    this._lastPoseSentAt = now;
    this._lastPose = next;
    this.room.send('pose', next);
  }

  async leave({ silent = false } = {}) {
    this._reconnectStop = true;
    this._reconnecting = false;
    this.clearReconnectToken();
    const activeRoom = this.room;
    this.room = null;
    this.sessionId = null;
    this.roomId = null;
    this.roomCode = null;
    this.hostSessionId = null;
    this.isPrivate = false;
    this.selfPlayer = null;
    this.players.clear();
    this.remotePlayers.clear();
    this.mutedSessionIds.clear();
    this.feed = [];
    for (const cb of this._pendingComm.values()) {
      cb({ ok: false, error: 'left' });
    }
    this._pendingComm.clear();
    this._lastPose = null;
    if (activeRoom) {
      try {
        await activeRoom.leave(true);
      } catch {}
    }
    this.onFeedChange?.([]);
    this.onPlayersChange?.(this.remotePlayers, this.players);
    if (!silent) {
      this.setStatus('offline');
    }
  }

  _syncPlayerMaps(list) {
    this.players.clear();
    this.remotePlayers.clear();
    if (!Array.isArray(list)) return;
    for (const p of list) {
      if (!p?.sessionId) continue;
      this.players.set(p.sessionId, p);
      if (p.sessionId === this.sessionId) {
        this.selfPlayer = p;
      } else {
        this.remotePlayers.set(p.sessionId, p);
      }
    }
  }

  _hasRosterChanged(list) {
    if (!Array.isArray(list) || list.length !== this.players.size) return true;
    for (const p of list) {
      const prev = p?.sessionId ? this.players.get(p.sessionId) : null;
      if (
        !prev ||
        prev.nickname !== p.nickname ||
        Boolean(prev.connected) !== Boolean(p.connected) ||
        Boolean(prev.isHost) !== Boolean(p.isHost) ||
        prev.avatarPreset !== p.avatarPreset ||
        serializeAvatarConfigKey(prev.avatarConfig, prev.avatarPreset) !==
          serializeAvatarConfigKey(p.avatarConfig, p.avatarPreset)
      ) {
        return true;
      }
    }
    return false;
  }

  _emitPlayers(meta = { posesOnly: false }) {
    this.onPlayersChange?.(this.remotePlayers, this.players, meta);
  }

  _attachRoom(room) {
    this._reconnectStop = false;
    this.room = room;
    this.sessionId = room.sessionId;
    this.roomId = room.roomId;
    this.saveReconnectToken(room);

    room.onMessage('welcome', (payload) => {
      if (!payload) return;
      this.sessionId = payload.sessionId || room.sessionId;
      this.roomId = payload.roomId || room.roomId;
      this.roomCode = payload.roomCode || null;
      this.isPrivate = Boolean(payload.isPrivate);
      this.maxClients = Number(payload.maxClients) || 10;
      this.hostSessionId = payload.hostSessionId || null;
      if (payload.guestToken) {
        this.guestToken = payload.guestToken;
      }
      this.selfPlayer = payload.player || null;
      this._syncPlayerMaps(payload.players);
      this.saveReconnectToken(room);
      if (payload.guestToken || payload.profile) {
        this.onProfileLoaded?.({ guestToken: payload.guestToken || this.guestToken, profile: payload.profile || null });
      }
      if (payload.world) {
        this.onWorldSnapshot?.(payload.world, { isInitial: true });
      }
      this._emitPlayers({ posesOnly: false });
      this.setStatus('connected', payload);
    });

    room.onMessage('state', (payload) => {
      if (!payload) return;
      if (payload.world) {
        this.onWorldSnapshot?.(payload.world, { isInitial: false });
      }
      if (Array.isArray(payload.players)) {
        const rosterChanged = this._hasRosterChanged(payload.players);
        this._syncPlayerMaps(payload.players);
        this._emitPlayers({ posesOnly: !rosterChanged });
      }
    });

    room.onMessage('poses', (payload) => {
      if (!payload || !Array.isArray(payload.players)) return;
      const rosterChanged = this._hasRosterChanged(payload.players);
      this._syncPlayerMaps(payload.players);
      this._emitPlayers({ posesOnly: !rosterChanged });
    });

    room.onMessage('playerJoined', ({ player } = {}) => {
      if (!player?.sessionId) return;
      this.players.set(player.sessionId, player);
      if (player.sessionId !== this.sessionId) {
        this.remotePlayers.set(player.sessionId, player);
        this.onNotice?.(`👋 [${player.nickname}] 님이 입장했습니다.`);
      }
      this._emitPlayers();
    });

    room.onMessage('playerUpdated', ({ player } = {}) => {
      if (!player?.sessionId) return;
      this.players.set(player.sessionId, player);
      if (player.sessionId === this.sessionId) {
        this.selfPlayer = player;
      } else {
        this.remotePlayers.set(player.sessionId, player);
      }
      this._emitPlayers();
    });

    room.onMessage('playerDisconnected', ({ sessionId } = {}) => {
      const p = this.players.get(sessionId);
      if (p) {
        p.connected = false;
        this._emitPlayers();
      }
    });

    room.onMessage('playerRemoved', ({ sessionId } = {}) => {
      const prev = this.players.get(sessionId);
      this.players.delete(sessionId);
      this.remotePlayers.delete(sessionId);
      if (prev && sessionId !== this.sessionId) {
        this.onNotice?.(`🚪 [${prev.nickname}] 님이 퇴장했습니다.`);
      }
      this._emitPlayers();
    });

    room.onMessage('phrase', (payload) => {
      if (!payload?.sessionId || this.mutedSessionIds.has(payload.sessionId)) return;
      const phrase = getPhrase(payload.phraseId);
      if (!phrase) return;
      const item = {
        kind: 'phrase',
        id: payload.id || `${payload.sessionId}:${Date.now()}`,
        sessionId: payload.sessionId,
        nickname: payload.nickname || this.players.get(payload.sessionId)?.nickname || '투숙객',
        phraseId: phrase.id,
        text: phrase.ko,
        at: payload.at || Date.now(),
        isSelf: payload.sessionId === this.sessionId,
      };
      this._pushFeedItem(item);
      this.onCommEvent?.(item);
    });

    room.onMessage('emote', (payload) => {
      if (!payload?.sessionId || this.mutedSessionIds.has(payload.sessionId)) return;
      const emote = getEmote(payload.emoteId);
      if (!emote) return;
      const item = {
        kind: 'emote',
        id: payload.id || `${payload.sessionId}:emote:${Date.now()}`,
        sessionId: payload.sessionId,
        nickname: payload.nickname || this.players.get(payload.sessionId)?.nickname || '투숙객',
        emoteId: emote.id,
        icon: emote.icon,
        label: emote.label,
        text: `${emote.icon} ${emote.label}`,
        durationMs: emote.durationMs,
        at: payload.at || Date.now(),
        isSelf: payload.sessionId === this.sessionId,
      };
      this._pushFeedItem(item);
      this.onCommEvent?.(item);
    });

    room.onMessage('hostChanged', ({ hostSessionId } = {}) => {
      this.hostSessionId = hostSessionId || null;
      for (const p of this.players.values()) {
        p.isHost = p.sessionId === this.hostSessionId;
      }
      if (this.hostSessionId === this.sessionId) {
        this.onNotice?.('👑 현재 멀티세션의 투어 호스트가 되었습니다.');
      }
      this._emitPlayers();
    });

    room.onMessage('tourRally', (payload) => {
      if (!payload?.spotId) return;
      const spot = getTourSpot(payload.spotId);
      if (!spot) return;
      const item = {
        kind: 'rally',
        id: payload.id || `rally:${Date.now()}`,
        sessionId: payload.sessionId || '',
        nickname: payload.nickname || '투어 호스트',
        spotId: spot.id,
        label: spot.label,
        text: `📣 ${spot.label} 장소로 투어 소집!`,
        at: payload.at || Date.now(),
        isSelf: payload.sessionId === this.sessionId,
      };
      this._pushFeedItem(item);
      this.onTourRally?.(item);
    });

    room.onMessage('commResult', ({ reqId, result } = {}) => {
      if (!reqId) return;
      const resolver = this._pendingComm.get(reqId);
      if (resolver) {
        this._pendingComm.delete(reqId);
        resolver(result);
      }
    });

    room.onLeave((code) => {
      if (this.room !== room) return;
      const isConsented = code === CloseCode.CONSENTED || code === 4000 || this._reconnectStop;
      if (isConsented) {
        this.room = null;
        this.clearReconnectToken();
        this.players.clear();
        this.remotePlayers.clear();
        this._emitPlayers();
        this.setStatus('offline');
        return;
      }
      this._startReconnectLoop(room.reconnectionToken);
    });
  }

  async _startReconnectLoop(token) {
    if (this._reconnecting || this._reconnectStop || !token) {
      this.room = null;
      this.setStatus('offline');
      return;
    }
    this._reconnecting = true;
    this.setStatus('reconnecting', '연결이 끊겨 30초 내 자동 재연결을 시도합니다...');
    const deadline = Date.now() + 30000;
    const client = this.ensureClient();

    while (!this._reconnectStop && Date.now() < deadline) {
      try {
        const reconnected = await client.reconnect(token);
        if (this._reconnectStop) {
          await reconnected.leave(true).catch(() => {});
          break;
        }
        this._reconnecting = false;
        this._attachRoom(reconnected);
        this.onNotice?.('🔄 멀티세션 연결이 복구되었습니다.');
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 2000));
      }
    }

    this._reconnecting = false;
    this.room = null;
    this.clearReconnectToken();
    this.players.clear();
    this.remotePlayers.clear();
    this._emitPlayers();
    this.setStatus('offline');
    this.onNotice?.('⚠️ 세션 연결이 종료되어 오프라인 모드로 전환되었습니다.');
  }
}
