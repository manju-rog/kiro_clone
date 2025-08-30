// Base repository with common database operations
import { withDatabase } from '../connection.js';
import type { Result } from '../../types/index.js';

export abstract class BaseRepository<T, TCreate = Partial<T>, TUpdate = Partial<T>> {
  protected abstract tableName: string;
  protected abstract mapFromDb(row: any): T;
  protected abstract mapToDb(entity: TCreate | TUpdate): Record<string, any>;

  /**
   * Find entity by ID
   */
  async findById(id: string): Promise<Result<T | null>> {
    return withDatabase(async (db) => {
      const stmt = db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`);
      const row = stmt.get(id);
      return row ? this.mapFromDb(row) : null;
    });
  }

  /**
   * Find all entities with optional conditions
   */
  async findAll(conditions?: Record<string, any>, orderBy?: string, limit?: number): Promise<Result<T[]>> {
    return withDatabase(async (db) => {
      let sql = `SELECT * FROM ${this.tableName}`;
      const params: any[] = [];

      if (conditions && Object.keys(conditions).length > 0) {
        const whereClause = Object.keys(conditions)
          .map(key => `${key} = ?`)
          .join(' AND ');
        sql += ` WHERE ${whereClause}`;
        params.push(...Object.values(conditions));
      }

      if (orderBy) {
        sql += ` ORDER BY ${orderBy}`;
      }

      if (limit) {
        sql += ` LIMIT ${limit}`;
      }

      const stmt = db.prepare(sql);
      const rows = stmt.all(...params);
      return rows.map(row => this.mapFromDb(row));
    });
  }

  /**
   * Create new entity
   */
  async create(entity: TCreate): Promise<Result<T>> {
    return withDatabase(async (db) => {
      const data = this.mapToDb(entity);
      const columns = Object.keys(data);
      const placeholders = columns.map(() => '?').join(', ');
      
      const sql = `INSERT INTO ${this.tableName} (${columns.join(', ')}) VALUES (${placeholders})`;
      const stmt = db.prepare(sql);
      
      stmt.run(...Object.values(data));
      
      // Return the created entity
      const selectStmt = db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`);
      const row = selectStmt.get(data.id);
      return this.mapFromDb(row);
    });
  }

  /**
   * Update entity by ID
   */
  async update(id: string, updates: TUpdate): Promise<Result<T | null>> {
    return withDatabase(async (db) => {
      const data = this.mapToDb(updates);
      const columns = Object.keys(data);
      
      if (columns.length === 0) {
        // No updates to apply
        const selectStmt = db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`);
        const row = selectStmt.get(id);
        return row ? this.mapFromDb(row) : null;
      }

      const setClause = columns.map(col => `${col} = ?`).join(', ');
      const sql = `UPDATE ${this.tableName} SET ${setClause} WHERE id = ?`;
      
      const stmt = db.prepare(sql);
      const result = stmt.run(...Object.values(data), id);
      
      if (result.changes === 0) {
        return null; // Entity not found
      }

      // Return the updated entity
      const selectStmt = db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`);
      const row = selectStmt.get(id);
      return this.mapFromDb(row);
    });
  }

  /**
   * Delete entity by ID
   */
  async delete(id: string): Promise<Result<boolean>> {
    return withDatabase(async (db) => {
      const stmt = db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`);
      const result = stmt.run(id);
      return result.changes > 0;
    });
  }

  /**
   * Count entities with optional conditions
   */
  async count(conditions?: Record<string, any>): Promise<Result<number>> {
    return withDatabase(async (db) => {
      let sql = `SELECT COUNT(*) as count FROM ${this.tableName}`;
      const params: any[] = [];

      if (conditions && Object.keys(conditions).length > 0) {
        const whereClause = Object.keys(conditions)
          .map(key => `${key} = ?`)
          .join(' AND ');
        sql += ` WHERE ${whereClause}`;
        params.push(...Object.values(conditions));
      }

      const stmt = db.prepare(sql);
      const result = stmt.get(...params) as { count: number };
      return result.count;
    });
  }

  /**
   * Check if entity exists by ID
   */
  async exists(id: string): Promise<Result<boolean>> {
    return withDatabase(async (db) => {
      const stmt = db.prepare(`SELECT 1 FROM ${this.tableName} WHERE id = ? LIMIT 1`);
      const result = stmt.get(id);
      return !!result;
    });
  }

  /**
   * Execute custom query
   */
  protected async executeQuery<R>(
    query: string, 
    params: any[] = [],
    mapper?: (row: any) => R
  ): Promise<Result<R[]>> {
    return withDatabase(async (db) => {
      const stmt = db.prepare(query);
      const rows = stmt.all(...params);
      return mapper ? rows.map(mapper) : rows;
    });
  }

  /**
   * Execute custom query that returns a single result
   */
  protected async executeQuerySingle<R>(
    query: string, 
    params: any[] = [],
    mapper?: (row: any) => R
  ): Promise<Result<R | null>> {
    return withDatabase(async (db) => {
      const stmt = db.prepare(query);
      const row = stmt.get(...params);
      if (!row) return null;
      return mapper ? mapper(row) : row;
    });
  }

  /**
   * Execute a statement (INSERT, UPDATE, DELETE)
   */
  protected async executeStatement(
    query: string, 
    params: any[] = []
  ): Promise<Result<any>> {
    return withDatabase(async (db) => {
      const stmt = db.prepare(query);
      return stmt.run(...params);
    });
  }

  /**
   * Execute multiple statements in a transaction
   */
  protected async executeTransaction(
    operations: Array<{ query: string; params: any[] }>
  ): Promise<Result<any[]>> {
    return withDatabase(async (db) => {
      const transaction = db.transaction(() => {
        const results: any[] = [];
        for (const op of operations) {
          const stmt = db.prepare(op.query);
          results.push(stmt.run(...op.params));
        }
        return results;
      });

      return transaction();
    });
  }
}