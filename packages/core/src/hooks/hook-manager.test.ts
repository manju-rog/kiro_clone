/**
 * Tests for Hook Manager
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { HookManager } from './hook-manager.js';
import { Hook } from './types.js';
import { tmpdir } from 'os';
import { mkdtemp, rm } from 'fs/promises';
import path from 'path';

describe('HookManager', () => {
  let manager: HookManager;
  let tempDir: string;
  let configPath: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(tmpdir(), 'hook-manager-test-'));
    configPath = path.join(tempDir, 'hooks.json');
    manager = new HookManager({
      configPath,
      autoSave: false // Disable auto-save for tests
    });
  });

  afterEach(async () => {
    await manager.destroy();
    await rm(tempDir, { recursive: true, force: true });
  });

  describe('Hook Creation', () => {
    it('should create a new hook', async () => {
      const hookData = createTestHookData('Test Hook');
      
      const hook = await manager.createHook(hookData);
      
      expect(hook.id).toBeDefined();
      expect(hook.name).toBe('Test Hook');
      expect(hook.createdAt).toBeInstanceOf(Date);
      expect(hook.updatedAt).toBeInstanceOf(Date);
    });

    it('should create hook from template', async () => {
      const hook = await manager.createHookFromTemplate('test-generator', {
        name: 'Custom Test Generator'
      });
      
      expect(hook.name).toBe('Custom Test Generator');
      expect(hook.trigger.event).toBe('file_change');
      expect(hook.actions).toHaveLength(1);
      expect(hook.actions[0].type).toBe('generate_tests');
    });

    it('should throw error for unknown template', async () => {
      await expect(
        manager.createHookFromTemplate('unknown-template')
      ).rejects.toThrow("Template 'unknown-template' not found");
    });
  });

  describe('Hook Management', () => {
    it('should update existing hook', async () => {
      const hookData = createTestHookData('Original Hook');
      const hook = await manager.createHook(hookData);
      
      // Add a small delay to ensure different timestamp
      await new Promise(resolve => setTimeout(resolve, 1));
      
      const updatedHook = await manager.updateHook(hook.id, {
        name: 'Updated Hook',
        enabled: false
      });
      
      expect(updatedHook.name).toBe('Updated Hook');
      expect(updatedHook.enabled).toBe(false);
      expect(updatedHook.updatedAt.getTime()).toBeGreaterThan(hook.updatedAt.getTime());
    });

    it('should throw error when updating non-existent hook', async () => {
      await expect(
        manager.updateHook('non-existent', { name: 'Test' })
      ).rejects.toThrow("Hook 'non-existent' not found");
    });

    it('should delete hook', async () => {
      const hookData = createTestHookData('Test Hook');
      const hook = await manager.createHook(hookData);
      
      const deleted = await manager.deleteHook(hook.id);
      
      expect(deleted).toBe(true);
      expect(manager.getHook(hook.id)).toBeUndefined();
    });

    it('should return false when deleting non-existent hook', async () => {
      const deleted = await manager.deleteHook('non-existent');
      expect(deleted).toBe(false);
    });
  });

  describe('Hook Retrieval', () => {
    it('should get all hooks', async () => {
      const hook1 = await manager.createHook(createTestHookData('Hook 1'));
      const hook2 = await manager.createHook(createTestHookData('Hook 2'));
      
      const hooks = manager.getHooks();
      
      expect(hooks).toHaveLength(2);
      expect(hooks.map(h => h.id)).toContain(hook1.id);
      expect(hooks.map(h => h.id)).toContain(hook2.id);
    });

    it('should get enabled hooks only', async () => {
      const enabledHook = await manager.createHook(createTestHookData('Enabled Hook'));
      const disabledHook = await manager.createHook({
        ...createTestHookData('Disabled Hook'),
        enabled: false
      });
      
      const enabledHooks = manager.getEnabledHooks();
      
      expect(enabledHooks).toHaveLength(1);
      expect(enabledHooks[0].id).toBe(enabledHook.id);
    });

    it('should get specific hook by id', async () => {
      const hook = await manager.createHook(createTestHookData('Test Hook'));
      
      const retrieved = manager.getHook(hook.id);
      
      expect(retrieved).toEqual(hook);
    });

    it('should return undefined for non-existent hook', () => {
      const retrieved = manager.getHook('non-existent');
      expect(retrieved).toBeUndefined();
    });
  });

  describe('Templates', () => {
    it('should provide built-in templates', () => {
      const templates = manager.getTemplates();
      
      expect(templates.length).toBeGreaterThan(0);
      
      const testGenerator = templates.find(t => t.name === 'test-generator');
      expect(testGenerator).toBeDefined();
      expect(testGenerator?.description).toContain('Generate tests');
    });
  });

  describe('Hook Toggle', () => {
    it('should enable/disable hook', async () => {
      const hook = await manager.createHook(createTestHookData('Test Hook'));
      
      await manager.toggleHook(hook.id, false);
      
      const disabledHook = manager.getHook(hook.id);
      expect(disabledHook?.enabled).toBe(false);
      
      await manager.toggleHook(hook.id, true);
      
      const enabledHook = manager.getHook(hook.id);
      expect(enabledHook?.enabled).toBe(true);
    });

    it('should return false for non-existent hook', async () => {
      const result = await manager.toggleHook('non-existent', true);
      expect(result).toBe(false);
    });
  });

  describe('Persistence', () => {
    it('should save and load hooks', async () => {
      const hook = await manager.createHook(createTestHookData('Test Hook'));
      
      await manager.saveHooks();
      
      const newManager = new HookManager({ configPath });
      await newManager.loadHooks();
      
      const loadedHook = newManager.getHook(hook.id);
      expect(loadedHook).toBeDefined();
      expect(loadedHook?.name).toBe('Test Hook');
      
      await newManager.destroy();
    });

    it('should handle missing config file gracefully', async () => {
      const newManager = new HookManager({
        configPath: path.join(tempDir, 'non-existent.json')
      });
      
      await newManager.loadHooks();
      
      const hooks = newManager.getHooks();
      expect(hooks).toHaveLength(0);
      
      await newManager.destroy();
    });
  });
});

// Helper function to create test hook data
function createTestHookData(name: string): Omit<Hook, 'id' | 'createdAt' | 'updatedAt'> {
  return {
    name,
    description: 'A test hook',
    trigger: {
      event: 'file_change',
      conditions: [
        {
          type: 'file_pattern',
          pattern: '**/*.ts',
          operator: 'matches'
        }
      ],
      debounceMs: 1000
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
    enabled: true
  };
}