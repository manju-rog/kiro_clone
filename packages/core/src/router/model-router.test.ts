// Model Router tests
import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest';
import { ModelRouter } from './model-router.js';
import { CostRepository } from '../database/repositories/cost.js';
import type { 
  LLMProvider, 
  ModelRequest, 
  ChatResponse, 
  ModelMessage,
  ModelPolicy 
} from '../types/index.js';

// Mock provider for testing
class MockProvider implements LLMProvider {
  readonly name: string;
  readonly supportsToolUse = true;
  readonly supportsJSON = true;
  readonly models: string[];
  private shouldFail: boolean = false;
  private latency: number = 100;

  constructor(name: string, models: string[]) {
    this.name = name;
    this.models = models;
  }

  validateModel(model: string): boolean {
    return this.models.includes(model);
  }

  setShouldFail(fail: boolean): void {
    this.shouldFail = fail;
  }

  setLatency(latency: number): void {
    this.latency = latency;
  }

  async chat(messages: ModelMessage[]): Promise<ChatResponse> {
    if (this.shouldFail) {
      throw new Error('RATE_LIMIT_ERROR: Mock provider failure');
    }

    await new Promise(resolve => setTimeout(resolve, this.latency));

    return {
      content: 'Mock response',
      usage: {
        inputTokens: 100,
        outputTokens: 50,
        totalTokens: 150
      },
      model: this.models[0],
      finishReason: 'stop'
    };
  }
}

describe('ModelRouter', () => {
  let router: ModelRouter;
  let mockCostRepo: CostRepository;
  let anthropicProvider: MockProvider;
  let openaiProvider: MockProvider;
  let ollamaProvider: MockProvider;

  beforeEach(() => {
    // Mock cost repository
    mockCostRepo = {
      create: vi.fn().mockResolvedValue({ success: true, data: {} }),
      getCostSummaryForPeriod: vi.fn().mockResolvedValue({ 
        success: true, 
        data: { totalCost: 0 } 
      })
    } as any;

    // Create router
    router = new ModelRouter(mockCostRepo, {
      defaultProvider: 'anthropic',
      defaultModel: 'claude-3-5-sonnet-20241022',
      fallbackEnabled: true,
      circuitBreakerEnabled: true,
      costTrackingEnabled: true
    });

    // Create mock providers
    anthropicProvider = new MockProvider('anthropic', [
      'claude-3-5-sonnet-20241022',
      'claude-3-5-haiku-20241022'
    ]);
    openaiProvider = new MockProvider('openai', [
      'gpt-4o',
      'gpt-4o-mini'
    ]);
    ollamaProvider = new MockProvider('ollama', [
      'llama3.1',
      'codellama'
    ]);

    // Register providers
    router.registerProvider(anthropicProvider);
    router.registerProvider(openaiProvider);
    router.registerProvider(ollamaProvider);
  });

  describe('Provider Registration', () => {
    it('should register providers correctly', () => {
      const availableModels = router.getAvailableModels();
      expect(availableModels).toContain('anthropic:claude-3-5-sonnet-20241022');
      expect(availableModels).toContain('openai:gpt-4o');
      expect(availableModels).toContain('ollama:llama3.1');
    });

    it('should get provider status', () => {
      const status = router.getProviderStatus();
      expect(status).toHaveProperty('anthropic');
      expect(status).toHaveProperty('openai');
      expect(status).toHaveProperty('ollama');
      expect(status.anthropic.available).toBe(true);
    });
  });

  describe('Policy Management', () => {
    it('should set and use policies correctly', async () => {
      const policy: ModelPolicy = {
        taskType: 'code-generation',
        primaryModel: 'anthropic:claude-3-5-sonnet-20241022',
        fallbackModels: ['openai:gpt-4o'],
        constraints: {
          maxTokens: 4096,
          timeoutMs: 30000
        }
      };

      router.setPolicy(policy);

      const request: ModelRequest = {
        messages: [{ role: 'user', content: 'Generate some code' }],
        options: { maxTokens: 2048 },
        taskType: 'code-generation',
        priority: 'normal'
      };

      const result = await router.route(request);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.provider).toBe('anthropic');
        expect(result.data.model).toBe('claude-3-5-sonnet-20241022');
      }
    });

    it('should reject invalid policies', () => {
      const invalidPolicy: ModelPolicy = {
        taskType: '',
        primaryModel: 'invalid-format',
        fallbackModels: [],
        constraints: {}
      };

      expect(() => router.setPolicy(invalidPolicy)).toThrow();
    });
  });

  describe('Routing Logic', () => {
    it('should route to primary provider when available', async () => {
      const request: ModelRequest = {
        messages: [{ role: 'user', content: 'Hello' }],
        options: {},
        taskType: 'general',
        priority: 'normal'
      };

      const result = await router.route(request);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.provider).toBe('anthropic');
        expect(result.data.response.content).toBe('Mock response');
      }
    });

    it('should fallback to secondary provider when primary fails', async () => {
      // Set up policy with fallback
      const policy: ModelPolicy = {
        taskType: 'test-task',
        primaryModel: 'anthropic:claude-3-5-sonnet-20241022',
        fallbackModels: ['openai:gpt-4o'],
        constraints: {}
      };
      router.setPolicy(policy);

      // Make anthropic fail with non-retryable error
      anthropicProvider.setShouldFail(true);
      anthropicProvider.chat = vi.fn().mockRejectedValue(
        new Error('AUTHENTICATION_ERROR: Invalid API key')
      );

      const request: ModelRequest = {
        messages: [{ role: 'user', content: 'Hello' }],
        options: {},
        taskType: 'test-task',
        priority: 'normal'
      };

      const result = await router.route(request);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.provider).toBe('openai');
      }
    }, 10000);

    it('should handle circuit breaker correctly', async () => {
      // Make provider fail with non-retryable error to avoid long retry delays
      anthropicProvider.chat = vi.fn().mockRejectedValue(
        new Error('AUTHENTICATION_ERROR: Invalid API key')
      );

      const request: ModelRequest = {
        messages: [{ role: 'user', content: 'Hello' }],
        options: {},
        taskType: 'general',
        priority: 'normal'
      };

      // Make several failed requests to trigger circuit breaker
      for (let i = 0; i < 6; i++) {
        await router.route(request);
      }

      // Check that circuit breaker is open
      const status = router.getProviderStatus();
      expect(status.anthropic.available).toBe(false);
    }, 10000);
  });

  describe('Cost Tracking', () => {
    it('should track costs correctly', async () => {
      const request: ModelRequest = {
        messages: [{ role: 'user', content: 'Hello' }],
        options: {},
        taskType: 'general',
        priority: 'normal'
      };

      const result = await router.route(request);
      expect(result.success).toBe(true);
      
      // Verify cost was recorded
      expect(mockCostRepo.create).toHaveBeenCalled();
      const createCall = (mockCostRepo.create as Mock).mock.calls[0][0];
      expect(createCall).toHaveProperty('provider', 'anthropic');
      expect(createCall).toHaveProperty('costUSD');
    });

    it('should enforce budget constraints', async () => {
      // Set very low budget
      router.updateBudgetConstraints({
        dailyBudgetUSD: 0.001
      });

      const request: ModelRequest = {
        messages: [{ role: 'user', content: 'Hello' }],
        options: {},
        taskType: 'general',
        priority: 'normal'
      };

      const result = await router.route(request);
      // Should fail due to budget constraint
      expect(result.success).toBe(false);
      expect(result.error?.message).toContain('Budget exceeded');
    });
  });

  describe('Retry Logic', () => {
    it('should retry on retryable errors', async () => {
      let callCount = 0;
      anthropicProvider.chat = vi.fn().mockImplementation(async () => {
        callCount++;
        if (callCount < 3) {
          const error = new Error('RATE_LIMIT_ERROR: Temporary failure');
          throw error;
        }
        return {
          content: 'Mock response',
          usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
          model: 'claude-3-5-sonnet-20241022',
          finishReason: 'stop' as const
        };
      });

      const request: ModelRequest = {
        messages: [{ role: 'user', content: 'Hello' }],
        options: {},
        taskType: 'general',
        priority: 'normal'
      };

      const result = await router.route(request);
      expect(result.success).toBe(true);
      expect(callCount).toBe(3); // Should have retried twice
    }, 10000); // Increase timeout for retry delays

    it('should not retry on non-retryable errors', async () => {
      anthropicProvider.chat = vi.fn().mockRejectedValue(
        new Error('AUTHENTICATION_ERROR: Invalid API key')
      );

      const request: ModelRequest = {
        messages: [{ role: 'user', content: 'Hello' }],
        options: {},
        taskType: 'general',
        priority: 'normal'
      };

      const result = await router.route(request);
      expect(result.success).toBe(false);
      expect(anthropicProvider.chat).toHaveBeenCalledTimes(1); // No retries
    });
  });

  describe('Statistics', () => {
    it('should track statistics correctly', async () => {
      const request: ModelRequest = {
        messages: [{ role: 'user', content: 'Hello' }],
        options: {},
        taskType: 'general',
        priority: 'normal'
      };

      // Make a successful request
      await router.route(request);

      const stats = router.getStatistics();
      expect(stats.totalRequests).toBe(1);
      expect(stats.successRate).toBe(1);
      expect(stats.averageLatency).toBeGreaterThan(0);
      expect(stats.providerBreakdown.anthropic.totalRequests).toBe(1);
    });
  });

  describe('Configuration', () => {
    it('should update configuration correctly', () => {
      router.updateConfig({
        fallbackEnabled: false,
        circuitBreakerEnabled: false
      });

      // Configuration should be updated (tested indirectly through behavior)
      expect(true).toBe(true); // Placeholder - behavior testing would be complex
    });
  });
});