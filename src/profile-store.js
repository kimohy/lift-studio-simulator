import { normalizeQualityId } from './graphics-quality.js';
import { avatarConfigFromPreset, normalizeAvatarConfig } from './shared/avatar-config.js';
import { normalizeAvatarPreset } from './shared/avatar-presets.js';

export const PROFILE_STORAGE_KEY = 'liftStudio.profile.v1';
export const GUEST_TOKEN_KEY = 'liftStudio.guestToken.v1';
export const AVATAR_PRESET_KEY = 'liftStudio.avatarPreset.v1';
export const AVATAR_CONFIG_KEY = 'liftStudio.avatarConfig.v1';
export const QUALITY_KEY = 'liftStudio.quality.v1';
export const CAMERA_MODE_KEY = 'liftStudio.cameraMode.v1';

/**
 * Safe localStorage wrapper for offline single-player stay/room persistence
 * and multiplayer guest token / avatar preset & config / graphics quality / camera mode storage.
 */
export class ProfileStore {
  constructor({
    storage = null,
    key = PROFILE_STORAGE_KEY,
    tokenKey = GUEST_TOKEN_KEY,
    avatarKey = AVATAR_PRESET_KEY,
    avatarConfigKey = AVATAR_CONFIG_KEY,
    qualityKey = QUALITY_KEY,
    cameraModeKey = CAMERA_MODE_KEY,
  } = {}) {
    this.key = key;
    this.tokenKey = tokenKey;
    this.avatarKey = avatarKey;
    this.avatarConfigKey = avatarConfigKey;
    this.qualityKey = qualityKey;
    this.cameraModeKey = cameraModeKey;
    this.storage = storage ?? (typeof globalThis !== 'undefined' ? globalThis.localStorage ?? null : null);
  }

  getGuestToken() {
    if (!this.storage) return null;
    try {
      const token = this.storage.getItem(this.tokenKey);
      return typeof token === 'string' && token.length >= 24 ? token : null;
    } catch {
      return null;
    }
  }

  setGuestToken(token) {
    if (!this.storage || typeof token !== 'string' || !token) return false;
    try {
      this.storage.setItem(this.tokenKey, token);
      return true;
    } catch {
      return false;
    }
  }

  clearGuestToken() {
    if (!this.storage) return false;
    try {
      this.storage.removeItem(this.tokenKey);
      return true;
    } catch {
      return false;
    }
  }

  getAvatarPreset() {
    if (!this.storage) return 0;
    try {
      const raw = this.storage.getItem(this.avatarKey);
      if (raw === null) return 0;
      return normalizeAvatarPreset(Number(raw));
    } catch {
      return 0;
    }
  }

  setAvatarPreset(preset) {
    if (!this.storage) return false;
    try {
      this.storage.setItem(this.avatarKey, String(normalizeAvatarPreset(preset)));
      return true;
    } catch {
      return false;
    }
  }

  getAvatarConfig() {
    const preset = this.getAvatarPreset();
    if (!this.storage) return avatarConfigFromPreset(preset);
    try {
      const raw = this.storage.getItem(this.avatarConfigKey);
      if (!raw) return avatarConfigFromPreset(preset);
      const parsed = JSON.parse(raw);
      return normalizeAvatarConfig(parsed, preset);
    } catch {
      return avatarConfigFromPreset(preset);
    }
  }

  setAvatarConfig(config) {
    if (!this.storage) return false;
    try {
      const normalized = normalizeAvatarConfig(config, this.getAvatarPreset());
      this.storage.setItem(this.avatarConfigKey, JSON.stringify(normalized));
      this.storage.setItem(this.avatarKey, String(normalized.preset));
      return true;
    } catch {
      return false;
    }
  }

  getGraphicsQuality() {
    if (!this.storage) return null;
    try {
      return normalizeQualityId(this.storage.getItem(this.qualityKey));
    } catch {
      return null;
    }
  }

  setGraphicsQuality(id) {
    const normalized = normalizeQualityId(id);
    if (!this.storage || !normalized) return false;
    try {
      this.storage.setItem(this.qualityKey, normalized);
      return true;
    } catch {
      return false;
    }
  }

  getCameraMode() {
    if (!this.storage) return null;
    try {
      const mode = this.storage.getItem(this.cameraModeKey);
      return mode === 'first' || mode === 'third' ? mode : null;
    } catch {
      return null;
    }
  }

  setCameraMode(mode) {
    if (!this.storage || (mode !== 'first' && mode !== 'third')) return false;
    try {
      this.storage.setItem(this.cameraModeKey, mode);
      return true;
    } catch {
      return false;
    }
  }

  load(stay, room) {
    if (!this.storage || !stay) return false;
    try {
      const raw = this.storage.getItem(this.key);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return false;
      let loaded = false;
      if (parsed.stay && typeof stay.loadJSON === 'function') {
        loaded = stay.loadJSON(parsed.stay) || loaded;
      }
      if (parsed.room && room && typeof room.loadJSON === 'function') {
        loaded = room.loadJSON(parsed.room) || loaded;
      }
      return loaded;
    } catch {
      return false;
    }
  }

  save(stay, room) {
    if (!this.storage || !stay) return false;
    try {
      const payload = {
        version: 1,
        stay: typeof stay.toJSON === 'function' ? stay.toJSON() : null,
        room: room && typeof room.toJSON === 'function' ? room.toJSON() : null,
      };
      this.storage.setItem(this.key, JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  clear() {
    if (!this.storage) return false;
    try {
      this.storage.removeItem(this.key);
      return true;
    } catch {
      return false;
    }
  }
}
