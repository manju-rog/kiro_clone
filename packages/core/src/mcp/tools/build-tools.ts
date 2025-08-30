/**
 * Build System Tools
 * 
 * Provides sandboxed build operations for various package managers and build systems.
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MCPTool, ToolCallRequest, ToolCallResponse } from '../types.js';

const execFileAsync = promisify(execFile);

export interface BuildToolsConfig {
  workspaceRoot: string;
  allowInstall?: boolean;
  allowBuild?: boolean;
  allowTest?: boolean;
  timeout?: number;
  maxOutputSize?: number;
}

export class BuildTools {
  private config: BuildToolsConfig;

  constructor(config: BuildToolsConfig) {
    this.config = {
      allowInstall: false,
      allowBuild: true,
      allowTest: true,
      timeout: 300000, // 5 minutes
      maxOutputSize: 10 * 1024 * 1024, // 10MB
      ...config
    };
  }

  /**
   * Get all available build tools
   */
  getTools(): MCPTool[] {
    const tools: MCPTool[] = [
      {
        name: 'detect_build_system',
        description: 'Detect the build system used in the project',
        inputSchema: {
          type: 'object',
          properties: {}
        },
        serverId: 'build'
      },
      {
        name: 'list_scripts',
        description: 'List available build scripts',
        inputSchema: {
          type: 'object',
          properties: {
            build_system: {
              type: 'string',
              enum: ['npm', 'yarn', 'pnpm', 'pip', 'poetry', 'maven', 'gradle', 'cargo'],
              description: 'Specific build system to check'
            }
          }
        },
        serverId: 'build'
      }
    ];

    if (this.config.allowBuild) {
      tools.push({
        name: 'run_build',
        description: 'Run a build command',
        inputSchema: {
          type: 'object',
          properties: {
            command: {
              type: 'string',
              description: 'Build command to run (e.g., "build", "compile")'
            },
            build_system: {
              type: 'string',
              enum: ['npm', 'yarn', 'pnpm', 'pip', 'poetry', 'maven', 'gradle', 'cargo'],
              description: 'Build system to use'
            },
            args: {
              type: 'array',
              items: { type: 'string' },
              description: 'Additional arguments'
            }
          },
          required: ['command']
        },
        serverId: 'build'
      });
    }

    if (this.config.allowTest) {
      tools.push({
        name: 'run_tests',
        description: 'Run tests',
        inputSchema: {
          type: 'object',
          properties: {
            test_command: {
              type: 'string',
              description: 'Test command to run (defaults to "test")'
            },
            build_system: {
              type: 'string',
              enum: ['npm', 'yarn', 'pnpm', 'pip', 'poetry', 'maven', 'gradle', 'cargo'],
              description: 'Build system to use'
            },
            pattern: {
              type: 'string',
              description: 'Test pattern or specific test file'
            },
            coverage: {
              type: 'boolean',
              description: 'Run with coverage'
            }
          }
        },
        serverId: 'build'
      });
    }

    if (this.config.allowInstall) {
      tools.push({
        name: 'install_dependencies',
        description: 'Install project dependencies',
        inputSchema: {
          type: 'object',
          properties: {
            build_system: {
              type: 'string',
              enum: ['npm', 'yarn', 'pnpm', 'pip', 'poetry', 'maven', 'gradle', 'cargo'],
              description: 'Build system to use'
            },
            dev: {
              type: 'boolean',
              description: 'Install development dependencies'
            }
          }
        },
        serverId: 'build'
      });
    }

    return tools;
  }

  /**
   * Execute a build tool
   */
  async executeTool(request: ToolCallRequest): Promise<ToolCallResponse> {
    const startTime = Date.now();

    try {
      let result: any;

      switch (request.name) {
        case 'detect_build_system':
          result = await this.detectBuildSystem();
          break;
        case 'list_scripts':
          result = await this.listScripts(request.arguments.build_system);
          break;
        case 'run_build':
          result = await this.runBuild(request.arguments);
          break;
        case 'run_tests':
          result = await this.runTests(request.arguments);
          break;
        case 'install_dependencies':
          result = await this.installDependencies(request.arguments);
          break;
        default:
          throw new Error(`Unknown build tool: ${request.name}`);
      }

      return {
        success: true,
        result,
        metadata: {
          executionTimeMs: Date.now() - startTime,
          serverId: 'build',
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
          serverId: 'build',
          toolName: request.name,
          timestamp: new Date()
        }
      };
    }
  }

  private async detectBuildSystem(): Promise<{ detected: string[]; primary?: string }> {
    const detected: string[] = [];
    let primary: string | undefined;

    // Check for various build system files
    const buildSystemFiles = [
      { file: 'package.json', system: 'npm' },
      { file: 'yarn.lock', system: 'yarn' },
      { file: 'pnpm-lock.yaml', system: 'pnpm' },
      { file: 'requirements.txt', system: 'pip' },
      { file: 'pyproject.toml', system: 'poetry' },
      { file: 'pom.xml', system: 'maven' },
      { file: 'build.gradle', system: 'gradle' },
      { file: 'Cargo.toml', system: 'cargo' }
    ];

    for (const { file, system } of buildSystemFiles) {
      try {
        await access(join(this.config.workspaceRoot, file));
        detected.push(system);
        
        if (!primary) {
          primary = system;
        }
      } catch (error) {
        // File doesn't exist, continue
      }
    }

    // Determine primary build system based on lock files
    if (detected.includes('pnpm')) primary = 'pnpm';
    else if (detected.includes('yarn')) primary = 'yarn';
    else if (detected.includes('poetry')) primary = 'poetry';

    return { detected, primary };
  }

  private async listScripts(buildSystem?: string): Promise<{ scripts: Record<string, string>; build_system: string }> {
    if (!buildSystem) {
      const detection = await this.detectBuildSystem();
      buildSystem = detection.primary || detection.detected[0];
      
      if (!buildSystem) {
        throw new Error('No build system detected');
      }
    }

    const scripts: Record<string, string> = {};

    switch (buildSystem) {
      case 'npm':
      case 'yarn':
      case 'pnpm': {
        const packageJsonPath = join(this.config.workspaceRoot, 'package.json');
        try {
          const content = await readFile(packageJsonPath, 'utf-8');
          const packageJson = JSON.parse(content);
          Object.assign(scripts, packageJson.scripts || {});
        } catch (error) {
          throw new Error('Could not read package.json');
        }
        break;
      }
      
      case 'poetry': {
        const pyprojectPath = join(this.config.workspaceRoot, 'pyproject.toml');
        try {
          const content = await readFile(pyprojectPath, 'utf-8');
          // Basic TOML parsing for scripts section
          const scriptMatch = content.match(/\[tool\.poetry\.scripts\]([\s\S]*?)(?=\[|$)/);
          if (scriptMatch) {
            const scriptLines = scriptMatch[1].split('\n').filter(line => line.includes('='));
            for (const line of scriptLines) {
              const [key, value] = line.split('=').map(s => s.trim());
              if (key && value) {
                scripts[key] = value.replace(/"/g, '');
              }
            }
          }
        } catch (error) {
          // pyproject.toml might not have scripts
        }
        break;
      }
      
      case 'maven': {
        // Maven doesn't have scripts like npm, but we can list common goals
        Object.assign(scripts, {
          'compile': 'mvn compile',
          'test': 'mvn test',
          'package': 'mvn package',
          'install': 'mvn install',
          'clean': 'mvn clean'
        });
        break;
      }
      
      case 'gradle': {
        // List common Gradle tasks
        Object.assign(scripts, {
          'build': 'gradle build',
          'test': 'gradle test',
          'clean': 'gradle clean',
          'assemble': 'gradle assemble'
        });
        break;
      }
      
      case 'cargo': {
        Object.assign(scripts, {
          'build': 'cargo build',
          'test': 'cargo test',
          'run': 'cargo run',
          'check': 'cargo check',
          'clean': 'cargo clean'
        });
        break;
      }
    }

    return { scripts, build_system: buildSystem };
  }

  private async runBuild(options: any): Promise<{ output: string; exit_code: number; build_system: string }> {
    let buildSystem = options.build_system;
    
    if (!buildSystem) {
      const detection = await this.detectBuildSystem();
      buildSystem = detection.primary || detection.detected[0];
    }

    if (!buildSystem) {
      throw new Error('No build system detected');
    }

    const command = this.getBuildCommand(buildSystem, options.command, options.args);
    const { stdout, stderr, exitCode } = await this.execCommand(command.cmd, command.args);

    return {
      output: stdout + (stderr ? `\nSTDERR:\n${stderr}` : ''),
      exit_code: exitCode || 0,
      build_system: buildSystem
    };
  }

  private async runTests(options: any): Promise<{ output: string; exit_code: number; build_system: string }> {
    let buildSystem = options.build_system;
    
    if (!buildSystem) {
      const detection = await this.detectBuildSystem();
      buildSystem = detection.primary || detection.detected[0];
    }

    if (!buildSystem) {
      throw new Error('No build system detected');
    }

    const testCommand = options.test_command || 'test';
    const args: string[] = [];
    
    if (options.pattern) {
      args.push(options.pattern);
    }
    
    if (options.coverage) {
      switch (buildSystem) {
        case 'npm':
        case 'yarn':
        case 'pnpm':
          args.unshift('--coverage');
          break;
        case 'pip':
        case 'poetry':
          args.unshift('--cov');
          break;
      }
    }

    const command = this.getBuildCommand(buildSystem, testCommand, args);
    const { stdout, stderr, exitCode } = await this.execCommand(command.cmd, command.args);

    return {
      output: stdout + (stderr ? `\nSTDERR:\n${stderr}` : ''),
      exit_code: exitCode || 0,
      build_system: buildSystem
    };
  }

  private async installDependencies(options: any): Promise<{ output: string; exit_code: number; build_system: string }> {
    let buildSystem = options.build_system;
    
    if (!buildSystem) {
      const detection = await this.detectBuildSystem();
      buildSystem = detection.primary || detection.detected[0];
    }

    if (!buildSystem) {
      throw new Error('No build system detected');
    }

    const args: string[] = [];
    
    if (options.dev) {
      switch (buildSystem) {
        case 'npm':
          args.push('--save-dev');
          break;
        case 'yarn':
        case 'pnpm':
          args.push('--dev');
          break;
        case 'pip':
          args.push('--dev');
          break;
        case 'poetry':
          args.push('--dev');
          break;
      }
    }

    const command = this.getBuildCommand(buildSystem, 'install', args);
    const { stdout, stderr, exitCode } = await this.execCommand(command.cmd, command.args);

    return {
      output: stdout + (stderr ? `\nSTDERR:\n${stderr}` : ''),
      exit_code: exitCode || 0,
      build_system: buildSystem
    };
  }

  private getBuildCommand(buildSystem: string, command: string, args: string[] = []): { cmd: string; args: string[] } {
    switch (buildSystem) {
      case 'npm':
        return { cmd: 'npm', args: ['run', command, ...args] };
      case 'yarn':
        return { cmd: 'yarn', args: [command, ...args] };
      case 'pnpm':
        return { cmd: 'pnpm', args: ['run', command, ...args] };
      case 'pip':
        return { cmd: 'pip', args: [command, ...args] };
      case 'poetry':
        return { cmd: 'poetry', args: ['run', command, ...args] };
      case 'maven':
        return { cmd: 'mvn', args: [command, ...args] };
      case 'gradle':
        return { cmd: 'gradle', args: [command, ...args] };
      case 'cargo':
        return { cmd: 'cargo', args: [command, ...args] };
      default:
        throw new Error(`Unsupported build system: ${buildSystem}`);
    }
  }

  private async execCommand(cmd: string, args: string[]): Promise<{ stdout: string; stderr: string; exitCode?: number }> {
    try {
      const { stdout, stderr } = await execFileAsync(cmd, args, {
        cwd: this.config.workspaceRoot,
        timeout: this.config.timeout,
        maxBuffer: this.config.maxOutputSize
      });
      
      return { stdout, stderr, exitCode: 0 };
    } catch (error: any) {
      return {
        stdout: error.stdout || '',
        stderr: error.stderr || error.message,
        exitCode: error.code || 1
      };
    }
  }
}