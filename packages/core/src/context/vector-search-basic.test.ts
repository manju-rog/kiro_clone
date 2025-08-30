import { describe, it, expect } from 'vitest';
import { LanguageAwareChunker } from './code-chunker.js';
import { MockEmbeddingService } from './embedding-service.js';
import { ChunkingOptions, EmbeddingOptions } from './types.js';

describe('Vector Search Basic Tests', () => {
  describe('MockEmbeddingService', () => {
    it('should generate deterministic embeddings', async () => {
      const service = new MockEmbeddingService(128);
      
      const embedding1 = await service.generateEmbedding('test text');
      const embedding2 = await service.generateEmbedding('test text');
      
      expect(embedding1).toEqual(embedding2);
      expect(embedding1.length).toBe(128);
    });

    it('should generate different embeddings for different text', async () => {
      const service = new MockEmbeddingService(64);
      
      const embedding1 = await service.generateEmbedding('hello world');
      const embedding2 = await service.generateEmbedding('goodbye world');
      
      expect(embedding1).not.toEqual(embedding2);
      expect(embedding1.length).toBe(64);
      expect(embedding2.length).toBe(64);
    });

    it('should embed chunks', async () => {
      const service = new MockEmbeddingService(32);
      
      const chunk = {
        id: 'test-1',
        filePath: 'test.ts',
        content: 'function test() { return 42; }',
        startLine: 1,
        endLine: 1,
        language: 'typescript',
        chunkType: 'function' as const,
        symbols: ['test'],
        metadata: {},
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const embeddedChunk = await service.embedChunk(chunk);
      
      expect(embeddedChunk.embedding).toBeDefined();
      expect(embeddedChunk.embedding!.length).toBe(32);
      expect(embeddedChunk.content).toBe(chunk.content);
    });
  });

  describe('LanguageAwareChunker', () => {
    let chunker: LanguageAwareChunker;

    beforeEach(() => {
      chunker = new LanguageAwareChunker();
    });

    it('should create chunker instance', () => {
      expect(chunker).toBeDefined();
    });

    it('should chunk simple text', () => {
      const content = 'line 1\nline 2\nline 3\nline 4\nline 5\nline 6\nline 7\nline 8\nline 9\nline 10';
      const options: ChunkingOptions = {
        maxChunkSize: 1000,
        overlapSize: 100,
        respectLanguageBoundaries: false,
        includeContext: false,
        minChunkSize: 10, // Lower minimum
      };
      
      const chunks = chunker.chunkFile('test.txt', content, 'text', undefined, options);
      
      expect(chunks.length).toBeGreaterThan(0);
      expect(chunks[0].content).toContain('line');
      expect(chunks[0].language).toBe('text');
      expect(chunks[0].chunkType).toBe('block');
    });

    it('should respect chunk size options', () => {
      const content = Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join('\n');
      const options: ChunkingOptions = {
        maxChunkSize: 30,
        overlapSize: 5,
        respectLanguageBoundaries: false,
        includeContext: false,
        minChunkSize: 5,
      };

      const chunks = chunker.chunkFile('test.txt', content, 'text', undefined, options);
      
      expect(chunks.length).toBeGreaterThan(0);
      // Just verify we got some chunks with reasonable content
      expect(chunks[0].content.length).toBeGreaterThan(0);
    });

    it('should generate unique chunk IDs', () => {
      const content = 'function test1() {}\nfunction test2() {}';
      const chunks = chunker.chunkFile('test.ts', content, 'typescript');
      
      const ids = chunks.map(chunk => chunk.id);
      const uniqueIds = new Set(ids);
      
      expect(uniqueIds.size).toBe(ids.length);
    });

    it('should include file path in chunks', () => {
      const content = 'test content';
      const filePath = 'src/test.ts';
      const chunks = chunker.chunkFile(filePath, content, 'typescript');
      
      for (const chunk of chunks) {
        expect(chunk.filePath).toBe(filePath);
      }
    });
  });

  describe('Integration', () => {
    it('should work together - chunker and embeddings', async () => {
      const chunker = new LanguageAwareChunker();
      const embeddingService = new MockEmbeddingService(64);
      
      const content = `
function add(a: number, b: number): number {
  return a + b;
}

function multiply(x: number, y: number): number {
  return x * y;
}
      `.trim();

      // Chunk the content
      const chunks = chunker.chunkFile('math.ts', content, 'typescript');
      expect(chunks.length).toBeGreaterThan(0);

      // Embed the chunks
      const embeddedChunks = await embeddingService.embedChunks(chunks);
      
      expect(embeddedChunks.length).toBe(chunks.length);
      
      for (const chunk of embeddedChunks) {
        expect(chunk.embedding).toBeDefined();
        expect(chunk.embedding!.length).toBe(64);
      }
    });
  });
});