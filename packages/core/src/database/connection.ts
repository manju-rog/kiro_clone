// Database connection management with pooling
import type { Result } from '../types/index.js';

// Dynamic import for better-sqlite3 to handle optional dependency
let Database: any;
try {
  Database = (await import('better-sqlite3')).default;
} catch (error) {
  console.warn('better-sqlite3 not available, database functionality will be limited');
}

export interface DatabaseConfig {
  path: string;
  readonly?: boolean;
  memory?: boolean;
  timeout?: number;
  verbose?: boolean;
  fileMustExist?: boolean;
}

export interface ConnectionPoolConfig {
  maxConnections: number;
  idleTimeoutMs: number;
  acquireTimeoutMs: number;
}

export interface PooledConnection {
  db: any; // Database.Database when available
  inUse: boolean;
  lastUsed: Date;
  id: string;
}

export class DatabaseConnectionPool {
  private connections: Map<string, PooledConnection> = new Map();
  private config: DatabaseConfig;
  private poolConfig: ConnectionPoolConfig;
  private cleanupInterval?: NodeJS.Timeout;

  constructor(config: DatabaseConfig, poolConfig: ConnectionPoolConfig = {
    maxConnections: 10,
    idleTimeoutMs: 300000, // 5 minutes
    acquireTimeoutMs: 10000 // 10 seconds
  }) {
    this.config = config;
    this.poolConfig = poolConfig;
    this.startCleanupTimer();
  }

  async acquire(): Promise<Result<any>> {
    try {
      // Try to find an available connection
      for (const [id, conn] of this.connections) {
        if (!conn.inUse) {
          conn.inUse = true;
          conn.lastUsed = new Date();
          return { success: true, data: conn.db };
        }
      }

      // Create new connection if under limit
      if (this.connections.size < this.poolConfig.maxConnections) {
        const db = this.createConnection();
        const id = `conn_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        
        this.connections.set(id, {
          db,
          inUse: true,
          lastUsed: new Date(),
          id
        });

        return { success: true, data: db };
      }

      // Wait for a connection to become available
      const startTime = Date.now();
      while (Date.now() - startTime < this.poolConfig.acquireTimeoutMs) {
        for (const [id, conn] of this.connections) {
          if (!conn.inUse) {
            conn.inUse = true;
            conn.lastUsed = new Date();
            return { success: true, data: conn.db };
          }
        }
        await new Promise(resolve => setTimeout(resolve, 10));
      }

      return {
        success: false,
        error: new Error('Failed to acquire database connection: timeout')
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error : new Error('Unknown error acquiring connection')
      };
    }
  }

  release(db: any): void {
    for (const [id, conn] of this.connections) {
      if (conn.db === db) {
        conn.inUse = false;
        conn.lastUsed = new Date();
        break;
      }
    }
  }

  async close(): Promise<void> {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
    }

    for (const [id, conn] of this.connections) {
      try {
        conn.db.close();
      } catch (error) {
        console.warn(`Error closing database connection ${id}:`, error);
      }
    }
    
    this.connections.clear();
  }

  getStats(): {
    total: number;
    inUse: number;
    idle: number;
  } {
    let inUse = 0;
    let idle = 0;

    for (const conn of this.connections.values()) {
      if (conn.inUse) {
        inUse++;
      } else {
        idle++;
      }
    }

    return {
      total: this.connections.size,
      inUse,
      idle
    };
  }

  private createConnection(): any {
    if (!Database) {
      throw new Error('better-sqlite3 not available. Please install it to use database functionality.');
    }
    const dbPath = this.config.memory ? ':memory:' : this.config.path;
    
    const db = new Database(dbPath, {
      readonly: this.config.readonly || false,
      fileMustExist: this.config.fileMustExist || false,
      timeout: this.config.timeout || 5000,
      verbose: this.config.verbose ? console.log : undefined
    });

    // Enable WAL mode for better concurrency
    if (!this.config.readonly && !this.config.memory) {
      db.pragma('journal_mode = WAL');
      db.pragma('synchronous = NORMAL');
      db.pragma('cache_size = 1000');
      db.pragma('temp_store = memory');
      db.pragma('mmap_size = 268435456'); // 256MB
    }

    // Enable foreign keys
    db.pragma('foreign_keys = ON');

    return db;
  }

  private startCleanupTimer(): void {
    this.cleanupInterval = setInterval(() => {
      this.cleanupIdleConnections();
    }, 60000); // Check every minute
  }

  private cleanupIdleConnections(): void {
    const now = new Date();
    const toRemove: string[] = [];

    for (const [id, conn] of this.connections) {
      if (!conn.inUse && 
          now.getTime() - conn.lastUsed.getTime() > this.poolConfig.idleTimeoutMs) {
        toRemove.push(id);
      }
    }

    for (const id of toRemove) {
      const conn = this.connections.get(id);
      if (conn) {
        try {
          conn.db.close();
        } catch (error) {
          console.warn(`Error closing idle connection ${id}:`, error);
        }
        this.connections.delete(id);
      }
    }
  }
}

// Singleton connection pool instance
let globalPool: DatabaseConnectionPool | null = null;

export function initializeDatabase(config: DatabaseConfig, poolConfig?: ConnectionPoolConfig): void {
  if (globalPool) {
    globalPool.close();
  }
  globalPool = new DatabaseConnectionPool(config, poolConfig);
}

export async function getDatabase(): Promise<Result<any>> {
  if (!globalPool) {
    return {
      success: false,
      error: new Error('Database not initialized. Call initializeDatabase() first.')
    };
  }
  return globalPool.acquire();
}

export function releaseDatabase(db: any): void {
  if (globalPool) {
    globalPool.release(db);
  }
}

export async function closeDatabase(): Promise<void> {
  if (globalPool) {
    await globalPool.close();
    globalPool = null;
  }
}

export function getDatabaseStats(): {
  total: number;
  inUse: number;
  idle: number;
} | null {
  return globalPool?.getStats() || null;
}

// Helper function to execute queries with automatic connection management
export async function withDatabase<T>(
  operation: (db: any) => T | Promise<T>
): Promise<Result<T>> {
  const dbResult = await getDatabase();
  if (!dbResult.success) {
    return dbResult;
  }

  try {
    const result = await operation(dbResult.data);
    return { success: true, data: result };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error : new Error('Database operation failed')
    };
  } finally {
    releaseDatabase(dbResult.data);
  }
}