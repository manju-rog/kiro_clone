/**
 * Tests for Test Runner
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestRunner } from './test-runner.js';
import { ContainerOrchestrator } from './container-orchestrator.js';
import { TestRunConfig, FileInput } from './types.js';

// Mock the ContainerOrchestrator
const mockOrchestrator = {
  executeForLanguage: vi.fn()
} as unknown as ContainerOrchestrator;

describe('TestRunner', () => {
  let testRunner: TestRunner;

  beforeEach(() => {
    vi.clearAllMocks();
    testRunner = new TestRunner(mockOrchestrator);
  });

  describe('runTests', () => {
    it('should run Jest tests successfully', async () => {
      const mockResult = {
        exitCode: 0,
        stdout: `
Test Suites: 1 passed, 1 total
Tests:       2 passed, 2 total
Snapshots:   0 total
Time:        1.234s
Ran all test suites.
        `,
        stderr: '',
        executionTimeMs: 1234,
        resourceUsage: {
          peakMemoryBytes: 1024 * 1024,
          cpuTimeMs: 500,
          diskIOBytes: 1024
        }
      };

      vi.mocked(mockOrchestrator.executeForLanguage).mockResolvedValue(mockResult);

      const config: TestRunConfig = {
        language: 'javascript',
        framework: 'jest',
        command: ['npm', 'test'],
        files: [
          {
            path: 'package.json',
            content: JSON.stringify({ scripts: { test: 'jest' } })
          },
          {
            path: 'test.js',
            content: 'test("example", () => expect(1).toBe(1));'
          }
        ]
      };

      const result = await testRunner.runTests(config);

      expect(result.success).toBe(true);
      expect(result.totalTests).toBe(2);
      expect(result.passedTests).toBe(2);
      expect(result.failedTests).toBe(0);
      expect(result.framework).toBe('jest');
      expect(result.executionTimeMs).toBe(1234);
    });

    it('should run Jest tests with failures', async () => {
      const mockResult = {
        exitCode: 1,
        stdout: `
Test Suites: 1 failed, 1 total
Tests:       1 failed, 1 passed, 2 total
Snapshots:   0 total
Time:        0.567s

● Test Suite › should fail

  Expected: 1
  Received: 2

    at Object.<anonymous> (test.js:2:23)
        `,
        stderr: '',
        executionTimeMs: 567
      };

      vi.mocked(mockOrchestrator.executeForLanguage).mockResolvedValue(mockResult);

      const config: TestRunConfig = {
        language: 'javascript',
        framework: 'jest',
        command: ['npm', 'test'],
        files: [
          {
            path: 'test.js',
            content: 'test("should fail", () => expect(2).toBe(1));'
          }
        ]
      };

      const result = await testRunner.runTests(config);

      expect(result.success).toBe(false);
      expect(result.totalTests).toBe(2);
      expect(result.passedTests).toBe(1);
      expect(result.failedTests).toBe(1);
      expect(result.failures).toHaveLength(1);
      expect(result.failures[0].testName).toContain('should fail');
    });

    it('should run Pytest tests successfully', async () => {
      const mockResult = {
        exitCode: 0,
        stdout: `
========================= test session starts =========================
collected 3 items

test_example.py::test_one PASSED                               [ 33%]
test_example.py::test_two PASSED                               [ 66%]
test_example.py::test_three PASSED                             [100%]

========================= 3 passed in 0.12s =========================
        `,
        stderr: '',
        executionTimeMs: 120
      };

      vi.mocked(mockOrchestrator.executeForLanguage).mockResolvedValue(mockResult);

      const config: TestRunConfig = {
        language: 'python',
        framework: 'pytest',
        command: ['python', '-m', 'pytest', '-v'],
        files: [
          {
            path: 'test_example.py',
            content: 'def test_example(): assert True'
          }
        ]
      };

      const result = await testRunner.runTests(config);

      expect(result.success).toBe(true);
      expect(result.totalTests).toBe(3);
      expect(result.passedTests).toBe(3);
      expect(result.failedTests).toBe(0);
      expect(result.framework).toBe('pytest');
    });

    it('should run Go tests successfully', async () => {
      const mockResult = {
        exitCode: 0,
        stdout: `
=== RUN   TestExample
--- PASS: TestExample (0.00s)
=== RUN   TestAnother
--- PASS: TestAnother (0.00s)
PASS
ok  	example	0.002s
        `,
        stderr: '',
        executionTimeMs: 2
      };

      vi.mocked(mockOrchestrator.executeForLanguage).mockResolvedValue(mockResult);

      const config: TestRunConfig = {
        language: 'go',
        framework: 'go-test',
        command: ['go', 'test', '-v'],
        files: [
          {
            path: 'main_test.go',
            content: 'package main\n\nfunc TestExample(t *testing.T) {}'
          }
        ]
      };

      const result = await testRunner.runTests(config);

      expect(result.success).toBe(true);
      expect(result.totalTests).toBe(2);
      expect(result.passedTests).toBe(2);
      expect(result.failedTests).toBe(0);
      expect(result.framework).toBe('go-test');
    });

    it('should run Cargo tests successfully', async () => {
      const mockResult = {
        exitCode: 0,
        stdout: `
running 3 tests
test tests::test_one ... ok
test tests::test_two ... ok
test tests::test_three ... ok

test result: ok. 3 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s
        `,
        stderr: '',
        executionTimeMs: 100
      };

      vi.mocked(mockOrchestrator.executeForLanguage).mockResolvedValue(mockResult);

      const config: TestRunConfig = {
        language: 'rust',
        framework: 'cargo-test',
        command: ['cargo', 'test'],
        files: [
          {
            path: 'src/lib.rs',
            content: '#[cfg(test)]\nmod tests {\n    #[test]\n    fn test_example() {}\n}'
          }
        ]
      };

      const result = await testRunner.runTests(config);

      expect(result.success).toBe(true);
      expect(result.totalTests).toBe(3);
      expect(result.passedTests).toBe(3);
      expect(result.failedTests).toBe(0);
      expect(result.framework).toBe('cargo-test');
    });

    it('should handle test execution errors', async () => {
      vi.mocked(mockOrchestrator.executeForLanguage).mockRejectedValue(
        new Error('Container execution failed')
      );

      const config: TestRunConfig = {
        language: 'javascript',
        framework: 'jest',
        command: ['npm', 'test'],
        files: []
      };

      const result = await testRunner.runTests(config);

      expect(result.success).toBe(false);
      expect(result.failedTests).toBe(1);
      expect(result.failures[0].message).toContain('Container execution failed');
    });

    it('should throw error for unsupported framework', async () => {
      const config: TestRunConfig = {
        language: 'javascript',
        framework: 'unsupported-framework',
        command: ['npm', 'test'],
        files: []
      };

      await expect(testRunner.runTests(config)).rejects.toThrow(
        'Unsupported test framework: unsupported-framework'
      );
    });

    it('should use coverage command when requested', async () => {
      const mockResult = {
        exitCode: 0,
        stdout: 'Test output with coverage',
        stderr: '',
        executionTimeMs: 1000
      };

      vi.mocked(mockOrchestrator.executeForLanguage).mockResolvedValue(mockResult);

      const config: TestRunConfig = {
        language: 'javascript',
        framework: 'jest',
        command: [],
        files: [],
        collectCoverage: true
      };

      await testRunner.runTests(config);

      expect(mockOrchestrator.executeForLanguage).toHaveBeenCalledWith(
        'javascript',
        ['npm', 'run', 'test:coverage'],
        expect.any(Object)
      );
    });

    it('should add test pattern to command', async () => {
      const mockResult = {
        exitCode: 0,
        stdout: 'Test output',
        stderr: '',
        executionTimeMs: 500
      };

      vi.mocked(mockOrchestrator.executeForLanguage).mockResolvedValue(mockResult);

      const config: TestRunConfig = {
        language: 'javascript',
        framework: 'jest',
        command: ['npm', 'test'],
        files: [],
        testPattern: '*.spec.js'
      };

      await testRunner.runTests(config);

      expect(mockOrchestrator.executeForLanguage).toHaveBeenCalledWith(
        'javascript',
        ['npm', 'test', '*.spec.js'],
        expect.any(Object)
      );
    });
  });

  describe('analyzeFailures', () => {
    it('should suggest remediation for common failures', () => {
      const testResult = {
        success: false,
        totalTests: 2,
        passedTests: 1,
        failedTests: 1,
        skippedTests: 0,
        executionTimeMs: 1000,
        failures: [
          {
            testName: 'should import module',
            message: 'Cannot find module "./missing-module"'
          }
        ],
        rawOutput: 'Test output',
        framework: 'jest'
      };

      const suggestions = testRunner.analyzeFailures(testResult);

      expect(suggestions).toContain('Install missing dependencies or check import paths');
    });

    it('should suggest timeout remediation', () => {
      const testResult = {
        success: false,
        totalTests: 1,
        passedTests: 0,
        failedTests: 1,
        skippedTests: 0,
        executionTimeMs: 1000,
        failures: [
          {
            testName: 'slow test',
            message: 'Test timeout exceeded'
          }
        ],
        rawOutput: 'Test output',
        framework: 'jest'
      };

      const suggestions = testRunner.analyzeFailures(testResult);

      expect(suggestions).toContain('Increase test timeout or optimize slow operations');
    });

    it('should suggest coverage improvement', () => {
      const testResult = {
        success: true,
        totalTests: 5,
        passedTests: 5,
        failedTests: 0,
        skippedTests: 0,
        executionTimeMs: 1000,
        failures: [],
        coverage: {
          percentage: 60,
          linesCovered: 60,
          totalLines: 100
        },
        rawOutput: 'Test output',
        framework: 'jest'
      };

      const suggestions = testRunner.analyzeFailures(testResult);

      expect(suggestions).toContain('Consider adding more tests to improve coverage');
    });

    it('should suggest performance optimization for slow tests', () => {
      const testResult = {
        success: true,
        totalTests: 5,
        passedTests: 5,
        failedTests: 0,
        skippedTests: 0,
        executionTimeMs: 35000, // 35 seconds
        failures: [],
        rawOutput: 'Test output',
        framework: 'jest'
      };

      const suggestions = testRunner.analyzeFailures(testResult);

      expect(suggestions).toContain('Tests are running slowly - consider optimizing or parallelizing');
    });

    it('should provide default suggestion when no specific issues found', () => {
      const testResult = {
        success: false,
        totalTests: 1,
        passedTests: 0,
        failedTests: 1,
        skippedTests: 0,
        executionTimeMs: 1000,
        failures: [
          {
            testName: 'unknown failure',
            message: 'Some unknown error occurred'
          }
        ],
        rawOutput: 'Test output',
        framework: 'jest'
      };

      const suggestions = testRunner.analyzeFailures(testResult);

      expect(suggestions).toContain('Review test output and error messages for specific issues');
    });
  });

  describe('getSupportedFrameworks', () => {
    it('should return supported frameworks for JavaScript', () => {
      const frameworks = testRunner.getSupportedFrameworks('javascript');
      
      expect(frameworks).toContain('jest');
      expect(frameworks).toContain('vitest');
    });

    it('should return supported frameworks for Python', () => {
      const frameworks = testRunner.getSupportedFrameworks('python');
      
      expect(frameworks).toContain('pytest');
    });

    it('should return supported frameworks for Java', () => {
      const frameworks = testRunner.getSupportedFrameworks('java');
      
      expect(frameworks).toContain('junit');
    });

    it('should return supported frameworks for Go', () => {
      const frameworks = testRunner.getSupportedFrameworks('go');
      
      expect(frameworks).toContain('go-test');
    });

    it('should return supported frameworks for Rust', () => {
      const frameworks = testRunner.getSupportedFrameworks('rust');
      
      expect(frameworks).toContain('cargo-test');
    });

    it('should return empty array for unsupported language', () => {
      const frameworks = testRunner.getSupportedFrameworks('unsupported');
      
      expect(frameworks).toHaveLength(0);
    });
  });
});