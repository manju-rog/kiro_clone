/**
 * Hooks System - Agent Hooks for automated repository actions
 */

export * from './types.js';
export * from './trigger-system.js';
export * from './event-detector.js';
export * from './hook-manager.js';
export * from './action-executor.js';
export * from './action-handlers.js';
export * from './guardrails-engine.js';
export * from './audit-logger.js';
export * from './hooks-engine.js';

// Re-export main interfaces for convenience
export type {
  Hook,
  HookTrigger,
  HookAction,
  HookGuardrails,
  HookContext,
  RepoEvent,
  HookResult,
  ActionResult,
  TriggerEvaluation,
  HookEventType,
  HookActionType
} from './types.js';