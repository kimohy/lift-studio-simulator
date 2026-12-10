/**
 * Client HTTP wrapper for member authentication, Google OAuth, and persistent profile updates.
 */
export class AuthClient {
  constructor({ baseUrl = '' } = {}) {
    this.baseUrl = String(baseUrl || '').replace(/\/+$/, '');
  }

  _url(path) {
    return `${this.baseUrl}${path}`;
  }

  async _json(path, options = {}) {
    const resp = await fetch(this._url(path), {
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
      ...options,
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw Object.assign(new Error(data?.error || `HTTP ${resp.status}`), {
        status: resp.status,
        data,
      });
    }
    return data;
  }

  async getProviders() {
    try {
      return await this._json('/api/auth/providers', { method: 'GET' });
    } catch {
      return { ok: false, google: { enabled: false } };
    }
  }

  async getMe() {
    try {
      return await this._json('/api/auth/me', { method: 'GET' });
    } catch {
      return { ok: false, authenticated: false, user: null, authToken: null };
    }
  }

  async register({ email, password, nickname, avatarPreset, avatarConfig, stay, room, guestToken } = {}) {
    return this._json('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email,
        password,
        nickname,
        avatarPreset,
        avatarConfig,
        stay,
        room,
        guestToken: guestToken || undefined,
      }),
    });
  }

  async login({ email, password } = {}) {
    return this._json('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  }

  async logout() {
    return this._json('/api/auth/logout', { method: 'POST', body: '{}' });
  }

  async updateProfile({ nickname, avatarPreset, avatarConfig, stay, room } = {}) {
    return this._json('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify({ nickname, avatarPreset, avatarConfig, stay, room }),
    });
  }

  getGoogleLoginUrl({ guestToken = null, returnTo = '/' } = {}) {
    const params = new URLSearchParams();
    if (guestToken) params.set('guestToken', guestToken);
    if (returnTo) params.set('returnTo', returnTo);
    const qs = params.toString();
    return this._url(`/api/auth/google${qs ? `?${qs}` : ''}`);
  }
}
