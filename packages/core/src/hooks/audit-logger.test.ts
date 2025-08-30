/**
 * Tests for Audit Logger
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AuditLogger } from './audit-logger.js';
import { HookContext, HookResult, ActionResult, TriggerEvaluation } from './types.js';
import { ApprovalRequest } from './guardrails-engine.js';
import { tmpdir } from 'os';
import { mkdtemp, rm, readFile } from 'fs/promises';
import path from 'path';

describe('AuditLogger', () => {
  let logger: AuditLogger;
  let tempDir: string;
  let logPath: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(tmpdir(), 'audit-test-'));
    logPath = path.join(tempDir, 'audit.log');
    logger = new AuditLogger({
      logPath,
      logLevel: 'debug',
      enableConsoleOutput: false
    });
  });

  afterEach(async () => {
    await logger.destroy();
    await rm(tempDir, { recursive: true, force: true });
  });

  describe('Hook Event Logging', () => {
    it('should log hook triggered events', () => {
      const context = createTestContext();
      const evaluation = createTestEvaluation();

      logger.logHookTriggered(context, evaluation);

      const entries = logger.getRecentEntries();
      expect(entries).toHaveLength(1);
      expect(entries[0].event).toBe('hook_triggered');
      expect(entries[0].hookId).toBe(context.hookId);
      expect(entries[0].level).toBe('info');
      expect(entries[0].data.triggered).toBe(evaluation.triggered);
    });

    it('should log hook execution results', () => {
      const context = createTestContext();
      const result = createTestHookResult(true);

      logger.logHookExecuted(context, result);

      const entries = logger.getRecentEntries();
      expect(entries).toHaveLength(1);
      expect(entries[0].event).toBe('hook_executed');
      expect(entries[0].level).toBe('info');
      expect(entries[0].success).toBe(true);
      expect(entries[0].duration).toBe(result.duration);
    });

    it('should log failed hook executions as errors', () => {
      const context = createTestContext();
      const result = createTestHookResult(false);

      logger.logHookExecuted(context, result);

      const entries = logger.getRecentEntries();
      expect(entries).toHaveLength(1);
      expect(entries[0].level).toBe('error');
      expect(entries[0].success).toBe(false);
      expect(entries[0].error).toContain('Test error');
    });
  });

  describe('Action Event Logging', () => {
    it('should log action start events', () => {
      const context = createTestContext();

      logger.logActionStarted(context, 'action-123', 'generate_tests');

      const entries = logger.getRecentEntries();
      expect(entries).toHaveLength(1);
      expect(entries[0].event).toBe('action_started');
      expect(entries[0].level).toBe('debug');
      expect(entries[0].data.actionId).toBe('action-123');
      expect(entries[0].data.actionType).toBe('generate_tests');
    });

    it('should log successful action completion', () => {
      const context = createTestContext();
      const result = createTestActionResult(true);

      logger.logActionCompleted(context, result);

      const entries = logger.getRecentEntries();
      expect(entries).toHaveLength(1);
      expect(entries[0].event).toBe('action_completed');
      expect(entries[0].level).toBe('info');
      expect(entries[0].success).toBe(true);
    });

    it('should log failed action completion', () => {
      const context = createTestContext();
      const result = createTestActionResult(false);

      logger.logActionCompleted(context, result);

      const entries = logger.getRecentEntries();
      expect(entries).toHaveLength(1);
      expect(entries[0].event).toBe('action_failed');
      expect(entries[0].level).toBe('warn');
      expect(entries[0].success).toBe(false);
    });
  });

  describe('Approval Event Logging', () => {
    it('should log approval requests', () => {
      const request = createTestApprovalRequest();

      logger.logApprovalRequested(request);

      const entries = logger.getRecentEntries();
      expect(entries).toHaveLength(1);
      expect(entries[0].event).toBe('approval_requested');
      expect(entries[0].data.approvalId).toBe(request.id);
      expect(entries[0].data.riskLevel).toBe(request.riskLevel);
    });

    it('should log approval grants', () => {
      const request = createTestApprovalRequest();
      request.approver = 'test-user';
      request.reason = 'Looks good';
      request.approvedAt = new Date();

      logger.logApprovalDecision(request, true);

      const entries = logger.getRecentEntries();
      expect(entries).toHaveLength(1);
      expect(entries[0].event).toBe('approval_granted');
      expect(entries[0].data.approver).toBe('test-user');
      expect(entries[0].data.reason).toBe('Looks good');
    });

    it('should log approval denials', () => {
      const request = createTestApprovalRequest();
      request.approver = 'test-user';
      request.reason = 'Too risky';
      request.approvedAt = new Date();

      logger.logApprovalDecision(request, false);

      const entries = logger.getRecentEntries();
      expect(entries).toHaveLength(1);
      expect(entries[0].event).toBe('approval_denied');
      expect(entries[0].data.reason).toBe('Too risky');
    });
  });

  describe('Error and Violation Logging', () => {
    it('should log guardrail violations', () => {
      const context = createTestContext();
      const violation = {
        type: 'diff_size',
        message: 'Diff too large',
        severity: 'warning',
        value: 5000,
        limit: 2000
      };

      logger.logGuardrailViolation(context, violation);

      const entries = logger.getRecentEntries();
      expect(entries).toHaveLength(1);
      expect(entries[0].event).toBe('guardrail_violation');
      expect(entries[0].level).toBe('warn');
      expect(entries[0].data.violationType).toBe('diff_size');
    });

    it('should log system errors', () => {
      const error = new Error('System failure');
      const context = createTestContext();

      logger.logSystemError(error, context);

      const entries = logger.getRecentEntries();
      expect(entries).toHaveLength(1);
      expect(entries[0].event).toBe('system_error');
      expect(entries[0].level).toBe('error');
      expect(entries[0].data.errorMessage).toBe('System failure');
      expect(entries[0].success).toBe(false);
    });
  });

  describe('Log Management', () => {
    it('should flush logs to file', async () => {
      const context = createTestContext();
      logger.logHookTriggered(context, createTestEvaluation());

      await logger.flush();

      const logContent = await readFile(logPath, 'utf-8');
      const logLines = logContent.trim().split('\n');
      expect(logLines).toHaveLength(1);

      const logEntry = JSON.parse(logLines[0]);
      expect(logEntry.event).toBe('hook_triggered');
      expect(logEntry.hookId).toBe(context.hookId);
    });

    it('should sanitize large output data', () => {
      const context = createTestContext();
      const result = createTestActionResult(true);
      result.output = {
        largeString: 'x'.repeat(2000),
        largeArray: Array(20).fill('item')
      };

      logger.logActionCompleted(context, result);

      const entries = logger.getRecentEntries();
      const sanitizedOutput = entries[0].data.output;
      expect(sanitizedOutput.largeString).toContain('... (truncated)');
      expect(sanitizedOutput.largeArray).toHaveLength(11); // 10 items + truncation message
    });

    it('should provide audit statistics', () => {
      const context = createTestContext();
      
      // Log various events
      logger.logHookTriggered(context, createTestEvaluation());
      logger.logHookExecuted(context, createTestHookResult(true));
      logger.logHookExecuted(context, createTestHookResult(false));
      logger.logApprovalRequested(createTestApprovalRequest());

      const stats = logger.getStatistics();
      expect(stats.totalEntries).toBe(4);
      expect(stats.successfulHooks).toBe(1);
      expect(stats.failedHooks).toBe(1);
      expect(stats.approvalRequests).toBe(1);
    });

    it('should emit audit entry events', () => {
      const entrySpy = vi.fn();
      logger.on('audit-entry', entrySpy);

      const context = createTestContext();
      logger.logHookTriggered(context, createTestEvaluation());

      expect(entrySpy).toHaveBeenCalledOnce();
      expect(entrySpy).toHaveBeenCalledWith(expect.objectContaining({
        event: 'hook_triggered',
        hookId: context.hookId
      }));
    });

    it('should handle console output when enabled', () => {
      const consoleLogger = new AuditLogger({
        logPath,
        logLevel: 'info',
        enableConsoleOutput: true
      });

      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      const context = createTestContext();
      consoleLogger.logHookTriggered(context, createTestEvaluation());

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('INFO')
      );

      consoleSpy.mockRestore();
      consoleLogger.destroy();
    });
  });
});

// Helper functions
function createTestContext(): HookContext {
  return {
    hookId: 'test-hook',
    triggerId: 'test-trigger',
    event: {
      type: 'file_change',
      data: { changeType: 'modified' },
      files: ['src/test.ts'],
      timestamp: new Date()
    },
    workspace: '/test/workspace',
    timestamp: new Date(),
    metadata: {}
  };
}

function createTestEvaluation(): TriggerEvaluation {
  return {
    triggered: true,
    debounced: false,
    rateLimited: false,
    conditions: [{
      condition: {
        type: 'file_pattern',
        pattern: '**/*.ts'
      },
      matched: true,
      reason: 'File matches pattern'
    }]
  };
}

function createTestHookResult(success: boolean): HookResult {
  return {
    hookId: 'test-hook',
    triggerId: 'test-trigger',
    success,
    actions: [],
    duration: 1500,
    costs: {
      inputTokens: 100,
      outputTokens: 200,
      costUSD: 0.05
    },
    errors: success ? [] : ['Test error'],
    metadata: {}
  };
}

function createTestActionResult(success: boolean): ActionResult {
  return {
    actionId: 'action-123',
    type: 'generate_tests',
    success,
    output: { generatedTests: ['test.spec.ts'] },
    duration: 800,
    costs: {
      inputTokens: 50,
      outputTokens: 100,
      costUSD: 0.02
    },
    error: success ? undefined : 'Action failed'
  };
}

function createTestApprovalRequest(): ApprovalRequest {
  return {
    id: 'approval-123',
    hookId: 'test-hook',
    context: createTestContext(),
    proposedChanges: [{
      file: 'src/test.ts',
      action: 'create',
      diffSize: 500,
      complexity: 2
    }],
    guardrails: {
      maxDiffSize: 2000,
      requireApproval: false,
      allowedPaths: ['**/*'],
      blockedPaths: [],
      maxExecutionTime: 300000
    },
    riskLevel: 'medium',
    timestamp: new Date(),
    status: 'pending'
  };
}