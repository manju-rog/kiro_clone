import Database from 'sqlite3';
import { VectorIndex, CodeChunk, SearchQuery, SearchResult, EmbeddingOptions } from './types.js';

export interface VectorStore {
  initialize(): Promise<void>;
  addChunk(chunk: CodeChunk): Promise<void>;
  addChunks(chunks: CodeChunk[]): Promise<void>;
  updateChunk(chunkId: string, chunk: CodeChunk): Promise<void>;
  removeChunk(chunkId: string): Promise<void>;
  removeChunksByFile(filePath: string): Promise<void>;
  searchSimilar(embedding: number[], limit: number, threshold: number): Promise<SearchResult[]>;
  getChunk(chunkId: string): Promise<CodeChunk | null>;
  getChunksByFile(filePath: string): Promise<CodeChunk[]>;
  getIndex(): Promise<VectorIndex>;
  close(): Promise<void>;
}

export class SQLiteVectorStore implements VectorStore {
  private db: Database.Database | null = null;
  private dbPath: string;
  private embeddingModel: string;
  private embeddingDimensions: number;

  constructor(dbPath: string, embeddingModel: string = 'text-embedding-3-small', embeddingDimensions: number = 1536) {
    this.dbPath = dbPath;
    this.embeddingModel = embeddingModel;
    this.embeddingDimensions = embeddingDimensions;
  }

  async initialize(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.db = new Database.Database(this.dbPath, (err) => {
        if (err) {
          reject(new Error(`Failed to open database: ${err.message}`));
          return;
        }

        // Load sqlite-vss extension
        this.db!.loadExtension('sqlite-vss', (err) => {
          if (err) {
            reject(new Error(`Failed to load sqlite-vss extension: ${err.message}`));
            return;
          }

          this.createTables()
            .then(() => resolve())
            .catch(reject);
        });
      });
    });
  }

  private async createTables(): Promise<void> {
    return new Promise((resolve, reject) => {
      const createChunksTable = `
        CREATE TABLE IF NOT EXISTS code_chunks (
          id TEXT PRIMARY KEY,
          file_path TEXT NOT NULL,
          content TEXT NOT NULL,
          start_line INTEGER NOT NULL,
          end_line INTEGER NOT NULL,
          language TEXT NOT NULL,
          chunk_type TEXT NOT NULL,
          symbols TEXT DEFAULT '[]',
          metadata TEXT DEFAULT '{}',
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
      `;

      const createVectorTable = `
        CREATE VIRTUAL TABLE IF NOT EXISTS chunk_embeddings USING vss0(
          embedding(${this.embeddingDimensions})
        );
      `;

      const createIndexes = `
        CREATE INDEX IF NOT EXISTS idx_chunks_file_path ON code_chunks(file_path);
        CREATE INDEX IF NOT EXISTS idx_chunks_language ON code_chunks(language);
        CREATE INDEX IF NOT EXISTS idx_chunks_type ON code_chunks(chunk_type);
        CREATE INDEX IF NOT EXISTS idx_chunks_updated ON code_chunks(updated_at);
      `;

      this.db!.exec(createChunksTable, (err) => {
        if (err) {
          reject(new Error(`Failed to create chunks table: ${err.message}`));
          return;
        }

        this.db!.exec(createVectorTable, (err) => {
          if (err) {
            reject(new Error(`Failed to create vector table: ${err.message}`));
            return;
          }

          this.db!.exec(createIndexes, (err) => {
            if (err) {
              reject(new Error(`Failed to create indexes: ${err.message}`));
              return;
            }
            resolve();
          });
        });
      });
    });
  }

  async addChunk(chunk: CodeChunk): Promise<void> {
    return new Promise((resolve, reject) => {
      const insertChunk = `
        INSERT OR REPLACE INTO code_chunks 
        (id, file_path, content, start_line, end_line, language, chunk_type, symbols, metadata, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;

      const now = new Date().toISOString();
      const values = [
        chunk.id,
        chunk.filePath,
        chunk.content,
        chunk.startLine,
        chunk.endLine,
        chunk.language,
        chunk.chunkType,
        JSON.stringify(chunk.symbols),
        JSON.stringify(chunk.metadata),
        chunk.createdAt.toISOString(),
        now
      ];

      this.db!.run(insertChunk, values, function(err) {
        if (err) {
          reject(new Error(`Failed to insert chunk: ${err.message}`));
          return;
        }

        // Insert embedding if available
        if (chunk.embedding) {
          const insertEmbedding = `INSERT OR REPLACE INTO chunk_embeddings(rowid, embedding) VALUES (?, ?)`;
          this.db!.run(insertEmbedding, [chunk.id, JSON.stringify(chunk.embedding)], function(err) {
            if (err) {
              reject(new Error(`Failed to insert embedding: ${err.message}`));
              return;
            }
            resolve();
          });
        } else {
          resolve();
        }
      });
    });
  }

  async addChunks(chunks: CodeChunk[]): Promise<void> {
    for (const chunk of chunks) {
      await this.addChunk(chunk);
    }
  }

  async updateChunk(chunkId: string, chunk: CodeChunk): Promise<void> {
    return this.addChunk({ ...chunk, id: chunkId });
  }

  async removeChunk(chunkId: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const deleteChunk = `DELETE FROM code_chunks WHERE id = ?`;
      const deleteEmbedding = `DELETE FROM chunk_embeddings WHERE rowid = ?`;

      this.db!.run(deleteChunk, [chunkId], (err) => {
        if (err) {
          reject(new Error(`Failed to delete chunk: ${err.message}`));
          return;
        }

        this.db!.run(deleteEmbedding, [chunkId], (err) => {
          if (err) {
            reject(new Error(`Failed to delete embedding: ${err.message}`));
            return;
          }
          resolve();
        });
      });
    });
  }

  async removeChunksByFile(filePath: string): Promise<void> {
    return new Promise((resolve, reject) => {
      // First get all chunk IDs for this file
      const getChunkIds = `SELECT id FROM code_chunks WHERE file_path = ?`;
      
      this.db!.all(getChunkIds, [filePath], (err, rows: any[]) => {
        if (err) {
          reject(new Error(`Failed to get chunk IDs: ${err.message}`));
          return;
        }

        const chunkIds = rows.map(row => row.id);
        
        // Delete chunks and embeddings
        const deleteChunks = `DELETE FROM code_chunks WHERE file_path = ?`;
        
        this.db!.run(deleteChunks, [filePath], (err) => {
          if (err) {
            reject(new Error(`Failed to delete chunks: ${err.message}`));
            return;
          }

          // Delete embeddings for these chunks
          if (chunkIds.length > 0) {
            const placeholders = chunkIds.map(() => '?').join(',');
            const deleteEmbeddings = `DELETE FROM chunk_embeddings WHERE rowid IN (${placeholders})`;
            
            this.db!.run(deleteEmbeddings, chunkIds, (err) => {
              if (err) {
                reject(new Error(`Failed to delete embeddings: ${err.message}`));
                return;
              }
              resolve();
            });
          } else {
            resolve();
          }
        });
      });
    });
  }

  async searchSimilar(embedding: number[], limit: number = 50, threshold: number = 0.7): Promise<SearchResult[]> {
    return new Promise((resolve, reject) => {
      const query = `
        SELECT 
          c.*,
          v.distance
        FROM chunk_embeddings v
        JOIN code_chunks c ON c.id = v.rowid
        WHERE v.embedding MATCH ?
        AND v.distance < ?
        ORDER BY v.distance
        LIMIT ?
      `;

      this.db!.all(query, [JSON.stringify(embedding), 1 - threshold, limit], (err, rows: any[]) => {
        if (err) {
          reject(new Error(`Failed to search similar chunks: ${err.message}`));
          return;
        }

        const results: SearchResult[] = rows.map(row => ({
          chunk: {
            id: row.id,
            filePath: row.file_path,
            content: row.content,
            startLine: row.start_line,
            endLine: row.end_line,
            language: row.language,
            chunkType: row.chunk_type as any,
            symbols: JSON.parse(row.symbols || '[]'),
            metadata: JSON.parse(row.metadata || '{}'),
            createdAt: new Date(row.created_at),
            updatedAt: new Date(row.updated_at),
          },
          score: 1 - row.distance,
          matchType: 'semantic' as const,
          highlights: [],
          citations: [{
            filePath: row.file_path,
            lineRange: {
              start: row.start_line,
              end: row.end_line,
            },
          }],
        }));

        resolve(results);
      });
    });
  }

  async getChunk(chunkId: string): Promise<CodeChunk | null> {
    return new Promise((resolve, reject) => {
      const query = `SELECT * FROM code_chunks WHERE id = ?`;
      
      this.db!.get(query, [chunkId], (err, row: any) => {
        if (err) {
          reject(new Error(`Failed to get chunk: ${err.message}`));
          return;
        }

        if (!row) {
          resolve(null);
          return;
        }

        const chunk: CodeChunk = {
          id: row.id,
          filePath: row.file_path,
          content: row.content,
          startLine: row.start_line,
          endLine: row.end_line,
          language: row.language,
          chunkType: row.chunk_type as any,
          symbols: JSON.parse(row.symbols || '[]'),
          metadata: JSON.parse(row.metadata || '{}'),
          createdAt: new Date(row.created_at),
          updatedAt: new Date(row.updated_at),
        };

        resolve(chunk);
      });
    });
  }

  async getChunksByFile(filePath: string): Promise<CodeChunk[]> {
    return new Promise((resolve, reject) => {
      const query = `SELECT * FROM code_chunks WHERE file_path = ? ORDER BY start_line`;
      
      this.db!.all(query, [filePath], (err, rows: any[]) => {
        if (err) {
          reject(new Error(`Failed to get chunks by file: ${err.message}`));
          return;
        }

        const chunks: CodeChunk[] = rows.map(row => ({
          id: row.id,
          filePath: row.file_path,
          content: row.content,
          startLine: row.start_line,
          endLine: row.end_line,
          language: row.language,
          chunkType: row.chunk_type as any,
          symbols: JSON.parse(row.symbols || '[]'),
          metadata: JSON.parse(row.metadata || '{}'),
          createdAt: new Date(row.created_at),
          updatedAt: new Date(row.updated_at),
        }));

        resolve(chunks);
      });
    });
  }

  async getIndex(): Promise<VectorIndex> {
    return new Promise((resolve, reject) => {
      const countQuery = `SELECT COUNT(*) as total FROM code_chunks`;
      const statsQuery = `
        SELECT 
          language,
          COUNT(*) as count
        FROM code_chunks 
        GROUP BY language
      `;

      this.db!.get(countQuery, [], (err, countRow: any) => {
        if (err) {
          reject(new Error(`Failed to get chunk count: ${err.message}`));
          return;
        }

        this.db!.all(statsQuery, [], (err, statsRows: any[]) => {
          if (err) {
            reject(new Error(`Failed to get chunk stats: ${err.message}`));
            return;
          }

          const chunksByLanguage: Record<string, string[]> = {};
          for (const row of statsRows) {
            chunksByLanguage[row.language] = []; // We'd need another query to get actual chunk IDs
          }

          const index: VectorIndex = {
            chunks: {}, // Would need to load all chunks for this
            chunksByFile: {}, // Would need to load all chunks for this
            chunksByLanguage,
            lastUpdated: new Date(),
            totalChunks: countRow.total,
            embeddingModel: this.embeddingModel,
            embeddingDimensions: this.embeddingDimensions,
          };

          resolve(index);
        });
      });
    });
  }

  async close(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!this.db) {
        resolve();
        return;
      }

      this.db.close((err) => {
        if (err) {
          reject(new Error(`Failed to close database: ${err.message}`));
          return;
        }
        this.db = null;
        resolve();
      });
    });
  }
}