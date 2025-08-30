// Example usage of the Model Router and Policy Engine
import { ModelRouter } from './model-router.js';
import { CostRepository } from '../database/repositories/cost.js';
import { AnthropicProvider } from '@forge/models/providers/anthropic';
import { OpenAIProvider } from '@forge/models/providers/openai';
import type { ModelPolicy, ModelRequest } from '../types/index.js';

/**
 * Example demonstrating how to set up and use the Model Router
 */
export async function exampleUsage() {
  // Create a mock cost repository (in real usage, this would be connected to a database)
  const mockCostRepo = {
    create: async () => ({ success: true, data: {} }),
    getCostSummaryForPeriod: async () => ({ success: true, data: { totalCost: 0 } })
  } as any;

  // Initialize the router with configuration and budget constraints
  const router = new ModelRouter(mockCostRepo, {
    defaultProvider: 'anthropic',
    defaultModel: 'claude-3-5-sonnet-20241022',
    fallbackEnabled: true,
    circuitBreakerEnabled: true,
    costTrackingEnabled: true,
    retryConfig: {
      maxRetries: 3,
      baseDelayMs: 1000,
      maxDelayMs: 30000,
      backoffMultiplier: 2,
      retryableErrors: ['RATE_LIMIT_ERROR', 'SERVER_ERROR', 'TIMEOUT_ERROR']
    }
  }, {
    dailyBudgetUSD: 50.0,
    monthlyBudgetUSD: 500.0,
    perTaskBudgetUSD: 5.0,
    perSessionBudgetUSD: 25.0
  });

  // Register model providers
  const anthropicProvider = new AnthropicProvider(process.env.ANTHROPIC_API_KEY);
  const openaiProvider = new OpenAIProvider(process.env.OPENAI_API_KEY);
  
  router.registerProvider(anthropicProvider);
  router.registerProvider(openaiProvider);

  // Set up policies for different task types
  const codeGenerationPolicy: ModelPolicy = {
    taskType: 'code-generation',
    primaryModel: 'anthropic:claude-3-5-sonnet-20241022',
    fallbackModels: ['openai:gpt-4o', 'anthropic:claude-3-5-haiku-20241022'],
    constraints: {
      maxTokens: 8192,
      timeoutMs: 30000,
      costBudgetUSD: 0.50
    }
  };

  const documentationPolicy: ModelPolicy = {
    taskType: 'documentation',
    primaryModel: 'openai:gpt-4o',
    fallbackModels: ['anthropic:claude-3-5-sonnet-20241022'],
    constraints: {
      maxTokens: 4096,
      timeoutMs: 20000,
      costBudgetUSD: 0.25
    }
  };

  const quickFixPolicy: ModelPolicy = {
    taskType: 'quick-fix',
    primaryModel: 'anthropic:claude-3-5-haiku-20241022',
    fallbackModels: ['openai:gpt-4o-mini'],
    constraints: {
      maxTokens: 2048,
      timeoutMs: 10000,
      costBudgetUSD: 0.05
    }
  };

  router.setPolicy(codeGenerationPolicy);
  router.setPolicy(documentationPolicy);
  router.setPolicy(quickFixPolicy);

  // Example requests
  const codeRequest: ModelRequest = {
    messages: [
      { role: 'system', content: 'You are a helpful coding assistant.' },
      { role: 'user', content: 'Write a TypeScript function to validate email addresses.' }
    ],
    options: { maxTokens: 1000, temperature: 0.1 },
    taskType: 'code-generation',
    priority: 'normal'
  };

  const docRequest: ModelRequest = {
    messages: [
      { role: 'system', content: 'You are a technical writer.' },
      { role: 'user', content: 'Write documentation for the email validation function.' }
    ],
    options: { maxTokens: 800 },
    taskType: 'documentation',
    priority: 'low'
  };

  const quickFixRequest: ModelRequest = {
    messages: [
      { role: 'user', content: 'Fix this TypeScript error: Property "length" does not exist on type "number"' }
    ],
    options: { maxTokens: 200 },
    taskType: 'quick-fix',
    priority: 'high'
  };

  try {
    console.log('🚀 Starting Model Router Example\n');

    // Route the code generation request
    console.log('📝 Routing code generation request...');
    const codeResult = await router.route(codeRequest);
    if (codeResult.success) {
      console.log(`✅ Code generation completed using ${codeResult.data.provider}:${codeResult.data.model}`);
      console.log(`💰 Cost: $${codeResult.data.costUSD.toFixed(4)}`);
      console.log(`⏱️  Latency: ${codeResult.data.latencyMs}ms\n`);
    } else {
      console.log(`❌ Code generation failed: ${codeResult.error.message}\n`);
    }

    // Route the documentation request
    console.log('📚 Routing documentation request...');
    const docResult = await router.route(docRequest);
    if (docResult.success) {
      console.log(`✅ Documentation completed using ${docResult.data.provider}:${docResult.data.model}`);
      console.log(`💰 Cost: $${docResult.data.costUSD.toFixed(4)}`);
      console.log(`⏱️  Latency: ${docResult.data.latencyMs}ms\n`);
    } else {
      console.log(`❌ Documentation failed: ${docResult.error.message}\n`);
    }

    // Route the quick fix request
    console.log('🔧 Routing quick fix request...');
    const fixResult = await router.route(quickFixRequest);
    if (fixResult.success) {
      console.log(`✅ Quick fix completed using ${fixResult.data.provider}:${fixResult.data.model}`);
      console.log(`💰 Cost: $${fixResult.data.costUSD.toFixed(4)}`);
      console.log(`⏱️  Latency: ${fixResult.data.latencyMs}ms\n`);
    } else {
      console.log(`❌ Quick fix failed: ${fixResult.error.message}\n`);
    }

    // Show router statistics
    console.log('📊 Router Statistics:');
    const stats = router.getStatistics();
    console.log(`Total Requests: ${stats.totalRequests}`);
    console.log(`Success Rate: ${(stats.successRate * 100).toFixed(1)}%`);
    console.log(`Average Latency: ${stats.averageLatency.toFixed(0)}ms`);
    console.log(`Total Cost: $${stats.totalCost.toFixed(4)}\n`);

    // Show provider status
    console.log('🔌 Provider Status:');
    const status = router.getProviderStatus();
    for (const [provider, providerStatus] of Object.entries(status)) {
      console.log(`${provider}: ${providerStatus.available ? '✅ Available' : '❌ Unavailable'} (${(providerStatus.errorRate * 100).toFixed(1)}% error rate)`);
    }

  } catch (error) {
    console.error('❌ Example failed:', error);
  }
}

/**
 * Example of handling budget violations
 */
export async function budgetViolationExample() {
  const mockCostRepo = {
    create: async () => ({ success: true, data: {} }),
    getCostSummaryForPeriod: async () => ({ success: true, data: { totalCost: 49.0 } }) // Close to daily limit
  } as any;

  const router = new ModelRouter(mockCostRepo, {}, {
    dailyBudgetUSD: 50.0
  });

  const expensiveRequest: ModelRequest = {
    messages: [{ role: 'user', content: 'Generate a very long document' }],
    options: { maxTokens: 8192 },
    taskType: 'documentation',
    priority: 'normal'
  };

  const result = await router.route(expensiveRequest);
  if (!result.success) {
    console.log('❌ Request blocked due to budget constraints:', result.error.message);
  }
}

/**
 * Example of circuit breaker behavior
 */
export async function circuitBreakerExample() {
  // This would demonstrate how the circuit breaker opens after repeated failures
  // and then allows requests through in half-open state for recovery testing
  console.log('🔌 Circuit breaker example would require actual provider failures to demonstrate');
}

// Export the examples for use in other modules
export const examples = {
  exampleUsage,
  budgetViolationExample,
  circuitBreakerExample
};