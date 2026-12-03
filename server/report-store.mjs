import crypto from 'node:crypto';

const MAX_REPORTS = 500;

/**
 * Abuse/obstruction report store backed by SQLite when a DatabaseSync instance is supplied,
 * falling back to an in-memory ring buffer for isolated unit tests.
 */
export class ReportStore {
  constructor({ maxEntries = MAX_REPORTS, db = null } = {}) {
    this.maxEntries = maxEntries;
    this.db = db;
    this.entries = [];
    this.seq = 1;

    if (this.db) {
      this.stmtInsert = this.db.prepare(
        'INSERT INTO reports (id, room_id, reporter_id, reporter_name, target_id, target_name, reason_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      );
      this.stmtList = this.db.prepare(
        'SELECT id, room_id AS roomId, reporter_id AS reporterId, reporter_name AS reporterName, target_id AS targetId, target_name AS targetName, reason_id AS reasonId, created_at AS createdAt FROM reports ORDER BY created_at DESC, rowid DESC LIMIT ?'
      );
      this.stmtClear = this.db.prepare('DELETE FROM reports');
    }
  }

  record({ roomId, reporterId, reporterName, targetId, targetName, reasonId, createdAt = Date.now() }) {
    const entry = {
      id: this.db ? `rep_${crypto.randomUUID()}` : `rep_${this.seq++}`,
      roomId: String(roomId || ''),
      reporterId: String(reporterId || ''),
      reporterName: String(reporterName || ''),
      targetId: String(targetId || ''),
      targetName: String(targetName || ''),
      reasonId: String(reasonId || ''),
      createdAt,
    };

    if (this.db) {
      this.stmtInsert.run(
        entry.id,
        entry.roomId,
        entry.reporterId,
        entry.reporterName,
        entry.targetId,
        entry.targetName,
        entry.reasonId,
        entry.createdAt
      );
      return { ...entry };
    }

    this.entries.push(entry);
    if (this.entries.length > this.maxEntries) {
      this.entries.shift();
    }
    return { ...entry };
  }

  list(limit = 100) {
    const safeLimit = Math.max(1, Math.min(500, Number(limit) || 100));
    if (this.db) {
      return this.stmtList.all(safeLimit).map((r) => ({ ...r }));
    }
    return this.entries.slice(-safeLimit).map((e) => ({ ...e }));
  }

  clear() {
    if (this.db) {
      this.stmtClear.run();
      return;
    }
    this.entries.length = 0;
  }
}

export const reportStore = new ReportStore();
