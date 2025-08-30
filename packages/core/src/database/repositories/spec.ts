// Spec repository
import { BaseRepository } from './base.js';
import type { 
  SpecMetadata, 
  RequirementsDoc, 
  DesignDoc, 
  TaskGraph,
  Result 
} from '../../types/index.js';

interface SpecDbRow {
  id: string;
  name: string;
  version: string;
  created_at: number;
  updated_at: number;
  author: string;
  status: 'draft' | 'approved' | 'implemented';
  session_id: string | null;
  requirements_json: string | null;
  design_json: string | null;
  tasks_json: string | null;
}

export interface SpecEntity {
  metadata: SpecMetadata;
  sessionId?: string;
  requirements?: RequirementsDoc;
  design?: DesignDoc;
  tasks?: TaskGraph;
}

export interface CreateSpecData {
  metadata: SpecMetadata;
  sessionId?: string;
  requirements?: RequirementsDoc;
  design?: DesignDoc;
  tasks?: TaskGraph;
}

export interface UpdateSpecData {
  metadata?: Partial<SpecMetadata>;
  sessionId?: string;
  requirements?: RequirementsDoc;
  design?: DesignDoc;
  tasks?: TaskGraph;
}

export class SpecRepository extends BaseRepository<SpecEntity, CreateSpecData, UpdateSpecData> {
  protected tableName = 'specs';

  protected mapFromDb(row: SpecDbRow): SpecEntity {
    return {
      metadata: {
        id: row.id,
        name: row.name,
        version: row.version,
        createdAt: new Date(row.created_at),
        updatedAt: new Date(row.updated_at),
        author: row.author,
        status: row.status
      },
      sessionId: row.session_id || undefined,
      requirements: row.requirements_json ? JSON.parse(row.requirements_json) : undefined,
      design: row.design_json ? JSON.parse(row.design_json) : undefined,
      tasks: row.tasks_json ? JSON.parse(row.tasks_json) : undefined
    };
  }

  protected mapToDb(entity: CreateSpecData | UpdateSpecData): Record<string, any> {
    const data: Record<string, any> = {};

    if ('metadata' in entity && entity.metadata) {
      if ('id' in entity.metadata) {
        // Creating new spec
        data.id = entity.metadata.id;
        data.name = entity.metadata.name;
        data.version = entity.metadata.version;
        data.created_at = entity.metadata.createdAt.getTime();
        data.updated_at = entity.metadata.updatedAt.getTime();
        data.author = entity.metadata.author;
        data.status = entity.metadata.status;
      } else {
        // Updating metadata
        if (entity.metadata.name) data.name = entity.metadata.name;
        if (entity.metadata.version) data.version = entity.metadata.version;
        if (entity.metadata.updatedAt) data.updated_at = entity.metadata.updatedAt.getTime();
        if (entity.metadata.author) data.author = entity.metadata.author;
        if (entity.metadata.status) data.status = entity.metadata.status;
      }
    }

    if (entity.sessionId !== undefined) {
      data.session_id = entity.sessionId;
    }

    if (entity.requirements !== undefined) {
      data.requirements_json = entity.requirements ? JSON.stringify(entity.requirements) : null;
    }

    if (entity.design !== undefined) {
      data.design_json = entity.design ? JSON.stringify(entity.design) : null;
    }

    if (entity.tasks !== undefined) {
      data.tasks_json = entity.tasks ? JSON.stringify(entity.tasks) : null;
    }

    return data;
  }

  /**
   * Find specs by status
   */
  async findByStatus(status: 'draft' | 'approved' | 'implemented'): Promise<Result<SpecEntity[]>> {
    return this.executeQuery(
      'SELECT * FROM specs WHERE status = ? ORDER BY updated_at DESC',
      [status],
      this.mapFromDb
    );
  }

  /**
   * Find specs by author
   */
  async findByAuthor(author: string): Promise<Result<SpecEntity[]>> {
    return this.executeQuery(
      'SELECT * FROM specs WHERE author = ? ORDER BY updated_at DESC',
      [author],
      this.mapFromDb
    );
  }

  /**
   * Find specs by session
   */
  async findBySessionId(sessionId: string): Promise<Result<SpecEntity[]>> {
    return this.executeQuery(
      'SELECT * FROM specs WHERE session_id = ? ORDER BY updated_at DESC',
      [sessionId],
      this.mapFromDb
    );
  }

  /**
   * Update spec status
   */
  async updateStatus(id: string, status: 'draft' | 'approved' | 'implemented'): Promise<Result<SpecEntity | null>> {
    return this.update(id, {
      metadata: { status, updatedAt: new Date() }
    });
  }

  /**
   * Get spec statistics
   */
  async getSpecStats(): Promise<Result<{
    total: number;
    byStatus: Array<{ status: string; count: number }>;
    byAuthor: Array<{ author: string; count: number }>;
    recentActivity: SpecEntity[];
  }>> {
    const totalResult = await this.count();
    if (!totalResult.success) return totalResult;

    const byStatusResult = await this.executeQuery(`
      SELECT status, COUNT(*) as count 
      FROM specs 
      GROUP BY status 
      ORDER BY count DESC
    `);
    if (!byStatusResult.success) return byStatusResult;

    const byAuthorResult = await this.executeQuery(`
      SELECT author, COUNT(*) as count 
      FROM specs 
      GROUP BY author 
      ORDER BY count DESC
      LIMIT 10
    `);
    if (!byAuthorResult.success) return byAuthorResult;

    const recentResult = await this.executeQuery(
      'SELECT * FROM specs ORDER BY updated_at DESC LIMIT 10',
      [],
      this.mapFromDb
    );
    if (!recentResult.success) return recentResult;

    return {
      success: true,
      data: {
        total: totalResult.data,
        byStatus: byStatusResult.data,
        byAuthor: byAuthorResult.data,
        recentActivity: recentResult.data
      }
    };
  }
}