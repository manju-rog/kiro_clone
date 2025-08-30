/**
 * Tests for Hook Trigger System
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TriggerSystem } from './trigger-system.js';
import { Hook, RepoEvent, HookEventType, TriggerCondition } from './types.js';

describe('TriggerSystem', () => {
  let triggerSystem: TriggerSystem;

  beforeEach(() => {
    triggerSystem = new TriggerSystem();
  });

  afterEach(() => {
    triggerSystem.destroy();
  });

  describe('Hook Registration', () => {
    it('should register a hook successfully', () => {
      const hook = createTestHook('test-hook', 'file_change');
      
      triggerSystem.registerHook(hook);
      
      const registeredHook = triggerSystem.getHook('test-hook');
      expect(registeredHook).toEqual(hook);
    });

    it('should emit hook-registered event', () => {
      const hook = createTestHook('test-hook', 'file_change');
      const spy = vi.fn();
      
      triggerSystem.on('hook-registered', spy);
      triggerSystem.registerHook(hook);
      
      expect(spy).toHaveBeenCalledWith(hook);
    });

    it('should unregister a hook successfully', () => {
      const hook = createTestHook('test-hook', 'file_change');
      
      triggerSystem.registerHook(hook);
      triggerSystem.unregisterHook('test-hook');
      
      const registeredHook = triggerSystem.getHook('test-hook');
      expect(registeredHook).toBeUndefined();
    });

    it('should emit hook-unregistered event', () => {
      const hook = createTestHook('test-hook', 'file_change');
      const spy = vi.fn();
      
      triggerSystem.registerHook(hook);
      triggerSystem.on('hook-unregistered', spy);
      triggerSystem.unregisterHook('test-hook');
      
      expect(spy).toHaveBeenCalledWith('test-hook');
    });
  });

  describe('Event Processing', () => {
    it('should trigger hook for matching event', async () => {
      const hook = createTestHook('test-hook', 'file_change', [
        {
          type: 'file_pattern',
          pattern: '**/*.ts',
          operator: 'matches'
        }
      ]);
      
      triggerSystem.registerHook(hook);
      
      const event: RepoEvent = {
        type: 'file_change',
        data: { changeType: 'modified' },
        files: ['src/test.ts'],
        timestamp: new Date()
      };
      
      const evaluations = await triggerSystem.processEvent(event);
      
      expect(evaluations).toHaveLength(1);
      expect(evaluations[0].triggered).toBe(true);
      expect(evaluations[0].hookId).toBe('test-hook');
    });

    it('should not trigger hook for non-matching event type', async () => {
      const hook = createTestHook('test-hook', 'commit');
      
      triggerSystem.registerHook(hook);
      
      const event: RepoEvent = {
        type: 'file_change',
        data: { changeType: 'modified' },
        files: ['src/test.ts'],
        timestamp: new Date()
      };
      
      const evaluations = await triggerSystem.processEvent(event);
      
      expect(evaluations).toHaveLength(1);
      expect(evaluations[0].triggered).toBe(false);
    });

    it('should not trigger disabled hook', async () => {
      const hook = createTestHook('test-hook', 'file_change');
      hook.enabled = false;
      
      triggerSystem.registerHook(hook);
      
      const event: RepoEvent = {
        type: 'file_change',
        data: { changeType: 'modified' },
        files: ['src/test.ts'],
        timestamp: new Date()
      };
      
      const evaluations = await triggerSystem.processEvent(event);
      
      expect(evaluations).toHaveLength(0);
    });

    it('should emit hook-triggered event for successful trigger', async () => {
      const hook = createTestHook('test-hook', 'file_change');
      const spy = vi.fn();
      
      triggerSystem.registerHook(hook);
      triggerSystem.on('hook-triggered', spy);
      
      const event: RepoEvent = {
        type: 'file_change',
        data: { changeType: 'modified' },
        files: ['src/test.ts'],
        timestamp: new Date()
      };
      
      await triggerSystem.processEvent(event);
      
      expect(spy).toHaveBeenCalledWith({
        hookId: 'test-hook',
        event,
        evaluation: expect.objectContaining({
          triggered: true,
          hookId: 'test-hook'
        })
      });
    });
  });

  describe('Condition Evaluation', () => {
    describe('File Pattern Conditions', () => {
      it('should match file pattern with matches operator', async () => {
        const hook = createTestHook('test-hook', 'file_change', [
          {
            type: 'file_pattern',
            pattern: '**/*.ts',
            operator: 'matches'
          }
        ]);
        
        triggerSystem.registerHook(hook);
        
        const event: RepoEvent = {
          type: 'file_change',
          data: {},
          files: ['src/component.ts', 'src/utils.js'],
          timestamp: new Date()
        };
        
        const evaluations = await triggerSystem.processEvent(event);
        
        expect(evaluations[0].triggered).toBe(true);
        expect(evaluations[0].conditions[0].matched).toBe(true);
      });

      it('should not match file pattern with not_matches operator', async () => {
        const hook = createTestHook('test-hook', 'file_change', [
          {
            type: 'file_pattern',
            pattern: '**/*.ts',
            operator: 'not_matches'
          }
        ]);
        
        triggerSystem.registerHook(hook);
        
        const event: RepoEvent = {
          type: 'file_change',
          data: {},
          files: ['src/utils.js', 'README.md'],
          timestamp: new Date()
        };
        
        const evaluations = await triggerSystem.processEvent(event);
        
        expect(evaluations[0].triggered).toBe(true);
        expect(evaluations[0].conditions[0].matched).toBe(true);
      });

      it('should match file pattern with contains operator', async () => {
        const hook = createTestHook('test-hook', 'file_change', [
          {
            type: 'file_pattern',
            pattern: 'test',
            operator: 'contains'
          }
        ]);
        
        triggerSystem.registerHook(hook);
        
        const event: RepoEvent = {
          type: 'file_change',
          data: {},
          files: ['src/test-utils.ts'],
          timestamp: new Date()
        };
        
        const evaluations = await triggerSystem.processEvent(event);
        
        expect(evaluations[0].triggered).toBe(true);
        expect(evaluations[0].conditions[0].matched).toBe(true);
      });
    });

    describe('Branch Pattern Conditions', () => {
      it('should match branch pattern', async () => {
        const hook = createTestHook('test-hook', 'commit', [
          {
            type: 'branch_pattern',
            pattern: 'feature/*',
            operator: 'matches'
          }
        ]);
        
        triggerSystem.registerHook(hook);
        
        const event: RepoEvent = {
          type: 'commit',
          data: { message: 'Add new feature' },
          branch: 'feature/new-component',
          timestamp: new Date()
        };
        
        const evaluations = await triggerSystem.processEvent(event);
        
        expect(evaluations[0].triggered).toBe(true);
        expect(evaluations[0].conditions[0].matched).toBe(true);
      });

      it('should not match branch pattern', async () => {
        const hook = createTestHook('test-hook', 'commit', [
          {
            type: 'branch_pattern',
            pattern: 'feature/*',
            operator: 'matches'
          }
        ]);
        
        triggerSystem.registerHook(hook);
        
        const event: RepoEvent = {
          type: 'commit',
          data: { message: 'Fix bug' },
          branch: 'main',
          timestamp: new Date()
        };
        
        const evaluations = await triggerSystem.processEvent(event);
        
        expect(evaluations[0].triggered).toBe(false);
        expect(evaluations[0].conditions[0].matched).toBe(false);
      });
    });

    describe('Commit Message Conditions', () => {
      it('should match commit message pattern', async () => {
        const hook = createTestHook('test-hook', 'commit', [
          {
            type: 'commit_message',
            pattern: 'fix:.*',
            operator: 'matches'
          }
        ]);
        
        triggerSystem.registerHook(hook);
        
        const event: RepoEvent = {
          type: 'commit',
          data: { message: 'fix: resolve memory leak' },
          timestamp: new Date()
        };
        
        const evaluations = await triggerSystem.processEvent(event);
        
        expect(evaluations[0].triggered).toBe(true);
        expect(evaluations[0].conditions[0].matched).toBe(true);
      });

      it('should match commit message with contains operator', async () => {
        const hook = createTestHook('test-hook', 'commit', [
          {
            type: 'commit_message',
            pattern: 'breaking',
            operator: 'contains'
          }
        ]);
        
        triggerSystem.registerHook(hook);
        
        const event: RepoEvent = {
          type: 'commit',
          data: { message: 'feat: add breaking change to API' },
          timestamp: new Date()
        };
        
        const evaluations = await triggerSystem.processEvent(event);
        
        expect(evaluations[0].triggered).toBe(true);
        expect(evaluations[0].conditions[0].matched).toBe(true);
      });
    });

    describe('Test Pattern Conditions', () => {
      it('should match test failure pattern', async () => {
        const hook = createTestHook('test-hook', 'test_failure', [
          {
            type: 'test_pattern',
            pattern: '**/auth/**',
            operator: 'matches'
          }
        ]);
        
        triggerSystem.registerHook(hook);
        
        const event: RepoEvent = {
          type: 'test_failure',
          data: {
            testResults: {
              failed: [
                { name: 'auth test', file: 'src/auth/auth.test.ts' }
              ]
            }
          },
          timestamp: new Date()
        };
        
        const evaluations = await triggerSystem.processEvent(event);
        
        expect(evaluations[0].triggered).toBe(true);
        expect(evaluations[0].conditions[0].matched).toBe(true);
      });
    });

    describe('Multiple Conditions', () => {
      it('should require all conditions to match', async () => {
        const hook = createTestHook('test-hook', 'file_change', [
          {
            type: 'file_pattern',
            pattern: '**/*.ts',
            operator: 'matches'
          },
          {
            type: 'file_pattern',
            pattern: '**/test/**',
            operator: 'not_matches'
          }
        ]);
        
        triggerSystem.registerHook(hook);
        
        const event: RepoEvent = {
          type: 'file_change',
          data: {},
          files: ['src/component.ts'], // Matches first, matches second (not in test dir)
          timestamp: new Date()
        };
        
        const evaluations = await triggerSystem.processEvent(event);
        
        expect(evaluations[0].triggered).toBe(true);
        expect(evaluations[0].conditions).toHaveLength(2);
        expect(evaluations[0].conditions.every(c => c.matched)).toBe(true);
      });

      it('should fail if any condition does not match', async () => {
        const hook = createTestHook('test-hook', 'file_change', [
          {
            type: 'file_pattern',
            pattern: '**/*.ts',
            operator: 'matches'
          },
          {
            type: 'file_pattern',
            pattern: '**/test/**',
            operator: 'not_matches'
          }
        ]);
        
        triggerSystem.registerHook(hook);
        
        const event: RepoEvent = {
          type: 'file_change',
          data: {},
          files: ['src/test/component.test.ts'], // Matches first, fails second
          timestamp: new Date()
        };
        
        const evaluations = await triggerSystem.processEvent(event);
        
        expect(evaluations[0].triggered).toBe(false);
        expect(evaluations[0].conditions[0].matched).toBe(true);
        expect(evaluations[0].conditions[1].matched).toBe(false);
      });
    });
  });

  describe('Debouncing', () => {
    it('should debounce rapid triggers', async () => {
      vi.useFakeTimers();
      
      const hook = createTestHook('test-hook', 'file_change');
      hook.trigger.debounceMs = 1000;
      
      triggerSystem.registerHook(hook);
      
      const event: RepoEvent = {
        type: 'file_change',
        data: {},
        files: ['src/test.ts'],
        timestamp: new Date()
      };
      
      const evaluations = await triggerSystem.processEvent(event);
      
      expect(evaluations[0].triggered).toBe(true);
      expect(evaluations[0].debounced).toBe(true);
      
      vi.useRealTimers();
    });

    it('should emit delayed trigger after debounce period', async () => {
      vi.useFakeTimers();
      
      const hook = createTestHook('test-hook', 'file_change');
      hook.trigger.debounceMs = 1000;
      
      const spy = vi.fn();
      triggerSystem.registerHook(hook);
      triggerSystem.on('hook-triggered', spy);
      
      const event: RepoEvent = {
        type: 'file_change',
        data: {},
        files: ['src/test.ts'],
        timestamp: new Date()
      };
      
      await triggerSystem.processEvent(event);
      
      // Should not have triggered immediately
      expect(spy).not.toHaveBeenCalled();
      
      // Fast forward time
      vi.advanceTimersByTime(1000);
      
      // Should have triggered after debounce
      expect(spy).toHaveBeenCalled();
      
      vi.useRealTimers();
    });
  });

  describe('Rate Limiting', () => {
    it('should rate limit rapid triggers', async () => {
      const hook = createTestHook('test-hook', 'file_change');
      
      triggerSystem.registerHook(hook);
      
      const event: RepoEvent = {
        type: 'file_change',
        data: {},
        files: ['src/test.ts'],
        timestamp: new Date()
      };
      
      // Trigger multiple times rapidly
      const evaluations = [];
      for (let i = 0; i < 15; i++) {
        const result = await triggerSystem.processEvent(event);
        evaluations.push(...result);
      }
      
      // Some should be rate limited
      const rateLimited = evaluations.filter(e => e.rateLimited);
      expect(rateLimited.length).toBeGreaterThan(0);
    });
  });

  describe('Hook Management', () => {
    it('should update hook configuration', () => {
      const hook = createTestHook('test-hook', 'file_change');
      
      triggerSystem.registerHook(hook);
      
      const updated = triggerSystem.updateHook('test-hook', {
        name: 'Updated Hook',
        enabled: false
      });
      
      expect(updated).toBe(true);
      
      const updatedHook = triggerSystem.getHook('test-hook');
      expect(updatedHook?.name).toBe('Updated Hook');
      expect(updatedHook?.enabled).toBe(false);
    });

    it('should return false when updating non-existent hook', () => {
      const updated = triggerSystem.updateHook('non-existent', { name: 'Test' });
      expect(updated).toBe(false);
    });

    it('should get all hooks', () => {
      const hook1 = createTestHook('hook-1', 'file_change');
      const hook2 = createTestHook('hook-2', 'commit');
      
      triggerSystem.registerHook(hook1);
      triggerSystem.registerHook(hook2);
      
      const hooks = triggerSystem.getHooks();
      expect(hooks).toHaveLength(2);
      expect(hooks.map(h => h.id)).toContain('hook-1');
      expect(hooks.map(h => h.id)).toContain('hook-2');
    });
  });
});

// Helper function to create test hooks
function createTestHook(
  id: string,
  eventType: HookEventType,
  conditions: TriggerCondition[] = []
): Hook {
  return {
    id,
    name: `Test Hook ${id}`,
    description: 'A test hook',
    trigger: {
      event: eventType,
      conditions,
      debounceMs: 0
    },
    actions: [
      {
        id: 'action-1',
        type: 'generate_tests',
        config: {},
        timeout: 300000,
        retries: 1
      }
    ],
    guardrails: {
      maxDiffSize: 1000,
      requireApproval: true,
      allowedPaths: ['**/*'],
      blockedPaths: [],
      maxExecutionTime: 300000
    },
    enabled: true,
    createdAt: new Date(),
    updatedAt: new Date()
  };
}