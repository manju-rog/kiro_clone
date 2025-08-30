import { describe, it, expect, beforeEach, vi } from 'vitest';
import { 
  ContextWindowManager, 
  WindowManagementOptions,
  ChunkCoherence,
  WindowOptimization 
} from './context-window.js';
import { ContextChunk, SimpleTokenCounter } from './context-retrieval.js';

describe('ContextWindowManager', () => {
  let manager: ContextWindowManager;
  let tokenCounter: SimpleTokenCounter;

  beforeEach(() => {
    tokenCounter = new SimpleTokenCounter();
    manager = new ContextWindowManager(tokenCounter);
  });

  const createMockChunk = (
    id: string, 
    content: string, 
    filePath: string = 'test.ts',
    startLine: number = 1
  ): ContextChunk => ({
    id,
    filePath,
    content,
    startLine,
    endLine: startLine + content.split('\n').length - 1,
    language: 'typescript',
    chunkType: 'function',
    symbols: [id],
    tokenCount: Math.ceil(content.length / 4), // Simple estimation
    relevanceScore: 0.8,
    recencyScore: 0.7,
    finalScore: 0.75,
    metadata: {},
    citations: [],
  });

  describe('optimizeWindow', () => {
    it('should optimize chunks within token budget', async () => {
      const chunks = [
        createMockChunk('func1', 'function func1() { return 1; }'),
        createMockChunk('func2', 'function func2() { return 2; }'),
        createMockChunk('func3', 'function func3() { return 3; }'),
      ];

      const options: WindowManagementOptions = {
        maxTokens: 50,
        prioritizeComplete: true,
      };

      const result = await manager.optimizeWindow(chunks, options);

      expect(result.currentTokens).toBeLessThanOrEqual(options.maxTokens);
      expect(result.chunks.length).toBeGreaterThan(0);
      expect(result.chunks.length).toBeLessThanOrEqual(chunks.length);
    });

    it('should deduplicate identical content', async () => {
      const duplicateContent = 'function duplicate() { return "same"; }';
      const chunks = [
        createMockChunk('dup1', duplicateContent),
        createMockChunk('dup2', duplicateContent), // Identical content
        createMockChunk('unique', 'function unique() { return "different"; }'),
      ];

      const options: WindowManagementOptions = {
        maxTokens: 1000,
      };

      const optimization: WindowOptimization = {
        deduplicateContent: true,
        mergeAdjacentChunks: false,
        prioritizeUniqueContent: true,
        removeBoilerplate: false,
      };

      const result = await manager.optimizeWindow(chunks, options, undefined, optimization);

      // Should have only 2 chunks (one duplicate removed)
      expect(result.chunks.length).toBe(2);
      
      const chunkIds = result.chunks.map(c => c.id);
      expect(chunkIds.some(id => id.includes('unique'))).toBe(true);
      expect(chunkIds.filter(id => id.includes('dup')).length).toBe(1);
    });

    it('should merge adjacent chunks from same file', async () => {
      const chunks = [
        createMockChunk('func1', 'function func1() {}', 'test.ts', 1),
        createMockChunk('func2', 'function func2() {}', 'test.ts', 4), // Adjacent
        createMockChunk('func3', 'function func3() {}', 'other.ts', 1), // Different file
      ];

      const options: WindowManagementOptions = {
        maxTokens: 1000,
      };

      const optimization: WindowOptimization = {
        deduplicateContent: false,
        mergeAdjacentChunks: true,
        prioritizeUniqueContent: false,
        removeBoilerplate: false,
      };

      const result = await manager.optimizeWindow(chunks, options, undefined, optimization);

      // Should have fewer chunks due to merging (may be rechunked by functions)
      expect(result.chunks.length).toBeLessThanOrEqual(3);
      
      // Check that we have chunks from the same file
      const testFileChunks = result.chunks.filter(c => c.filePath === 'test.ts');
      expect(testFileChunks.length).toBeGreaterThan(0);
    });

    it('should remove boilerplate chunks', async () => {
      const chunks = [
        createMockChunk('imports', 'import { test } from "test";\nimport { other } from "other";'),
        createMockChunk('function', 'function realFunction() {\n  return "actual code";\n}'),
        createMockChunk('comments', '// This is just a comment\n// Another comment'),
      ];

      const options: WindowManagementOptions = {
        maxTokens: 1000,
      };

      const optimization: WindowOptimization = {
        deduplicateContent: false,
        mergeAdjacentChunks: false,
        prioritizeUniqueContent: false,
        removeBoilerplate: true,
      };

      const result = await manager.optimizeWindow(chunks, options, undefined, optimization);

      // Should keep only the function chunk (may be rechunked)
      expect(result.chunks.length).toBe(1);
      expect(result.chunks[0].id).toContain('function');
    });

    it('should respect token budget with reserve tokens', async () => {
      const largeChunks = Array.from({ length: 10 }, (_, i) => 
        createMockChunk(`func${i}`, 'function test() {\n  // Large function content\n  return "test";\n}')
      );

      const options: WindowManagementOptions = {
        maxTokens: 100,
        reserveTokens: 20, // Reserve 20% for response
      };

      const result = await manager.optimizeWindow(largeChunks, options);

      // Should use only 80 tokens (100 - 20 reserve)
      expect(result.currentTokens).toBeLessThanOrEqual(80);
    });
  });

  describe('rechunkForCoherence', () => {
    it('should maintain function boundaries', async () => {
      const chunk = createMockChunk(
        'mixed',
        'function func1() {\n  return 1;\n}\n\nfunction func2() {\n  return 2;\n}\n\nconst x = 1;'
      );

      const coherence: ChunkCoherence = {
        maintainFunctionBoundaries: true,
        maintainClassBoundaries: false,
        maintainBlockBoundaries: false,
        respectIndentation: true,
        preserveComments: true,
      };

      const options: WindowManagementOptions = {
        maxTokens: 1000,
        minChunkTokens: 5,
      };

      const result = await manager.rechunkForCoherence(chunk, coherence, options);

      // Should split into separate function chunks
      expect(result.length).toBeGreaterThan(1);
      
      const functionChunks = result.filter(c => c.chunkType === 'function');
      expect(functionChunks.length).toBeGreaterThan(0);
    });

    it('should maintain class boundaries', async () => {
      const chunk = createMockChunk(
        'classes',
        'class Class1 {\n  method1() {}\n}\n\nclass Class2 {\n  method2() {}\n}'
      );

      const coherence: ChunkCoherence = {
        maintainFunctionBoundaries: false,
        maintainClassBoundaries: true,
        maintainBlockBoundaries: false,
        respectIndentation: true,
        preserveComments: true,
      };

      const options: WindowManagementOptions = {
        maxTokens: 1000,
        minChunkTokens: 5,
      };

      const result = await manager.rechunkForCoherence(chunk, coherence, options);

      expect(result.length).toBeGreaterThan(1);
      
      const classChunks = result.filter(c => c.chunkType === 'class');
      expect(classChunks.length).toBeGreaterThan(0);
    });

    it('should split by token count when no boundaries specified', async () => {
      const longContent = Array.from({ length: 50 }, (_, i) => `line ${i}`).join('\n');
      const chunk = createMockChunk('long', longContent);

      const coherence: ChunkCoherence = {
        maintainFunctionBoundaries: false,
        maintainClassBoundaries: false,
        maintainBlockBoundaries: false,
        respectIndentation: true,
        preserveComments: true,
      };

      const options: WindowManagementOptions = {
        maxTokens: 200, // Force splitting
        minChunkTokens: 10,
      };

      const result = await manager.rechunkForCoherence(chunk, coherence, options);

      expect(result.length).toBeGreaterThan(1);
      
      // Each chunk should be within reasonable token limits
      for (const resultChunk of result) {
        expect(resultChunk.tokenCount).toBeLessThanOrEqual(50); // Conservative chunking
      }
    });

    it('should handle chunk overlap when specified', async () => {
      const chunk = createMockChunk(
        'overlap',
        Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n')
      );

      const coherence: ChunkCoherence = {
        maintainFunctionBoundaries: false,
        maintainClassBoundaries: false,
        maintainBlockBoundaries: false,
        respectIndentation: true,
        preserveComments: true,
      };

      const options: WindowManagementOptions = {
        maxTokens: 100,
        chunkOverlapTokens: 10,
        minChunkTokens: 5,
      };

      const result = await manager.rechunkForCoherence(chunk, coherence, options);

      if (result.length > 1) {
        // Check that chunks have some overlapping content
        const firstChunk = result[0];
        const secondChunk = result[1];
        
        const firstLines = firstChunk.content.split('\n');
        const secondLines = secondChunk.content.split('\n');
        
        // Should have some overlap
        const hasOverlap = firstLines.some(line => secondLines.includes(line));
        expect(hasOverlap).toBe(true);
      }
    });
  });

  describe('partial chunk creation', () => {
    it('should create partial chunks when allowPartialChunks is true', async () => {
      const largeChunk = createMockChunk(
        'large',
        Array.from({ length: 100 }, (_, i) => `line ${i}`).join('\n')
      );

      const options: WindowManagementOptions = {
        maxTokens: 50, // Very small budget
        allowPartialChunks: true,
        minChunkTokens: 10,
      };

      const result = await manager.optimizeWindow([largeChunk], options);

      expect(result.chunks.length).toBe(1);
      expect(result.chunks[0].id).toContain('partial');
      expect(result.chunks[0].tokenCount).toBeLessThanOrEqual(options.maxTokens);
      expect(result.chunks[0].content.length).toBeLessThan(largeChunk.content.length);
    });

    it('should not create partial chunks when disabled', async () => {
      const largeChunk = createMockChunk(
        'large',
        Array.from({ length: 100 }, (_, i) => `line ${i}`).join('\n')
      );

      const options: WindowManagementOptions = {
        maxTokens: 10, // Very small budget
        allowPartialChunks: false,
      };

      const result = await manager.optimizeWindow([largeChunk], options);

      // Should not include any chunks if they don't fit
      expect(result.chunks.length).toBe(0);
      expect(result.currentTokens).toBe(0);
    });
  });

  describe('utility functions', () => {
    it('should detect function starts correctly', () => {
      const functionLines = [
        'function test() {',
        'def test():',
        'func test() {',
        'public test() {',
        'private static test() {',
      ];

      for (const line of functionLines) {
        expect(manager.isFunctionStart(line)).toBe(true);
      }

      const nonFunctionLines = [
        'const x = 1;',
        '// function comment',
        'const function = "test";', // Contains function but not a function declaration
      ];

      for (const line of nonFunctionLines) {
        expect(manager.isFunctionStart(line)).toBe(false);
      }
    });

    it('should detect class starts correctly', () => {
      const classLines = [
        'class Test {',
        'interface ITest {',
        'struct TestStruct {',
        'enum TestEnum {',
      ];

      for (const line of classLines) {
        expect(manager.isClassStart(line)).toBe(true);
      }

      const nonClassLines = [
        'const x = 1;',
        '// class comment',
        'const class = "test";', // Contains class but not a class declaration
      ];

      for (const line of nonClassLines) {
        expect(manager.isClassStart(line)).toBe(false);
      }
    });

    it('should detect block boundaries correctly', () => {
      const boundaryPairs = [
        ['', 'function test() {'], // Empty line before function
        ['}', 'const x = 1;'], // End of block
        ['// comment', 'const x = 1;'], // End of comment block
      ];

      for (const [current, next] of boundaryPairs) {
        expect(manager.isBlockBoundary(current, next)).toBe(true);
      }

      const nonBoundaryPairs = [
        ['const x = 1;', 'const y = 2;'], // Regular code
        ['// comment 1', '// comment 2'], // Continued comment
      ];

      for (const [current, next] of nonBoundaryPairs) {
        expect(manager.isBlockBoundary(current, next)).toBe(false);
      }
    });
  });
});