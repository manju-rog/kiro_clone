import { describe, it, expect, beforeEach, vi } from 'vitest';
import { 
  ContextRetrievalEngine, 
  SimpleTokenCounter,
  ContextRetrievalOptions,
  ContextChunk,
  Citation
} from './context-retrieval.js';
import { HybridSearchEngine } from './hybrid-search.js';
import { SearchQuery, SearchResult, SymbolIndex } from './types.js';

// Mock implementations
class MockHybridSearchEngine implements HybridSearchEngine {
  private mockResults: SearchResult[] = [];

  setMockResults(results: SearchResult[]) {
    this.mockResults = results;
  }

  async search(query: SearchQuery): Promise<SearchResult[]> {
    return this.mockResults.slice(0, query.maxResults);
  }

  addSearchProvider(): void {}
  removeSearchProvider(): void {}
}

const createMockSymbolIndex = (): SymbolIndex => ({
  symbols: {
    'testFunction': {
      name: 'testFunction',
      type: 'function',
      range: { start: { line: 1, column: 0 }, end: { line: 10, column: 0 } },
      dependencies: ['helper'],
      references: ['caller'],
      children: [],
    },
    'helper': {
      name: 'helper',
      type: 'function',
      range: { start: { line: 15, column: 0 }, end: { line: 20, column: 0 } },
      dependencies: [],
      references: ['testFunction'],
      children: [],
    },
  },
  symbolsByFile: {
    'test.ts': ['testFunction', 'helper'],
  },
  symbolsByType: {
    'function': ['testFunction', 'helper'],
    'method': [],
    'class': [],
    'interface': [],
    'type': [],
    'variable': [],
    'constant': [],
    'import': [],
    'export': [],
    'module': [],
    'namespace': [],
    'enum': [],
    'struct': [],
    'trait': [],
    'impl': [],
  },
  dependencies: {
    'testFunction': ['helper'],
    'helper': [],
  },
  references: {
    'testFunction': ['caller'],
    'helper': ['testFunction'],
  },
  lastUpdated: new Date(),
});

const createMockSearchResult = (id: string, score: number = 0.8): SearchResult => ({
  chunk: {
    id,
    filePath: `test-${id}.ts`,
    content: `function ${id}() {\n  return "test";\n}`,
    startLine: 1,
    endLine: 3,
    language: 'typescript',
    chunkType: 'function',
    symbols: [id],
    metadata: {},
    createdAt: new Date('2024-01-01'),
    updatedAt: new Date('2024-01-15'),
  },
  score,
  matchType: 'semantic',
  highlights: [],
  citations: [{
    filePath: `test-${id}.ts`,
    lineRange: { start: 1, end: 3 },
  }],
});

describe('ContextRetrievalEngine', () => {
  let engine: ContextRetrievalEngine;
  let mockSearchEngine: MockHybridSearchEngine;
  let mockSymbolIndex: SymbolIndex;
  let tokenCounter: SimpleTokenCounter;

  beforeEach(() => {
    mockSearchEngine = new MockHybridSearchEngine();
    mockSymbolIndex = createMockSymbolIndex();
    tokenCounter = new SimpleTokenCounter();
    
    engine = new ContextRetrievalEngine(
      mockSearchEngine,
      mockSymbolIndex,
      tokenCounter
    );
  });

  describe('retrieveContext', () => {
    it('should retrieve and prioritize context chunks', async () => {
      const mockResults = [
        createMockSearchResult('func1', 0.9),
        createMockSearchResult('func2', 0.7),
        createMockSearchResult('func3', 0.8),
      ];
      mockSearchEngine.setMockResults(mockResults);

      const query: SearchQuery = {
        text: 'test function',
        semantic: true,
        maxResults: 10,
      };

      const options: ContextRetrievalOptions = {
        maxTokens: 1000,
        maxChunks: 5,
        prioritizeRelevance: true,
      };

      const result = await engine.retrieveContext(query, options);

      expect(result.chunks).toHaveLength(3);
      expect(result.currentTokens).toBeLessThanOrEqual(options.maxTokens);
      expect(result.citations).toHaveLength(6); // 2 citations per chunk
      
      // Should be sorted by final score (relevance prioritized)
      expect(result.chunks[0].relevanceScore).toBeGreaterThanOrEqual(
        result.chunks[1].relevanceScore
      );
    });

    it('should respect token budget', async () => {
      const mockResults = Array.from({ length: 10 }, (_, i) => 
        createMockSearchResult(`func${i}`, 0.8)
      );
      mockSearchEngine.setMockResults(mockResults);

      const query: SearchQuery = {
        text: 'test',
        maxResults: 20,
      };

      const options: ContextRetrievalOptions = {
        maxTokens: 100, // Very small budget
        maxChunks: 10,
      };

      const result = await engine.retrieveContext(query, options);

      expect(result.currentTokens).toBeLessThanOrEqual(options.maxTokens);
      expect(result.chunks.length).toBeLessThanOrEqual(10); // Should be limited by token budget
    });

    it('should prioritize recency when requested', async () => {
      const oldResult = createMockSearchResult('old', 0.9);
      oldResult.chunk.updatedAt = new Date('2023-01-01'); // Very old

      const newResult = createMockSearchResult('new', 0.7);
      newResult.chunk.updatedAt = new Date(); // Very recent

      mockSearchEngine.setMockResults([oldResult, newResult]);

      const query: SearchQuery = {
        text: 'test',
        maxResults: 10,
      };

      const options: ContextRetrievalOptions = {
        maxTokens: 1000,
        prioritizeRecency: true,
      };

      const result = await engine.retrieveContext(query, options);

      // With recency prioritization, newer chunk should score higher
      const newChunk = result.chunks.find(c => c.id === 'new');
      const oldChunk = result.chunks.find(c => c.id === 'old');

      expect(newChunk?.finalScore).toBeGreaterThan(oldChunk?.finalScore || 0);
    });

    it('should include symbol context when requested', async () => {
      const mockResults = [createMockSearchResult('testFunction', 0.9)];
      mockSearchEngine.setMockResults(mockResults);

      const query: SearchQuery = {
        text: 'testFunction',
        maxResults: 10,
      };

      const options: ContextRetrievalOptions = {
        maxTokens: 1000,
        includeSymbols: true,
      };

      const result = await engine.retrieveContext(query, options);

      expect(result.chunks).toHaveLength(1);
      const chunk = result.chunks[0];
      
      // Should include related symbols (dependencies and references)
      expect(chunk.symbols).toContain('testFunction');
      expect(chunk.metadata.relatedSymbols).toBeGreaterThan(0);
    });

    it('should include dependency context when requested', async () => {
      const mockResults = [createMockSearchResult('testFunction', 0.9)];
      mockSearchEngine.setMockResults(mockResults);

      const query: SearchQuery = {
        text: 'testFunction',
        maxResults: 10,
      };

      const options: ContextRetrievalOptions = {
        maxTokens: 1000,
        includeDependencies: true,
      };

      const result = await engine.retrieveContext(query, options);

      expect(result.chunks).toHaveLength(1);
      const chunk = result.chunks[0];
      
      expect(chunk.metadata.dependencies).toBeDefined();
      expect(Array.isArray(chunk.metadata.dependencies)).toBe(true);
    });

    it('should filter chunks by minimum size', async () => {
      const smallResult = createMockSearchResult('small', 0.9);
      smallResult.chunk.content = 'x'; // Very small content

      const largeResult = createMockSearchResult('large', 0.8);
      largeResult.chunk.content = 'function large() {\n  // This is a larger function\n  return "test";\n}';

      mockSearchEngine.setMockResults([smallResult, largeResult]);

      const query: SearchQuery = {
        text: 'test',
        maxResults: 10,
      };

      const options: ContextRetrievalOptions = {
        maxTokens: 1000,
        minChunkSize: 10, // Minimum 10 tokens
      };

      const result = await engine.retrieveContext(query, options);

      // Should only include the large chunk
      expect(result.chunks).toHaveLength(1);
      expect(result.chunks[0].id).toBe('large');
    });
  });

  describe('citation generation', () => {
    it('should generate proper citations with action types', async () => {
      const mockResults = [createMockSearchResult('func1', 0.9)];
      mockSearchEngine.setMockResults(mockResults);

      const query: SearchQuery = {
        text: 'test',
        maxResults: 10,
      };

      const options: ContextRetrievalOptions = {
        maxTokens: 1000,
      };

      const result = await engine.retrieveContext(query, options);

      expect(result.citations).toHaveLength(2); // Chunk citation + file citation
      
      const chunkCitation = result.citations.find(c => c.actionType === 'open_file' && c.lineRange.end !== -1);
      const fileCitation = result.citations.find(c => c.actionType === 'open_file' && c.lineRange.end === -1);

      expect(chunkCitation).toBeDefined();
      expect(chunkCitation?.lineRange.start).toBe(1);
      expect(chunkCitation?.lineRange.end).toBe(3);

      expect(fileCitation).toBeDefined();
      expect(fileCitation?.lineRange.start).toBe(1);
      expect(fileCitation?.lineRange.end).toBe(-1);
    });

    it('should include metadata in citations', async () => {
      const mockResults = [createMockSearchResult('func1', 0.9)];
      mockSearchEngine.setMockResults(mockResults);

      const query: SearchQuery = {
        text: 'test',
        maxResults: 10,
      };

      const options: ContextRetrievalOptions = {
        maxTokens: 1000,
      };

      const result = await engine.retrieveContext(query, options);

      const citation = result.citations.find(c => c.lineRange.end !== -1);
      expect(citation?.metadata).toBeDefined();
      expect(citation?.metadata?.chunkType).toBe('function');
      expect(citation?.metadata?.relevanceScore).toBeDefined();
      expect(citation?.metadata?.finalScore).toBeDefined();
    });
  });

  describe('scoring and prioritization', () => {
    it('should calculate locality scores correctly', async () => {
      const samePathResult = createMockSearchResult('same', 0.8);
      samePathResult.chunk.filePath = 'src/utils/helper.ts';

      const differentPathResult = createMockSearchResult('different', 0.8);
      differentPathResult.chunk.filePath = 'tests/unit/test.ts';

      mockSearchEngine.setMockResults([samePathResult, differentPathResult]);

      const query: SearchQuery = {
        text: 'test',
        filePattern: 'src/utils/**',
        maxResults: 10,
      };

      const options: ContextRetrievalOptions = {
        maxTokens: 1000,
      };

      const result = await engine.retrieveContext(query, options);

      // Chunk from same path should score higher
      const sameChunk = result.chunks.find(c => c.id === 'same');
      const differentChunk = result.chunks.find(c => c.id === 'different');

      expect(sameChunk?.finalScore).toBeGreaterThan(differentChunk?.finalScore || 0);
    });

    it('should calculate symbol scores correctly', async () => {
      const exactMatchResult = createMockSearchResult('exactMatch', 0.8);
      exactMatchResult.chunk.symbols = ['testFunction'];

      const partialMatchResult = createMockSearchResult('partialMatch', 0.8);
      partialMatchResult.chunk.symbols = ['testFunctionHelper'];

      const noMatchResult = createMockSearchResult('noMatch', 0.8);
      noMatchResult.chunk.symbols = ['otherFunction'];

      mockSearchEngine.setMockResults([exactMatchResult, partialMatchResult, noMatchResult]);

      const query: SearchQuery = {
        text: 'testFunction',
        maxResults: 10,
      };

      const options: ContextRetrievalOptions = {
        maxTokens: 1000,
        includeSymbols: true,
      };

      const result = await engine.retrieveContext(query, options);

      const exactChunk = result.chunks.find(c => c.id === 'exactMatch');
      const partialChunk = result.chunks.find(c => c.id === 'partialMatch');
      const noMatchChunk = result.chunks.find(c => c.id === 'noMatch');

      expect(exactChunk?.finalScore).toBeGreaterThan(partialChunk?.finalScore || 0);
      expect(partialChunk?.finalScore).toBeGreaterThan(noMatchChunk?.finalScore || 0);
    });
  });
});

describe('SimpleTokenCounter', () => {
  let counter: SimpleTokenCounter;

  beforeEach(() => {
    counter = new SimpleTokenCounter();
  });

  it('should estimate tokens correctly', () => {
    const text = 'Hello world';
    const tokens = counter.estimateTokens(text);
    
    // Should be roughly text.length / 4
    expect(tokens).toBeCloseTo(text.length / 4, 0);
  });

  it('should handle empty text', () => {
    const tokens = counter.estimateTokens('');
    expect(tokens).toBe(0);
  });

  it('should handle long text', () => {
    const longText = 'a'.repeat(1000);
    const tokens = counter.estimateTokens(longText);
    expect(tokens).toBe(250); // 1000 / 4
  });

  it('should return same result for countTokens and estimateTokens', async () => {
    const text = 'function test() { return "hello"; }';
    const estimated = counter.estimateTokens(text);
    const counted = await counter.countTokens(text);
    
    expect(counted).toBe(estimated);
  });
});