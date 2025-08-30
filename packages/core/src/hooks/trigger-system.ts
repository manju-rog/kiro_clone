/**
 * Hook Trigger System - Event detection and condition evaluation
 */

import { EventEmitter } from 'events';
import { minimatch } from 'minimatch';
import {
  Hook,
  HookTrigger,
  HookEventType,
  TriggerCondition,
  RepoEvent,
  TriggerEvaluation,
  ConditionResult,
  HookRegistry
} from './types.js';

export class TriggerSystem extends EventEmitter {
  private registry: HookRegistry;
  private rateLimiters: Map<string, RateLimiter>;

  constructor() {
    super();
    this.registry = {
      hooks: new Map(),
      triggers: new Map(),
      lastEvaluation: new Map(),
      debounceTimers: new Map()
    };
    this.rateLimiters = new Map();
  }

  /**
   * Register a hook with the trigger system
   */
  registerHook(hook: Hook): void {
    this.registry.hooks.set(hook.id, hook);
    this.registry.triggers.set(hook.id, hook.trigger);
    
    // Initialize rate limiter if needed
    if (!this.rateLimiters.has(hook.id)) {
      this.rateLimiters.set(hook.id, new RateLimiter(10, 60000)); // 10 triggers per minute default
    }

    this.emit('hook-registered', hook);
  }

  /**
   * Unregister a hook from the trigger system
   */
  unregisterHook(hookId: string): void {
    const hook = this.registry.hooks.get(hookId);
    if (!hook) return;

    // Clear any pending debounce timers
    const timer = this.registry.debounceTimers.get(hookId);
    if (timer) {
      clearTimeout(timer);
      this.registry.debounceTimers.delete(hookId);
    }

    this.registry.hooks.delete(hookId);
    this.registry.triggers.delete(hookId);
    this.registry.lastEvaluation.delete(hookId);
    this.rateLimiters.delete(hookId);

    this.emit('hook-unregistered', hookId);
  }

  /**
   * Process a repository event and evaluate triggers
   */
  async processEvent(event: RepoEvent): Promise<TriggerEvaluation[]> {
    const evaluations: TriggerEvaluation[] = [];

    for (const [hookId, hook] of this.registry.hooks) {
      if (!hook.enabled) continue;

      const evaluation = await this.evaluateTrigger(hookId, hook.trigger, event);
      evaluations.push(evaluation);

      if (evaluation.triggered && !evaluation.debounced && !evaluation.rateLimited) {
        this.emit('hook-triggered', {
          hookId,
          event,
          evaluation
        });
      }
    }

    return evaluations;
  }

  /**
   * Evaluate a specific trigger against an event
   */
  private async evaluateTrigger(
    hookId: string,
    trigger: HookTrigger,
    event: RepoEvent
  ): Promise<TriggerEvaluation> {
    const timestamp = new Date();
    
    // Check if event type matches
    if (trigger.event !== event.type) {
      return {
        hookId,
        triggered: false,
        conditions: [],
        debounced: false,
        rateLimited: false,
        timestamp
      };
    }

    // Evaluate all conditions
    const conditionResults = await Promise.all(
      trigger.conditions.map(condition => this.evaluateCondition(condition, event))
    );

    const triggered = conditionResults.every(result => result.matched);

    if (!triggered) {
      return {
        hookId,
        triggered: false,
        conditions: conditionResults,
        debounced: false,
        rateLimited: false,
        timestamp
      };
    }

    // Check rate limiting
    const rateLimiter = this.rateLimiters.get(hookId);
    const rateLimited = rateLimiter ? !rateLimiter.tryAcquire() : false;

    if (rateLimited) {
      return {
        hookId,
        triggered: true,
        conditions: conditionResults,
        debounced: false,
        rateLimited: true,
        timestamp
      };
    }

    // Check debouncing
    const debounced = this.handleDebouncing(hookId, trigger, event);

    return {
      hookId,
      triggered: true,
      conditions: conditionResults,
      debounced,
      rateLimited: false,
      timestamp
    };
  }

  /**
   * Evaluate a single trigger condition
   */
  private async evaluateCondition(
    condition: TriggerCondition,
    event: RepoEvent
  ): Promise<ConditionResult> {
    try {
      let matched = false;
      let reason: string | undefined;

      switch (condition.type) {
        case 'file_pattern':
          matched = this.evaluateFilePattern(condition, event);
          reason = matched ? 'File pattern matched' : 'File pattern did not match';
          break;

        case 'branch_pattern':
          matched = this.evaluateBranchPattern(condition, event);
          reason = matched ? 'Branch pattern matched' : 'Branch pattern did not match';
          break;

        case 'commit_message':
          matched = this.evaluateCommitMessage(condition, event);
          reason = matched ? 'Commit message matched' : 'Commit message did not match';
          break;

        case 'test_pattern':
          matched = this.evaluateTestPattern(condition, event);
          reason = matched ? 'Test pattern matched' : 'Test pattern did not match';
          break;

        case 'custom':
          matched = await this.evaluateCustomCondition(condition, event);
          reason = matched ? 'Custom condition matched' : 'Custom condition did not match';
          break;

        default:
          matched = false;
          reason = `Unknown condition type: ${condition.type}`;
      }

      return { condition, matched, reason };
    } catch (error) {
      return {
        condition,
        matched: false,
        reason: `Error evaluating condition: ${error instanceof Error ? error.message : 'Unknown error'}`
      };
    }
  }

  /**
   * Evaluate file pattern condition
   */
  private evaluateFilePattern(condition: TriggerCondition, event: RepoEvent): boolean {
    if (!event.files || event.files.length === 0) return false;

    const hasMatch = event.files.some(file => minimatch(file, condition.pattern));

    switch (condition.operator) {
      case 'matches':
        return hasMatch;
      case 'not_matches':
        return !hasMatch;
      case 'contains':
        return event.files.some(file => file.includes(condition.pattern));
      case 'not_contains':
        return !event.files.some(file => file.includes(condition.pattern));
      default:
        return false;
    }
  }

  /**
   * Evaluate branch pattern condition
   */
  private evaluateBranchPattern(condition: TriggerCondition, event: RepoEvent): boolean {
    if (!event.branch) return false;

    const branch = event.branch;

    switch (condition.operator) {
      case 'matches':
        return minimatch(branch, condition.pattern);
      case 'not_matches':
        return !minimatch(branch, condition.pattern);
      case 'contains':
        return branch.includes(condition.pattern);
      case 'not_contains':
        return !branch.includes(condition.pattern);
      default:
        return false;
    }
  }

  /**
   * Evaluate commit message condition
   */
  private evaluateCommitMessage(condition: TriggerCondition, event: RepoEvent): boolean {
    const message = event.data.message as string;
    if (!message) return false;

    const regex = new RegExp(condition.pattern, 'i');

    switch (condition.operator) {
      case 'matches':
        return regex.test(message);
      case 'not_matches':
        return !regex.test(message);
      case 'contains':
        return message.toLowerCase().includes(condition.pattern.toLowerCase());
      case 'not_contains':
        return !message.toLowerCase().includes(condition.pattern.toLowerCase());
      default:
        return false;
    }
  }

  /**
   * Evaluate test pattern condition
   */
  private evaluateTestPattern(condition: TriggerCondition, event: RepoEvent): boolean {
    const testResults = event.data.testResults as any;
    if (!testResults) return false;

    // This would be expanded based on specific test result formats
    const failedTests = testResults.failed || [];
    const hasFailure = failedTests.some((test: any) => {
      const testPath = test.file || test.name || '';
      return minimatch(testPath, condition.pattern);
    });

    switch (condition.operator) {
      case 'matches':
        return hasFailure;
      case 'not_matches':
        return !hasFailure;
      default:
        return false;
    }
  }

  /**
   * Evaluate custom condition (extensible for future use)
   */
  private async evaluateCustomCondition(
    condition: TriggerCondition,
    event: RepoEvent
  ): Promise<boolean> {
    // This would be implemented to support custom JavaScript expressions
    // or external condition evaluators
    try {
      // For now, just return false for custom conditions
      // This can be extended to support safe JavaScript evaluation
      return false;
    } catch {
      return false;
    }
  }

  /**
   * Handle debouncing for triggers
   */
  private handleDebouncing(hookId: string, trigger: HookTrigger, event: RepoEvent): boolean {
    const debounceMs = trigger.debounceMs || 0;
    if (debounceMs <= 0) return false;

    // Clear existing timer
    const existingTimer = this.registry.debounceTimers.get(hookId);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    // Set new timer
    const timer = setTimeout(() => {
      this.registry.debounceTimers.delete(hookId);
      this.emit('hook-triggered', {
        hookId,
        event,
        evaluation: {
          hookId,
          triggered: true,
          conditions: [],
          debounced: false,
          rateLimited: false,
          timestamp: new Date()
        }
      });
    }, debounceMs);

    this.registry.debounceTimers.set(hookId, timer);
    return true;
  }

  /**
   * Get all registered hooks
   */
  getHooks(): Hook[] {
    return Array.from(this.registry.hooks.values());
  }

  /**
   * Get a specific hook by ID
   */
  getHook(hookId: string): Hook | undefined {
    return this.registry.hooks.get(hookId);
  }

  /**
   * Update a hook's configuration
   */
  updateHook(hookId: string, updates: Partial<Hook>): boolean {
    const hook = this.registry.hooks.get(hookId);
    if (!hook) return false;

    const updatedHook = { ...hook, ...updates, updatedAt: new Date() };
    this.registry.hooks.set(hookId, updatedHook);
    this.registry.triggers.set(hookId, updatedHook.trigger);

    this.emit('hook-updated', updatedHook);
    return true;
  }

  /**
   * Clean up resources
   */
  destroy(): void {
    // Clear all debounce timers
    for (const timer of this.registry.debounceTimers.values()) {
      clearTimeout(timer);
    }
    this.registry.debounceTimers.clear();

    // Clear all data
    this.registry.hooks.clear();
    this.registry.triggers.clear();
    this.registry.lastEvaluation.clear();
    this.rateLimiters.clear();

    this.removeAllListeners();
  }
}

/**
 * Simple rate limiter implementation
 */
class RateLimiter {
  private tokens: number;
  private lastRefill: number;

  constructor(
    private maxTokens: number,
    private refillIntervalMs: number
  ) {
    this.tokens = maxTokens;
    this.lastRefill = Date.now();
  }

  tryAcquire(): boolean {
    this.refill();
    
    if (this.tokens > 0) {
      this.tokens--;
      return true;
    }
    
    return false;
  }

  private refill(): void {
    const now = Date.now();
    const timePassed = now - this.lastRefill;
    
    if (timePassed >= this.refillIntervalMs) {
      this.tokens = this.maxTokens;
      this.lastRefill = now;
    }
  }
}