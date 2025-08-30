/**
 * Performance Tracker
 * 
 * Tracks tool call performance metrics and provides optimization recommendations.
 */

import { EventEmitter } from 'node:events';
import { ToolCallAuditEntry } from './tool-audit-logger.js';

export interface PerformanceMetrics {
  toolName: string;
  serverId: string;
  callCount: number;
  averageExecutionTime: number;
  minExecutionTime: number;
  maxExecutionTime: number;
  p50ExecutionTime: number;
  p95ExecutionTime: number;
  p99ExecutionTime: number;
  successRate: number;
  errorRate: number;
  throughput: number; // calls per minute
  lastUpdated: Date;
}

export interface PerformanceAlert {
  type: 'slow_execution' | 'high_error_rate' | 'low_throughput' | 'timeout_spike';
  severity: 'low' | 'medium' | 'high' | 'critical';
  toolName: string;
  serverId: string;
  message: string;
  threshold: number;
  currentValue: number;
  timestamp: Date;
  recommendations: string[];
}

export interface OptimizationRecommendation {
  toolName: string;
  serverId: string;
  type: 'caching' | 'batching' | 'timeout_adjustment' | 'resource_allocation' | 'retry_strategy';
  priority: 'low' | 'medium' | 'high';
  description: string;
  expectedImprovement: string;
  implementation: string;
}

export interface PerformanceThresholds {
  slowExecutionMs: number;
  highErrorRatePercent: number;
  lowThroughputCallsPerMin: number;
  timeoutSpikeMultiplier: number;
}

export class PerformanceTracker extends EventEmitter {
  private metrics = new Map<string, PerformanceMetrics>();
  private executionTimes = new Map<string, number[]>();
  private alerts: PerformanceAlert[] = [];
  private thresholds: PerformanceThresholds;
  private analysisInterval?: NodeJS.Timeout;

  constructor(thresholds: Partial<PerformanceThresholds> = {}) {
    super();
    
    this.thresholds = {
      slowExecutionMs: 5000, // 5 seconds
      highErrorRatePercent: 10, // 10%
      lowThroughputCallsPerMin: 1, // 1 call per minute
      timeoutSpikeMultiplier: 3, // 3x normal execution time
      ...thresholds
    };

    // Run performance analysis every minute
    this.analysisInterval = setInterval(() => {
      this.analyzePerformance();
    }, 60000);
  }

  /**
   * Record a tool call for performance tracking
   */
  recordToolCall(entry: ToolCallAuditEntry): void {
    const key = `${entry.serverId}:${entry.toolName}`;
    
    // Update execution times array
    if (!this.executionTimes.has(key)) {
      this.executionTimes.set(key, []);
    }
    const times = this.executionTimes.get(key)!;
    times.push(entry.executionTimeMs);
    
    // Keep only last 1000 execution times for percentile calculations
    if (times.length > 1000) {
      times.splice(0, times.length - 1000);
    }

    // Update or create metrics
    const existing = this.metrics.get(key);
    if (existing) {
      this.updateMetrics(existing, entry);
    } else {
      this.createMetrics(key, entry);
    }

    // Check for immediate alerts
    this.checkForAlerts(key);
  }

  /**
   * Get performance metrics for a specific tool
   */
  getToolMetrics(serverId: string, toolName: string): PerformanceMetrics | undefined {
    const key = `${serverId}:${toolName}`;
    return this.metrics.get(key);
  }

  /**
   * Get all performance metrics
   */
  getAllMetrics(): PerformanceMetrics[] {
    return Array.from(this.metrics.values());
  }

  /**
   * Get performance metrics by server
   */
  getMetricsByServer(serverId: string): PerformanceMetrics[] {
    return Array.from(this.metrics.values()).filter(m => m.serverId === serverId);
  }

  /**
   * Get current performance alerts
   */
  getAlerts(severity?: PerformanceAlert['severity']): PerformanceAlert[] {
    if (severity) {
      return this.alerts.filter(alert => alert.severity === severity);
    }
    return [...this.alerts];
  }

  /**
   * Clear alerts for a specific tool
   */
  clearAlerts(serverId: string, toolName: string): void {
    this.alerts = this.alerts.filter(
      alert => !(alert.serverId === serverId && alert.toolName === toolName)
    );
  }

  /**
   * Get optimization recommendations
   */
  getOptimizationRecommendations(): OptimizationRecommendation[] {
    const recommendations: OptimizationRecommendation[] = [];

    for (const metrics of this.metrics.values()) {
      // Slow execution recommendations
      if (metrics.averageExecutionTime > this.thresholds.slowExecutionMs) {
        recommendations.push({
          toolName: metrics.toolName,
          serverId: metrics.serverId,
          type: 'caching',
          priority: 'high',
          description: `Tool ${metrics.toolName} has slow average execution time (${metrics.averageExecutionTime}ms)`,
          expectedImprovement: 'Reduce execution time by 30-70%',
          implementation: 'Implement result caching for frequently called operations'
        });

        if (metrics.p99ExecutionTime > metrics.averageExecutionTime * 2) {
          recommendations.push({
            toolName: metrics.toolName,
            serverId: metrics.serverId,
            type: 'timeout_adjustment',
            priority: 'medium',
            description: `Tool ${metrics.toolName} has high P99 execution time variance`,
            expectedImprovement: 'Reduce timeout-related failures',
            implementation: 'Adjust timeout settings and implement progressive timeouts'
          });
        }
      }

      // High error rate recommendations
      if (metrics.errorRate > this.thresholds.highErrorRatePercent / 100) {
        recommendations.push({
          toolName: metrics.toolName,
          serverId: metrics.serverId,
          type: 'retry_strategy',
          priority: 'high',
          description: `Tool ${metrics.toolName} has high error rate (${(metrics.errorRate * 100).toFixed(1)}%)`,
          expectedImprovement: 'Reduce error rate by 50-80%',
          implementation: 'Implement exponential backoff retry strategy with circuit breaker'
        });
      }

      // Low throughput recommendations
      if (metrics.throughput < this.thresholds.lowThroughputCallsPerMin) {
        recommendations.push({
          toolName: metrics.toolName,
          serverId: metrics.serverId,
          type: 'batching',
          priority: 'medium',
          description: `Tool ${metrics.toolName} has low throughput (${metrics.throughput} calls/min)`,
          expectedImprovement: 'Increase throughput by 200-500%',
          implementation: 'Implement request batching and connection pooling'
        });
      }

      // Resource allocation recommendations
      if (metrics.callCount > 1000 && metrics.averageExecutionTime > 1000) {
        recommendations.push({
          toolName: metrics.toolName,
          serverId: metrics.serverId,
          type: 'resource_allocation',
          priority: 'medium',
          description: `Tool ${metrics.toolName} is heavily used with moderate execution times`,
          expectedImprovement: 'Improve overall system performance',
          implementation: 'Consider dedicated resource allocation or load balancing'
        });
      }
    }

    return recommendations.sort((a, b) => {
      const priorityOrder = { high: 3, medium: 2, low: 1 };
      return priorityOrder[b.priority] - priorityOrder[a.priority];
    });
  }

  /**
   * Get performance summary
   */
  getPerformanceSummary(): {
    totalTools: number;
    totalCalls: number;
    averageExecutionTime: number;
    overallSuccessRate: number;
    activeAlerts: number;
    topSlowTools: Array<{ tool: string; server: string; avgTime: number }>;
    topErrorTools: Array<{ tool: string; server: string; errorRate: number }>;
  } {
    const allMetrics = Array.from(this.metrics.values());
    
    const totalCalls = allMetrics.reduce((sum, m) => sum + m.callCount, 0);
    const totalExecutionTime = allMetrics.reduce((sum, m) => sum + (m.averageExecutionTime * m.callCount), 0);
    const totalSuccessfulCalls = allMetrics.reduce((sum, m) => sum + (m.callCount * m.successRate), 0);

    const topSlowTools = allMetrics
      .sort((a, b) => b.averageExecutionTime - a.averageExecutionTime)
      .slice(0, 5)
      .map(m => ({
        tool: m.toolName,
        server: m.serverId,
        avgTime: m.averageExecutionTime
      }));

    const topErrorTools = allMetrics
      .sort((a, b) => b.errorRate - a.errorRate)
      .slice(0, 5)
      .map(m => ({
        tool: m.toolName,
        server: m.serverId,
        errorRate: m.errorRate
      }));

    return {
      totalTools: allMetrics.length,
      totalCalls,
      averageExecutionTime: totalCalls > 0 ? totalExecutionTime / totalCalls : 0,
      overallSuccessRate: totalCalls > 0 ? totalSuccessfulCalls / totalCalls : 0,
      activeAlerts: this.alerts.length,
      topSlowTools,
      topErrorTools
    };
  }

  /**
   * Shutdown the performance tracker
   */
  shutdown(): void {
    if (this.analysisInterval) {
      clearInterval(this.analysisInterval);
    }
    this.removeAllListeners();
  }

  private createMetrics(key: string, entry: ToolCallAuditEntry): void {
    const metrics: PerformanceMetrics = {
      toolName: entry.toolName,
      serverId: entry.serverId,
      callCount: 1,
      averageExecutionTime: entry.executionTimeMs,
      minExecutionTime: entry.executionTimeMs,
      maxExecutionTime: entry.executionTimeMs,
      p50ExecutionTime: entry.executionTimeMs,
      p95ExecutionTime: entry.executionTimeMs,
      p99ExecutionTime: entry.executionTimeMs,
      successRate: entry.success ? 1 : 0,
      errorRate: entry.success ? 0 : 1,
      throughput: 0, // Will be calculated in analysis
      lastUpdated: new Date()
    };

    this.metrics.set(key, metrics);
  }

  private updateMetrics(metrics: PerformanceMetrics, entry: ToolCallAuditEntry): void {
    const oldCount = metrics.callCount;
    const newCount = oldCount + 1;

    // Update basic metrics
    metrics.callCount = newCount;
    metrics.averageExecutionTime = 
      (metrics.averageExecutionTime * oldCount + entry.executionTimeMs) / newCount;
    metrics.minExecutionTime = Math.min(metrics.minExecutionTime, entry.executionTimeMs);
    metrics.maxExecutionTime = Math.max(metrics.maxExecutionTime, entry.executionTimeMs);

    // Update success/error rates
    const oldSuccessCount = oldCount * metrics.successRate;
    const newSuccessCount = oldSuccessCount + (entry.success ? 1 : 0);
    metrics.successRate = newSuccessCount / newCount;
    metrics.errorRate = 1 - metrics.successRate;

    // Update percentiles
    const key = `${entry.serverId}:${entry.toolName}`;
    const times = this.executionTimes.get(key) || [];
    if (times.length > 0) {
      const sortedTimes = [...times].sort((a, b) => a - b);
      metrics.p50ExecutionTime = this.calculatePercentile(sortedTimes, 50);
      metrics.p95ExecutionTime = this.calculatePercentile(sortedTimes, 95);
      metrics.p99ExecutionTime = this.calculatePercentile(sortedTimes, 99);
    }

    metrics.lastUpdated = new Date();
  }

  private calculatePercentile(sortedArray: number[], percentile: number): number {
    const index = Math.ceil((percentile / 100) * sortedArray.length) - 1;
    return sortedArray[Math.max(0, index)];
  }

  private checkForAlerts(key: string): void {
    const metrics = this.metrics.get(key);
    if (!metrics) return;

    const existingAlerts = this.alerts.filter(
      alert => alert.serverId === metrics.serverId && alert.toolName === metrics.toolName
    );

    // Check for slow execution
    if (metrics.averageExecutionTime > this.thresholds.slowExecutionMs) {
      if (!existingAlerts.some(a => a.type === 'slow_execution')) {
        this.addAlert({
          type: 'slow_execution',
          severity: metrics.averageExecutionTime > this.thresholds.slowExecutionMs * 2 ? 'high' : 'medium',
          toolName: metrics.toolName,
          serverId: metrics.serverId,
          message: `Tool execution time is above threshold`,
          threshold: this.thresholds.slowExecutionMs,
          currentValue: metrics.averageExecutionTime,
          timestamp: new Date(),
          recommendations: [
            'Consider implementing caching',
            'Optimize tool implementation',
            'Check for resource constraints'
          ]
        });
      }
    }

    // Check for high error rate
    if (metrics.errorRate > this.thresholds.highErrorRatePercent / 100) {
      if (!existingAlerts.some(a => a.type === 'high_error_rate')) {
        this.addAlert({
          type: 'high_error_rate',
          severity: metrics.errorRate > 0.25 ? 'critical' : 'high',
          toolName: metrics.toolName,
          serverId: metrics.serverId,
          message: `Tool error rate is above threshold`,
          threshold: this.thresholds.highErrorRatePercent,
          currentValue: metrics.errorRate * 100,
          timestamp: new Date(),
          recommendations: [
            'Implement retry logic',
            'Add input validation',
            'Check server connectivity'
          ]
        });
      }
    }

    // Check for timeout spikes
    if (metrics.p99ExecutionTime > metrics.averageExecutionTime * this.thresholds.timeoutSpikeMultiplier) {
      if (!existingAlerts.some(a => a.type === 'timeout_spike')) {
        this.addAlert({
          type: 'timeout_spike',
          severity: 'medium',
          toolName: metrics.toolName,
          serverId: metrics.serverId,
          message: `Tool has execution time spikes`,
          threshold: metrics.averageExecutionTime * this.thresholds.timeoutSpikeMultiplier,
          currentValue: metrics.p99ExecutionTime,
          timestamp: new Date(),
          recommendations: [
            'Adjust timeout settings',
            'Implement progressive timeouts',
            'Monitor resource usage'
          ]
        });
      }
    }
  }

  private addAlert(alert: PerformanceAlert): void {
    this.alerts.push(alert);
    
    // Keep only last 100 alerts
    if (this.alerts.length > 100) {
      this.alerts = this.alerts.slice(-100);
    }

    this.emit('performance_alert', alert);
  }

  private analyzePerformance(): void {
    // Calculate throughput for all tools
    const now = new Date();
    const oneMinuteAgo = new Date(now.getTime() - 60000);

    for (const metrics of this.metrics.values()) {
      // This is a simplified throughput calculation
      // In a real implementation, you'd track calls over time windows
      const timeSinceLastUpdate = now.getTime() - metrics.lastUpdated.getTime();
      const minutesSinceUpdate = timeSinceLastUpdate / 60000;
      
      if (minutesSinceUpdate > 0) {
        metrics.throughput = metrics.callCount / minutesSinceUpdate;
      }

      // Check for low throughput
      if (metrics.throughput < this.thresholds.lowThroughputCallsPerMin) {
        const key = `${metrics.serverId}:${metrics.toolName}`;
        const existingAlerts = this.alerts.filter(
          alert => alert.serverId === metrics.serverId && 
                  alert.toolName === metrics.toolName &&
                  alert.type === 'low_throughput'
        );

        if (existingAlerts.length === 0) {
          this.addAlert({
            type: 'low_throughput',
            severity: 'low',
            toolName: metrics.toolName,
            serverId: metrics.serverId,
            message: `Tool throughput is below threshold`,
            threshold: this.thresholds.lowThroughputCallsPerMin,
            currentValue: metrics.throughput,
            timestamp: new Date(),
            recommendations: [
              'Consider request batching',
              'Implement connection pooling',
              'Check for bottlenecks'
            ]
          });
        }
      }
    }

    this.emit('performance_analysis_complete', {
      timestamp: now,
      metricsCount: this.metrics.size,
      alertsCount: this.alerts.length
    });
  }
}