import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

function stripQuotes(val) {
  const trimmed = val.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseDotEnv(raw, env) {
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const cleaned = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const eq = cleaned.indexOf('=');
    if (eq <= 0) continue;
    const key = cleaned.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (env[key] !== undefined && env[key] !== '') continue;
    const val = stripQuotes(cleaned.slice(eq + 1));
    if (val !== '') {
      env[key] = val;
    }
  }
}

function loadGoogleClientJson(filePath, env) {
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
    const cfg = parsed?.web || parsed?.installed || null;
    if (!cfg || typeof cfg !== 'object') return false;
    if (!env.GOOGLE_CLIENT_ID && typeof cfg.client_id === 'string' && cfg.client_id.trim()) {
      env.GOOGLE_CLIENT_ID = cfg.client_id.trim();
    }
    if (!env.GOOGLE_CLIENT_SECRET && typeof cfg.client_secret === 'string' && cfg.client_secret.trim()) {
      env.GOOGLE_CLIENT_SECRET = cfg.client_secret.trim();
    }
    if (!env.GOOGLE_REDIRECT_URI && Array.isArray(cfg.redirect_uris) && cfg.redirect_uris.length > 0) {
      const localMatch = cfg.redirect_uris.find(
        (u) => typeof u === 'string' && u.includes('/api/auth/google/callback')
      );
      const chosen = localMatch || cfg.redirect_uris[0];
      if (typeof chosen === 'string' && chosen.trim()) {
        env.GOOGLE_REDIRECT_URI = chosen.trim();
      }
    }
    return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  } catch {
    return false;
  }
}

/**
 * Load `.env` and any Google Cloud OAuth `client_secret*.json` file in `cwd`
 * without overriding already-set environment variables.
 */
export function loadLocalEnv({ cwd = process.cwd(), env = process.env } = {}) {
  const envPath = path.resolve(cwd, '.env');
  if (existsSync(envPath)) {
    try {
      parseDotEnv(readFileSync(envPath, 'utf8'), env);
    } catch {}
  }

  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    if (env.GOOGLE_OAUTH_CREDENTIALS_FILE) {
      const explicitPath = path.resolve(cwd, env.GOOGLE_OAUTH_CREDENTIALS_FILE);
      if (existsSync(explicitPath)) {
        loadGoogleClientJson(explicitPath, env);
      }
    }
  }

  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    try {
      const entries = readdirSync(cwd);
      const secretFile = entries.find((name) => /^client_secret.*\.json$/i.test(name));
      if (secretFile) {
        loadGoogleClientJson(path.resolve(cwd, secretFile), env);
      }
    } catch {}
  }

  return env;
}
