// Code validation pipeline for multiple languages and tools
import { 
  ValidationResult, 
  LintResult, 
  TypeCheckResult, 
  TestResult,
  FilePatch,
  Result
} from '../types';
import * as fs from 'fs/promises';
import * as path from 'path';

export interface ValidationConfig {
  workspaceRoot: string;
  enableLinting: boolean;
  enableTypeChecking: boolean;
  enableTesting: boolean;
  linters: LinterConfig[];
  typeCheckers: TypeCheckerConfig[];
  testRunners: TestRunnerConfig[];
}

export interface LinterConfig {
  name: string;
  language: string;
  command: string;
  args: string[];
  configFile?: string;
  extensions: string[];
}

export interface TypeCheckerConfig {
  name: string;
  language: string;
  command: string;
  args: string[];
  configFile?: string;
  extensions: string[];
}

export interface TestRunnerConfig {
  name: string;
  language: string;
  command: string;
  args: string[];
  testPattern: string;
  extensions: string[];
}

export class ValidationPipeline {
  private config: ValidationConfig;

  constructor(config: ValidationConfig) {
    this.config = config;
  }

  /**
   * Validate a list of file patches
   */
  async validatePatches(patches: FilePatch[]): Promise<Result<ValidationResult>> {
    try {
      const validation: ValidationResult = {
        isValid: true,
        errors: [],
        warnings: [],
        linting: [],
        typeChecking: [],
        tests: []
      };

      // Group patches by language for efficient validation
      const patchesByLanguage = this.groupPatchesByLanguage(patches);

      for (const [language, languagePatches] of patchesByLanguage) {
        // Run linting
        if (this.config.enableLinting) {
          const lintResults = await this.runLinting(language, languagePatches);
          validation.linting.push(...lintResults);
          
          // Check for lint errors
          for (const result of lintResults) {
            if (!result.passed) {
              validation.isValid = false;
              validation.errors.push(...result.issues.filter(i => i.severity === 'error').map(issue => ({
                file: result.file,
                line: issue.line,
                column: issue.column,
                message: issue.message,
                rule: issue.rule,
                severity: 'error' as const
              })));
              
              validation.warnings.push(...result.issues.filter(i => i.severity === 'warning').map(issue => ({
                file: result.file,
                line: issue.line,
                column: issue.column,
                message: issue.message,
                rule: issue.rule
              })));
            }
          }
        }

        // Run type checking
        if (this.config.enableTypeChecking) {
          const typeResults = await this.runTypeChecking(language, languagePatches);
          validation.typeChecking.push(...typeResults);
          
          // Check for type errors
          for (const result of typeResults) {
            if (!result.passed) {
              validation.isValid = false;
              validation.errors.push(...result.errors.map(error => ({
                file: result.file,
                line: error.line,
                column: error.column,
                message: error.message,
                rule: `TS${error.code}`,
                severity: 'error' as const
              })));
            }
          }
        }

        // Run tests
        if (this.config.enableTesting) {
          const testResults = await this.runTests(language, languagePatches);
          validation.tests.push(...testResults);
          
          // Check for test failures
          for (const result of testResults) {
            if (!result.passed) {
              validation.isValid = false;
              const failedTests = result.tests.filter(t => t.status === 'failed');
              validation.errors.push(...failedTests.map(test => ({
                file: result.file,
                line: 1,
                column: 1,
                message: `Test failed: ${test.name} - ${test.error || 'Unknown error'}`,
                rule: 'test-failure',
                severity: 'error' as const
              })));
            }
          }
        }
      }

      return { success: true, data: validation };
    } catch (error) {
      return {
        success: false,
        error: error as Error
      };
    }
  }

  /**
   * Run linting for files of a specific language
   */
  private async runLinting(language: string, patches: FilePatch[]): Promise<LintResult[]> {
    const results: LintResult[] = [];
    const linters = this.config.linters.filter(l => l.language === language);

    for (const linter of linters) {
      for (const patch of patches) {
        if (this.shouldProcessFile(patch.path, linter.extensions)) {
          try {
            const result = await this.executeLinter(linter, patch);
            results.push(result);
          } catch (error) {
            // If linter fails, create a result with the error
            results.push({
              file: patch.path,
              issues: [{
                line: 1,
                column: 1,
                message: `Linter error: ${(error as Error).message}`,
                rule: 'linter-error',
                severity: 'error'
              }],
              passed: false
            });
          }
        }
      }
    }

    return results;
  }

  /**
   * Run type checking for files of a specific language
   */
  private async runTypeChecking(language: string, patches: FilePatch[]): Promise<TypeCheckResult[]> {
    const results: TypeCheckResult[] = [];
    const typeCheckers = this.config.typeCheckers.filter(tc => tc.language === language);

    for (const typeChecker of typeCheckers) {
      for (const patch of patches) {
        if (this.shouldProcessFile(patch.path, typeChecker.extensions)) {
          try {
            const result = await this.executeTypeChecker(typeChecker, patch);
            results.push(result);
          } catch (error) {
            // If type checker fails, create a result with the error
            results.push({
              file: patch.path,
              errors: [{
                line: 1,
                column: 1,
                message: `Type checker error: ${(error as Error).message}`,
                code: 0
              }],
              passed: false
            });
          }
        }
      }
    }

    return results;
  }

  /**
   * Run tests for files of a specific language
   */
  private async runTests(language: string, patches: FilePatch[]): Promise<TestResult[]> {
    const results: TestResult[] = [];
    const testRunners = this.config.testRunners.filter(tr => tr.language === language);

    for (const testRunner of testRunners) {
      // Find test files related to the patches
      const testFiles = await this.findRelatedTestFiles(patches, testRunner);
      
      for (const testFile of testFiles) {
        try {
          const result = await this.executeTestRunner(testRunner, testFile);
          results.push(result);
        } catch (error) {
          // If test runner fails, create a result with the error
          results.push({
            file: testFile,
            passed: false,
            duration: 0,
            tests: [{
              name: 'Test execution',
              status: 'failed',
              duration: 0,
              error: `Test runner error: ${(error as Error).message}`
            }]
          });
        }
      }
    }

    return results;
  }

  /**
   * Execute a linter on a file patch
   */
  private async executeLinter(linter: LinterConfig, patch: FilePatch): Promise<LintResult> {
    // This is a simplified implementation
    // In practice, you'd execute the actual linter command
    
    console.log(`Running ${linter.name} on ${patch.path}`);
    
    // Mock implementation for demonstration
    const issues = this.mockLintIssues(patch);
    
    return {
      file: patch.path,
      issues,
      passed: issues.filter(i => i.severity === 'error').length === 0
    };
  }

  /**
   * Execute a type checker on a file patch
   */
  private async executeTypeChecker(typeChecker: TypeCheckerConfig, patch: FilePatch): Promise<TypeCheckResult> {
    // This is a simplified implementation
    // In practice, you'd execute the actual type checker command
    
    console.log(`Running ${typeChecker.name} on ${patch.path}`);
    
    // Mock implementation for demonstration
    const errors = this.mockTypeErrors(patch);
    
    return {
      file: patch.path,
      errors,
      passed: errors.length === 0
    };
  }

  /**
   * Execute a test runner on a test file
   */
  private async executeTestRunner(testRunner: TestRunnerConfig, testFile: string): Promise<TestResult> {
    // This is a simplified implementation
    // In practice, you'd execute the actual test runner command
    
    console.log(`Running ${testRunner.name} on ${testFile}`);
    
    // Mock implementation for demonstration
    const tests = this.mockTestResults(testFile);
    const passed = tests.every(t => t.status === 'passed');
    
    return {
      file: testFile,
      passed,
      duration: tests.reduce((sum, t) => sum + t.duration, 0),
      tests
    };
  }

  /**
   * Group patches by programming language
   */
  private groupPatchesByLanguage(patches: FilePatch[]): Map<string, FilePatch[]> {
    const groups = new Map<string, FilePatch[]>();
    
    for (const patch of patches) {
      const language = patch.language;
      if (!groups.has(language)) {
        groups.set(language, []);
      }
      groups.get(language)!.push(patch);
    }
    
    return groups;
  }

  /**
   * Check if a file should be processed by a tool based on extensions
   */
  private shouldProcessFile(filePath: string, extensions: string[]): boolean {
    const ext = path.extname(filePath).toLowerCase();
    return extensions.includes(ext);
  }

  /**
   * Find test files related to the given patches
   */
  private async findRelatedTestFiles(patches: FilePatch[], testRunner: TestRunnerConfig): Promise<string[]> {
    const testFiles: string[] = [];
    
    for (const patch of patches) {
      // Skip if the patch itself is a test file
      if (patch.path.includes('.test.') || patch.path.includes('.spec.')) {
        testFiles.push(patch.path);
        continue;
      }
      
      // Find corresponding test files
      const baseName = patch.path.replace(/\.(ts|js|py|java)$/, '');
      const possibleTestFiles = [
        `${baseName}.test.${this.getExtension(patch.language)}`,
        `${baseName}.spec.${this.getExtension(patch.language)}`,
        `${baseName}_test.${this.getExtension(patch.language)}`,
        `test_${baseName}.${this.getExtension(patch.language)}`
      ];
      
      for (const testFile of possibleTestFiles) {
        try {
          const fullPath = path.join(this.config.workspaceRoot, testFile);
          await fs.access(fullPath);
          testFiles.push(testFile);
        } catch (error) {
          // Test file doesn't exist, continue
        }
      }
    }
    
    return [...new Set(testFiles)]; // Remove duplicates
  }

  /**
   * Get file extension for a language
   */
  private getExtension(language: string): string {
    const extensions: Record<string, string> = {
      'typescript': 'ts',
      'javascript': 'js',
      'python': 'py',
      'java': 'java',
      'go': 'go',
      'rust': 'rs',
      'cpp': 'cpp',
      'c': 'c'
    };
    
    return extensions[language] || 'txt';
  }

  /**
   * Mock lint issues for demonstration
   */
  private mockLintIssues(patch: FilePatch): Array<{
    line: number;
    column: number;
    message: string;
    rule: string;
    severity: 'error' | 'warning' | 'info';
  }> {
    const issues = [];
    
    // Check for common issues based on file content patterns
    if (patch.diff.includes('console.log')) {
      issues.push({
        line: 5,
        column: 1,
        message: 'Unexpected console statement',
        rule: 'no-console',
        severity: 'warning' as const
      });
    }
    
    if (patch.diff.includes('any')) {
      issues.push({
        line: 3,
        column: 10,
        message: 'Unexpected any. Specify a different type',
        rule: '@typescript-eslint/no-explicit-any',
        severity: 'warning' as const
      });
    }
    
    if (patch.diff.includes('==')) {
      issues.push({
        line: 7,
        column: 15,
        message: 'Expected === and instead saw ==',
        rule: 'eqeqeq',
        severity: 'error' as const
      });
    }
    
    return issues;
  }

  /**
   * Mock type errors for demonstration
   */
  private mockTypeErrors(patch: FilePatch): Array<{
    line: number;
    column: number;
    message: string;
    code: number;
  }> {
    const errors = [];
    
    // Check for common type issues
    if (patch.language === 'typescript' && patch.diff.includes('string | number')) {
      errors.push({
        line: 4,
        column: 20,
        message: 'Type string | number is not assignable to type string',
        code: 2322
      });
    }
    
    return errors;
  }

  /**
   * Mock test results for demonstration
   */
  private mockTestResults(testFile: string): Array<{
    name: string;
    status: 'passed' | 'failed' | 'skipped';
    duration: number;
    error?: string;
  }> {
    const tests = [
      {
        name: 'should create instance',
        status: 'passed' as const,
        duration: 5
      },
      {
        name: 'should handle valid input',
        status: 'passed' as const,
        duration: 12
      }
    ];
    
    // Add a failing test occasionally for demonstration
    if (testFile.includes('error')) {
      tests.push({
        name: 'should handle error case',
        status: 'failed' as const,
        duration: 8,
        error: 'Expected error to be thrown but none was thrown'
      });
    }
    
    return tests;
  }
}

/**
 * Create default validation configuration
 */
export function createDefaultValidationConfig(workspaceRoot: string): ValidationConfig {
  return {
    workspaceRoot,
    enableLinting: true,
    enableTypeChecking: true,
    enableTesting: true,
    linters: [
      {
        name: 'ESLint',
        language: 'typescript',
        command: 'eslint',
        args: ['--format', 'json'],
        configFile: '.eslintrc.js',
        extensions: ['.ts', '.tsx', '.js', '.jsx']
      },
      {
        name: 'ESLint',
        language: 'javascript',
        command: 'eslint',
        args: ['--format', 'json'],
        configFile: '.eslintrc.js',
        extensions: ['.js', '.jsx']
      },
      {
        name: 'Pylint',
        language: 'python',
        command: 'pylint',
        args: ['--output-format=json'],
        extensions: ['.py']
      },
      {
        name: 'Checkstyle',
        language: 'java',
        command: 'checkstyle',
        args: ['-f', 'xml'],
        extensions: ['.java']
      }
    ],
    typeCheckers: [
      {
        name: 'TypeScript',
        language: 'typescript',
        command: 'tsc',
        args: ['--noEmit', '--pretty', 'false'],
        configFile: 'tsconfig.json',
        extensions: ['.ts', '.tsx']
      },
      {
        name: 'MyPy',
        language: 'python',
        command: 'mypy',
        args: ['--show-error-codes'],
        extensions: ['.py']
      }
    ],
    testRunners: [
      {
        name: 'Jest',
        language: 'typescript',
        command: 'jest',
        args: ['--json', '--coverage'],
        testPattern: '**/*.{test,spec}.{ts,tsx,js,jsx}',
        extensions: ['.ts', '.tsx', '.js', '.jsx']
      },
      {
        name: 'Jest',
        language: 'javascript',
        command: 'jest',
        args: ['--json', '--coverage'],
        testPattern: '**/*.{test,spec}.{js,jsx}',
        extensions: ['.js', '.jsx']
      },
      {
        name: 'Pytest',
        language: 'python',
        command: 'pytest',
        args: ['--json-report', '--json-report-file=/tmp/pytest.json'],
        testPattern: '**/test_*.py',
        extensions: ['.py']
      },
      {
        name: 'JUnit',
        language: 'java',
        command: 'mvn',
        args: ['test'],
        testPattern: '**/Test*.java',
        extensions: ['.java']
      }
    ]
  };
}