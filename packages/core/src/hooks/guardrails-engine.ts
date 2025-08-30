/**
 * Guardrails Engine - Enforces safety constraints and approval workflows for hook actions
 */

import { EventEmitter } from 'events';
import {
  HookGuardrails,
  HookContext,
  ActionResult,
  HookResult
} from './types.js';
import { minimatch } from 'minimatch';

export interface GuardrailsConfig {
  workspacePath: string;
  autoApprove?: boolean;
  maxDiffSizeGlobal?: number;
  blockedPathsGlobal?: string[];
  allowedPathsGlobal?: string[];
}

export interface ApprovalRequest {
  id: string;
  hookId: string;
  context: HookContext;
  proposedChanges: ProposedChange[];
  guardrails: HookGuardrails;
  riskLevel: RiskLevel;
  timestamp: Date;
  status: ApprovalStatus;
  approver?: string;
  approvedAt?: Date;
  reason?: string;
}

export interface ProposedChange {
  file: string;
  action: 'create' | 'modify' | 'delete';
  content?: string;
  originalContent?: string;
  diffSize: number;
  complexity: number;
}

export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'expired';

export interface GuardrailViolation {
  type: 'diff_size' | 'blocked_path' | 'allowed_path' | 'execution_time' | 'cost_limit';
  message: string;
  severity: 'warning' | 'error';
  value?: any;
  limit?: any;
}

export class GuardrailsEngine extends EventEmitter {
  private config: GuardrailsConfig;
  private pendingApprovals: Map<string, ApprovalRequest>;
  private approvalHistory: Map<string, ApprovalRequest[]>;

  constructor(config: GuardrailsConfig) {
    super();
    this.config = {
      autoApprove: false,
      maxDiffSizeGlobal: 10000,
      blockedPathsGlobal: [
        '**/node_modules/**',
        '**/.git/**',
        '**/dist/**',
        '**/build/**'
      ],
      allowedPathsGlobal: ['**/*'],
      ...config
    };

    this.pendingApprovals = new Map();
    this.approvalHistory = new Map();
  }

  /**
   * Evaluate guardrails before action execution
   */
  async evaluatePreExecution(
    context: HookContext,
    guardrails: HookGuardrails
  ): Promise<{ allowed: boolean; violations: GuardrailViolation[] }> {
    const violations: GuardrailViolation[] = [];

    // Check execution time limits
    if (guardrails.maxExecutionTime && guardrails.maxExecutionTime > 600000) { // 10 minutes max
      violations.push({
        type: 'execution_time',
        message: `Execution time limit ${guardrails.maxExecutionTime}ms exceeds maximum allowed (600000ms)`,
        severity: 'error',
        value: guardrails.maxExecutionTime,
        limit: 600000
      });
    }

    // Check cost limits
    if (guardrails.costLimit && guardrails.costLimit > 10) { // $10 max per hook execution
      violations.push({
        type: 'cost_limit',
        message: `Cost limit $${guardrails.costLimit} exceeds maximum allowed ($10)`,
        severity: 'error',
        value: guardrails.costLimit,
        limit: 10
      });
    }

    // Check file paths
    const files = context.event.files || [];
    for (const file of files) {
      const pathViolations = this.checkPathConstraints(file, guardrails);
      violations.push(...pathViolations);
    }

    const hasErrors = violations.some(v => v.severity === 'error');
    return {
      allowed: !hasErrors,
      violations
    };
  }

  /**
   * Evaluate guardrails after action execution
   */
  async evaluatePostExecution(
    context: HookContext,
    actionResults: ActionResult[],
    guardrails: HookGuardrails
  ): Promise<{ requiresApproval: boolean; violations: GuardrailViolation[]; riskLevel: RiskLevel }> {
    const violations: GuardrailViolation[] = [];
    let totalDiffSize = 0;
    let totalCost = 0;
    const proposedChanges: ProposedChange[] = [];

    // Analyze action results
    for (const result of actionResults) {
      totalCost += result.costs.costUSD;

      // Extract proposed changes from action output
      if (result.output && result.success) {
        const changes = await this.extractProposedChanges(result, context);
        proposedChanges.push(...changes);
        totalDiffSize += changes.reduce((sum, change) => sum + change.diffSize, 0);
      }
    }

    // Check diff size limits
    if (totalDiffSize > guardrails.maxDiffSize) {
      violations.push({
        type: 'diff_size',
        message: `Total diff size ${totalDiffSize} exceeds limit ${guardrails.maxDiffSize}`,
        severity: 'warning',
        value: totalDiffSize,
        limit: guardrails.maxDiffSize
      });
    }

    // Check cost limits
    if (guardrails.costLimit && totalCost > guardrails.costLimit) {
      violations.push({
        type: 'cost_limit',
        message: `Total cost $${totalCost.toFixed(4)} exceeds limit $${guardrails.costLimit}`,
        severity: 'warning',
        value: totalCost,
        limit: guardrails.costLimit
      });
    }

    // Determine risk level
    const riskLevel = this.calculateRiskLevel(proposedChanges, violations, totalCost);

    // Determine if approval is required
    const requiresApproval = guardrails.requireApproval || 
                           riskLevel === 'medium' ||
                           riskLevel === 'high' || 
                           riskLevel === 'critical' ||
                           violations.some(v => v.severity === 'error');

    return {
      requiresApproval,
      violations,
      riskLevel
    };
  }

  /**
   * Create an approval request
   */
  async createApprovalRequest(
    context: HookContext,
    actionResults: ActionResult[],
    guardrails: HookGuardrails,
    riskLevel: RiskLevel
  ): Promise<ApprovalRequest> {
    const proposedChanges = await this.extractAllProposedChanges(actionResults, context);
    
    const request: ApprovalRequest = {
      id: `approval-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      hookId: context.hookId,
      context,
      proposedChanges,
      guardrails,
      riskLevel,
      timestamp: new Date(),
      status: 'pending'
    };

    this.pendingApprovals.set(request.id, request);
    this.emit('approval-requested', request);

    // Auto-approve if configured and risk is low
    if (this.config.autoApprove && riskLevel === 'low') {
      setTimeout(() => {
        this.approveRequest(request.id, 'system', 'Auto-approved low-risk change');
      }, 1000); // Small delay to allow for manual intervention
    }

    return request;
  }

  /**
   * Approve an approval request
   */
  approveRequest(requestId: string, approver: string, reason?: string): boolean {
    const request = this.pendingApprovals.get(requestId);
    if (!request || request.status !== 'pending') {
      return false;
    }

    request.status = 'approved';
    request.approver = approver;
    request.approvedAt = new Date();
    request.reason = reason;

    this.pendingApprovals.delete(requestId);
    
    // Add to history
    const history = this.approvalHistory.get(request.hookId) || [];
    history.push(request);
    this.approvalHistory.set(request.hookId, history);

    this.emit('approval-granted', request);
    return true;
  }

  /**
   * Reject an approval request
   */
  rejectRequest(requestId: string, approver: string, reason: string): boolean {
    const request = this.pendingApprovals.get(requestId);
    if (!request || request.status !== 'pending') {
      return false;
    }

    request.status = 'rejected';
    request.approver = approver;
    request.approvedAt = new Date();
    request.reason = reason;

    this.pendingApprovals.delete(requestId);
    
    // Add to history
    const history = this.approvalHistory.get(request.hookId) || [];
    history.push(request);
    this.approvalHistory.set(request.hookId, history);

    this.emit('approval-denied', request);
    return true;
  }

  /**
   * Get pending approval requests
   */
  getPendingApprovals(): ApprovalRequest[] {
    return Array.from(this.pendingApprovals.values());
  }

  /**
   * Get approval history for a hook
   */
  getApprovalHistory(hookId: string): ApprovalRequest[] {
    return this.approvalHistory.get(hookId) || [];
  }

  /**
   * Check path constraints
   */
  private checkPathConstraints(file: string, guardrails: HookGuardrails): GuardrailViolation[] {
    const violations: GuardrailViolation[] = [];

    // Check blocked paths
    const blockedPaths = [...(this.config.blockedPathsGlobal || []), ...guardrails.blockedPaths];
    for (const pattern of blockedPaths) {
      if (minimatch(file, pattern)) {
        violations.push({
          type: 'blocked_path',
          message: `File ${file} matches blocked path pattern: ${pattern}`,
          severity: 'error'
        });
      }
    }

    // Check allowed paths
    const allowedPaths = guardrails.allowedPaths.length > 0 
      ? guardrails.allowedPaths 
      : (this.config.allowedPathsGlobal || ['**/*']);
    
    const isAllowed = allowedPaths.some(pattern => minimatch(file, pattern));
    if (!isAllowed) {
      violations.push({
        type: 'allowed_path',
        message: `File ${file} does not match any allowed path patterns`,
        severity: 'error'
      });
    }

    return violations;
  }

  /**
   * Extract proposed changes from action results
   */
  private async extractProposedChanges(result: ActionResult, context: HookContext): Promise<ProposedChange[]> {
    const changes: ProposedChange[] = [];

    if (result.type === 'generate_tests' && result.output?.generatedTests) {
      for (const testFile of result.output.generatedTests) {
        changes.push({
          file: testFile,
          action: 'create',
          diffSize: 500, // Estimated
          complexity: 2 // Low complexity for generated tests
        });
      }
    }

    if (result.type === 'update_docs' && result.output?.updatedDocs) {
      for (const docFile of result.output.updatedDocs) {
        changes.push({
          file: docFile,
          action: 'create',
          diffSize: 300, // Estimated
          complexity: 1 // Very low complexity for docs
        });
      }
    }

    if (result.type === 'fix_types' && result.output?.fixedFiles) {
      for (const file of result.output.fixedFiles) {
        changes.push({
          file,
          action: 'modify',
          diffSize: 100, // Estimated small changes
          complexity: 3 // Medium complexity for type fixes
        });
      }
    }

    return changes;
  }

  /**
   * Extract all proposed changes from action results
   */
  private async extractAllProposedChanges(results: ActionResult[], context: HookContext): Promise<ProposedChange[]> {
    const allChanges: ProposedChange[] = [];
    
    for (const result of results) {
      const changes = await this.extractProposedChanges(result, context);
      allChanges.push(...changes);
    }
    
    return allChanges;
  }

  /**
   * Calculate risk level based on proposed changes
   */
  private calculateRiskLevel(changes: ProposedChange[], violations: GuardrailViolation[], totalCost: number): RiskLevel {
    // Critical risk factors
    if (violations.some(v => v.severity === 'error')) {
      return 'critical';
    }

    if (totalCost > 5) {
      return 'critical';
    }

    // High risk factors
    const totalDiffSize = changes.reduce((sum, change) => sum + change.diffSize, 0);
    const maxComplexity = Math.max(...changes.map(c => c.complexity), 0);
    const hasModifications = changes.some(c => c.action === 'modify');
    const hasDeletions = changes.some(c => c.action === 'delete');

    if (totalDiffSize > 2000 || maxComplexity >= 4 || hasDeletions) {
      return 'high';
    }

    // Medium risk factors
    if (totalDiffSize > 500 || maxComplexity >= 3 || hasModifications || changes.length > 5) {
      return 'medium';
    }

    // Low risk
    return 'low';
  }

  /**
   * Clean up expired approval requests
   */
  cleanupExpiredRequests(maxAgeMs: number = 24 * 60 * 60 * 1000): number {
    const now = Date.now();
    let cleaned = 0;

    for (const [id, request] of this.pendingApprovals) {
      if (now - request.timestamp.getTime() > maxAgeMs) {
        request.status = 'expired';
        this.pendingApprovals.delete(id);
        
        // Add to history
        const history = this.approvalHistory.get(request.hookId) || [];
        history.push(request);
        this.approvalHistory.set(request.hookId, history);
        
        cleaned++;
        this.emit('approval-expired', request);
      }
    }

    return cleaned;
  }

  /**
   * Destroy the engine and clean up resources
   */
  destroy(): void {
    this.pendingApprovals.clear();
    this.approvalHistory.clear();
    this.removeAllListeners();
  }
}