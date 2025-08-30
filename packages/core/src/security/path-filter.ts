import { RedZoneConfig, RedZoneViolation } from './types';
import * as path from 'path';

export class PathFilter {
  private config: RedZoneConfig;

  constructor(config?: Partial<RedZoneConfig>) {
    this.config = {
      excludedPaths: [
        '.env',
        '.env.local',
        '.env.production',
        '.env.development',
        'config/secrets.yml',
        'config/database.yml',
        'config/credentials.yml',
        'private/',
        'secrets/',
        'credentials/',
        '.ssh/',
        '.aws/',
        '.gcp/',
        'node_modules/',
        '.git/',
        'vendor/',
        '__pycache__/',
        '.pytest_cache/',
        'coverage/',
        'dist/',
        'build/',
        'target/',
        'bin/',
        'obj/',
      ],
      excludedPatterns: [
        /\.key$/i,
        /\.pem$/i,
        /\.p12$/i,
        /\.pfx$/i,
        /\.jks$/i,
        /\.keystore$/i,
        /\.crt$/i,
        /\.cer$/i,
        /\.der$/i,
        /password/i,
        /secret/i,
        /credential/i,
        /token/i,
        /\.env\./i,
        /config.*secret/i,
        /private.*key/i,
      ],
      allowOverrides: true,
      overrideApprovals: [],
      ...config,
    };
  }

  public isPathAllowed(filePath: string): { allowed: boolean; violation?: RedZoneViolation } {
    const normalizedPath = this.normalizePath(filePath);

    // Check exact path matches
    for (const excludedPath of this.config.excludedPaths) {
      if (this.matchesPath(normalizedPath, excludedPath)) {
        const violation: RedZoneViolation = {
          path: filePath,
          reason: `Path matches excluded pattern: ${excludedPath}`,
          severity: 'error',
          canOverride: this.config.allowOverrides,
        };
        return { allowed: false, violation };
      }
    }

    // Check pattern matches
    for (const pattern of this.config.excludedPatterns) {
      if (pattern.test(normalizedPath)) {
        const violation: RedZoneViolation = {
          path: filePath,
          reason: `Path matches excluded regex pattern: ${pattern.source}`,
          severity: 'error',
          canOverride: this.config.allowOverrides,
        };
        return { allowed: false, violation };
      }
    }

    return { allowed: true };
  }

  public filterContent(content: string, filePath: string): { 
    filtered: boolean; 
    content: string; 
    violation?: RedZoneViolation 
  } {
    const pathCheck = this.isPathAllowed(filePath);
    
    if (!pathCheck.allowed) {
      return {
        filtered: true,
        content: `[REDACTED: File ${filePath} is in a restricted zone]`,
        violation: pathCheck.violation!,
      };
    }

    // Additional content-based filtering
    const contentViolation = this.checkContentSensitivity(content, filePath);
    if (contentViolation) {
      return {
        filtered: true,
        content: `[REDACTED: File contains sensitive content - ${contentViolation.reason}]`,
        violation: contentViolation,
      };
    }

    return {
      filtered: false,
      content,
    };
  }

  public batchFilterPaths(paths: string[]): {
    allowed: string[];
    blocked: string[];
    violations: RedZoneViolation[];
  } {
    const allowed: string[] = [];
    const blocked: string[] = [];
    const violations: RedZoneViolation[] = [];

    for (const filePath of paths) {
      const result = this.isPathAllowed(filePath);
      if (result.allowed) {
        allowed.push(filePath);
      } else {
        blocked.push(filePath);
        if (result.violation) {
          violations.push(result.violation);
        }
      }
    }

    return { allowed, blocked, violations };
  }

  public addExcludedPath(pathPattern: string): void {
    if (!this.config.excludedPaths.includes(pathPattern)) {
      this.config.excludedPaths.push(pathPattern);
    }
  }

  public removeExcludedPath(pathPattern: string): boolean {
    const index = this.config.excludedPaths.indexOf(pathPattern);
    if (index >= 0) {
      this.config.excludedPaths.splice(index, 1);
      return true;
    }
    return false;
  }

  public addExcludedPattern(pattern: RegExp): void {
    // Check if pattern already exists
    const exists = this.config.excludedPatterns.some(p => p.source === pattern.source);
    if (!exists) {
      this.config.excludedPatterns.push(pattern);
    }
  }

  public removeExcludedPattern(pattern: RegExp): boolean {
    const index = this.config.excludedPatterns.findIndex(p => p.source === pattern.source);
    if (index >= 0) {
      this.config.excludedPatterns.splice(index, 1);
      return true;
    }
    return false;
  }

  public approveOverride(filePath: string, approver: string): void {
    const approval = `${filePath}:${approver}:${Date.now()}`;
    if (!this.config.overrideApprovals.includes(approval)) {
      this.config.overrideApprovals.push(approval);
    }
  }

  public isOverrideApproved(filePath: string): boolean {
    return this.config.overrideApprovals.some(approval => 
      approval.startsWith(`${filePath}:`)
    );
  }

  public revokeOverride(filePath: string): boolean {
    const initialLength = this.config.overrideApprovals.length;
    this.config.overrideApprovals = this.config.overrideApprovals.filter(
      approval => !approval.startsWith(`${filePath}:`)
    );
    return this.config.overrideApprovals.length < initialLength;
  }

  public getConfig(): RedZoneConfig {
    return { ...this.config };
  }

  public updateConfig(config: Partial<RedZoneConfig>): void {
    this.config = { ...this.config, ...config };
  }

  public getViolationSummary(paths: string[]): {
    totalPaths: number;
    allowedPaths: number;
    blockedPaths: number;
    violations: RedZoneViolation[];
    severityCounts: Record<string, number>;
  } {
    const result = this.batchFilterPaths(paths);
    const severityCounts: Record<string, number> = {};

    for (const violation of result.violations) {
      severityCounts[violation.severity] = (severityCounts[violation.severity] || 0) + 1;
    }

    return {
      totalPaths: paths.length,
      allowedPaths: result.allowed.length,
      blockedPaths: result.blocked.length,
      violations: result.violations,
      severityCounts,
    };
  }

  private normalizePath(filePath: string): string {
    // Normalize path separators and remove leading ./
    return path.normalize(filePath).replace(/^\.\//, '').replace(/\\/g, '/');
  }

  private matchesPath(filePath: string, pattern: string): boolean {
    const normalizedPattern = this.normalizePath(pattern);
    
    // Exact match
    if (filePath === normalizedPattern) {
      return true;
    }

    // Directory match (pattern ends with /)
    if (normalizedPattern.endsWith('/')) {
      return filePath.startsWith(normalizedPattern);
    }

    // File in directory match
    if (filePath.startsWith(normalizedPattern + '/')) {
      return true;
    }

    // Wildcard matching
    if (normalizedPattern.includes('*')) {
      const regexPattern = normalizedPattern
        .replace(/\./g, '\\.')
        .replace(/\*/g, '.*');
      return new RegExp(`^${regexPattern}$`).test(filePath);
    }

    return false;
  }

  private checkContentSensitivity(content: string, filePath: string): RedZoneViolation | null {
    // Check for high-density secret patterns
    const secretPatterns = [
      /-----BEGIN [A-Z ]+PRIVATE KEY-----/i,
      /password\s*[:=]\s*[^\s\n]{8,}/i,
      /secret\s*[:=]\s*[^\s\n]{8,}/i,
      /token\s*[:=]\s*[^\s\n]{16,}/i,
      /api[_-]?key\s*[:=]\s*[^\s\n]{16,}/i,
    ];

    for (const pattern of secretPatterns) {
      if (pattern.test(content)) {
        return {
          path: filePath,
          reason: `Content contains sensitive pattern: ${pattern.source}`,
          severity: 'warning',
          canOverride: this.config.allowOverrides,
        };
      }
    }

    // Check for high concentration of base64-like strings
    const base64Matches = content.match(/[A-Za-z0-9+/]{16,}={0,2}/g);
    if (base64Matches && base64Matches.length > 5) {
      return {
        path: filePath,
        reason: 'Content contains multiple base64-encoded strings (potential secrets)',
        severity: 'warning',
        canOverride: this.config.allowOverrides,
      };
    }

    return null;
  }

  public validatePatternSyntax(pattern: string): { valid: boolean; error?: string } {
    try {
      new RegExp(pattern);
      return { valid: true };
    } catch (error) {
      return { 
        valid: false, 
        error: error instanceof Error ? error.message : 'Invalid regex pattern' 
      };
    }
  }

  public testPathPattern(pattern: string, testPath: string): boolean {
    try {
      return this.matchesPath(this.normalizePath(testPath), pattern);
    } catch {
      return false;
    }
  }

  public getDefaultExclusions(): { paths: string[]; patterns: string[] } {
    return {
      paths: [
        '.env*',
        'config/secrets*',
        'private/',
        '.ssh/',
        '.aws/',
        'node_modules/',
        '.git/',
      ],
      patterns: [
        '\\.key$',
        '\\.pem$',
        'password',
        'secret',
        'credential',
        'token',
      ],
    };
  }
}