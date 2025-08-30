// Tests for risk assessor
import { describe, it, expect } from 'vitest';
import { RiskAssessor } from './risk-assessor';
import { CodePatch, FilePatch } from '../types';

describe('RiskAssessor', () => {
  const createMockFilePatch = (overrides: Partial<FilePatch> = {}): FilePatch => ({
    path: 'src/test.ts',
    diff: '',
    changeType: 'modify',
    hunks: [],
    language: 'typescript',
    size: { additions: 5, deletions: 2, changes: 1 },
    ...overrides
  });

  const createMockPatch = (files: FilePatch[] = []): CodePatch => ({
    files,
    summary: 'Test patch',
    risks: [],
    testPlan: 'Test plan',
    metadata: {
      id: 'patch-123',
      taskId: 'task-123',
      author: 'test',
      createdAt: new Date(),
      branch: 'test-branch',
      commitMessage: 'Test commit',
      reviewStatus: 'pending'
    },
    validation: {
      isValid: true,
      errors: [],
      warnings: [],
      linting: [],
      typeChecking: [],
      tests: []
    }
  });

  describe('assessPatchRisks', () => {
    it('should assess risks for a simple patch', () => {
      const filePatch = createMockFilePatch();
      const patch = createMockPatch([filePatch]);

      const risks = RiskAssessor.assessPatchRisks(patch);

      expect(Array.isArray(risks)).toBe(true);
      expect(risks.length).toBeGreaterThanOrEqual(0);
    });

    it('should identify large change risks', () => {
      const filePatch = createMockFilePatch({
        size: { additions: 80, deletions: 30, changes: 5 }
      });
      const patch = createMockPatch([filePatch]);

      const risks = RiskAssessor.assessPatchRisks(patch);

      const largeChangeRisk = risks.find(r => 
        r.description.includes('Large change') && r.level === 'medium'
      );
      expect(largeChangeRisk).toBeDefined();
    });

    it('should identify critical file risks', () => {
      const criticalFiles = [
        'src/index.ts',
        'src/main.ts',
        'src/app.ts',
        'package.json',
        'tsconfig.json'
      ];

      criticalFiles.forEach(path => {
        const filePatch = createMockFilePatch({ path });
        const patch = createMockPatch([filePatch]);

        const risks = RiskAssessor.assessPatchRisks(patch);

        const criticalFileRisk = risks.find(r => 
          r.description.includes('critical file') && r.level === 'high'
        );
        expect(criticalFileRisk).toBeDefined();
      });
    });

    it('should identify configuration file risks', () => {
      const configFiles = [
        'webpack.config.js',
        'vite.config.ts',
        '.env',
        'docker-compose.yml',
        'Dockerfile'
      ];

      configFiles.forEach(path => {
        const filePatch = createMockFilePatch({ path });
        const patch = createMockPatch([filePatch]);

        const risks = RiskAssessor.assessPatchRisks(patch);

        const configRisk = risks.find(r => 
          r.description.includes('Configuration file')
        );
        expect(configRisk).toBeDefined();
      });
    });

    it('should identify database migration risks', () => {
      const migrationFiles = [
        'migrations/001_create_users.sql',
        'src/migrations/20231201_add_index.ts',
        'migrate/001_initial.js'
      ];

      migrationFiles.forEach(path => {
        const filePatch = createMockFilePatch({ path });
        const patch = createMockPatch([filePatch]);

        const risks = RiskAssessor.assessPatchRisks(patch);

        const migrationRisk = risks.find(r => 
          r.description.includes('Database migration') && r.level === 'high'
        );
        expect(migrationRisk).toBeDefined();
      });
    });

    it('should identify security-sensitive file risks', () => {
      const securityFiles = [
        'src/auth/auth.ts',
        'src/security/crypto.ts',
        'src/middleware/auth.ts',
        'src/services/password.ts'
      ];

      securityFiles.forEach(path => {
        const filePatch = createMockFilePatch({ path });
        const patch = createMockPatch([filePatch]);

        const risks = RiskAssessor.assessPatchRisks(patch);

        const securityRisk = risks.find(r => 
          r.description.includes('Security-sensitive') && r.level === 'high'
        );
        expect(securityRisk).toBeDefined();
      });
    });

    it('should identify test file deletion risks', () => {
      const filePatch = createMockFilePatch({
        path: 'src/service.test.ts',
        changeType: 'delete'
      });
      const patch = createMockPatch([filePatch]);

      const risks = RiskAssessor.assessPatchRisks(patch);

      const testDeletionRisk = risks.find(r => 
        r.description.includes('Test file deleted')
      );
      expect(testDeletionRisk).toBeDefined();
    });

    it('should identify multiple file risks', () => {
      const files = Array.from({ length: 15 }, (_, i) => 
        createMockFilePatch({ path: `src/file${i}.ts` })
      );
      const patch = createMockPatch(files);

      const risks = RiskAssessor.assessPatchRisks(patch);

      const multiFileRisk = risks.find(r => 
        r.description.includes('Large patch affecting')
      );
      expect(multiFileRisk).toBeDefined();
    });

    it('should identify cross-module risks', () => {
      const files = [
        createMockFilePatch({ path: 'src/auth/service.ts' }),
        createMockFilePatch({ path: 'src/user/service.ts' }),
        createMockFilePatch({ path: 'src/payment/service.ts' }),
        createMockFilePatch({ path: 'src/notification/service.ts' })
      ];
      const patch = createMockPatch(files);

      const risks = RiskAssessor.assessPatchRisks(patch);

      const crossModuleRisk = risks.find(r => 
        r.description.includes('Changes span multiple modules')
      );
      expect(crossModuleRisk).toBeDefined();
    });

    it('should identify missing test risks', () => {
      const files = [
        createMockFilePatch({ path: 'src/service.ts' }),
        createMockFilePatch({ path: 'src/utils.ts' })
      ];
      const patch = createMockPatch(files);

      const risks = RiskAssessor.assessPatchRisks(patch);

      const noTestRisk = risks.find(r => 
        r.description.includes('Code changes without corresponding test updates')
      );
      expect(noTestRisk).toBeDefined();
    });
  });

  describe('diff content analysis', () => {
    it('should detect API breaking changes', () => {
      const diff = `--- a/api.ts
+++ b/api.ts
@@ -1,3 +1,2 @@
-export function oldApi() {}
 export function newApi() {}
-export class OldClass {}`;

      const filePatch = createMockFilePatch({ diff });
      const patch = createMockPatch([filePatch]);

      const risks = RiskAssessor.assessPatchRisks(patch);

      const breakingRisk = risks.find(r => 
        r.description.includes('API breaking changes') && r.level === 'high'
      );
      expect(breakingRisk).toBeDefined();
    });

    it('should detect performance risks', () => {
      const diff = `--- a/service.ts
+++ b/service.ts
@@ -1,2 +1,4 @@
 function process() {
+  for (let i = 0; i < 1000000; i++) {
+    setTimeout(() => {}, 0);
+  }
 }`;

      const filePatch = createMockFilePatch({ diff });
      const patch = createMockPatch([filePatch]);

      const risks = RiskAssessor.assessPatchRisks(patch);

      const perfRisk = risks.find(r => 
        r.description.includes('performance') && r.category === 'performance'
      );
      expect(perfRisk).toBeDefined();
    });

    it('should detect security risks', () => {
      const diff = `--- a/service.ts
+++ b/service.ts
@@ -1,2 +1,3 @@
 function process(input) {
+  eval(input);
+  const password = "secret123";
 }`;

      const filePatch = createMockFilePatch({ diff });
      const patch = createMockPatch([filePatch]);

      const risks = RiskAssessor.assessPatchRisks(patch);

      const securityRisk = risks.find(r => 
        r.category === 'security' && r.level === 'high'
      );
      expect(securityRisk).toBeDefined();
    });

    it('should detect error handling changes', () => {
      const diff = `--- a/service.ts
+++ b/service.ts
@@ -1,4 +1,2 @@
 function process() {
-  try {
     doSomething();
-  } catch (error) {}
 }`;

      const filePatch = createMockFilePatch({ diff });
      const patch = createMockPatch([filePatch]);

      const risks = RiskAssessor.assessPatchRisks(patch);

      const errorRisk = risks.find(r => 
        r.description.includes('Error handling')
      );
      expect(errorRisk).toBeDefined();
    });

    it('should detect dependency changes', () => {
      const diff = `--- a/service.ts
+++ b/service.ts
@@ -1,3 +1,3 @@
-import { oldUtil } from './old';
+import { newUtil } from './new';
-export { oldApi };
+export { newApi };`;

      const filePatch = createMockFilePatch({ diff });
      const patch = createMockPatch([filePatch]);

      const risks = RiskAssessor.assessPatchRisks(patch);

      const depRisk = risks.find(r => 
        r.description.includes('Dependency')
      );
      expect(depRisk).toBeDefined();
    });
  });

  describe('risk prioritization', () => {
    it('should prioritize risks by severity', () => {
      const files = [
        createMockFilePatch({ 
          path: 'src/index.ts', // Critical file - high risk
          size: { additions: 150, deletions: 50, changes: 10 } // Large change - medium risk
        })
      ];
      const patch = createMockPatch(files);

      const risks = RiskAssessor.assessPatchRisks(patch);

      // Should be sorted by priority (high risks first)
      const highRisks = risks.filter(r => r.level === 'high');
      const mediumRisks = risks.filter(r => r.level === 'medium');
      
      if (highRisks.length > 0 && mediumRisks.length > 0) {
        const firstHighIndex = risks.findIndex(r => r.level === 'high');
        const firstMediumIndex = risks.findIndex(r => r.level === 'medium');
        expect(firstHighIndex).toBeLessThan(firstMediumIndex);
      }
    });

    it('should deduplicate similar risks', () => {
      const files = [
        createMockFilePatch({ path: 'src/auth1.ts' }),
        createMockFilePatch({ path: 'src/auth2.ts' })
      ];
      const patch = createMockPatch(files);

      const risks = RiskAssessor.assessPatchRisks(patch);

      // Should not have duplicate risk descriptions
      const descriptions = risks.map(r => r.description);
      const uniqueDescriptions = [...new Set(descriptions)];
      expect(descriptions.length).toBe(uniqueDescriptions.length);
    });
  });

  describe('edge cases', () => {
    it('should handle empty patches', () => {
      const patch = createMockPatch([]);

      const risks = RiskAssessor.assessPatchRisks(patch);

      expect(Array.isArray(risks)).toBe(true);
      expect(risks.length).toBeGreaterThanOrEqual(0);
    });

    it('should handle patches with only test files', () => {
      const files = [
        createMockFilePatch({ path: 'src/service.test.ts' }),
        createMockFilePatch({ path: 'src/utils.spec.ts' })
      ];
      const patch = createMockPatch(files);

      const risks = RiskAssessor.assessPatchRisks(patch);

      // Should not flag missing tests risk
      const noTestRisk = risks.find(r => 
        r.description.includes('without corresponding test updates')
      );
      expect(noTestRisk).toBeUndefined();
    });

    it('should handle patches with only documentation', () => {
      const files = [
        createMockFilePatch({ path: 'README.md' }),
        createMockFilePatch({ path: 'docs/api.md' })
      ];
      const patch = createMockPatch(files);

      const risks = RiskAssessor.assessPatchRisks(patch);

      // Should have minimal risks for documentation changes
      const highRisks = risks.filter(r => r.level === 'high');
      expect(highRisks.length).toBe(0);
    });
  });
});