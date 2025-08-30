/**
 * Security manager for container isolation and secret detection
 */

import * as path from 'path';
import * as crypto from 'crypto';

export interface SecurityConfig {
  /** Whether to enable network access */
  enableNetwork: boolean;
  /** Allowed outbound hosts (if network enabled) */
  allowedHosts?: string[];
  /** Maximum execution time in milliseconds */
  maxExecutionTimeMs: number;
  /** Maximum memory usage in bytes */
  maxMemoryBytes: number;
  /** Maximum disk usage in bytes */
  maxDiskBytes: number;
  /** Whether to enable secret detection */
  enableSecretDetection: boolean;
  /** Custom secret patterns */
  customSecretPatterns?: RegExp[];
  /** Paths to exclude from processing */
  excludePaths?: string[];
}

export interface SecurityViolation {
  /** Violation type */
  type: SecurityViolationType;
  /** Severity level */
  severity: 'low' | 'medium' | 'high' | 'critical';
  /** Violation message */
  message: string;
  /** File path where violation occurred */
  file?: string;
  /** Line number */
  line?: number;
  /** Column number */
  column?: number;
  /** Detected value (masked) */
  detectedValue?: string;
  /** Remediation suggestion */
  remediation?: string;
}

export type SecurityViolationType = 
  | 'hardcoded-secret'
  | 'network-access'
  | 'file-access'
  | 'resource-limit'
  | 'unsafe-code'
  | 'path-traversal'
  | 'command-injection';

export interface SecretPattern {
  /** Pattern name */
  name: string;
  /** Regular expression pattern */
  pattern: RegExp;
  /** Confidence level (0-1) */
  confidence: number;
  /** Description */
  description: string;
}

export interface SanitizedContent {
  /** Original content with secrets masked */
  content: string;
  /** List of detected secrets */
  secrets: DetectedSecret[];
  /** Whether any secrets were found */
  hasSecrets: boolean;
}

export interface DetectedSecret {
  /** Secret type */
  type: string;
  /** Line number */
  line: number;
  /** Column number */
  column: number;
  /** Masked value */
  maskedValue: string;
  /** Confidence level */
  confidence: number;
}

export class SecurityManager {
  private config: SecurityConfig;
  private secretPatterns: SecretPattern[];

  constructor(config: SecurityConfig) {
    this.config = config;
    this.secretPatterns = this.initializeSecretPatterns();
  }

  /**
   * Validate security configuration for container execution
   */
  validateSecurityConfig(requestedConfig: Partial<SecurityConfig>): SecurityViolation[] {
    const violations: SecurityViolation[] = [];

    // Check network access
    if (requestedConfig.enableNetwork && !this.config.enableNetwork) {
      violations.push({
        type: 'network-access',
        severity: 'high',
        message: 'Network access is not allowed by security policy',
        remediation: 'Disable network access or request approval from administrator'
      });
    }

    // Check resource limits
    if (requestedConfig.maxMemoryBytes && requestedConfig.maxMemoryBytes > this.config.maxMemoryBytes) {
      violations.push({
        type: 'resource-limit',
        severity: 'medium',
        message: `Requested memory (${requestedConfig.maxMemoryBytes}) exceeds limit (${this.config.maxMemoryBytes})`,
        remediation: 'Reduce memory requirements or request higher limits'
      });
    }

    if (requestedConfig.maxExecutionTimeMs && requestedConfig.maxExecutionTimeMs > this.config.maxExecutionTimeMs) {
      violations.push({
        type: 'resource-limit',
        severity: 'medium',
        message: `Requested execution time (${requestedConfig.maxExecutionTimeMs}ms) exceeds limit (${this.config.maxExecutionTimeMs}ms)`,
        remediation: 'Reduce execution time or optimize code performance'
      });
    }

    return violations;
  }

  /**
   * Sanitize content by detecting and masking secrets
   */
  sanitizeContent(content: string, filePath?: string): SanitizedContent {
    if (!this.config.enableSecretDetection) {
      return {
        content,
        secrets: [],
        hasSecrets: false
      };
    }

    const lines = content.split('\n');
    const secrets: DetectedSecret[] = [];
    let sanitizedContent = content;

    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
      const line = lines[lineIndex];
      
      for (const pattern of this.secretPatterns) {
        const matches = line.matchAll(new RegExp(pattern.pattern, 'g'));
        
        for (const match of matches) {
          if (match.index !== undefined) {
            const detectedValue = match[0];
            const maskedValue = this.maskSecret(detectedValue);
            
            secrets.push({
              type: pattern.name,
              line: lineIndex + 1,
              column: match.index + 1,
              maskedValue,
              confidence: pattern.confidence
            });

            // Replace in sanitized content
            sanitizedContent = sanitizedContent.replace(detectedValue, maskedValue);
          }
        }
      }
    }

    // Check custom patterns if provided
    if (this.config.customSecretPatterns) {
      for (const customPattern of this.config.customSecretPatterns) {
        const matches = content.matchAll(new RegExp(customPattern, 'g'));
        
        for (const match of matches) {
          if (match.index !== undefined) {
            const detectedValue = match[0];
            const maskedValue = this.maskSecret(detectedValue);
            
            secrets.push({
              type: 'custom-pattern',
              line: this.getLineNumber(content, match.index),
              column: this.getColumnNumber(content, match.index),
              maskedValue,
              confidence: 0.8
            });

            sanitizedContent = sanitizedContent.replace(detectedValue, maskedValue);
          }
        }
      }
    }

    return {
      content: sanitizedContent,
      secrets,
      hasSecrets: secrets.length > 0
    };
  }

  /**
   * Validate file paths for security violations
   */
  validateFilePaths(filePaths: string[]): SecurityViolation[] {
    const violations: SecurityViolation[] = [];

    for (const filePath of filePaths) {
      // Check for path traversal attempts
      if (this.isPathTraversal(filePath)) {
        violations.push({
          type: 'path-traversal',
          severity: 'high',
          message: `Path traversal attempt detected: ${filePath}`,
          file: filePath,
          remediation: 'Use relative paths within the project directory'
        });
      }

      // Check excluded paths
      if (this.isExcludedPath(filePath)) {
        violations.push({
          type: 'file-access',
          severity: 'medium',
          message: `Access to excluded path: ${filePath}`,
          file: filePath,
          remediation: 'Remove access to sensitive directories'
        });
      }
    }

    return violations;
  }

  /**
   * Sanitize environment variables
   */
  sanitizeEnvironmentVariables(env: Record<string, string>): Record<string, string> {
    const sanitized: Record<string, string> = {};

    for (const [key, value] of Object.entries(env)) {
      // Skip potentially sensitive environment variables
      if (this.isSensitiveEnvVar(key)) {
        continue;
      }

      // Sanitize the value
      const sanitizedResult = this.sanitizeContent(value);
      sanitized[key] = sanitizedResult.content;
    }

    return sanitized;
  }

  /**
   * Generate secure temporary directory name
   */
  generateSecureTempDir(): string {
    const randomBytes = crypto.randomBytes(16);
    const timestamp = Date.now();
    return `forge-sandbox-${timestamp}-${randomBytes.toString('hex')}`;
  }

  /**
   * Validate command for injection attempts
   */
  validateCommand(command: string[]): SecurityViolation[] {
    const violations: SecurityViolation[] = [];

    for (let i = 0; i < command.length; i++) {
      const arg = command[i];
      
      // Check for command injection patterns
      if (this.hasCommandInjection(arg)) {
        violations.push({
          type: 'command-injection',
          severity: 'critical',
          message: `Potential command injection in argument ${i}: ${arg}`,
          detectedValue: this.maskSecret(arg),
          remediation: 'Use parameterized commands and avoid shell metacharacters'
        });
      }

      // Check for unsafe commands
      if (this.isUnsafeCommand(arg)) {
        violations.push({
          type: 'unsafe-code',
          severity: 'high',
          message: `Unsafe command detected: ${arg}`,
          remediation: 'Use safer alternatives or run in restricted environment'
        });
      }
    }

    return violations;
  }

  private initializeSecretPatterns(): SecretPattern[] {
    return [
      {
        name: 'aws-access-key',
        pattern: /AKIA[0-9A-Z]{16}/g,
        confidence: 0.9,
        description: 'AWS Access Key ID'
      },
      {
        name: 'github-token',
        pattern: /ghp_[A-Za-z0-9]{34,40}/g,
        confidence: 0.95,
        description: 'GitHub Personal Access Token'
      },
      {
        name: 'slack-token',
        pattern: /xox[baprs]-[A-Za-z0-9-]{10,48}/g,
        confidence: 0.9,
        description: 'Slack Token'
      },
      {
        name: 'jwt-token',
        pattern: /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
        confidence: 0.8,
        description: 'JWT Token'
      },
      {
        name: 'api-key',
        pattern: /(?:api[_-]?key|apikey)\s*[:=]\s*["']?([A-Za-z0-9_-]{20,})/gi,
        confidence: 0.8,
        description: 'Generic API Key'
      },
      {
        name: 'password',
        pattern: /(?:password|passwd|pwd)\s*[:=]\s*["']?([^"'\s]{8,})/gi,
        confidence: 0.7,
        description: 'Password'
      },
      {
        name: 'private-key',
        pattern: /-----BEGIN [A-Z ]+PRIVATE KEY-----/g,
        confidence: 0.95,
        description: 'Private Key'
      },
      {
        name: 'database-url',
        pattern: /(?:mongodb|mysql|postgres|redis):\/\/[^\s"']+/gi,
        confidence: 0.85,
        description: 'Database Connection String'
      },
      // AWS Secret Key - more specific pattern to avoid false positives
      {
        name: 'aws-secret-key',
        pattern: /(?:aws[_-]?secret[_-]?(?:access[_-]?)?key|secret[_-]?access[_-]?key)\s*[:=]\s*["']?([A-Za-z0-9/+=]{40})["']?/gi,
        confidence: 0.8,
        description: 'AWS Secret Access Key'
      }
    ];
  }

  private maskSecret(secret: string): string {
    if (secret.length <= 4) {
      return '*'.repeat(secret.length);
    }
    
    const visibleChars = 2;
    const start = secret.substring(0, visibleChars);
    const end = secret.substring(secret.length - visibleChars);
    const masked = '*'.repeat(Math.max(4, secret.length - visibleChars * 2));
    
    return `${start}${masked}${end}`;
  }

  private getLineNumber(content: string, index: number): number {
    return content.substring(0, index).split('\n').length;
  }

  private getColumnNumber(content: string, index: number): number {
    const beforeIndex = content.substring(0, index);
    const lastNewline = beforeIndex.lastIndexOf('\n');
    return index - lastNewline;
  }

  private isPathTraversal(filePath: string): boolean {
    const normalized = path.normalize(filePath);
    return normalized.includes('..') || 
           normalized.startsWith('/') || 
           normalized.includes('~') ||
           /^[a-zA-Z]:/.test(normalized); // Windows drive letters
  }

  private isExcludedPath(filePath: string): boolean {
    if (!this.config.excludePaths) return false;
    
    const normalized = path.normalize(filePath);
    return this.config.excludePaths.some(excludePath => 
      normalized.startsWith(path.normalize(excludePath))
    );
  }

  private isSensitiveEnvVar(key: string): boolean {
    const sensitivePatterns = [
      /password/i,
      /secret/i,
      /key/i,
      /token/i,
      /auth/i,
      /credential/i,
      /private/i
    ];

    return sensitivePatterns.some(pattern => pattern.test(key));
  }

  private hasCommandInjection(arg: string): boolean {
    const injectionPatterns = [
      /[;&|`$(){}[\]]/,  // Shell metacharacters
      /\$\(/,            // Command substitution
      /`.*`/,            // Backticks
      /\|\s*\w+/,        // Pipes
      /&&|\|\|/,         // Logical operators
      />\s*\/|<\s*\//    // Redirections to system paths
    ];

    return injectionPatterns.some(pattern => pattern.test(arg));
  }

  private isUnsafeCommand(command: string): boolean {
    const unsafeCommands = [
      'rm', 'rmdir', 'del', 'format', 'fdisk',
      'dd', 'mkfs', 'mount', 'umount',
      'sudo', 'su', 'chmod', 'chown',
      'passwd', 'useradd', 'userdel',
      'iptables', 'netsh', 'ifconfig',
      'reboot', 'shutdown', 'halt',
      'kill', 'killall', 'pkill'
    ];

    return unsafeCommands.includes(command.toLowerCase());
  }
}

/**
 * Default security configuration
 */
export const DEFAULT_SECURITY_CONFIG: SecurityConfig = {
  enableNetwork: false,
  allowedHosts: [],
  maxExecutionTimeMs: 5 * 60 * 1000, // 5 minutes
  maxMemoryBytes: 1024 * 1024 * 1024, // 1GB
  maxDiskBytes: 2048 * 1024 * 1024, // 2GB
  enableSecretDetection: true,
  excludePaths: [
    '/etc',
    '/var',
    '/usr',
    '/bin',
    '/sbin',
    '/root',
    '/home',
    'node_modules',
    '.git',
    '.env',
    'secrets',
    'credentials'
  ]
};

/**
 * Create a security manager with default configuration
 */
export function createSecurityManager(overrides?: Partial<SecurityConfig>): SecurityManager {
  const config = { ...DEFAULT_SECURITY_CONFIG, ...overrides };
  return new SecurityManager(config);
}