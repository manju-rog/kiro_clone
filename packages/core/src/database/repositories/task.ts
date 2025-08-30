// Task repository
import { BaseRepository } from './base.js';
import type { Task, TaskArtifact, Result } from '../../types/index.js';

interface TaskDbRow {
  id: string;
  spec_id: string;
  title: string;
  description: string;
  type: 'implementation' | 'testing' | 'documentation' | 'refactoring';
  status: 'not_started' | 'in_progress' | 'completed' | 'blocked';
  priority: 'low' | 'medium' | 'high' | 'critical';
  estimated_hours: number;
  actual_hours: number | null;
  assigned_model: string | null;
  requirements_json: string;
  dependencies_json: string;
  artifacts_json: string;
  created_at: number;
  updated_at: number;
  completed_at: number | null;
}

export interface CreateTaskData {
  id: string;
  specId: string;
  title: string;
  description: string;
  type: 'implementation' | 'testing' | 'documentation' | 'refactoring';
  priority: 'low' | 'medium' | 'high' | 'critical';
  estimatedHours: number;
  assignedModel?: string;
  requirements: string[];
  dependencies: string[];
  artifacts: TaskArtifact[];
}

export interface UpdateTaskData {
  title?: string;
  description?: string;
  status?: 'not_started' | 'in_progress' | 'completed' | 'blocked';
  priority?: 'low' | 'medium' | 'high' | 'critical';
  estimatedHours?: number;
  actualHours?: number;
  assignedModel?: string;
  requirements?: string[];
  dependencies?: string[];
  artifacts?: TaskArtifact[];
  completedAt?: Date;
}

export class TaskRepository extends BaseRepository<Task, CreateTaskData, UpdateTaskData> {
  protected tableName = 'tasks';

  protected mapFromDb(row: TaskDbRow): Task {
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      type: row.type,
      status: row.status,
      priority: row.priority,
      estimatedHours: row.estimated_hours,
      actualHours: row.actual_hours || undefined,
      assignedModel: row.assigned_model || undefined,
      requirements: JSON.parse(row.requirements_json),
      dependencies: JSON.parse(row.dependencies_json),
      artifacts: JSON.parse(row.artifacts_json),
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
      completedAt: row.completed_at ? new Date(row.completed_at) : undefined
    };
  }

  protected mapToDb(entity: CreateTaskData | UpdateTaskData): Record<string, any> {
    const data: Record<string, any> = {};

    if ('id' in entity) {
      // Creating new task
      data.id = entity.id;
      data.spec_id = entity.specId;
      data.title = entity.title;
      data.description = entity.description;
      data.type = entity.type;
      data.status = 'not_started';
      data.priority = entity.priority;
      data.estimated_hours = entity.estimatedHours;
      data.assigned_model = entity.assignedModel || null;
      data.requirements_json = JSON.stringify(entity.requirements);
      data.dependencies_json = JSON.stringify(entity.dependencies);
      data.artifacts_json = JSON.stringify(entity.artifacts);
      data.created_at = Date.now();
      data.updated_at = Date.now();
    } else {
      // Updating task
      if (entity.title) data.title = entity.title;
      if (entity.description) data.description = entity.description;
      if (entity.status) data.status = entity.status;
      if (entity.priority) data.priority = entity.priority;
      if (entity.estimatedHours) data.estimated_hours = entity.estimatedHours;
      if (entity.actualHours !== undefined) data.actual_hours = entity.actualHours;
      if (entity.assignedModel !== undefined) data.assigned_model = entity.assignedModel;
      if (entity.requirements) data.requirements_json = JSON.stringify(entity.requirements);
      if (entity.dependencies) data.dependencies_json = JSON.stringify(entity.dependencies);
      if (entity.artifacts) data.artifacts_json = JSON.stringify(entity.artifacts);
      if (entity.completedAt) data.completed_at = entity.completedAt.getTime();
      data.updated_at = Date.now();
    }

    return data;
  }

  /**
   * Find tasks by spec ID
   */
  async findBySpecId(specId: string): Promise<Result<Task[]>> {
    return this.executeQuery(
      'SELECT * FROM tasks WHERE spec_id = ? ORDER BY created_at ASC',
      [specId],
      this.mapFromDb
    );
  }

  /**
   * Find tasks by status
   */
  async findByStatus(status: 'not_started' | 'in_progress' | 'completed' | 'blocked'): Promise<Result<Task[]>> {
    return this.executeQuery(
      'SELECT * FROM tasks WHERE status = ? ORDER BY priority DESC, created_at ASC',
      [status],
      this.mapFromDb
    );
  }

  /**
   * Find tasks by priority
   */
  async findByPriority(priority: 'low' | 'medium' | 'high' | 'critical'): Promise<Result<Task[]>> {
    return this.executeQuery(
      'SELECT * FROM tasks WHERE priority = ? ORDER BY created_at ASC',
      [priority],
      this.mapFromDb
    );
  }

  /**
   * Update task status
   */
  async updateStatus(id: string, status: 'not_started' | 'in_progress' | 'completed' | 'blocked'): Promise<Result<Task | null>> {
    const updateData: UpdateTaskData = { status };
    
    if (status === 'completed') {
      updateData.completedAt = new Date();
    }

    return this.update(id, updateData);
  }

  /**
   * Get task statistics for a spec
   */
  async getTaskStatsForSpec(specId: string): Promise<Result<{
    total: number;
    byStatus: Array<{ status: string; count: number }>;
    byPriority: Array<{ priority: string; count: number }>;
    totalEstimatedHours: number;
    totalActualHours: number;
    completionRate: number;
  }>> {
    const tasks = await this.findBySpecId(specId);
    if (!tasks.success) return tasks;

    const stats = {
      total: tasks.data.length,
      byStatus: new Map<string, number>(),
      byPriority: new Map<string, number>(),
      totalEstimatedHours: 0,
      totalActualHours: 0,
      completed: 0
    };

    for (const task of tasks.data) {
      // Count by status
      stats.byStatus.set(task.status, (stats.byStatus.get(task.status) || 0) + 1);
      
      // Count by priority
      stats.byPriority.set(task.priority, (stats.byPriority.get(task.priority) || 0) + 1);
      
      // Sum hours
      stats.totalEstimatedHours += task.estimatedHours;
      if (task.actualHours) {
        stats.totalActualHours += task.actualHours;
      }
      
      // Count completed
      if (task.status === 'completed') {
        stats.completed++;
      }
    }

    return {
      success: true,
      data: {
        total: stats.total,
        byStatus: Array.from(stats.byStatus.entries()).map(([status, count]) => ({ status, count })),
        byPriority: Array.from(stats.byPriority.entries()).map(([priority, count]) => ({ priority, count })),
        totalEstimatedHours: stats.totalEstimatedHours,
        totalActualHours: stats.totalActualHours,
        completionRate: stats.total > 0 ? stats.completed / stats.total : 0
      }
    };
  }
}