// Risk assessment for code changes
import { RiskAssessment, CodePatch, FilePatch } from '../types';
import { ChangeImpact, CodeModification } from './types';

export class RiskAssessor {
  /**
   * Assess risks associated with a code patch
   */
  static assessPatchRisks(patch: CodePatch): RiskAssessment[] {
    const risks: RiskAssessment[] = [];
    
    for (const filePatch of patch.files) {
      risks.push(...this.assessFilePatchRisks(filePatch));
    }
    
    // Assess overall patch risks
    risks.push(...this.assessOverallRisks(patch));
    
    return this.deduplicateAndPrioritize(risks);
  }

  /**
   * Assess risks for individual file patches
   */
  private static assessFilePatchRisks(filePatch: FilePatch): RiskAssessment[] {
    const risks: RiskAssessment[] = [];
    
    // File size risk
    if (filePatch.size.additions + filePatch.size.deletions > 100) {
      risks.push({
        level: 'medium',
        category: 'compatibility',
        description: `Large change in ${filePatch.path} (${filePatch.size.additions + filePatch.size.deletions} lines)`,
        mitigation: 'Review changes carefully and ensure comprehensive testing'
      });
    }
    
    // Critical file risk
    if (this.isCriticalFile(filePatch.path)) {
      risks.push({
        level: 'high',
        category: 'breaking_change',
        description: `Modification to critical file: ${filePatch.path}`,
        mitigation: 'Ensure backward compatibility and thorough testing'
      });
    }
    
    // Configuration file risk
    if (this.isConfigurationFile(filePatch.path)) {
      risks.push({
        level: 'medium',
        category: 'compatibility',
        description: `Configuration file modified: ${filePatch.path}`,
        mitigation: 'Verify configuration changes don\'t break existing functionality'
      });
    }
    
    // Database migration risk
    if (this.isDatabaseMigration(filePatch.path)) {
      risks.push({
        level: 'high',
        category: 'breaking_change',
        description: `Database migration file: ${filePatch.path}`,
        mitigation: 'Ensure migration is reversible and test with production-like data'
      });
    }
    
    // Security-sensitive file risk
    if (this.isSecuritySensitive(filePatch.path)) {
      risks.push({
        level: 'high',
        category: 'security',
        description: `Security-sensitive file modified: ${filePatch.path}`,
        mitigation: 'Conduct security review and penetration testing'
      });
    }
    
    // Test file deletion risk
    if (filePatch.changeType === 'delete' && this.isTestFile(filePatch.path)) {
      risks.push({
        level: 'medium',
        category: 'compatibility',
        description: `Test file deleted: ${filePatch.path}`,
        mitigation: 'Ensure test coverage is maintained by other tests'
      });
    }
    
    // Analyze diff content for specific risks
    risks.push(...this.analyzeDiffContent(filePatch));
    
    return risks;
  }

  /**
   * Assess overall patch risks
   */
  private static assessOverallRisks(patch: CodePatch): RiskAssessment[] {
    const risks: RiskAssessment[] = [];
    
    // Multiple file risk
    if (patch.files.length > 10) {
      risks.push({
        level: 'medium',
        category: 'compatibility',
        description: `Large patch affecting ${patch.files.length} files`,
        mitigation: 'Break down into smaller, focused changes if possible'
      });
    }
    
    // Cross-module changes
    const modules = new Set(patch.files.map(f => this.extractModule(f.path)));
    if (modules.size > 3) {
      risks.push({
        level: 'medium',
        category: 'compatibility',
        description: `Changes span multiple modules: ${Array.from(modules).join(', ')}`,
        mitigation: 'Ensure inter-module compatibility and integration testing'
      });
    }
    
    // No test changes risk
    const hasTestChanges = patch.files.some(f => this.isTestFile(f.path));
    const hasCodeChanges = patch.files.some(f => !this.isTestFile(f.path) && !this.isDocumentationFile(f.path));
    
    if (hasCodeChanges && !hasTestChanges) {
      risks.push({
        level: 'medium',
        category: 'compatibility',
        description: 'Code changes without corresponding test updates',
        mitigation: 'Add or update tests to cover the new functionality'
      });
    }
    
    return risks;
  }

  /**
   * Analyze diff content for specific risk patterns
   */
  private static analyzeDiffContent(filePatch: FilePatch): RiskAssessment[] {
    const risks: RiskAssessment[] = [];
    const diffContent = filePatch.diff;
    
    // API breaking changes
    if (this.hasAPIBreakingChanges(diffContent)) {
      risks.push({
        level: 'high',
        category: 'breaking_change',
        description: 'Potential API breaking changes detected',
        mitigation: 'Ensure backward compatibility or provide migration guide'
      });
    }
    
    // Performance-sensitive changes
    if (this.hasPerformanceRisks(diffContent)) {
      risks.push({
        level: 'medium',
        category: 'performance',
        description: 'Changes may impact performance',
        mitigation: 'Run performance benchmarks and profiling'
      });
    }
    
    // Security-sensitive patterns
    if (this.hasSecurityRisks(diffContent)) {
      risks.push({
        level: 'high',
        category: 'security',
        description: 'Security-sensitive code patterns detected',
        mitigation: 'Conduct security review and vulnerability assessment'
      });
    }
    
    // Error handling changes
    if (this.hasErrorHandlingChanges(diffContent)) {
      risks.push({
        level: 'medium',
        category: 'compatibility',
        description: 'Error handling logic modified',
        mitigation: 'Verify error scenarios are properly handled'
      });
    }
    
    // Dependency changes
    if (this.hasDependencyChanges(diffContent)) {
      risks.push({
        level: 'medium',
        category: 'compatibility',
        description: 'Dependency imports/exports modified',
        mitigation: 'Ensure all dependent code is updated accordingly'
      });
    }
    
    return risks;
  }

  /**
   * Check if file is critical to system operation
   */
  private static isCriticalFile(filePath: string): boolean {
    const criticalPatterns = [
      /\/index\.(ts|js)$/,
      /\/main\.(ts|js)$/,
      /\/app\.(ts|js)$/,
      /\/server\.(ts|js)$/,
      /package\.json$/,
      /tsconfig\.json$/,
      /webpack\.config\./,
      /vite\.config\./,
      /rollup\.config\./
    ];
    
    return criticalPatterns.some(pattern => pattern.test(filePath));
  }

  /**
   * Check if file is a configuration file
   */
  private static isConfigurationFile(filePath: string): boolean {
    const configPatterns = [
      /\.config\.(ts|js|json)$/,
      /\.env$/,
      /\.env\./,
      /docker-compose\./,
      /Dockerfile$/,
      /\.yml$/,
      /\.yaml$/,
      /\.toml$/
    ];
    
    return configPatterns.some(pattern => pattern.test(filePath));
  }

  /**
   * Check if file is a database migration
   */
  private static isDatabaseMigration(filePath: string): boolean {
    return filePath.includes('migration') || 
           filePath.includes('migrate') ||
           /\/\d+_.*\.(sql|ts|js)$/.test(filePath);
  }

  /**
   * Check if file contains security-sensitive code
   */
  private static isSecuritySensitive(filePath: string): boolean {
    const securityPatterns = [
      /auth/i,
      /security/i,
      /crypto/i,
      /password/i,
      /token/i,
      /session/i,
      /permission/i,
      /middleware/i
    ];
    
    return securityPatterns.some(pattern => pattern.test(filePath));
  }

  /**
   * Check if file is a test file
   */
  private static isTestFile(filePath: string): boolean {
    return filePath.includes('.test.') || 
           filePath.includes('.spec.') ||
           filePath.includes('__tests__') ||
           filePath.endsWith('_test.py') ||
           filePath.startsWith('test_');
  }

  /**
   * Check if file is documentation
   */
  private static isDocumentationFile(filePath: string): boolean {
    return filePath.endsWith('.md') ||
           filePath.endsWith('.txt') ||
           filePath.includes('README') ||
           filePath.includes('CHANGELOG') ||
           filePath.includes('docs/');
  }

  /**
   * Extract module name from file path
   */
  private static extractModule(filePath: string): string {
    const parts = filePath.split('/');
    if (parts.length > 2) {
      return parts[1]; // Assume second part is module name
    }
    return 'root';
  }

  /**
   * Check for API breaking changes in diff
   */
  private static hasAPIBreakingChanges(diff: string): boolean {
    const breakingPatterns = [
      /-\s*export\s+(function|class|interface|type)/,
      /-\s*public\s+(function|method)/,
      /\-.*\bpublic\b.*\(/,
      /-.*function.*\(/,
      /-.*class\s+\w+/
    ];
    
    return breakingPatterns.some(pattern => pattern.test(diff));
  }

  /**
   * Check for performance-sensitive changes
   */
  private static hasPerformanceRisks(diff: string): boolean {
    const performancePatterns = [
      /\+.*for\s*\(/,
      /\+.*while\s*\(/,
      /\+.*forEach/,
      /\+.*map\(/,
      /\+.*filter\(/,
      /\+.*reduce\(/,
      /\+.*setTimeout/,
      /\+.*setInterval/,
      /\+.*Promise\.all/,
      /\+.*async\s+function/
    ];
    
    return performancePatterns.some(pattern => pattern.test(diff));
  }

  /**
   * Check for security risks in diff
   */
  private static hasSecurityRisks(diff: string): boolean {
    const securityPatterns = [
      /\+.*eval\(/,
      /\+.*innerHTML/,
      /\+.*document\.write/,
      /\+.*exec\(/,
      /\+.*system\(/,
      /\+.*shell_exec/,
      /\+.*password/i,
      /\+.*secret/i,
      /\+.*token/i,
      /\+.*api[_-]?key/i
    ];
    
    return securityPatterns.some(pattern => pattern.test(diff));
  }

  /**
   * Check for error handling changes
   */
  private static hasErrorHandlingChanges(diff: string): boolean {
    const errorPatterns = [
      /[+-].*try\s*{/,
      /[+-].*catch\s*\(/,
      /[+-].*throw\s+/,
      /[+-].*Error\(/,
      /[+-].*exception/i
    ];
    
    return errorPatterns.some(pattern => pattern.test(diff));
  }

  /**
   * Check for dependency changes
   */
  private static hasDependencyChanges(diff: string): boolean {
    const dependencyPatterns = [
      /[+-].*import\s+/,
      /[+-].*from\s+['"`]/,
      /[+-].*require\(/,
      /[+-].*export\s+/
    ];
    
    return dependencyPatterns.some(pattern => pattern.test(diff));
  }

  /**
   * Remove duplicate risks and prioritize by severity
   */
  private static deduplicateAndPrioritize(risks: RiskAssessment[]): RiskAssessment[] {
    const uniqueRisks = new Map<string, RiskAssessment>();
    
    for (const risk of risks) {
      const key = `${risk.category}-${risk.description}`;
      const existing = uniqueRisks.get(key);
      
      if (!existing || this.getRiskPriority(risk.level) > this.getRiskPriority(existing.level)) {
        uniqueRisks.set(key, risk);
      }
    }
    
    return Array.from(uniqueRisks.values())
      .sort((a, b) => this.getRiskPriority(b.level) - this.getRiskPriority(a.level));
  }

  /**
   * Get numeric priority for risk level
   */
  private static getRiskPriority(level: string): number {
    const priorities = { critical: 4, high: 3, medium: 2, low: 1 };
    return priorities[level as keyof typeof priorities] || 0;
  }
}