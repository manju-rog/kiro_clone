import { createLogger } from '../utils/logger';

type BetterSqlite3 = any;

export class SqliteDb {
  private db: any | null = null;
  private logger = createLogger('sqlite-db');

  constructor(private filePath: string) {}

  initialize(): void {
    try {
      const Database: BetterSqlite3 = require('better-sqlite3');
      this.db = new Database(this.filePath);
      this.db.pragma('journal_mode = WAL');
      this.db.pragma('synchronous = NORMAL');

      this.db.exec(`
        CREATE TABLE IF NOT EXISTS sessions (
          id TEXT PRIMARY KEY,
          user_id TEXT,
          workspace_id TEXT,
          created_at INTEGER,
          last_active_at INTEGER,
          state_json TEXT
        );
        CREATE TABLE IF NOT EXISTS specs (
          id TEXT PRIMARY KEY,
          name TEXT,
          description TEXT,
          path TEXT,
          status TEXT,
          created_at INTEGER,
          updated_at INTEGER
        );
      `);
      this.logger.info(`SQLite connected at ${this.filePath}`);
    } catch (err) {
      this.db = null;
      this.logger.warn('better-sqlite3 not available; falling back to in-memory stores');
    }
  }

  get isEnabled(): boolean {
    return !!this.db;
  }

  run(sql: string, params?: any[]): void {
    if (!this.db) return;
    const stmt = this.db.prepare(sql);
    stmt.run(params || []);
  }

  get<T = any>(sql: string, params?: any[]): T | undefined {
    if (!this.db) return undefined;
    const stmt = this.db.prepare(sql);
    return stmt.get(params || []);
  }

  all<T = any>(sql: string, params?: any[]): T[] {
    if (!this.db) return [];
    const stmt = this.db.prepare(sql);
    return stmt.all(params || []);
  }
}

