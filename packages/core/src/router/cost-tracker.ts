// Cost tracking and budget enforcement
import type { 
  BudgetConstraints,
  BudgetStatus,
  BudgetViolation
} from './types.js';
import type { 
  CostBreakdown,
  Result
} from '../types/index.js';
import { CostRepository } from '../database/repositories/cost.js';

export class CostTracker {
  private costRepo: CostRepository;
  private budgetConstraints: BudgetConstraints;
  private sessionCosts = new Map<string, number>();
  private taskCosts = new Map<string, number>();

  constructor(costRepo: CostRepository, budgetConstraints: BudgetConstraints = {}) {
    this.costRepo = costRepo;
    this.budgetConstraints = budgetConstraints;
  }

  /**
   * Record a cost entry
   */
  async recordCost(
    sessionId: string,
    taskId: string | undefined,
    costBreakdown: CostBreakdown
  ): Promise<Result<void>> {
    const costEntry = {
      id: this.generateId(),
      sessionId,
      taskId,
      provider: costBreakdown.provider,
      model: costBreakdown.model,
      inputTokens: costBreakdown.inputTokens,
      outputTokens: costBreakdown.outputTokens,
      costUSD: costBreakdown.costUSD,
      taskType: costBreakdown.taskType
    };

    const result = await this.costRepo.create(costEntry);
    if (!result.success) return result;

    // Update in-memory tracking
    this.updateSessionCost(sessionId, costBreakdown.costUSD);
    if (taskId) {
      this.updateTaskCost(taskId, costBreakdown.costUSD);
    }

    return { success: true, data: undefined };
  }

  /**
   * Check if a request would violate budget constraints
   */
  async checkBudget(
    sessionId: string,
    taskId: string | undefined,
    estimatedCost: number
  ): Promise<Result<BudgetStatus>> {
    try {
      const violations: BudgetViolation[] = [];
      
      // Get current spending
      const dailySpent = await this.getDailySpending();
      const monthlySpent = await this.getMonthlySpending();
      const sessionSpent = this.getSessionSpending(sessionId);
      const taskSpent = taskId ? this.getTaskSpending(taskId) : 0;

      // Check daily budget
      if (this.budgetConstraints.dailyBudgetUSD) {
        const newDaily = dailySpent + estimatedCost;
        if (newDaily > this.budgetConstraints.dailyBudgetUSD) {
          violations.push({
            type: 'daily',
            limit: this.budgetConstraints.dailyBudgetUSD,
            current: newDaily,
            severity: 'error'
          });
        } else if (newDaily > this.budgetConstraints.dailyBudgetUSD * 0.8) {
          violations.push({
            type: 'daily',
            limit: this.budgetConstraints.dailyBudgetUSD,
            current: newDaily,
            severity: 'warning'
          });
        }
      }

      // Check monthly budget
      if (this.budgetConstraints.monthlyBudgetUSD) {
        const newMonthly = monthlySpent + estimatedCost;
        if (newMonthly > this.budgetConstraints.monthlyBudgetUSD) {
          violations.push({
            type: 'monthly',
            limit: this.budgetConstraints.monthlyBudgetUSD,
            current: newMonthly,
            severity: 'error'
          });
        } else if (newMonthly > this.budgetConstraints.monthlyBudgetUSD * 0.8) {
          violations.push({
            type: 'monthly',
            limit: this.budgetConstraints.monthlyBudgetUSD,
            current: newMonthly,
            severity: 'warning'
          });
        }
      }

      // Check per-session budget
      if (this.budgetConstraints.perSessionBudgetUSD) {
        const newSession = sessionSpent + estimatedCost;
        if (newSession > this.budgetConstraints.perSessionBudgetUSD) {
          violations.push({
            type: 'session',
            limit: this.budgetConstraints.perSessionBudgetUSD,
            current: newSession,
            severity: 'error'
          });
        }
      }

      // Check per-task budget
      if (taskId && this.budgetConstraints.perTaskBudgetUSD) {
        const newTask = taskSpent + estimatedCost;
        if (newTask > this.budgetConstraints.perTaskBudgetUSD) {
          violations.push({
            type: 'task',
            limit: this.budgetConstraints.perTaskBudgetUSD,
            current: newTask,
            severity: 'error'
          });
        }
      }

      const withinBudget = !violations.some(v => v.severity === 'error');

      return {
        success: true,
        data: {
          dailySpent,
          monthlySpent,
          sessionSpent,
          taskSpent,
          withinBudget,
          violations
        }
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error : new Error('Budget check failed')
      };
    }
  }

  /**
   * Estimate cost for a model request
   */
  estimateCost(
    provider: string,
    model: string,
    inputTokens: number,
    outputTokens: number
  ): number {
    // Cost estimation based on known pricing
    const pricing = this.getModelPricing(provider, model);
    const inputCost = (inputTokens / 1000) * pricing.inputPer1k;
    const outputCost = (outputTokens / 1000) * pricing.outputPer1k;
    return inputCost + outputCost;
  }

  /**
   * Update budget constraints
   */
  updateBudgetConstraints(constraints: Partial<BudgetConstraints>): void {
    this.budgetConstraints = { ...this.budgetConstraints, ...constraints };
  }

  /**
   * Get current budget constraints
   */
  getBudgetConstraints(): BudgetConstraints {
    return { ...this.budgetConstraints };
  }

  /**
   * Reset session cost tracking
   */
  resetSessionCosts(): void {
    this.sessionCosts.clear();
  }

  /**
   * Reset task cost tracking
   */
  resetTaskCosts(): void {
    this.taskCosts.clear();
  }

  private async getDailySpending(): Promise<number> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const result = await this.costRepo.getCostSummaryForPeriod(today, tomorrow);
    return result.success ? result.data.totalCost : 0;
  }

  private async getMonthlySpending(): Promise<number> {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);

    const result = await this.costRepo.getCostSummaryForPeriod(startOfMonth, endOfMonth);
    return result.success ? result.data.totalCost : 0;
  }

  private getSessionSpending(sessionId: string): number {
    return this.sessionCosts.get(sessionId) || 0;
  }

  private getTaskSpending(taskId: string): number {
    return this.taskCosts.get(taskId) || 0;
  }

  private updateSessionCost(sessionId: string, cost: number): void {
    const current = this.sessionCosts.get(sessionId) || 0;
    this.sessionCosts.set(sessionId, current + cost);
  }

  private updateTaskCost(taskId: string, cost: number): void {
    const current = this.taskCosts.get(taskId) || 0;
    this.taskCosts.set(taskId, current + cost);
  }

  private getModelPricing(provider: string, model: string): { inputPer1k: number; outputPer1k: number } {
    // Pricing data - should be configurable or fetched from external source
    const pricing: Record<string, Record<string, { inputPer1k: number; outputPer1k: number }>> = {
      anthropic: {
        'claude-3-5-sonnet-20241022': { inputPer1k: 0.003, outputPer1k: 0.015 },
        'claude-3-5-haiku-20241022': { inputPer1k: 0.00025, outputPer1k: 0.00125 },
        'claude-3-opus-20240229': { inputPer1k: 0.015, outputPer1k: 0.075 },
        'claude-3-sonnet-20240229': { inputPer1k: 0.003, outputPer1k: 0.015 },
        'claude-3-haiku-20240307': { inputPer1k: 0.00025, outputPer1k: 0.00125 }
      },
      openai: {
        'gpt-4o': { inputPer1k: 0.0025, outputPer1k: 0.01 },
        'gpt-4o-mini': { inputPer1k: 0.00015, outputPer1k: 0.0006 },
        'gpt-4-turbo': { inputPer1k: 0.01, outputPer1k: 0.03 },
        'gpt-4': { inputPer1k: 0.03, outputPer1k: 0.06 },
        'gpt-3.5-turbo': { inputPer1k: 0.0005, outputPer1k: 0.0015 }
      },
      google: {
        'gemini-1.5-pro': { inputPer1k: 0.00125, outputPer1k: 0.005 },
        'gemini-1.5-flash': { inputPer1k: 0.000075, outputPer1k: 0.0003 },
        'gemini-1.0-pro': { inputPer1k: 0.0005, outputPer1k: 0.0015 }
      },
      ollama: {
        // Local models have no API cost
        default: { inputPer1k: 0, outputPer1k: 0 }
      }
    };

    const providerPricing = pricing[provider];
    if (!providerPricing) {
      // Default fallback pricing
      return { inputPer1k: 0.001, outputPer1k: 0.002 };
    }

    return providerPricing[model] || providerPricing.default || { inputPer1k: 0.001, outputPer1k: 0.002 };
  }

  private generateId(): string {
    return `cost_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
}