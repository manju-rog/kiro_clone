import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { SessionManager } from './session-manager';

// SessionRepository is mocked within SessionManager for now

describe('SessionManager', () => {
  let sessionManager: SessionManager;

  beforeEach(() => {
    sessionManager = new SessionManager({
      maxSessions: 10,
      sessionTimeout: 1000, // 1 second for testing
      cleanupInterval: 500, // 0.5 seconds for testing
    });
  });

  afterEach(async () => {
    await sessionManager.cleanup();
  });

  describe('createSession', () => {
    it('should create a new session', async () => {
      const session = await sessionManager.createSession('user-1', 'workspace-1');

      expect(session).toBeDefined();
      expect(session.id).toBeDefined();
      expect(session.userId).toBe('user-1');
      expect(session.workspaceId).toBe('workspace-1');
      expect(session.createdAt).toBeInstanceOf(Date);
      expect(session.lastActiveAt).toBeInstanceOf(Date);
      expect(session.state).toBeDefined();
    });

    it('should throw error when max sessions reached', async () => {
      // Create max sessions
      for (let i = 0; i < 10; i++) {
        await sessionManager.createSession(`user-${i}`, `workspace-${i}`);
      }

      // Try to create one more
      await expect(
        sessionManager.createSession('user-11', 'workspace-11')
      ).rejects.toThrow('Maximum number of sessions reached');
    });

    it('should have default state values', async () => {
      const session = await sessionManager.createSession('user-1', 'workspace-1');

      expect(session.state.modelPreferences.primaryProvider).toBe('anthropic');
      expect(session.state.modelPreferences.fallbackProviders).toContain('openai');
      expect(session.state.contextWindow.maxTokens).toBe(100000);
      expect(session.state.contextWindow.currentTokens).toBe(0);
    });
  });

  describe('getSession', () => {
    it('should return existing session', async () => {
      const created = await sessionManager.createSession('user-1', 'workspace-1');
      const retrieved = await sessionManager.getSession(created.id);

      expect(retrieved).toBeDefined();
      expect(retrieved!.id).toBe(created.id);
    });

    it('should return null for non-existent session', async () => {
      const session = await sessionManager.getSession('non-existent');
      expect(session).toBeNull();
    });

    it('should update last active time when getting session', async () => {
      const created = await sessionManager.createSession('user-1', 'workspace-1');
      const originalLastActive = created.lastActiveAt;

      // Wait a bit
      await new Promise(resolve => setTimeout(resolve, 10));

      const retrieved = await sessionManager.getSession(created.id);
      expect(retrieved!.lastActiveAt.getTime()).toBeGreaterThan(originalLastActive.getTime());
    });
  });

  describe('updateSessionState', () => {
    it('should update session state', async () => {
      const session = await sessionManager.createSession('user-1', 'workspace-1');

      await sessionManager.updateSessionState(session.id, {
        currentSpec: 'spec-123',
        activeTask: 'task-456',
      });

      const updated = await sessionManager.getSession(session.id);
      expect(updated!.state.currentSpec).toBe('spec-123');
      expect(updated!.state.activeTask).toBe('task-456');
    });

    it('should throw error for non-existent session', async () => {
      await expect(
        sessionManager.updateSessionState('non-existent', {})
      ).rejects.toThrow('Session non-existent not found');
    });
  });

  describe('deleteSession', () => {
    it('should delete session', async () => {
      const session = await sessionManager.createSession('user-1', 'workspace-1');
      
      await sessionManager.deleteSession(session.id);
      
      const retrieved = await sessionManager.getSession(session.id);
      expect(retrieved).toBeNull();
    });
  });

  describe('listSessions', () => {
    it('should list all sessions', async () => {
      await sessionManager.createSession('user-1', 'workspace-1');
      await sessionManager.createSession('user-2', 'workspace-2');

      const sessions = await sessionManager.listSessions();
      expect(sessions).toHaveLength(2);
    });

    it('should filter sessions by user ID', async () => {
      await sessionManager.createSession('user-1', 'workspace-1');
      await sessionManager.createSession('user-1', 'workspace-2');
      await sessionManager.createSession('user-2', 'workspace-3');

      const sessions = await sessionManager.listSessions('user-1');
      expect(sessions).toHaveLength(2);
      expect(sessions.every(s => s.userId === 'user-1')).toBe(true);
    });
  });

  describe('session cleanup', () => {
    it('should clean up expired sessions', async () => {
      const session = await sessionManager.createSession('user-1', 'workspace-1');

      // Wait for session to expire
      await new Promise(resolve => setTimeout(resolve, 1100));

      // Trigger cleanup by trying to create another session
      await sessionManager.createSession('user-2', 'workspace-2');

      const retrieved = await sessionManager.getSession(session.id);
      expect(retrieved).toBeNull();
    });
  });
});