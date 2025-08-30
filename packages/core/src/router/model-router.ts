// Main Model Router implementation
import type { 
  ModelRouter as IModelRouter,
  ModelRequest,
  ModelResponse,
  ModelPolicy,
  LLMProvider,
  ProviderStatus,
  Result,
  CostBreakdown
} from '../types/index.js';
import type {
  RouterConfig,
  RetryConfig,
  CircuitBreakerConfig,
  ProviderMetrics,
  RouteResult,
  BudgetConstraints
} from './types.js';
import { PolicyEngine } from './policy-engine.js';
import { CircuitBreakerManager } from './circuit-breaker.js';
import { CostTracker } from './cost-tracker.js';
import { CostRepository } from '../database/repositories/cost.js';

export class ModelRouter implements IModelRouter {
  private providers = new Map<string, LLMProvider>();
  private providerMetrics = new Map<string, ProviderMetrics>();
  private policyEngine: PolicyEngine;
  private circuitBreakerManager: CircuitBreakerManager;
  private costTracker: CostTracker;
  private config: RouterConfig;

  constructor(
    costRepo: CostRepository,
    config: Partial<RouterConfig> = {},
    budgetConstraints: BudgetConstraints = {}
  ) {
    this.config = {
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
        retryableErrors: ['RATE_LIMIT_ERROR', 'SERVER_ERROR', 'TIMEOUT_ERROR', 'NETWORK_ERROR']
      },
      ...config
    };

    this.policyEngine = new PolicyEngine();
    this.circuitBreakerManager = new CircuitBreakerManager({
      failureThreshold: 0.5,
      recoveryTimeoutMs: 60000,
      monitoringWindowMs: 300000,
      minimumRequests: 5
    });
    this.costTracker = new CostTracker(costRepo, budgetConstraints);
  }

  /**
   * Register a model provider
   */
  registerProvider(provider: LLMProvider): void {
    this.providers.set(provider.name, provider);
    this.policyEngine.registerProvider(provider);
    
    // Initialize metrics
    this.providerMetrics.set(provider.name, {
      totalRequests: 0,
      successfulRequests: 0,
      failedRequests: 0,
      averageLatency: 0,
      totalCost: 0,
      lastRequestTime: 0,
      circuitBreakerState: this.circuitBreakerManager.getBreaker(provider.name).getState()
    });
  }

  /**
   * Set a model policy
   */
  setPolicy(policy: ModelPolicy): void {
    const validation = this.policyEngine.validatePolicy(policy);
    if (!validation.success) {
      throw validation.error;
    }
    this.policyEngine.addPolicy(policy);
  }

  /**
   * Route a model request to the appropriate provider
   */
  async route(request: ModelRequest): Promise<Result<ModelResponse>> {
    const startTime = Date.now();
    
    try {
      // Check budget constraints first
      const sessionId = this.extractSessionId(request);
      const taskId = this.extractTaskId(request);
      const estimatedCost = this.estimateRequestCost(request);
      
      if (this.config.costTrackingEnabled) {
        const budgetCheck = await this.costTracker.checkBudget(sessionId, taskId, estimatedCost);
        if (!budgetCheck.success) {
          return budgetCheck;
        }
        
        if (!budgetCheck.data.withinBudget) {
          const errorViolations = budgetCheck.data.violations.filter(v => v.severity === 'error');
          if (errorViolations.length > 0) {
            return {
              success: false,
              error: new Error(`Budget exceeded: ${errorViolations.map(v => `${v.type} limit $${v.limit}`).join(', ')}`)
            };
          }
        }
      }

      // Create routing decision
      const availableProviders = this.getAvailableProviders();
      const routingDecision = this.policyEngine.createRoutingDecision(
        request,
        availableProviders,
        estimatedCost,
        this.config.costTrackingEnabled ? (await this.costTracker.checkBudget(sessionId, taskId, 0)).data : null
      );

      if (!routingDecision.success) {
        return routingDecision;
      }

      // Attempt to route with retries and fallbacks
      const routeResult = await this.attemptRouting(request, routingDecision.data);
      
      if (!routeResult.success) {
        return routeResult;
      }

      // Record cost if tracking is enabled
      if (this.config.costTrackingEnabled && routeResult.data.response.usage) {
        const costBreakdown: CostBreakdown = {
          inputTokens: routeResult.data.response.usage.inputTokens,
          outputTokens: routeResult.data.response.usage.outputTokens,
          costUSD: routeResult.data.costUSD,
          model: routeResult.data.model,
          provider: routeResult.data.provider,
          taskType: request.taskType
        };

        await this.costTracker.recordCost(sessionId, taskId, costBreakdown);
      }

      // Update metrics
      this.updateProviderMetrics(routeResult.data.provider, true, routeResult.data.latencyMs, routeResult.data.costUSD);

      return routeResult;
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error : new Error('Routing failed')
      };
    }
  }

  /**
   * Get available models from all providers
   */
  getAvailableModels(): string[] {
    const models: string[] = [];
    for (const [providerName, provider] of this.providers) {
      for (const model of provider.models) {
        models.push(`${providerName}:${model}`);
      }
    }
    return models;
  }

  /**
   * Get status of all providers
   */
  getProviderStatus(): Record<string, ProviderStatus> {
    const status: Record<string, ProviderStatus> = {};
    
    for (const [name, metrics] of this.providerMetrics) {
      const circuitState = this.circuitBreakerManager.getBreaker(name).getState();
      const errorRate = metrics.totalRequests > 0 ? metrics.failedRequests / metrics.totalRequests : 0;
      
      status[name] = {
        available: circuitState.state !== 'open',
        latency: metrics.averageLatency,
        errorRate,
        lastError: undefined, // Could be enhanced to track last error
        rateLimitRemaining: undefined // Could be enhanced to track rate limits
      };
    }
    
    return status;
  }

  /**
   * Update router configuration
   */
  updateConfig(config: Partial<RouterConfig>): void {
    this.config = { ...this.config, ...config };
  }

  /**
   * Update budget constraints
   */
  updateBudgetConstraints(constraints: Partial<BudgetConstraints>): void {
    this.costTracker.updateBudgetConstraints(constraints);
  }

  /**
   * Get router statistics
   */
  getStatistics(): {
    totalRequests: number;
    successRate: number;
    averageLatency: number;
    totalCost: number;
    providerBreakdown: Record<string, ProviderMetrics>;
  } {
    let totalRequests = 0;
    let successfulRequests = 0;
    let totalLatency = 0;
    let totalCost = 0;

    const providerBreakdown: Record<string, ProviderMetrics> = {};

    for (const [name, metrics] of this.providerMetrics) {
      totalRequests += metrics.totalRequests;
      successfulRequests += metrics.successfulRequests;
      totalLatency += metrics.averageLatency * metrics.totalRequests;
      totalCost += metrics.totalCost;
      
      providerBreakdown[name] = { ...metrics };
    }

    return {
      totalRequests,
      successRate: totalRequests > 0 ? successfulRequests / totalRequests : 0,
      averageLatency: totalRequests > 0 ? totalLatency / totalRequests : 0,
      totalCost,
      providerBreakdown
    };
  }

  private async attemptRouting(request: ModelRequest, decision: any): Promise<Result<ModelResponse>> {
    const { selectedProvider, selectedModel, fallbackChain } = decision;
    const allAttempts = [`${selectedProvider}:${selectedModel}`, ...fallbackChain];
    
    let lastError: Error | undefined;
    
    for (let i = 0; i < allAttempts.length; i++) {
      const [providerName, modelName] = allAttempts[i].split(':');
      const provider = this.providers.get(providerName);
      
      if (!provider) {
        lastError = new Error(`Provider ${providerName} not found`);
        continue;
      }

      // Check circuit breaker
      if (this.config.circuitBreakerEnabled && !this.circuitBreakerManager.isProviderAvailable(providerName)) {
        lastError = new Error(`Provider ${providerName} circuit breaker is open`);
        continue;
      }

      // Attempt request with retries
      const result = await this.attemptWithRetries(provider, modelName, request, providerName);
      
      if (result.success) {
        // Record success in circuit breaker
        if (this.config.circuitBreakerEnabled) {
          this.circuitBreakerManager.recordSuccess(providerName);
        }
        
        return result;
      }

      // Record failure in circuit breaker
      if (this.config.circuitBreakerEnabled) {
        this.circuitBreakerManager.recordFailure(providerName);
      }
      
      this.updateProviderMetrics(providerName, false, 0, 0);
      lastError = result.error;
    }

    return {
      success: false,
      error: lastError || new Error('All routing attempts failed')
    };
  }

  private async attemptWithRetries(
    provider: LLMProvider,
    model: string,
    request: ModelRequest,
    providerName: string
  ): Promise<Result<ModelResponse>> {
    const { retryConfig } = this.config;
    let lastError: Error | undefined;
    
    for (let attempt = 0; attempt <= retryConfig.maxRetries; attempt++) {
      try {
        const startTime = Date.now();
        
        // Prepare request options
        const options = {
          ...request.options,
          model,
          timeoutMs: request.options.timeoutMs || 30000
        };

        const response = await provider.chat(request.messages, options);
        const latencyMs = Date.now() - startTime;
        
        // Calculate cost
        const costUSD = this.costTracker.estimateCost(
          providerName,
          model,
          response.usage.inputTokens,
          response.usage.outputTokens
        );

        return {
          success: true,
          data: {
            response,
            provider: providerName,
            model,
            latencyMs,
            costUSD
          }
        };
      } catch (error) {
        lastError = error instanceof Error ? error : new Error('Unknown error');
        
        // Check if error is retryable
        const isRetryable = this.isRetryableError(lastError);
        if (!isRetryable || attempt === retryConfig.maxRetries) {
          break;
        }

        // Calculate delay with exponential backoff
        const delay = Math.min(
          retryConfig.baseDelayMs * Math.pow(retryConfig.backoffMultiplier, attempt),
          retryConfig.maxDelayMs
        );
        
        await this.sleep(delay);
      }
    }

    return {
      success: false,
      error: lastError || new Error('Request failed after retries')
    };
  }

  private getAvailableProviders(): string[] {
    const available: string[] = [];
    
    for (const [name] of this.providers) {
      if (!this.config.circuitBreakerEnabled || this.circuitBreakerManager.isProviderAvailable(name)) {
        available.push(name);
      }
    }
    
    return available;
  }

  private updateProviderMetrics(
    providerName: string,
    success: boolean,
    latencyMs: number,
    costUSD: number
  ): void {
    const metrics = this.providerMetrics.get(providerName);
    if (!metrics) return;

    metrics.totalRequests++;
    metrics.lastRequestTime = Date.now();
    
    if (success) {
      metrics.successfulRequests++;
      // Update average latency
      const totalLatency = metrics.averageLatency * (metrics.successfulRequests - 1) + latencyMs;
      metrics.averageLatency = totalLatency / metrics.successfulRequests;
      metrics.totalCost += costUSD;
    } else {
      metrics.failedRequests++;
    }

    // Update circuit breaker state
    metrics.circuitBreakerState = this.circuitBreakerManager.getBreaker(providerName).getState();
  }

  private estimateRequestCost(request: ModelRequest): number {
    // Rough estimation based on input tokens
    const inputTokens = this.estimateTokens(request.messages.map(m => m.content).join(' '));
    const outputTokens = request.options.maxTokens || 1000;
    
    // Use default provider for estimation
    return this.costTracker.estimateCost(
      this.config.defaultProvider,
      this.config.defaultModel,
      inputTokens,
      outputTokens
    );
  }

  private estimateTokens(text: string): number {
    // Rough estimation: ~4 characters per token
    return Math.ceil(text.length / 4);
  }

  private extractSessionId(request: ModelRequest): string {
    // Extract session ID from request context or generate one
    return 'default-session'; // This should be enhanced to extract from request
  }

  private extractTaskId(request: ModelRequest): string | undefined {
    // Extract task ID from request context
    return undefined; // This should be enhanced to extract from request
  }

  private isRetryableError(error: Error): boolean {
    const { retryConfig } = this.config;
    
    // Check if error message contains retryable error codes
    for (const retryableCode of retryConfig.retryableErrors) {
      if (error.message.includes(retryableCode)) {
        return true;
      }
    }
    
    return false;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}