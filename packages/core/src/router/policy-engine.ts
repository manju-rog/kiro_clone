// Policy Engine for model selection and routing decisions
import type { 
  PolicyMatch,
  RoutingDecision
} from './types.js';
import type { 
  ModelPolicy,
  ModelRequest,
  LLMProvider,
  Result
} from '../types/index.js';

export class PolicyEngine {
  private policies: ModelPolicy[] = [];
  private providers = new Map<string, LLMProvider>();

  /**
   * Add a model policy
   */
  addPolicy(policy: ModelPolicy): void {
    // Remove existing policy for the same task type
    this.policies = this.policies.filter(p => p.taskType !== policy.taskType);
    this.policies.push(policy);
  }

  /**
   * Remove a policy by task type
   */
  removePolicy(taskType: string): void {
    this.policies = this.policies.filter(p => p.taskType !== taskType);
  }

  /**
   * Get all policies
   */
  getPolicies(): ModelPolicy[] {
    return [...this.policies];
  }

  /**
   * Register a provider for policy evaluation
   */
  registerProvider(provider: LLMProvider): void {
    this.providers.set(provider.name, provider);
  }

  /**
   * Find the best matching policy for a request
   */
  findBestPolicy(request: ModelRequest): PolicyMatch | null {
    const matches: PolicyMatch[] = [];

    for (const policy of this.policies) {
      const score = this.calculatePolicyScore(policy, request);
      if (score > 0) {
        matches.push({
          policy,
          score,
          reason: this.getPolicyMatchReason(policy, request, score)
        });
      }
    }

    if (matches.length === 0) {
      return null;
    }

    // Sort by score descending and return the best match
    matches.sort((a, b) => b.score - a.score);
    return matches[0];
  }

  /**
   * Create a routing decision based on request and available providers
   */
  createRoutingDecision(
    request: ModelRequest,
    availableProviders: string[],
    estimatedCost: number,
    budgetStatus: any
  ): Result<RoutingDecision> {
    try {
      const policyMatch = this.findBestPolicy(request);
      
      if (!policyMatch) {
        // No specific policy found, use default routing
        return this.createDefaultRoutingDecision(
          request,
          availableProviders,
          estimatedCost,
          budgetStatus
        );
      }

      const { policy } = policyMatch;
      
      // Build fallback chain from policy
      const fallbackChain = this.buildFallbackChain(policy, availableProviders);
      
      if (fallbackChain.length === 0) {
        return {
          success: false,
          error: new Error('No available providers match the policy requirements')
        };
      }

      // Select primary provider/model
      const [primaryModel] = fallbackChain;
      const [provider, model] = this.parseModelString(primaryModel);

      return {
        success: true,
        data: {
          selectedProvider: provider,
          selectedModel: model,
          policyMatch,
          fallbackChain: fallbackChain.slice(1), // Exclude primary
          estimatedCost,
          budgetStatus
        }
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error : new Error('Failed to create routing decision')
      };
    }
  }

  /**
   * Validate that a policy is well-formed
   */
  validatePolicy(policy: ModelPolicy): Result<void> {
    const errors: string[] = [];

    if (!policy.taskType || policy.taskType.trim() === '') {
      errors.push('Task type is required');
    }

    if (!policy.primaryModel || policy.primaryModel.trim() === '') {
      errors.push('Primary model is required');
    }

    if (!Array.isArray(policy.fallbackModels)) {
      errors.push('Fallback models must be an array');
    }

    // Validate model format (provider:model)
    const allModels = [policy.primaryModel, ...policy.fallbackModels];
    for (const model of allModels) {
      if (!this.isValidModelString(model)) {
        errors.push(`Invalid model format: ${model}. Expected format: provider:model`);
      }
    }

    // Validate constraints
    if (policy.constraints) {
      if (policy.constraints.maxTokens && policy.constraints.maxTokens <= 0) {
        errors.push('Max tokens must be positive');
      }
      if (policy.constraints.timeoutMs && policy.constraints.timeoutMs <= 0) {
        errors.push('Timeout must be positive');
      }
      if (policy.constraints.costBudgetUSD && policy.constraints.costBudgetUSD <= 0) {
        errors.push('Cost budget must be positive');
      }
    }

    if (errors.length > 0) {
      return {
        success: false,
        error: new Error(`Policy validation failed: ${errors.join(', ')}`)
      };
    }

    return { success: true, data: undefined };
  }

  /**
   * Get policy recommendations for a task type
   */
  getPolicyRecommendations(taskType: string): ModelPolicy[] {
    const recommendations: ModelPolicy[] = [];

    // Define common policy templates
    const templates: Record<string, Partial<ModelPolicy>> = {
      'code-generation': {
        primaryModel: 'anthropic:claude-3-5-sonnet-20241022',
        fallbackModels: ['openai:gpt-4o', 'google:gemini-1.5-pro'],
        constraints: { maxTokens: 8192, timeoutMs: 30000 }
      },
      'code-review': {
        primaryModel: 'anthropic:claude-3-5-sonnet-20241022',
        fallbackModels: ['openai:gpt-4o', 'anthropic:claude-3-opus-20240229'],
        constraints: { maxTokens: 4096, timeoutMs: 20000 }
      },
      'documentation': {
        primaryModel: 'openai:gpt-4o',
        fallbackModels: ['anthropic:claude-3-5-sonnet-20241022', 'google:gemini-1.5-pro'],
        constraints: { maxTokens: 4096, timeoutMs: 15000 }
      },
      'testing': {
        primaryModel: 'anthropic:claude-3-5-sonnet-20241022',
        fallbackModels: ['openai:gpt-4o', 'google:gemini-1.5-pro'],
        constraints: { maxTokens: 4096, timeoutMs: 20000 }
      },
      'refactoring': {
        primaryModel: 'anthropic:claude-3-5-sonnet-20241022',
        fallbackModels: ['openai:gpt-4o', 'anthropic:claude-3-opus-20240229'],
        constraints: { maxTokens: 8192, timeoutMs: 30000 }
      },
      'quick-fix': {
        primaryModel: 'anthropic:claude-3-5-haiku-20241022',
        fallbackModels: ['openai:gpt-4o-mini', 'google:gemini-1.5-flash'],
        constraints: { maxTokens: 2048, timeoutMs: 10000, costBudgetUSD: 0.01 }
      }
    };

    const template = templates[taskType];
    if (template) {
      recommendations.push({
        taskType,
        ...template
      } as ModelPolicy);
    }

    // Add general-purpose recommendation
    recommendations.push({
      taskType,
      primaryModel: 'anthropic:claude-3-5-sonnet-20241022',
      fallbackModels: ['openai:gpt-4o', 'google:gemini-1.5-pro', 'anthropic:claude-3-5-haiku-20241022'],
      constraints: { maxTokens: 4096, timeoutMs: 20000 }
    });

    return recommendations;
  }

  private calculatePolicyScore(policy: ModelPolicy, request: ModelRequest): number {
    let score = 0;

    // Exact task type match gets highest score
    if (policy.taskType === request.taskType) {
      score += 100;
    }
    // Partial match (e.g., "code" matches "code-generation")
    else if (policy.taskType.includes(request.taskType) || request.taskType.includes(policy.taskType)) {
      score += 50;
    }
    // Wildcard or default policy
    else if (policy.taskType === '*' || policy.taskType === 'default') {
      score += 10;
    }
    // No match
    else {
      return 0;
    }

    // Boost score based on priority
    if (request.priority === 'high') {
      score += 20;
    } else if (request.priority === 'normal') {
      score += 10;
    }

    // Check if constraints are compatible
    if (policy.constraints) {
      if (request.options.maxTokens && policy.constraints.maxTokens) {
        if (request.options.maxTokens <= policy.constraints.maxTokens) {
          score += 5;
        } else {
          score -= 10; // Penalty for incompatible constraints
        }
      }

      if (request.options.timeoutMs && policy.constraints.timeoutMs) {
        if (request.options.timeoutMs <= policy.constraints.timeoutMs) {
          score += 5;
        } else {
          score -= 10;
        }
      }
    }

    return Math.max(0, score);
  }

  private getPolicyMatchReason(policy: ModelPolicy, request: ModelRequest, score: number): string {
    const reasons: string[] = [];

    if (policy.taskType === request.taskType) {
      reasons.push('exact task type match');
    } else if (policy.taskType.includes(request.taskType) || request.taskType.includes(policy.taskType)) {
      reasons.push('partial task type match');
    } else if (policy.taskType === '*' || policy.taskType === 'default') {
      reasons.push('default policy');
    }

    if (request.priority === 'high') {
      reasons.push('high priority request');
    }

    if (policy.constraints) {
      if (request.options.maxTokens && policy.constraints.maxTokens && 
          request.options.maxTokens <= policy.constraints.maxTokens) {
        reasons.push('compatible token limits');
      }
      if (request.options.timeoutMs && policy.constraints.timeoutMs && 
          request.options.timeoutMs <= policy.constraints.timeoutMs) {
        reasons.push('compatible timeout');
      }
    }

    return reasons.join(', ') || `score: ${score}`;
  }

  private buildFallbackChain(policy: ModelPolicy, availableProviders: string[]): string[] {
    const chain: string[] = [];
    const allModels = [policy.primaryModel, ...policy.fallbackModels];

    for (const modelString of allModels) {
      const [provider] = this.parseModelString(modelString);
      if (availableProviders.includes(provider)) {
        // Check if provider supports the model
        const providerInstance = this.providers.get(provider);
        if (providerInstance) {
          const [, model] = this.parseModelString(modelString);
          if (providerInstance.validateModel(model)) {
            chain.push(modelString);
          }
        } else {
          // Provider not registered, assume it's valid
          chain.push(modelString);
        }
      }
    }

    return chain;
  }

  private createDefaultRoutingDecision(
    request: ModelRequest,
    availableProviders: string[],
    estimatedCost: number,
    budgetStatus: any
  ): Result<RoutingDecision> {
    // Default routing logic when no policy matches
    const defaultProviders = ['anthropic', 'openai', 'google', 'ollama'];
    const defaultModels: Record<string, string> = {
      anthropic: 'claude-3-5-sonnet-20241022',
      openai: 'gpt-4o',
      google: 'gemini-1.5-pro',
      ollama: 'llama3.1'
    };

    // Find first available provider
    for (const provider of defaultProviders) {
      if (availableProviders.includes(provider)) {
        const model = defaultModels[provider];
        return {
          success: true,
          data: {
            selectedProvider: provider,
            selectedModel: model,
            policyMatch: {
              policy: {
                taskType: 'default',
                primaryModel: `${provider}:${model}`,
                fallbackModels: [],
                constraints: {}
              },
              score: 1,
              reason: 'default routing - no policy match'
            },
            fallbackChain: [],
            estimatedCost,
            budgetStatus
          }
        };
      }
    }

    return {
      success: false,
      error: new Error('No available providers for default routing')
    };
  }

  private parseModelString(modelString: string): [string, string] {
    const parts = modelString.split(':');
    if (parts.length !== 2) {
      throw new Error(`Invalid model string format: ${modelString}. Expected format: provider:model`);
    }
    return [parts[0], parts[1]];
  }

  private isValidModelString(modelString: string): boolean {
    try {
      this.parseModelString(modelString);
      return true;
    } catch {
      return false;
    }
  }
}