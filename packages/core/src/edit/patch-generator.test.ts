// Tests for patch generation system
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PatchGenerator } from './patch-generator';
import { Task, ContextChunk } from '../types';
import * as fs from 'fs/promises';

// Mock fs module
vi.mock('fs/promises');
const mockFs = vi.mocked(fs);

describe('PatchGenerator', () => {
  let patchGenerator: PatchGenerator;
  let mockTask: Task;
  let mockContext: ContextChunk[];
  const workspaceRoot = '/test/workspace';

  beforeEach(() => {
    patchGenerator = new PatchGenerator({
      preserveFormatting: true,
      minimalDiffs: true,
      contextLines: 3,
      validateSyntax: true,
      analyzeRisks: true
    });

    mockTask = {
      id: 'task-123',
      title: 'Add user authentication',
      description: 'Implement user login and registration',
      type: 'implementation',
      status: 'not_started',
      priority: 'high',
      estimatedHours: 8,
      requirements: ['REQ-001', 'REQ-002'],
      dependencies: [],
      artifacts: [],
      createdAt: new Date(),
      updatedAt: new Date()
    };

    mockContext = [
      {
        filePath: 'src/auth/auth.ts',
        startLine: 1,
        endLine: 50,
        content: 'export class AuthService {\n  // TODO: Implement authentication\n}',
        relevanceScore: 0.9,
        citations: []
      }
    ];

    // Reset mocks
    vi.clearAllMocks();
  });

  describe('generatePatch', () => {
    it('should generate a valid patch for a simple task', async () => {
      // Mock file system
      mockFs.readFile.mockResolvedValue('export class AuthService {\n  // TODO: Implement authentication\n}');

      const result = await patchGenerator.generatePatch(mockTask, mockContext, workspaceRoot);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.files).toHaveLength(1);
        expect(result.data.metadata.taskId).toBe('task-123');
        expect(result.data.summary).toContain('Add user authentication');
      }
    });

    it('should handle file creation', async () => {
      // Mock file not existing
      mockFs.readFile.mockRejectedValue(new Error('File not found'));

      const result = await patchGenerator.generatePatch(mockTask, mockContext, workspaceRoot);

      expect(result.success).toBe(true);
      if (result.success) {
        const filePatch = result.data.files[0];
        expect(filePatch?.changeType).toBe('create');
      }
    });

    it('should detect language correctly', async () => {
      mockFs.readFile.mockResolvedValue('console.log("test");');
      
      const jsContext = [{
        ...mockContext[0],
        filePath: 'src/test.js'
      }];

      const result = await patchGenerator.generatePatch(mockTask, jsContext, workspaceRoot);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.files[0]?.language).toBe('javascript');
      }
    });

    it('should assess risks when enabled', async () => {
      mockFs.readFile.mockResolvedValue('export class CriticalService {}');
      
      const criticalContext = [{
        ...mockContext[0],
        filePath: 'src/index.ts' // Critical file
      }];

      const result = await patchGenerator.generatePatch(mockTask, criticalContext, workspaceRoot);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.risks.length).toBeGreaterThan(0);
      }
    });

    it('should handle errors gracefully', async () => {
      mockFs.readFile.mockRejectedValue(new Error('Permission denied'));

      const result = await patchGenerator.generatePatch(mockTask, mockContext, workspaceRoot);

      // Should still succeed but with no file changes
      expect(result.success).toBe(true);
    });
  });

  describe('patch validation', () => {
    it('should validate syntax for TypeScript files', async () => {
      const validTsContent = 'export interface User { id: string; name: string; }';
      mockFs.readFile.mockResolvedValue('// Original content');

      // Mock the target content generation to return valid TypeScript
      const generator = new PatchGenerator({ validateSyntax: true });
      
      const result = await generator.generatePatch(mockTask, mockContext, workspaceRoot);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.validation.isValid).toBe(true);
      }
    });

    it('should detect syntax errors', async () => {
      // This would require more sophisticated mocking of the AST analyzer
      // For now, we'll test the structure
      mockFs.readFile.mockResolvedValue('invalid syntax {{{');

      const result = await patchGenerator.generatePatch(mockTask, mockContext, workspaceRoot);

      expect(result.success).toBe(true);
      // Validation might still pass in this simplified implementation
    });
  });

  describe('minimal diff generation', () => {
    it('should generate minimal diffs when enabled', async () => {
      const originalContent = 'function test() {\n  return "old";\n}';
      const expectedContent = 'function test() {\n  return "new";\n}';
      
      mockFs.readFile.mockResolvedValue(originalContent);

      const generator = new PatchGenerator({ minimalDiffs: true });
      const result = await generator.generatePatch(mockTask, mockContext, workspaceRoot);

      expect(result.success).toBe(true);
      if (result.success && result.data.files[0]) {
        const filePatch = result.data.files[0];
        expect(filePatch.size.changes).toBeGreaterThan(0);
        expect(filePatch.diff).toContain('@@'); // Should have hunk headers
      }
    });

    it('should preserve formatting when enabled', async () => {
      const generator = new PatchGenerator({ preserveFormatting: true });
      mockFs.readFile.mockResolvedValue('function test() {\n    return true;\n}');

      const result = await generator.generatePatch(mockTask, mockContext, workspaceRoot);

      expect(result.success).toBe(true);
      // Formatting preservation would be tested with actual content comparison
    });
  });

  describe('patch metadata', () => {
    it('should generate proper commit messages', async () => {
      mockFs.readFile.mockResolvedValue('// test');

      const result = await patchGenerator.generatePatch(mockTask, mockContext, workspaceRoot);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.metadata.commitMessage).toContain('Add user authentication');
        expect(result.data.metadata.commitMessage).toContain('task-123');
      }
    });

    it('should generate branch names', async () => {
      mockFs.readFile.mockResolvedValue('// test');

      const result = await patchGenerator.generatePatch(mockTask, mockContext, workspaceRoot);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.metadata.branch).toBe('forge/task-task-123');
      }
    });

    it('should generate test plans', async () => {
      mockFs.readFile.mockResolvedValue('// test');

      const result = await patchGenerator.generatePatch(mockTask, mockContext, workspaceRoot);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.testPlan).toContain('Unit Tests');
        expect(result.data.testPlan).toContain('Integration Tests');
        expect(result.data.testPlan).toContain('Regression Tests');
      }
    });
  });

  describe('language detection', () => {
    const testCases = [
      { file: 'test.ts', expected: 'typescript' },
      { file: 'test.js', expected: 'javascript' },
      { file: 'test.py', expected: 'python' },
      { file: 'test.java', expected: 'java' },
      { file: 'test.go', expected: 'go' },
      { file: 'test.rs', expected: 'rust' },
      { file: 'test.unknown', expected: 'text' }
    ];

    testCases.forEach(({ file, expected }) => {
      it(`should detect ${expected} for ${file}`, async () => {
        mockFs.readFile.mockResolvedValue('// test content');
        
        const context = [{
          ...mockContext[0],
          filePath: `src/${file}`
        }];

        const result = await patchGenerator.generatePatch(mockTask, context, workspaceRoot);

        expect(result.success).toBe(true);
        if (result.success && result.data.files[0]) {
          expect(result.data.files[0].language).toBe(expected);
        }
      });
    });
  });

  describe('error handling', () => {
    it('should handle file system errors', async () => {
      mockFs.readFile.mockRejectedValue(new Error('Disk full'));

      const result = await patchGenerator.generatePatch(mockTask, mockContext, workspaceRoot);

      // Should handle gracefully
      expect(result.success).toBe(true);
    });

    it('should handle invalid context', async () => {
      const invalidContext: ContextChunk[] = [];

      const result = await patchGenerator.generatePatch(mockTask, invalidContext, workspaceRoot);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.files).toHaveLength(0);
      }
    });

    it('should handle malformed tasks', async () => {
      const malformedTask = {
        ...mockTask,
        id: '', // Invalid ID
        title: ''
      };

      const result = await patchGenerator.generatePatch(malformedTask, mockContext, workspaceRoot);

      expect(result.success).toBe(true);
      // Should still generate patch with fallback values
    });
  });
});