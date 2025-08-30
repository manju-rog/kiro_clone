/**
 * MCP Client Implementation
 * 
 * Handles MCP server discovery, registration, tool schema introspection,
 * and tool call routing with health monitoring and reconnection logic.
 */

import { EventEmitter } from 'node:events';
import { spawn, ChildProcess } from 'node:child_process';
import {
  MCPServer,
  MCPServerStatus,
  MCPTool,
  MCPMessage,
  MCPError,
  ToolCallRequest,
  ToolCallResponse,
  MCPClientConfig,
  InitializeRequest,
  InitializeResponse,
  MCPEvent,
  MCPEventType,
  MCPClientEventEmitter
} from './types.js';

export class MCPClient implements MCPClientEventEmitter {
  private eventEmitter = new EventEmitter();
  private servers = new Map<string, MCPServerConnection>();
  private tools = new Map<string, MCPTool>();
  private config: MCPClientConfig;
  private healthCheckInterval?: NodeJS.Timeout;

  constructor(config: MCPClientConfig) {
    this.config = config;
    this.startHealthMonitoring();
  }

  /**
   * Register a new MCP server
   */
  async registerServer(server: MCPServer): Promise<void> {
    if (server.disabled) {
      this.log('info', `Server ${server.name} is disabled, skipping registration`);
      return;
    }

    try {
      const connection = new MCPServerConnection(server, this.config);
      this.servers.set(server.id, connection);

      // Set up event forwarding
      connection.on('connected', () => this.emit('server_connected', { serverId: server.id }));
      connection.on('disconnected', () => this.emit('server_disconnected', { serverId: server.id }));
      connection.on('error', (error) => this.emit('server_error', { serverId: server.id, data: error }));
      connection.on('tools_updated', (tools) => this.handleToolsUpdated(server.id, tools));

      await connection.connect();
      this.log('info', `Successfully registered MCP server: ${server.name}`);
    } catch (error) {
      this.log('error', `Failed to register MCP server ${server.name}:`, error);
      throw error;
    }
  }

  /**
   * Unregister an MCP server
   */
  async unregisterServer(serverId: string): Promise<void> {
    const connection = this.servers.get(serverId);
    if (!connection) {
      throw new Error(`Server ${serverId} not found`);
    }

    await connection.disconnect();
    this.servers.delete(serverId);

    // Remove tools from this server
    for (const [toolName, tool] of this.tools.entries()) {
      if (tool.serverId === serverId) {
        this.tools.delete(toolName);
      }
    }

    this.log('info', `Unregistered MCP server: ${serverId}`);
  }

  /**
   * Get all registered tools
   */
  getTools(): MCPTool[] {
    return Array.from(this.tools.values());
  }

  /**
   * Get tools from a specific server
   */
  getToolsByServer(serverId: string): MCPTool[] {
    return Array.from(this.tools.values()).filter(tool => tool.serverId === serverId);
  }

  /**
   * Get server status information
   */
  getServerStatus(): MCPServerStatus[] {
    return Array.from(this.servers.values()).map(connection => connection.getStatus());
  }

  /**
   * Call a tool on the appropriate server
   */
  async callTool(request: ToolCallRequest): Promise<ToolCallResponse> {
    const startTime = Date.now();
    const tool = this.tools.get(request.name);

    if (!tool) {
      return {
        success: false,
        error: `Tool '${request.name}' not found`,
        metadata: {
          executionTimeMs: Date.now() - startTime,
          serverId: 'unknown',
          toolName: request.name,
          timestamp: new Date()
        }
      };
    }

    // Check if tool requires approval
    const server = this.servers.get(tool.serverId);
    if (!server) {
      return {
        success: false,
        error: `Server '${tool.serverId}' not available`,
        metadata: {
          executionTimeMs: Date.now() - startTime,
          serverId: tool.serverId,
          toolName: request.name,
          timestamp: new Date()
        }
      };
    }

    const serverConfig = server.getConfig();
    const requiresApproval = !serverConfig.autoApprove?.includes(request.name);

    if (requiresApproval && !tool.approved) {
      return {
        success: false,
        error: `Tool '${request.name}' requires approval before use`,
        metadata: {
          executionTimeMs: Date.now() - startTime,
          serverId: tool.serverId,
          toolName: request.name,
          timestamp: new Date()
        }
      };
    }

    try {
      this.emit('tool_called', { 
        serverId: tool.serverId, 
        data: { toolName: request.name, arguments: request.arguments }
      });

      const result = await server.callTool(request.name, request.arguments);

      const response: ToolCallResponse = {
        success: true,
        result,
        metadata: {
          executionTimeMs: Date.now() - startTime,
          serverId: tool.serverId,
          toolName: request.name,
          timestamp: new Date()
        }
      };

      this.emit('tool_completed', { 
        serverId: tool.serverId, 
        data: { toolName: request.name, response }
      });

      return response;
    } catch (error) {
      const response: ToolCallResponse = {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          executionTimeMs: Date.now() - startTime,
          serverId: tool.serverId,
          toolName: request.name,
          timestamp: new Date()
        }
      };

      this.emit('tool_failed', { 
        serverId: tool.serverId, 
        data: { toolName: request.name, error: response.error }
      });

      return response;
    }
  }

  /**
   * Approve a tool for automatic execution
   */
  approveTool(toolName: string): void {
    const tool = this.tools.get(toolName);
    if (tool) {
      tool.approved = true;
      this.log('info', `Approved tool: ${toolName}`);
    }
  }

  /**
   * Revoke approval for a tool
   */
  revokeTool(toolName: string): void {
    const tool = this.tools.get(toolName);
    if (tool) {
      tool.approved = false;
      this.log('info', `Revoked approval for tool: ${toolName}`);
    }
  }

  /**
   * Reconnect to all servers
   */
  async reconnectAll(): Promise<void> {
    const reconnectPromises = Array.from(this.servers.values()).map(connection => 
      connection.reconnect().catch(error => 
        this.log('error', `Failed to reconnect server:`, error)
      )
    );

    await Promise.allSettled(reconnectPromises);
  }

  /**
   * Shutdown the MCP client
   */
  async shutdown(): Promise<void> {
    if (this.healthCheckInterval) {
      clearInterval(this.healthCheckInterval);
    }

    const shutdownPromises = Array.from(this.servers.values()).map(connection => 
      connection.disconnect()
    );

    await Promise.allSettled(shutdownPromises);
    this.servers.clear();
    this.tools.clear();
    this.eventEmitter.removeAllListeners();
  }

  // Event emitter implementation
  on(event: MCPEventType, listener: (event: MCPEvent) => void): void {
    this.eventEmitter.on(event, listener);
  }

  off(event: MCPEventType, listener: (event: MCPEvent) => void): void {
    this.eventEmitter.off(event, listener);
  }

  emit(event: MCPEventType, data: Omit<MCPEvent, 'type' | 'timestamp'>): void {
    const mcpEvent: MCPEvent = {
      type: event,
      timestamp: new Date(),
      ...data
    };
    this.eventEmitter.emit(event, mcpEvent);
  }

  private handleToolsUpdated(serverId: string, tools: MCPTool[]): void {
    // Remove old tools from this server
    for (const [toolName, tool] of this.tools.entries()) {
      if (tool.serverId === serverId) {
        this.tools.delete(toolName);
      }
    }

    // Add new tools
    for (const tool of tools) {
      this.tools.set(tool.name, { ...tool, serverId });
      this.emit('tool_registered', { serverId, data: tool });
    }

    this.log('info', `Updated ${tools.length} tools for server ${serverId}`);
  }

  private startHealthMonitoring(): void {
    this.healthCheckInterval = setInterval(() => {
      for (const connection of this.servers.values()) {
        connection.healthCheck().catch(error => 
          this.log('warn', 'Health check failed:', error)
        );
      }
    }, 30000); // Check every 30 seconds
  }

  private log(level: string, message: string, ...args: any[]): void {
    if (!this.config.enableLogging) return;

    const logLevels = { debug: 0, info: 1, warn: 2, error: 3 };
    const currentLevel = logLevels[this.config.logLevel] || 1;
    const messageLevel = logLevels[level as keyof typeof logLevels] || 1;

    if (messageLevel >= currentLevel) {
      console.log(`[MCP Client ${level.toUpperCase()}]`, message, ...args);
    }
  }
}

/**
 * Individual MCP server connection handler
 */
class MCPServerConnection extends EventEmitter {
  private server: MCPServer;
  private config: MCPClientConfig;
  private process?: ChildProcess;
  private status: MCPServerStatus;
  private messageId = 0;
  private pendingRequests = new Map<string | number, {
    resolve: (value: any) => void;
    reject: (error: Error) => void;
    timeout: NodeJS.Timeout;
  }>();

  constructor(server: MCPServer, config: MCPClientConfig) {
    super();
    this.server = server;
    this.config = config;
    this.status = {
      serverId: server.id,
      status: 'disconnected',
      reconnectAttempts: 0,
      tools: []
    };
  }

  async connect(): Promise<void> {
    try {
      this.process = spawn(this.server.command, this.server.args, {
        env: { ...process.env, ...this.server.env },
        stdio: ['pipe', 'pipe', 'pipe']
      });

      this.setupProcessHandlers();
      await this.initialize();
      await this.introspectTools();

      this.status.status = 'connected';
      this.status.lastConnected = new Date();
      this.status.reconnectAttempts = 0;
      this.emit('connected');
    } catch (error) {
      this.status.status = 'error';
      this.status.lastError = error instanceof Error ? error.message : String(error);
      this.emit('error', error);
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    if (this.process) {
      this.process.kill();
      this.process = undefined;
    }
    this.status.status = 'disconnected';
    this.emit('disconnected');
  }

  async reconnect(): Promise<void> {
    if (this.status.reconnectAttempts >= (this.server.maxReconnectAttempts || 5)) {
      throw new Error(`Max reconnection attempts reached for server ${this.server.id}`);
    }

    this.status.status = 'reconnecting';
    this.status.reconnectAttempts++;

    const delay = (this.server.reconnectDelay || 1000) * Math.pow(2, this.status.reconnectAttempts - 1);
    await new Promise(resolve => setTimeout(resolve, delay));

    await this.disconnect();
    await this.connect();
  }

  async callTool(name: string, arguments_: Record<string, any>): Promise<any> {
    if (this.status.status !== 'connected') {
      throw new Error(`Server ${this.server.id} is not connected`);
    }

    const message: MCPMessage = {
      jsonrpc: '2.0',
      id: ++this.messageId,
      method: 'tools/call',
      params: {
        name,
        arguments: arguments_
      }
    };

    return this.sendMessage(message);
  }

  async healthCheck(): Promise<void> {
    if (this.status.status !== 'connected') return;

    try {
      const message: MCPMessage = {
        jsonrpc: '2.0',
        id: ++this.messageId,
        method: 'ping'
      };

      await this.sendMessage(message);
    } catch (error) {
      this.emit('error', error);
      await this.reconnect().catch(() => {
        // Reconnection failed, will be retried by health monitor
      });
    }
  }

  getStatus(): MCPServerStatus {
    return { ...this.status };
  }

  getConfig(): MCPServer {
    return this.server;
  }

  private async initialize(): Promise<void> {
    const initRequest: InitializeRequest = {
      protocolVersion: '2024-11-05',
      capabilities: {
        roots: { listChanged: true },
        sampling: {}
      },
      clientInfo: {
        name: 'Forge MCP Client',
        version: '1.0.0'
      }
    };

    const message: MCPMessage = {
      jsonrpc: '2.0',
      id: ++this.messageId,
      method: 'initialize',
      params: initRequest
    };

    await this.sendMessage(message);
  }

  private async introspectTools(): Promise<void> {
    const message: MCPMessage = {
      jsonrpc: '2.0',
      id: ++this.messageId,
      method: 'tools/list'
    };

    const response = await this.sendMessage(message);
    const tools = response.tools || [];
    
    this.status.tools = tools.map((tool: any) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
      serverId: this.server.id
    }));

    this.emit('tools_updated', this.status.tools);
  }

  private setupProcessHandlers(): void {
    if (!this.process) return;

    this.process.stdout?.on('data', (data) => {
      const lines = data.toString().split('\n').filter((line: string) => line.trim());
      for (const line of lines) {
        try {
          const message = JSON.parse(line) as MCPMessage;
          this.handleMessage(message);
        } catch (error) {
          // Ignore malformed JSON
        }
      }
    });

    this.process.stderr?.on('data', (data) => {
      console.error(`MCP Server ${this.server.id} stderr:`, data.toString());
    });

    this.process.on('exit', (code) => {
      this.status.status = 'disconnected';
      this.emit('disconnected');
      
      if (code !== 0) {
        this.status.lastError = `Process exited with code ${code}`;
        this.emit('error', new Error(this.status.lastError));
      }
    });
  }

  private handleMessage(message: MCPMessage): void {
    if (message.id && this.pendingRequests.has(message.id)) {
      const request = this.pendingRequests.get(message.id)!;
      this.pendingRequests.delete(message.id);
      clearTimeout(request.timeout);

      if (message.error) {
        request.reject(new Error(message.error.message));
      } else {
        request.resolve(message.result);
      }
    }
  }

  private sendMessage(message: MCPMessage): Promise<any> {
    return new Promise((resolve, reject) => {
      if (!this.process?.stdin) {
        reject(new Error('Process not available'));
        return;
      }

      const timeout = setTimeout(() => {
        this.pendingRequests.delete(message.id!);
        reject(new Error('Request timeout'));
      }, this.config.defaultTimeout);

      if (message.id) {
        this.pendingRequests.set(message.id, { resolve, reject, timeout });
      }

      this.process.stdin.write(JSON.stringify(message) + '\n');

      if (!message.id) {
        // No response expected for notifications
        clearTimeout(timeout);
        resolve(undefined);
      }
    });
  }
}