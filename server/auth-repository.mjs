import crypto from 'node:crypto';
import { GuestRoom } from '../src/guest-room.js';
import { HotelStay, mergeStayShopState, sanitizePurchaseHistory } from '../src/hotel-stay.js';
import { avatarConfigFromPreset, normalizeAvatarConfig } from '../src/shared/avatar-config.js';
import { normalizeAvatarPreset } from '../src/shared/avatar-presets.js';
import { DEFAULT_OWNED_ITEMS } from '../src/shared/avatar-shop.js';
import { generateNickname } from '../src/shared/nicknames.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SESSION_TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;
const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_JSON_BYTES = 64 * 1024;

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

function sanitizeStayJson(existingStay, incomingStay) {
  if (!incomingStay || typeof incomingStay !== 'object') return null;
  const merged = mergeStayShopState(existingStay, incomingStay);
  if (!merged) return null;
  const serialized = JSON.stringify(merged);
  if (Buffer.byteLength(serialized, 'utf8') > MAX_JSON_BYTES) return null;
  return { merged, serialized };
}

function sanitizeRoomJson(room) {
  if (!room || typeof room !== 'object') return null;
  const model = new GuestRoom(null);
  model.loadJSON(room);
  const serialized = JSON.stringify(model.toJSON());
  if (Buffer.byteLength(serialized, 'utf8') > MAX_JSON_BYTES) return null;
  return serialized;
}

export function normalizeEmail(email) {
  if (typeof email !== 'string') return null;
  const trimmed = email.trim().toLowerCase();
  if (trimmed.length < 5 || trimmed.length > 254 || !EMAIL_RE.test(trimmed)) return null;
  return trimmed;
}

export function sanitizeNickname(raw, fallback = null) {
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/[\x00-\x1f\x7f<>]/g, '').trim().slice(0, 16);
    if (cleaned.length >= 2) return cleaned;
  }
  return fallback || generateNickname();
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexDigest] = parts;
  if (!salt || !hexDigest) return false;
  try {
    const expected = Buffer.from(hexDigest, 'hex');
    const actual = crypto.scryptSync(password, salt, 64);
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

/**
 * SQLite-backed Member Authentication, Session, and Persistent Avatar/Progress Repository.
 */
export class AuthRepository {
  constructor(db) {
    this.db = db;
    this.stmtFindById = db.prepare('SELECT * FROM users WHERE id = ?');
    this.stmtFindByEmail = db.prepare('SELECT * FROM users WHERE email = ?');
    this.stmtFindByGoogleSub = db.prepare('SELECT * FROM users WHERE google_sub = ?');
    this.stmtInsertUser = db.prepare(`
      INSERT INTO users (
        id, email, password_hash, google_sub, google_email, google_picture,
        nickname, avatar_preset, avatar_config_json, stay_json, room_json,
        created_at, updated_at, last_login_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    this.stmtUpdateLogin = db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?');
    this.stmtLinkGoogle = db.prepare(`
      UPDATE users
      SET google_sub = ?, google_email = ?, google_picture = ?, updated_at = ?, last_login_at = ?
      WHERE id = ?
    `);
    this.stmtUpdateProfile = db.prepare(`
      UPDATE users
      SET nickname = ?, avatar_preset = ?, avatar_config_json = ?, stay_json = ?, room_json = ?, updated_at = ?
      WHERE id = ?
    `);
    this.stmtInsertSession = db.prepare(`
      INSERT INTO auth_sessions (token, user_id, created_at, expires_at, last_used_at)
      VALUES (?, ?, ?, ?, ?)
    `);
    this.stmtGetSession = db.prepare(`
      SELECT s.token AS session_token, s.expires_at, u.*
      FROM auth_sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token = ?
    `);
    this.stmtTouchSession = db.prepare('UPDATE auth_sessions SET last_used_at = ? WHERE token = ?');
    this.stmtDeleteSession = db.prepare('DELETE FROM auth_sessions WHERE token = ?');
    this.stmtDeleteExpiredSessions = db.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?');
    this.stmtCountUsers = db.prepare('SELECT COUNT(*) AS count FROM users');
    this.stmtInsertPurchase = db.prepare(`
      INSERT OR IGNORE INTO avatar_purchases (
        id, owner_type, owner_id, item_key, category, item_id, label, price, shop_name, purchased_at
      ) VALUES (?, 'user', ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    this.stmtGetPurchases = db.prepare(`
      SELECT id, item_key, category, item_id, label, price, shop_name, purchased_at
      FROM avatar_purchases
      WHERE owner_type = 'user' AND owner_id = ?
      ORDER BY purchased_at DESC
      LIMIT 200
    `);
  }

  _syncPurchases(userId, records = []) {
    if (!userId || !Array.isArray(records) || records.length === 0) return;
    for (const r of records) {
      if (!r?.id || !r?.itemKey) continue;
      this.stmtInsertPurchase.run(
        r.id,
        userId,
        r.itemKey,
        r.category,
        r.itemId,
        r.label,
        r.price ?? 0,
        r.shopName || '',
        r.purchasedAt || 0
      );
    }
  }

  _hydrateStay(userId, parsedStay) {
    const rows = userId ? this.stmtGetPurchases.all(userId) : [];
    if (!parsedStay && rows.length === 0) return null;
    const dbHistory = rows.map((r) => ({
      id: r.id,
      itemKey: r.item_key,
      category: r.category,
      itemId: r.item_id,
      label: r.label,
      price: r.price,
      shopName: r.shop_name,
      purchasedAt: r.purchased_at,
    }));
    const base = parsedStay ? { ...parsedStay } : new HotelStay().toJSON();
    const combinedHistory = sanitizePurchaseHistory([...(base.purchaseHistory || []), ...dbHistory]);
    const ownedSet = new Set(Array.isArray(base.ownedAvatarItems) ? base.ownedAvatarItems : DEFAULT_OWNED_ITEMS);
    for (const rec of combinedHistory) {
      ownedSet.add(rec.itemKey);
    }
    base.purchaseHistory = combinedHistory;
    base.ownedAvatarItems = [...ownedSet];
    return base;
  }

  countUsers() {
    return Number(this.stmtCountUsers.get()?.count || 0);
  }

  sanitizeUserForClient(row) {
    if (!row) return null;
    const preset = normalizeAvatarPreset(row.avatar_preset);
    const parsedCfg = parseStoredJson(row.avatar_config_json);
    const avatarConfig = parsedCfg ? normalizeAvatarConfig(parsedCfg, preset) : avatarConfigFromPreset(preset);
    return {
      id: row.id,
      email: row.email || row.google_email || null,
      googleLinked: Boolean(row.google_sub),
      googleEmail: row.google_email || null,
      googlePicture: row.google_picture || null,
      nickname: row.nickname,
      avatarPreset: preset,
      avatarConfig,
      stay: this._hydrateStay(row.id, parseStoredJson(row.stay_json)),
      room: parseStoredJson(row.room_json),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lastLoginAt: row.last_login_at,
    };
  }

  registerWithPassword({
    email,
    password,
    nickname = null,
    avatarPreset = 0,
    avatarConfig = null,
    stay = null,
    room = null,
    guestProfile = null,
  } = {}) {
    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail) {
      return { ok: false, status: 400, error: '올바른 이메일 주소를 입력해 주세요.' };
    }
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return { ok: false, status: 400, error: '비밀번호는 8자 이상 128자 이하로 입력해 주세요.' };
    }
    if (this.stmtFindByEmail.get(cleanEmail)) {
      return { ok: false, status: 409, error: '이미 가입된 이메일 주소입니다.' };
    }

    const now = Date.now();
    const id = crypto.randomUUID();
    const passwordHash = hashPassword(password);
    const basePreset = normalizeAvatarPreset(
      avatarPreset !== undefined ? avatarPreset : guestProfile?.avatarPreset ?? 0
    );
    const resolvedConfig = avatarConfig
      ? normalizeAvatarConfig(avatarConfig, basePreset)
      : guestProfile?.avatarConfig
        ? normalizeAvatarConfig(guestProfile.avatarConfig, basePreset)
        : avatarConfigFromPreset(basePreset);
    const cleanNickname = sanitizeNickname(nickname, guestProfile?.nickname || generateNickname());
    const stayRes = sanitizeStayJson(guestProfile?.stay ?? null, stay ?? guestProfile?.stay);
    const stayJson = stayRes?.serialized ?? '{}';
    const roomJson = sanitizeRoomJson(room ?? guestProfile?.room) ?? '{}';

    this.stmtInsertUser.run(
      id,
      cleanEmail,
      passwordHash,
      null,
      null,
      null,
      cleanNickname,
      resolvedConfig.preset,
      JSON.stringify(resolvedConfig),
      stayJson,
      roomJson,
      now,
      now,
      now
    );

    if (stayRes?.merged?.purchaseHistory?.length) {
      this._syncPurchases(id, stayRes.merged.purchaseHistory);
    }

    const row = this.stmtFindById.get(id);
    return { ok: true, user: this.sanitizeUserForClient(row) };
  }

  loginWithPassword({ email, password } = {}) {
    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail || typeof password !== 'string' || !password) {
      return { ok: false, status: 400, error: '이메일과 비밀번호를 입력해 주세요.' };
    }
    const row = this.stmtFindByEmail.get(cleanEmail);
    if (!row || !row.password_hash || !verifyPassword(password, row.password_hash)) {
      return { ok: false, status: 401, error: '이메일 또는 비밀번호가 올바르지 않습니다.' };
    }
    const now = Date.now();
    this.stmtUpdateLogin.run(now, row.id);
    return { ok: true, user: this.sanitizeUserForClient({ ...row, last_login_at: now }) };
  }

  upsertGoogleUser({
    sub,
    email = null,
    emailVerified = false,
    name = null,
    picture = null,
    guestProfile = null,
  } = {}) {
    if (typeof sub !== 'string' || !sub.trim()) {
      return { ok: false, status: 400, error: 'Google 계정 식별자가 유효하지 않습니다.' };
    }
    const now = Date.now();
    const cleanEmail = normalizeEmail(email);
    const cleanPicture = typeof picture === 'string' && picture.startsWith('https://') ? picture.slice(0, 512) : null;

    let existing = this.stmtFindByGoogleSub.get(sub);
    if (!existing && cleanEmail && emailVerified) {
      existing = this.stmtFindByEmail.get(cleanEmail);
    }

    if (existing) {
      this.stmtLinkGoogle.run(sub, cleanEmail, cleanPicture, now, now, existing.id);
      let updated = this.stmtFindById.get(existing.id);

      // If existing user has empty stay/room progress and guestProfile has progress, merge it safely
      const existingStay = parseStoredJson(updated.stay_json);
      const hasExistingStay = Boolean(existingStay);
      const hasGuestStay = Boolean(guestProfile?.stay);
      if (!hasExistingStay && hasGuestStay) {
        const stayRes = sanitizeStayJson(existingStay, guestProfile.stay);
        const stayJson = stayRes?.serialized ?? updated.stay_json;
        const roomJson = sanitizeRoomJson(guestProfile.room) ?? updated.room_json;
        this.stmtUpdateProfile.run(
          updated.nickname,
          updated.avatar_preset,
          updated.avatar_config_json,
          stayJson,
          roomJson,
          now,
          updated.id
        );
        if (stayRes?.merged?.purchaseHistory?.length) {
          this._syncPurchases(updated.id, stayRes.merged.purchaseHistory);
        }
        updated = this.stmtFindById.get(updated.id);
      }

      return { ok: true, isNew: false, user: this.sanitizeUserForClient(updated) };
    }

    const id = crypto.randomUUID();
    const basePreset = normalizeAvatarPreset(guestProfile?.avatarPreset ?? 0);
    const resolvedConfig = guestProfile?.avatarConfig
      ? normalizeAvatarConfig(guestProfile.avatarConfig, basePreset)
      : avatarConfigFromPreset(basePreset);
    const cleanNickname = sanitizeNickname(name, guestProfile?.nickname || generateNickname());
    const stayRes = sanitizeStayJson(null, guestProfile?.stay);
    const stayJson = stayRes?.serialized ?? '{}';
    const roomJson = sanitizeRoomJson(guestProfile?.room) ?? '{}';

    this.stmtInsertUser.run(
      id,
      cleanEmail,
      null,
      sub,
      cleanEmail,
      cleanPicture,
      cleanNickname,
      resolvedConfig.preset,
      JSON.stringify(resolvedConfig),
      stayJson,
      roomJson,
      now,
      now,
      now
    );

    if (stayRes?.merged?.purchaseHistory?.length) {
      this._syncPurchases(id, stayRes.merged.purchaseHistory);
    }

    const created = this.stmtFindById.get(id);
    return { ok: true, isNew: true, user: this.sanitizeUserForClient(created) };
  }

  createSession(userId, ttlMs = DEFAULT_SESSION_TTL_MS) {
    const now = Date.now();
    this.stmtDeleteExpiredSessions.run(now);
    const token = crypto.randomBytes(32).toString('base64url');
    const expiresAt = now + Math.max(60_000, Number(ttlMs) || DEFAULT_SESSION_TTL_MS);
    this.stmtInsertSession.run(token, userId, now, expiresAt, now);
    return { token, expiresAt };
  }

  getUserBySessionToken(token) {
    if (typeof token !== 'string' || !SESSION_TOKEN_RE.test(token)) return null;
    const row = this.stmtGetSession.get(token);
    if (!row) return null;
    const now = Date.now();
    if (Number(row.expires_at) <= now) {
      this.stmtDeleteSession.run(token);
      return null;
    }
    this.stmtTouchSession.run(now, token);
    return this.sanitizeUserForClient(row);
  }

  deleteSession(token) {
    if (typeof token !== 'string' || !token) return false;
    const info = this.stmtDeleteSession.run(token);
    return Number(info?.changes || 0) > 0;
  }

  updateProfile(userId, { nickname = undefined, avatarPreset = undefined, avatarConfig = undefined, stay = undefined, room = undefined } = {}) {
    const existing = this.stmtFindById.get(userId);
    if (!existing) return null;
    const now = Date.now();
    const nextNickname = nickname !== undefined ? sanitizeNickname(nickname, existing.nickname) : existing.nickname;
    const nextPreset =
      avatarPreset !== undefined ? normalizeAvatarPreset(avatarPreset) : normalizeAvatarPreset(existing.avatar_preset);

    let nextCfgJson = existing.avatar_config_json || '{}';
    if (avatarConfig !== undefined) {
      const normalized = normalizeAvatarConfig(avatarConfig, nextPreset);
      const serialized = JSON.stringify(normalized);
      if (Buffer.byteLength(serialized, 'utf8') <= MAX_JSON_BYTES) {
        nextCfgJson = serialized;
      }
    } else if (avatarPreset !== undefined && (!nextCfgJson || nextCfgJson === '{}')) {
      nextCfgJson = JSON.stringify(avatarConfigFromPreset(nextPreset));
    }

    const existingStay = parseStoredJson(existing.stay_json);
    const stayRes = stay !== undefined ? sanitizeStayJson(existingStay, stay) : null;
    const nextStayJson = stayRes ? stayRes.serialized : existing.stay_json;
    const nextRoomJson = room !== undefined ? (sanitizeRoomJson(room) ?? existing.room_json) : existing.room_json;

    this.stmtUpdateProfile.run(nextNickname, nextPreset, nextCfgJson, nextStayJson, nextRoomJson, now, userId);
    if (stayRes?.merged?.purchaseHistory?.length) {
      this._syncPurchases(userId, stayRes.merged.purchaseHistory);
    }
    return this.sanitizeUserForClient(this.stmtFindById.get(userId));
  }
}
