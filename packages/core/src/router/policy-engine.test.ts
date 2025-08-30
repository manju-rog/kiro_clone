// Policy Engine tests
import { describe, it, expect, beforeEach } from 'vitest';
import { PolicyEngine } from './policy-engine.js';
import type { ModelPolicy, ModelRequest, LLMProvider } from '../types/index.js';

// Mock provider for testing
class MockProvider implements LLMProvider {
  readonly name: string;
  readonly supportsToolUse = true;
  readonly supportsJSON = true;
  readonly models: string[];

  constructor(name: string, models: string[]) {
    this.name = name;
    this.models = models;
  }

  validateModel(model: string): boolean {
    return this.models.includes(model);
  }

  async chat(): Promise<any> {
    return {};
  }
}

describe('PolicyEngine', () => {
  let policyEngine: PolicyEngine;
  let anthropicProvider: MockProvider;
  let openaiProvider: MockProvider;

  beforeEach(() => {
    policyEngine = new PolicyEngine();
    anthropicProvider = new MockProvider('anthropic', [
      'claude-3-5-sonnet-20241022',
      'claude-3-5-haiku-20241022'
    ]);
    openaiProvider = new MockProvider('openai', [
      'gpt-4o',
      'gpt-4o-mini'
    ]);

    policyEngine.registerProvider(anthropicProvider);
    policyEngine.registerProvider(openaiProvider);
  });

  describe('Policy Management', () => {
    it('should add policies correctly', () => {
      const policy: ModelPolicy = {
        taskType: 'code-generation',
        primaryModel: 'anthropic:claude-3-5-sonnet-20241022',
        fallbackModels: ['openai:gpt-4o'],
        constraints: {
          maxTokens: 4096,
          timeoutMs: 30000
        }
      };

      policyEngine.addPolicy(policy);
      const policies = policyEngine.getPolicies();
      expect(policies).toHaveLength(1);
      expect(policies[0].taskType).toBe('code-generation');
    });

    it('should replace existing policies for same task type', () => {
      const policy1: ModelPolicy = {
        taskType: 'code-generation',
        primaryModel: 'anthropic:claude-3-5-sonnet-20241022',
        fallbackModels: [],
        constraints: {}
      };

      const policy2: ModelPolicy = {
        taskType: 'code-generation',
        primaryModel: 'openai:gpt-4o',
        fallbackModels: [],
        constraints: {}
      };

      policyEngine.addPolicy(policy1);
      policyEngine.addPolicy(policy2);

      const policies = policyEngine.getPolicies();
      expect(policies).toHaveLength(1);
      expect(policies[0].primaryModel).toBe('openai:gpt-4o');
    });

    it('should remove policies correctly', () => {
      const policy: ModelPolicy = {
        taskType: 'code-generation',
        primaryModel: 'anthropic:claude-3-5-sonnet-20241022',
        fallbackModels: [],
        constraints: {}
      };

      policyEngine.addPolicy(policy);
      expect(policyEngine.getPolicies()).toHaveLength(1);

      policyEngine.removePolicy('code-generation');
      expect(policyEngine.getPolicies()).toHaveLength(0);
    });
  });

  describe('Policy Validation', () => {
    it('should validate correct policies', () => {
      const policy: ModelPolicy = {
        taskType: 'code-generation',
        primaryModel: 'anthropic:claude-3-5-sonnet-20241022',
        fallbackModels: ['openai:gpt-4o'],
        constraints: {
          maxTokens: 4096,
          timeoutMs: 30000,
          costBudgetUSD: 0.1
        }
      };

      const result = policyEngine.validatePolicy(policy);
      expect(result.success).toBe(true);
    });

    it('should reject policies with empty task type', () => {
      const policy: ModelPolicy = {
        taskType: '',
        primaryModel: 'anthropic:claude-3-5-sonnet-20241022',
        fallbackModels: [],
        constraints: {}
      };

      const result = policyEngine.validatePolicy(policy);
      expect(result.success).toBe(false);
      expect(result.error?.message).toContain('Task type is required');
    });

    it('should reject policies with invalid model format', () => {
      const policy: ModelPolicy = {
        taskType: 'test',
        primaryModel: 'invalid-format',
        fallbackModels: [],
        constraints: {}
      };

      const result = policyEngine.validatePolicy(policy);
      expect(result.success).toBe(false);
      expect(result.error?.message).toContain('Invalid model format');
    });

    it('should reject policies with negative constraints', () => {
      const policy: ModelPolicy = {
        taskType: 'test',
        primaryModel: 'anthropic:claude-3-5-sonnet-20241022',
        fallbackModels: [],
        constraints: {
          maxTokens: -100
        }
      };

      const result = policyEngine.validatePolicy(policy);
      expect(result.success).toBe(false);
      expect(result.error?.message).toContain('Max tokens must be positive');
    });
  });

  describe('Policy Matching', () => {
    beforeEach(() => {
      const policies: ModelPolicy[] = [
        {
          taskType: 'code-generation',
          primaryModel: 'anthropic:claude-3-5-sonnet-20241022',
          fallbackModels: ['openai:gpt-4o'],
          constraints: { maxTokens: 8192 }
        },
        {
          taskType: 'documentation',
          primaryModel: 'openai:gpt-4o',
          fallbackModels: ['anthropic:claude-3-5-haiku-20241022'],
          constraints: { maxTokens: 4096 }
        },
        {
          taskType: 'default',
          primaryModel: 'anthropic:claude-3-5-haiku-20241022',
          fallbackModels: [],
          constraints: {}
        }
      ];

      policies.forEach(policy => policyEngine.addPolicy(policy));
    });

    it('should find exact task type matches', () => {
      const request: ModelRequest = {
        messages: [{ role: 'user', content: 'Generate code' }],
        options: { maxTokens: 4096 },
        taskType: 'code-generation',
        priority: 'normal'
      };

      const match = policyEngine.findBestPolicy(request);
      expect(match).not.toBeNull();
      expect(match!.policy.taskType).toBe('code-generation');
      expect(match!.score).toBeGreaterThan(100);
    });

    it('should find partial task type matches', () => {
      const request: ModelRequest = {
        messages: [{ role: 'user', content: 'Generate code' }],
        options: {},
        taskType: 'code',
        priority: 'normal'
      };

      const match = policyEngine.findBestPolicy(request);
      expect(match).not.toBeNull();
      expect(match!.policy.taskType).toBe('code-generation');
      expect(match!.score).toBeGreaterThan(50);
      expect(match!.score).toBeLessThan(100);
    });

    it('should prefer higher priority requests', () => {
      const highPriorityRequest: ModelRequest = {
        messages: [{ role: 'user', content: 'Generate code' }],
        options: {},
        taskType: 'code-generation',
        priority: 'high'
      };

      const normalPriorityRequest: ModelRequest = {
        messages: [{ role: 'user', content: 'Generate code' }],
        options: {},
        taskType: 'code-generation',
        priority: 'normal'
      };

      const highMatch = policyEngine.findBestPolicy(highPriorityRequest);
      const normalMatch = policyEngine.findBestPolicy(normalPriorityRequest);

      expect(highMatch!.score).toBeGreaterThan(normalMatch!.score);
    });

    it('should consider constraint compatibility', () => {
      const compatibleRequest: ModelRequest = {
        messages: [{ role: 'user', content: 'Generate code' }],
        options: { maxTokens: 4096 },
        taskType: 'code-generation',
        priority: 'normal'
      };

      const incompatibleRequest: ModelRequest = {
        messages: [{ role: 'user', content: 'Generate code' }],
        options: { maxTokens: 16384 },
        taskType: 'code-generation',
        priority: 'normal'
      };

      const compatibleMatch = policyEngine.findBestPolicy(compatibleRequest);
      const incompatibleMatch = policyEngine.findBestPolicy(incompatibleRequest);

      expect(compatibleMatch!.score).toBeGreaterThan(incompatibleMatch!.score);
    });

    it('should return null for no matches', () => {
      // Remove the default policy first
      policyEngine.removePolicy('default');
      
      const request: ModelRequest = {
        messages: [{ role: 'user', content: 'Test' }],
        options: {},
        taskType: 'unknown-task-type',
        priority: 'normal'
      };

      const match = policyEngine.findBestPolicy(request);
      expect(match).toBeNull();
    });
  });

  describe('Routing Decisions', () => {
    beforeEach(() => {
      const policy: ModelPolicy = {
        taskType: 'code-generation',
        primaryModel: 'anthropic:claude-3-5-sonnet-20241022',
        fallbackModels: ['openai:gpt-4o', 'anthropic:claude-3-5-haiku-20241022'],
        constraints: {}
      };
      policyEngine.addPolicy(policy);
    });

    it('should create routing decisions with available providers', () => {
      const request: ModelRequest = {
        messages: [{ role: 'user', content: 'Generate code' }],
        options: {},
        taskType: 'code-generation',
        priority: 'normal'
      };

      const availableProviders = ['anthropic', 'openai'];
      const result = policyEngine.createRoutingDecision(
        request,
        availableProviders,
        0.01,
        { withinBudget: true, violations: [] }
      );

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.selectedProvider).toBe('anthropic');
        expect(result.data.selectedModel).toBe('claude-3-5-sonnet-20241022');
        expect(result.data.fallbackChain).toContain('openai:gpt-4o');
      }
    });

    it('should filter unavailable providers from fallback chain', () => {
      const request: ModelRequest = {
        messages: [{ role: 'user', content: 'Generate code' }],
        options: {},
        taskType: 'code-generation',
        priority: 'normal'
      };

      const availableProviders = ['openai']; // anthropic not available
      const result = policyEngine.createRoutingDecision(
        request,
        availableProviders,
        0.01,
        { withinBudget: true, violations: [] }
      );

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.selectedProvider).toBe('openai');
        expect(result.data.selectedModel).toBe('gpt-4o');
      }
    });

    it('should handle no available providers', () => {
      const request: ModelRequest = {
        messages: [{ role: 'user', content: 'Generate code' }],
        options: {},
        taskType: 'code-generation',
        priority: 'normal'
      };

      const availableProviders: string[] = [];
      const result = policyEngine.createRoutingDecision(
        request,
        availableProviders,
        0.01,
        { withinBudget: true, violations: [] }
      );

      expect(result.success).toBe(false);
      expect(result.error?.message).toContain('No available providers');
    });

    it('should create default routing when no policy matches', () => {
      const request: ModelRequest = {
        messages: [{ role: 'user', content: 'Test' }],
        options: {},
        taskType: 'unknown-task',
        priority: 'normal'
      };

      const availableProviders = ['anthropic', 'openai'];
      const result = policyEngine.createRoutingDecision(
        request,
        availableProviders,
        0.01,
        { withinBudget: true, violations: [] }
      );

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.policyMatch.reason).toContain('default routing');
      }
    });
  });

  describe('Policy Recommendations', () => {
    it('should provide recommendations for known task types', () => {
      const recommendations = policyEngine.getPolicyRecommendations('code-generation');
      expect(recommendations.length).toBeGreaterThan(0);
      expect(recommendations[0].taskType).toBe('code-generation');
      expect(recommendations[0].primaryModel).toContain('claude-3-5-sonnet');
    });

    it('should provide general recommendations for unknown task types', () => {
      const recommendations = policyEngine.getPolicyRecommendations('unknown-task');
      expect(recommendations.length).toBeGreaterThan(0);
      expect(recommendations[0].taskType).toBe('unknown-task');
    });

    it('should include different recommendation options', () => {
      const recommendations = policyEngine.getPolicyRecommendations('code-generation');
      expect(recommendations.length).toBeGreaterThan(1);
    });
  });
});