/**
 * Sandbox runner service entry point
 */

import { ContainerOrchestrator, ExecutionUtils } from './container-orchestrator.js';
import { DockerManager } from './docker-manager.js';
import { TestRunner } from './test-runner.js';
import { ValidationPipeline } from './validation-pipeline.js';
import { getLanguageConfig, getContainerImage, getSupportedLanguages } from './language-configs.js';

export * from './types.js';
export * from './container-orchestrator.js';
export * from './docker-manager.js';
export * from './language-configs.js';
export * from './test-runner.js';
export * from './validation-pipeline.js';
export * from './security-manager.js';
export * from './network-manager.js';

export class SandboxRunnerService {
  private orchestrator: ContainerOrchestrator;
  private utils: ExecutionUtils;
  private testRunner: TestRunner;
  private validationPipeline: ValidationPipeline;

  constructor() {
    console.log('Sandbox runner service initialized');
    
    this.orchestrator = new ContainerOrchestrator({
      maxConcurrentContainers: 10,
      defaultTimeoutMs: 5 * 60 * 1000, // 5 minutes
      enableAutoCleanup: true
    });
    
    this.utils = new ExecutionUtils(this.orchestrator);
    this.testRunner = new TestRunner(this.orchestrator);
    this.validationPipeline = new ValidationPipeline(this.orchestrator);
  }

  async start(): Promise<void> {
    console.log('Sandbox runner service started');
    console.log(`Supported languages: ${getSupportedLanguages().join(', ')}`);
  }

  async shutdown(): Promise<void> {
    console.log('Shutting down sandbox runner service...');
    await this.orchestrator.shutdown();
    console.log('Sandbox runner service stopped');
  }

  /**
   * Get the container orchestrator instance
   */
  getOrchestrator(): ContainerOrchestrator {
    return this.orchestrator;
  }

  /**
   * Get the execution utilities instance
   */
  getUtils(): ExecutionUtils {
    return this.utils;
  }

  /**
   * Get the test runner instance
   */
  getTestRunner(): TestRunner {
    return this.testRunner;
  }

  /**
   * Get the validation pipeline instance
   */
  getValidationPipeline(): ValidationPipeline {
    return this.validationPipeline;
  }

  /**
   * Health check endpoint
   */
  async healthCheck(): Promise<{ status: string; activeContainers: number }> {
    const containers = await this.orchestrator.getActiveContainers();
    return {
      status: 'healthy',
      activeContainers: containers.length
    };
  }
}

// Create singleton instance
let serviceInstance: SandboxRunnerService | null = null;

export function getSandboxRunnerService(): SandboxRunnerService {
  if (!serviceInstance) {
    serviceInstance = new SandboxRunnerService();
  }
  return serviceInstance;
}

if (require.main === module) {
  const service = new SandboxRunnerService();
  
  // Handle graceful shutdown
  process.on('SIGINT', async () => {
    console.log('Received SIGINT, shutting down gracefully...');
    await service.shutdown();
    process.exit(0);
  });

  process.on('SIGTERM', async () => {
    console.log('Received SIGTERM, shutting down gracefully...');
    await service.shutdown();
    process.exit(0);
  });

  void service.start();
}
