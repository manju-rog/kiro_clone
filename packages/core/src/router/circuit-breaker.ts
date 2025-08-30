// Circuit Breaker implementation for provider reliability
import type { 
  CircuitBreakerConfig, 
  CircuitBreakerState
} from './types.js';
import type { Result } from '../types/index.js';

export class CircuitBreaker {
  private state: CircuitBreakerState;
  private config: CircuitBreakerConfig;

  constructor(config: CircuitBreakerConfig) {
    this.config = config;
    this.state = {
      state: 'closed',
      failureCount: 0,
      lastFailureTime: 0,
      nextAttemptTime: 0,
      successCount: 0,
      requestCount: 0
    };
  }

  /**
   * Check if a request should be allowed through the circuit breaker
   */
  canExecute(): boolean {
    const now = Date.now();

    switch (this.state.state) {
      case 'closed':
        return true;

      case 'open':
        if (now >= this.state.nextAttemptTime) {
          this.state.state = 'half-open';
          this.state.successCount = 0;
          return true;
        }
        return false;

      case 'half-open':
        return true;

      default:
        return false;
    }
  }

  /**
   * Record a successful execution
   */
  recordSuccess(): void {
    this.state.requestCount++;
    this.state.successCount++;

    if (this.state.state === 'half-open') {
      // If we're in half-open and have enough successes, close the circuit
      if (this.state.successCount >= this.config.minimumRequests) {
        this.state.state = 'closed';
        this.state.failureCount = 0;
      }
    } else if (this.state.state === 'closed') {
      // Reset failure count on success
      this.state.failureCount = 0;
    }
  }

  /**
   * Record a failed execution
   */
  recordFailure(): void {
    const now = Date.now();
    this.state.requestCount++;
    this.state.failureCount++;
    this.state.lastFailureTime = now;

    if (this.state.state === 'half-open') {
      // If we're in half-open and get a failure, go back to open
      this.openCircuit(now);
    } else if (this.state.state === 'closed') {
      // Check if we should open the circuit
      if (this.shouldOpenCircuit()) {
        this.openCircuit(now);
      }
    }
  }

  /**
   * Get current circuit breaker state
   */
  getState(): CircuitBreakerState {
    return { ...this.state };
  }

  /**
   * Get failure rate within the monitoring window
   */
  getFailureRate(): number {
    if (this.state.requestCount === 0) return 0;
    return this.state.failureCount / this.state.requestCount;
  }

  /**
   * Reset the circuit breaker to closed state
   */
  reset(): void {
    this.state = {
      state: 'closed',
      failureCount: 0,
      lastFailureTime: 0,
      nextAttemptTime: 0,
      successCount: 0,
      requestCount: 0
    };
  }

  /**
   * Force the circuit breaker to open state
   */
  forceOpen(): void {
    this.openCircuit(Date.now());
  }

  private shouldOpenCircuit(): boolean {
    // Need minimum requests to consider opening
    if (this.state.requestCount < this.config.minimumRequests) {
      return false;
    }

    // Check if failure rate exceeds threshold
    const failureRate = this.getFailureRate();
    return failureRate >= this.config.failureThreshold;
  }

  private openCircuit(now: number): void {
    this.state.state = 'open';
    this.state.nextAttemptTime = now + this.config.recoveryTimeoutMs;
  }
}

/**
 * Circuit Breaker Manager for multiple providers
 */
export class CircuitBreakerManager {
  private breakers = new Map<string, CircuitBreaker>();
  private config: CircuitBreakerConfig;

  constructor(config: CircuitBreakerConfig) {
    this.config = config;
  }

  /**
   * Get or create a circuit breaker for a provider
   */
  getBreaker(providerId: string): CircuitBreaker {
    if (!this.breakers.has(providerId)) {
      this.breakers.set(providerId, new CircuitBreaker(this.config));
    }
    return this.breakers.get(providerId)!;
  }

  /**
   * Check if a provider is available (circuit not open)
   */
  isProviderAvailable(providerId: string): boolean {
    const breaker = this.getBreaker(providerId);
    return breaker.canExecute();
  }

  /**
   * Record success for a provider
   */
  recordSuccess(providerId: string): void {
    const breaker = this.getBreaker(providerId);
    breaker.recordSuccess();
  }

  /**
   * Record failure for a provider
   */
  recordFailure(providerId: string): void {
    const breaker = this.getBreaker(providerId);
    breaker.recordFailure();
  }

  /**
   * Get status of all circuit breakers
   */
  getAllStates(): Record<string, CircuitBreakerState> {
    const states: Record<string, CircuitBreakerState> = {};
    for (const [providerId, breaker] of this.breakers) {
      states[providerId] = breaker.getState();
    }
    return states;
  }

  /**
   * Reset all circuit breakers
   */
  resetAll(): void {
    for (const breaker of this.breakers.values()) {
      breaker.reset();
    }
  }

  /**
   * Get available providers (circuits not open)
   */
  getAvailableProviders(): string[] {
    const available: string[] = [];
    for (const [providerId, breaker] of this.breakers) {
      if (breaker.canExecute()) {
        available.push(providerId);
      }
    }
    return available;
  }
}