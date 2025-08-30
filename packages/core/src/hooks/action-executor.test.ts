/**
 * Tests for Action Executor
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ActionExecutor } from './action-executor.js';
import { HookAction, HookContext, HookActionType } from './types.js';
import { tmpdir } from 'os';
import { mkdtemp, rm } from 'fs/promises';
import path from 'path';

describe('ActionExecutor', () => {
  let executor: ActionExecutor;
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(tmpdir(), 'action-executor-test-'));
    executor = new ActionExecutor({
      workspacePath: tempDir,
      sandboxEnabled: false, // Disable sandbox for tests
      timeoutMs: 5000
    });
  });

  afterEach(async () => {
    await executor.destroy();
    await rm(tempDir, { recursive: true, force: true });
  });

  describe('Action Execution', () => {
    it('should execute a single action successfully', async () => {
      const action = createTestAction('notify_user', {
        message: 'Test notification',
        channel: 'console'
      });

      const context = createTestContext();
      
      const result = await executor.executeAction(action, context);
      
      expect(result.success).toBe(true);
      expect(result.actionId).toBe(action.id);
      expect(result.type).toBe('notify_user');
      expect(result.output).toBeDefined();
    });

    it('should handle action failure gracefully', async () => {
      const action = createTestAction('run_command', {
        command: 'nonexistent-command-that-will-fail'
      });

      const context = createTestContext();
      
      const result = await executor.executeAction(action, context);
      
      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
      expect(result.actionId).toBe(action.id);
    });

    it('should respect action timeout', async () => {
      // Create a custom handler that takes a long time
      const slowHandler = {
        async execute() {
          await new Promise(resolve => setTimeout(resolve, 5000)); // 5 second delay
          return {
            output: { message: 'Should not complete' },
            costs: { inputTokens: 0, outputTokens: 0, costUSD: 0 }
          };
        }
      };

      executor.registerActionHandler('slow_action' as any, slowHandler);

      const action = createTestAction('slow_action' as any, {});
      action.timeout = 1000; // 1 second timeout

      const context = createTestContext();
      
      const result = await executor.executeAction(action, context);
      
      expect(result.success).toBe(false);
      expect(result.error).toContain('timed out');
    });

    it('should retry failed actions', async () => {
      const action = createTestAction('run_command', {
        command: 'exit 1' // This will always fail
      });
      action.retries = 3;

      const context = createTestContext();
      
      const startTime = Date.now();
      const result = await executor.executeAction(action, context);
      const duration = Date.now() - startTime;
      
      expect(result.success).toBe(false);
      expect(duration).toBeGreaterThan(1000); // Should have taken time for retries
    });
  });

  describe('Multiple Actions', () => {
    it('should execute multiple actions in sequence', async () => {
      const actions = [
        createTestAction('notify_user', { message: 'First' }),
        createTestAction('notify_user', { message: 'Second' })
      ];

      const context = createTestContext();
      
      const results = await executor.executeActions(actions, context, false);
      
      expect(results).toHaveLength(2);
      expect(results[0].success).toBe(true);
      expect(results[1].success).toBe(true);
    });

    it('should execute multiple actions in parallel', async () => {
      const actions = [
        createTestAction('notify_user', { message: 'First' }),
        createTestAction('notify_user', { message: 'Second' })
      ];

      const context = createTestContext();
      
      const startTime = Date.now();
      const results = await executor.executeActions(actions, context, true);
      const duration = Date.now() - startTime;
      
      expect(results).toHaveLength(2);
      expect(results[0].success).toBe(true);
      expect(results[1].success).toBe(true);
      // Parallel execution should be faster than sequential
      expect(duration).toBeLessThan(1000);
    });

    it('should stop sequence execution on failure', async () => {
      const actions = [
        createTestAction('run_command', { command: 'exit 1' }), // This will fail
        createTestAction('notify_user', { message: 'Should not execute' })
      ];

      const context = createTestContext();
      
      const results = await executor.executeActions(actions, context, false);
      
      expect(results).toHaveLength(1); // Should stop after first failure
      expect(results[0].success).toBe(false);
    });
  });

  describe('Concurrency Control', () => {
    it('should respect maximum concurrent actions limit', async () => {
      const limitedExecutor = new ActionExecutor({
        workspacePath: tempDir,
        maxConcurrentActions: 2
      });

      const actions = Array(3).fill(null).map((_, i) => 
        createTestAction('notify_user', { message: `Action ${i}` })
      );

      const context = createTestContext();
      
      // Execute first two actions
      const promise1 = limitedExecutor.executeAction(actions[0], context);
      const promise2 = limitedExecutor.executeAction(actions[1], context);
      
      // Third action should be rejected due to limit
      await expect(
        limitedExecutor.executeAction(actions[2], context)
      ).rejects.toThrow('Maximum concurrent actions limit reached');
      
      // Wait for first two to complete
      await Promise.all([promise1, promise2]);
      
      await limitedExecutor.destroy();
    });
  });

  describe('Custom Action Handlers', () => {
    it('should allow registering custom action handlers', async () => {
      const customHandler = {
        async execute() {
          return {
            output: { message: 'Custom action executed' },
            costs: { inputTokens: 0, outputTokens: 0, costUSD: 0 }
          };
        }
      };

      executor.registerActionHandler('custom_action' as HookActionType, customHandler);

      const action = createTestAction('custom_action' as HookActionType, {});
      const context = createTestContext();
      
      const result = await executor.executeAction(action, context);
      
      expect(result.success).toBe(true);
      expect(result.output.message).toBe('Custom action executed');
    });
  });
});

// Helper functions
function createTestAction(type: HookActionType, config: any): HookAction {
  return {
    id: `action-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    type,
    config,
    timeout: 5000,
    retries: 1
  };
}

function createTestContext(): HookContext {
  return {
    hookId: 'test-hook',
    triggerId: 'test-trigger',
    event: {
      type: 'file_change',
      data: { changeType: 'modified' },
      files: ['test.ts'],
      timestamp: new Date()
    },
    workspace: '/test/workspace',
    timestamp: new Date(),
    metadata: {}
  };
}