import { OpenAI } from 'openai';
import { CodeChunk, EmbeddingOptions } from './types.js';

export interface EmbeddingService {
  generateEmbedding(text: string, options?: EmbeddingOptions): Promise<number[]>;
  generateEmbeddings(texts: string[], options?: EmbeddingOptions): Promise<number[][]>;
  embedChunk(chunk: CodeChunk, options?: EmbeddingOptions): Promise<CodeChunk>;
  embedChunks(chunks: CodeChunk[], options?: EmbeddingOptions): Promise<CodeChunk[]>;
}

export class OpenAIEmbeddingService implements EmbeddingService {
  private client: OpenAI;
  private defaultOptions: EmbeddingOptions = {
    model: 'text-embedding-3-small',
    batchSize: 100,
    timeout: 30000,
  };

  constructor(apiKey?: string) {
    this.client = new OpenAI({
      apiKey: apiKey || process.env['OPENAI_API_KEY'],
    });
  }

  async generateEmbedding(text: string, options?: EmbeddingOptions): Promise<number[]> {
    const opts = { ...this.defaultOptions, ...options };
    
    try {
      const createParams: any = {
        model: opts.model,
        input: this.preprocessText(text),
      };
      
      if (opts.dimensions) {
        createParams.dimensions = opts.dimensions;
      }
      
      const response = await this.client.embeddings.create(createParams);

      return response.data[0]?.embedding || [];
    } catch (error) {
      throw new Error(`Failed to generate embedding: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  async generateEmbeddings(texts: string[], options?: EmbeddingOptions): Promise<number[][]> {
    const opts = { ...this.defaultOptions, ...options };
    const embeddings: number[][] = [];
    
    // Process in batches to avoid API limits
    for (let i = 0; i < texts.length; i += opts.batchSize) {
      const batch = texts.slice(i, i + opts.batchSize);
      const batchEmbeddings = await this.generateBatchEmbeddings(batch, opts);
      embeddings.push(...batchEmbeddings);
    }
    
    return embeddings;
  }

  private async generateBatchEmbeddings(texts: string[], options: EmbeddingOptions): Promise<number[][]> {
    try {
      const preprocessedTexts = texts.map(text => this.preprocessText(text));
      
      const createParams: any = {
        model: options.model,
        input: preprocessedTexts,
      };
      
      if (options.dimensions) {
        createParams.dimensions = options.dimensions;
      }
      
      const response = await this.client.embeddings.create(createParams);

      return response.data.map(item => item.embedding);
    } catch (error) {
      throw new Error(`Failed to generate batch embeddings: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  async embedChunk(chunk: CodeChunk, options?: EmbeddingOptions): Promise<CodeChunk> {
    const text = this.prepareChunkForEmbedding(chunk);
    const embedding = await this.generateEmbedding(text, options);
    
    return {
      ...chunk,
      embedding,
      updatedAt: new Date(),
    };
  }

  async embedChunks(chunks: CodeChunk[], options?: EmbeddingOptions): Promise<CodeChunk[]> {
    const texts = chunks.map(chunk => this.prepareChunkForEmbedding(chunk));
    const embeddings = await this.generateEmbeddings(texts, options);
    
    return chunks.map((chunk, index) => ({
      ...chunk,
      embedding: embeddings[index],
      updatedAt: new Date(),
    }));
  }

  private prepareChunkForEmbedding(chunk: CodeChunk): string {
    // Create a rich text representation for embedding
    const parts: string[] = [];
    
    // Add language context
    parts.push(`Language: ${chunk.language}`);
    
    // Add chunk type context
    parts.push(`Type: ${chunk.chunkType}`);
    
    // Add symbol context if available
    if (chunk.symbols.length > 0) {
      parts.push(`Symbols: ${chunk.symbols.join(', ')}`);
    }
    
    // Add file path context (just the filename to avoid overfitting to paths)
    const fileName = chunk.filePath.split('/').pop() || '';
    if (fileName) {
      parts.push(`File: ${fileName}`);
    }
    
    // Add the actual code content
    parts.push('Code:');
    parts.push(chunk.content);
    
    return parts.join('\n');
  }

  private preprocessText(text: string): string {
    // Clean up the text for better embeddings
    return text
      .trim()
      .replace(/\s+/g, ' ') // Normalize whitespace
      .substring(0, 8000); // Limit length to avoid token limits
  }
}

// Mock embedding service for testing
export class MockEmbeddingService implements EmbeddingService {
  private dimension: number;

  constructor(dimension: number = 1536) {
    this.dimension = dimension;
  }

  async generateEmbedding(text: string): Promise<number[]> {
    // Generate a deterministic but pseudo-random embedding based on text hash
    const hash = this.simpleHash(text);
    const embedding: number[] = [];
    
    for (let i = 0; i < this.dimension; i++) {
      const value = Math.sin(hash + i) * 0.5; // Values between -0.5 and 0.5
      embedding.push(value);
    }
    
    return embedding;
  }

  async generateEmbeddings(texts: string[]): Promise<number[][]> {
    return Promise.all(texts.map(text => this.generateEmbedding(text)));
  }

  async embedChunk(chunk: CodeChunk): Promise<CodeChunk> {
    const text = `${chunk.language} ${chunk.chunkType} ${chunk.content}`;
    const embedding = await this.generateEmbedding(text);
    
    return {
      ...chunk,
      embedding,
      updatedAt: new Date(),
    };
  }

  async embedChunks(chunks: CodeChunk[]): Promise<CodeChunk[]> {
    return Promise.all(chunks.map(chunk => this.embedChunk(chunk)));
  }

  private simpleHash(str: string): number {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32-bit integer
    }
    return Math.abs(hash);
  }
}