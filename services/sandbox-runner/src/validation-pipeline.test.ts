/**
 * Tests for Validation Pipeline
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ValidationPipeline } from './validation-pipeline.js';
import { ContainerOrchestrator } from './container-orchestrator.js';
import { TestRunner } from './test-runner.js';
import { ValidationConfig, FileInput } from './types.js';

// Mock the dependencies
const mockOrchestrator = {
  executeForLanguage: vi.fn()
} as unknown as ContainerOrchestrator;

vi.mock('./test-runner.js', () => ({
  TestRunner: vi.fn().mockImplementation(() => ({
    runTests: vi.fn()
  }))
}));

describe('ValidationPipeline', () => {
  let pipeline: ValidationPipeline;
  let mockTestRunner: any;

  beforeEach(() => {
    vi.clearAllMocks();
    pipeline = new ValidationPipeline(mockOrchestrator);
    mockTestRunner = (pipeline as any).testRunner;
  });

  describe('validate', () => {
    it('should run all specified checks successfully', async () => {
      // Mock successful test run
      mockTestRunner.runTests.mockResolvedValue({
        success: true,
        totalTests: 5,
        passedTests: 5,
        failedTests: 0,
        skippedTests: 0,
        executionTimeMs: 1000,
        failures: [],
        coverage: { percentage: 85, linesCovered: 85, totalLines: 100 },
        rawOutput: 'All tests passed',
        framework: 'jest'
      });

      // Mock successful lint
      vi.mocked(mockOrchestrator.executeForLanguage).mockResolvedValue({
        exitCode: 0,
        stdout: 'No linting errors found',
        stderr: '',
        executionTimeMs: 500
      });

      const config: ValidationConfig = {
        language: 'javascript',
        files: [
          {
            path: 'src/index.js',
            content: 'console.log("Hello World");'
          }
        ],
        checks: ['test', 'lint'],
        testFramework: 'jest'
      };

      const result = await pipeline.validate(config);

      expect(result.success).toBe(true);
      expect(result.checks).toHaveLength(2);
      expect(result.checks[0].type).toBe('test');
      expect(result.checks[1].type).toBe('lint');
      expect(result.score).toBeGreaterThan(80);
    });

    it('should handle test failures', async () => {
      mockTestRunner.runTests.mockResolvedValue({
        success: false,
        totalTests: 3,
        passedTests: 2,
        failedTests: 1,
        skippedTests: 0,
        executionTimeMs: 1000,
        failures: [
          {
            testName: 'should work',
            message: 'Expected 1 but got 2',
            file: 'test.js',
            line: 10
          }
        ],
        rawOutput: 'Test failed',
        framework: 'jest'
      });

      const config: ValidationConfig = {
        language: 'javascript',
        files: [],
        checks: ['test'],
        testFramework: 'jest'
      };

      const result = await pipeline.validate(config);

      expect(result.success).toBe(false);
      expect(result.checks[0].success).toBe(false);
      expect(result.checks[0].issues).toHaveLength(1);
      expect(result.checks[0].issues[0].severity).toBe('error');
    });

    it('should handle lint errors', async () => {
      vi.mocked(mockOrchestrator.executeForLanguage).mockResolvedValue({
        exitCode: 1,
        stdout: 'src/index.js:5:10: error: Unexpected token',
        stderr: '',
        executionTimeMs: 300
      });

      const config: ValidationConfig = {
        language: 'javascript',
        files: [
          {
            path: 'src/index.js',
            content: 'const x = ;' // Syntax error
          }
        ],
        checks: ['lint']
      };

      const result = await pipeline.validate(config);

      expect(result.success).toBe(false);
      expect(result.checks[0].type).toBe('lint');
      expect(result.checks[0].success).toBe(false);
      expect(result.checks[0].issues.length).toBeGreaterThan(0);
    });

    it('should run type checking for TypeScript', async () => {
      vi.mocked(mockOrchestrator.executeForLanguage).mockResolvedValue({
        exitCode: 0,
        stdout: 'No type errors found',
        stderr: '',
        executionTimeMs: 800
      });

      const config: ValidationConfig = {
        language: 'typescript',
        files: [
          {
            path: 'src/index.ts',
            content: 'const x: number = 42;'
          }
        ],
        checks: ['typecheck']
      };

      const result = await pipeline.validate(config);

      expect(result.success).toBe(true);
      expect(result.checks[0].type).toBe('typecheck');
      expect(result.checks[0].success).toBe(true);
      expect(mockOrchestrator.executeForLanguage).toHaveBeenCalledWith(
        'typescript',
        ['npx', 'tsc', '--noEmit'],
        expect.any(Object)
      );
    });

    it('should skip type checking for languages that do not support it', async () => {
      const config: ValidationConfig = {
        language: 'javascript',
        files: [],
        checks: ['typecheck']
      };

      const result = await pipeline.validate(config);

      expect(result.success).toBe(true);
      expect(result.checks[0].type).toBe('typecheck');
      expect(result.checks[0].success).toBe(true);
      expect(result.checks[0].output).toContain('not applicable');
    });

    it('should detect security issues', async () => {
      const config: ValidationConfig = {
        language: 'javascript',
        files: [
          {
            path: 'src/config.js',
            content: 'const password = "hardcoded123";'
          },
          {
            path: 'src/unsafe.js',
            content: 'eval(userInput);'
          }
        ],
        checks: ['security']
      };

      const result = await pipeline.validate(config);

      expect(result.success).toBe(false); // Should fail due to security issues
      expect(result.checks[0].type).toBe('security');
      expect(result.checks[0].issues.length).toBeGreaterThan(0);
      expect(result.checks[0].issues.some(i => i.rule === 'hardcoded-secrets')).toBe(true);
      expect(result.checks[0].issues.some(i => i.rule === 'no-eval')).toBe(true);
    });

    it('should run build check', async () => {
      vi.mocked(mockOrchestrator.executeForLanguage).mockResolvedValue({
        exitCode: 0,
        stdout: 'Build successful',
        stderr: '',
        executionTimeMs: 2000
      });

      const config: ValidationConfig = {
        language: 'typescript',
        files: [
          {
            path: 'src/index.ts',
            content: 'console.log("Hello");'
          }
        ],
        checks: ['build']
      };

      const result = await pipeline.validate(config);

      expect(result.success).toBe(true);
      expect(result.checks[0].type).toBe('build');
      expect(result.checks[0].success).toBe(true);
      expect(mockOrchestrator.executeForLanguage).toHaveBeenCalledWith(
        'typescript',
        ['npx', 'tsc'],
        expect.objectContaining({
          enableNetwork: true // Build needs network for dependencies
        })
      );
    });

    it('should handle format checking', async () => {
      vi.mocked(mockOrchestrator.executeForLanguage).mockResolvedValue({
        exitCode: 1,
        stdout: 'src/index.js needs formatting',
        stderr: '',
        executionTimeMs: 200
      });

      const config: ValidationConfig = {
        language: 'javascript',
        files: [
          {
            path: 'src/index.js',
            content: 'const x=1;' // Poor formatting
          }
        ],
        checks: ['format']
      };

      const result = await pipeline.validate(config);

      expect(result.checks[0].type).toBe('format');
      expect(result.checks[0].success).toBe(false);
    });

    it('should fail fast when configured', async () => {
      mockTestRunner.runTests.mockResolvedValue({
        success: false,
        totalTests: 1,
        passedTests: 0,
        failedTests: 1,
        skippedTests: 0,
        executionTimeMs: 1000,
        failures: [{ testName: 'test', message: 'failed' }],
        rawOutput: 'Test failed',
        framework: 'jest'
      });

      const config: ValidationConfig = {
        language: 'javascript',
        files: [],
        checks: ['test', 'lint', 'build'],
        testFramework: 'jest',
        failFast: true
      };

      const result = await pipeline.validate(config);

      expect(result.success).toBe(false);
      expect(result.checks).toHaveLength(1); // Should stop after first failure
      expect(result.checks[0].type).toBe('test');
    });

    it('should handle check execution errors', async () => {
      mockTestRunner.runTests.mockRejectedValue(new Error('Test runner crashed'));

      const config: ValidationConfig = {
        language: 'javascript',
        files: [],
        checks: ['test'],
        testFramework: 'jest'
      };

      const result = await pipeline.validate(config);

      expect(result.success).toBe(false);
      expect(result.checks[0].success).toBe(false);
      expect(result.checks[0].output).toContain('Test runner crashed');
    });

    it('should calculate appropriate scores', async () => {
      // Perfect test results
      mockTestRunner.runTests.mockResolvedValue({
        success: true,
        totalTests: 10,
        passedTests: 10,
        failedTests: 0,
        skippedTests: 0,
        executionTimeMs: 1000,
        failures: [],
        coverage: { percentage: 100, linesCovered: 100, totalLines: 100 },
        rawOutput: 'All tests passed',
        framework: 'jest'
      });

      // Perfect lint results
      vi.mocked(mockOrchestrator.executeForLanguage).mockResolvedValue({
        exitCode: 0,
        stdout: 'No issues found',
        stderr: '',
        executionTimeMs: 300
      });

      const config: ValidationConfig = {
        language: 'javascript',
        files: [],
        checks: ['test', 'lint'],
        testFramework: 'jest'
      };

      const result = await pipeline.validate(config);

      expect(result.success).toBe(true);
      expect(result.score).toBe(100);
      expect(result.checks[0].score).toBe(100); // Perfect test score
      expect(result.checks[1].score).toBe(100); // Perfect lint score
    });

    it('should generate appropriate suggestions', async () => {
      mockTestRunner.runTests.mockResolvedValue({
        success: false,
        totalTests: 1,
        passedTests: 0,
        failedTests: 1,
        skippedTests: 0,
        executionTimeMs: 1000,
        failures: [{ testName: 'test', message: 'failed' }],
        rawOutput: 'Test failed',
        framework: 'jest'
      });

      const config: ValidationConfig = {
        language: 'javascript',
        files: [],
        checks: ['test'],
        testFramework: 'jest'
      };

      const result = await pipeline.validate(config);

      expect(result.suggestions).toContain('Fix failing tests and improve test coverage');
    });
  });
});