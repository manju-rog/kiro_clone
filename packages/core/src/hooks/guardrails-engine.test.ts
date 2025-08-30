/**
 * Tests for Guardrails Engine
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { GuardrailsEngine } from './guardrails-engine.js';
import { HookContext, HookGuardrails, ActionResult } from './types.js';
import { tmpdir } from 'os';
import { mkdtemp, rm } from 'fs/promises';
import path from 'path';

describe('GuardrailsEngine', () => {
  let engine: GuardrailsEngine;
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(tmpdir(), 'guardrails-test-'));
    engine = new GuardrailsEngine({
      workspacePath: tempDir,
      autoApprove: false
    });
  });

  afterEach(async () => {
    engine.destroy();
    await rm(tempDir, { recursive: true, force: true });
  });

  describe('Pre-execution Evaluation', () => {
    it('should allow execution with valid guardrails', async () => {
      const context = createTestContext(['src/test.ts']);
      const guardrails = createTestGuardrails();

      const result = await engine.evaluatePreExecution(context, guardrails);

      expect(result.allowed).toBe(true);
      expect(result.violations).toHaveLength(0);
    });

    it('should block execution with excessive time limit', async () => {
      const context = createTestContext(['src/test.ts']);
      const guardrails = createTestGuardrails({
        maxExecutionTime: 700000 // 11+ minutes
      });

      const result = await engine.evaluatePreExecution(context, guardrails);

      expect(result.allowed).toBe(false);
      expect(result.violations).toHaveLength(1);
      expect(result.violations[0].type).toBe('execution_time');
      expect(result.violations[0].severity).toBe('error');
    });

    it('should block execution with excessive cost limit', async () => {
      const context = createTestContext(['src/test.ts']);
      const guardrails = createTestGuardrails({
        costLimit: 15 // $15 exceeds $10 limit
      });

      const result = await engine.evaluatePreExecution(context, guardrails);

      expect(result.allowed).toBe(false);
      expect(result.violations).toHaveLength(1);
      expect(result.violations[0].type).toBe('cost_limit');
      expect(result.violations[0].severity).toBe('error');
    });

    it('should block execution for blocked paths', async () => {
      const context = createTestContext(['node_modules/package/index.js']);
      const guardrails = createTestGuardrails();

      const result = await engine.evaluatePreExecution(context, guardrails);

      expect(result.allowed).toBe(false);
      expect(result.violations).toHaveLength(1);
      expect(result.violations[0].type).toBe('blocked_path');
    });

    it('should block execution for non-allowed paths', async () => {
      const context = createTestContext(['src/test.ts']);
      const guardrails = createTestGuardrails({
        allowedPaths: ['docs/**'] // Only allow docs
      });

      const result = await engine.evaluatePreExecution(context, guardrails);

      expect(result.allowed).toBe(false);
      expect(result.violations).toHaveLength(1);
      expect(result.violations[0].type).toBe('allowed_path');
    });
  });

  describe('Post-execution Evaluation', () => {
    it('should not require approval for low-risk changes', async () => {
      const context = createTestContext(['src/test.ts']);
      const actionResults = [createTestActionResult('generate_tests', {
        generatedTests: ['src/test.test.ts']
      })];
      const guardrails = createTestGuardrails({ requireApproval: false });

      const result = await engine.evaluatePostExecution(context, actionResults, guardrails);

      expect(result.requiresApproval).toBe(false);
      expect(result.riskLevel).toBe('low');
      expect(result.violations).toHaveLength(0);
    });

    it('should require approval when configured', async () => {
      const context = createTestContext(['src/test.ts']);
      const actionResults = [createTestActionResult('generate_tests', {
        generatedTests: ['src/test.test.ts']
      })];
      const guardrails = createTestGuardrails({ requireApproval: true });

      const result = await engine.evaluatePostExecution(context, actionResults, guardrails);

      expect(result.requiresApproval).toBe(true);
    });

    it('should detect diff size violations', async () => {
      const context = createTestContext(['src/test.ts']);
      const actionResults = [
        createTestActionResult('generate_tests', {
          generatedTests: ['test1.ts', 'test2.ts', 'test3.ts'] // 3 * 500 = 1500 diff size
        })
      ];
      const guardrails = createTestGuardrails({ maxDiffSize: 1000 });

      const result = await engine.evaluatePostExecution(context, actionResults, guardrails);

      expect(result.violations).toHaveLength(1);
      expect(result.violations[0].type).toBe('diff_size');
      expect(result.violations[0].severity).toBe('warning');
    });

    it('should calculate high risk level for large changes', async () => {
      const context = createTestContext(['src/test.ts']);
      const actionResults = [
        createTestActionResult('fix_types', {
          fixedFiles: Array(10).fill('file.ts') // Many files = high complexity
        })
      ];
      const guardrails = createTestGuardrails();

      const result = await engine.evaluatePostExecution(context, actionResults, guardrails);

      expect(result.riskLevel).toBe('medium'); // Many changes = medium risk
      expect(result.requiresApproval).toBe(true); // High risk requires approval
    });
  });

  describe('Approval Workflow', () => {
    it('should create approval request', async () => {
      const context = createTestContext(['src/test.ts']);
      const actionResults = [createTestActionResult('generate_tests', {
        generatedTests: ['src/test.test.ts']
      })];
      const guardrails = createTestGuardrails();

      const request = await engine.createApprovalRequest(context, actionResults, guardrails, 'medium');

      expect(request.id).toBeDefined();
      expect(request.hookId).toBe(context.hookId);
      expect(request.status).toBe('pending');
      expect(request.riskLevel).toBe('medium');
      expect(request.proposedChanges).toHaveLength(1);
    });

    it('should approve request', async () => {
      const context = createTestContext(['src/test.ts']);
      const actionResults = [createTestActionResult('generate_tests', {
        generatedTests: ['src/test.test.ts']
      })];
      const guardrails = createTestGuardrails();

      const request = await engine.createApprovalRequest(context, actionResults, guardrails, 'medium');
      const approved = engine.approveRequest(request.id, 'test-user', 'Looks good');

      expect(approved).toBe(true);
      expect(engine.getPendingApprovals()).toHaveLength(0);
      expect(engine.getApprovalHistory(context.hookId)).toHaveLength(1);
    });

    it('should reject request', async () => {
      const context = createTestContext(['src/test.ts']);
      const actionResults = [createTestActionResult('generate_tests', {
        generatedTests: ['src/test.test.ts']
      })];
      const guardrails = createTestGuardrails();

      const request = await engine.createApprovalRequest(context, actionResults, guardrails, 'medium');
      const rejected = engine.rejectRequest(request.id, 'test-user', 'Too risky');

      expect(rejected).toBe(true);
      expect(engine.getPendingApprovals()).toHaveLength(0);
      expect(engine.getApprovalHistory(context.hookId)).toHaveLength(1);
      expect(engine.getApprovalHistory(context.hookId)[0].status).toBe('rejected');
    });

    it('should auto-approve low-risk changes when configured', async () => {
      const autoEngine = new GuardrailsEngine({
        workspacePath: tempDir,
        autoApprove: true
      });

      const context = createTestContext(['src/test.ts']);
      const actionResults = [createTestActionResult('generate_tests', {
        generatedTests: ['src/test.test.ts']
      })];
      const guardrails = createTestGuardrails();

      const approvalSpy = vi.fn();
      autoEngine.on('approval-granted', approvalSpy);

      await autoEngine.createApprovalRequest(context, actionResults, guardrails, 'low');

      // Wait for auto-approval
      await new Promise(resolve => setTimeout(resolve, 1100));

      expect(approvalSpy).toHaveBeenCalled();
      expect(autoEngine.getPendingApprovals()).toHaveLength(0);

      autoEngine.destroy();
    });
  });

  describe('Cleanup and Maintenance', () => {
    it('should clean up expired requests', async () => {
      const context = createTestContext(['src/test.ts']);
      const actionResults = [createTestActionResult('generate_tests', {
        generatedTests: ['src/test.test.ts']
      })];
      const guardrails = createTestGuardrails();

      // Create a request
      const request = await engine.createApprovalRequest(context, actionResults, guardrails, 'medium');
      
      // Manually set old timestamp
      request.timestamp = new Date(Date.now() - 25 * 60 * 60 * 1000); // 25 hours ago

      const cleaned = engine.cleanupExpiredRequests(24 * 60 * 60 * 1000); // 24 hour limit

      expect(cleaned).toBe(1);
      expect(engine.getPendingApprovals()).toHaveLength(0);
      expect(engine.getApprovalHistory(context.hookId)).toHaveLength(1);
      expect(engine.getApprovalHistory(context.hookId)[0].status).toBe('expired');
    });
  });
});

// Helper functions
function createTestContext(files: string[]): HookContext {
  return {
    hookId: 'test-hook',
    triggerId: 'test-trigger',
    event: {
      type: 'file_change',
      data: { changeType: 'modified' },
      files,
      timestamp: new Date()
    },
    workspace: '/test/workspace',
    timestamp: new Date(),
    metadata: {}
  };
}

function createTestGuardrails(overrides: Partial<HookGuardrails> = {}): HookGuardrails {
  return {
    maxDiffSize: 2000,
    requireApproval: false,
    allowedPaths: ['**/*'],
    blockedPaths: [],
    maxExecutionTime: 300000,
    ...overrides
  };
}

function createTestActionResult(type: any, output: any): ActionResult {
  return {
    actionId: 'test-action',
    type,
    success: true,
    output,
    duration: 1000,
    costs: {
      inputTokens: 100,
      outputTokens: 200,
      costUSD: 0.01
    }
  };
}