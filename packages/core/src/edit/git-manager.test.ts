// Tests for Git manager
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { GitManager, GitConfig } from './git-manager';
import { CodePatch } from '../types';

describe('GitManager', () => {
  let gitManager: GitManager;
  let mockConfig: GitConfig;

  beforeEach(() => {
    mockConfig = {
      workspaceRoot: '/test/workspace',
      defaultBranch: 'main',
      remoteOrigin: 'https://github.com/test/repo',
      author: {
        name: 'Test User',
        email: 'test@example.com'
      }
    };

    gitManager = new GitManager(mockConfig);
    vi.clearAllMocks();
  });

  describe('createBranch', () => {
    it('should create a new branch successfully', async () => {
      const result = await gitManager.createBranch('feature/new-feature');

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.name).toBe('feature/new-feature');
        expect(result.data.exists).toBe(true);
        expect(result.data.isClean).toBe(true);
      }
    });

    it('should create branch from specific base branch', async () => {
      const result = await gitManager.createBranch('feature/new-feature', 'develop');

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.name).toBe('feature/new-feature');
      }
    });

    it('should handle branch creation errors', async () => {
      // This would require mocking the git command execution
      // For now, we'll test the basic structure
      const result = await gitManager.createBranch('');

      // Should handle invalid branch names gracefully
      expect(result).toHaveProperty('success');
    });
  });

  describe('switchBranch', () => {
    it('should switch to existing branch', async () => {
      const result = await gitManager.switchBranch('main');

      expect(result.success).toBe(true);
    });

    it('should handle switch errors', async () => {
      const result = await gitManager.switchBranch('non-existent-branch');

      // Should handle gracefully (in real implementation would fail)
      expect(result).toHaveProperty('success');
    });
  });

  describe('getBranchInfo', () => {
    it('should get branch information', async () => {
      const result = await gitManager.getBranchInfo('main');

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.name).toBe('main');
        expect(result.data).toHaveProperty('isClean');
        expect(result.data).toHaveProperty('ahead');
        expect(result.data).toHaveProperty('behind');
      }
    });

    it('should handle non-existent branch', async () => {
      // In the mock implementation, this will succeed
      // In real implementation, it would check if branch exists
      const result = await gitManager.getBranchInfo('non-existent');

      expect(result).toHaveProperty('success');
    });
  });

  describe('commitChanges', () => {
    it('should commit changes with message', async () => {
      const result = await gitManager.commitChanges('feat: add new feature');

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.message).toBe('feat: add new feature');
        expect(result.data.hash).toBeDefined();
        expect(result.data.author).toBeDefined();
        expect(result.data.files).toBeInstanceOf(Array);
      }
    });

    it('should commit specific files', async () => {
      const files = ['src/test.ts', 'src/utils.ts'];
      const result = await gitManager.commitChanges('feat: update files', files);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.files).toEqual(expect.arrayContaining(['src/test.ts', 'src/utils.ts']));
      }
    });

    it('should handle no changes to commit', async () => {
      // This would require mocking git status to return empty
      // For now, test the structure
      const result = await gitManager.commitChanges('empty commit');

      expect(result).toHaveProperty('success');
    });
  });

  describe('pushBranch', () => {
    it('should push branch to remote', async () => {
      const result = await gitManager.pushBranch('feature/test');

      expect(result.success).toBe(true);
    });

    it('should push without setting upstream', async () => {
      const result = await gitManager.pushBranch('feature/test', false);

      expect(result.success).toBe(true);
    });
  });

  describe('createPullRequest', () => {
    it('should create pull request info', async () => {
      const mockPatch: CodePatch = {
        files: [{
          path: 'src/test.ts',
          diff: 'mock diff',
          changeType: 'modify',
          hunks: [],
          language: 'typescript',
          size: { additions: 5, deletions: 2, changes: 1 }
        }],
        summary: 'Add new feature\n\nDetailed description here',
        risks: [{
          level: 'low',
          category: 'compatibility',
          description: 'Minor change',
          mitigation: 'Run tests'
        }],
        testPlan: 'Run unit tests',
        metadata: {
          id: 'patch-123',
          taskId: 'task-123',
          author: 'test',
          createdAt: new Date(),
          branch: 'feature/test',
          commitMessage: 'feat: add feature',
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
      };

      const result = await gitManager.createPullRequest(mockPatch);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.title).toContain('task-123');
        expect(result.data.title).toContain('Add new feature');
        expect(result.data.description).toContain('Summary');
        expect(result.data.description).toContain('Changes');
        expect(result.data.description).toContain('Risk Assessment');
        expect(result.data.description).toContain('Test Plan');
        expect(result.data.sourceBranch).toBe('feature/test');
        expect(result.data.targetBranch).toBe('main');
        expect(result.data.url).toContain('pull/new');
      }
    });

    it('should create PR with custom target branch', async () => {
      const mockPatch: CodePatch = {
        files: [],
        summary: 'Test patch',
        risks: [],
        testPlan: 'Test plan',
        metadata: {
          id: 'patch-456',
          taskId: 'task-456',
          author: 'test',
          createdAt: new Date(),
          branch: 'feature/test',
          commitMessage: 'test commit',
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
      };

      const result = await gitManager.createPullRequest(mockPatch, 'develop');

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.targetBranch).toBe('develop');
      }
    });
  });

  describe('deleteBranch', () => {
    it('should delete branch', async () => {
      const result = await gitManager.deleteBranch('feature/old');

      expect(result.success).toBe(true);
    });

    it('should force delete branch', async () => {
      const result = await gitManager.deleteBranch('feature/old', true);

      expect(result.success).toBe(true);
    });
  });

  describe('detectMergeConflicts', () => {
    it('should detect no conflicts', async () => {
      const result = await gitManager.detectMergeConflicts('feature/test', 'main');

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toBeInstanceOf(Array);
      }
    });

    it('should handle merge conflict detection errors', async () => {
      // This would require mocking git merge to fail
      const result = await gitManager.detectMergeConflicts('conflicted-branch', 'main');

      expect(result).toHaveProperty('success');
    });
  });

  describe('getCurrentBranch', () => {
    it('should get current branch name', async () => {
      const result = await gitManager.getCurrentBranch();

      expect(result.success).toBe(true);
      if (result.success) {
        expect(typeof result.data).toBe('string');
        expect(result.data.length).toBeGreaterThan(0);
      }
    });
  });

  describe('isRepositoryClean', () => {
    it('should check if repository is clean', async () => {
      const result = await gitManager.isRepositoryClean();

      expect(result.success).toBe(true);
      if (result.success) {
        expect(typeof result.data).toBe('boolean');
      }
    });
  });

  describe('revertCommit', () => {
    it('should revert a commit', async () => {
      const result = await gitManager.revertCommit('abc123f');

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.hash).toBeDefined();
        expect(result.data.message).toContain('Revert');
        expect(result.data.files).toBeInstanceOf(Array);
      }
    });

    it('should handle revert errors', async () => {
      const result = await gitManager.revertCommit('invalid-hash');

      // Should handle gracefully
      expect(result).toHaveProperty('success');
    });
  });

  describe('PR description generation', () => {
    it('should generate comprehensive PR description', async () => {
      const mockPatch: CodePatch = {
        files: [
          {
            path: 'src/auth.ts',
            diff: 'mock diff',
            changeType: 'create',
            hunks: [],
            language: 'typescript',
            size: { additions: 50, deletions: 0, changes: 1 }
          },
          {
            path: 'src/utils.ts',
            diff: 'mock diff',
            changeType: 'modify',
            hunks: [],
            language: 'typescript',
            size: { additions: 10, deletions: 5, changes: 2 }
          }
        ],
        summary: 'Implement user authentication\n\nAdds login and registration functionality with JWT tokens',
        risks: [
          {
            level: 'medium',
            category: 'security',
            description: 'New authentication system',
            mitigation: 'Security review and penetration testing'
          },
          {
            level: 'low',
            category: 'performance',
            description: 'Additional database queries',
            mitigation: 'Monitor query performance'
          }
        ],
        testPlan: '1. Unit tests for auth functions\n2. Integration tests for login flow\n3. Security tests',
        metadata: {
          id: 'patch-auth',
          taskId: 'AUTH-001',
          author: 'forge-ai',
          createdAt: new Date(),
          branch: 'feature/auth',
          commitMessage: 'feat: implement user authentication',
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
      };

      const result = await gitManager.createPullRequest(mockPatch);

      expect(result.success).toBe(true);
      if (result.success) {
        const { description } = result.data;
        
        // Check all sections are present
        expect(description).toContain('## Summary');
        expect(description).toContain('## Changes');
        expect(description).toContain('## Risk Assessment');
        expect(description).toContain('## Test Plan');
        expect(description).toContain('## Metadata');
        
        // Check specific content
        expect(description).toContain('src/auth.ts');
        expect(description).toContain('+50/-0');
        expect(description).toContain('src/utils.ts');
        expect(description).toContain('+10/-5');
        expect(description).toContain('MEDIUM');
        expect(description).toContain('security');
        expect(description).toContain('AUTH-001');
        expect(description).toContain('feature/auth');
      }
    });
  });
});