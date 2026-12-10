import crypto from 'node:crypto';
import { GuestRoom } from '../src/guest-room.js';
import { HotelStay, mergeStayShopState, sanitizePurchaseHistory } from '../src/hotel-stay.js';
import { avatarConfigFromPreset, normalizeAvatarConfig } from '../src/shared/avatar-config.js';
import { normalizeAvatarPreset } from '../src/shared/avatar-presets.js';
import { DEFAULT_OWNED_ITEMS } from '../src/shared/avatar-shop.js';
import { generateNickname } from '../src/shared/nicknames.js';

const TOKEN_RE = /^[A-Za-z0-9_-]{24,64}$/;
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

function sanitizeAvatarConfigJson(config, fallbackPreset = 0) {
  const normalized = normalizeAvatarConfig(config, fallbackPreset);
  const serialized = JSON.stringify(normalized);
  if (Buffer.byteLength(serialized, 'utf8') > MAX_JSON_BYTES) return null;
  return { normalized, serialized };
}

function sanitizeStay(existingStay, incomingStay) {
  if (!incomingStay || typeof incomingStay !== 'object') return null;
  const merged = mergeStayShopState(existingStay, incomingStay);
  if (!merged) return null;
  const serialized = JSON.stringify(merged);
  if (Buffer.byteLength(serialized, 'utf8') > MAX_JSON_BYTES) return null;
  return { merged, serialized };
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
 * SQLite-backed guest token, generated nickname, avatar preset/config, and stay/room progress store.
 */
export class ProfileRepository {
  constructor(db) {
    this.db = db;
    this.stmtGet = db.prepare(
      'SELECT token, nickname, avatar_preset, avatar_config_json, stay_json, room_json, created_at, updated_at, last_seen_at FROM guest_profiles WHERE token = ?'
    );
    this.stmtTouch = db.prepare('UPDATE guest_profiles SET last_seen_at = ? WHERE token = ?');
    this.stmtInsert = db.prepare(
      'INSERT INTO guest_profiles (token, nickname, avatar_preset, avatar_config_json, stay_json, room_json, created_at, updated_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    this.stmtUpdateAvatar = db.prepare(
      'UPDATE guest_profiles SET avatar_preset = ?, avatar_config_json = ?, updated_at = ?, last_seen_at = ? WHERE token = ?'
    );
    this.stmtSave = db.prepare(
      'UPDATE guest_profiles SET avatar_preset = ?, avatar_config_json = ?, stay_json = ?, room_json = ?, updated_at = ?, last_seen_at = ? WHERE token = ?'
    );
    this.stmtCount = db.prepare('SELECT COUNT(*) AS count FROM guest_profiles');
    this.stmtInsertPurchase = db.prepare(`
      INSERT OR IGNORE INTO avatar_purchases (
        id, owner_type, owner_id, item_key, category, item_id, label, price, shop_name, purchased_at
      ) VALUES (?, 'guest', ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    this.stmtGetPurchases = db.prepare(`
      SELECT id, item_key, category, item_id, label, price, shop_name, purchased_at
      FROM avatar_purchases
      WHERE owner_type = 'guest' AND owner_id = ?
      ORDER BY purchased_at DESC
      LIMIT 200
    `);
  }

  _syncPurchases(token, records = []) {
    if (!token || !Array.isArray(records) || records.length === 0) return;
    for (const r of records) {
      if (!r?.id || !r?.itemKey) continue;
      this.stmtInsertPurchase.run(
        r.id,
        token,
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

  _hydrateStay(token, parsedStay) {
    const rows = token ? this.stmtGetPurchases.all(token) : [];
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

  count() {
    return Number(this.stmtCount.get()?.count || 0);
  }

  isValidToken(token) {
    return typeof token === 'string' && TOKEN_RE.test(token);
  }

  _rowToProfile(row, isNew = false) {
    if (!row) return null;
    const preset = normalizeAvatarPreset(row.avatar_preset);
    const parsedCfg = parseStoredJson(row.avatar_config_json);
    const avatarConfig = parsedCfg ? normalizeAvatarConfig(parsedCfg, preset) : avatarConfigFromPreset(preset);
    return {
      token: row.token,
      nickname: row.nickname,
      avatarPreset: preset,
      avatarConfig,
      stay: this._hydrateStay(row.token, parseStoredJson(row.stay_json)),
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

  issueOrLoad(token = null, { avatarPreset = 0, avatarConfig = null } = {}) {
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
    const cfg = avatarConfig
      ? normalizeAvatarConfig(avatarConfig, preset)
      : avatarConfigFromPreset(preset);
    const cfgJson = JSON.stringify(cfg);
    this.stmtInsert.run(newToken, nickname, preset, cfgJson, '{}', '{}', now, now, now);

    return {
      token: newToken,
      nickname,
      avatarPreset: preset,
      avatarConfig: cfg,
      stay: null,
      room: null,
      createdAt: now,
      updatedAt: now,
      lastSeenAt: now,
      isNew: true,
    };
  }

  updateAvatar(token, avatarPreset, avatarConfig = null) {
    if (!this.isValidToken(token)) return null;
    const existing = this.stmtGet.get(token);
    if (!existing) return null;
    const now = Date.now();
    const preset = normalizeAvatarPreset(avatarPreset);
    const nextCfg = avatarConfig
      ? normalizeAvatarConfig(avatarConfig, preset)
      : avatarConfigFromPreset(preset);
    const cfgJson = JSON.stringify(nextCfg);
    this.stmtUpdateAvatar.run(preset, cfgJson, now, now, token);
    return this._rowToProfile(
      { ...existing, avatar_preset: preset, avatar_config_json: cfgJson, updated_at: now, last_seen_at: now },
      false
    );
  }

  saveProgress(token, { avatarPreset = undefined, avatarConfig = undefined, stay = undefined, room = undefined } = {}) {
    if (!this.isValidToken(token)) return null;
    const existing = this.stmtGet.get(token);
    if (!existing) return null;

    const now = Date.now();
    const nextPreset =
      avatarPreset !== undefined ? normalizeAvatarPreset(avatarPreset) : normalizeAvatarPreset(existing.avatar_preset);
    let nextCfgJson = existing.avatar_config_json || '{}';
    if (avatarConfig !== undefined) {
      const sanitized = sanitizeAvatarConfigJson(avatarConfig, nextPreset);
      if (sanitized) nextCfgJson = sanitized.serialized;
    } else if (avatarPreset !== undefined && (!nextCfgJson || nextCfgJson === '{}')) {
      nextCfgJson = JSON.stringify(avatarConfigFromPreset(nextPreset));
    }
    const existingStay = parseStoredJson(existing.stay_json);
    const stayResult = stay !== undefined ? sanitizeStay(existingStay, stay) : null;
    const nextStayJson = stayResult ? stayResult.serialized : existing.stay_json;
    const nextRoomJson = room !== undefined ? (sanitizeRoom(room) ?? existing.room_json) : existing.room_json;

    this.stmtSave.run(nextPreset, nextCfgJson, nextStayJson, nextRoomJson, now, now, token);
    if (stayResult?.merged?.purchaseHistory?.length) {
      this._syncPurchases(token, stayResult.merged.purchaseHistory);
    }
    return this._rowToProfile(
      {
        ...existing,
        avatar_preset: nextPreset,
        avatar_config_json: nextCfgJson,
        stay_json: nextStayJson,
        room_json: nextRoomJson,
        updated_at: now,
        last_seen_at: now,
      },
      false
    );
  }
}
