/**
 * MCP Server Registry
 * 
 * Manages MCP server discovery, registration, and configuration.
 * Handles loading servers from configuration files and runtime registration.
 */

import { readFile, writeFile, access } from 'node:fs/promises';
import { join } from 'node:path';
import { MCPServer, MCPClientConfig } from './types.js';

export interface ServerRegistryConfig {
  configPath?: string;
  userConfigPath?: string;
  workspaceConfigPath?: string;
}

export class ServerRegistry {
  private servers = new Map<string, MCPServer>();
  private config: ServerRegistryConfig;

  constructor(config: ServerRegistryConfig = {}) {
    this.config = {
      configPath: config.configPath || join(process.cwd(), '.kiro/settings/mcp.json'),
      userConfigPath: config.userConfigPath || join(process.env.HOME || '~', '.kiro/settings/mcp.json'),
      workspaceConfigPath: config.workspaceConfigPath || join(process.cwd(), '.kiro/settings/mcp.json'),
      ...config
    };
  }

  /**
   * Load servers from configuration files
   */
  async loadServers(): Promise<void> {
    const configs: MCPClientConfig[] = [];

    // Load user-level config
    try {
      const userConfig = await this.loadConfigFile(this.config.userConfigPath!);
      if (userConfig) configs.push(userConfig);
    } catch (error) {
      // User config is optional
    }

    // Load workspace-level config (takes precedence)
    try {
      const workspaceConfig = await this.loadConfigFile(this.config.workspaceConfigPath!);
      if (workspaceConfig) configs.push(workspaceConfig);
    } catch (error) {
      // Workspace config is optional
    }

    // Merge configurations (workspace takes precedence over user)
    const mergedServers = new Map<string, MCPServer>();
    
    for (const config of configs) {
      for (const server of config.servers) {
        mergedServers.set(server.name, server);
      }
    }

    // Update registry
    this.servers.clear();
    for (const [name, server] of mergedServers) {
      this.servers.set(server.id, server);
    }
  }

  /**
   * Register a server at runtime
   */
  registerServer(server: MCPServer): void {
    this.servers.set(server.id, server);
  }

  /**
   * Unregister a server
   */
  unregisterServer(serverId: string): boolean {
    return this.servers.delete(serverId);
  }

  /**
   * Get all registered servers
   */
  getServers(): MCPServer[] {
    return Array.from(this.servers.values());
  }

  /**
   * Get a specific server by ID
   */
  getServer(serverId: string): MCPServer | undefined {
    return this.servers.get(serverId);
  }

  /**
   * Update server configuration
   */
  updateServer(serverId: string, updates: Partial<MCPServer>): boolean {
    const server = this.servers.get(serverId);
    if (!server) return false;

    const updatedServer = { ...server, ...updates };
    this.servers.set(serverId, updatedServer);
    return true;
  }

  /**
   * Save current server configuration to workspace config
   */
  async saveWorkspaceConfig(): Promise<void> {
    const config: MCPClientConfig = {
      servers: Array.from(this.servers.values()),
      defaultTimeout: 30000,
      maxConcurrentCalls: 10,
      enableLogging: true,
      logLevel: 'info'
    };

    await this.saveConfigFile(this.config.workspaceConfigPath!, config);
  }

  /**
   * Create default MCP configuration
   */
  createDefaultConfig(): MCPClientConfig {
    return {
      servers: [
        {
          id: 'filesystem',
          name: 'Filesystem Tools',
          command: 'uvx',
          args: ['mcp-server-filesystem'],
          env: {},
          disabled: false,
          autoApprove: ['read_file', 'list_directory'],
          maxReconnectAttempts: 3,
          reconnectDelay: 1000
        },
        {
          id: 'git',
          name: 'Git Tools',
          command: 'uvx',
          args: ['mcp-server-git'],
          env: {},
          disabled: false,
          autoApprove: ['git_status', 'git_diff'],
          maxReconnectAttempts: 3,
          reconnectDelay: 1000
        }
      ],
      defaultTimeout: 30000,
      maxConcurrentCalls: 10,
      enableLogging: true,
      logLevel: 'info'
    };
  }

  /**
   * Validate server configuration
   */
  validateServer(server: Partial<MCPServer>): string[] {
    const errors: string[] = [];

    if (!server.id) {
      errors.push('Server ID is required');
    }

    if (!server.name) {
      errors.push('Server name is required');
    }

    if (!server.command) {
      errors.push('Server command is required');
    }

    if (!server.args || !Array.isArray(server.args)) {
      errors.push('Server args must be an array');
    }

    if (server.env && typeof server.env !== 'object') {
      errors.push('Server env must be an object');
    }

    if (server.autoApprove && !Array.isArray(server.autoApprove)) {
      errors.push('Server autoApprove must be an array');
    }

    if (server.maxReconnectAttempts && (typeof server.maxReconnectAttempts !== 'number' || server.maxReconnectAttempts < 0)) {
      errors.push('Server maxReconnectAttempts must be a non-negative number');
    }

    if (server.reconnectDelay && (typeof server.reconnectDelay !== 'number' || server.reconnectDelay < 0)) {
      errors.push('Server reconnectDelay must be a non-negative number');
    }

    return errors;
  }

  /**
   * Get servers by status
   */
  getServersByStatus(enabled: boolean): MCPServer[] {
    return Array.from(this.servers.values()).filter(server => !server.disabled === enabled);
  }

  /**
   * Check if a server exists
   */
  hasServer(serverId: string): boolean {
    return this.servers.has(serverId);
  }

  /**
   * Get server count
   */
  getServerCount(): number {
    return this.servers.size;
  }

  private async loadConfigFile(path: string): Promise<MCPClientConfig | null> {
    try {
      await access(path);
      const content = await readFile(path, 'utf-8');
      const parsed = JSON.parse(content);
      
      // Handle both direct config and nested mcpServers format
      if (parsed.mcpServers) {
        return {
          servers: Object.entries(parsed.mcpServers).map(([id, config]: [string, any]) => ({
            id,
            name: config.name || id,
            command: config.command,
            args: config.args || [],
            env: config.env || {},
            disabled: config.disabled || false,
            autoApprove: config.autoApprove || [],
            maxReconnectAttempts: config.maxReconnectAttempts || 3,
            reconnectDelay: config.reconnectDelay || 1000
          })),
          defaultTimeout: parsed.defaultTimeout || 30000,
          maxConcurrentCalls: parsed.maxConcurrentCalls || 10,
          enableLogging: parsed.enableLogging !== false,
          logLevel: parsed.logLevel || 'info'
        };
      }

      return parsed as MCPClientConfig;
    } catch (error) {
      return null;
    }
  }

  private async saveConfigFile(path: string, config: MCPClientConfig): Promise<void> {
    const content = JSON.stringify(config, null, 2);
    await writeFile(path, content, 'utf-8');
  }
}