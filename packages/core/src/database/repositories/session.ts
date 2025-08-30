// Session repository
import { BaseRepository } from './base.js';
import type { Session, SessionState, SessionMetadata, Result } from '../../types/index.js';

interface SessionDbRow {
  id: string;
  user_id: string;
  workspace_id: string;
  created_at: number;
  last_active_at: number;
  state_json: string;
  metadata_json: string;
}

export interface CreateSessionData {
  id: string;
  userId: string;
  workspaceId: string;
  state: SessionState;
  metadata: SessionMetadata;
}

export interface UpdateSessionData {
  lastActiveAt?: Date;
  state?: SessionState;
  metadata?: SessionMetadata;
}

export class SessionRepository extends BaseRepository<Session, CreateSessionData, UpdateSessionData> {
  protected tableName = 'sessions';

  protected mapFromDb(row: SessionDbRow): Session {
    return {
      id: row.id,
      userId: row.user_id,
      workspaceId: row.workspace_id,
      createdAt: new Date(row.created_at),
      lastActiveAt: new Date(row.last_active_at),
      state: JSON.parse(row.state_json),
      metadata: JSON.parse(row.metadata_json)
    };
  }

  protected mapToDb(entity: CreateSessionData | UpdateSessionData): Record<string, any> {
    const data: Record<string, any> = {};

    if ('id' in entity) {
      data.id = entity.id;
      data.user_id = entity.userId;
      data.workspace_id = entity.workspaceId;
      data.created_at = Date.now();
      data.last_active_at = Date.now();
      data.state_json = JSON.stringify(entity.state);
      data.metadata_json = JSON.stringify(entity.metadata);
    } else {
      if (entity.lastActiveAt) {
        data.last_active_at = entity.lastActiveAt.getTime();
      }
      if (entity.state) {
        data.state_json = JSON.stringify(entity.state);
      }
      if (entity.metadata) {
        data.metadata_json = JSON.stringify(entity.metadata);
      }
    }

    return data;
  }

  /**
   * Find session by user and workspace
   */
  async findByUserAndWorkspace(userId: string, workspaceId: string): Promise<Result<Session | null>> {
    return this.executeQuerySingle(
      'SELECT * FROM sessions WHERE user_id = ? AND workspace_id = ?',
      [userId, workspaceId],
      this.mapFromDb
    );
  }

  /**
   * Find sessions by user ID
   */
  async findByUserId(userId: string): Promise<Result<Session[]>> {
    return this.executeQuery(
      'SELECT * FROM sessions WHERE user_id = ? ORDER BY last_active_at DESC',
      [userId],
      this.mapFromDb
    );
  }

  /**
   * Find active sessions (active within last N minutes)
   */
  async findActiveSessions(minutesAgo: number = 30): Promise<Result<Session[]>> {
    const cutoff = Date.now() - (minutesAgo * 60 * 1000);
    return this.executeQuery(
      'SELECT * FROM sessions WHERE last_active_at > ? ORDER BY last_active_at DESC',
      [cutoff],
      this.mapFromDb
    );
  }

  /**
   * Update session activity timestamp
   */
  async updateActivity(sessionId: string): Promise<Result<Session | null>> {
    return this.update(sessionId, { lastActiveAt: new Date() });
  }

  /**
   * Clean up old inactive sessions
   */
  async cleanupInactiveSessions(daysOld: number = 30): Promise<Result<number>> {
    const cutoff = Date.now() - (daysOld * 24 * 60 * 60 * 1000);
    const result = await this.executeStatement(
      'DELETE FROM sessions WHERE last_active_at < ?',
      [cutoff]
    );
    
    if (!result.success) {
      return result;
    }

    return { success: true, data: result.data.changes };
  }

  /**
   * Get session statistics
   */
  async getSessionStats(): Promise<Result<{
    total: number;
    active: number;
    byUser: Array<{ userId: string; count: number }>;
    byWorkspace: Array<{ workspaceId: string; count: number }>;
  }>> {
    const totalResult = await this.count();
    if (!totalResult.success) return totalResult;

    const activeResult = await this.findActiveSessions();
    if (!activeResult.success) return activeResult;

    const byUserResult = await this.executeQuery(`
      SELECT user_id as userId, COUNT(*) as count 
      FROM sessions 
      GROUP BY user_id 
      ORDER BY count DESC
    `);
    if (!byUserResult.success) return byUserResult;

    const byWorkspaceResult = await this.executeQuery(`
      SELECT workspace_id as workspaceId, COUNT(*) as count 
      FROM sessions 
      GROUP BY workspace_id 
      ORDER BY count DESC
    `);
    if (!byWorkspaceResult.success) return byWorkspaceResult;

    return {
      success: true,
      data: {
        total: totalResult.data,
        active: activeResult.data.length,
        byUser: byUserResult.data,
        byWorkspace: byWorkspaceResult.data
      }
    };
  }
}