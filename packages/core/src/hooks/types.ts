/**
 * Types and interfaces for the Agent Hooks System
 */

export interface Hook {
  id: string;
  name: string;
  description?: string;
  trigger: HookTrigger;
  actions: HookAction[];
  guardrails: HookGuardrails;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface HookTrigger {
  event: HookEventType;
  conditions: TriggerCondition[];
  debounceMs?: number;
}

export type HookEventType = 
  | 'commit'
  | 'test_failure' 
  | 'file_change'
  | 'pr_created'
  | 'doc_drift'
  | 'build_failure'
  | 'api_change';

export interface TriggerCondition {
  type: 'file_pattern' | 'branch_pattern' | 'commit_message' | 'test_pattern' | 'custom';
  pattern: string;
  operator: 'matches' | 'not_matches' | 'contains' | 'not_contains';
  value?: string;
}

export interface HookAction {
  id: string;
  type: HookActionType;
  config: Record<string, any>;
  timeout?: number;
  retries?: number;
}

export type HookActionType =
  | 'generate_tests'
  | 'update_docs'
  | 'fix_types'
  | 'format_code'
  | 'run_command'
  | 'create_pr'
  | 'notify_user';

export interface HookGuardrails {
  maxDiffSize: number;
  requireApproval: boolean;
  allowedPaths: string[];
  blockedPaths: string[];
  maxExecutionTime: number;
  costLimit?: number;
}

export interface HookContext {
  hookId: string;
  triggerId: string;
  event: RepoEvent;
  workspace: string;
  timestamp: Date;
  metadata: Record<string, any>;
}

export interface RepoEvent {
  type: HookEventType;
  data: Record<string, any>;
  files?: string[];
  branch?: string;
  commit?: string;
  timestamp: Date;
}

export interface HookResult {
  hookId: string;
  triggerId: string;
  success: boolean;
  actions: ActionResult[];
  duration: number;
  costs: CostBreakdown;
  errors?: string[];
  metadata: Record<string, any>;
}

export interface ActionResult {
  actionId: string;
  type: HookActionType;
  success: boolean;
  output?: any;
  error?: string;
  duration: number;
  costs: CostBreakdown;
}

export interface CostBreakdown {
  inputTokens: number;
  outputTokens: number;
  costUSD: number;
  model?: string;
  provider?: string;
}

export interface TriggerEvaluation {
  hookId: string;
  triggered: boolean;
  conditions: ConditionResult[];
  debounced: boolean;
  rateLimited: boolean;
  timestamp: Date;
}

export interface ConditionResult {
  condition: TriggerCondition;
  matched: boolean;
  reason?: string;
}

export interface HookRegistry {
  hooks: Map<string, Hook>;
  triggers: Map<string, HookTrigger>;
  lastEvaluation: Map<string, Date>;
  debounceTimers: Map<string, NodeJS.Timeout>;
}