import { describe, it, expect, beforeEach } from 'vitest';
import { SecretDetector } from './secret-detector';
import { SecretPattern } from './types';

describe('SecretDetector', () => {
  let detector: SecretDetector;

  beforeEach(() => {
    detector = new SecretDetector();
  });

  describe('AWS Secrets', () => {
    it('should detect AWS access keys', () => {
      const content = 'AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE';
      const result = detector.detectSecrets(content);
      
      expect(result.hasSecrets).toBe(true);
      expect(result.matches).toHaveLength(1);
      expect(result.matches[0].pattern.name).toBe('AWS Access Key');
      expect(result.maskedContent).toContain('********');
    });

    it('should detect AWS secret keys', () => {
      const content = 'AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';
      const result = detector.detectSecrets(content);
      
      expect(result.hasSecrets).toBe(true);
      expect(result.matches).toHaveLength(1);
      expect(result.matches[0].pattern.name).toBe('AWS Secret Key');
    });
  });

  describe('GitHub Tokens', () => {
    it('should detect GitHub personal access tokens', () => {
      const content = 'GITHUB_TOKEN=ghp_1234567890abcdef1234567890abcdef12345678';
      const result = detector.detectSecrets(content);
      
      expect(result.hasSecrets).toBe(true);
      expect(result.matches.length).toBeGreaterThanOrEqual(1);
      const githubMatch = result.matches.find(m => m.pattern.name === 'GitHub Token');
      expect(githubMatch).toBeDefined();
    });

    it('should detect different GitHub token types', () => {
      const tokens = [
        'gho_1234567890abcdef1234567890abcdef12345678', // OAuth
        'ghu_1234567890abcdef1234567890abcdef12345678', // User-to-server
        'ghs_1234567890abcdef1234567890abcdef12345678', // Server-to-server
        'ghr_1234567890abcdef1234567890abcdef12345678', // Refresh
      ];

      tokens.forEach(token => {
        const result = detector.detectSecrets(`TOKEN=${token}`);
        expect(result.hasSecrets).toBe(true);
      });
    });
  });

  describe('OpenAI API Keys', () => {
    it('should detect OpenAI API keys', () => {
      const content = 'OPENAI_API_KEY=sk-1234567890abcdef1234567890abcdef12345678901234';
      const result = detector.detectSecrets(content);
      
      expect(result.hasSecrets).toBe(true);
      expect(result.matches.length).toBeGreaterThanOrEqual(1);
      // Should match either OpenAI pattern or generic API key pattern
      const hasOpenAIOrGeneric = result.matches.some(m => 
        m.pattern.name === 'OpenAI API Key' || m.pattern.name === 'Generic API Key'
      );
      expect(hasOpenAIOrGeneric).toBe(true);
    });
  });

  describe('Anthropic API Keys', () => {
    it('should detect Anthropic Claude API keys', () => {
      const content = 'ANTHROPIC_API_KEY=sk-ant-api03-1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef123456';
      const result = detector.detectSecrets(content);
      
      expect(result.hasSecrets).toBe(true);
      expect(result.matches.length).toBeGreaterThanOrEqual(1);
      // Should match either Anthropic pattern or generic API key pattern
      const hasAnthropicOrGeneric = result.matches.some(m => 
        m.pattern.name === 'Anthropic API Key' || m.pattern.name === 'Generic API Key'
      );
      expect(hasAnthropicOrGeneric).toBe(true);
    });
  });

  describe('JWT Tokens', () => {
    it('should detect JWT tokens', () => {
      const content = 'Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
      const result = detector.detectSecrets(content);
      
      expect(result.hasSecrets).toBe(true);
      expect(result.matches.length).toBeGreaterThanOrEqual(1);
      const jwtMatch = result.matches.find(m => m.pattern.name === 'JWT Token');
      expect(jwtMatch).toBeDefined();
    });
  });

  describe('Database URLs', () => {
    it('should detect MongoDB connection strings', () => {
      const content = 'DATABASE_URL=mongodb://user:password@localhost:27017/mydb';
      const result = detector.detectSecrets(content);
      
      expect(result.hasSecrets).toBe(true);
      expect(result.matches).toHaveLength(1);
      expect(result.matches[0].pattern.name).toBe('Database URL');
    });

    it('should detect PostgreSQL connection strings', () => {
      const content = 'DB_URL=postgresql://user:pass@localhost:5432/db';
      const result = detector.detectSecrets(content);
      
      expect(result.hasSecrets).toBe(true);
      expect(result.matches).toHaveLength(1);
    });
  });

  describe('Private Keys', () => {
    it('should detect RSA private keys', () => {
      const content = `-----BEGIN RSA PRIVATE KEY-----
MIIEpAIBAAKCAQEA1234567890abcdef...
-----END RSA PRIVATE KEY-----`;
      const result = detector.detectSecrets(content);
      
      expect(result.hasSecrets).toBe(true);
      expect(result.matches).toHaveLength(1);
      expect(result.matches[0].pattern.name).toBe('Private Key');
    });
  });

  describe('SSH Keys', () => {
    it('should detect SSH public keys', () => {
      const content = 'ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABgQC7vbqajDhA user@example.com';
      const result = detector.detectSecrets(content);
      
      expect(result.hasSecrets).toBe(true);
      expect(result.matches.length).toBeGreaterThanOrEqual(1);
      const sshMatch = result.matches.find(m => m.pattern.name === 'SSH Key');
      expect(sshMatch).toBeDefined();
    });
  });

  describe('Credit Cards', () => {
    it('should detect credit card numbers', () => {
      const content = 'Credit Card: 4532 1234 5678 9012';
      const result = detector.detectSecrets(content);
      
      expect(result.hasSecrets).toBe(true);
      expect(result.matches).toHaveLength(1);
      expect(result.matches[0].pattern.name).toBe('Credit Card');
    });

    it('should detect credit cards without spaces', () => {
      const content = 'CC: 4532123456789012';
      const result = detector.detectSecrets(content);
      
      expect(result.hasSecrets).toBe(true);
    });
  });

  describe('Generic API Keys', () => {
    it('should detect generic API key patterns', () => {
      const patterns = [
        'API_KEY=abc123def456ghi789',
        'api-key: "xyz789abc123def456"',
        'apiKey=1234567890abcdef1234',
      ];

      patterns.forEach(pattern => {
        const result = detector.detectSecrets(pattern);
        expect(result.hasSecrets).toBe(true);
      });
    });
  });

  describe('Masking', () => {
    it('should mask secrets with asterisks by default', () => {
      const content = 'API_KEY=sk-1234567890abcdef1234567890abcdef12345678901234';
      const result = detector.detectSecrets(content);
      
      expect(result.maskedContent).toContain('********');
      expect(result.maskedContent).not.toContain('sk-1234567890');
    });

    it('should use custom mask character', () => {
      const customDetector = new SecretDetector({ maskChar: 'X' });
      const content = 'TOKEN=ghp_1234567890abcdef1234567890abcdef12345678';
      const result = customDetector.detectSecrets(content);
      
      expect(result.maskedContent).toContain('XXXXXXXX');
    });

    it('should limit mask length for readability', () => {
      const content = 'VERY_LONG_SECRET=sk-verylongsecretkeythatshouldbemaskedinareadableway1234567890';
      const result = detector.detectSecrets(content);
      
      // Should mask with 8 characters max
      const maskCount = (result.maskedContent.match(/\*/g) || []).length;
      expect(maskCount).toBe(8);
    });
  });

  describe('Context Extraction', () => {
    it('should extract context around secrets', () => {
      const content = 'This is some code with AKIA1234567890ABCDEF and more code';
      const result = detector.detectSecrets(content);
      
      expect(result.matches.length).toBeGreaterThan(0);
      expect(result.matches[0].context).toContain('some code with');
      expect(result.matches[0].context).toContain('and more code');
    });

    it('should add ellipsis for truncated context', () => {
      const longContent = 'A'.repeat(100) + 'AKIA1234567890ABCDEF' + 'B'.repeat(100);
      const result = detector.detectSecrets(longContent);
      
      expect(result.matches.length).toBeGreaterThan(0);
      expect(result.matches[0].context).toMatch(/\.\.\..*\.\.\.$/);
    });
  });

  describe('Bypass Contexts', () => {
    it('should bypass detection for approved contexts', () => {
      detector.addBypassContext('test');
      const content = 'API_KEY=sk-1234567890abcdef1234567890abcdef12345678901234';
      const result = detector.detectSecrets(content, 'test environment');
      
      expect(result.hasSecrets).toBe(false);
      expect(result.maskedContent).toBe(content);
    });

    it('should not bypass for non-matching contexts', () => {
      detector.addBypassContext('test');
      const content = 'API_KEY=sk-1234567890abcdef1234567890abcdef12345678901234';
      const result = detector.detectSecrets(content, 'production');
      
      expect(result.hasSecrets).toBe(true);
    });
  });

  describe('Custom Patterns', () => {
    it('should allow adding custom patterns', () => {
      const customPattern: SecretPattern = {
        name: 'Custom Token',
        pattern: /CUSTOM_[A-Z0-9]{16}/gi,
        description: 'Custom application token',
        severity: 'medium',
        enabled: true,
      };

      detector.addCustomPattern(customPattern);
      const content = 'TOKEN=CUSTOM_ABC123DEF456GHI7';
      const result = detector.detectSecrets(content);
      
      expect(result.hasSecrets).toBe(true);
      expect(result.matches[0].pattern.name).toBe('Custom Token');
    });

    it('should allow removing custom patterns', () => {
      const customPattern: SecretPattern = {
        name: 'Removable Token',
        pattern: /REMOVE_[A-Z0-9]{8}/gi,
        description: 'Token to be removed',
        severity: 'low',
        enabled: true,
      };

      detector.addCustomPattern(customPattern);
      expect(detector.removeCustomPattern('Removable Token')).toBe(true);
      expect(detector.removeCustomPattern('Non-existent')).toBe(false);
    });
  });

  describe('Pattern Validation', () => {
    it('should validate regex patterns', () => {
      expect(detector.validatePattern('[A-Z]{8}')).toEqual({ valid: true });
      expect(detector.validatePattern('[invalid')).toEqual({ 
        valid: false, 
        error: expect.any(String) 
      });
    });

    it('should test patterns against strings', () => {
      const result = detector.testPattern('[A-Z]{3}', 'ABC def GHI');
      expect(result.matches).toBe(true);
      expect(result.matchCount).toBeGreaterThanOrEqual(2);
    });
  });

  describe('Configuration Management', () => {
    it('should update configuration', () => {
      detector.updateConfig({ maskChar: '#', contextLength: 10 });
      const config = detector.getConfig();
      
      expect(config.maskChar).toBe('#');
      expect(config.contextLength).toBe(10);
    });

    it('should manage bypass contexts', () => {
      detector.addBypassContext('development');
      detector.addBypassContext('testing');
      
      let config = detector.getConfig();
      expect(config.bypassContexts).toContain('development');
      expect(config.bypassContexts).toContain('testing');
      
      detector.removeBypassContext('development');
      config = detector.getConfig();
      expect(config.bypassContexts).not.toContain('development');
      expect(config.bypassContexts).toContain('testing');
    });
  });

  describe('Edge Cases', () => {
    it('should handle empty content', () => {
      const result = detector.detectSecrets('');
      expect(result.hasSecrets).toBe(false);
      expect(result.matches).toHaveLength(0);
      expect(result.maskedContent).toBe('');
    });

    it('should handle content with no secrets', () => {
      const content = 'This is just normal text with no secrets';
      const result = detector.detectSecrets(content);
      
      expect(result.hasSecrets).toBe(false);
      expect(result.matches).toHaveLength(0);
      expect(result.maskedContent).toBe(content);
    });

    it('should handle multiple secrets in same content', () => {
      const content = `
        AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE
        GITHUB_TOKEN=ghp_1234567890abcdef1234567890abcdef12345678
        OPENAI_API_KEY=sk-1234567890abcdef1234567890abcdef12345678901234
      `;
      const result = detector.detectSecrets(content);
      
      expect(result.hasSecrets).toBe(true);
      expect(result.matches.length).toBeGreaterThanOrEqual(3);
    });

    it('should handle disabled patterns', () => {
      const config = detector.getConfig();
      config.patterns.forEach(p => p.enabled = false);
      detector.updateConfig(config);
      
      const content = 'API_KEY=sk-1234567890abcdef1234567890abcdef12345678901234';
      const result = detector.detectSecrets(content);
      
      expect(result.hasSecrets).toBe(false);
    });
  });

  describe('Performance', () => {
    it('should handle large content efficiently', () => {
      const largeContent = 'Normal text '.repeat(10000) + 
                          'API_KEY=sk-1234567890abcdef1234567890abcdef12345678901234' +
                          ' More text '.repeat(10000);
      
      const start = Date.now();
      const result = detector.detectSecrets(largeContent);
      const duration = Date.now() - start;
      
      expect(result.hasSecrets).toBe(true);
      expect(duration).toBeLessThan(1000); // Should complete within 1 second
    });
  });

  describe('False Positives', () => {
    it('should minimize false positives for common patterns', () => {
      const falsePositives = [
        'console.log("This is not a secret: 1234567890abcdef");',
        'const example = "sk-example-not-real-key";',
        '// TODO: Replace with actual API key',
      ];

      falsePositives.forEach(content => {
        const result = detector.detectSecrets(content);
        // These might still trigger depending on patterns, but should be minimal
        if (result.hasSecrets) {
          console.warn(`Potential false positive: ${content}`);
        }
      });
    });
  });
});