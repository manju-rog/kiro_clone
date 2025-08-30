// Database migration system
import { CURRENT_SCHEMA_VERSION, ALL_SCHEMAS, type DatabaseSchema } from './schema.js';
import { withDatabase } from './connection.js';
import type { Result } from '../types/index.js';

export interface MigrationResult {
  success: boolean;
  fromVersion: number;
  toVersion: number;
  appliedMigrations: string[];
  errors: string[];
}

export interface MigrationInfo {
  currentVersion: number;
  targetVersion: number;
  needsMigration: boolean;
  availableMigrations: number[];
}

export class DatabaseMigrator {
  private static readonly SCHEMA_VERSION_TABLE = 'schema_version';

  /**
   * Initialize the database with the current schema
   */
  static async initialize(): Promise<Result<MigrationResult>> {
    return withDatabase(async (db) => {
      const result: MigrationResult = {
        success: true,
        fromVersion: 0,
        toVersion: CURRENT_SCHEMA_VERSION,
        appliedMigrations: [],
        errors: []
      };

      try {
        // Create schema version table if it doesn't exist
        this.createSchemaVersionTable(db);

        // Get current version
        const currentVersion = this.getCurrentVersion(db);
        result.fromVersion = currentVersion;

        if (currentVersion === 0) {
          // Fresh installation - apply current schema
          await this.applySchema(db, CURRENT_SCHEMA_VERSION);
          this.setVersion(db, CURRENT_SCHEMA_VERSION);
          result.appliedMigrations.push(`Initial schema v${CURRENT_SCHEMA_VERSION}`);
        } else if (currentVersion < CURRENT_SCHEMA_VERSION) {
          // Migration needed
          const migrationResult = await this.migrate(db, currentVersion, CURRENT_SCHEMA_VERSION);
          result.appliedMigrations = migrationResult.appliedMigrations;
          result.errors = migrationResult.errors;
          result.success = migrationResult.success;
        }

        return result;
      } catch (error) {
        result.success = false;
        result.errors.push(error instanceof Error ? error.message : 'Unknown migration error');
        return result;
      }
    });
  }

  /**
   * Get migration information without applying changes
   */
  static async getMigrationInfo(): Promise<Result<MigrationInfo>> {
    return withDatabase(async (db) => {
      this.createSchemaVersionTable(db);
      const currentVersion = this.getCurrentVersion(db);
      
      return {
        currentVersion,
        targetVersion: CURRENT_SCHEMA_VERSION,
        needsMigration: currentVersion < CURRENT_SCHEMA_VERSION,
        availableMigrations: ALL_SCHEMAS.map(s => s.version).filter(v => v > currentVersion)
      };
    });
  }

  /**
   * Migrate database from one version to another
   */
  static async migrate(db: any, fromVersion: number, toVersion: number): Promise<MigrationResult> {
    const result: MigrationResult = {
      success: true,
      fromVersion,
      toVersion,
      appliedMigrations: [],
      errors: []
    };

    try {
      // Begin transaction
      const transaction = db.transaction(() => {
        for (let version = fromVersion + 1; version <= toVersion; version++) {
          const schema = ALL_SCHEMAS.find(s => s.version === version);
          if (!schema) {
            throw new Error(`Schema version ${version} not found`);
          }

          this.applySchema(db, version);
          this.setVersion(db, version);
          result.appliedMigrations.push(`Migration to v${version}`);
        }
      });

      transaction();
    } catch (error) {
      result.success = false;
      result.errors.push(error instanceof Error ? error.message : 'Migration failed');
    }

    return result;
  }

  /**
   * Apply a specific schema version
   */
  private static applySchema(db: any, version: number): void {
    const schema = ALL_SCHEMAS.find(s => s.version === version);
    if (!schema) {
      throw new Error(`Schema version ${version} not found`);
    }

    // Create tables
    for (const table of schema.tables) {
      db.exec(table.sql);
    }

    // Create indexes
    for (const index of schema.indexes) {
      const uniqueClause = index.unique ? 'UNIQUE ' : '';
      const sql = `CREATE ${uniqueClause}INDEX IF NOT EXISTS ${index.name} ON ${index.table} (${index.columns.join(', ')})`;
      db.exec(sql);
    }
  }

  /**
   * Create the schema version tracking table
   */
  private static createSchemaVersionTable(db: any): void {
    db.exec(`
      CREATE TABLE IF NOT EXISTS ${this.SCHEMA_VERSION_TABLE} (
        version INTEGER PRIMARY KEY,
        applied_at INTEGER NOT NULL,
        description TEXT
      )
    `);
  }

  /**
   * Get the current schema version
   */
  private static getCurrentVersion(db: any): number {
    try {
      const stmt = db.prepare(`SELECT MAX(version) as version FROM ${this.SCHEMA_VERSION_TABLE}`);
      const result = stmt.get() as { version: number | null };
      return result.version || 0;
    } catch {
      return 0;
    }
  }

  /**
   * Set the current schema version
   */
  private static setVersion(db: any, version: number): void {
    const stmt = db.prepare(`
      INSERT OR REPLACE INTO ${this.SCHEMA_VERSION_TABLE} (version, applied_at, description)
      VALUES (?, ?, ?)
    `);
    stmt.run(version, Date.now(), `Schema version ${version}`);
  }

  /**
   * Validate database schema integrity
   */
  static async validateSchema(): Promise<Result<boolean>> {
    return withDatabase(async (db) => {
      try {
        const currentVersion = this.getCurrentVersion(db);
        const schema = ALL_SCHEMAS.find(s => s.version === currentVersion);
        
        if (!schema) {
          throw new Error(`Current schema version ${currentVersion} not found`);
        }

        // Check that all tables exist
        for (const table of schema.tables) {
          const stmt = db.prepare(`
            SELECT name FROM sqlite_master 
            WHERE type='table' AND name=?
          `);
          const result = stmt.get(table.name);
          if (!result) {
            throw new Error(`Table ${table.name} is missing`);
          }
        }

        // Check that all indexes exist
        for (const index of schema.indexes) {
          const stmt = db.prepare(`
            SELECT name FROM sqlite_master 
            WHERE type='index' AND name=?
          `);
          const result = stmt.get(index.name);
          if (!result) {
            throw new Error(`Index ${index.name} is missing`);
          }
        }

        return true;
      } catch (error) {
        throw error;
      }
    });
  }

  /**
   * Get database statistics
   */
  static async getDatabaseStats(): Promise<Result<{
    version: number;
    tables: Array<{ name: string; rowCount: number }>;
    totalSize: number;
    pageSize: number;
    pageCount: number;
  }>> {
    return withDatabase(async (db) => {
      const version = this.getCurrentVersion(db);
      
      // Get table statistics
      const tablesStmt = db.prepare(`
        SELECT name FROM sqlite_master 
        WHERE type='table' AND name NOT LIKE 'sqlite_%'
      `);
      const tableNames = tablesStmt.all() as Array<{ name: string }>;
      
      const tables = tableNames.map(({ name }) => {
        const countStmt = db.prepare(`SELECT COUNT(*) as count FROM ${name}`);
        const { count } = countStmt.get() as { count: number };
        return { name, rowCount: count };
      });

      // Get database size info
      const pageSizeStmt = db.prepare('PRAGMA page_size');
      const pageCountStmt = db.prepare('PRAGMA page_count');
      
      const pageSize = (pageSizeStmt.get() as { page_size: number }).page_size;
      const pageCount = (pageCountStmt.get() as { page_count: number }).page_count;
      const totalSize = pageSize * pageCount;

      return {
        version,
        tables,
        totalSize,
        pageSize,
        pageCount
      };
    });
  }

  /**
   * Backup database to a file
   */
  static async backup(backupPath: string): Promise<Result<void>> {
    return withDatabase(async (db) => {
      try {
        await db.backup(backupPath);
      } catch (error) {
        throw error;
      }
    });
  }

  /**
   * Vacuum database to reclaim space and optimize
   */
  static async vacuum(): Promise<Result<void>> {
    return withDatabase(async (db) => {
      try {
        db.exec('VACUUM');
      } catch (error) {
        throw error;
      }
    });
  }

  /**
   * Analyze database to update query planner statistics
   */
  static async analyze(): Promise<Result<void>> {
    return withDatabase(async (db) => {
      try {
        db.exec('ANALYZE');
      } catch (error) {
        throw error;
      }
    });
  }
}