/**
 * Tool Audit Logger
 * 
 * Provides structured logging for all tool calls with inputs, outputs,
 * performance tracking, and audit trail capabilities.
 */

import { EventEmitter } from 'node:events';
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { ToolCallRequest, ToolCallResponse } from '../types.js';

export interface ToolCallAuditEntry {
  id: string;
  timestamp: Date;
  sessionId?: string;
  userId?: string;
  serverId: string;
  toolName: string;
  inputs: Record<string, any>;
  outputs?: any;
  success: boolean;
  error?: string;
  executionTimeMs: number;
  metadata: {
    userAgent?: string;
    ipAddress?: string;
    workspaceId?: string;
    contextSize?: number;
  };
}

export interface ToolCallMetrics {
  totalCalls: number;
  successfulCalls: number;
  failedCalls: number;
  averageExecutionTime: number;
  totalExecutionTime: number;
  errorRate: number;
  callsByTool: Record<string, number>;
  callsByServer: Record<string, number>;
  recentErrors: Array<{ timestamp: Date; tool: string; error: string }>;
}

export interface AuditLoggerConfig {
  logDirectory: string;
  maxLogFileSize: number;
  maxLogFiles: number;
  enableMetrics: boolean;
  enableReplay: boolean;
  sensitiveFields: string[];
  retentionDays: number;
}

export class ToolAuditLogger extends EventEmitter {
  private config: AuditLoggerConfig;
  private currentLogFile: string;
  private logBuffer: ToolCallAuditEntry[] = [];
  private metrics: ToolCallMetrics;
  private flushInterval?: NodeJS.Timeout;

  constructor(config: Partial<AuditLoggerConfig> = {}) {
    super();
    
    this.config = {
      logDirectory: join(process.cwd(), '.kiro/logs/tool-calls'),
      maxLogFileSize: 10 * 1024 * 1024, // 10MB
      maxLogFiles: 10,
      enableMetrics: true,
      enableReplay: true,
      sensitiveFields: ['password', 'token', 'key', 'secret'],
      retentionDays: 30,
      ...config
    };

    this.currentLogFile = this.generateLogFileName();
    this.metrics = this.initializeMetrics();
    
    // Flush logs every 5 seconds
    this.flushInterval = setInterval(() => {
      this.flushLogs().catch(error => 
        console.error('Failed to flush audit logs:', error)
      );
    }, 5000);
  }

  /**
   * Log a tool call request (before execution)
   */
  async logToolCallStart(
    request: ToolCallRequest,
    context: {
      sessionId?: string;
      userId?: string;
      serverId: string;
      metadata?: Record<string, any>;
    }
  ): Promise<string> {
    const auditId = this.generateAuditId();
    const sanitizedInputs = this.sanitizeData(request.arguments);

    const entry: ToolCallAuditEntry = {
      id: auditId,
      timestamp: new Date(),
      sessionId: context.sessionId,
      userId: context.userId,
      serverId: context.serverId,
      toolName: request.name,
      inputs: sanitizedInputs,
      success: false, // Will be updated on completion
      executionTimeMs: 0,
      metadata: context.metadata || {}
    };

    this.logBuffer.push(entry);
    this.emit('tool_call_started', { auditId, entry });

    return auditId;
  }

  /**
   * Log tool call completion (success or failure)
   */
  async logToolCallComplete(
    auditId: string,
    response: ToolCallResponse
  ): Promise<void> {
    const entry = this.logBuffer.find(e => e.id === auditId);
    if (!entry) {
      console.warn(`Audit entry not found for ID: ${auditId}`);
      return;
    }

    // Update entry with results
    entry.success = response.success;
    entry.executionTimeMs = response.metadata.executionTimeMs;
    
    if (response.success) {
      entry.outputs = this.sanitizeData(response.result);
    } else {
      entry.error = response.error;
    }

    // Update metrics
    if (this.config.enableMetrics) {
      this.updateMetrics(entry);
    }

    this.emit('tool_call_completed', { auditId, entry, response });
  }

  /**
   * Get audit entries for a specific time range
   */
  async getAuditEntries(
    startDate: Date,
    endDate: Date,
    filters?: {
      toolName?: string;
      serverId?: string;
      userId?: string;
      sessionId?: string;
      success?: boolean;
    }
  ): Promise<ToolCallAuditEntry[]> {
    const entries: ToolCallAuditEntry[] = [];
    
    // Get entries from current buffer
    const bufferEntries = this.logBuffer.filter(entry => 
      entry.timestamp >= startDate && 
      entry.timestamp <= endDate &&
      this.matchesFilters(entry, filters)
    );
    entries.push(...bufferEntries);

    // Load entries from log files
    const logFiles = await this.getLogFilesInRange(startDate, endDate);
    for (const logFile of logFiles) {
      try {
        const fileEntries = await this.loadEntriesFromFile(logFile);
        const filteredEntries = fileEntries.filter(entry =>
          entry.timestamp >= startDate &&
          entry.timestamp <= endDate &&
          this.matchesFilters(entry, filters)
        );
        entries.push(...filteredEntries);
      } catch (error) {
        console.warn(`Failed to load log file ${logFile}:`, error);
      }
    }

    return entries.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  }

  /**
   * Get current metrics
   */
  getMetrics(): ToolCallMetrics {
    return { ...this.metrics };
  }

  /**
   * Get tool usage analytics
   */
  async getToolAnalytics(
    startDate: Date,
    endDate: Date
  ): Promise<{
    toolUsage: Record<string, { calls: number; successRate: number; avgTime: number }>;
    serverUsage: Record<string, { calls: number; successRate: number; avgTime: number }>;
    errorAnalysis: Array<{ error: string; count: number; tools: string[] }>;
    performanceTrends: Array<{ date: string; avgTime: number; calls: number }>;
  }> {
    const entries = await this.getAuditEntries(startDate, endDate);
    
    const toolUsage: Record<string, { calls: number; successes: number; totalTime: number }> = {};
    const serverUsage: Record<string, { calls: number; successes: number; totalTime: number }> = {};
    const errorCounts: Record<string, { count: number; tools: Set<string> }> = {};
    const dailyStats: Record<string, { totalTime: number; calls: number }> = {};

    for (const entry of entries) {
      const dateKey = entry.timestamp.toISOString().split('T')[0];
      
      // Tool usage
      if (!toolUsage[entry.toolName]) {
        toolUsage[entry.toolName] = { calls: 0, successes: 0, totalTime: 0 };
      }
      toolUsage[entry.toolName].calls++;
      toolUsage[entry.toolName].totalTime += entry.executionTimeMs;
      if (entry.success) {
        toolUsage[entry.toolName].successes++;
      }

      // Server usage
      if (!serverUsage[entry.serverId]) {
        serverUsage[entry.serverId] = { calls: 0, successes: 0, totalTime: 0 };
      }
      serverUsage[entry.serverId].calls++;
      serverUsage[entry.serverId].totalTime += entry.executionTimeMs;
      if (entry.success) {
        serverUsage[entry.serverId].successes++;
      }

      // Error analysis
      if (!entry.success && entry.error) {
        if (!errorCounts[entry.error]) {
          errorCounts[entry.error] = { count: 0, tools: new Set() };
        }
        errorCounts[entry.error].count++;
        errorCounts[entry.error].tools.add(entry.toolName);
      }

      // Daily stats
      if (!dailyStats[dateKey]) {
        dailyStats[dateKey] = { totalTime: 0, calls: 0 };
      }
      dailyStats[dateKey].totalTime += entry.executionTimeMs;
      dailyStats[dateKey].calls++;
    }

    return {
      toolUsage: Object.fromEntries(
        Object.entries(toolUsage).map(([tool, stats]) => [
          tool,
          {
            calls: stats.calls,
            successRate: stats.calls > 0 ? stats.successes / stats.calls : 0,
            avgTime: stats.calls > 0 ? stats.totalTime / stats.calls : 0
          }
        ])
      ),
      serverUsage: Object.fromEntries(
        Object.entries(serverUsage).map(([server, stats]) => [
          server,
          {
            calls: stats.calls,
            successRate: stats.calls > 0 ? stats.successes / stats.calls : 0,
            avgTime: stats.calls > 0 ? stats.totalTime / stats.calls : 0
          }
        ])
      ),
      errorAnalysis: Object.entries(errorCounts)
        .map(([error, data]) => ({
          error,
          count: data.count,
          tools: Array.from(data.tools)
        }))
        .sort((a, b) => b.count - a.count),
      performanceTrends: Object.entries(dailyStats)
        .map(([date, stats]) => ({
          date,
          avgTime: stats.calls > 0 ? stats.totalTime / stats.calls : 0,
          calls: stats.calls
        }))
        .sort((a, b) => a.date.localeCompare(b.date))
    };
  }

  /**
   * Replay tool calls for debugging
   */
  async replayToolCalls(
    auditIds: string[],
    dryRun = true
  ): Promise<Array<{ auditId: string; originalResult: any; replayResult?: any; error?: string }>> {
    if (!this.config.enableReplay) {
      throw new Error('Tool call replay is disabled');
    }

    const results = [];
    
    for (const auditId of auditIds) {
      try {
        const entry = await this.getAuditEntry(auditId);
        if (!entry) {
          results.push({ auditId, originalResult: null, error: 'Audit entry not found' });
          continue;
        }

        const replayResult = {
          auditId,
          originalResult: entry.outputs,
          replayResult: dryRun ? 'DRY_RUN' : undefined
        };

        if (!dryRun) {
          // In a real implementation, you would re-execute the tool call here
          // For now, we'll just simulate it
          replayResult.replayResult = 'REPLAY_SIMULATED';
        }

        results.push(replayResult);
      } catch (error) {
        results.push({
          auditId,
          originalResult: null,
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }

    return results;
  }

  /**
   * Clean up old log files based on retention policy
   */
  async cleanupOldLogs(): Promise<{ deletedFiles: number; freedBytes: number }> {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - this.config.retentionDays);

    // Implementation would scan log directory and delete old files
    // For now, return mock data
    return { deletedFiles: 0, freedBytes: 0 };
  }

  /**
   * Shutdown the audit logger
   */
  async shutdown(): Promise<void> {
    if (this.flushInterval) {
      clearInterval(this.flushInterval);
    }
    
    await this.flushLogs();
    this.removeAllListeners();
  }

  private async flushLogs(): Promise<void> {
    if (this.logBuffer.length === 0) return;

    try {
      await mkdir(dirname(this.currentLogFile), { recursive: true });
      
      const logData = this.logBuffer.map(entry => JSON.stringify(entry)).join('\n') + '\n';
      await writeFile(this.currentLogFile, logData, { flag: 'a' });
      
      this.logBuffer = [];
      
      // Check if we need to rotate the log file
      await this.rotateLogFileIfNeeded();
    } catch (error) {
      console.error('Failed to flush audit logs:', error);
    }
  }

  private async rotateLogFileIfNeeded(): Promise<void> {
    try {
      const stats = await import('node:fs/promises').then(fs => fs.stat(this.currentLogFile));
      if (stats.size > this.config.maxLogFileSize) {
        this.currentLogFile = this.generateLogFileName();
      }
    } catch (error) {
      // File doesn't exist yet, no need to rotate
    }
  }

  private generateLogFileName(): string {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    return join(this.config.logDirectory, `tool-calls-${timestamp}.jsonl`);
  }

  private generateAuditId(): string {
    return `audit_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  private sanitizeData(data: any): any {
    if (typeof data !== 'object' || data === null) {
      return data;
    }

    if (Array.isArray(data)) {
      return data.map(item => this.sanitizeData(item));
    }

    const sanitized: any = {};
    for (const [key, value] of Object.entries(data)) {
      if (this.config.sensitiveFields.some(field => 
        key.toLowerCase().includes(field.toLowerCase())
      )) {
        sanitized[key] = '[REDACTED]';
      } else {
        sanitized[key] = this.sanitizeData(value);
      }
    }

    return sanitized;
  }

  private initializeMetrics(): ToolCallMetrics {
    return {
      totalCalls: 0,
      successfulCalls: 0,
      failedCalls: 0,
      averageExecutionTime: 0,
      totalExecutionTime: 0,
      errorRate: 0,
      callsByTool: {},
      callsByServer: {},
      recentErrors: []
    };
  }

  private updateMetrics(entry: ToolCallAuditEntry): void {
    this.metrics.totalCalls++;
    this.metrics.totalExecutionTime += entry.executionTimeMs;
    this.metrics.averageExecutionTime = this.metrics.totalExecutionTime / this.metrics.totalCalls;

    if (entry.success) {
      this.metrics.successfulCalls++;
    } else {
      this.metrics.failedCalls++;
      this.metrics.recentErrors.push({
        timestamp: entry.timestamp,
        tool: entry.toolName,
        error: entry.error || 'Unknown error'
      });
      
      // Keep only last 100 errors
      if (this.metrics.recentErrors.length > 100) {
        this.metrics.recentErrors = this.metrics.recentErrors.slice(-100);
      }
    }

    this.metrics.errorRate = this.metrics.failedCalls / this.metrics.totalCalls;

    // Update tool and server counters
    this.metrics.callsByTool[entry.toolName] = (this.metrics.callsByTool[entry.toolName] || 0) + 1;
    this.metrics.callsByServer[entry.serverId] = (this.metrics.callsByServer[entry.serverId] || 0) + 1;
  }

  private matchesFilters(
    entry: ToolCallAuditEntry,
    filters?: {
      toolName?: string;
      serverId?: string;
      userId?: string;
      sessionId?: string;
      success?: boolean;
    }
  ): boolean {
    if (!filters) return true;

    return (
      (!filters.toolName || entry.toolName === filters.toolName) &&
      (!filters.serverId || entry.serverId === filters.serverId) &&
      (!filters.userId || entry.userId === filters.userId) &&
      (!filters.sessionId || entry.sessionId === filters.sessionId) &&
      (filters.success === undefined || entry.success === filters.success)
    );
  }

  private async getLogFilesInRange(startDate: Date, endDate: Date): Promise<string[]> {
    // Implementation would scan log directory for files in date range
    // For now, return empty array
    return [];
  }

  private async loadEntriesFromFile(filePath: string): Promise<ToolCallAuditEntry[]> {
    const content = await readFile(filePath, 'utf-8');
    const lines = content.split('\n').filter(line => line.trim());
    
    return lines.map(line => {
      const entry = JSON.parse(line);
      entry.timestamp = new Date(entry.timestamp);
      return entry;
    });
  }

  private async getAuditEntry(auditId: string): Promise<ToolCallAuditEntry | null> {
    // Check buffer first
    const bufferEntry = this.logBuffer.find(e => e.id === auditId);
    if (bufferEntry) return bufferEntry;

    // Search in log files (simplified implementation)
    return null;
  }
}