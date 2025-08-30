// Telemetry repository
import { BaseRepository } from './base.js';
import type { 
  TelemetryEvent, 
  TelemetryEventType, 
  CostBreakdown, 
  PerformanceMetrics, 
  TelemetryContext,
  Result 
} from '../../types/index.js';

interface TelemetryDbRow {
  id: string;
  session_id: string;
  timestamp: number;
  event_type: string;
  data_json: string;
  costs_json: string;
  performance_json: string;
  context_json: string;
}

export interface CreateTelemetryData {
  id: string;
  sessionId: string;
  eventType: TelemetryEventType;
  data: Record<string, unknown>;
  costs: CostBreakdown;
  performance: PerformanceMetrics;
  context: TelemetryContext;
}

export class TelemetryRepository extends BaseRepository<TelemetryEvent, CreateTelemetryData, never> {
  protected tableName = 'telemetry_events';

  protected mapFromDb(row: TelemetryDbRow): TelemetryEvent {
    return {
      id: row.id,
      sessionId: row.session_id,
      timestamp: new Date(row.timestamp),
      eventType: row.event_type as TelemetryEventType,
      data: JSON.parse(row.data_json),
      costs: JSON.parse(row.costs_json),
      performance: JSON.parse(row.performance_json),
      context: JSON.parse(row.context_json)
    };
  }

  protected mapToDb(entity: CreateTelemetryData): Record<string, any> {
    return {
      id: entity.id,
      session_id: entity.sessionId,
      timestamp: Date.now(),
      event_type: entity.eventType,
      data_json: JSON.stringify(entity.data),
      costs_json: JSON.stringify(entity.costs),
      performance_json: JSON.stringify(entity.performance),
      context_json: JSON.stringify(entity.context)
    };
  }

  // Telemetry events are immutable, so no update method
  async update(): Promise<never> {
    throw new Error('Telemetry events cannot be updated');
  }  
/**
   * Find events by session ID
   */
  async findBySessionId(sessionId: string, limit?: number): Promise<Result<TelemetryEvent[]>> {
    let query = 'SELECT * FROM telemetry_events WHERE session_id = ? ORDER BY timestamp DESC';
    const params = [sessionId];
    
    if (limit) {
      query += ` LIMIT ${limit}`;
    }
    
    return this.executeQuery(query, params, this.mapFromDb);
  }

  /**
   * Find events by type
   */
  async findByEventType(eventType: TelemetryEventType, limit?: number): Promise<Result<TelemetryEvent[]>> {
    let query = 'SELECT * FROM telemetry_events WHERE event_type = ? ORDER BY timestamp DESC';
    const params = [eventType];
    
    if (limit) {
      query += ` LIMIT ${limit}`;
    }
    
    return this.executeQuery(query, params, this.mapFromDb);
  }

  /**
   * Find events within time range
   */
  async findByTimeRange(startTime: Date, endTime: Date): Promise<Result<TelemetryEvent[]>> {
    return this.executeQuery(
      'SELECT * FROM telemetry_events WHERE timestamp BETWEEN ? AND ? ORDER BY timestamp DESC',
      [startTime.getTime(), endTime.getTime()],
      this.mapFromDb
    );
  }

  /**
   * Get cost summary for a session
   */
  async getCostSummary(sessionId: string): Promise<Result<{
    totalCost: number;
    totalTokens: number;
    byProvider: Array<{ provider: string; cost: number; tokens: number }>;
    byModel: Array<{ model: string; cost: number; tokens: number }>;
  }>> {
    const events = await this.findBySessionId(sessionId);
    if (!events.success) return events;

    const summary = {
      totalCost: 0,
      totalTokens: 0,
      byProvider: new Map<string, { cost: number; tokens: number }>(),
      byModel: new Map<string, { cost: number; tokens: number }>()
    };

    for (const event of events.data) {
      const { costs } = event;
      summary.totalCost += costs.costUSD;
      summary.totalTokens += costs.inputTokens + costs.outputTokens;

      // By provider
      const providerStats = summary.byProvider.get(costs.provider) || { cost: 0, tokens: 0 };
      providerStats.cost += costs.costUSD;
      providerStats.tokens += costs.inputTokens + costs.outputTokens;
      summary.byProvider.set(costs.provider, providerStats);

      // By model
      const modelStats = summary.byModel.get(costs.model) || { cost: 0, tokens: 0 };
      modelStats.cost += costs.costUSD;
      modelStats.tokens += costs.inputTokens + costs.outputTokens;
      summary.byModel.set(costs.model, modelStats);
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
        }))
      }
    };
  }

  /**
   * Clean up old telemetry events
   */
  async cleanupOldEvents(daysOld: number = 90): Promise<Result<number>> {
    const cutoff = Date.now() - (daysOld * 24 * 60 * 60 * 1000);
    const result = await this.executeStatement(
      'DELETE FROM telemetry_events WHERE timestamp < ?',
      [cutoff]
    );
    
    if (!result.success) return result;
    return { success: true, data: result.data.changes };
  }
}