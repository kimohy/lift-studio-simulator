import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function resolveDefaultDbPath() {
  return process.env.SQLITE_PATH || path.resolve(process.cwd(), 'data', 'lift-studio.sqlite');
}

function ensureColumn(db, table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

/**
 * Open a SQLite database (file-backed with WAL or ':memory:') and ensure required tables exist.
 */
export function openDatabase(dbPath = resolveDefaultDbPath()) {
  const target = dbPath || ':memory:';
  if (target !== ':memory:') {
    mkdirSync(path.dirname(path.resolve(target)), { recursive: true });
  }

  const db = new DatabaseSync(target);
  if (target !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS guest_profiles (
      token TEXT PRIMARY KEY,
      nickname TEXT NOT NULL,
      avatar_preset INTEGER NOT NULL DEFAULT 0,
      avatar_config_json TEXT NOT NULL DEFAULT '{}',
      stay_json TEXT NOT NULL DEFAULT '{}',
      room_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE,
      password_hash TEXT,
      google_sub TEXT UNIQUE,
      google_email TEXT,
      google_picture TEXT,
      nickname TEXT NOT NULL,
      avatar_preset INTEGER NOT NULL DEFAULT 0,
      avatar_config_json TEXT NOT NULL DEFAULT '{}',
      stay_json TEXT NOT NULL DEFAULT '{}',
      room_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      last_login_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS auth_sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      last_used_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_id ON auth_sessions(user_id);

    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL,
      reporter_id TEXT NOT NULL,
      reporter_name TEXT NOT NULL,
      target_id TEXT NOT NULL,
      target_name TEXT NOT NULL,
      reason_id TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_reports_created_at ON reports(created_at DESC);

    CREATE TABLE IF NOT EXISTS avatar_purchases (
      id TEXT PRIMARY KEY,
      owner_type TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      item_key TEXT NOT NULL,
      category TEXT NOT NULL,
      item_id TEXT NOT NULL,
      label TEXT NOT NULL,
      price INTEGER NOT NULL,
      shop_name TEXT NOT NULL DEFAULT '',
      purchased_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_avatar_purchases_owner ON avatar_purchases(owner_type, owner_id, purchased_at DESC);
  `);

  // Safe migration for existing SQLite databases created before avatar_config_json existed
  ensureColumn(db, 'guest_profiles', 'avatar_config_json', "TEXT NOT NULL DEFAULT '{}'");

  return db;
}
