import type { RepoContext, Result, RequirementsDoc, DesignDoc, TaskGraph, ModelRouter } from '@forge/core';
import { SqliteDb } from '../db/sqlite-db';

interface SpecRecord {
  name: string;
  description: string;
  path: string;
  status: 'draft' | 'approved' | 'implemented';
  requirements?: RequirementsDoc;
  design?: DesignDoc;
  tasks?: TaskGraph;
}

export class SpecService {
  private specs: Map<string, SpecRecord> = new Map();
  private requirements: any;
  private design: any;
  private tasks: any;

  constructor(private modelRouter: ModelRouter, private db?: SqliteDb) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const core = require('@forge/core');
      this.requirements = new core.RequirementsGenerator(modelRouter);
      this.design = new core.DesignGenerator(modelRouter);
      this.tasks = new core.TaskGenerator(modelRouter);
    } catch {
      // Core not available: operate in stub mode
      this.requirements = undefined;
      this.design = undefined;
      this.tasks = undefined;
    }
    if (this.db?.isEnabled) {
      // ensure table exists via sqlite-db init; nothing to do here
    }
  }

  async createSpec(prompt: string, repoContext: RepoContext): Promise<{ specName: string }> {
    // Try to generate requirements; if provider not available, fall back to stub
    let specName = `spec-${Date.now().toString(36)}`;
    try {
      if (!this.requirements) {
        // Stub mode
        const specName = `spec-${Date.now().toString(36)}`;
        const rec: SpecRecord = {
          name: specName,
          description: prompt.slice(0, 120),
          path: `.kiro/specs/${specName}`,
          status: 'draft'
        };
        this.specs.set(specName, rec);
        if (this.db?.isEnabled) {
          const now = Date.now();
          this.db.run(
            'INSERT INTO specs (id,name,description,path,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?)',
            [specName, rec.name, rec.description, rec.path, rec.status, now, now]
          );
        }
        return { specName };
      }

      const req = await this.requirements.generateRequirements(prompt, repoContext);
      if (req.success) {
        specName = req.data.metadata.name || specName;
        const rec: SpecRecord = {
          name: specName,
          description: prompt.slice(0, 120),
          path: `.kiro/specs/${specName}`,
          status: 'draft',
          requirements: req.data
        };
        this.specs.set(specName, rec);
        if (this.db?.isEnabled) {
          const now = Date.now();
          this.db.run(
            'INSERT INTO specs (id,name,description,path,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?)',
            [specName, rec.name, rec.description, rec.path, rec.status, now, now]
          );
        }
      } else {
        const rec: SpecRecord = {
          name: specName,
          description: prompt.slice(0, 120),
          path: `.kiro/specs/${specName}`,
          status: 'draft'
        };
        this.specs.set(specName, rec);
        if (this.db?.isEnabled) {
          const now = Date.now();
          this.db.run(
            'INSERT INTO specs (id,name,description,path,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?)',
            [specName, rec.name, rec.description, rec.path, rec.status, now, now]
          );
        }
      }
    } catch {
      const rec: SpecRecord = {
        name: specName,
        description: prompt.slice(0, 120),
        path: `.kiro/specs/${specName}`,
        status: 'draft'
      };
      this.specs.set(specName, rec);
      if (this.db?.isEnabled) {
        const now = Date.now();
        this.db.run(
          'INSERT INTO specs (id,name,description,path,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?)',
          [specName, rec.name, rec.description, rec.path, rec.status, now, now]
        );
      }
    }

    return { specName };
  }

  listSpecs(): Array<{ name: string; description: string; path: string; status: string }> {
    if (this.db?.isEnabled) {
      const rows = this.db.all<any>('SELECT id as name, description, path, status FROM specs ORDER BY updated_at DESC');
      return rows as any;
    }
    return Array.from(this.specs.values()).map(s => ({ name: s.name, description: s.description, path: s.path, status: s.status }));
  }
}
