import { describe, it, expect, beforeEach, vi } from 'vitest';
import { CitationManager, CitationAction, FilePreview, DiffPreview } from './citation-manager.js';
import { ContextChunk } from './context-retrieval.js';
import { readFile } from 'fs/promises';

// Mock fs/promises
vi.mock('fs/promises', () => ({
  readFile: vi.fn(),
}));

const mockReadFile = vi.mocked(readFile);

describe('CitationManager', () => {
  let manager: CitationManager;
  const rootPath = '/test/project';

  beforeEach(() => {
    manager = new CitationManager(rootPath);
    vi.clearAllMocks();
  });

  describe('executeAction', () => {
    describe('open_file action', () => {
      it('should open file and return preview', async () => {
        const fileContent = 'function test() {\n  return "hello";\n}';
        mockReadFile.mockResolvedValue(fileContent);

        const action: CitationAction = {
          type: 'open_file',
          filePath: 'src/test.ts',
          lineRange: { start: 1, end: 3 },
        };

        const result = await manager.executeAction(action) as FilePreview;

        expect(result.filePath).toBe('src/test.ts');
        expect(result.content).toBe(fileContent);
        expect(result.language).toBe('typescript');
        expect(result.lineCount).toBe(3);
        expect(result.highlightedLines).toEqual([1, 2, 3]);
      });

      it('should handle file without line range', async () => {
        const fileContent = 'console.log("hello");';
        mockReadFile.mockResolvedValue(fileContent);

        const action: CitationAction = {
          type: 'open_file',
          filePath: 'src/script.js',
        };

        const result = await manager.executeAction(action) as FilePreview;

        expect(result.filePath).toBe('src/script.js');
        expect(result.content).toBe(fileContent);
        expect(result.language).toBe('javascript');
        expect(result.highlightedLines).toBeUndefined();
      });

      it('should handle file read errors', async () => {
        mockReadFile.mockRejectedValue(new Error('File not found'));

        const action: CitationAction = {
          type: 'open_file',
          filePath: 'nonexistent.ts',
        };

        await expect(manager.executeAction(action)).rejects.toThrow(
          'Failed to open file nonexistent.ts'
        );
      });
    });

    describe('preview_diff action', () => {
      it('should generate diff preview', async () => {
        const originalContent = 'function old() {\n  return "old";\n}';
        const modifiedContent = 'function new() {\n  return "new";\n}';

        const action: CitationAction = {
          type: 'preview_diff',
          filePath: 'src/test.ts',
          metadata: {
            originalContent,
            modifiedContent,
          },
        };

        const result = await manager.executeAction(action) as DiffPreview;

        expect(result.filePath).toBe('src/test.ts');
        expect(result.originalContent).toBe(originalContent);
        expect(result.modifiedContent).toBe(modifiedContent);
        expect(result.language).toBe('typescript');
        expect(result.hunks).toHaveLength(1);
        expect(result.hunks[0].lines.length).toBeGreaterThan(0);
      });

      it('should handle missing diff content', async () => {
        const action: CitationAction = {
          type: 'preview_diff',
          filePath: 'src/test.ts',
        };

        await expect(manager.executeAction(action)).rejects.toThrow(
          'Diff preview requires originalContent and modifiedContent in metadata'
        );
      });
    });

    describe('view_context action', () => {
      it('should return context with highlighting', async () => {
        const fileContent = 'line 1\nline 2\nline 3\nline 4\nline 5\nline 6\nline 7\nline 8\nline 9\nline 10';
        mockReadFile.mockResolvedValue(fileContent);

        const action: CitationAction = {
          type: 'view_context',
          filePath: 'src/test.ts',
          lineRange: { start: 3, end: 5 },
        };

        const result = await manager.executeAction(action) as FilePreview;

        expect(result.filePath).toBe('src/test.ts');
        expect(result.contextLines).toEqual({ before: 5, after: 5 });
        expect(result.highlightedLines).toBeDefined();
        expect(result.highlightedLines!.length).toBeGreaterThan(0);
      });

      it('should handle context without line range', async () => {
        const fileContent = 'console.log("test");';
        mockReadFile.mockResolvedValue(fileContent);

        const action: CitationAction = {
          type: 'view_context',
          filePath: 'src/test.js',
        };

        const result = await manager.executeAction(action) as FilePreview;

        expect(result.filePath).toBe('src/test.js');
        expect(result.content).toBe(fileContent);
        expect(result.contextLines).toBeUndefined();
      });
    });

    describe('show_symbol action', () => {
      it('should return symbol information', async () => {
        const action: CitationAction = {
          type: 'show_symbol',
          filePath: 'src/test.ts',
          metadata: {
            symbolName: 'testFunction',
          },
        };

        const result = await manager.executeAction(action) as string;

        expect(result).toBe('Symbol: testFunction in src/test.ts');
      });

      it('should handle missing symbol name', async () => {
        const action: CitationAction = {
          type: 'show_symbol',
          filePath: 'src/test.ts',
        };

        await expect(manager.executeAction(action)).rejects.toThrow(
          'Symbol action requires symbolName in metadata'
        );
      });
    });

    it('should handle unknown action type', async () => {
      const action = {
        type: 'unknown_action',
        filePath: 'src/test.ts',
      } as any;

      await expect(manager.executeAction(action)).rejects.toThrow(
        'Unknown citation action type: unknown_action'
      );
    });
  });

  describe('language detection', () => {
    it('should detect TypeScript files', async () => {
      mockReadFile.mockResolvedValue('const x: number = 1;');

      const action: CitationAction = {
        type: 'open_file',
        filePath: 'src/test.ts',
      };

      const result = await manager.executeAction(action) as FilePreview;
      expect(result.language).toBe('typescript');
    });

    it('should detect JavaScript files', async () => {
      mockReadFile.mockResolvedValue('const x = 1;');

      const action: CitationAction = {
        type: 'open_file',
        filePath: 'src/test.js',
      };

      const result = await manager.executeAction(action) as FilePreview;
      expect(result.language).toBe('javascript');
    });

    it('should detect Python files', async () => {
      mockReadFile.mockResolvedValue('def test(): pass');

      const action: CitationAction = {
        type: 'open_file',
        filePath: 'src/test.py',
      };

      const result = await manager.executeAction(action) as FilePreview;
      expect(result.language).toBe('python');
    });

    it('should default to text for unknown extensions', async () => {
      mockReadFile.mockResolvedValue('some content');

      const action: CitationAction = {
        type: 'open_file',
        filePath: 'src/test.unknown',
      };

      const result = await manager.executeAction(action) as FilePreview;
      expect(result.language).toBe('text');
    });
  });

  describe('generateCitationActions', () => {
    it('should generate actions for context chunks', () => {
      const chunks: ContextChunk[] = [
        {
          id: 'chunk1',
          filePath: 'src/test.ts',
          content: 'function test() {}',
          startLine: 1,
          endLine: 3,
          language: 'typescript',
          chunkType: 'function',
          symbols: ['test', 'helper'],
          tokenCount: 10,
          relevanceScore: 0.8,
          recencyScore: 0.9,
          finalScore: 0.85,
          metadata: {},
          citations: [],
        },
      ];

      const actions = manager.generateCitationActions(chunks);

      // Should generate: open_file, view_context, and 2 show_symbol actions
      expect(actions).toHaveLength(4);

      const openFileAction = actions.find(a => a.type === 'open_file');
      expect(openFileAction).toBeDefined();
      expect(openFileAction?.filePath).toBe('src/test.ts');
      expect(openFileAction?.lineRange).toEqual({ start: 1, end: 3 });

      const viewContextAction = actions.find(a => a.type === 'view_context');
      expect(viewContextAction).toBeDefined();

      const symbolActions = actions.filter(a => a.type === 'show_symbol');
      expect(symbolActions).toHaveLength(2);
      expect(symbolActions[0].metadata?.symbolName).toBe('test');
      expect(symbolActions[1].metadata?.symbolName).toBe('helper');
    });
  });

  describe('formatCitationForDisplay', () => {
    it('should format file citation', () => {
      const citation = {
        filePath: '/test/project/src/utils/helper.ts',
        lineRange: { start: 1, end: -1 },
        chunkId: 'chunk1',
        content: 'file content',
        language: 'typescript',
        symbols: [],
      };

      const formatted = manager.formatCitationForDisplay(citation);
      expect(formatted).toBe('📄 src/utils/helper.ts');
    });

    it('should format single line citation', () => {
      const citation = {
        filePath: '/test/project/src/test.ts',
        lineRange: { start: 5, end: 5 },
        chunkId: 'chunk1',
        content: 'line content',
        language: 'typescript',
        symbols: [],
      };

      const formatted = manager.formatCitationForDisplay(citation);
      expect(formatted).toBe('📄 src/test.ts:5');
    });

    it('should format line range citation', () => {
      const citation = {
        filePath: '/test/project/src/test.ts',
        lineRange: { start: 5, end: 10 },
        chunkId: 'chunk1',
        content: 'range content',
        language: 'typescript',
        symbols: [],
      };

      const formatted = manager.formatCitationForDisplay(citation);
      expect(formatted).toBe('📄 src/test.ts:5-10');
    });
  });

  describe('generateMarkdownCitation', () => {
    it('should generate markdown link for file', () => {
      const citation = {
        filePath: '/test/project/README.md',
        lineRange: { start: 1, end: -1 },
        chunkId: 'chunk1',
        content: 'file content',
        language: 'markdown',
        symbols: [],
      };

      const markdown = manager.generateMarkdownCitation(citation);
      expect(markdown).toBe('[README.md](README.md)');
    });

    it('should generate markdown link with line range', () => {
      const citation = {
        filePath: '/test/project/src/test.ts',
        lineRange: { start: 5, end: 10 },
        chunkId: 'chunk1',
        content: 'range content',
        language: 'typescript',
        symbols: [],
      };

      const markdown = manager.generateMarkdownCitation(citation);
      expect(markdown).toBe('[src/test.ts#L5-L10](src/test.ts#L5-L10)');
    });

    it('should generate markdown link with single line', () => {
      const citation = {
        filePath: '/test/project/src/test.ts',
        lineRange: { start: 5, end: 5 },
        chunkId: 'chunk1',
        content: 'line content',
        language: 'typescript',
        symbols: [],
      };

      const markdown = manager.generateMarkdownCitation(citation);
      expect(markdown).toBe('[src/test.ts#L5](src/test.ts#L5)');
    });
  });
});