// Hook repository
import { BaseRepository } from './base.js';
import type { 
  Hook, 
  HookTrigger, 
  HookAction, 
  HookGuardrails, 
  HookResult,
  HookActionResult,
  CostBreakdown,
  Result 
} from '../../types/index.js';

interface HookDbRow {
  id: string;
  name: string;
  description: string;
  enabled: number;
  trigger_json: string;
  actions_json: string;
  guardrails_json: string;
  created_at: number;
  updated_at: number;
  last_triggered: number | null;
  trigger_count: number;
  success_count: number;
  failure_count: number;
}

interface HookResultDbRow {
  id: string;
  hook_id: string;
  triggered_at: number;
  success: number;
  duration: number;
  costs_json: string;
  errors_json: string;
  actions_json: string;
}

export interface CreateHookData {
  id: string;
  name: string;
  description: string;
  enabled?: boolean;
  trigger: HookTrigger;
  actions: HookAction[];
  guardrails: HookGuardrails;
}

export interface UpdateHookData {
  name?: string;
  description?: string;
  enabled?: boolean;
  trigger?: HookTrigger;
  actions?: HookAction[];
  guardrails?: HookGuardrails;
}

export class HookRepository extends BaseRepository<Hook, CreateHookData, UpdateHookData> {
  protected tableName = 'hooks';

  protected mapFromDb(row: HookDbRow): Hook {
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      enabled: row.enabled === 1,
      trigger: JSON.parse(row.trigger_json),
      actions: JSON.parse(row.actions_json),
      guardrails: JSON.parse(row.guardrails_json),
      metadata: {
        createdAt: new Date(row.created_at),
        updatedAt: new Date(row.updated_at),
        lastTriggered: row.last_triggered ? new Date(row.last_triggered) : undefined,
        triggerCount: row.trigger_count,
        successCount: row.success_count,
        failureCount: row.failure_count
      }
    };
  }

  protected mapToDb(entity: CreateHookData | UpdateHookData): Record<string, any> {
    const data: Record<string, any> = {};

    if ('id' in entity) {
      // Creating new hook
      data.id = entity.id;
      data.name = entity.name;
      data.description = entity.description;
      data.enabled = entity.enabled !== false ? 1 : 0;
      data.trigger_json = JSON.stringify(entity.trigger);
      data.actions_json = JSON.stringify(entity.actions);
      data.guardrails_json = JSON.stringify(entity.guardrails);
      data.created_at = Date.now();
      data.updated_at = Date.now();
      data.trigger_count = 0;
      data.success_count = 0;
      data.failure_count = 0;
    } else {
      // Updating hook
      if (entity.name) data.name = entity.name;
      if (entity.description) data.description = entity.description;
      if (entity.enabled !== undefined) data.enabled = entity.enabled ? 1 : 0;
      if (entity.trigger) data.trigger_json = JSON.stringify(entity.trigger);
      if (entity.actions) data.actions_json = JSON.stringify(entity.actions);
      if (entity.guardrails) data.guardrails_json = JSON.stringify(entity.guardrails);
      data.updated_at = Date.now();
    }

    return data;
  }

  /**
   * Find enabled hooks
   */
  async findEnabled(): Promise<Result<Hook[]>> {
    return this.executeQuery(
      'SELECT * FROM hooks WHERE enabled = 1 ORDER BY name',
      [],
      this.mapFromDb
    );
  }

  /**
   * Update hook trigger statistics
   */
  async updateTriggerStats(hookId: string, success: boolean): Promise<Result<void>> {
    const updateQuery = success
      ? 'UPDATE hooks SET last_triggered = ?, trigger_count = trigger_count + 1, success_count = success_count + 1 WHERE id = ?'
      : 'UPDATE hooks SET last_triggered = ?, trigger_count = trigger_count + 1, failure_count = failure_count + 1 WHERE id = ?';
    
    await this.executeStatement(updateQuery, [Date.now(), hookId]);
    return { success: true, data: undefined };
  }

  /**
   * Record hook execution result
   */
  async recordResult(result: {
    id: string;
    hookId: string;
    success: boolean;
    duration: number;
    costs: CostBreakdown;
    errors: string[];
    actions: HookActionResult[];
  }): Promise<Result<void>> {
    await this.executeStatement(`
      INSERT INTO hook_results (id, hook_id, triggered_at, success, duration, costs_json, errors_json, actions_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      result.id,
      result.hookId,
      Date.now(),
      result.success ? 1 : 0,
      result.duration,
      JSON.stringify(result.costs),
      JSON.stringify(result.errors),
      JSON.stringify(result.actions)
    ]);

    return { success: true, data: undefined };
  }

  /**
   * Get hook execution history
   */
  async getHookResults(hookId: string, limit: number = 50): Promise<Result<HookResult[]>> {
    const results = await this.executeQuery(`
      SELECT * FROM hook_results 
      WHERE hook_id = ? 
      ORDER BY triggered_at DESC 
      LIMIT ?
    `, [hookId, limit]);

    if (!results.success) return results;

    const hookResults = results.data.map((row: HookResultDbRow): HookResult => ({
      success: row.success === 1,
      actions: JSON.parse(row.actions_json),
      duration: row.duration,
      costs: JSON.parse(row.costs_json),
      errors: JSON.parse(row.errors_json)
    }));

    return { success: true, data: hookResults };
  }

  /**
   * Get hook statistics
   */
  async getHookStats(): Promise<Result<{
    total: number;
    enabled: number;
    totalTriggers: number;
    totalSuccesses: number;
    totalFailures: number;
    topHooks: Array<{ name: string; triggerCount: number; successRate: number }>;
  }>> {
    const totalResult = await this.count();
    if (!totalResult.success) return totalResult;

    const enabledResult = await this.count({ enabled: 1 });
    if (!enabledResult.success) return enabledResult;

    const statsResult = await this.executeQuerySingle(`
      SELECT 
        SUM(trigger_count) as totalTriggers,
        SUM(success_count) as totalSuccesses,
        SUM(failure_count) as totalFailures
      FROM hooks
    `);
    if (!statsResult.success) return statsResult;

    const topHooksResult = await this.executeQuery(`
      SELECT 
        name,
        trigger_count as triggerCount,
        CASE 
          WHEN trigger_count > 0 THEN CAST(success_count AS REAL) / trigger_count
          ELSE 0
        END as successRate
      FROM hooks
      WHERE trigger_count > 0
      ORDER BY trigger_count DESC
      LIMIT 10
    `);
    if (!topHooksResult.success) return topHooksResult;

    return {
      success: true,
      data: {
        total: totalResult.data,
        enabled: enabledResult.data,
        totalTriggers: statsResult.data?.totalTriggers || 0,
        totalSuccesses: statsResult.data?.totalSuccesses || 0,
        totalFailures: statsResult.data?.totalFailures || 0,
        topHooks: topHooksResult.data
      }
    };
  }
}