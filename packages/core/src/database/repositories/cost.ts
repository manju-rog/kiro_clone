// Cost tracking repository
import { BaseRepository } from './base.js';
import type { CostBreakdown, Result } from '../../types/index.js';

interface CostTrackingDbRow {
  id: string;
  session_id: string;
  task_id: string | null;
  provider: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  timestamp: number;
  task_type: string | null;
}

export interface CostTrackingEntry {
  id: string;
  sessionId: string;
  taskId?: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUSD: number;
  timestamp: Date;
  taskType?: string;
}

export interface CreateCostData {
  id: string;
  sessionId: string;
  taskId?: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUSD: number;
  taskType?: string;
}

export class CostRepository extends BaseRepository<CostTrackingEntry, CreateCostData, never> {
  protected tableName = 'cost_tracking';

  protected mapFromDb(row: CostTrackingDbRow): CostTrackingEntry {
    return {
      id: row.id,
      sessionId: row.session_id,
      taskId: row.task_id || undefined,
      provider: row.provider,
      model: row.model,
      inputTokens: row.input_tokens,
      outputTokens: row.output_tokens,
      costUSD: row.cost_usd,
      timestamp: new Date(row.timestamp),
      taskType: row.task_type || undefined
    };
  }

  protected mapToDb(entity: CreateCostData): Record<string, any> {
    return {
      id: entity.id,
      session_id: entity.sessionId,
      task_id: entity.taskId || null,
      provider: entity.provider,
      model: entity.model,
      input_tokens: entity.inputTokens,
      output_tokens: entity.outputTokens,
      cost_usd: entity.costUSD,
      timestamp: Date.now(),
      task_type: entity.taskType || null
    };
  }

  // Cost entries are immutable
  async update(): Promise<never> {
    throw new Error('Cost tracking entries cannot be updated');
  }  
/**
   * Get cost summary for a session
   */
  async getCostSummaryForSession(sessionId: string): Promise<Result<{
    totalCost: number;
    totalTokens: number;
    byProvider: Array<{ provider: string; cost: number; tokens: number }>;
    byModel: Array<{ model: string; cost: number; tokens: number }>;
    byTaskType: Array<{ taskType: string; cost: number; tokens: number }>;
  }>> {
    const entries = await this.executeQuery(
      'SELECT * FROM cost_tracking WHERE session_id = ?',
      [sessionId],
      this.mapFromDb
    );

    if (!entries.success) return entries;

    const summary = {
      totalCost: 0,
      totalTokens: 0,
      byProvider: new Map<string, { cost: number; tokens: number }>(),
      byModel: new Map<string, { cost: number; tokens: number }>(),
      byTaskType: new Map<string, { cost: number; tokens: number }>()
    };

    for (const entry of entries.data) {
      const tokens = entry.inputTokens + entry.outputTokens;
      summary.totalCost += entry.costUSD;
      summary.totalTokens += tokens;

      // By provider
      const providerStats = summary.byProvider.get(entry.provider) || { cost: 0, tokens: 0 };
      providerStats.cost += entry.costUSD;
      providerStats.tokens += tokens;
      summary.byProvider.set(entry.provider, providerStats);

      // By model
      const modelStats = summary.byModel.get(entry.model) || { cost: 0, tokens: 0 };
      modelStats.cost += entry.costUSD;
      modelStats.tokens += tokens;
      summary.byModel.set(entry.model, modelStats);

      // By task type
      if (entry.taskType) {
        const taskTypeStats = summary.byTaskType.get(entry.taskType) || { cost: 0, tokens: 0 };
        taskTypeStats.cost += entry.costUSD;
        taskTypeStats.tokens += tokens;
        summary.byTaskType.set(entry.taskType, taskTypeStats);
      }
    }

    return {
      success: true,
      data: {
        totalCost: summary.totalCost,
        totalTokens: summary.totalTokens,
        byProvider: Array.from(summary.byProvider.entries()).map(([provider, stats]) => ({
          provider,
          ...stats
        })),
        byModel: Array.from(summary.byModel.entries()).map(([model, stats]) => ({
          model,
          ...stats
        })),
        byTaskType: Array.from(summary.byTaskType.entries()).map(([taskType, stats]) => ({
          taskType,
          ...stats
        }))
      }
    };
  }

  /**
   * Get cost summary for a time period
   */
  async getCostSummaryForPeriod(startTime: Date, endTime: Date): Promise<Result<{
    totalCost: number;
    totalTokens: number;
    entriesCount: number;
    dailyBreakdown: Array<{ date: string; cost: number; tokens: number }>;
  }>> {
    const entries = await this.executeQuery(
      'SELECT * FROM cost_tracking WHERE timestamp BETWEEN ? AND ? ORDER BY timestamp',
      [startTime.getTime(), endTime.getTime()],
      this.mapFromDb
    );

    if (!entries.success) return entries;

    const summary = {
      totalCost: 0,
      totalTokens: 0,
      entriesCount: entries.data.length,
      dailyBreakdown: new Map<string, { cost: number; tokens: number }>()
    };

    for (const entry of entries.data) {
      const tokens = entry.inputTokens + entry.outputTokens;
      summary.totalCost += entry.costUSD;
      summary.totalTokens += tokens;

      // Daily breakdown
      const date = entry.timestamp.toISOString().split('T')[0];
      const dayStats = summary.dailyBreakdown.get(date) || { cost: 0, tokens: 0 };
      dayStats.cost += entry.costUSD;
      dayStats.tokens += tokens;
      summary.dailyBreakdown.set(date, dayStats);
    }

    return {
      success: true,
      data: {
        totalCost: summary.totalCost,
        totalTokens: summary.totalTokens,
        entriesCount: summary.entriesCount,
        dailyBreakdown: Array.from(summary.dailyBreakdown.entries()).map(([date, stats]) => ({
          date,
          ...stats
        }))
      }
    };
  }

  /**
   * Get top spending models
   */
  async getTopSpendingModels(limit: number = 10): Promise<Result<Array<{
    model: string;
    provider: string;
    totalCost: number;
    totalTokens: number;
    usageCount: number;
  }>>> {
    return this.executeQuery(`
      SELECT 
        model,
        provider,
        SUM(cost_usd) as totalCost,
        SUM(input_tokens + output_tokens) as totalTokens,
        COUNT(*) as usageCount
      FROM cost_tracking
      GROUP BY model, provider
      ORDER BY totalCost DESC
      LIMIT ?
    `, [limit]);
  }

  /**
   * Clean up old cost entries
   */
  async cleanupOldEntries(daysOld: number = 365): Promise<Result<number>> {
    const cutoff = Date.now() - (daysOld * 24 * 60 * 60 * 1000);
    const result = await this.executeStatement(
      'DELETE FROM cost_tracking WHERE timestamp < ?',
      [cutoff]
    );
    
    if (!result.success) return result;
    return { success: true, data: result.data.changes };
  }
}