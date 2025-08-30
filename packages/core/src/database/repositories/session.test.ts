// Session repository tests
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SessionRepository } from './session.js';
import { DatabaseMigrator } from '../migrations.js';
import { initializeDatabase, closeDatabase } from '../connection.js';
import type { SessionState, SessionMetadata } from '../../types/index.js';
import { tmpdir } from 'os';
import { join } from 'path';

describe('SessionRepository', () => {
  let repository: SessionRepository;
  const testDbPath = join(tmpdir(), `test-session-${Date.now()}.db`);

  beforeEach(async () => {
    initializeDatabase({ path: testDbPath });
    await DatabaseMigrator.initialize();
    repository = new SessionRepository();
  });

  afterEach(async () => {
    await closeDatabase();
  });

  const createTestSession = () => ({
    id: 'test-session-1',
    userId: 'user-1',
    workspaceId: 'workspace-1',
    state: {
      modelPreferences: {
        defaultProvider: 'anthropic',
        defaultModel: 'claude-3-sonnet',
        policies: [],
        budgets: {}
      },
      contextWindow: {
        chunks: [],
        totalTokens: 0,
        maxTokens: 8000
      }
    } as SessionState,
    metadata: {
      version: '1.0.0',
      clientVersion: '1.0.0',
      platform: 'test',
      workspace: {
        name: 'test-workspace',
        path: '/test',
        language: 'typescript'
      }
    } as SessionMetadata
  });

  it('should create and find session', async () => {
    const sessionData = createTestSession();
    
    const createResult = await repository.create(sessionData);
    expect(createResult.success).toBe(true);
    
    if (createResult.success) {
      expect(createResult.data.id).toBe(sessionData.id);
      expect(createResult.data.userId).toBe(sessionData.userId);
      expect(createResult.data.workspaceId).toBe(sessionData.workspaceId);
    }

    const findResult = await repository.findById(sessionData.id);
    expect(findResult.success).toBe(true);
    
    if (findResult.success && findResult.data) {
      expect(findResult.data.id).toBe(sessionData.id);
      expect(findResult.data.state.modelPreferences.defaultProvider).toBe('anthropic');
    }
  });

  it('should find session by user and workspace', async () => {
    const sessionData = createTestSession();
    
    await repository.create(sessionData);
    
    const result = await repository.findByUserAndWorkspace(sessionData.userId, sessionData.workspaceId);
    expect(result.success).toBe(true);
    
    if (result.success && result.data) {
      expect(result.data.id).toBe(sessionData.id);
    }
  });

  it('should update session activity', async () => {
    const sessionData = createTestSession();
    
    const createResult = await repository.create(sessionData);
    expect(createResult.success).toBe(true);
    
    if (createResult.success) {
      const originalTime = createResult.data.lastActiveAt;
      
      // Wait a bit to ensure timestamp difference
      await new Promise(resolve => setTimeout(resolve, 10));
      
      const updateResult = await repository.updateActivity(sessionData.id);
      expect(updateResult.success).toBe(true);
      
      if (updateResult.success && updateResult.data) {
        expect(updateResult.data.lastActiveAt.getTime()).toBeGreaterThan(originalTime.getTime());
      }
    }
  });

  it('should get session statistics', async () => {
    const sessionData1 = createTestSession();
    const sessionData2 = { ...createTestSession(), id: 'test-session-2', userId: 'user-2' };
    
    await repository.create(sessionData1);
    await repository.create(sessionData2);
    
    const result = await repository.getSessionStats();
    expect(result.success).toBe(true);
    
    if (result.success) {
      expect(result.data.total).toBe(2);
      expect(result.data.active).toBeGreaterThanOrEqual(0);
      expect(result.data.byUser).toHaveLength(2);
      expect(result.data.byWorkspace).toHaveLength(1);
    }
  });
});