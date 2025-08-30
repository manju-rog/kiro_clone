import { describe, it, expect, beforeEach } from 'vitest';
import { PathFilter } from './path-filter';
import { RedZoneConfig } from './types';

describe('PathFilter', () => {
  let filter: PathFilter;

  beforeEach(() => {
    filter = new PathFilter();
  });

  describe('Default Exclusions', () => {
    it('should block environment files', () => {
      const testPaths = [
        '.env',
        '.env.local',
        '.env.production',
        '.env.development',
      ];

      testPaths.forEach(path => {
        const result = filter.isPathAllowed(path);
        expect(result.allowed).toBe(false);
        expect(result.violation?.reason).toContain('excluded pattern');
      });
    });

    it('should block secret configuration files', () => {
      const testPaths = [
        'config/secrets.yml',
        'config/database.yml',
        'config/credentials.yml',
      ];

      testPaths.forEach(path => {
        const result = filter.isPathAllowed(path);
        expect(result.allowed).toBe(false);
      });
    });

    it('should block sensitive directories', () => {
      const testPaths = [
        'private/key.pem',
        'secrets/api-key.txt',
        'credentials/aws.json',
        '.ssh/id_rsa',
        '.aws/credentials',
        '.gcp/service-account.json',
      ];

      testPaths.forEach(path => {
        const result = filter.isPathAllowed(path);
        expect(result.allowed).toBe(false);
      });
    });

    it('should block build and dependency directories', () => {
      const testPaths = [
        'node_modules/package/index.js',
        '.git/config',
        'vendor/autoload.php',
        '__pycache__/module.pyc',
        'dist/bundle.js',
        'build/output.jar',
        'target/classes/Main.class',
      ];

      testPaths.forEach(path => {
        const result = filter.isPathAllowed(path);
        expect(result.allowed).toBe(false);
      });
    });

    it('should block files with sensitive extensions', () => {
      const testPaths = [
        'server.key',
        'certificate.pem',
        'keystore.p12',
        'identity.pfx',
        'truststore.jks',
        'app.keystore',
        'ca.crt',
        'client.cer',
        'private.der',
      ];

      testPaths.forEach(path => {
        const result = filter.isPathAllowed(path);
        expect(result.allowed).toBe(false);
      });
    });

    it('should block files with sensitive names', () => {
      const testPaths = [
        'password.txt',
        'secret-config.json',
        'credentials.yaml',
        'auth-token.js',
        'private-key.txt',
      ];

      testPaths.forEach(path => {
        const result = filter.isPathAllowed(path);
        expect(result.allowed).toBe(false);
      });
    });
  });

  describe('Allowed Paths', () => {
    it('should allow normal source files', () => {
      const testPaths = [
        'src/index.ts',
        'lib/utils.js',
        'components/Button.tsx',
        'pages/home.vue',
        'models/User.py',
        'controllers/auth.rb',
        'main.go',
        'App.java',
        'style.css',
        'README.md',
        'package.json',
        'tsconfig.json',
      ];

      testPaths.forEach(path => {
        const result = filter.isPathAllowed(path);
        expect(result.allowed).toBe(true);
        expect(result.violation).toBeUndefined();
      });
    });

    it('should allow configuration files that are not sensitive', () => {
      const testPaths = [
        'config/app.yml',
        'config/routes.rb',
        'webpack.config.js',
        'babel.config.json',
        'eslint.config.js',
        'jest.config.ts',
      ];

      testPaths.forEach(path => {
        const result = filter.isPathAllowed(path);
        expect(result.allowed).toBe(true);
      });
    });
  });

  describe('Content Filtering', () => {
    it('should filter content from blocked paths', () => {
      const content = 'API_KEY=secret123';
      const result = filter.filterContent(content, '.env');
      
      expect(result.filtered).toBe(true);
      expect(result.content).toContain('[REDACTED');
      expect(result.violation).toBeDefined();
    });

    it('should allow content from allowed paths', () => {
      const content = 'export const config = { apiUrl: "https://api.example.com" };';
      const result = filter.filterContent(content, 'src/config.ts');
      
      expect(result.filtered).toBe(false);
      expect(result.content).toBe(content);
      expect(result.violation).toBeUndefined();
    });

    it('should detect sensitive content patterns', () => {
      const sensitiveContent = `
        const config = {
          password: "supersecretpassword123",
          apiKey: "sk-1234567890abcdef1234567890abcdef"
        };
      `;
      
      const result = filter.filterContent(sensitiveContent, 'src/config.ts');
      
      expect(result.filtered).toBe(true);
      expect(result.violation?.severity).toBe('warning');
    });

    it('should detect private keys in content', () => {
      const privateKeyContent = `
        -----BEGIN RSA PRIVATE KEY-----
        MIIEpAIBAAKCAQEA1234567890...
        -----END RSA PRIVATE KEY-----
      `;
      
      const result = filter.filterContent(privateKeyContent, 'src/keys.ts');
      
      expect(result.filtered).toBe(true);
      expect(result.violation?.reason).toContain('sensitive pattern');
    });

    it('should detect high concentration of base64 strings', () => {
      const base64Content = `
        const keys = [
          "dGVzdDEyMzQ1Njc4OTBhYmNkZWZnaGlqa2xtbm9wcXJzdHV2d3h5eg==",
          "YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXoxMjM0NTY3ODkw",
          "bXlzZWNyZXRrZXkxMjM0NTY3ODkwYWJjZGVmZ2hpamtsbW5vcA==",
          "YW5vdGhlcnNlY3JldDEyMzQ1Njc4OTBhYmNkZWZnaGlqa2xtbm8=",
          "bW9yZWJhc2U2NGRhdGExMjM0NTY3ODkwYWJjZGVmZ2hpamtsbQ==",
          "ZXZlbm1vcmVzZWNyZXRzMTIzNDU2Nzg5MGFiY2RlZmdoaWprbA==",
          "YWRkaXRpb25hbGJhc2U2NGRhdGExMjM0NTY3ODkwYWJjZGVmZw==",
          "bW9yZWFuZG1vcmViYXNlNjRkYXRhMTIzNDU2Nzg5MGFiY2RlZg=="
        ];
      `;
      
      const result = filter.filterContent(base64Content, 'src/data.ts');
      
      expect(result.filtered).toBe(true);
      expect(result.violation?.reason).toContain('base64-encoded strings');
    });
  });

  describe('Batch Processing', () => {
    it('should filter multiple paths efficiently', () => {
      const paths = [
        'src/index.ts',
        '.env',
        'lib/utils.js',
        'private/key.pem',
        'README.md',
        'secrets/config.json',
        'package.json',
      ];

      const result = filter.batchFilterPaths(paths);
      
      expect(result.allowed.length + result.blocked.length).toBe(paths.length);
      expect(result.allowed).toContain('src/index.ts');
      expect(result.allowed).toContain('lib/utils.js');
      expect(result.allowed).toContain('README.md');
      expect(result.allowed).toContain('package.json');
      
      expect(result.blocked).toContain('.env');
      expect(result.blocked).toContain('private/key.pem');
      expect(result.blocked).toContain('secrets/config.json');
      
      expect(result.violations.length).toBe(result.blocked.length);
    });

    it('should provide violation summary', () => {
      const paths = [
        'src/index.ts',
        '.env',
        'private/key.pem',
        'secrets/config.json',
      ];

      const summary = filter.getViolationSummary(paths);
      
      expect(summary.totalPaths).toBe(4);
      expect(summary.allowedPaths).toBe(1);
      expect(summary.blockedPaths).toBe(3);
      expect(summary.severityCounts.error).toBe(3);
    });
  });

  describe('Custom Configuration', () => {
    it('should allow custom excluded paths', () => {
      filter.addExcludedPath('custom/sensitive/');
      
      const result = filter.isPathAllowed('custom/sensitive/data.json');
      expect(result.allowed).toBe(false);
    });

    it('should allow custom excluded patterns', () => {
      filter.addExcludedPattern(/\.backup$/i);
      
      const result = filter.isPathAllowed('database.backup');
      expect(result.allowed).toBe(false);
    });

    it('should remove excluded paths', () => {
      filter.addExcludedPath('temp/');
      expect(filter.isPathAllowed('temp/file.txt').allowed).toBe(false);
      
      const removed = filter.removeExcludedPath('temp/');
      expect(removed).toBe(true);
      expect(filter.isPathAllowed('temp/file.txt').allowed).toBe(true);
    });

    it('should remove excluded patterns', () => {
      const pattern = /\.test$/i;
      filter.addExcludedPattern(pattern);
      expect(filter.isPathAllowed('file.test').allowed).toBe(false);
      
      const removed = filter.removeExcludedPattern(pattern);
      expect(removed).toBe(true);
      expect(filter.isPathAllowed('file.test').allowed).toBe(true);
    });
  });

  describe('Override System', () => {
    beforeEach(() => {
      // Ensure overrides are allowed
      filter.updateConfig({ allowOverrides: true });
    });

    it('should allow override approvals', () => {
      const sensitiveFile = '.env';
      
      // Initially blocked
      expect(filter.isPathAllowed(sensitiveFile).allowed).toBe(false);
      
      // Approve override
      filter.approveOverride(sensitiveFile, 'admin@example.com');
      
      // Check if override is approved
      expect(filter.isOverrideApproved(sensitiveFile)).toBe(true);
    });

    it('should revoke override approvals', () => {
      const sensitiveFile = 'private/key.pem';
      
      filter.approveOverride(sensitiveFile, 'admin@example.com');
      expect(filter.isOverrideApproved(sensitiveFile)).toBe(true);
      
      const revoked = filter.revokeOverride(sensitiveFile);
      expect(revoked).toBe(true);
      expect(filter.isOverrideApproved(sensitiveFile)).toBe(false);
    });

    it('should handle multiple approvals for same file', () => {
      const sensitiveFile = 'secrets/config.yml';
      
      filter.approveOverride(sensitiveFile, 'admin1@example.com');
      filter.approveOverride(sensitiveFile, 'admin2@example.com');
      
      expect(filter.isOverrideApproved(sensitiveFile)).toBe(true);
      
      // Revoking should remove all approvals for the file
      filter.revokeOverride(sensitiveFile);
      expect(filter.isOverrideApproved(sensitiveFile)).toBe(false);
    });

    it('should respect allowOverrides setting', () => {
      filter.updateConfig({ allowOverrides: false });
      
      const result = filter.isPathAllowed('.env');
      expect(result.allowed).toBe(false);
      expect(result.violation?.canOverride).toBe(false);
    });
  });

  describe('Path Matching', () => {
    it('should handle wildcard patterns', () => {
      filter.addExcludedPath('*.log');
      
      expect(filter.isPathAllowed('app.log').allowed).toBe(false);
      expect(filter.isPathAllowed('error.log').allowed).toBe(false);
      expect(filter.isPathAllowed('debug.log').allowed).toBe(false);
      expect(filter.isPathAllowed('app.txt').allowed).toBe(true);
    });

    it('should handle directory patterns', () => {
      filter.addExcludedPath('logs/');
      
      expect(filter.isPathAllowed('logs/app.log').allowed).toBe(false);
      expect(filter.isPathAllowed('logs/error/debug.log').allowed).toBe(false);
      expect(filter.isPathAllowed('src/logs.ts').allowed).toBe(true);
    });

    it('should normalize path separators', () => {
      const windowsPath = 'private\\key.pem';
      const unixPath = 'private/key.pem';
      
      expect(filter.isPathAllowed(windowsPath).allowed).toBe(false);
      expect(filter.isPathAllowed(unixPath).allowed).toBe(false);
    });

    it('should handle relative paths', () => {
      const relativePath = './src/../.env';
      const result = filter.isPathAllowed(relativePath);
      
      expect(result.allowed).toBe(false);
    });
  });

  describe('Validation and Testing', () => {
    it('should validate regex patterns', () => {
      expect(filter.validatePatternSyntax('[A-Z]+')).toEqual({ valid: true });
      expect(filter.validatePatternSyntax('[invalid')).toEqual({ 
        valid: false, 
        error: expect.any(String) 
      });
    });

    it('should test path patterns', () => {
      expect(filter.testPathPattern('*.log', 'app.log')).toBe(true);
      expect(filter.testPathPattern('*.log', 'app.txt')).toBe(false);
      expect(filter.testPathPattern('src/', 'src/index.ts')).toBe(true);
      expect(filter.testPathPattern('src/', 'lib/utils.js')).toBe(false);
    });

    it('should provide default exclusions reference', () => {
      const defaults = filter.getDefaultExclusions();
      
      expect(defaults.paths).toContain('.env*');
      expect(defaults.paths).toContain('private/');
      expect(defaults.patterns).toContain('\\.key$');
      expect(defaults.patterns).toContain('password');
    });
  });

  describe('Configuration Management', () => {
    it('should update configuration', () => {
      const newConfig: Partial<RedZoneConfig> = {
        allowOverrides: false,
        excludedPaths: ['custom/'],
      };

      filter.updateConfig(newConfig);
      const config = filter.getConfig();
      
      expect(config.allowOverrides).toBe(false);
      expect(config.excludedPaths).toContain('custom/');
    });

    it('should preserve existing config when updating', () => {
      const originalConfig = filter.getConfig();
      const originalPathCount = originalConfig.excludedPaths.length;
      
      filter.updateConfig({ allowOverrides: false });
      const updatedConfig = filter.getConfig();
      
      expect(updatedConfig.excludedPaths.length).toBe(originalPathCount);
      expect(updatedConfig.allowOverrides).toBe(false);
    });
  });

  describe('Edge Cases', () => {
    it('should handle empty paths', () => {
      const result = filter.isPathAllowed('');
      expect(result.allowed).toBe(true);
    });

    it('should handle root paths', () => {
      const result = filter.isPathAllowed('/');
      expect(result.allowed).toBe(true);
    });

    it('should handle very long paths', () => {
      const longPath = 'a/'.repeat(100) + 'file.txt';
      const result = filter.isPathAllowed(longPath);
      expect(result.allowed).toBe(true);
    });

    it('should handle paths with special characters', () => {
      const specialPaths = [
        'file with spaces.txt',
        'file-with-dashes.txt',
        'file_with_underscores.txt',
        'file.with.dots.txt',
        'file@with@symbols.txt',
      ];

      specialPaths.forEach(path => {
        const result = filter.isPathAllowed(path);
        expect(result.allowed).toBe(true);
      });
    });

    it('should handle duplicate exclusions gracefully', () => {
      const originalConfig = filter.getConfig();
      const originalCount = originalConfig.excludedPaths.length;
      
      filter.addExcludedPath('.env');
      filter.addExcludedPath('.env'); // Duplicate
      
      const newConfig = filter.getConfig();
      expect(newConfig.excludedPaths.length).toBe(originalCount); // No duplicates added
    });
  });

  describe('Performance', () => {
    it('should handle large path lists efficiently', () => {
      const largePaths = Array.from({ length: 1000 }, (_, i) => `file${i}.txt`);
      
      const start = Date.now();
      const result = filter.batchFilterPaths(largePaths);
      const duration = Date.now() - start;
      
      expect(result.allowed.length).toBe(1000);
      expect(result.blocked.length).toBe(0);
      expect(duration).toBeLessThan(100); // Should complete within 100ms
    });

    it('should handle complex regex patterns efficiently', () => {
      // Add complex patterns
      filter.addExcludedPattern(/^(?:.*\/)?(?:secret|password|credential|token|key)(?:s)?(?:[-_.].*)?\.(?:txt|json|yml|yaml|xml|env)$/i);
      
      const testPaths = Array.from({ length: 100 }, (_, i) => `file${i}.txt`);
      
      const start = Date.now();
      filter.batchFilterPaths(testPaths);
      const duration = Date.now() - start;
      
      expect(duration).toBeLessThan(50); // Should complete within 50ms
    });
  });
});