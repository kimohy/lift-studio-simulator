import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function resolveDefaultDbPath() {
  return process.env.SQLITE_PATH || path.resolve(process.cwd(), 'data', 'lift-studio.sqlite');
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
      stay_json TEXT NOT NULL DEFAULT '{}',
      room_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL
    );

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
  `);

  return db;
}
