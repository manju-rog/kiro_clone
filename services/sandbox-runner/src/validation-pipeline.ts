/**
 * Validation pipeline for code quality checks
 */

import { ContainerOrchestrator } from './container-orchestrator.js';
import { TestRunner, TestResult } from './test-runner.js';
import { FileInput } from './types.js';

export interface ValidationResult {
  /** Overall validation success */
  success: boolean;
  /** Individual check results */
  checks: ValidationCheck[];
  /** Overall score (0-100) */
  score: number;
  /** Execution time for all checks */
  executionTimeMs: number;
  /** Suggestions for improvement */
  suggestions: string[];
}

export interface ValidationCheck {
  /** Check type */
  type: ValidationCheckType;
  /** Check name */
  name: string;
  /** Check success */
  success: boolean;
  /** Check score (0-100) */
  score: number;
  /** Execution time */
  executionTimeMs: number;
  /** Output/results */
  output: string;
  /** Issues found */
  issues: ValidationIssue[];
}

export type ValidationCheckType = 'test' | 'lint' | 'typecheck' | 'security' | 'format' | 'build';

export interface ValidationIssue {
  /** Issue severity */
  severity: 'error' | 'warning' | 'info';
  /** File path */
  file?: string;
  /** Line number */
  line?: number;
  /** Column number */
  column?: number;
  /** Issue message */
  message: string;
  /** Rule or check that triggered this issue */
  rule?: string;
}

export interface ValidationConfig {
  /** Programming language */
  language: string;
  /** Project files */
  files: FileInput[];
  /** Checks to run */
  checks: ValidationCheckType[];
  /** Test framework (if running tests) */
  testFramework?: string;
  /** Working directory */
  workingDir?: string;
  /** Environment variables */
  env?: Record<string, string>;
  /** Timeout for validation */
  timeoutMs?: number;
  /** Whether to fail fast on first error */
  failFast?: boolean;
}

export class ValidationPipeline {
  private orchestrator: ContainerOrchestrator;
  private testRunner: TestRunner;

  constructor(orchestrator: ContainerOrchestrator) {
    this.orchestrator = orchestrator;
    this.testRunner = new TestRunner(orchestrator);
  }

  /**
   * Run validation pipeline
   */
  async validate(config: ValidationConfig): Promise<ValidationResult> {
    const startTime = Date.now();
    const checks: ValidationCheck[] = [];
    let overallSuccess = true;

    for (const checkType of config.checks) {
      try {
        const check = await this.runCheck(checkType, config);
        checks.push(check);

        if (!check.success) {
          overallSuccess = false;
          if (config.failFast) {
            break;
          }
        }
      } catch (error) {
        checks.push({
          type: checkType,
          name: checkType,
          success: false,
          score: 0,
          executionTimeMs: 0,
          output: error instanceof Error ? error.message : String(error),
          issues: [{
            severity: 'error',
            message: error instanceof Error ? error.message : String(error)
          }]
        });
        overallSuccess = false;

        if (config.failFast) {
          break;
        }
      }
    }

    const executionTimeMs = Date.now() - startTime;
    const score = this.calculateOverallScore(checks);
    const suggestions = this.generateSuggestions(checks);

    return {
      success: overallSuccess,
      checks,
      score,
      executionTimeMs,
      suggestions
    };
  }

  private async runCheck(checkType: ValidationCheckType, config: ValidationConfig): Promise<ValidationCheck> {
    const startTime = Date.now();

    switch (checkType) {
      case 'test':
        return this.runTestCheck(config, startTime);
      case 'lint':
        return this.runLintCheck(config, startTime);
      case 'typecheck':
        return this.runTypeCheck(config, startTime);
      case 'security':
        return this.runSecurityCheck(config, startTime);
      case 'format':
        return this.runFormatCheck(config, startTime);
      case 'build':
        return this.runBuildCheck(config, startTime);
      default:
        throw new Error(`Unsupported check type: ${checkType}`);
    }
  }

  private async runTestCheck(config: ValidationConfig, startTime: number): Promise<ValidationCheck> {
    if (!config.testFramework) {
      throw new Error('Test framework must be specified for test check');
    }

    const testResult = await this.testRunner.runTests({
      language: config.language,
      framework: config.testFramework,
      command: [],
      files: config.files,
      workingDir: config.workingDir,
      env: config.env,
      collectCoverage: true,
      timeoutMs: config.timeoutMs
    });

    const executionTimeMs = Date.now() - startTime;
    const score = this.calculateTestScore(testResult);
    const issues = this.convertTestFailuresToIssues(testResult);

    return {
      type: 'test',
      name: `Tests (${config.testFramework})`,
      success: testResult.success,
      score,
      executionTimeMs,
      output: testResult.rawOutput,
      issues
    };
  }

  private async runLintCheck(config: ValidationConfig, startTime: number): Promise<ValidationCheck> {
    const lintCommand = this.getLintCommand(config.language);
    
    const result = await this.orchestrator.executeForLanguage(
      config.language,
      lintCommand,
      {
        files: config.files,
        workingDir: config.workingDir,
        env: config.env,
        timeoutMs: config.timeoutMs,
        enableNetwork: false
      }
    );

    const executionTimeMs = Date.now() - startTime;
    const issues = this.parseLintOutput(result.stdout + result.stderr, config.language);
    const score = this.calculateLintScore(issues);

    return {
      type: 'lint',
      name: `Lint (${config.language})`,
      success: result.exitCode === 0,
      score,
      executionTimeMs,
      output: result.stdout + result.stderr,
      issues
    };
  }

  private async runTypeCheck(config: ValidationConfig, startTime: number): Promise<ValidationCheck> {
    const typeCheckCommand = this.getTypeCheckCommand(config.language);
    
    if (!typeCheckCommand) {
      // Language doesn't support type checking
      return {
        type: 'typecheck',
        name: `Type Check (${config.language})`,
        success: true,
        score: 100,
        executionTimeMs: 0,
        output: 'Type checking not applicable for this language',
        issues: []
      };
    }

    const result = await this.orchestrator.executeForLanguage(
      config.language,
      typeCheckCommand,
      {
        files: config.files,
        workingDir: config.workingDir,
        env: config.env,
        timeoutMs: config.timeoutMs,
        enableNetwork: false
      }
    );

    const executionTimeMs = Date.now() - startTime;
    const issues = this.parseTypeCheckOutput(result.stdout + result.stderr, config.language);
    const score = issues.length === 0 ? 100 : Math.max(0, 100 - issues.length * 10);

    return {
      type: 'typecheck',
      name: `Type Check (${config.language})`,
      success: result.exitCode === 0,
      score,
      executionTimeMs,
      output: result.stdout + result.stderr,
      issues
    };
  }

  private async runSecurityCheck(config: ValidationConfig, startTime: number): Promise<ValidationCheck> {
    // Basic security checks - in a real implementation, this would use tools like
    // Semgrep, Bandit, ESLint security rules, etc.
    const securityIssues: ValidationIssue[] = [];

    // Check for common security patterns in code
    for (const file of config.files) {
      const content = file.content;
      
      // Check for hardcoded secrets
      if (this.containsHardcodedSecrets(content)) {
        securityIssues.push({
          severity: 'error',
          file: file.path,
          message: 'Potential hardcoded secret detected',
          rule: 'hardcoded-secrets'
        });
      }

      // Check for SQL injection patterns
      if (this.containsSQLInjectionRisk(content)) {
        securityIssues.push({
          severity: 'warning',
          file: file.path,
          message: 'Potential SQL injection vulnerability',
          rule: 'sql-injection'
        });
      }

      // Check for unsafe eval usage
      if (content.includes('eval(') && (config.language === 'javascript' || config.language === 'typescript')) {
        securityIssues.push({
          severity: 'warning',
          file: file.path,
          message: 'Use of eval() can be dangerous',
          rule: 'no-eval'
        });
      }
    }

    const executionTimeMs = Date.now() - startTime;
    const score = securityIssues.length === 0 ? 100 : Math.max(0, 100 - securityIssues.length * 20);

    return {
      type: 'security',
      name: 'Security Check',
      success: securityIssues.filter(i => i.severity === 'error').length === 0,
      score,
      executionTimeMs,
      output: `Found ${securityIssues.length} security issues`,
      issues: securityIssues
    };
  }

  private async runFormatCheck(config: ValidationConfig, startTime: number): Promise<ValidationCheck> {
    const formatCommand = this.getFormatCommand(config.language);
    
    if (!formatCommand) {
      return {
        type: 'format',
        name: `Format Check (${config.language})`,
        success: true,
        score: 100,
        executionTimeMs: 0,
        output: 'Formatting check not available for this language',
        issues: []
      };
    }

    const result = await this.orchestrator.executeForLanguage(
      config.language,
      formatCommand,
      {
        files: config.files,
        workingDir: config.workingDir,
        env: config.env,
        timeoutMs: config.timeoutMs,
        enableNetwork: false
      }
    );

    const executionTimeMs = Date.now() - startTime;
    const issues = this.parseFormatOutput(result.stdout + result.stderr);
    const score = issues.length === 0 ? 100 : Math.max(0, 100 - issues.length * 5);

    return {
      type: 'format',
      name: `Format Check (${config.language})`,
      success: result.exitCode === 0,
      score,
      executionTimeMs,
      output: result.stdout + result.stderr,
      issues
    };
  }

  private async runBuildCheck(config: ValidationConfig, startTime: number): Promise<ValidationCheck> {
    const buildCommand = this.getBuildCommand(config.language);
    
    const result = await this.orchestrator.executeForLanguage(
      config.language,
      buildCommand,
      {
        files: config.files,
        workingDir: config.workingDir,
        env: config.env,
        timeoutMs: config.timeoutMs,
        enableNetwork: true // Build might need to download dependencies
      }
    );

    const executionTimeMs = Date.now() - startTime;
    const issues = this.parseBuildOutput(result.stdout + result.stderr);
    const score = result.exitCode === 0 ? 100 : 0;

    return {
      type: 'build',
      name: `Build (${config.language})`,
      success: result.exitCode === 0,
      score,
      executionTimeMs,
      output: result.stdout + result.stderr,
      issues
    };
  }

  private getLintCommand(language: string): string[] {
    const commands: Record<string, string[]> = {
      'javascript': ['npx', 'eslint', '.'],
      'typescript': ['npx', 'eslint', '.'],
      'python': ['python', '-m', 'flake8', '.'],
      'go': ['golint', './...'],
      'rust': ['cargo', 'clippy'],
      'java': ['mvn', 'checkstyle:check'],
      'php': ['./vendor/bin/phpcs'],
      'ruby': ['rubocop']
    };

    return commands[language] || ['echo', 'No linter available'];
  }

  private getTypeCheckCommand(language: string): string[] | null {
    const commands: Record<string, string[]> = {
      'typescript': ['npx', 'tsc', '--noEmit'],
      'python': ['python', '-m', 'mypy', '.'],
      'java': ['mvn', 'compile'],
      'csharp': ['dotnet', 'build', '--verbosity', 'quiet']
    };

    return commands[language] || null;
  }

  private getFormatCommand(language: string): string[] | null {
    const commands: Record<string, string[]> = {
      'javascript': ['npx', 'prettier', '--check', '.'],
      'typescript': ['npx', 'prettier', '--check', '.'],
      'python': ['python', '-m', 'black', '--check', '.'],
      'go': ['gofmt', '-l', '.'],
      'rust': ['cargo', 'fmt', '--check'],
      'java': ['mvn', 'spotless:check']
    };

    return commands[language] || null;
  }

  private getBuildCommand(language: string): string[] {
    const commands: Record<string, string[]> = {
      'javascript': ['npm', 'run', 'build'],
      'typescript': ['npx', 'tsc'],
      'python': ['python', '-m', 'py_compile', '*.py'],
      'go': ['go', 'build', './...'],
      'rust': ['cargo', 'build'],
      'java': ['mvn', 'compile'],
      'php': ['composer', 'install'],
      'ruby': ['bundle', 'install'],
      'csharp': ['dotnet', 'build']
    };

    return commands[language] || ['echo', 'No build command available'];
  }

  private calculateTestScore(testResult: TestResult): number {
    if (testResult.totalTests === 0) return 0;
    
    const passRate = testResult.passedTests / testResult.totalTests;
    let score = passRate * 80; // 80% for passing tests
    
    // Add coverage bonus
    if (testResult.coverage) {
      score += (testResult.coverage.percentage / 100) * 20; // 20% for coverage
    }
    
    return Math.round(Math.min(100, score));
  }

  private calculateLintScore(issues: ValidationIssue[]): number {
    if (issues.length === 0) return 100;
    
    const errorCount = issues.filter(i => i.severity === 'error').length;
    const warningCount = issues.filter(i => i.severity === 'warning').length;
    
    // Errors are more severe than warnings
    const penalty = errorCount * 15 + warningCount * 5;
    
    return Math.max(0, 100 - penalty);
  }

  private calculateOverallScore(checks: ValidationCheck[]): number {
    if (checks.length === 0) return 0;
    
    const totalScore = checks.reduce((sum, check) => sum + check.score, 0);
    return Math.round(totalScore / checks.length);
  }

  private generateSuggestions(checks: ValidationCheck[]): string[] {
    const suggestions: string[] = [];
    
    for (const check of checks) {
      if (!check.success) {
        switch (check.type) {
          case 'test':
            suggestions.push('Fix failing tests and improve test coverage');
            break;
          case 'lint':
            suggestions.push('Address linting issues to improve code quality');
            break;
          case 'typecheck':
            suggestions.push('Fix type errors to ensure type safety');
            break;
          case 'security':
            suggestions.push('Address security vulnerabilities');
            break;
          case 'format':
            suggestions.push('Format code according to style guidelines');
            break;
          case 'build':
            suggestions.push('Fix build errors to ensure code compiles');
            break;
        }
      }
    }
    
    return suggestions.length > 0 ? suggestions : ['All checks passed - great job!'];
  }

  private convertTestFailuresToIssues(testResult: TestResult): ValidationIssue[] {
    return testResult.failures.map(failure => ({
      severity: 'error' as const,
      file: failure.file,
      line: failure.line,
      message: failure.message,
      rule: 'test-failure'
    }));
  }

  private parseLintOutput(output: string, language: string): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    
    // Basic parsing - in a real implementation, this would be more sophisticated
    const lines = output.split('\n');
    
    for (const line of lines) {
      if (line.includes('error') || line.includes('warning')) {
        const severity = line.includes('error') ? 'error' : 'warning';
        issues.push({
          severity,
          message: line.trim(),
          rule: 'lint'
        });
      }
    }
    
    return issues;
  }

  private parseTypeCheckOutput(output: string, language: string): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    const lines = output.split('\n');
    
    for (const line of lines) {
      if (line.includes('error') && !line.includes('0 errors')) {
        issues.push({
          severity: 'error',
          message: line.trim(),
          rule: 'type-error'
        });
      }
    }
    
    return issues;
  }

  private parseFormatOutput(output: string): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    const lines = output.split('\n');
    
    for (const line of lines) {
      if (line.trim() && !line.includes('All matched files use Prettier code style')) {
        issues.push({
          severity: 'warning',
          message: `Formatting issue: ${line.trim()}`,
          rule: 'format'
        });
      }
    }
    
    return issues;
  }

  private parseBuildOutput(output: string): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    const lines = output.split('\n');
    
    for (const line of lines) {
      if (line.includes('ERROR') || line.includes('FAILED')) {
        issues.push({
          severity: 'error',
          message: line.trim(),
          rule: 'build-error'
        });
      }
    }
    
    return issues;
  }

  private containsHardcodedSecrets(content: string): boolean {
    const secretPatterns = [
      /password\s*=\s*["'][^"']+["']/i,
      /api[_-]?key\s*=\s*["'][^"']+["']/i,
      /secret\s*=\s*["'][^"']+["']/i,
      /token\s*=\s*["'][^"']+["']/i
    ];
    
    return secretPatterns.some(pattern => pattern.test(content));
  }

  private containsSQLInjectionRisk(content: string): boolean {
    // Very basic SQL injection detection
    return /query\s*\+\s*|"SELECT.*"\s*\+/.test(content);
  }
}