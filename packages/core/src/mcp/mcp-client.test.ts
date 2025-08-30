/**
 * MCP Client Tests
 * 
 * Tests for MCP protocol compliance, server management, tool calling,
 * error handling, and reconnection logic.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { MCPClient } from './mcp-client.js';
import { MCPServer, MCPClientConfig, ToolCallRequest } from './types.js';

// Mock child_process
vi.mock('node:child_process', () => ({
  spawn: vi.fn()
}));

describe('MCPClient', () => {
  let client: MCPClient;
  let config: MCPClientConfig;
  let mockProcess: any;

  beforeEach(async () => {
    config = {
      servers: [],
      defaultTimeout: 5000,
      maxConcurrentCalls: 5,
      enableLogging: false,
      logLevel: 'error'
    };

    mockProcess = new EventEmitter();
    mockProcess.stdin = {
      write: vi.fn()
    };
    mockProcess.stdout = new EventEmitter();
    mockProcess.stderr = new EventEmitter();
    mockProcess.kill = vi.fn();

    const { spawn } = await import('node:child_process');
    vi.mocked(spawn).mockReturnValue(mockProcess);

    client = new MCPClient(config);
  });

  afterEach(async () => {
    if (client) {
      await client.shutdown();
    }
    vi.clearAllMocks();
  });

  describe('Server Registration', () => {
    it('should register a new MCP server', async () => {
      const server: MCPServer = {
        id: 'test-server',
        name: 'Test Server',
        command: 'test-command',
        args: ['--test'],
        env: { TEST: 'true' }
      };

      // Mock successful initialization
      setTimeout(() => {
        mockProcess.stdout.emit('data', JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          result: {
            protocolVersion: '2024-11-05',
            capabilities: {},
            serverInfo: { name: 'Test Server', version: '1.0.0' }
          }
        }) + '\n');
      }, 10);

      setTimeout(() => {
        mockProcess.stdout.emit('data', JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          result: {
            tools: [
              {
                name: 'test_tool',
                description: 'A test tool',
                inputSchema: {
                  type: 'object',
                  properties: {
                    input: { type: 'string', description: 'Test input' }
                  },
                  required: ['input']
                }
              }
            ]
          }
        }) + '\n');
      }, 20);

      await client.registerServer(server);

      const tools = client.getTools();
      expect(tools).toHaveLength(1);
      expect(tools[0].name).toBe('test_tool');
      expect(tools[0].serverId).toBe('test-server');
    });  
  it('should skip disabled servers', async () => {
      const server: MCPServer = {
        id: 'disabled-server',
        name: 'Disabled Server',
        command: 'test-command',
        args: [],
        disabled: true
      };

      await client.registerServer(server);

      const status = client.getServerStatus();
      expect(status).toHaveLength(0);
    });

    it('should handle server registration errors', async () => {
      const server: MCPServer = {
        id: 'error-server',
        name: 'Error Server',
        command: 'invalid-command',
        args: []
      };

      // Mock process error immediately
      setTimeout(() => {
        mockProcess.emit('error', new Error('Command not found'));
      }, 5);

      await expect(client.registerServer(server)).rejects.toThrow('Command not found');
    }, 1000); // Shorter timeout
  });

  describe('Tool Management', () => {
    beforeEach(async () => {
      const server: MCPServer = {
        id: 'tool-server',
        name: 'Tool Server',
        command: 'test-command',
        args: [],
        autoApprove: ['approved_tool']
      };

      // Mock server responses
      setTimeout(() => {
        mockProcess.stdout.emit('data', JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          result: { protocolVersion: '2024-11-05', capabilities: {}, serverInfo: { name: 'Test', version: '1.0' } }
        }) + '\n');
      }, 10);

      setTimeout(() => {
        mockProcess.stdout.emit('data', JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          result: {
            tools: [
              { name: 'approved_tool', description: 'Auto-approved tool', inputSchema: { type: 'object', properties: {} } },
              { name: 'manual_tool', description: 'Manual approval tool', inputSchema: { type: 'object', properties: {} } }
            ]
          }
        }) + '\n');
      }, 20);

      await client.registerServer(server);
    });

    it('should list all available tools', () => {
      const tools = client.getTools();
      expect(tools).toHaveLength(2);
      expect(tools.map(t => t.name)).toContain('approved_tool');
      expect(tools.map(t => t.name)).toContain('manual_tool');
    });

    it('should filter tools by server', () => {
      const tools = client.getToolsByServer('tool-server');
      expect(tools).toHaveLength(2);
      
      const otherTools = client.getToolsByServer('nonexistent');
      expect(otherTools).toHaveLength(0);
    });

    it('should approve and revoke tools', () => {
      client.approveTool('manual_tool');
      const tool = client.getTools().find(t => t.name === 'manual_tool');
      expect(tool?.approved).toBe(true);

      client.revokeTool('manual_tool');
      expect(tool?.approved).toBe(false);
    });
  });

  describe('Tool Calling', () => {
    beforeEach(async () => {
      const server: MCPServer = {
        id: 'call-server',
        name: 'Call Server',
        command: 'test-command',
        args: [],
        autoApprove: ['auto_tool']
      };

      // Mock server setup
      setTimeout(() => {
        mockProcess.stdout.emit('data', JSON.stringify({
          jsonrpc: '2.0', id: 1,
          result: { protocolVersion: '2024-11-05', capabilities: {}, serverInfo: { name: 'Test', version: '1.0' } }
        }) + '\n');
      }, 10);

      setTimeout(() => {
        mockProcess.stdout.emit('data', JSON.stringify({
          jsonrpc: '2.0', id: 2,
          result: {
            tools: [
              { name: 'auto_tool', description: 'Auto tool', inputSchema: { type: 'object', properties: {} } },
              { name: 'manual_tool', description: 'Manual tool', inputSchema: { type: 'object', properties: {} } }
            ]
          }
        }) + '\n');
      }, 20);

      await client.registerServer(server);
    });

    it('should call an approved tool successfully', async () => {
      const request: ToolCallRequest = {
        name: 'auto_tool',
        arguments: { test: 'value' }
      };

      // Mock tool call response
      setTimeout(() => {
        mockProcess.stdout.emit('data', JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          result: { success: true, data: 'tool result' }
        }) + '\n');
      }, 10);

      const response = await client.callTool(request);
      expect(response.success).toBe(true);
      expect(response.result).toEqual({ success: true, data: 'tool result' });
      expect(response.metadata.toolName).toBe('auto_tool');
    });

    it('should reject unapproved tools', async () => {
      const request: ToolCallRequest = {
        name: 'manual_tool',
        arguments: {}
      };

      const response = await client.callTool(request);
      expect(response.success).toBe(false);
      expect(response.error).toContain('requires approval');
    });

    it('should handle nonexistent tools', async () => {
      const request: ToolCallRequest = {
        name: 'nonexistent_tool',
        arguments: {}
      };

      const response = await client.callTool(request);
      expect(response.success).toBe(false);
      expect(response.error).toContain('not found');
    });

    it('should handle tool call errors', async () => {
      const request: ToolCallRequest = {
        name: 'auto_tool',
        arguments: {}
      };

      // Mock error response
      setTimeout(() => {
        mockProcess.stdout.emit('data', JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          error: { code: -1, message: 'Tool execution failed' }
        }) + '\n');
      }, 10);

      const response = await client.callTool(request);
      expect(response.success).toBe(false);
      expect(response.error).toBe('Tool execution failed');
    });
  });

  describe('Event Handling', () => {
    it('should emit server events', async () => {
      const events: string[] = [];
      
      client.on('server_connected', () => events.push('connected'));
      client.on('tool_registered', () => events.push('tool_registered'));

      const server: MCPServer = {
        id: 'event-server',
        name: 'Event Server',
        command: 'test-command',
        args: []
      };

      // Mock responses
      setTimeout(() => {
        mockProcess.stdout.emit('data', JSON.stringify({
          jsonrpc: '2.0', id: 1,
          result: { protocolVersion: '2024-11-05', capabilities: {}, serverInfo: { name: 'Test', version: '1.0' } }
        }) + '\n');
      }, 10);

      setTimeout(() => {
        mockProcess.stdout.emit('data', JSON.stringify({
          jsonrpc: '2.0', id: 2,
          result: { tools: [{ name: 'test_tool', description: 'Test', inputSchema: { type: 'object', properties: {} } }] }
        }) + '\n');
      }, 20);

      await client.registerServer(server);

      expect(events).toContain('connected');
      expect(events).toContain('tool_registered');
    });
  });

  describe('Server Management', () => {
    it('should get server status', async () => {
      const server: MCPServer = {
        id: 'status-server',
        name: 'Status Server',
        command: 'test-command',
        args: []
      };

      // Mock responses
      setTimeout(() => {
        mockProcess.stdout.emit('data', JSON.stringify({
          jsonrpc: '2.0', id: 1,
          result: { protocolVersion: '2024-11-05', capabilities: {}, serverInfo: { name: 'Test', version: '1.0' } }
        }) + '\n');
      }, 10);

      setTimeout(() => {
        mockProcess.stdout.emit('data', JSON.stringify({
          jsonrpc: '2.0', id: 2,
          result: { tools: [] }
        }) + '\n');
      }, 20);

      await client.registerServer(server);

      const status = client.getServerStatus();
      expect(status).toHaveLength(1);
      expect(status[0].serverId).toBe('status-server');
      expect(status[0].status).toBe('connected');
    });

    it('should unregister servers', async () => {
      const server: MCPServer = {
        id: 'unregister-server',
        name: 'Unregister Server',
        command: 'test-command',
        args: []
      };

      // Mock responses
      setTimeout(() => {
        mockProcess.stdout.emit('data', JSON.stringify({
          jsonrpc: '2.0', id: 1,
          result: { protocolVersion: '2024-11-05', capabilities: {}, serverInfo: { name: 'Test', version: '1.0' } }
        }) + '\n');
      }, 10);

      setTimeout(() => {
        mockProcess.stdout.emit('data', JSON.stringify({
          jsonrpc: '2.0', id: 2,
          result: { tools: [] }
        }) + '\n');
      }, 20);

      await client.registerServer(server);
      expect(client.getServerStatus()).toHaveLength(1);

      await client.unregisterServer('unregister-server');
      expect(client.getServerStatus()).toHaveLength(0);
    });
  });
});