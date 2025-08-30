/**
 * Action Executor - Executes hook actions in sandboxed environments
 */

import { EventEmitter } from 'events';
import {
  HookAction,
  HookActionType,
  HookContext,
  ActionResult,
  CostBreakdown
} from './types.js';
import {
  TestGeneratorAction,
  DocumentationUpdaterAction,
  TypeFixerAction,
  CodeFormatterAction,
  CommandRunnerAction,
  PullRequestCreatorAction,
  UserNotifierAction
} from './action-handlers.js';

export interface ActionExecutorConfig {
  workspacePath: string;
  sandboxEnabled?: boolean;
  timeoutMs?: number;
  maxConcurrentActions?: number;
}

export interface ActionExecutionContext {
  action: HookAction;
  hookContext: HookContext;
  workspacePath: string;
  tempDir?: string;
}

export class ActionExecutor extends EventEmitter {
  private config: ActionExecutorConfig;
  private runningActions: Map<string, Promise<ActionResult>>;
  private actionHandlers: Map<HookActionType, ActionHandler>;

  constructor(config: ActionExecutorConfig) {
    super();
    this.config = {
      sandboxEnabled: true,
      timeoutMs: 300000, // 5 minutes default
      maxConcurrentActions: 5,
      ...config
    };

    this.runningActions = new Map();
    this.actionHandlers = new Map();
    
    this.initializeActionHandlers();
  }

  /**
   * Initialize built-in action handlers
   */
  private initializeActionHandlers(): void {
    this.actionHandlers.set('generate_tests', new TestGeneratorAction());
    this.actionHandlers.set('update_docs', new DocumentationUpdaterAction());
    this.actionHandlers.set('fix_types', new TypeFixerAction());
    this.actionHandlers.set('format_code', new CodeFormatterAction());
    this.actionHandlers.set('run_command', new CommandRunnerAction());
    this.actionHandlers.set('create_pr', new PullRequestCreatorAction());
    this.actionHandlers.set('notify_user', new UserNotifierAction());
  }

  /**
   * Execute a single action
   */
  async executeAction(
    action: HookAction,
    context: HookContext
  ): Promise<ActionResult> {
    const actionId = `${context.hookId}-${action.id}-${Date.now()}`;
    
    // Check concurrent action limit
    if (this.runningActions.size >= this.config.maxConcurrentActions!) {
      throw new Error('Maximum concurrent actions limit reached');
    }

    const executionContext: ActionExecutionContext = {
      action,
      hookContext: context,
      workspacePath: this.config.workspacePath
    };

    const executionPromise = this.executeActionInternal(actionId, executionContext);
    this.runningActions.set(actionId, executionPromise);

    try {
      const result = await executionPromise;
      this.emit('action-completed', { actionId, result });
      return result;
    } catch (error) {
      const errorResult: ActionResult = {
        actionId: action.id,
        type: action.type,
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
        duration: 0,
        costs: { inputTokens: 0, outputTokens: 0, costUSD: 0 }
      };
      this.emit('action-failed', { actionId, error: errorResult });
      return errorResult;
    } finally {
      this.runningActions.delete(actionId);
    }
  }

  /**
   * Execute multiple actions in sequence or parallel
   */
  async executeActions(
    actions: HookAction[],
    context: HookContext,
    parallel: boolean = false
  ): Promise<ActionResult[]> {
    if (parallel) {
      const promises = actions.map(action => this.executeAction(action, context));
      return Promise.all(promises);
    } else {
      const results: ActionResult[] = [];
      for (const action of actions) {
        const result = await this.executeAction(action, context);
        results.push(result);
        
        // Stop execution if an action fails
        if (!result.success) {
          break;
        }
      }
      return results;
    }
  }

  /**
   * Internal action execution with timeout and retry logic
   */
  private async executeActionInternal(
    actionId: string,
    context: ActionExecutionContext
  ): Promise<ActionResult> {
    const { action } = context;
    const startTime = Date.now();

    let lastError: Error | undefined;
    const maxRetries = action.retries || 1;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        this.emit('action-started', { actionId, action, attempt });

        const handler = this.actionHandlers.get(action.type);
        if (!handler) {
          throw new Error(`No handler found for action type: ${action.type}`);
        }

        // Execute with timeout
        const timeoutMs = action.timeout || this.config.timeoutMs!;
        const result = await this.executeWithTimeout(
          () => handler.execute(context),
          timeoutMs
        );

        const duration = Date.now() - startTime;
        
        return {
          actionId: action.id,
          type: action.type,
          success: true,
          output: result.output,
          duration,
          costs: result.costs || { inputTokens: 0, outputTokens: 0, costUSD: 0 }
        };

      } catch (error) {
        lastError = error instanceof Error ? error : new Error('Unknown error');
        
        if (attempt < maxRetries - 1) {
          // Wait before retry with exponential backoff
          const delay = Math.min(1000 * Math.pow(2, attempt), 10000);
          await new Promise(resolve => setTimeout(resolve, delay));
        }
      }
    }

    const duration = Date.now() - startTime;
    return {
      actionId: action.id,
      type: action.type,
      success: false,
      error: lastError?.message || 'Action failed after all retries',
      duration,
      costs: { inputTokens: 0, outputTokens: 0, costUSD: 0 }
    };
  }

  /**
   * Execute a function with timeout
   */
  private async executeWithTimeout<T>(
    fn: () => Promise<T>,
    timeoutMs: number
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Action timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      fn()
        .then(result => {
          clearTimeout(timer);
          resolve(result);
        })
        .catch(error => {
          clearTimeout(timer);
          reject(error);
        });
    });
  }

  /**
   * Register a custom action handler
   */
  registerActionHandler(type: HookActionType, handler: ActionHandler): void {
    this.actionHandlers.set(type, handler);
    this.emit('handler-registered', { type, handler });
  }

  /**
   * Get running actions count
   */
  getRunningActionsCount(): number {
    return this.runningActions.size;
  }

  /**
   * Cancel all running actions
   */
  async cancelAllActions(): Promise<void> {
    // Note: This is a simplified implementation
    // In a real system, you'd need to implement proper cancellation
    this.runningActions.clear();
    this.emit('all-actions-cancelled');
  }

  /**
   * Clean up resources
   */
  async destroy(): Promise<void> {
    await this.cancelAllActions();
    this.actionHandlers.clear();
    this.removeAllListeners();
  }
}

/**
 * Base interface for action handlers
 */
export interface ActionHandler {
  execute(context: ActionExecutionContext): Promise<ActionExecutionResult>;
}

export interface ActionExecutionResult {
  output?: any;
  costs?: CostBreakdown;
  metadata?: Record<string, any>;
}