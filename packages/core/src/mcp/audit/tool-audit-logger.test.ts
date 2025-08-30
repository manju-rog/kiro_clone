/**
 * Tool Audit Logger Tests
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ToolAuditLogger } from './tool-audit-logger.js';
import { ToolCallRequest, ToolCallResponse } from '../types.js';

// Mock fs promises
vi.mock('node:fs/promises', () => ({
  writeFile: vi.fn(),
  readFile: vi.fn(),
  mkdir: vi.fn()
}));

describe('ToolAuditLogger', () => {
  let logger: ToolAuditLogger;

  beforeEach(() => {
    logger = new ToolAuditLogger({
      logDirectory: '/test/logs',
      enableMetrics: true,
      enableReplay: true,
      retentionDays: 7
    });
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await logger.shutdown();
  });

  describe('Tool Call Logging', () => {
    it('should log tool call start and completion', async () => {
      const request: ToolCallRequest = {
        name: 'test_tool',
        arguments: { input: 'test data', password: 'secret123' }
      };

      const context = {
        sessionId: 'session123',
        userId: 'user456',
        serverId: 'test-server'
      };

      // Log start
      const auditId = await logger.logToolCallStart(request, context);
      expect(auditId).toMatch(/^audit_/);

      // Log completion
      const response: ToolCallResponse = {
        success: true,
        result: { output: 'test result' },
        metadata: {
          executionTimeMs: 150,
          serverId: 'test-server',
          toolName: 'test_tool',
          timestamp: new Date()
        }
      };

      await logger.logToolCallComplete(auditId, response);

      // Verify metrics were updated
      const metrics = logger.getMetrics();
      expect(metrics.totalCalls).toBe(1);
      expect(metrics.successfulCalls).toBe(1);
      expect(metrics.callsByTool['test_tool']).toBe(1);
    });

    it('should sanitize sensitive data', async () => {
      const request: ToolCallRequest = {
        name: 'auth_tool',
        arguments: { 
          username: 'testuser',
          password: 'secret123',
          apiKey: 'key456',
          data: { token: 'token789' }
        }
      };

      const auditId = await logger.logToolCallStart(request, {
        serverId: 'auth-server'
      });

      // Get audit entries to verify sanitization
      const entries = await logger.getAuditEntries(
        new Date(Date.now() - 1000),
        new Date(Date.now() + 1000)
      );

      const entry = entries.find(e => e.id === auditId);
      expect(entry).toBeDefined();
      expect(entry!.inputs.username).toBe('testuser');
      expect(entry!.inputs.password).toBe('[REDACTED]');
      expect(entry!.inputs.apiKey).toBe('[REDACTED]');
      expect(entry!.inputs.data.token).toBe('[REDACTED]');
    });

    it('should handle failed tool calls', async () => {
      const request: ToolCallRequest = {
        name: 'failing_tool',
        arguments: { input: 'test' }
      };

      const auditId = await logger.logToolCallStart(request, {
        serverId: 'test-server'
      });

      const response: ToolCallResponse = {
        success: false,
        error: 'Tool execution failed',
        metadata: {
          executionTimeMs: 50,
          serverId: 'test-server',
          toolName: 'failing_tool',
          timestamp: new Date()
        }
      };

      await logger.logToolCallComplete(auditId, response);

      const metrics = logger.getMetrics();
      expect(metrics.totalCalls).toBe(1);
      expect(metrics.failedCalls).toBe(1);
      expect(metrics.errorRate).toBe(1);
      expect(metrics.recentErrors).toHaveLength(1);
      expect(metrics.recentErrors[0].error).toBe('Tool execution failed');
    });
  });

  describe('Audit Queries', () => {
    beforeEach(async () => {
      // Add some test data
      const requests = [
        { name: 'tool1', arguments: { data: 'test1' } },
        { name: 'tool2', arguments: { data: 'test2' } },
        { name: 'tool1', arguments: { data: 'test3' } }
      ];

      for (let i = 0; i < requests.length; i++) {
        const auditId = await logger.logToolCallStart(requests[i], {
          serverId: 'server1',
          sessionId: `session${i}`,
          userId: 'user1'
        });

        await logger.logToolCallComplete(auditId, {
          success: i !== 1, // Make second call fail
          result: i !== 1 ? { result: `result${i}` } : undefined,
          error: i === 1 ? 'Test error' : undefined,
          metadata: {
            executionTimeMs: 100 + i * 50,
            serverId: 'server1',
            toolName: requests[i].name,
            timestamp: new Date()
          }
        });
      }
    });

    it('should filter audit entries by tool name', async () => {
      const entries = await logger.getAuditEntries(
        new Date(Date.now() - 1000),
        new Date(Date.now() + 1000),
        { toolName: 'tool1' }
      );

      expect(entries).toHaveLength(2);
      expect(entries.every(e => e.toolName === 'tool1')).toBe(true);
    });

    it('should filter audit entries by success status', async () => {
      const successEntries = await logger.getAuditEntries(
        new Date(Date.now() - 1000),
        new Date(Date.now() + 1000),
        { success: true }
      );

      const failedEntries = await logger.getAuditEntries(
        new Date(Date.now() - 1000),
        new Date(Date.now() + 1000),
        { success: false }
      );

      expect(successEntries).toHaveLength(2);
      expect(failedEntries).toHaveLength(1);
      expect(failedEntries[0].error).toBe('Test error');
    });

    it('should filter audit entries by session', async () => {
      const entries = await logger.getAuditEntries(
        new Date(Date.now() - 1000),
        new Date(Date.now() + 1000),
        { sessionId: 'session0' }
      );

      expect(entries).toHaveLength(1);
      expect(entries[0].sessionId).toBe('session0');
    });
  });

  describe('Analytics', () => {
    beforeEach(async () => {
      // Add test data for analytics
      const testCalls = [
        { tool: 'read_file', server: 'fs', success: true, time: 100 },
        { tool: 'read_file', server: 'fs', success: true, time: 150 },
        { tool: 'read_file', server: 'fs', success: false, time: 50 },
        { tool: 'git_status', server: 'git', success: true, time: 200 },
        { tool: 'git_status', server: 'git', success: true, time: 180 }
      ];

      for (const call of testCalls) {
        const auditId = await logger.logToolCallStart(
          { name: call.tool, arguments: {} },
          { serverId: call.server }
        );

        await logger.logToolCallComplete(auditId, {
          success: call.success,
          result: call.success ? { data: 'result' } : undefined,
          error: call.success ? undefined : 'Test error',
          metadata: {
            executionTimeMs: call.time,
            serverId: call.server,
            toolName: call.tool,
            timestamp: new Date()
          }
        });
      }
    });

    it('should generate tool usage analytics', async () => {
      const analytics = await logger.getToolAnalytics(
        new Date(Date.now() - 1000),
        new Date(Date.now() + 1000)
      );

      expect(analytics.toolUsage['read_file']).toBeDefined();
      expect(analytics.toolUsage['read_file'].calls).toBe(3);
      expect(analytics.toolUsage['read_file'].successRate).toBeCloseTo(2/3);
      expect(analytics.toolUsage['read_file'].avgTime).toBeCloseTo(100);

      expect(analytics.toolUsage['git_status']).toBeDefined();
      expect(analytics.toolUsage['git_status'].calls).toBe(2);
      expect(analytics.toolUsage['git_status'].successRate).toBe(1);
      expect(analytics.toolUsage['git_status'].avgTime).toBe(190);
    });

    it('should generate server usage analytics', async () => {
      const analytics = await logger.getToolAnalytics(
        new Date(Date.now() - 1000),
        new Date(Date.now() + 1000)
      );

      expect(analytics.serverUsage['fs']).toBeDefined();
      expect(analytics.serverUsage['fs'].calls).toBe(3);
      expect(analytics.serverUsage['fs'].successRate).toBeCloseTo(2/3);

      expect(analytics.serverUsage['git']).toBeDefined();
      expect(analytics.serverUsage['git'].calls).toBe(2);
      expect(analytics.serverUsage['git'].successRate).toBe(1);
    });

    it('should generate error analysis', async () => {
      const analytics = await logger.getToolAnalytics(
        new Date(Date.now() - 1000),
        new Date(Date.now() + 1000)
      );

      expect(analytics.errorAnalysis).toHaveLength(1);
      expect(analytics.errorAnalysis[0].error).toBe('Test error');
      expect(analytics.errorAnalysis[0].count).toBe(1);
      expect(analytics.errorAnalysis[0].tools).toContain('read_file');
    });
  });

  describe('Replay Functionality', () => {
    it('should support dry run replay', async () => {
      const auditId = await logger.logToolCallStart(
        { name: 'test_tool', arguments: { input: 'test' } },
        { serverId: 'test-server' }
      );

      await logger.logToolCallComplete(auditId, {
        success: true,
        result: { output: 'original result' },
        metadata: {
          executionTimeMs: 100,
          serverId: 'test-server',
          toolName: 'test_tool',
          timestamp: new Date()
        }
      });

      const replayResults = await logger.replayToolCalls([auditId], true);
      
      expect(replayResults).toHaveLength(1);
      expect(replayResults[0].auditId).toBe(auditId);
      expect(replayResults[0].replayResult).toBe('DRY_RUN');
    });

    it('should handle replay of non-existent audit entries', async () => {
      const replayResults = await logger.replayToolCalls(['nonexistent'], true);
      
      expect(replayResults).toHaveLength(1);
      expect(replayResults[0].error).toBe('Audit entry not found');
    });
  });

  describe('Metrics Tracking', () => {
    it('should track comprehensive metrics', async () => {
      // Add multiple tool calls
      for (let i = 0; i < 5; i++) {
        const auditId = await logger.logToolCallStart(
          { name: 'test_tool', arguments: {} },
          { serverId: 'test-server' }
        );

        await logger.logToolCallComplete(auditId, {
          success: i < 4, // 4 successes, 1 failure
          result: i < 4 ? { data: 'result' } : undefined,
          error: i >= 4 ? 'Error' : undefined,
          metadata: {
            executionTimeMs: 100 + i * 10,
            serverId: 'test-server',
            toolName: 'test_tool',
            timestamp: new Date()
          }
        });
      }

      const metrics = logger.getMetrics();
      expect(metrics.totalCalls).toBe(5);
      expect(metrics.successfulCalls).toBe(4);
      expect(metrics.failedCalls).toBe(1);
      expect(metrics.errorRate).toBe(0.2);
      expect(metrics.callsByTool['test_tool']).toBe(5);
      expect(metrics.callsByServer['test-server']).toBe(5);
    });
  });
});