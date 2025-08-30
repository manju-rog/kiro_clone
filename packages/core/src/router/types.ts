// Router-specific types
import type { 
  ModelRequest, 
  ModelResponse, 
  ModelPolicy, 
  LLMProvider,
  ProviderStatus,
  CostBreakdown,
  Result
} from '../types/index.js';

export interface RouterConfig {
  defaultProvider: string;
  defaultModel: string;
  fallbackEnabled: boolean;
  circuitBreakerEnabled: boolean;
  costTrackingEnabled: boolean;
  retryConfig: RetryConfig;
}

export interface RetryConfig {
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
  backoffMultiplier: number;
  retryableErrors: string[];
}

export interface CircuitBreakerConfig {
  failureThreshold: number;
  recoveryTimeoutMs: number;
  monitoringWindowMs: number;
  minimumRequests: number;
}

export interface CircuitBreakerState {
  state: 'closed' | 'open' | 'half-open';
  failureCount: number;
  lastFailureTime: number;
  nextAttemptTime: number;
  successCount: number;
  requestCount: number;
}

export interface ProviderMetrics {
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  averageLatency: number;
  totalCost: number;
  lastRequestTime: number;
  circuitBreakerState: CircuitBreakerState;
}

export interface RouteResult {
  provider: LLMProvider;
  model: string;
  isRetry: boolean;
  attemptNumber: number;
  fallbackReason?: string;
}

export interface BudgetConstraints {
  dailyBudgetUSD?: number;
  monthlyBudgetUSD?: number;
  perTaskBudgetUSD?: number;
  perSessionBudgetUSD?: number;
}

export interface BudgetStatus {
  dailySpent: number;
  monthlySpent: number;
  sessionSpent: number;
  taskSpent: number;
  withinBudget: boolean;
  violations: BudgetViolation[];
}

export interface BudgetViolation {
  type: 'daily' | 'monthly' | 'task' | 'session';
  limit: number;
  current: number;
  severity: 'warning' | 'error';
}

export interface PolicyMatch {
  policy: ModelPolicy;
  score: number;
  reason: string;
}

export interface RoutingDecision {
  selectedProvider: string;
  selectedModel: string;
  policyMatch: PolicyMatch;
  fallbackChain: string[];
  estimatedCost: number;
  budgetStatus: BudgetStatus;
}