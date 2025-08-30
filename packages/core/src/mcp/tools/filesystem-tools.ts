/**
 * Filesystem Tools
 * 
 * Provides secure filesystem operations with path validation and access controls.
 */

import { readFile, writeFile, readdir, stat, access, mkdir } from 'node:fs/promises';
import { join, resolve, relative, dirname } from 'node:path';
import { constants } from 'node:fs';
import { MCPTool, ToolCallRequest, ToolCallResponse } from '../types.js';

export interface FilesystemToolsConfig {
  workspaceRoot: string;
  allowedPaths?: string[];
  blockedPaths?: string[];
  maxFileSize?: number;
  allowWrite?: boolean;
  allowDelete?: boolean;
}

export class FilesystemTools {
  private config: FilesystemToolsConfig;

  constructor(config: FilesystemToolsConfig) {
    this.config = {
      maxFileSize: 10 * 1024 * 1024, // 10MB default
      allowWrite: true,
      allowDelete: false,
      ...config
    };
  }

  /**
   * Get all available filesystem tools
   */
  getTools(): MCPTool[] {
    const tools: MCPTool[] = [
      {
        name: 'read_file',
        description: 'Read the contents of a file',
        inputSchema: {
          type: 'object',
          properties: {
            path: {
              type: 'string',
              description: 'Path to the file to read (relative to workspace root)'
            }
          },
          required: ['path']
        },
        serverId: 'filesystem'
      },
      {
        name: 'list_directory',
        description: 'List the contents of a directory',
        inputSchema: {
          type: 'object',
          properties: {
            path: {
              type: 'string',
              description: 'Path to the directory to list (relative to workspace root)'
            },
            recursive: {
              type: 'boolean',
              description: 'Whether to list recursively'
            }
          },
          required: ['path']
        },
        serverId: 'filesystem'
      },
      {
        name: 'file_info',
        description: 'Get information about a file or directory',
        inputSchema: {
          type: 'object',
          properties: {
            path: {
              type: 'string',
              description: 'Path to the file or directory'
            }
          },
          required: ['path']
        },
        serverId: 'filesystem'
      },
      {
        name: 'search_files',
        description: 'Search for files matching a pattern',
        inputSchema: {
          type: 'object',
          properties: {
            pattern: {
              type: 'string',
              description: 'Glob pattern to search for'
            },
            path: {
              type: 'string',
              description: 'Directory to search in (defaults to workspace root)'
            }
          },
          required: ['pattern']
        },
        serverId: 'filesystem'
      }
    ];

    if (this.config.allowWrite) {
      tools.push(
        {
          name: 'write_file',
          description: 'Write content to a file',
          inputSchema: {
            type: 'object',
            properties: {
              path: {
                type: 'string',
                description: 'Path to the file to write'
              },
              content: {
                type: 'string',
                description: 'Content to write to the file'
              },
              create_dirs: {
                type: 'boolean',
                description: 'Whether to create parent directories if they don\'t exist'
              }
            },
            required: ['path', 'content']
          },
          serverId: 'filesystem'
        },
        {
          name: 'create_directory',
          description: 'Create a directory',
          inputSchema: {
            type: 'object',
            properties: {
              path: {
                type: 'string',
                description: 'Path to the directory to create'
              },
              recursive: {
                type: 'boolean',
                description: 'Whether to create parent directories'
              }
            },
            required: ['path']
          },
          serverId: 'filesystem'
        }
      );
    }

    return tools;
  }

  /**
   * Execute a filesystem tool
   */
  async executeTool(request: ToolCallRequest): Promise<ToolCallResponse> {
    const startTime = Date.now();

    try {
      let result: any;

      switch (request.name) {
        case 'read_file':
          result = await this.readFile(request.arguments.path);
          break;
        case 'write_file':
          result = await this.writeFile(
            request.arguments.path,
            request.arguments.content,
            request.arguments.create_dirs
          );
          break;
        case 'list_directory':
          result = await this.listDirectory(request.arguments.path, request.arguments.recursive);
          break;
        case 'create_directory':
          result = await this.createDirectory(request.arguments.path, request.arguments.recursive);
          break;
        case 'file_info':
          result = await this.getFileInfo(request.arguments.path);
          break;
        case 'search_files':
          result = await this.searchFiles(request.arguments.pattern, request.arguments.path);
          break;
        default:
          throw new Error(`Unknown filesystem tool: ${request.name}`);
      }

      return {
        success: true,
        result,
        metadata: {
          executionTimeMs: Date.now() - startTime,
          serverId: 'filesystem',
          toolName: request.name,
          timestamp: new Date()
        }
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          executionTimeMs: Date.now() - startTime,
          serverId: 'filesystem',
          toolName: request.name,
          timestamp: new Date()
        }
      };
    }
  }

  private async readFile(path: string): Promise<{ content: string; size: number; encoding: string }> {
    const resolvedPath = this.resolvePath(path);
    this.validatePath(resolvedPath, 'read');

    const stats = await stat(resolvedPath);
    if (stats.size > this.config.maxFileSize!) {
      throw new Error(`File too large: ${stats.size} bytes (max: ${this.config.maxFileSize})`);
    }

    const content = await readFile(resolvedPath, 'utf-8');
    return {
      content,
      size: stats.size,
      encoding: 'utf-8'
    };
  }

  private async writeFile(path: string, content: string, createDirs = false): Promise<{ written: boolean; size: number }> {
    const resolvedPath = this.resolvePath(path);
    this.validatePath(resolvedPath, 'write');

    if (Buffer.byteLength(content, 'utf-8') > this.config.maxFileSize!) {
      throw new Error(`Content too large: ${Buffer.byteLength(content, 'utf-8')} bytes (max: ${this.config.maxFileSize})`);
    }

    if (createDirs) {
      await mkdir(dirname(resolvedPath), { recursive: true });
    }

    await writeFile(resolvedPath, content, 'utf-8');
    const stats = await stat(resolvedPath);

    return {
      written: true,
      size: stats.size
    };
  }

  private async listDirectory(path: string, recursive = false): Promise<{ entries: Array<{ name: string; type: string; size?: number }> }> {
    const resolvedPath = this.resolvePath(path);
    this.validatePath(resolvedPath, 'read');

    const entries = await readdir(resolvedPath, { withFileTypes: true });
    const result = [];

    for (const entry of entries) {
      const entryPath = join(resolvedPath, entry.name);
      const stats = await stat(entryPath);

      result.push({
        name: entry.name,
        type: entry.isDirectory() ? 'directory' : 'file',
        size: entry.isFile() ? stats.size : undefined
      });

      if (recursive && entry.isDirectory()) {
        try {
          const subEntries = await this.listDirectory(join(path, entry.name), true);
          result.push(...subEntries.entries.map(sub => ({
            ...sub,
            name: join(entry.name, sub.name)
          })));
        } catch (error) {
          // Skip directories we can't read
        }
      }
    }

    return { entries: result };
  }

  private async createDirectory(path: string, recursive = false): Promise<{ created: boolean }> {
    const resolvedPath = this.resolvePath(path);
    this.validatePath(resolvedPath, 'write');

    await mkdir(resolvedPath, { recursive });
    return { created: true };
  }

  private async getFileInfo(path: string): Promise<{ name: string; type: string; size: number; modified: string; permissions: string }> {
    const resolvedPath = this.resolvePath(path);
    this.validatePath(resolvedPath, 'read');

    const stats = await stat(resolvedPath);
    
    return {
      name: relative(this.config.workspaceRoot, resolvedPath),
      type: stats.isDirectory() ? 'directory' : 'file',
      size: stats.size,
      modified: stats.mtime.toISOString(),
      permissions: stats.mode.toString(8)
    };
  }

  private async searchFiles(pattern: string, searchPath = '.'): Promise<{ matches: string[] }> {
    const resolvedPath = this.resolvePath(searchPath);
    this.validatePath(resolvedPath, 'read');

    // Simple glob-like pattern matching (basic implementation)
    const regex = new RegExp(
      pattern
        .replace(/\./g, '\\.')
        .replace(/\*/g, '.*')
        .replace(/\?/g, '.')
    );

    const matches: string[] = [];
    
    const searchRecursive = async (dir: string) => {
      try {
        const entries = await readdir(dir, { withFileTypes: true });
        
        for (const entry of entries) {
          const fullPath = join(dir, entry.name);
          const relativePath = relative(this.config.workspaceRoot, fullPath);
          
          if (regex.test(entry.name) || regex.test(relativePath)) {
            matches.push(relativePath);
          }
          
          if (entry.isDirectory()) {
            await searchRecursive(fullPath);
          }
        }
      } catch (error) {
        // Skip directories we can't read
      }
    };

    await searchRecursive(resolvedPath);
    return { matches };
  }

  private resolvePath(path: string): string {
    // Resolve relative to workspace root
    const resolved = resolve(this.config.workspaceRoot, path);
    
    // Ensure the path is within the workspace
    const relativePath = relative(this.config.workspaceRoot, resolved);
    if (relativePath.startsWith('..')) {
      throw new Error(`Path outside workspace: ${path}`);
    }
    
    return resolved;
  }

  private validatePath(resolvedPath: string, operation: 'read' | 'write'): void {
    const relativePath = relative(this.config.workspaceRoot, resolvedPath);

    // Check blocked paths
    if (this.config.blockedPaths) {
      for (const blockedPath of this.config.blockedPaths) {
        if (relativePath.startsWith(blockedPath)) {
          throw new Error(`Access denied to blocked path: ${relativePath}`);
        }
      }
    }

    // Check allowed paths (if specified)
    if (this.config.allowedPaths && this.config.allowedPaths.length > 0) {
      const isAllowed = this.config.allowedPaths.some(allowedPath => 
        relativePath.startsWith(allowedPath)
      );
      
      if (!isAllowed) {
        throw new Error(`Access denied to path: ${relativePath}`);
      }
    }

    // Check write permissions
    if (operation === 'write' && !this.config.allowWrite) {
      throw new Error('Write operations are disabled');
    }
  }
}