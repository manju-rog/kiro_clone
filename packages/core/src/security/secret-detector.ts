import { SecretPattern, SecretMatch, SecretDetectionResult, SecretDetectionConfig } from './types';

export class SecretDetector {
  private config: SecretDetectionConfig;
  private defaultPatterns: SecretPattern[];

  constructor(config?: Partial<SecretDetectionConfig>) {
    this.defaultPatterns = this.createDefaultPatterns();
    this.config = {
      patterns: this.defaultPatterns,
      maskChar: '*',
      contextLength: 20,
      bypassContexts: [],
      customPatterns: [],
      ...config,
    };
  }

  private createDefaultPatterns(): SecretPattern[] {
    return [
      {
        name: 'AWS Access Key',
        pattern: /AKIA[0-9A-Z]{16}/gi,
        description: 'AWS Access Key ID',
        severity: 'high',
        enabled: true,
      },
      {
        name: 'AWS Secret Key',
        pattern: /[A-Za-z0-9/+=]{40}/g,
        description: 'AWS Secret Access Key (40 chars)',
        severity: 'high',
        enabled: true,
      },
      {
        name: 'GitHub Token',
        pattern: /gh[pousr]_[A-Za-z0-9_]{36,255}/gi,
        description: 'GitHub Personal Access Token',
        severity: 'high',
        enabled: true,
      },
      {
        name: 'OpenAI API Key',
        pattern: /sk-[A-Za-z0-9]{48}/gi,
        description: 'OpenAI API Key',
        severity: 'high',
        enabled: true,
      },
      {
        name: 'Anthropic API Key',
        pattern: /sk-ant-api03-[A-Za-z0-9\-_]{95}/gi,
        description: 'Anthropic Claude API Key',
        severity: 'high',
        enabled: true,
      },
      {
        name: 'Google API Key',
        pattern: /AIza[0-9A-Za-z\-_]{35}/gi,
        description: 'Google API Key',
        severity: 'high',
        enabled: true,
      },
      {
        name: 'JWT Token',
        pattern: /eyJ[A-Za-z0-9\-_=]+\.[A-Za-z0-9\-_=]+\.?[A-Za-z0-9\-_.+/=]*/gi,
        description: 'JSON Web Token',
        severity: 'medium',
        enabled: true,
      },
      {
        name: 'Generic API Key',
        pattern: /(?:api[_-]?key|apikey)[\s=:'"]*([A-Za-z0-9\-_]{16,})/gi,
        description: 'Generic API Key pattern',
        severity: 'medium',
        enabled: true,
      },
      {
        name: 'Database URL',
        pattern: /(mongodb|mysql|postgresql|redis):\/\/[^\s'"]+/gi,
        description: 'Database connection string',
        severity: 'high',
        enabled: true,
      },
      {
        name: 'Private Key',
        pattern: /-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+PRIVATE KEY-----/gi,
        description: 'Private key in PEM format',
        severity: 'high',
        enabled: true,
      },
      {
        name: 'Email Address',
        pattern: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi,
        description: 'Email address',
        severity: 'low',
        enabled: false, // Disabled by default as it may have false positives
      },
      {
        name: 'Credit Card',
        pattern: /\b(?:\d{4}[-\s]?){3}\d{4}\b/gi,
        description: 'Credit card number',
        severity: 'high',
        enabled: true,
      },
      {
        name: 'SSH Key',
        pattern: /ssh-[a-z0-9]+ [A-Za-z0-9+/=]+/gi,
        description: 'SSH public key',
        severity: 'medium',
        enabled: true,
      },
    ];
  }

  public detectSecrets(content: string, context?: string): SecretDetectionResult {
    const matches: SecretMatch[] = [];
    let maskedContent = content;

    // Check if this context should bypass detection
    if (context && this.shouldBypassDetection(context)) {
      return {
        hasSecrets: false,
        matches: [],
        maskedContent: content,
        originalLength: content.length,
        maskedLength: content.length,
      };
    }

    // Combine default and custom patterns
    const allPatterns = [
      ...this.config.patterns.filter(p => p.enabled),
      ...this.config.customPatterns.filter(p => p.enabled),
    ];

    // Check each pattern
    for (const pattern of allPatterns) {
      const regex = new RegExp(pattern.pattern.source, pattern.pattern.flags);
      let match;

      while ((match = regex.exec(content)) !== null) {
        const secretMatch: SecretMatch = {
          pattern,
          match: match[0],
          startIndex: match.index,
          endIndex: match.index + match[0].length,
          context: this.extractContext(content, match.index, match[0].length),
        };

        matches.push(secretMatch);

        // Mask the secret in the content
        const maskLength = Math.min(match[0].length, 8); // Limit mask length for readability
        const mask = this.config.maskChar.repeat(maskLength);
        maskedContent = maskedContent.substring(0, match.index) + 
                      mask + 
                      maskedContent.substring(match.index + match[0].length);

        // Prevent infinite loop for global regex
        if (!pattern.pattern.global) {
          break;
        }
      }
    }

    return {
      hasSecrets: matches.length > 0,
      matches,
      maskedContent,
      originalLength: content.length,
      maskedLength: maskedContent.length,
    };
  }

  public maskSecrets(content: string, context?: string): string {
    return this.detectSecrets(content, context).maskedContent;
  }

  public hasSecrets(content: string, context?: string): boolean {
    return this.detectSecrets(content, context).hasSecrets;
  }

  public addCustomPattern(pattern: SecretPattern): void {
    this.config.customPatterns.push(pattern);
  }

  public removeCustomPattern(name: string): boolean {
    const index = this.config.customPatterns.findIndex(p => p.name === name);
    if (index >= 0) {
      this.config.customPatterns.splice(index, 1);
      return true;
    }
    return false;
  }

  public updateConfig(config: Partial<SecretDetectionConfig>): void {
    this.config = { ...this.config, ...config };
  }

  public getConfig(): SecretDetectionConfig {
    return { ...this.config };
  }

  public addBypassContext(context: string): void {
    if (!this.config.bypassContexts.includes(context)) {
      this.config.bypassContexts.push(context);
    }
  }

  public removeBypassContext(context: string): void {
    const index = this.config.bypassContexts.indexOf(context);
    if (index >= 0) {
      this.config.bypassContexts.splice(index, 1);
    }
  }

  private shouldBypassDetection(context: string): boolean {
    return this.config.bypassContexts.some(bypassContext => 
      context.toLowerCase().includes(bypassContext.toLowerCase())
    );
  }

  private extractContext(content: string, startIndex: number, matchLength: number): string {
    const contextStart = Math.max(0, startIndex - this.config.contextLength);
    const contextEnd = Math.min(content.length, startIndex + matchLength + this.config.contextLength);
    
    let context = content.substring(contextStart, contextEnd);
    
    // Add ellipsis if we truncated
    if (contextStart > 0) {
      context = '...' + context;
    }
    if (contextEnd < content.length) {
      context = context + '...';
    }
    
    return context;
  }

  public validatePattern(pattern: string): { valid: boolean; error?: string } {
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

  public testPattern(pattern: string, testString: string): { matches: boolean; matchCount: number } {
    try {
      const regex = new RegExp(pattern, 'gi');
      const matches = testString.match(regex);
      return {
        matches: matches !== null,
        matchCount: matches ? matches.length : 0,
      };
    } catch {
      return { matches: false, matchCount: 0 };
    }
  }
}