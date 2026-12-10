import crypto from 'node:crypto';
import { loadLocalEnv } from './env.mjs';

const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_ENDPOINT = 'https://openidconnect.googleapis.com/v1/userinfo';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 500;

function base64UrlSha256(input) {
  return crypto.createHash('sha256').update(input).digest('base64url');
}

/**
 * Zero-dependency Google OAuth 2.0 + PKCE + CSRF state service.
 */
export class GoogleOAuthService {
  constructor(options = {}) {
    const {
      clientId,
      clientSecret,
      redirectUri,
      publicBaseUrl,
      fetchImpl = null,
    } = options;
    if (clientId === undefined && clientSecret === undefined) {
      loadLocalEnv();
    }
    this.clientId = String(clientId ?? process.env.GOOGLE_CLIENT_ID ?? '').trim();
    this.clientSecret = String(clientSecret ?? process.env.GOOGLE_CLIENT_SECRET ?? '').trim();
    this.redirectUri = String(redirectUri ?? process.env.GOOGLE_REDIRECT_URI ?? '').trim();
    this.publicBaseUrl = String(publicBaseUrl ?? process.env.PUBLIC_BASE_URL ?? '').trim().replace(/\/+$/, '');
    this.fetchImpl = fetchImpl || globalThis.fetch?.bind(globalThis);
    this.pendingStates = new Map();
  }

  isEnabled() {
    return Boolean(this.clientId && this.clientSecret);
  }

  resolveRedirectUri(origin = '') {
    if (this.redirectUri) return this.redirectUri;
    const base = this.publicBaseUrl || String(origin || '').replace(/\/+$/, '');
    return `${base}/api/auth/google/callback`;
  }

  _pruneStates(now = Date.now()) {
    for (const [key, entry] of this.pendingStates.entries()) {
      if (entry.expiresAt <= now) {
        this.pendingStates.delete(key);
      }
    }
    while (this.pendingStates.size >= MAX_PENDING_STATES) {
      const oldestKey = this.pendingStates.keys().next().value;
      if (!oldestKey) break;
      this.pendingStates.delete(oldestKey);
    }
  }

  createAuthorizationUrl({ origin = '', guestToken = null, returnTo = '/' } = {}) {
    if (!this.isEnabled()) {
      throw new Error('Google OAuth is not configured');
    }
    const now = Date.now();
    this._pruneStates(now);

    const state = crypto.randomBytes(24).toString('base64url');
    const codeVerifier = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = base64UrlSha256(codeVerifier);
    const redirectUri = this.resolveRedirectUri(origin);
    const safeReturnTo = typeof returnTo === 'string' && returnTo.startsWith('/') && !returnTo.startsWith('//')
      ? returnTo
      : '/';

    this.pendingStates.set(state, {
      codeVerifier,
      redirectUri,
      guestToken: typeof guestToken === 'string' && guestToken.length >= 24 ? guestToken : null,
      returnTo: safeReturnTo,
      expiresAt: now + STATE_TTL_MS,
    });

    const params = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });

    return {
      url: `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}`,
      state,
      redirectUri,
    };
  }

  async handleCallback({ code, state } = {}) {
    if (!this.isEnabled()) {
      return { ok: false, reason: 'oauth_not_configured' };
    }
    if (typeof state !== 'string' || !this.pendingStates.has(state)) {
      return { ok: false, reason: 'invalid_state' };
    }
    const pending = this.pendingStates.get(state);
    this.pendingStates.delete(state);

    if (!pending || pending.expiresAt <= Date.now()) {
      return { ok: false, reason: 'expired_state' };
    }
    if (typeof code !== 'string' || !code.trim()) {
      return { ok: false, reason: 'missing_code', returnTo: pending.returnTo };
    }

    try {
      const tokenResp = await this.fetchImpl(GOOGLE_TOKEN_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code: code.trim(),
          client_id: this.clientId,
          client_secret: this.clientSecret,
          redirect_uri: pending.redirectUri,
          grant_type: 'authorization_code',
          code_verifier: pending.codeVerifier,
        }).toString(),
      });

      const tokenJson = await tokenResp.json().catch(() => ({}));
      if (!tokenResp.ok || !tokenJson?.access_token) {
        return { ok: false, reason: 'token_exchange_failed', returnTo: pending.returnTo };
      }

      const userResp = await this.fetchImpl(GOOGLE_USERINFO_ENDPOINT, {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });
      const userJson = await userResp.json().catch(() => ({}));
      if (!userResp.ok || !userJson?.sub) {
        return { ok: false, reason: 'userinfo_failed', returnTo: pending.returnTo };
      }

      return {
        ok: true,
        guestToken: pending.guestToken,
        returnTo: pending.returnTo,
        googleUser: {
          sub: String(userJson.sub),
          email: userJson.email ? String(userJson.email) : null,
          emailVerified: Boolean(userJson.email_verified),
          name: userJson.name ? String(userJson.name) : null,
          picture: userJson.picture ? String(userJson.picture) : null,
        },
      };
    } catch {
      return { ok: false, reason: 'oauth_network_error', returnTo: pending.returnTo };
    }
  }
}
