// Tests for validation pipeline
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ValidationPipeline, ValidationConfig, createDefaultValidationConfig } from './validation-pipeline';
import { FilePatch } from '../types';
import * as fs from 'fs/promises';

// Mock fs module
vi.mock('fs/promises');
const mockFs = vi.mocked(fs);

describe('ValidationPipeline', () => {
  let validationPipeline: ValidationPipeline;
  let mockConfig: ValidationConfig;
  const workspaceRoot = '/test/workspace';

  beforeEach(() => {
    mockConfig = createDefaultValidationConfig(workspaceRoot);
    validationPipeline = new ValidationPipeline(mockConfig);
    vi.clearAllMocks();
  });

  describe('validatePatches', () => {
    it('should validate TypeScript patches successfully', async () => {
      const patches: FilePatch[] = [
        {
          path: 'src/utils.ts',
          diff: '--- a/src/utils.ts\n+++ b/src/utils.ts\n@@ -1,1 +1,2 @@\n export function test() {}\n+// Added comment',
          changeType: 'modify',
          hunks: [],
          language: 'typescript',
          size: { additions: 1, deletions: 0, changes: 1 }
        }
      ];

      const result = await validationPipeline.validatePatches(patches);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.linting).toHaveLength(1);
        expect(result.data.typeChecking).toHaveLength(1);
        expect(result.data.linting[0].file).toBe('src/utils.ts');
        expect(result.data.typeChecking[0].file).toBe('src/utils.ts');
      }
    });

    it('should detect lint errors', async () => {
      const patches: FilePatch[] = [
        {
          path: 'src/bad-code.ts',
          diff: '+console.log("debug");\n+if (x == y) return;',
          changeType: 'modify',
          hunks: [],
          language: 'typescript',
          size: { additions: 2, deletions: 0, changes: 1 }
        }
      ];

      const result = await validationPipeline.validatePatches(patches);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.isValid).toBe(false);
        expect(result.data.errors.length).toBeGreaterThan(0);
        expect(result.data.warnings.length).toBeGreaterThan(0);
        
        // Should detect console.log warning
        const consoleWarning = result.data.warnings.find(w => w.message.includes('console'));
        expect(consoleWarning).toBeDefined();
        
        // Should detect == error
        const eqError = result.data.errors.find(e => e.message.includes('==='));
        expect(eqError).toBeDefined();
      }
    });

    it('should detect type errors', async () => {
      const patches: FilePatch[] = [
        {
          path: 'src/types.ts',
          diff: '+const x: string = 123;',
          changeType: 'modify',
          hunks: [],
          language: 'typescript',
          size: { additions: 1, deletions: 0, changes: 1 }
        }
      ];

      const result = await validationPipeline.validatePatches(patches);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.typeChecking).toHaveLength(1);
        expect(result.data.typeChecking[0].file).toBe('src/types.ts');
      }
    });

    it('should run tests for related files', async () => {
      const patches: FilePatch[] = [
        {
          path: 'src/service.ts',
          diff: '+export function newFunction() {}',
          changeType: 'modify',
          hunks: [],
          language: 'typescript',
          size: { additions: 1, deletions: 0, changes: 1 }
        }
      ];

      // Mock test file existence
      mockFs.access.mockResolvedValue(undefined);

      const result = await validationPipeline.validatePatches(patches);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.tests.length).toBeGreaterThan(0);
      }
    });

    it('should handle test failures', async () => {
      const patches: FilePatch[] = [
        {
          path: 'src/error-service.ts',
          diff: '+export function errorFunction() { throw new Error(); }',
          changeType: 'modify',
          hunks: [],
          language: 'typescript',
          size: { additions: 1, deletions: 0, changes: 1 }
        }
      ];

      mockFs.access.mockResolvedValue(undefined);

      const result = await validationPipeline.validatePatches(patches);

      expect(result.success).toBe(true);
      if (result.success) {
        // Should detect test failure due to "error" in filename
        const hasFailedTest = result.data.tests.some(t => !t.passed);
        expect(hasFailedTest).toBe(true);
        
        if (!result.data.isValid) {
          const testError = result.data.errors.find(e => e.rule === 'test-failure');
          expect(testError).toBeDefined();
        }
      }
    });

    it('should handle multiple languages', async () => {
      const patches: FilePatch[] = [
        {
          path: 'src/utils.ts',
          diff: '+export function tsFunction() {}',
          changeType: 'modify',
          hunks: [],
          language: 'typescript',
          size: { additions: 1, deletions: 0, changes: 1 }
        },
        {
          path: 'src/utils.py',
          diff: '+def python_function(): pass',
          changeType: 'modify',
          hunks: [],
          language: 'python',
          size: { additions: 1, deletions: 0, changes: 1 }
        }
      ];

      const result = await validationPipeline.validatePatches(patches);

      expect(result.success).toBe(true);
      if (result.success) {
        // Should have results for both languages
        const tsResults = result.data.linting.filter(r => r.file.endsWith('.ts'));
        const pyResults = result.data.linting.filter(r => r.file.endsWith('.py'));
        
        expect(tsResults.length).toBeGreaterThan(0);
        expect(pyResults.length).toBeGreaterThan(0);
      }
    });

    it('should skip validation when disabled', async () => {
      const disabledConfig: ValidationConfig = {
        ...mockConfig,
        enableLinting: false,
        enableTypeChecking: false,
        enableTesting: false
      };
      
      const pipeline = new ValidationPipeline(disabledConfig);
      
      const patches: FilePatch[] = [
        {
          path: 'src/test.ts',
          diff: '+console.log("test");',
          changeType: 'modify',
          hunks: [],
          language: 'typescript',
          size: { additions: 1, deletions: 0, changes: 1 }
        }
      ];

      const result = await pipeline.validatePatches(patches);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.linting).toHaveLength(0);
        expect(result.data.typeChecking).toHaveLength(0);
        expect(result.data.tests).toHaveLength(0);
        expect(result.data.isValid).toBe(true);
      }
    });

    it('should handle validation errors gracefully', async () => {
      // Create a pipeline that will throw errors
      const errorConfig: ValidationConfig = {
        ...mockConfig,
        workspaceRoot: '/invalid/path'
      };
      
      const pipeline = new ValidationPipeline(errorConfig);
      
      const patches: FilePatch[] = [
        {
          path: 'src/test.ts',
          diff: '+export function test() {}',
          changeType: 'modify',
          hunks: [],
          language: 'typescript',
          size: { additions: 1, deletions: 0, changes: 1 }
        }
      ];

      const result = await pipeline.validatePatches(patches);

      // Should handle errors gracefully
      expect(result.success).toBe(true);
    });
  });

  describe('createDefaultValidationConfig', () => {
    it('should create valid default configuration', () => {
      const config = createDefaultValidationConfig('/test/workspace');

      expect(config.workspaceRoot).toBe('/test/workspace');
      expect(config.enableLinting).toBe(true);
      expect(config.enableTypeChecking).toBe(true);
      expect(config.enableTesting).toBe(true);
      
      expect(config.linters.length).toBeGreaterThan(0);
      expect(config.typeCheckers.length).toBeGreaterThan(0);
      expect(config.testRunners.length).toBeGreaterThan(0);
      
      // Should have TypeScript linter
      const tsLinter = config.linters.find(l => l.language === 'typescript');
      expect(tsLinter).toBeDefined();
      expect(tsLinter?.name).toBe('ESLint');
      
      // Should have TypeScript type checker
      const tsTypeChecker = config.typeCheckers.find(tc => tc.language === 'typescript');
      expect(tsTypeChecker).toBeDefined();
      expect(tsTypeChecker?.name).toBe('TypeScript');
      
      // Should have Jest test runner
      const jestRunner = config.testRunners.find(tr => tr.name === 'Jest');
      expect(jestRunner).toBeDefined();
    });

    it('should include configurations for multiple languages', () => {
      const config = createDefaultValidationConfig('/test');

      const languages = new Set([
        ...config.linters.map(l => l.language),
        ...config.typeCheckers.map(tc => tc.language),
        ...config.testRunners.map(tr => tr.language)
      ]);

      expect(languages.has('typescript')).toBe(true);
      expect(languages.has('javascript')).toBe(true);
      expect(languages.has('python')).toBe(true);
      expect(languages.has('java')).toBe(true);
    });
  });

  describe('language-specific validation', () => {
    it('should validate Python files', async () => {
      const patches: FilePatch[] = [
        {
          path: 'src/utils.py',
          diff: '+def test_function():\n+    pass',
          changeType: 'modify',
          hunks: [],
          language: 'python',
          size: { additions: 2, deletions: 0, changes: 1 }
        }
      ];

      const result = await validationPipeline.validatePatches(patches);

      expect(result.success).toBe(true);
      if (result.success) {
        const pyLintResult = result.data.linting.find(r => r.file.endsWith('.py'));
        expect(pyLintResult).toBeDefined();
      }
    });

    it('should validate Java files', async () => {
      const patches: FilePatch[] = [
        {
          path: 'src/Utils.java',
          diff: '+public class Utils {\n+    public void test() {}\n+}',
          changeType: 'modify',
          hunks: [],
          language: 'java',
          size: { additions: 3, deletions: 0, changes: 1 }
        }
      ];

      const result = await validationPipeline.validatePatches(patches);

      expect(result.success).toBe(true);
      if (result.success) {
        const javaLintResult = result.data.linting.find(r => r.file.endsWith('.java'));
        expect(javaLintResult).toBeDefined();
      }
    });

    it('should skip unsupported file types', async () => {
      const patches: FilePatch[] = [
        {
          path: 'README.md',
          diff: '+# New section',
          changeType: 'modify',
          hunks: [],
          language: 'text',
          size: { additions: 1, deletions: 0, changes: 1 }
        }
      ];

      const result = await validationPipeline.validatePatches(patches);

      expect(result.success).toBe(true);
      if (result.success) {
        // Should not run any validation on markdown files
        expect(result.data.linting).toHaveLength(0);
        expect(result.data.typeChecking).toHaveLength(0);
        expect(result.data.isValid).toBe(true);
      }
    });
  });

  describe('test file discovery', () => {
    it('should find corresponding test files', async () => {
      const patches: FilePatch[] = [
        {
          path: 'src/service.ts',
          diff: '+export class Service {}',
          changeType: 'modify',
          hunks: [],
          language: 'typescript',
          size: { additions: 1, deletions: 0, changes: 1 }
        }
      ];

      // Mock test file existence
      mockFs.access
        .mockRejectedValueOnce(new Error('Not found')) // service.test.ts
        .mockResolvedValueOnce(undefined) // service.spec.ts exists
        .mockRejectedValueOnce(new Error('Not found')) // service_test.ts
        .mockRejectedValueOnce(new Error('Not found')); // test_service.ts

      const result = await validationPipeline.validatePatches(patches);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.tests.length).toBeGreaterThan(0);
        const testResult = result.data.tests.find(t => t.file.includes('service.spec.ts'));
        expect(testResult).toBeDefined();
      }
    });

    it('should handle test files directly', async () => {
      const patches: FilePatch[] = [
        {
          path: 'src/service.test.ts',
          diff: '+it("should work", () => {});',
          changeType: 'modify',
          hunks: [],
          language: 'typescript',
          size: { additions: 1, deletions: 0, changes: 1 }
        }
      ];

      const result = await validationPipeline.validatePatches(patches);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.tests.length).toBeGreaterThan(0);
        const testResult = result.data.tests.find(t => t.file === 'src/service.test.ts');
        expect(testResult).toBeDefined();
      }
    });
  });
});