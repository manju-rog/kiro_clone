/**
 * High-level container orchestration service
 */

import { DockerManager } from './docker-manager.js';
import { getContainerImage, getDefaultResources } from './language-configs.js';
import {
  ContainerManager,
  ContainerConfig,
  ContainerResult,
  ExecutionRequest,
  ContainerInfo,
  FileInput
} from './types.js';

export interface OrchestratorConfig {
  /** Default timeout for container operations in milliseconds */
  defaultTimeoutMs?: number;
  /** Maximum number of concurrent containers */
  maxConcurrentContainers?: number;
  /** Enable automatic cleanup */
  enableAutoCleanup?: boolean;
  /** Docker connection options */
  dockerOptions?: any;
}

export class ContainerOrchestrator {
  private containerManager: ContainerManager;
  private config: Required<OrchestratorConfig>;
  private activeExecutions = new Map<string, Promise<ContainerResult>>();

  constructor(config: OrchestratorConfig = {}) {
    this.config = {
      defaultTimeoutMs: config.defaultTimeoutMs || 5 * 60 * 1000, // 5 minutes
      maxConcurrentContainers: config.maxConcurrentContainers || 10,
      enableAutoCleanup: config.enableAutoCleanup ?? true,
      dockerOptions: config.dockerOptions || {}
    };

    this.containerManager = new DockerManager(this.config.dockerOptions);
  }

  /**
   * Execute a command in a new container
   */
  async execute(request: ExecutionRequest): Promise<ContainerResult> {
    // Check concurrent container limit
    if (this.activeExecutions.size >= this.config.maxConcurrentContainers) {
      throw new Error(`Maximum concurrent containers (${this.config.maxConcurrentContainers}) exceeded`);
    }

    const executionId = this.generateExecutionId();
    
    const executionPromise = this.executeInternal(request);
    this.activeExecutions.set(executionId, executionPromise);

    try {
      const result = await executionPromise;
      return result;
    } finally {
      this.activeExecutions.delete(executionId);
    }
  }

  /**
   * Execute a command for a specific language/framework
   */
  async executeForLanguage(
    language: string,
    command: string[],
    options: {
      framework?: string;
      files?: FileInput[];
      input?: string;
      workingDir?: string;
      env?: Record<string, string>;
      timeoutMs?: number;
      enableNetwork?: boolean;
    } = {}
  ): Promise<ContainerResult> {
    const image = getContainerImage(language, options.framework);
    const resources = getDefaultResources(language);

    const config: ContainerConfig = {
      image,
      workingDir: options.workingDir || '/workspace',
      env: options.env,
      resources,
      network: {
        enabled: options.enableNetwork || false
      },
      timeoutMs: options.timeoutMs || this.config.defaultTimeoutMs
    };

    const request: ExecutionRequest = {
      command,
      config,
      input: options.input,
      files: options.files
    };

    return this.execute(request);
  }

  /**
   * Get information about active containers
   */
  async getActiveContainers(): Promise<ContainerInfo[]> {
    return this.containerManager.listContainers();
  }

  /**
   * Get container logs
   */
  async getContainerLogs(containerId: string): Promise<{ stdout: string; stderr: string }> {
    return this.containerManager.getContainerLogs(containerId);
  }

  /**
   * Force cleanup of all containers
   */
  async cleanup(): Promise<void> {
    await this.containerManager.cleanup();
  }

  /**
   * Shutdown the orchestrator
   */
  async shutdown(): Promise<void> {
    // Wait for active executions to complete (with timeout)
    const activePromises = Array.from(this.activeExecutions.values());
    if (activePromises.length > 0) {
      console.log(`Waiting for ${activePromises.length} active executions to complete...`);
      
      try {
        await Promise.race([
          Promise.all(activePromises),
          new Promise((_, reject) => 
            setTimeout(() => reject(new Error('Shutdown timeout')), 30000)
          )
        ]);
      } catch (error) {
        console.warn('Some executions did not complete during shutdown:', error);
      }
    }

    // Shutdown container manager
    if (this.containerManager instanceof DockerManager) {
      await this.containerManager.shutdown();
    }
  }

  private async executeInternal(request: ExecutionRequest): Promise<ContainerResult> {
    let containerId: string | undefined;

    try {
      // Create container
      containerId = await this.containerManager.createContainer(request.config);

      // Copy files if provided
      if (request.files && request.files.length > 0) {
        await this.containerManager.copyFilesToContainer(containerId, request.files);
      }

      // Execute command with timeout
      const timeoutMs = request.config.timeoutMs || this.config.defaultTimeoutMs;
      
      const result = await Promise.race([
        this.containerManager.executeCommand(containerId, request.command, request.input),
        new Promise<never>((_, reject) => 
          setTimeout(() => reject(new Error('Execution timeout')), timeoutMs)
        )
      ]);

      return result;
    } catch (error) {
      throw new Error(`Container execution failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      // Always cleanup container
      if (containerId) {
        try {
          await this.containerManager.destroyContainer(containerId);
        } catch (cleanupError) {
          console.warn(`Failed to cleanup container ${containerId}:`, cleanupError);
        }
      }
    }
  }

  private generateExecutionId(): string {
    return `exec_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
}

/**
 * Utility functions for common execution patterns
 */
export class ExecutionUtils {
  constructor(private orchestrator: ContainerOrchestrator) {}

  /**
   * Run tests for a project
   */
  async runTests(
    language: string,
    testCommand: string[],
    projectFiles: FileInput[],
    options: {
      framework?: string;
      workingDir?: string;
      env?: Record<string, string>;
    } = {}
  ): Promise<ContainerResult> {
    return this.orchestrator.executeForLanguage(
      language,
      testCommand,
      {
        ...options,
        files: projectFiles,
        enableNetwork: false // Tests should not need network access
      }
    );
  }

  /**
   * Build a project
   */
  async buildProject(
    language: string,
    buildCommand: string[],
    projectFiles: FileInput[],
    options: {
      framework?: string;
      workingDir?: string;
      env?: Record<string, string>;
      enableNetwork?: boolean;
    } = {}
  ): Promise<ContainerResult> {
    return this.orchestrator.executeForLanguage(
      language,
      buildCommand,
      {
        ...options,
        files: projectFiles,
        enableNetwork: options.enableNetwork || false
      }
    );
  }

  /**
   * Lint code
   */
  async lintCode(
    language: string,
    lintCommand: string[],
    sourceFiles: FileInput[],
    options: {
      workingDir?: string;
      env?: Record<string, string>;
    } = {}
  ): Promise<ContainerResult> {
    return this.orchestrator.executeForLanguage(
      language,
      lintCommand,
      {
        ...options,
        files: sourceFiles,
        enableNetwork: false
      }
    );
  }

  /**
   * Type check code
   */
  async typeCheck(
    language: string,
    typeCheckCommand: string[],
    sourceFiles: FileInput[],
    options: {
      workingDir?: string;
      env?: Record<string, string>;
    } = {}
  ): Promise<ContainerResult> {
    return this.orchestrator.executeForLanguage(
      language,
      typeCheckCommand,
      {
        ...options,
        files: sourceFiles,
        enableNetwork: false
      }
    );
  }
}