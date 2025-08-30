// Database migration tests
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DatabaseMigrator } from './migrations.js';
import { initializeDatabase, closeDatabase } from './connection.js';
import { tmpdir } from 'os';
import { join } from 'path';

describe('DatabaseMigrator', () => {
  const testDbPath = join(tmpdir(), `test-migration-${Date.now()}.db`);

  beforeEach(() => {
    initializeDatabase({ path: testDbPath });
  });

  afterEach(async () => {
    await closeDatabase();
  });

  it('should initialize fresh database', async () => {
    const result = await DatabaseMigrator.initialize();
    expect(result.success).toBe(true);
    
    if (result.success) {
      expect(result.data.fromVersion).toBe(0);
      expect(result.data.toVersion).toBe(1);
      expect(result.data.appliedMigrations).toHaveLength(1);
      expect(result.data.appliedMigrations[0]).toContain('Initial schema v1');
    }
  });

  it('should get migration info', async () => {
    await DatabaseMigrator.initialize();
    
    const result = await DatabaseMigrator.getMigrationInfo();
    expect(result.success).toBe(true);
    
    if (result.success) {
      expect(result.data.currentVersion).toBe(1);
      expect(result.data.targetVersion).toBe(1);
      expect(result.data.needsMigration).toBe(false);
    }
  });

  it('should validate schema', async () => {
    await DatabaseMigrator.initialize();
    
    const result = await DatabaseMigrator.validateSchema();
    expect(result.success).toBe(true);
    
    if (result.success) {
      expect(result.data).toBe(true);
    }
  });

  it('should get database stats', async () => {
    await DatabaseMigrator.initialize();
    
    const result = await DatabaseMigrator.getDatabaseStats();
    expect(result.success).toBe(true);
    
    if (result.success) {
      expect(result.data.version).toBe(1);
      expect(result.data.tables).toBeInstanceOf(Array);
      expect(result.data.totalSize).toBeGreaterThan(0);
      expect(result.data.pageSize).toBeGreaterThan(0);
      expect(result.data.pageCount).toBeGreaterThan(0);
    }
  });
});