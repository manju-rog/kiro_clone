/**
 * Audit Logger - Tracks and logs hook execution activities
 */

import { EventEmitter } from 'events';
import { writeFile, appendFile, mkdir } from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import {
  HookContext,
  HookResult,
  ActionResult,
  TriggerEvaluation
} from './types.js';
import { ApprovalRequest } from './guardrails-engine.js';

export interface AuditConfig {
  logPath: string;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  maxLogSize?: number;
  retentionDays?: number;
  enableConsoleOutput?: boolean;
}

export interface AuditEntry {
  id: string;
  timestamp: Date;
  level: 'debug' | 'info' | 'warn' | 'error';
  event: AuditEventType;
  hookId?: string;
  triggerId?: string;
  data: Record<string, any>;
  duration?: number;
  success?: boolean;
  error?: string;
}

export type AuditEventType = 
  | 'hook_triggered'
  | 'hook_executed'
  | 'action_started'
  | 'action_completed'
  | 'action_failed'
  | 'approval_requested'
  | 'approval_granted'
  | 'approval_denied'
  | 'guardrail_violation'
  | 'system_error';

export class AuditLogger extends EventEmitter {
  private config: AuditConfig;
  private logBuffer: AuditEntry[];
  private flushTimer?: NodeJS.Timeout;

  constructor(config: AuditConfig) {
    super();
    this.config = {
      maxLogSize: 10 * 1024 * 1024, // 10MB
      retentionDays: 30,
      enableConsoleOutput: false,
      ...config
    };
    
    this.logBuffer = [];
    this.startPeriodicFlush();
  }

  /**
   * Log hook trigger event
   */
  logHookTriggered(context: HookContext, evaluation: TriggerEvaluation): void {
    this.log({
      level: 'info',
      event: 'hook_triggered',
      hookId: context.hookId,
      triggerId: context.triggerId,
      data: {
        eventType: context.event.type,
        files: context.event.files,
        branch: context.event.branch,
        conditions: evaluation.conditions.map(c => ({
          type: c.condition.type,
          matched: c.matched,
          reason: c.reason
        })),
        triggered: evaluation.triggered,
        debounced: evaluation.debounced,
        rateLimited: evaluation.rateLimited
      },
      success: evaluation.triggered
    });
  }

  /**
   * Log hook execution completion
   */
  logHookExecuted(context: HookContext, result: HookResult): void {
    this.log({
      level: result.success ? 'info' : 'error',
      event: 'hook_executed',
      hookId: context.hookId,
      triggerId: context.triggerId,
      data: {
        actionsCount: result.actions.length,
        successfulActions: result.actions.filter(a => a.success).length,
        failedActions: result.actions.filter(a => !a.success).length,
        totalCost: result.costs.costUSD,
        metadata: result.metadata
      },
      duration: result.duration,
      success: result.success,
      error: result.errors?.join('; ')
    });
  }

  /**
   * Log action start
   */
  logActionStarted(context: HookContext, actionId: string, actionType: string): void {
    this.log({
      level: 'debug',
      event: 'action_started',
      hookId: context.hookId,
      triggerId: context.triggerId,
      data: {
        actionId,
        actionType
      }
    });
  }

  /**
   * Log action completion
   */
  logActionCompleted(context: HookContext, result: ActionResult): void {
    this.log({
      level: result.success ? 'info' : 'warn',
      event: result.success ? 'action_completed' : 'action_failed',
      hookId: context.hookId,
      triggerId: context.triggerId,
      data: {
        actionId: result.actionId,
        actionType: result.type,
        output: this.sanitizeOutput(result.output),
        costs: result.costs
      },
      duration: result.duration,
      success: result.success,
      error: result.error
    });
  }

  /**
   * Log approval request
   */
  logApprovalRequested(request: ApprovalRequest): void {
    this.log({
      level: 'info',
      event: 'approval_requested',
      hookId: request.hookId,
      data: {
        approvalId: request.id,
        riskLevel: request.riskLevel,
        changesCount: request.proposedChanges.length,
        totalDiffSize: request.proposedChanges.reduce((sum, c) => sum + c.diffSize, 0),
        maxComplexity: Math.max(...request.proposedChanges.map(c => c.complexity), 0)
      }
    });
  }

  /**
   * Log approval decision
   */
  logApprovalDecision(request: ApprovalRequest, granted: boolean): void {
    this.log({
      level: 'info',
      event: granted ? 'approval_granted' : 'approval_denied',
      hookId: request.hookId,
      data: {
        approvalId: request.id,
        approver: request.approver,
        reason: request.reason,
        riskLevel: request.riskLevel,
        decisionTime: request.approvedAt ? 
          request.approvedAt.getTime() - request.timestamp.getTime() : 0
      }
    });
  }

  /**
   * Log guardrail violation
   */
  logGuardrailViolation(context: HookContext, violation: any): void {
    this.log({
      level: violation.severity === 'error' ? 'error' : 'warn',
      event: 'guardrail_violation',
      hookId: context.hookId,
      triggerId: context.triggerId,
      data: {
        violationType: violation.type,
        message: violation.message,
        severity: violation.severity,
        value: violation.value,
        limit: violation.limit
      },
      success: false
    });
  }

  /**
   * Log system error
   */
  logSystemError(error: Error, context?: Partial<HookContext>): void {
    this.log({
      level: 'error',
      event: 'system_error',
      hookId: context?.hookId,
      triggerId: context?.triggerId,
      data: {
        errorName: error.name,
        errorMessage: error.message,
        stack: error.stack
      },
      success: false,
      error: error.message
    });
  }

  /**
   * Generic log method
   */
  private log(entry: Omit<AuditEntry, 'id' | 'timestamp'>): void {
    const auditEntry: AuditEntry = {
      id: `audit-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      timestamp: new Date(),
      ...entry
    };

    // Add to buffer
    this.logBuffer.push(auditEntry);

    // Console output if enabled
    if (this.config.enableConsoleOutput) {
      this.outputToConsole(auditEntry);
    }

    // Emit event for external listeners
    this.emit('audit-entry', auditEntry);

    // Flush if buffer is getting large
    if (this.logBuffer.length >= 100) {
      this.flush();
    }
  }

  /**
   * Output audit entry to console
   */
  private outputToConsole(entry: AuditEntry): void {
    const timestamp = entry.timestamp.toISOString();
    const level = entry.level.toUpperCase().padEnd(5);
    const event = entry.event.padEnd(20);
    const hookId = entry.hookId ? `[${entry.hookId}]` : '';
    
    let message = `${timestamp} ${level} ${event} ${hookId}`;
    
    if (entry.error) {
      message += ` ERROR: ${entry.error}`;
    } else if (entry.success !== undefined) {
      message += ` ${entry.success ? 'SUCCESS' : 'FAILED'}`;
    }
    
    if (entry.duration) {
      message += ` (${entry.duration}ms)`;
    }

    console.log(message);
  }

  /**
   * Flush log buffer to file
   */
  async flush(): Promise<void> {
    if (this.logBuffer.length === 0) {
      return;
    }

    try {
      // Ensure log directory exists
      const logDir = path.dirname(this.config.logPath);
      if (!existsSync(logDir)) {
        await mkdir(logDir, { recursive: true });
      }

      // Prepare log entries
      const entries = this.logBuffer.splice(0); // Remove all entries from buffer
      const logLines = entries.map(entry => JSON.stringify(entry)).join('\n') + '\n';

      // Append to log file
      await appendFile(this.config.logPath, logLines);

      this.emit('log-flushed', entries.length);
    } catch (error) {
      // Re-add entries to buffer if write failed
      this.logBuffer.unshift(...this.logBuffer);
      this.emit('log-error', error);
    }
  }

  /**
   * Start periodic flush timer
   */
  private startPeriodicFlush(): void {
    this.flushTimer = setInterval(() => {
      this.flush();
    }, 30000); // Flush every 30 seconds
  }

  /**
   * Sanitize output data for logging
   */
  private sanitizeOutput(output: any): any {
    if (!output) return output;
    
    // Remove sensitive data and limit size
    const sanitized = { ...output };
    
    // Remove or truncate large fields
    Object.keys(sanitized).forEach(key => {
      const value = sanitized[key];
      if (typeof value === 'string' && value.length > 1000) {
        sanitized[key] = value.substring(0, 1000) + '... (truncated)';
      }
      if (Array.isArray(value) && value.length > 10) {
        sanitized[key] = [...value.slice(0, 10), `... (${value.length - 10} more items)`];
      }
    });
    
    return sanitized;
  }

  /**
   * Get recent audit entries
   */
  getRecentEntries(count: number = 100): AuditEntry[] {
    return this.logBuffer.slice(-count);
  }

  /**
   * Get audit statistics
   */
  getStatistics(): Record<string, any> {
    const entries = this.logBuffer;
    const now = Date.now();
    const oneHourAgo = now - 60 * 60 * 1000;
    const oneDayAgo = now - 24 * 60 * 60 * 1000;

    const recentEntries = entries.filter(e => e.timestamp.getTime() > oneHourAgo);
    const dailyEntries = entries.filter(e => e.timestamp.getTime() > oneDayAgo);

    return {
      totalEntries: entries.length,
      recentEntries: recentEntries.length,
      dailyEntries: dailyEntries.length,
      errorCount: entries.filter(e => e.level === 'error').length,
      successfulHooks: entries.filter(e => e.event === 'hook_executed' && e.success).length,
      failedHooks: entries.filter(e => e.event === 'hook_executed' && !e.success).length,
      approvalRequests: entries.filter(e => e.event === 'approval_requested').length,
      approvalGrants: entries.filter(e => e.event === 'approval_granted').length,
      approvalDenials: entries.filter(e => e.event === 'approval_denied').length
    };
  }

  /**
   * Clean up old log files
   */
  async cleanup(): Promise<void> {
    // This would implement log rotation and cleanup
    // For now, just flush remaining entries
    await this.flush();
  }

  /**
   * Destroy the logger and clean up resources
   */
  async destroy(): Promise<void> {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = undefined;
    }
    
    await this.flush();
    this.logBuffer = [];
    this.removeAllListeners();
  }
}