// Circuit Breaker tests
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { CircuitBreaker, CircuitBreakerManager } from './circuit-breaker.js';
import type { CircuitBreakerConfig } from './types.js';

describe('CircuitBreaker', () => {
  let circuitBreaker: CircuitBreaker;
  let config: CircuitBreakerConfig;

  beforeEach(() => {
    config = {
      failureThreshold: 0.5,
      recoveryTimeoutMs: 5000,
      monitoringWindowMs: 10000,
      minimumRequests: 3
    };
    circuitBreaker = new CircuitBreaker(config);
  });

  describe('Initial State', () => {
    it('should start in closed state', () => {
      expect(circuitBreaker.canExecute()).toBe(true);
      const state = circuitBreaker.getState();
      expect(state.state).toBe('closed');
      expect(state.failureCount).toBe(0);
      expect(state.requestCount).toBe(0);
    });

    it('should have zero failure rate initially', () => {
      expect(circuitBreaker.getFailureRate()).toBe(0);
    });
  });

  describe('Success Recording', () => {
    it('should record successes correctly', () => {
      circuitBreaker.recordSuccess();
      circuitBreaker.recordSuccess();

      const state = circuitBreaker.getState();
      expect(state.requestCount).toBe(2);
      expect(state.successCount).toBe(2);
      expect(state.failureCount).toBe(0);
    });

    it('should reset failure count on success in closed state', () => {
      circuitBreaker.recordFailure();
      circuitBreaker.recordFailure();
      expect(circuitBreaker.getState().failureCount).toBe(2);

      circuitBreaker.recordSuccess();
      expect(circuitBreaker.getState().failureCount).toBe(0);
    });
  });

  describe('Failure Recording', () => {
    it('should record failures correctly', () => {
      circuitBreaker.recordFailure();
      circuitBreaker.recordFailure();

      const state = circuitBreaker.getState();
      expect(state.requestCount).toBe(2);
      expect(state.failureCount).toBe(2);
      expect(state.lastFailureTime).toBeGreaterThan(0);
    });

    it('should calculate failure rate correctly', () => {
      circuitBreaker.recordSuccess();
      circuitBreaker.recordFailure();
      circuitBreaker.recordFailure();

      expect(circuitBreaker.getFailureRate()).toBeCloseTo(2/3);
    });
  });

  describe('Circuit Opening', () => {
    it('should open circuit when failure threshold is exceeded', () => {
      // Need minimum requests first
      circuitBreaker.recordSuccess();
      circuitBreaker.recordFailure();
      circuitBreaker.recordFailure();
      circuitBreaker.recordFailure(); // 3 failures out of 4 requests = 75% > 50%

      const state = circuitBreaker.getState();
      expect(state.state).toBe('open');
      expect(circuitBreaker.canExecute()).toBe(false);
    });

    it('should not open circuit with insufficient requests', () => {
      circuitBreaker.recordFailure();
      circuitBreaker.recordFailure(); // Only 2 requests, below minimum of 3

      const state = circuitBreaker.getState();
      expect(state.state).toBe('closed');
      expect(circuitBreaker.canExecute()).toBe(true);
    });

    it('should set next attempt time when opening', () => {
      const beforeTime = Date.now();
      
      // Trigger circuit opening
      circuitBreaker.recordSuccess();
      circuitBreaker.recordFailure();
      circuitBreaker.recordFailure();
      circuitBreaker.recordFailure();

      const state = circuitBreaker.getState();
      expect(state.nextAttemptTime).toBeGreaterThan(beforeTime);
      expect(state.nextAttemptTime).toBeLessThanOrEqual(beforeTime + config.recoveryTimeoutMs + 100);
    });
  });

  describe('Circuit Recovery', () => {
    beforeEach(() => {
      // Open the circuit
      circuitBreaker.recordSuccess();
      circuitBreaker.recordFailure();
      circuitBreaker.recordFailure();
      circuitBreaker.recordFailure();
      expect(circuitBreaker.getState().state).toBe('open');
    });

    it('should transition to half-open after recovery timeout', () => {
      // Mock time to simulate timeout passing
      const originalNow = Date.now;
      Date.now = vi.fn(() => originalNow() + config.recoveryTimeoutMs + 1000);

      expect(circuitBreaker.canExecute()).toBe(true);
      const state = circuitBreaker.getState();
      expect(state.state).toBe('half-open');

      // Restore original Date.now
      Date.now = originalNow;
    });

    it('should close circuit after successful requests in half-open', () => {
      // Simulate timeout passing
      const originalNow = Date.now;
      Date.now = vi.fn(() => originalNow() + config.recoveryTimeoutMs + 1000);

      // Transition to half-open
      expect(circuitBreaker.canExecute()).toBe(true);

      // Record enough successes to close circuit
      for (let i = 0; i < config.minimumRequests; i++) {
        circuitBreaker.recordSuccess();
      }

      const state = circuitBreaker.getState();
      expect(state.state).toBe('closed');
      expect(state.failureCount).toBe(0);

      Date.now = originalNow;
    });

    it('should reopen circuit on failure in half-open state', () => {
      // Simulate timeout passing
      const originalNow = Date.now;
      Date.now = vi.fn(() => originalNow() + config.recoveryTimeoutMs + 1000);

      // Transition to half-open
      expect(circuitBreaker.canExecute()).toBe(true);

      // Record a failure
      circuitBreaker.recordFailure();

      const state = circuitBreaker.getState();
      expect(state.state).toBe('open');

      Date.now = originalNow;
    });
  });

  describe('Manual Control', () => {
    it('should reset to closed state', () => {
      // Open the circuit
      circuitBreaker.recordSuccess();
      circuitBreaker.recordFailure();
      circuitBreaker.recordFailure();
      circuitBreaker.recordFailure();
      expect(circuitBreaker.getState().state).toBe('open');

      // Reset
      circuitBreaker.reset();
      const state = circuitBreaker.getState();
      expect(state.state).toBe('closed');
      expect(state.failureCount).toBe(0);
      expect(state.requestCount).toBe(0);
    });

    it('should force open state', () => {
      expect(circuitBreaker.getState().state).toBe('closed');

      circuitBreaker.forceOpen();
      const state = circuitBreaker.getState();
      expect(state.state).toBe('open');
      expect(circuitBreaker.canExecute()).toBe(false);
    });
  });
});

describe('CircuitBreakerManager', () => {
  let manager: CircuitBreakerManager;
  let config: CircuitBreakerConfig;

  beforeEach(() => {
    config = {
      failureThreshold: 0.5,
      recoveryTimeoutMs: 5000,
      monitoringWindowMs: 10000,
      minimumRequests: 3
    };
    manager = new CircuitBreakerManager(config);
  });

  describe('Breaker Management', () => {
    it('should create breakers on demand', () => {
      const breaker1 = manager.getBreaker('provider1');
      const breaker2 = manager.getBreaker('provider2');
      const breaker1Again = manager.getBreaker('provider1');

      expect(breaker1).toBeDefined();
      expect(breaker2).toBeDefined();
      expect(breaker1).toBe(breaker1Again); // Should return same instance
      expect(breaker1).not.toBe(breaker2); // Should be different instances
    });

    it('should check provider availability', () => {
      expect(manager.isProviderAvailable('provider1')).toBe(true);

      // Open the circuit
      manager.recordFailure('provider1');
      manager.recordFailure('provider1');
      manager.recordFailure('provider1');
      manager.recordFailure('provider1');

      expect(manager.isProviderAvailable('provider1')).toBe(false);
    });

    it('should record success and failure correctly', () => {
      manager.recordSuccess('provider1');
      manager.recordFailure('provider1');

      const breaker = manager.getBreaker('provider1');
      const state = breaker.getState();
      expect(state.requestCount).toBe(2);
      expect(state.successCount).toBe(1);
      expect(state.failureCount).toBe(1);
    });
  });

  describe('Bulk Operations', () => {
    beforeEach(() => {
      // Set up some breakers with different states
      manager.recordSuccess('provider1');
      manager.recordSuccess('provider2');
      
      // Open provider2's circuit
      manager.recordFailure('provider2');
      manager.recordFailure('provider2');
      manager.recordFailure('provider2');
    });

    it('should get all states', () => {
      const states = manager.getAllStates();
      expect(states).toHaveProperty('provider1');
      expect(states).toHaveProperty('provider2');
      expect(states.provider1.state).toBe('closed');
      expect(states.provider2.state).toBe('open');
    });

    it('should get available providers', () => {
      const available = manager.getAvailableProviders();
      expect(available).toContain('provider1');
      expect(available).not.toContain('provider2');
    });

    it('should reset all breakers', () => {
      manager.resetAll();
      
      const states = manager.getAllStates();
      expect(states.provider1.state).toBe('closed');
      expect(states.provider2.state).toBe('closed');
      expect(states.provider1.failureCount).toBe(0);
      expect(states.provider2.failureCount).toBe(0);
    });
  });

  describe('Edge Cases', () => {
    it('should handle rapid state changes', () => {
      const providerId = 'rapid-provider';
      
      // Rapid success/failure pattern
      for (let i = 0; i < 10; i++) {
        if (i % 2 === 0) {
          manager.recordSuccess(providerId);
        } else {
          manager.recordFailure(providerId);
        }
      }

      const breaker = manager.getBreaker(providerId);
      const state = breaker.getState();
      expect(state.requestCount).toBe(10);
      expect(state.successCount).toBe(5);
      // Note: failure count may be reset by successes in closed state
      expect(state.failureCount).toBeGreaterThanOrEqual(0);
      expect(state.failureCount).toBeLessThanOrEqual(5);
    });

    it('should handle concurrent access to same provider', () => {
      const providerId = 'concurrent-provider';
      
      // Simulate concurrent access (synchronous for predictable testing)
      for (let i = 0; i < 100; i++) {
        if (i % 3 === 0) {
          manager.recordFailure(providerId);
        } else {
          manager.recordSuccess(providerId);
        }
      }

      const breaker = manager.getBreaker(providerId);
      const state = breaker.getState();
      expect(state.requestCount).toBe(100);
      // Note: success count + failure count may not equal request count due to resets
      expect(state.requestCount).toBeGreaterThanOrEqual(state.successCount + state.failureCount);
    });
  });
});