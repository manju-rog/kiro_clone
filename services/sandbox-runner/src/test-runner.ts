/**
 * Test runner integration for sandboxed test execution
 */

import { ContainerOrchestrator } from './container-orchestrator.js';
import { FileInput, ContainerResult } from './types.js';

export interface TestResult {
  /** Overall test run success */
  success: boolean;
  /** Total number of tests */
  totalTests: number;
  /** Number of passed tests */
  passedTests: number;
  /** Number of failed tests */
  failedTests: number;
  /** Number of skipped tests */
  skippedTests: number;
  /** Test execution time in milliseconds */
  executionTimeMs: number;
  /** Test failures with details */
  failures: TestFailure[];
  /** Coverage information if available */
  coverage?: CoverageInfo;
  /** Raw output from test runner */
  rawOutput: string;
  /** Test framework used */
  framework: string;
}

export interface TestFailure {
  /** Test name or description */
  testName: string;
  /** File where test is located */
  file?: string;
  /** Line number of failure */
  line?: number;
  /** Error message */
  message: string;
  /** Stack trace if available */
  stackTrace?: string;
  /** Expected vs actual values */
  assertion?: {
    expected: string;
    actual: string;
  };
}

export interface CoverageInfo {
  /** Overall coverage percentage */
  percentage: number;
  /** Lines covered */
  linesCovered: number;
  /** Total lines */
  totalLines: number;
  /** Branches covered */
  branchesCovered?: number;
  /** Total branches */
  totalBranches?: number;
  /** Functions covered */
  functionsCovered?: number;
  /** Total functions */
  totalFunctions?: number;
  /** Per-file coverage */
  files?: Record<string, FileCoverage>;
}

export interface FileCoverage {
  /** File path */
  path: string;
  /** Coverage percentage for this file */
  percentage: number;
  /** Covered lines */
  coveredLines: number[];
  /** Uncovered lines */
  uncoveredLines: number[];
}

export interface TestRunConfig {
  /** Programming language */
  language: string;
  /** Test framework */
  framework: string;
  /** Test command to run */
  command: string[];
  /** Project files */
  files: FileInput[];
  /** Working directory */
  workingDir?: string;
  /** Environment variables */
  env?: Record<string, string>;
  /** Whether to collect coverage */
  collectCoverage?: boolean;
  /** Test timeout in milliseconds */
  timeoutMs?: number;
  /** Test pattern/filter */
  testPattern?: string;
}

export interface TestFrameworkConfig {
  /** Framework name */
  name: string;
  /** Default test command */
  defaultCommand: string[];
  /** Coverage command */
  coverageCommand?: string[];
  /** Result parser */
  parseResults: (output: string, stderr: string) => TestResult;
  /** Setup files needed for the framework */
  setupFiles?: FileInput[];
}

export class TestRunner {
  private orchestrator: ContainerOrchestrator;
  private frameworks: Map<string, TestFrameworkConfig> = new Map();

  constructor(orchestrator: ContainerOrchestrator) {
    this.orchestrator = orchestrator;
    this.initializeFrameworks();
  }

  /**
   * Run tests for a project
   */
  async runTests(config: TestRunConfig): Promise<TestResult> {
    const framework = this.frameworks.get(config.framework);
    if (!framework) {
      throw new Error(`Unsupported test framework: ${config.framework}`);
    }

    try {
      // Prepare test command
      let command = config.command;
      if (command.length === 0) {
        command = framework.defaultCommand;
      }

      // Add coverage if requested
      if (config.collectCoverage && framework.coverageCommand) {
        command = framework.coverageCommand;
      }

      // Add test pattern if specified
      if (config.testPattern) {
        command = [...command, config.testPattern];
      }

      // Prepare files (include framework setup files)
      const allFiles = [...config.files];
      if (framework.setupFiles) {
        allFiles.push(...framework.setupFiles);
      }

      // Execute tests
      const result = await this.orchestrator.executeForLanguage(
        config.language,
        command,
        {
          framework: config.framework,
          files: allFiles,
          workingDir: config.workingDir,
          env: config.env,
          timeoutMs: config.timeoutMs || 5 * 60 * 1000, // 5 minutes default
          enableNetwork: false // Tests should not need network access
        }
      );

      // Parse results using framework-specific parser
      const testResult = framework.parseResults(result.stdout, result.stderr);
      
      // Add execution time from container
      testResult.executionTimeMs = result.executionTimeMs;
      testResult.framework = config.framework;

      return testResult;
    } catch (error) {
      // Return failed test result with error information
      return {
        success: false,
        totalTests: 0,
        passedTests: 0,
        failedTests: 1,
        skippedTests: 0,
        executionTimeMs: 0,
        failures: [{
          testName: 'Test Execution',
          message: error instanceof Error ? error.message : String(error)
        }],
        rawOutput: error instanceof Error ? error.message : String(error),
        framework: config.framework
      };
    }
  }

  /**
   * Analyze test failures and suggest remediation
   */
  analyzeFailures(testResult: TestResult): string[] {
    const suggestions: string[] = [];

    if (!testResult.success && testResult.failures.length > 0) {
      for (const failure of testResult.failures) {
        // Common failure patterns and suggestions
        if (failure.message.includes('Cannot find module')) {
          suggestions.push('Install missing dependencies or check import paths');
        } else if (failure.message.includes('timeout')) {
          suggestions.push('Increase test timeout or optimize slow operations');
        } else if (failure.message.includes('AssertionError') || failure.message.includes('Expected')) {
          suggestions.push('Review test assertions and expected values');
        } else if (failure.message.includes('ReferenceError')) {
          suggestions.push('Check for undefined variables or missing imports');
        } else if (failure.message.includes('TypeError')) {
          suggestions.push('Verify data types and method signatures');
        } else if (failure.message.includes('SyntaxError')) {
          suggestions.push('Fix syntax errors in test or source code');
        }
      }
    }

    // Coverage-based suggestions
    if (testResult.coverage && testResult.coverage.percentage < 80) {
      suggestions.push('Consider adding more tests to improve coverage');
    }

    // Performance suggestions
    if (testResult.executionTimeMs > 30000) { // 30 seconds
      suggestions.push('Tests are running slowly - consider optimizing or parallelizing');
    }

    return suggestions.length > 0 ? suggestions : ['Review test output and error messages for specific issues'];
  }

  /**
   * Get supported test frameworks for a language
   */
  getSupportedFrameworks(language: string): string[] {
    const frameworks: string[] = [];
    
    for (const [name, config] of this.frameworks) {
      // Simple mapping of frameworks to languages
      if (this.isFrameworkSupportedForLanguage(name, language)) {
        frameworks.push(name);
      }
    }

    return frameworks;
  }

  private initializeFrameworks(): void {
    // Jest (JavaScript/TypeScript)
    this.frameworks.set('jest', {
      name: 'jest',
      defaultCommand: ['npm', 'test'],
      coverageCommand: ['npm', 'run', 'test:coverage'],
      parseResults: this.parseJestResults.bind(this),
      setupFiles: [
        {
          path: 'jest.config.js',
          content: `module.exports = {
  testEnvironment: 'node',
  collectCoverage: true,
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'json'],
  testMatch: ['**/__tests__/**/*.js', '**/?(*.)+(spec|test).js']
};`
        }
      ]
    });

    // Vitest (JavaScript/TypeScript)
    this.frameworks.set('vitest', {
      name: 'vitest',
      defaultCommand: ['npx', 'vitest', 'run'],
      coverageCommand: ['npx', 'vitest', 'run', '--coverage'],
      parseResults: this.parseVitestResults.bind(this)
    });

    // Pytest (Python)
    this.frameworks.set('pytest', {
      name: 'pytest',
      defaultCommand: ['python', '-m', 'pytest', '-v'],
      coverageCommand: ['python', '-m', 'pytest', '--cov=.', '--cov-report=json'],
      parseResults: this.parsePytestResults.bind(this)
    });

    // JUnit (Java)
    this.frameworks.set('junit', {
      name: 'junit',
      defaultCommand: ['mvn', 'test'],
      parseResults: this.parseJUnitResults.bind(this)
    });

    // Go test
    this.frameworks.set('go-test', {
      name: 'go-test',
      defaultCommand: ['go', 'test', '-v', './...'],
      coverageCommand: ['go', 'test', '-v', '-cover', './...'],
      parseResults: this.parseGoTestResults.bind(this)
    });

    // Cargo test (Rust)
    this.frameworks.set('cargo-test', {
      name: 'cargo-test',
      defaultCommand: ['cargo', 'test'],
      parseResults: this.parseCargoTestResults.bind(this)
    });

    // PHPUnit (PHP)
    this.frameworks.set('phpunit', {
      name: 'phpunit',
      defaultCommand: ['./vendor/bin/phpunit'],
      parseResults: this.parsePHPUnitResults.bind(this)
    });

    // RSpec (Ruby)
    this.frameworks.set('rspec', {
      name: 'rspec',
      defaultCommand: ['bundle', 'exec', 'rspec'],
      parseResults: this.parseRSpecResults.bind(this)
    });
  }

  private isFrameworkSupportedForLanguage(framework: string, language: string): boolean {
    const languageFrameworks: Record<string, string[]> = {
      'javascript': ['jest', 'vitest'],
      'typescript': ['jest', 'vitest'],
      'python': ['pytest'],
      'java': ['junit'],
      'go': ['go-test'],
      'rust': ['cargo-test'],
      'php': ['phpunit'],
      'ruby': ['rspec'],
      'csharp': ['nunit', 'xunit']
    };

    return languageFrameworks[language.toLowerCase()]?.includes(framework) || false;
  }

  private parseJestResults(stdout: string, stderr: string): TestResult {
    const output = stdout + stderr;
    
    // Parse Jest output - handle different formats
    let totalTests = 0;
    let passedTests = 0;
    let failedTests = 0;

    // Try different Jest output patterns
    const testMatch1 = output.match(/Tests:\s+(\d+) failed, (\d+) passed, (\d+) total/);
    const testMatch2 = output.match(/Tests:\s+(\d+) passed, (\d+) total/);
    const testMatch3 = output.match(/(\d+) passed, (\d+) total/);

    if (testMatch1) {
      failedTests = parseInt(testMatch1[1]);
      passedTests = parseInt(testMatch1[2]);
      totalTests = parseInt(testMatch1[3]);
    } else if (testMatch2) {
      passedTests = parseInt(testMatch2[1]);
      totalTests = parseInt(testMatch2[2]);
      failedTests = totalTests - passedTests;
    } else if (testMatch3) {
      passedTests = parseInt(testMatch3[1]);
      totalTests = parseInt(testMatch3[2]);
      failedTests = totalTests - passedTests;
    }

    const timeMatch = output.match(/Time:\s+([\d.]+)\s*s/);

    const failures: TestFailure[] = [];
    const failureRegex = /● (.+?)\n\n\s+(.+?)\n/g;
    let match;
    while ((match = failureRegex.exec(output)) !== null) {
      failures.push({
        testName: match[1].trim(),
        message: match[2].trim()
      });
    }

    return {
      success: failedTests === 0,
      totalTests,
      passedTests,
      failedTests,
      skippedTests: 0,
      executionTimeMs: timeMatch ? parseFloat(timeMatch[1]) * 1000 : 0,
      failures,
      rawOutput: output,
      framework: 'jest'
    };
  }

  private parseVitestResults(stdout: string, stderr: string): TestResult {
    const output = stdout + stderr;
    
    // Parse Vitest output
    const testMatch = output.match(/Test Files\s+(\d+) passed \((\d+)\)/);
    const testsMatch = output.match(/Tests\s+(\d+) passed \((\d+)\)/);
    const timeMatch = output.match(/Duration\s+([\d.]+)ms/);

    let totalTests = 0;
    let passedTests = 0;

    if (testsMatch) {
      passedTests = parseInt(testsMatch[1]);
      totalTests = parseInt(testsMatch[2]);
    }

    return {
      success: !output.includes('FAILED'),
      totalTests,
      passedTests,
      failedTests: totalTests - passedTests,
      skippedTests: 0,
      executionTimeMs: timeMatch ? parseFloat(timeMatch[1]) : 0,
      failures: [],
      rawOutput: output,
      framework: 'vitest'
    };
  }

  private parsePytestResults(stdout: string, stderr: string): TestResult {
    const output = stdout + stderr;
    
    // Parse pytest output
    const resultMatch = output.match(/=+ (.+) =+$/m);
    const testMatch = output.match(/(\d+) passed/);
    const failedMatch = output.match(/(\d+) failed/);
    const skippedMatch = output.match(/(\d+) skipped/);

    const passedTests = testMatch ? parseInt(testMatch[1]) : 0;
    const failedTests = failedMatch ? parseInt(failedMatch[1]) : 0;
    const skippedTests = skippedMatch ? parseInt(skippedMatch[1]) : 0;
    const totalTests = passedTests + failedTests + skippedTests;

    return {
      success: failedTests === 0,
      totalTests,
      passedTests,
      failedTests,
      skippedTests,
      executionTimeMs: 0,
      failures: [],
      rawOutput: output,
      framework: 'pytest'
    };
  }

  private parseJUnitResults(stdout: string, stderr: string): TestResult {
    const output = stdout + stderr;
    
    // Parse Maven/JUnit output
    const testMatch = output.match(/Tests run: (\d+), Failures: (\d+), Errors: (\d+), Skipped: (\d+)/);
    
    if (testMatch) {
      const totalTests = parseInt(testMatch[1]);
      const failures = parseInt(testMatch[2]);
      const errors = parseInt(testMatch[3]);
      const skipped = parseInt(testMatch[4]);
      const failedTests = failures + errors;
      const passedTests = totalTests - failedTests - skipped;

      return {
        success: failedTests === 0,
        totalTests,
        passedTests,
        failedTests,
        skippedTests: skipped,
        executionTimeMs: 0,
        failures: [],
        rawOutput: output,
        framework: 'junit'
      };
    }

    return {
      success: !output.includes('FAILURE'),
      totalTests: 0,
      passedTests: 0,
      failedTests: 0,
      skippedTests: 0,
      executionTimeMs: 0,
      failures: [],
      rawOutput: output,
      framework: 'junit'
    };
  }

  private parseGoTestResults(stdout: string, stderr: string): TestResult {
    const output = stdout + stderr;
    
    // Parse Go test output - count individual test runs
    const testRunMatches = output.match(/=== RUN\s+Test\w+/g);
    const passMatches = output.match(/--- PASS: Test\w+/g);
    const failMatches = output.match(/--- FAIL: Test\w+/g);
    
    const totalTests = testRunMatches ? testRunMatches.length : 0;
    const passedTests = passMatches ? passMatches.length : 0;
    const failedTests = failMatches ? failMatches.length : 0;

    return {
      success: failedTests === 0 && totalTests > 0,
      totalTests,
      passedTests,
      failedTests,
      skippedTests: 0,
      executionTimeMs: 0,
      failures: [],
      rawOutput: output,
      framework: 'go-test'
    };
  }

  private parseCargoTestResults(stdout: string, stderr: string): TestResult {
    const output = stdout + stderr;
    
    // Parse Cargo test output
    const resultMatch = output.match(/test result: (\w+)\. (\d+) passed; (\d+) failed; (\d+) ignored/);
    
    if (resultMatch) {
      const success = resultMatch[1] === 'ok';
      const passedTests = parseInt(resultMatch[2]);
      const failedTests = parseInt(resultMatch[3]);
      const skippedTests = parseInt(resultMatch[4]);
      const totalTests = passedTests + failedTests + skippedTests;

      return {
        success,
        totalTests,
        passedTests,
        failedTests,
        skippedTests,
        executionTimeMs: 0,
        failures: [],
        rawOutput: output,
        framework: 'cargo-test'
      };
    }

    return {
      success: !output.includes('FAILED'),
      totalTests: 0,
      passedTests: 0,
      failedTests: 0,
      skippedTests: 0,
      executionTimeMs: 0,
      failures: [],
      rawOutput: output,
      framework: 'cargo-test'
    };
  }

  private parsePHPUnitResults(stdout: string, stderr: string): TestResult {
    const output = stdout + stderr;
    
    // Parse PHPUnit output
    const resultMatch = output.match(/OK \((\d+) tests?, (\d+) assertions?\)/);
    const failureMatch = output.match(/FAILURES!\nTests: (\d+), Assertions: \d+, Failures: (\d+)/);
    
    if (resultMatch) {
      const totalTests = parseInt(resultMatch[1]);
      return {
        success: true,
        totalTests,
        passedTests: totalTests,
        failedTests: 0,
        skippedTests: 0,
        executionTimeMs: 0,
        failures: [],
        rawOutput: output,
        framework: 'phpunit'
      };
    } else if (failureMatch) {
      const totalTests = parseInt(failureMatch[1]);
      const failedTests = parseInt(failureMatch[2]);
      const passedTests = totalTests - failedTests;

      return {
        success: false,
        totalTests,
        passedTests,
        failedTests,
        skippedTests: 0,
        executionTimeMs: 0,
        failures: [],
        rawOutput: output,
        framework: 'phpunit'
      };
    }

    return {
      success: !output.includes('FAILURES!'),
      totalTests: 0,
      passedTests: 0,
      failedTests: 0,
      skippedTests: 0,
      executionTimeMs: 0,
      failures: [],
      rawOutput: output,
      framework: 'phpunit'
    };
  }

  private parseRSpecResults(stdout: string, stderr: string): TestResult {
    const output = stdout + stderr;
    
    // Parse RSpec output
    const resultMatch = output.match(/(\d+) examples?, (\d+) failures?/);
    
    if (resultMatch) {
      const totalTests = parseInt(resultMatch[1]);
      const failedTests = parseInt(resultMatch[2]);
      const passedTests = totalTests - failedTests;

      return {
        success: failedTests === 0,
        totalTests,
        passedTests,
        failedTests,
        skippedTests: 0,
        executionTimeMs: 0,
        failures: [],
        rawOutput: output,
        framework: 'rspec'
      };
    }

    return {
      success: !output.includes('failures'),
      totalTests: 0,
      passedTests: 0,
      failedTests: 0,
      skippedTests: 0,
      executionTimeMs: 0,
      failures: [],
      rawOutput: output,
      framework: 'rspec'
    };
  }
}