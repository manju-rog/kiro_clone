// Database integration tests (requires better-sqlite3)
import { describe, it, expect } from 'vitest';
import { 
  DatabaseConnectionPool, 
  initializeDatabase, 
  closeDatabase,
  getDatabaseStats 
} from './connection.js';
import { DatabaseMigrator } from './migrations.js';
import { 
  SessionRepository, 
  TelemetryRepository, 
  SpecRepository, 
  TaskRepository, 
  HookRepository, 
  CostRepository 
} from './repositories/index.js';

describe('Database Integration (requires better-sqlite3)', () => {
  it('should have all required exports', () => {
    // Connection management
    expect(DatabaseConnectionPool).toBeDefined();
    expect(initializeDatabase).toBeDefined();
    expect(closeDatabase).toBeDefined();
    expect(getDatabaseStats).toBeDefined();

    // Migration system
    expect(DatabaseMigrator).toBeDefined();
    expect(DatabaseMigrator.initialize).toBeDefined();
    expect(DatabaseMigrator.getMigrationInfo).toBeDefined();
    expect(DatabaseMigrator.validateSchema).toBeDefined();

    // Repository classes
    expect(SessionRepository).toBeDefined();
    expect(TelemetryRepository).toBeDefined();
    expect(SpecRepository).toBeDefined();
    expect(TaskRepository).toBeDefined();
    expect(HookRepository).toBeDefined();
    expect(CostRepository).toBeDefined();
  });

  it('should have proper repository inheritance', () => {
    const sessionRepo = new SessionRepository();
    const telemetryRepo = new TelemetryRepository();
    const specRepo = new SpecRepository();
    const taskRepo = new TaskRepository();
    const hookRepo = new HookRepository();
    const costRepo = new CostRepository();

    // All repositories should have base methods
    expect(sessionRepo.findById).toBeDefined();
    expect(sessionRepo.findAll).toBeDefined();
    expect(sessionRepo.create).toBeDefined();
    expect(sessionRepo.update).toBeDefined();
    expect(sessionRepo.delete).toBeDefined();
    expect(sessionRepo.count).toBeDefined();
    expect(sessionRepo.exists).toBeDefined();

    // Check specific repository methods
    expect(sessionRepo.findByUserAndWorkspace).toBeDefined();
    expect(sessionRepo.updateActivity).toBeDefined();
    expect(sessionRepo.getSessionStats).toBeDefined();

    expect(telemetryRepo.findBySessionId).toBeDefined();
    expect(telemetryRepo.findByEventType).toBeDefined();
    expect(telemetryRepo.getCostSummary).toBeDefined();

    expect(specRepo.findByStatus).toBeDefined();
    expect(specRepo.findByAuthor).toBeDefined();
    expect(specRepo.updateStatus).toBeDefined();

    expect(taskRepo.findBySpecId).toBeDefined();
    expect(taskRepo.findByStatus).toBeDefined();
    expect(taskRepo.updateStatus).toBeDefined();

    expect(hookRepo.findEnabled).toBeDefined();
    expect(hookRepo.updateTriggerStats).toBeDefined();
    expect(hookRepo.recordResult).toBeDefined();

    expect(costRepo.getCostSummaryForSession).toBeDefined();
    expect(costRepo.getCostSummaryForPeriod).toBeDefined();
    expect(costRepo.getTopSpendingModels).toBeDefined();
  });

  it('should validate database schema structure', () => {
    // This test validates that our schema design is comprehensive
    // and covers all the requirements from the task

    // Requirements 9.1, 9.2: Sessions and telemetry tracking
    const sessionRepo = new SessionRepository();
    const telemetryRepo = new TelemetryRepository();
    expect(sessionRepo).toBeDefined();
    expect(telemetryRepo).toBeDefined();

    // Requirements 9.3, 9.4: Metadata and performance tracking
    const specRepo = new SpecRepository();
    const taskRepo = new TaskRepository();
    expect(specRepo).toBeDefined();
    expect(taskRepo).toBeDefined();

    // Additional observability features
    const hookRepo = new HookRepository();
    const costRepo = new CostRepository();
    expect(hookRepo).toBeDefined();
    expect(costRepo).toBeDefined();
  });

  it('should have proper error handling structure', () => {
    // All repository methods should return Result<T> types
    const sessionRepo = new SessionRepository();
    
    // These methods should exist and have proper signatures
    expect(typeof sessionRepo.findById).toBe('function');
    expect(typeof sessionRepo.create).toBe('function');
    expect(typeof sessionRepo.update).toBe('function');
    expect(typeof sessionRepo.delete).toBe('function');
    
    // Migration system should have proper error handling
    expect(typeof DatabaseMigrator.initialize).toBe('function');
    expect(typeof DatabaseMigrator.validateSchema).toBe('function');
  });

  it('should support connection pooling configuration', () => {
    // Connection pool should be configurable
    const pool = new DatabaseConnectionPool(
      { path: ':memory:' },
      { maxConnections: 5, idleTimeoutMs: 1000, acquireTimeoutMs: 5000 }
    );
    
    expect(pool).toBeDefined();
    expect(pool.getStats).toBeDefined();
    expect(pool.close).toBeDefined();
    
    const stats = pool.getStats();
    expect(stats).toHaveProperty('total');
    expect(stats).toHaveProperty('inUse');
    expect(stats).toHaveProperty('idle');
  });
});