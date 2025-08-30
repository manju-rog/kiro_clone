import { describe, it, expect } from 'vitest';
import type {
  Result,
  ForgeError,
  ModelMessage,
  ToolDef,
  LLMProvider,
  RequirementsDoc,
  DesignDoc,
  TaskGraph,
  Session,
  TelemetryEvent,
  CodePatch,
  Hook,
  SpecEngine,
  ContextEngine,
  EditEngine,
  ForgeConfig
} from './index.js';

describe('Core Type Definitions', () => {
  it('should define Result type correctly', () => {
    const successResult: Result<string> = { success: true, data: 'test' };
    const errorResult: Result<string> = { success: false, error: new Error('test') };
    
    expect(successResult.success).toBe(true);
    expect(errorResult.success).toBe(false);
  });

  it('should define ForgeError correctly', () => {
    const error: ForgeError = {
      code: 'MODEL_ERROR',
      message: 'Test error',
      details: { key: 'value' }
    };
    
    expect(error.code).toBe('MODEL_ERROR');
    expect(error.message).toBe('Test error');
  });

  it('should define ModelMessage correctly', () => {
    const message: ModelMessage = {
      role: 'user',
      content: 'Hello, world!'
    };
    
    expect(message.role).toBe('user');
    expect(message.content).toBe('Hello, world!');
  });

  it('should define ToolDef correctly', () => {
    const toolDef: ToolDef = {
      type: 'function',
      function: {
        name: 'test_tool',
        description: 'A test tool',
        parameters: {
          type: 'object',
          properties: {
            input: {
              type: 'string',
              description: 'Input parameter'
            }
          },
          required: ['input']
        }
      }
    };
    
    expect(toolDef.function.name).toBe('test_tool');
    expect(toolDef.function.parameters.required).toContain('input');
  });

  it('should define LLMProvider interface correctly', () => {
    const mockProvider: LLMProvider = {
      name: 'test-provider',
      supportsToolUse: true,
      supportsJSON: true,
      models: ['test-model-1', 'test-model-2'],
      chat: async () => ({
        content: 'Test response',
        usage: {
          inputTokens: 10,
          outputTokens: 20,
          totalTokens: 30
        },
        model: 'test-model-1',
        finishReason: 'stop'
      }),
      validateModel: (model: string) => ['test-model-1', 'test-model-2'].includes(model)
    };
    
    expect(mockProvider.name).toBe('test-provider');
    expect(mockProvider.supportsToolUse).toBe(true);
    expect(mockProvider.models).toHaveLength(2);
  });

  it('should define Session correctly', () => {
    const session: Session = {
      id: 'session-1',
      userId: 'user-1',
      workspaceId: 'workspace-1',
      createdAt: new Date(),
      lastActiveAt: new Date(),
      state: {
        modelPreferences: {
          defaultProvider: 'anthropic',
          defaultModel: 'claude-3-sonnet',
          policies: [],
          budgets: {}
        },
        contextWindow: {
          chunks: [],
          totalTokens: 0,
          maxTokens: 8000
        }
      },
      metadata: {
        version: '1.0.0',
        clientVersion: '1.0.0',
        platform: 'vscode',
        workspace: {
          name: 'test-workspace',
          path: '/path/to/workspace',
          language: 'typescript'
        }
      }
    };
    
    expect(session.id).toBe('session-1');
    expect(session.state.modelPreferences.defaultProvider).toBe('anthropic');
  });

  it('should define TelemetryEvent correctly', () => {
    const event: TelemetryEvent = {
      id: 'event-1',
      sessionId: 'session-1',
      timestamp: new Date(),
      eventType: 'task_started',
      data: { taskId: 'task-1' },
      costs: {
        inputTokens: 100,
        outputTokens: 200,
        costUSD: 0.01,
        model: 'claude-3-sonnet',
        provider: 'anthropic',
        taskType: 'implementation'
      },
      performance: {
        latencyMs: 1500,
        tokensPerSecond: 50,
        memoryUsageMB: 128,
        cpuUsagePercent: 25
      },
      context: {
        operation: 'generate_code',
        userAgent: 'vscode-extension/1.0.0'
      }
    };
    
    expect(event.eventType).toBe('task_started');
    expect(event.costs.costUSD).toBe(0.01);
  });

  it('should define CodePatch correctly', () => {
    const patch: CodePatch = {
      files: [{
        path: 'src/test.ts',
        diff: '@@ -1,3 +1,4 @@\n console.log("hello");\n+console.log("world");',
        changeType: 'modify',
        hunks: [],
        language: 'typescript',
        size: {
          additions: 1,
          deletions: 0,
          changes: 1
        }
      }],
      summary: 'Add world log statement',
      risks: [],
      testPlan: 'Run existing tests',
      metadata: {
        id: 'patch-1',
        taskId: 'task-1',
        author: 'forge-ai',
        createdAt: new Date(),
        branch: 'feature/test',
        commitMessage: 'Add world log statement',
        reviewStatus: 'pending'
      },
      validation: {
        isValid: true,
        errors: [],
        warnings: [],
        linting: [],
        typeChecking: [],
        tests: []
      }
    };
    
    expect(patch.files).toHaveLength(1);
    expect(patch.files[0]?.path).toBe('src/test.ts');
    expect(patch.metadata.reviewStatus).toBe('pending');
  });

  it('should define Hook correctly', () => {
    const hook: Hook = {
      id: 'hook-1',
      name: 'Test Hook',
      description: 'A test hook',
      enabled: true,
      trigger: {
        event: 'commit',
        conditions: [],
        debounceMs: 1000
      },
      actions: [],
      guardrails: {
        maxDiffSize: 1000,
        requireApproval: true,
        allowedPaths: ['src/**'],
        blockedPaths: ['node_modules/**'],
        maxCostUSD: 1.0,
        maxExecutionTime: 300
      },
      metadata: {
        createdAt: new Date(),
        updatedAt: new Date(),
        triggerCount: 0,
        successCount: 0,
        failureCount: 0
      }
    };
    
    expect(hook.name).toBe('Test Hook');
    expect(hook.trigger.event).toBe('commit');
    expect(hook.guardrails.maxCostUSD).toBe(1.0);
  });

  it('should define engine interfaces correctly', () => {
    // These are interface definitions, so we just verify they can be typed
    const specEngine: SpecEngine = {} as SpecEngine;
    const contextEngine: ContextEngine = {} as ContextEngine;
    const editEngine: EditEngine = {} as EditEngine;
    
    // Verify the interfaces have the expected method signatures
    expect(typeof specEngine.generateRequirements).toBe('undefined'); // Interface, not implementation
    expect(typeof contextEngine.indexRepository).toBe('undefined');
    expect(typeof editEngine.generatePatch).toBe('undefined');
  });

  it('should define ForgeConfig correctly', () => {
    const config: ForgeConfig = {
      version: '1.0.0',
      workspaceRoot: '/path/to/workspace',
      models: {
        providers: [],
        defaultProvider: 'anthropic',
        defaultModel: 'claude-3-sonnet',
        policies: [],
        budgets: {
          daily: 10.0,
          monthly: 100.0,
          perTask: 1.0,
          alertThreshold: 0.8
        }
      },
      security: {
        secretPatterns: ['sk-.*', 'ghp_.*'],
        redZonePaths: ['.env', 'secrets/**'],
        allowedHosts: ['api.anthropic.com'],
        sandboxEnabled: true
      },
      telemetry: {
        enabled: true,
        localOnly: true,
        retentionDays: 30,
        anonymize: true
      },
      hooks: {
        enabled: true,
        maxConcurrent: 3,
        defaultTimeout: 300,
        defaultRetries: 2
      },
      sandbox: {
        runtime: 'docker',
        defaultImage: 'node:18-alpine',
        networkEnabled: false,
        resourceLimits: {
          memory: '512m',
          cpu: '0.5',
          timeout: 300
        }
      }
    };
    
    expect(config.version).toBe('1.0.0');
    expect(config.models.defaultProvider).toBe('anthropic');
    expect(config.security.sandboxEnabled).toBe(true);
  });
});