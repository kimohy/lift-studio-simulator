import crypto from 'node:crypto';
import { GuestRoom } from '../src/guest-room.js';
import { HotelStay } from '../src/hotel-stay.js';
import { normalizeAvatarPreset } from '../src/shared/avatar-presets.js';
import { generateNickname } from '../src/shared/nicknames.js';

const TOKEN_RE = /^[A-Za-z0-9_-]{24,64}$/;
const MAX_JSON_BYTES = 32 * 1024;

function parseStoredJson(raw) {
  if (typeof raw !== 'string' || !raw || raw === '{}') return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return Object.keys(parsed).length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function sanitizeStay(stay) {
  if (!stay || typeof stay !== 'object') return null;
  const model = new HotelStay();
  model.loadJSON(stay);
  const serialized = JSON.stringify(model.toJSON());
  if (Buffer.byteLength(serialized, 'utf8') > MAX_JSON_BYTES) return null;
  return serialized;
}

function sanitizeRoom(room) {
  if (!room || typeof room !== 'object') return null;
  const model = new GuestRoom(null);
  model.loadJSON(room);
  const serialized = JSON.stringify(model.toJSON());
  if (Buffer.byteLength(serialized, 'utf8') > MAX_JSON_BYTES) return null;
  return serialized;
}

/**
 * SQLite-backed guest token, generated nickname, avatar preset, and stay/room progress store.
 */
export class ProfileRepository {
  constructor(db) {
    this.db = db;
    this.stmtGet = db.prepare(
      'SELECT token, nickname, avatar_preset, stay_json, room_json, created_at, updated_at, last_seen_at FROM guest_profiles WHERE token = ?'
    );
    this.stmtTouch = db.prepare('UPDATE guest_profiles SET last_seen_at = ? WHERE token = ?');
    this.stmtInsert = db.prepare(
      'INSERT INTO guest_profiles (token, nickname, avatar_preset, stay_json, room_json, created_at, updated_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    this.stmtUpdateAvatar = db.prepare(
      'UPDATE guest_profiles SET avatar_preset = ?, updated_at = ?, last_seen_at = ? WHERE token = ?'
    );
    this.stmtSave = db.prepare(
      'UPDATE guest_profiles SET avatar_preset = ?, stay_json = ?, room_json = ?, updated_at = ?, last_seen_at = ? WHERE token = ?'
    );
    this.stmtCount = db.prepare('SELECT COUNT(*) AS count FROM guest_profiles');
  }

  count() {
    return Number(this.stmtCount.get()?.count || 0);
  }

  isValidToken(token) {
    return typeof token === 'string' && TOKEN_RE.test(token);
  }

  _rowToProfile(row, isNew = false) {
    if (!row) return null;
    return {
      token: row.token,
      nickname: row.nickname,
      avatarPreset: normalizeAvatarPreset(row.avatar_preset),
      stay: parseStoredJson(row.stay_json),
      room: parseStoredJson(row.room_json),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lastSeenAt: row.last_seen_at,
      isNew,
    };
  }

  getByToken(token) {
    if (!this.isValidToken(token)) return null;
    const row = this.stmtGet.get(token);
    return this._rowToProfile(row, false);
  }

  issueOrLoad(token = null, { avatarPreset = 0 } = {}) {
    const now = Date.now();
    if (this.isValidToken(token)) {
      const existing = this.stmtGet.get(token);
      if (existing) {
        this.stmtTouch.run(now, existing.token);
        return this._rowToProfile({ ...existing, last_seen_at: now }, false);
      }
    }

    const newToken = crypto.randomBytes(24).toString('base64url');
    const nickname = generateNickname();
    const preset = normalizeAvatarPreset(avatarPreset);
    this.stmtInsert.run(newToken, nickname, preset, '{}', '{}', now, now, now);

    return {
      token: newToken,
      nickname,
      avatarPreset: preset,
      stay: null,
      room: null,
      createdAt: now,
      updatedAt: now,
      lastSeenAt: now,
      isNew: true,
    };
  }

  updateAvatar(token, avatarPreset) {
    if (!this.isValidToken(token)) return null;
    const existing = this.stmtGet.get(token);
    if (!existing) return null;
    const now = Date.now();
    const preset = normalizeAvatarPreset(avatarPreset);
    this.stmtUpdateAvatar.run(preset, now, now, token);
    return this._rowToProfile({ ...existing, avatar_preset: preset, updated_at: now, last_seen_at: now }, false);
  }

  saveProgress(token, { avatarPreset = undefined, stay = undefined, room = undefined } = {}) {
    if (!this.isValidToken(token)) return null;
    const existing = this.stmtGet.get(token);
    if (!existing) return null;

    const now = Date.now();
    const nextPreset = avatarPreset !== undefined ? normalizeAvatarPreset(avatarPreset) : normalizeAvatarPreset(existing.avatar_preset);
    const nextStayJson = stay !== undefined ? (sanitizeStay(stay) ?? existing.stay_json) : existing.stay_json;
    const nextRoomJson = room !== undefined ? (sanitizeRoom(room) ?? existing.room_json) : existing.room_json;

    this.stmtSave.run(nextPreset, nextStayJson, nextRoomJson, now, now, token);
    return this._rowToProfile(
      {
        ...existing,
        avatar_preset: nextPreset,
        stay_json: nextStayJson,
        room_json: nextRoomJson,
        updated_at: now,
        last_seen_at: now,
      },
      false
    );
  }
}
