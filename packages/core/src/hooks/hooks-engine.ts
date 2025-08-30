/**
 * Hooks Engine - Main orchestrator for the hook system
 */

import { EventEmitter } from 'events';
import { TriggerSystem } from './trigger-system.js';
import { EventDetector, EventDetectorConfig } from './event-detector.js';
import { HookManager, HookManagerConfig } from './hook-manager.js';
import { ActionExecutor, ActionExecutorConfig } from './action-executor.js';
import { GuardrailsEngine, GuardrailsConfig } from './guardrails-engine.js';
import { AuditLogger, AuditConfig } from './audit-logger.js';
import { Hook, RepoEvent, HookContext, TriggerEvaluation, HookResult, ActionResult } from './types.js';

export interface HooksEngineConfig {
  workspacePath: string;
  hookConfigPath: string;
  eventDetector?: Partial<EventDetectorConfig>;
  hookManager?: Partial<HookManagerConfig>;
  actionExecutor?: Partial<ActionExecutorConfig>;
  guardrails?: Partial<GuardrailsConfig>;
  audit?: Partial<AuditConfig>;
  autoStart?: boolean;
}

export class HooksEngine extends EventEmitter {
  private config: HooksEngineConfig;
  private triggerSystem: TriggerSystem;
  private eventDetector: EventDetector;
  private hookManager: HookManager;
  private actionExecutor: ActionExecutor;
  private guardrailsEngine: GuardrailsEngine;
  private auditLogger: AuditLogger;
  private isRunning = false;

  constructor(config: HooksEngineConfig) {
    super();
    this.config = config;

    // Initialize components
    this.triggerSystem = new TriggerSystem();
    
    this.eventDetector = new EventDetector({
      workspacePath: config.workspacePath,
      ...config.eventDetector
    });
    
    this.hookManager = new HookManager({
      configPath: config.hookConfigPath,
      ...config.hookManager
    });

    this.actionExecutor = new ActionExecutor({
      workspacePath: config.workspacePath,
      ...config.actionExecutor
    });

    this.guardrailsEngine = new GuardrailsEngine({
      workspacePath: config.workspacePath,
      ...config.guardrails
    });

    this.auditLogger = new AuditLogger({
      logPath: `${config.workspacePath}/.hooks/audit.log`,
      logLevel: 'info',
      ...config.audit
    });

    this.setupEventHandlers();
  }

  /**
   * Setup event handlers between components
   */
  private setupEventHandlers(): void {
    // Forward events from event detector to trigger system
    this.eventDetector.on('repo-event', async (event: RepoEvent) => {
      try {
        const evaluations = await this.triggerSystem.processEvent(event);
        this.emit('trigger-evaluations', evaluations);
      } catch (error) {
        this.emit('error', error);
      }
    });

    // Handle triggered hooks
    this.triggerSystem.on('hook-triggered', async ({ hookId, event, evaluation }) => {
      const context = this.createHookContext(hookId, event, evaluation);
      
      // Log trigger event
      this.auditLogger.logHookTriggered(context, evaluation);
      
      // Execute hook with full workflow
      try {
        await this.executeHookWorkflow(context);
      } catch (error) {
        this.auditLogger.logSystemError(error as Error, context);
        this.emit('hook-error', { hookId, error });
      }
      
      this.emit('hook-triggered', {
        hookId,
        event,
        evaluation,
        context
      });
    });

    // Forward hook management events
    this.hookManager.on('hook-created', (hook) => {
      this.triggerSystem.registerHook(hook);
      this.emit('hook-created', hook);
    });

    this.hookManager.on('hook-updated', (hook) => {
      this.triggerSystem.updateHook(hook.id, hook);
      this.emit('hook-updated', hook);
    });

    this.hookManager.on('hook-deleted', (hookId) => {
      this.triggerSystem.unregisterHook(hookId);
      this.emit('hook-deleted', hookId);
    });

    // Forward errors
    this.eventDetector.on('error', (error) => this.emit('error', error));
    this.hookManager.on('error', (error) => this.emit('error', error));
  }  /**

   * Start the hooks engine
   */
  async start(): Promise<void> {
    if (this.isRunning) {
      return;
    }

    try {
      // Load existing hooks
      await this.hookManager.loadHooks();
      
      // Register all enabled hooks with trigger system
      const enabledHooks = this.hookManager.getEnabledHooks();
      for (const hook of enabledHooks) {
        this.triggerSystem.registerHook(hook);
      }

      // Start event detection
      await this.eventDetector.start();

      this.isRunning = true;
      this.emit('engine-started');
    } catch (error) {
      this.emit('error', error);
      throw error;
    }
  }

  /**
   * Stop the hooks engine
   */
  async stop(): Promise<void> {
    if (!this.isRunning) {
      return;
    }

    try {
      await this.eventDetector.stop();
      this.isRunning = false;
      this.emit('engine-stopped');
    } catch (error) {
      this.emit('error', error);
      throw error;
    }
  }

  /**
   * Create a hook context for execution
   */
  private createHookContext(
    hookId: string,
    event: RepoEvent,
    evaluation: TriggerEvaluation
  ): HookContext {
    return {
      hookId,
      triggerId: `trigger-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      event,
      workspace: this.config.workspacePath,
      timestamp: new Date(),
      metadata: {
        evaluation,
        conditions: evaluation.conditions
      }
    };
  }

  /**
   * Manually trigger an event
   */
  triggerEvent(event: RepoEvent): void {
    this.eventDetector.triggerEvent(event);
  }

  /**
   * Get hook manager for direct hook management
   */
  getHookManager(): HookManager {
    return this.hookManager;
  }

  /**
   * Get trigger system for direct access
   */
  getTriggerSystem(): TriggerSystem {
    return this.triggerSystem;
  }

  /**
   * Get event detector for direct access
   */
  getEventDetector(): EventDetector {
    return this.eventDetector;
  }

  /**
   * Check if engine is running
   */
  isEngineRunning(): boolean {
    return this.isRunning;
  }

  /**
   * Execute complete hook workflow with guardrails and approval
   */
  private async executeHookWorkflow(context: HookContext): Promise<void> {
    const hook = this.hookManager.getHook(context.hookId);
    if (!hook) {
      throw new Error(`Hook ${context.hookId} not found`);
    }

    const startTime = Date.now();

    try {
      // Pre-execution guardrails check
      const preCheck = await this.guardrailsEngine.evaluatePreExecution(context, hook.guardrails);
      
      if (!preCheck.allowed) {
        for (const violation of preCheck.violations) {
          this.auditLogger.logGuardrailViolation(context, violation);
        }
        throw new Error(`Pre-execution guardrails failed: ${preCheck.violations.map(v => v.message).join(', ')}`);
      }

      // Execute actions
      const actionResults = await this.actionExecutor.executeActions(
        hook.actions,
        context,
        false // Sequential execution for safety
      );

      // Log action results
      for (const result of actionResults) {
        this.auditLogger.logActionCompleted(context, result);
      }

      // Post-execution guardrails check
      const postCheck = await this.guardrailsEngine.evaluatePostExecution(
        context,
        actionResults,
        hook.guardrails
      );

      // Log guardrail violations
      for (const violation of postCheck.violations) {
        this.auditLogger.logGuardrailViolation(context, violation);
      }

      // Handle approval workflow if required
      if (postCheck.requiresApproval) {
        const approvalRequest = await this.guardrailsEngine.createApprovalRequest(
          context,
          actionResults,
          hook.guardrails,
          postCheck.riskLevel
        );

        this.auditLogger.logApprovalRequested(approvalRequest);
        this.emit('approval-required', { context, approvalRequest, actionResults });
        return; // Wait for approval before applying changes
      }

      // Create final result
      const hookResult: HookResult = {
        hookId: context.hookId,
        triggerId: context.triggerId,
        success: actionResults.every(r => r.success),
        actions: actionResults,
        duration: Date.now() - startTime,
        costs: this.aggregateCosts(actionResults),
        errors: actionResults.filter(r => !r.success).map(r => r.error || 'Unknown error'),
        metadata: {
          riskLevel: postCheck.riskLevel,
          violations: postCheck.violations,
          approvalRequired: false
        }
      };

      // Log completion
      this.auditLogger.logHookExecuted(context, hookResult);
      this.emit('hook-completed', { context, result: hookResult });

    } catch (error) {
      const hookResult: HookResult = {
        hookId: context.hookId,
        triggerId: context.triggerId,
        success: false,
        actions: [],
        duration: Date.now() - startTime,
        costs: { inputTokens: 0, outputTokens: 0, costUSD: 0 },
        errors: [error instanceof Error ? error.message : 'Unknown error'],
        metadata: {}
      };

      this.auditLogger.logHookExecuted(context, hookResult);
      this.emit('hook-failed', { context, result: hookResult, error });
      throw error;
    }
  }

  /**
   * Apply approved changes
   */
  async applyApprovedChanges(approvalId: string): Promise<void> {
    // This would implement the actual file changes
    // For now, just emit an event
    this.emit('changes-applied', { approvalId });
  }

  /**
   * Aggregate costs from action results
   */
  private aggregateCosts(actionResults: ActionResult[]): any {
    return actionResults.reduce(
      (total, result) => ({
        inputTokens: total.inputTokens + result.costs.inputTokens,
        outputTokens: total.outputTokens + result.costs.outputTokens,
        costUSD: total.costUSD + result.costs.costUSD
      }),
      { inputTokens: 0, outputTokens: 0, costUSD: 0 }
    );
  }

  /**
   * Get guardrails engine for direct access
   */
  getGuardrailsEngine(): GuardrailsEngine {
    return this.guardrailsEngine;
  }

  /**
   * Get audit logger for direct access
   */
  getAuditLogger(): AuditLogger {
    return this.auditLogger;
  }

  /**
   * Get action executor for direct access
   */
  getActionExecutor(): ActionExecutor {
    return this.actionExecutor;
  }

  /**
   * Destroy the engine and clean up resources
   */
  async destroy(): Promise<void> {
    await this.stop();
    
    this.triggerSystem.destroy();
    await this.eventDetector.destroy();
    await this.hookManager.destroy();
    await this.actionExecutor.destroy();
    this.guardrailsEngine.destroy();
    await this.auditLogger.destroy();
    
    this.removeAllListeners();
  }
}