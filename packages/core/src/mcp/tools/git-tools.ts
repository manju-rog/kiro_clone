/**
 * Git Tools
 * 
 * Provides safe Git operations with repository validation and security controls.
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { access, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { MCPTool, ToolCallRequest, ToolCallResponse } from '../types.js';

const execFileAsync = promisify(execFile);

export interface GitToolsConfig {
  workspaceRoot: string;
  allowCommit?: boolean;
  allowPush?: boolean;
  allowBranchOperations?: boolean;
  maxDiffSize?: number;
  gitPath?: string;
}

export class GitTools {
  private config: GitToolsConfig;

  constructor(config: GitToolsConfig) {
    this.config = {
      allowCommit: false,
      allowPush: false,
      allowBranchOperations: true,
      maxDiffSize: 1024 * 1024, // 1MB
      gitPath: 'git',
      ...config
    };
  }

  /**
   * Get all available Git tools
   */
  getTools(): MCPTool[] {
    const tools: MCPTool[] = [
      {
        name: 'git_status',
        description: 'Get the current Git status',
        inputSchema: {
          type: 'object',
          properties: {
            porcelain: {
              type: 'boolean',
              description: 'Use porcelain format for machine-readable output'
            }
          }
        },
        serverId: 'git'
      },
      {
        name: 'git_diff',
        description: 'Show differences between commits, commit and working tree, etc',
        inputSchema: {
          type: 'object',
          properties: {
            staged: {
              type: 'boolean',
              description: 'Show staged changes'
            },
            file: {
              type: 'string',
              description: 'Specific file to show diff for'
            },
            commit: {
              type: 'string',
              description: 'Commit hash to compare against'
            }
          }
        },
        serverId: 'git'
      },
      {
        name: 'git_log',
        description: 'Show commit history',
        inputSchema: {
          type: 'object',
          properties: {
            limit: {
              type: 'number',
              description: 'Maximum number of commits to show'
            },
            oneline: {
              type: 'boolean',
              description: 'Show one line per commit'
            },
            file: {
              type: 'string',
              description: 'Show history for specific file'
            }
          }
        },
        serverId: 'git'
      },
      {
        name: 'git_show',
        description: 'Show information about a specific commit',
        inputSchema: {
          type: 'object',
          properties: {
            commit: {
              type: 'string',
              description: 'Commit hash to show'
            },
            stat: {
              type: 'boolean',
              description: 'Show diffstat'
            }
          },
          required: ['commit']
        },
        serverId: 'git'
      }
    ];

    if (this.config.allowBranchOperations) {
      tools.push(
        {
          name: 'git_branch',
          description: 'List, create, or delete branches',
          inputSchema: {
            type: 'object',
            properties: {
              action: {
                type: 'string',
                enum: ['list', 'create', 'delete'],
                description: 'Action to perform'
              },
              name: {
                type: 'string',
                description: 'Branch name (required for create/delete)'
              },
              force: {
                type: 'boolean',
                description: 'Force delete branch'
              }
            },
            required: ['action']
          },
          serverId: 'git'
        },
        {
          name: 'git_checkout',
          description: 'Switch branches or restore working tree files',
          inputSchema: {
            type: 'object',
            properties: {
              branch: {
                type: 'string',
                description: 'Branch name to checkout'
              },
              create: {
                type: 'boolean',
                description: 'Create new branch'
              },
              file: {
                type: 'string',
                description: 'Specific file to checkout'
              }
            }
          },
          serverId: 'git'
        }
      );
    }

    if (this.config.allowCommit) {
      tools.push(
        {
          name: 'git_add',
          description: 'Add files to the staging area',
          inputSchema: {
            type: 'object',
            properties: {
              files: {
                type: 'array',
                items: { type: 'string' },
                description: 'Files to add'
              },
              all: {
                type: 'boolean',
                description: 'Add all modified files'
              }
            }
          },
          serverId: 'git'
        },
        {
          name: 'git_commit',
          description: 'Create a new commit',
          inputSchema: {
            type: 'object',
            properties: {
              message: {
                type: 'string',
                description: 'Commit message'
              },
              amend: {
                type: 'boolean',
                description: 'Amend the previous commit'
              }
            },
            required: ['message']
          },
          serverId: 'git'
        }
      );
    }

    return tools;
  }

  /**
   * Execute a Git tool
   */
  async executeTool(request: ToolCallRequest): Promise<ToolCallResponse> {
    const startTime = Date.now();

    try {
      await this.validateRepository();
      
      let result: any;

      switch (request.name) {
        case 'git_status':
          result = await this.getStatus(request.arguments.porcelain);
          break;
        case 'git_diff':
          result = await this.getDiff(request.arguments);
          break;
        case 'git_log':
          result = await this.getLog(request.arguments);
          break;
        case 'git_show':
          result = await this.showCommit(request.arguments.commit, request.arguments.stat);
          break;
        case 'git_branch':
          result = await this.manageBranch(request.arguments);
          break;
        case 'git_checkout':
          result = await this.checkout(request.arguments);
          break;
        case 'git_add':
          result = await this.addFiles(request.arguments);
          break;
        case 'git_commit':
          result = await this.commit(request.arguments.message, request.arguments.amend);
          break;
        default:
          throw new Error(`Unknown Git tool: ${request.name}`);
      }

      return {
        success: true,
        result,
        metadata: {
          executionTimeMs: Date.now() - startTime,
          serverId: 'git',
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
          serverId: 'git',
          toolName: request.name,
          timestamp: new Date()
        }
      };
    }
  }

  private async validateRepository(): Promise<void> {
    try {
      await access(join(this.config.workspaceRoot, '.git'));
    } catch (error) {
      throw new Error('Not a Git repository');
    }
  }

  private async execGit(args: string[]): Promise<{ stdout: string; stderr: string }> {
    try {
      const { stdout, stderr } = await execFileAsync(this.config.gitPath!, args, {
        cwd: this.config.workspaceRoot,
        maxBuffer: this.config.maxDiffSize
      });
      return { stdout, stderr };
    } catch (error: any) {
      throw new Error(`Git command failed: ${error.message}`);
    }
  }

  private async getStatus(porcelain = false): Promise<{ status: string; files: Array<{ file: string; status: string }> }> {
    const args = ['status'];
    if (porcelain) {
      args.push('--porcelain');
    }

    const { stdout } = await this.execGit(args);
    
    if (porcelain) {
      const files = stdout.split('\n')
        .filter(line => line.trim())
        .map(line => ({
          status: line.substring(0, 2),
          file: line.substring(3)
        }));
      
      return { status: stdout, files };
    }

    return { status: stdout, files: [] };
  }

  private async getDiff(options: any = {}): Promise<{ diff: string; stats?: string }> {
    const args = ['diff'];
    
    if (options.staged) {
      args.push('--staged');
    }
    
    if (options.commit) {
      args.push(options.commit);
    }
    
    if (options.file) {
      args.push('--', options.file);
    }

    const { stdout } = await this.execGit(args);
    
    if (stdout.length > this.config.maxDiffSize!) {
      throw new Error(`Diff too large: ${stdout.length} bytes (max: ${this.config.maxDiffSize})`);
    }

    return { diff: stdout };
  }

  private async getLog(options: any = {}): Promise<{ commits: Array<{ hash: string; message: string; author: string; date: string }> }> {
    const args = ['log'];
    
    if (options.limit) {
      args.push(`-${options.limit}`);
    }
    
    if (options.oneline) {
      args.push('--oneline');
    } else {
      args.push('--pretty=format:%H|%s|%an|%ad', '--date=iso');
    }
    
    if (options.file) {
      args.push('--', options.file);
    }

    const { stdout } = await this.execGit(args);
    
    if (options.oneline) {
      return { commits: [{ hash: '', message: stdout, author: '', date: '' }] };
    }

    const commits = stdout.split('\n')
      .filter(line => line.trim())
      .map(line => {
        const [hash, message, author, date] = line.split('|');
        return { hash, message, author, date };
      });

    return { commits };
  }

  private async showCommit(commit: string, showStat = false): Promise<{ commit: string; diff?: string; stat?: string }> {
    const args = ['show', commit];
    
    if (showStat) {
      args.push('--stat');
    }

    const { stdout } = await this.execGit(args);
    
    return { commit: stdout };
  }

  private async manageBranch(options: any): Promise<{ branches?: string[]; created?: boolean; deleted?: boolean }> {
    switch (options.action) {
      case 'list': {
        const { stdout } = await this.execGit(['branch']);
        const branches = stdout.split('\n')
          .map(line => line.replace(/^\*?\s*/, ''))
          .filter(line => line.trim());
        return { branches };
      }
      
      case 'create': {
        if (!options.name) {
          throw new Error('Branch name is required for create action');
        }
        await this.execGit(['branch', options.name]);
        return { created: true };
      }
      
      case 'delete': {
        if (!options.name) {
          throw new Error('Branch name is required for delete action');
        }
        const args = ['branch', options.force ? '-D' : '-d', options.name];
        await this.execGit(args);
        return { deleted: true };
      }
      
      default:
        throw new Error(`Unknown branch action: ${options.action}`);
    }
  }

  private async checkout(options: any): Promise<{ switched: boolean; created?: boolean }> {
    const args = ['checkout'];
    
    if (options.create) {
      args.push('-b');
    }
    
    if (options.branch) {
      args.push(options.branch);
    } else if (options.file) {
      args.push('--', options.file);
    } else {
      throw new Error('Either branch or file must be specified');
    }

    await this.execGit(args);
    return { switched: true, created: options.create };
  }

  private async addFiles(options: any): Promise<{ added: string[] }> {
    const args = ['add'];
    
    if (options.all) {
      args.push('-A');
    } else if (options.files && options.files.length > 0) {
      args.push(...options.files);
    } else {
      throw new Error('Either files array or all flag must be specified');
    }

    await this.execGit(args);
    return { added: options.files || ['all'] };
  }

  private async commit(message: string, amend = false): Promise<{ committed: boolean; hash?: string }> {
    const args = ['commit', '-m', message];
    
    if (amend) {
      args.push('--amend');
    }

    await this.execGit(args);
    
    // Get the commit hash
    const { stdout } = await this.execGit(['rev-parse', 'HEAD']);
    const hash = stdout.trim();

    return { committed: true, hash };
  }
}