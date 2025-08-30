import { 
  SearchQuery, 
  SearchResult, 
  CodeChunk, 
  VectorIndex, 
  SymbolIndex,
  ChunkingOptions,
  EmbeddingOptions,
  ASTParseResult 
} from './types.js';
import { VectorStore, SQLiteVectorStore } from './vector-store.js';
import { EmbeddingService, OpenAIEmbeddingService, MockEmbeddingService } from './embedding-service.js';
import { CodeChunker, LanguageAwareChunker } from './code-chunker.js';
import { HybridSearchEngine, createHybridSearchEngine } from './hybrid-search.js';
import { readFile } from 'fs/promises';
import { join } from 'path';

export interface SemanticSearchEngine {
  initialize(dbPath: string, embeddingOptions?: EmbeddingOptions): Promise<void>;
  indexFile(filePath: string, content: string, language: string, astResult?: ASTParseResult): Promise<void>;
  indexFiles(files: Array<{ filePath: string; content: string; language: string; astResult?: ASTParseResult }>): Promise<void>;
  removeFile(filePath: string): Promise<void>;
  search(query: SearchQuery): Promise<SearchResult[]>;
  getIndex(): Promise<VectorIndex>;
  close(): Promise<void>;
}

export class DefaultSemanticSearchEngine implements SemanticSearchEngine {
  private vectorStore: VectorStore | null = null;
  private embeddingService: EmbeddingService | null = null;
  private codeChunker: CodeChunker;
  private hybridSearch: HybridSearchEngine | null = null;
  private symbolIndex: SymbolIndex;
  private chunkingOptions: ChunkingOptions;

  constructor(
    symbolIndex: SymbolIndex,
    chunkingOptions?: ChunkingOptions,
    embeddingService?: EmbeddingService
  ) {
    this.symbolIndex = symbolIndex;
    this.codeChunker = new LanguageAwareChunker();
    this.chunkingOptions = {
      maxChunkSize: 1000,
      overlapSize: 100,
      respectLanguageBoundaries: true,
      includeContext: true,
      minChunkSize: 50,
      ...chunkingOptions,
    };
    
    if (embeddingService) {
      this.embeddingService = embeddingService;
    }
  }

  async initialize(dbPath: string, embeddingOptions?: EmbeddingOptions): Promise<void> {
    // Initialize vector store
    this.vectorStore = new SQLiteVectorStore(
      dbPath,
      embeddingOptions?.model || 'text-embedding-3-small',
      embeddingOptions?.dimensions || 1536
    );
    await this.vectorStore.initialize();

    // Initialize embedding service if not provided
    if (!this.embeddingService) {
      try {
        this.embeddingService = new OpenAIEmbeddingService();
        // Test the service with a simple embedding
        await this.embeddingService.generateEmbedding('test');
      } catch (error) {
        console.warn('OpenAI embedding service failed, falling back to mock service:', error);
        this.embeddingService = new MockEmbeddingService(embeddingOptions?.dimensions || 1536);
      }
    }

    // Initialize hybrid search
    this.hybridSearch = createHybridSearchEngine(
      this.vectorStore,
      this.embeddingService,
      this.symbolIndex
    );
  }

  async indexFile(filePath: string, content: string, language: string, astResult?: ASTParseResult): Promise<void> {
    if (!this.vectorStore || !this.embeddingService) {
      throw new Error('SemanticSearchEngine not initialized');
    }

    try {
      // Remove existing chunks for this file
      await this.vectorStore.removeChunksByFile(filePath);

      // Generate chunks
      const chunks = this.codeChunker.chunkFile(filePath, content, language, astResult, this.chunkingOptions);

      if (chunks.length === 0) {
        return;
      }

      // Generate embeddings for chunks
      const embeddedChunks = await this.embeddingService.embedChunks(chunks);

      // Store chunks in vector store
      await this.vectorStore.addChunks(embeddedChunks);

      console.log(`Indexed ${embeddedChunks.length} chunks for file: ${filePath}`);
    } catch (error) {
      console.error(`Failed to index file ${filePath}:`, error);
      throw error;
    }
  }

  async indexFiles(files: Array<{ filePath: string; content: string; language: string; astResult?: ASTParseResult }>): Promise<void> {
    if (!this.vectorStore || !this.embeddingService) {
      throw new Error('SemanticSearchEngine not initialized');
    }

    const allChunks: CodeChunk[] = [];

    // Generate all chunks first
    for (const file of files) {
      try {
        const chunks = this.codeChunker.chunkFile(
          file.filePath,
          file.content,
          file.language,
          file.astResult,
          this.chunkingOptions
        );
        allChunks.push(...chunks);
      } catch (error) {
        console.error(`Failed to chunk file ${file.filePath}:`, error);
      }
    }

    if (allChunks.length === 0) {
      return;
    }

    try {
      // Generate embeddings in batches
      const embeddedChunks = await this.embeddingService.embedChunks(allChunks);

      // Store all chunks
      await this.vectorStore.addChunks(embeddedChunks);

      console.log(`Indexed ${embeddedChunks.length} chunks from ${files.length} files`);
    } catch (error) {
      console.error('Failed to index files:', error);
      throw error;
    }
  }

  async removeFile(filePath: string): Promise<void> {
    if (!this.vectorStore) {
      throw new Error('SemanticSearchEngine not initialized');
    }

    await this.vectorStore.removeChunksByFile(filePath);
  }

  async search(query: SearchQuery): Promise<SearchResult[]> {
    if (!this.hybridSearch) {
      throw new Error('SemanticSearchEngine not initialized');
    }

    return this.hybridSearch.search(query);
  }

  async getIndex(): Promise<VectorIndex> {
    if (!this.vectorStore) {
      throw new Error('SemanticSearchEngine not initialized');
    }

    return this.vectorStore.getIndex();
  }

  async close(): Promise<void> {
    if (this.vectorStore) {
      await this.vectorStore.close();
      this.vectorStore = null;
    }
    this.embeddingService = null;
    this.hybridSearch = null;
  }
}

// Utility functions for creating and managing semantic search engines
export async function createSemanticSearchEngine(
  symbolIndex: SymbolIndex,
  dbPath: string,
  options?: {
    chunkingOptions?: ChunkingOptions;
    embeddingOptions?: EmbeddingOptions;
    embeddingService?: EmbeddingService;
  }
): Promise<SemanticSearchEngine> {
  const engine = new DefaultSemanticSearchEngine(
    symbolIndex,
    options?.chunkingOptions,
    options?.embeddingService
  );
  
  await engine.initialize(dbPath, options?.embeddingOptions);
  return engine;
}

export async function indexRepository(
  engine: SemanticSearchEngine,
  rootPath: string,
  files: Array<{ relativePath: string; language: string; astResult?: ASTParseResult }>
): Promise<void> {
  const filesToIndex = [];

  for (const file of files) {
    try {
      const fullPath = join(rootPath, file.relativePath);
      const content = await readFile(fullPath, 'utf-8');
      
      filesToIndex.push({
        filePath: file.relativePath,
        content,
        language: file.language,
        astResult: file.astResult,
      });
    } catch (error) {
      console.error(`Failed to read file ${file.relativePath}:`, error);
    }
  }

  await engine.indexFiles(filesToIndex);
}
