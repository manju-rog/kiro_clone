/**
 * Server Registry Tests
 * 
 * Tests for MCP server discovery, configuration loading, and management.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { ServerRegistry } from './server-registry.js';
import { MCPServer } from './types.js';

// Mock fs promises
vi.mock('node:fs/promises', () => ({
  readFile: vi.fn(),
  writeFile: vi.fn(),
  access: vi.fn()
}));

describe('ServerRegistry', () => {
  let registry: ServerRegistry;

  beforeEach(() => {
    registry = new ServerRegistry({
      userConfigPath: '/home/user/.kiro/settings/mcp.json',
      workspaceConfigPath: '/workspace/.kiro/settings/mcp.json'
    });
    vi.clearAllMocks();
  });

  describe('Configuration Loading', () => {
    it('should load servers from user config', async () => {
      const userConfig = {
        mcpServers: {
          'test-server': {
            command: 'test-command',
            args: ['--test'],
            disabled: false
          }
        }
      };

      const { readFile, access } = await import('node:fs/promises');
      vi.mocked(access).mockResolvedValueOnce(undefined); // user config exists
      vi.mocked(access).mockRejectedValueOnce(new Error('Not found')); // workspace config doesn't exist
      vi.mocked(readFile).mockResolvedValueOnce(JSON.stringify(userConfig));

      await registry.loadServers();

      const servers = registry.getServers();
      expect(servers).toHaveLength(1);
      expect(servers[0].id).toBe('test-server');
      expect(servers[0].command).toBe('test-command');
    });

    it('should merge user and workspace configs with workspace precedence', async () => {
      const userConfig = {
        mcpServers: {
          'user-server': {
            command: 'user-command',
            args: []
          },
          'shared-server': {
            command: 'user-shared-command',
            args: []
          }
        }
      };

      const workspaceConfig = {
        mcpServers: {
          'workspace-server': {
            command: 'workspace-command',
            args: []
          },
          'shared-server': {
            command: 'workspace-shared-command',
            args: []
          }
        }
      };

      const { readFile, access } = await import('node:fs/promises');
      vi.mocked(access).mockResolvedValue(undefined);
      vi.mocked(readFile)
        .mockResolvedValueOnce(JSON.stringify(userConfig))
        .mockResolvedValueOnce(JSON.stringify(workspaceConfig));

      await registry.loadServers();

      const servers = registry.getServers();
      expect(servers).toHaveLength(3);
      
      const sharedServer = servers.find(s => s.id === 'shared-server');
      expect(sharedServer?.command).toBe('workspace-shared-command'); // workspace takes precedence
    });

    it('should handle missing config files gracefully', async () => {
      const { access } = await import('node:fs/promises');
      vi.mocked(access).mockRejectedValue(new Error('File not found'));

      await registry.loadServers();

      const servers = registry.getServers();
      expect(servers).toHaveLength(0);
    });

    it('should handle malformed JSON gracefully', async () => {
      const { readFile, access } = await import('node:fs/promises');
      vi.mocked(access).mockResolvedValueOnce(undefined);
      vi.mocked(readFile).mockResolvedValueOnce('invalid json');

      await registry.loadServers();

      const servers = registry.getServers();
      expect(servers).toHaveLength(0);
    });
  });

  describe('Server Management', () => {
    it('should register servers at runtime', () => {
      const server: MCPServer = {
        id: 'runtime-server',
        name: 'Runtime Server',
        command: 'runtime-command',
        args: []
      };

      registry.registerServer(server);

      const servers = registry.getServers();
      expect(servers).toHaveLength(1);
      expect(servers[0].id).toBe('runtime-server');
    });

    it('should unregister servers', () => {
      const server: MCPServer = {
        id: 'temp-server',
        name: 'Temp Server',
        command: 'temp-command',
        args: []
      };

      registry.registerServer(server);
      expect(registry.getServers()).toHaveLength(1);

      const result = registry.unregisterServer('temp-server');
      expect(result).toBe(true);
      expect(registry.getServers()).toHaveLength(0);

      const result2 = registry.unregisterServer('nonexistent');
      expect(result2).toBe(false);
    });

    it('should get specific servers', () => {
      const server: MCPServer = {
        id: 'specific-server',
        name: 'Specific Server',
        command: 'specific-command',
        args: []
      };

      registry.registerServer(server);

      const found = registry.getServer('specific-server');
      expect(found).toBeDefined();
      expect(found?.name).toBe('Specific Server');

      const notFound = registry.getServer('nonexistent');
      expect(notFound).toBeUndefined();
    });

    it('should update server configuration', () => {
      const server: MCPServer = {
        id: 'update-server',
        name: 'Update Server',
        command: 'update-command',
        args: [],
        disabled: false
      };

      registry.registerServer(server);

      const result = registry.updateServer('update-server', { disabled: true, name: 'Updated Server' });
      expect(result).toBe(true);

      const updated = registry.getServer('update-server');
      expect(updated?.disabled).toBe(true);
      expect(updated?.name).toBe('Updated Server');
      expect(updated?.command).toBe('update-command'); // unchanged

      const result2 = registry.updateServer('nonexistent', { disabled: true });
      expect(result2).toBe(false);
    });
  });

  describe('Server Validation', () => {
    it('should validate complete server configuration', () => {
      const server: MCPServer = {
        id: 'valid-server',
        name: 'Valid Server',
        command: 'valid-command',
        args: ['--arg'],
        env: { VAR: 'value' },
        autoApprove: ['tool1', 'tool2'],
        maxReconnectAttempts: 3,
        reconnectDelay: 1000
      };

      const errors = registry.validateServer(server);
      expect(errors).toHaveLength(0);
    });

    it('should detect missing required fields', () => {
      const server = {
        name: 'Incomplete Server'
        // missing id, command, args
      };

      const errors = registry.validateServer(server);
      expect(errors).toContain('Server ID is required');
      expect(errors).toContain('Server command is required');
      expect(errors).toContain('Server args must be an array');
    });

    it('should validate field types', () => {
      const server = {
        id: 'type-server',
        name: 'Type Server',
        command: 'command',
        args: 'not-an-array',
        env: 'not-an-object',
        autoApprove: 'not-an-array',
        maxReconnectAttempts: -1,
        reconnectDelay: 'not-a-number'
      };

      const errors = registry.validateServer(server);
      expect(errors).toContain('Server args must be an array');
      expect(errors).toContain('Server env must be an object');
      expect(errors).toContain('Server autoApprove must be an array');
      expect(errors).toContain('Server maxReconnectAttempts must be a non-negative number');
      expect(errors).toContain('Server reconnectDelay must be a non-negative number');
    });
  });

  describe('Configuration Persistence', () => {
    it('should save workspace configuration', async () => {
      const server: MCPServer = {
        id: 'save-server',
        name: 'Save Server',
        command: 'save-command',
        args: []
      };

      registry.registerServer(server);
      await registry.saveWorkspaceConfig();

      const { writeFile } = await import('node:fs/promises');
      expect(vi.mocked(writeFile)).toHaveBeenCalledWith(
        '/workspace/.kiro/settings/mcp.json',
        expect.stringContaining('save-server'),
        'utf-8'
      );
    });

    it('should create default configuration', () => {
      const defaultConfig = registry.createDefaultConfig();

      expect(defaultConfig.servers).toHaveLength(2);
      expect(defaultConfig.servers[0].id).toBe('filesystem');
      expect(defaultConfig.servers[1].id).toBe('git');
      expect(defaultConfig.defaultTimeout).toBe(30000);
      expect(defaultConfig.enableLogging).toBe(true);
    });
  });

  describe('Server Queries', () => {
    beforeEach(() => {
      registry.registerServer({
        id: 'enabled-server',
        name: 'Enabled Server',
        command: 'command',
        args: [],
        disabled: false
      });

      registry.registerServer({
        id: 'disabled-server',
        name: 'Disabled Server',
        command: 'command',
        args: [],
        disabled: true
      });
    });

    it('should filter servers by status', () => {
      const enabled = registry.getServersByStatus(true);
      expect(enabled).toHaveLength(1);
      expect(enabled[0].id).toBe('enabled-server');

      const disabled = registry.getServersByStatus(false);
      expect(disabled).toHaveLength(1);
      expect(disabled[0].id).toBe('disabled-server');
    });

    it('should check server existence', () => {
      expect(registry.hasServer('enabled-server')).toBe(true);
      expect(registry.hasServer('nonexistent')).toBe(false);
    });

    it('should return server count', () => {
      expect(registry.getServerCount()).toBe(2);
    });
  });
});