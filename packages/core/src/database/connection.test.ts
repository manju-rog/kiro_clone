// Database connection tests
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DatabaseConnectionPool, initializeDatabase, getDatabase, releaseDatabase, closeDatabase } from './connection.js';
import { tmpdir } from 'os';
import { join } from 'path';

describe('DatabaseConnectionPool', () => {
  let pool: DatabaseConnectionPool;
  const testDbPath = join(tmpdir(), `test-${Date.now()}.db`);

  beforeEach(() => {
    pool = new DatabaseConnectionPool(
      { path: testDbPath },
      { maxConnections: 3, idleTimeoutMs: 1000, acquireTimeoutMs: 5000 }
    );
  });

  afterEach(async () => {
    await pool.close();
  });

  it('should acquire and release connections', async () => {
    const result = await pool.acquire();
    expect(result.success).toBe(true);
    
    if (result.success) {
      const stats = pool.getStats();
      expect(stats.total).toBe(1);
      expect(stats.inUse).toBe(1);
      expect(stats.idle).toBe(0);

      pool.release(result.data);
      
      const statsAfter = pool.getStats();
      expect(statsAfter.inUse).toBe(0);
      expect(statsAfter.idle).toBe(1);
    }
  });

  it('should respect connection limits', async () => {
    const connections = [];
    
    // Acquire max connections
    for (let i = 0; i < 3; i++) {
      const result = await pool.acquire();
      expect(result.success).toBe(true);
      if (result.success) {
        connections.push(result.data);
      }
    }

    const stats = pool.getStats();
    expect(stats.total).toBe(3);
    expect(stats.inUse).toBe(3);

    // Release one connection
    pool.release(connections[0]);
    
    // Should be able to acquire again
    const result = await pool.acquire();
    expect(result.success).toBe(true);
  });
});

describe('Database initialization', () => {
  const testDbPath = join(tmpdir(), `test-init-${Date.now()}.db`);

  afterEach(async () => {
    await closeDatabase();
  });

  it('should initialize database successfully', async () => {
    initializeDatabase({ path: testDbPath });
    
    const result = await getDatabase();
    expect(result.success).toBe(true);
    
    if (result.success) {
      releaseDatabase(result.data);
    }
  });

  it('should handle database operations with withDatabase helper', async () => {
    initializeDatabase({ path: testDbPath });
    
    const { withDatabase } = await import('./connection.js');
    
    const result = await withDatabase(async (db) => {
      db.exec('CREATE TABLE test (id INTEGER PRIMARY KEY, name TEXT)');
      db.exec("INSERT INTO test (name) VALUES ('test')");
      
      const stmt = db.prepare('SELECT COUNT(*) as count FROM test');
      return stmt.get() as { count: number };
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.count).toBe(1);
    }
  });
});