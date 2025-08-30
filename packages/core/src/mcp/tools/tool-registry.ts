/**
 * Tool Registry
 * 
 * Manages bundled tool providers and provides a unified interface for tool execution.
 */

import { FilesystemTools, FilesystemToolsConfig } from './filesystem-tools.js';
import { GitTools, GitToolsConfig } from './git-tools.js';
import { BuildTools, BuildToolsConfig } from './build-tools.js';
import { DatabaseTools, DatabaseToolsConfig } from './database-tools.js';
import { MCPTool, ToolCallRequest, ToolCallResponse } from '../types.js';

export interface ToolRegistryConfig {
  workspaceRoot: string;
  filesystem?: FilesystemToolsConfig;
  git?: GitToolsConfig;
  build?: BuildToolsConfig;
  database?: DatabaseToolsConfig;
}

export class ToolRegistry {
  private filesystemTools?: FilesystemTools;
  private gitTools?: GitTools;
  private buildTools?: BuildTools;
  private databaseTools?: DatabaseTools;
  private config: ToolRegistryConfig;

  constructor(config: ToolRegistryConfig) {
    this.config = config;
    this.initializeTools();
  }

  private initializeTools(): void {
    // Initialize filesystem tools
    if (this.config.filesystem !== false) {
      const fsConfig: FilesystemToolsConfig = {
        workspaceRoot: this.config.workspaceRoot,
        ...this.config.filesystem
      };
      this.filesystemTools = new FilesystemTools(fsConfig);
    }

    // Initialize Git tools
    if (this.config.git !== false) {
      const gitConfig: GitToolsConfig = {
        workspaceRoot: this.config.workspaceRoot,
        ...this.config.git
      };
      this.gitTools = new GitTools(gitConfig);
    }

    // Initialize build tools
    if (this.config.build !== false) {
      const buildConfig: BuildToolsConfig = {
        workspaceRoot: this.config.workspaceRoot,
        ...this.config.build
      };
      this.buildTools = new BuildTools(buildConfig);
    }

    // Initialize database tools
    if (this.config.database) {
      this.databaseTools = new DatabaseTools(this.config.database);
    }
  }

  /**
   * Get all available tools from all providers
   */
  getAllTools(): MCPTool[] {
    const tools: MCPTool[] = [];

    if (this.filesystemTools) {
      tools.push(...this.filesystemTools.getTools());
    }

    if (this.gitTools) {
      tools.push(...this.gitTools.getTools());
    }

    if (this.buildTools) {
      tools.push(...this.buildTools.getTools());
    }

    if (this.databaseTools) {
      tools.push(...this.databaseTools.getTools());
    }

    return tools;
  }

  /**
   * Get tools by category
   */
  getToolsByCategory(category: 'filesystem' | 'git' | 'build' | 'database'): MCPTool[] {
    switch (category) {
      case 'filesystem':
        return this.filesystemTools?.getTools() || [];
      case 'git':
        return this.gitTools?.getTools() || [];
      case 'build':
        return this.buildTools?.getTools() || [];
      case 'database':
        return this.databaseTools?.getTools() || [];
      default:
        return [];
    }
  }

  /**
   * Execute a tool by name
   */
  async executeTool(request: ToolCallRequest): Promise<ToolCallResponse> {
    const toolName = request.name;

    // Determine which provider handles this tool
    if (this.filesystemTools) {
      const fsTools = this.filesystemTools.getTools();
      if (fsTools.some(tool => tool.name === toolName)) {
        return this.filesystemTools.executeTool(request);
      }
    }

    if (this.gitTools) {
      const gitTools = this.gitTools.getTools();
      if (gitTools.some(tool => tool.name === toolName)) {
        return this.gitTools.executeTool(request);
      }
    }

    if (this.buildTools) {
      const buildTools = this.buildTools.getTools();
      if (buildTools.some(tool => tool.name === toolName)) {
        return this.buildTools.executeTool(request);
      }
    }

    if (this.databaseTools) {
      const dbTools = this.databaseTools.getTools();
      if (dbTools.some(tool => tool.name === toolName)) {
        return this.databaseTools.executeTool(request);
      }
    }

    return {
      success: false,
      error: `Tool '${toolName}' not found in any provider`,
      metadata: {
        executionTimeMs: 0,
        serverId: 'unknown',
        toolName,
        timestamp: new Date()
      }
    };
  }

  /**
   * Check if a tool exists
   */
  hasTool(toolName: string): boolean {
    const allTools = this.getAllTools();
    return allTools.some(tool => tool.name === toolName);
  }

  /**
   * Get tool by name
   */
  getTool(toolName: string): MCPTool | undefined {
    const allTools = this.getAllTools();
    return allTools.find(tool => tool.name === toolName);
  }

  /**
   * Update configuration for a specific provider
   */
  updateProviderConfig(provider: 'filesystem' | 'git' | 'build' | 'database', config: any): void {
    switch (provider) {
      case 'filesystem':
        if (this.filesystemTools) {
          this.config.filesystem = { ...this.config.filesystem, ...config };
          this.filesystemTools = new FilesystemTools({
            workspaceRoot: this.config.workspaceRoot,
            ...this.config.filesystem
          });
        }
        break;
      case 'git':
        if (this.gitTools) {
          this.config.git = { ...this.config.git, ...config };
          this.gitTools = new GitTools({
            workspaceRoot: this.config.workspaceRoot,
            ...this.config.git
          });
        }
        break;
      case 'build':
        if (this.buildTools) {
          this.config.build = { ...this.config.build, ...config };
          this.buildTools = new BuildTools({
            workspaceRoot: this.config.workspaceRoot,
            ...this.config.build
          });
        }
        break;
      case 'database':
        if (this.databaseTools && config) {
          this.config.database = { ...this.config.database, ...config };
          this.databaseTools = new DatabaseTools(this.config.database);
        }
        break;
    }
  }

  /**
   * Enable or disable a provider
   */
  setProviderEnabled(provider: 'filesystem' | 'git' | 'build' | 'database', enabled: boolean): void {
    if (enabled) {
      // Re-initialize the provider if it was disabled
      switch (provider) {
        case 'filesystem':
          if (!this.filesystemTools) {
            this.filesystemTools = new FilesystemTools({
              workspaceRoot: this.config.workspaceRoot,
              ...this.config.filesystem
            });
          }
          break;
        case 'git':
          if (!this.gitTools) {
            this.gitTools = new GitTools({
              workspaceRoot: this.config.workspaceRoot,
              ...this.config.git
            });
          }
          break;
        case 'build':
          if (!this.buildTools) {
            this.buildTools = new BuildTools({
              workspaceRoot: this.config.workspaceRoot,
              ...this.config.build
            });
          }
          break;
        case 'database':
          if (!this.databaseTools && this.config.database) {
            this.databaseTools = new DatabaseTools(this.config.database);
          }
          break;
      }
    } else {
      // Disable the provider
      switch (provider) {
        case 'filesystem':
          this.filesystemTools = undefined;
          break;
        case 'git':
          this.gitTools = undefined;
          break;
        case 'build':
          this.buildTools = undefined;
          break;
        case 'database':
          this.databaseTools = undefined;
          break;
      }
    }
  }

  /**
   * Get provider status
   */
  getProviderStatus(): Record<string, boolean> {
    return {
      filesystem: !!this.filesystemTools,
      git: !!this.gitTools,
      build: !!this.buildTools,
      database: !!this.databaseTools
    };
  }
}