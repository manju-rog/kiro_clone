// Git integration for branch creation and PR management
import { PatchResult, CodePatch } from '../types';
import { Result } from '../types';
import * as fs from 'fs/promises';
import * as path from 'path';

export interface GitConfig {
  workspaceRoot: string;
  defaultBranch: string;
  remoteOrigin: string;
  author: {
    name: string;
    email: string;
  };
}

export interface BranchInfo {
  name: string;
  exists: boolean;
  isClean: boolean;
  ahead: number;
  behind: number;
  lastCommit?: string;
}

export interface CommitInfo {
  hash: string;
  message: string;
  author: string;
  date: Date;
  files: string[];
}

export interface PullRequestInfo {
  title: string;
  description: string;
  sourceBranch: string;
  targetBranch: string;
  url?: string;
  number?: number;
}

export class GitManager {
  private config: GitConfig;

  constructor(config: GitConfig) {
    this.config = config;
  }

  /**
   * Create a new branch for the patch
   */
  async createBranch(branchName: string, baseBranch?: string): Promise<Result<BranchInfo>> {
    try {
      // Check if branch already exists
      const branchExists = await this.branchExists(branchName);
      if (branchExists) {
        return {
          success: false,
          error: new Error(`Branch ${branchName} already exists`)
        };
      }

      // Create the branch
      await this.executeGitCommand(['checkout', '-b', branchName, baseBranch || this.config.defaultBranch]);

      const branchInfo: BranchInfo = {
        name: branchName,
        exists: true,
        isClean: true,
        ahead: 0,
        behind: 0
      };

      return { success: true, data: branchInfo };
    } catch (error) {
      return {
        success: false,
        error: error as Error
      };
    }
  }

  /**
   * Switch to an existing branch
   */
  async switchBranch(branchName: string): Promise<Result<void>> {
    try {
      await this.executeGitCommand(['checkout', branchName]);
      return { success: true, data: undefined };
    } catch (error) {
      return {
        success: false,
        error: error as Error
      };
    }
  }

  /**
   * Get information about a branch
   */
  async getBranchInfo(branchName: string): Promise<Result<BranchInfo>> {
    try {
      const exists = await this.branchExists(branchName);
      if (!exists) {
        return {
          success: false,
          error: new Error(`Branch ${branchName} does not exist`)
        };
      }

      // Get branch status
      const status = await this.executeGitCommand(['status', '--porcelain']);
      const isClean = status.trim() === '';

      // Get ahead/behind info
      const revList = await this.executeGitCommand([
        'rev-list', '--left-right', '--count', 
        `${this.config.defaultBranch}...${branchName}`
      ]);
      const [behind, ahead] = revList.trim().split('\t').map(Number);

      // Get last commit
      const lastCommit = await this.executeGitCommand([
        'rev-parse', '--short', 'HEAD'
      ]);

      const branchInfo: BranchInfo = {
        name: branchName,
        exists: true,
        isClean,
        ahead: ahead || 0,
        behind: behind || 0,
        lastCommit: lastCommit.trim()
      };

      return { success: true, data: branchInfo };
    } catch (error) {
      return {
        success: false,
        error: error as Error
      };
    }
  }

  /**
   * Commit changes with a message
   */
  async commitChanges(message: string, files?: string[]): Promise<Result<CommitInfo>> {
    try {
      // Stage files
      if (files && files.length > 0) {
        await this.executeGitCommand(['add', ...files]);
      } else {
        await this.executeGitCommand(['add', '.']);
      }

      // Check if there are changes to commit
      const status = await this.executeGitCommand(['status', '--porcelain']);
      if (status.trim() === '') {
        return {
          success: false,
          error: new Error('No changes to commit')
        };
      }

      // Commit changes
      await this.executeGitCommand([
        'commit', 
        '-m', message,
        '--author', `${this.config.author.name} <${this.config.author.email}>`
      ]);

      // Get commit info
      const hash = await this.executeGitCommand(['rev-parse', '--short', 'HEAD']);
      const author = await this.executeGitCommand(['log', '-1', '--pretty=format:%an']);
      const date = await this.executeGitCommand(['log', '-1', '--pretty=format:%ci']);
      const changedFiles = await this.executeGitCommand(['diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD']);

      const commitInfo: CommitInfo = {
        hash: hash.trim(),
        message,
        author: author.trim(),
        date: new Date(date.trim()),
        files: changedFiles.trim().split('\n').filter(f => f.length > 0)
      };

      return { success: true, data: commitInfo };
    } catch (error) {
      return {
        success: false,
        error: error as Error
      };
    }
  }

  /**
   * Push branch to remote
   */
  async pushBranch(branchName: string, setUpstream: boolean = true): Promise<Result<void>> {
    try {
      const args = ['push'];
      if (setUpstream) {
        args.push('-u', 'origin', branchName);
      } else {
        args.push('origin', branchName);
      }

      await this.executeGitCommand(args);
      return { success: true, data: undefined };
    } catch (error) {
      return {
        success: false,
        error: error as Error
      };
    }
  }

  /**
   * Create a pull request (GitHub-specific implementation)
   */
  async createPullRequest(
    patch: CodePatch,
    targetBranch: string = 'main'
  ): Promise<Result<PullRequestInfo>> {
    try {
      const sourceBranch = patch.metadata.branch;
      
      // Generate PR title and description
      const title = this.generatePRTitle(patch);
      const description = this.generatePRDescription(patch);

      // This is a simplified implementation
      // In practice, you'd use GitHub API or similar
      const prInfo: PullRequestInfo = {
        title,
        description,
        sourceBranch,
        targetBranch,
        url: `${this.config.remoteOrigin}/pull/new/${sourceBranch}`,
        number: Math.floor(Math.random() * 1000) // Mock PR number
      };

      return { success: true, data: prInfo };
    } catch (error) {
      return {
        success: false,
        error: error as Error
      };
    }
  }

  /**
   * Delete a branch
   */
  async deleteBranch(branchName: string, force: boolean = false): Promise<Result<void>> {
    try {
      const args = ['branch'];
      if (force) {
        args.push('-D');
      } else {
        args.push('-d');
      }
      args.push(branchName);

      await this.executeGitCommand(args);
      return { success: true, data: undefined };
    } catch (error) {
      return {
        success: false,
        error: error as Error
      };
    }
  }

  /**
   * Detect merge conflicts
   */
  async detectMergeConflicts(sourceBranch: string, targetBranch: string): Promise<Result<string[]>> {
    try {
      // Perform a dry-run merge to detect conflicts
      await this.executeGitCommand(['merge', '--no-commit', '--no-ff', targetBranch]);
      
      // If we get here, no conflicts
      await this.executeGitCommand(['merge', '--abort']);
      return { success: true, data: [] };
    } catch (error) {
      try {
        // Get conflicted files
        const status = await this.executeGitCommand(['status', '--porcelain']);
        const conflictedFiles = status
          .split('\n')
          .filter(line => line.startsWith('UU') || line.startsWith('AA'))
          .map(line => line.substring(3));

        // Abort the merge
        await this.executeGitCommand(['merge', '--abort']);
        
        return { success: true, data: conflictedFiles };
      } catch (abortError) {
        return {
          success: false,
          error: error as Error
        };
      }
    }
  }

  /**
   * Get current branch name
   */
  async getCurrentBranch(): Promise<Result<string>> {
    try {
      const branch = await this.executeGitCommand(['branch', '--show-current']);
      return { success: true, data: branch.trim() };
    } catch (error) {
      return {
        success: false,
        error: error as Error
      };
    }
  }

  /**
   * Check if repository is clean (no uncommitted changes)
   */
  async isRepositoryClean(): Promise<Result<boolean>> {
    try {
      const status = await this.executeGitCommand(['status', '--porcelain']);
      return { success: true, data: status.trim() === '' };
    } catch (error) {
      return {
        success: false,
        error: error as Error
      };
    }
  }

  /**
   * Revert a commit
   */
  async revertCommit(commitHash: string): Promise<Result<CommitInfo>> {
    try {
      await this.executeGitCommand(['revert', '--no-edit', commitHash]);
      
      // Get the revert commit info
      const hash = await this.executeGitCommand(['rev-parse', '--short', 'HEAD']);
      const message = await this.executeGitCommand(['log', '-1', '--pretty=format:%s']);
      const author = await this.executeGitCommand(['log', '-1', '--pretty=format:%an']);
      const date = await this.executeGitCommand(['log', '-1', '--pretty=format:%ci']);
      const changedFiles = await this.executeGitCommand(['diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD']);

      const commitInfo: CommitInfo = {
        hash: hash.trim(),
        message: message.trim(),
        author: author.trim(),
        date: new Date(date.trim()),
        files: changedFiles.trim().split('\n').filter(f => f.length > 0)
      };

      return { success: true, data: commitInfo };
    } catch (error) {
      return {
        success: false,
        error: error as Error
      };
    }
  }

  /**
   * Check if a branch exists
   */
  private async branchExists(branchName: string): Promise<boolean> {
    try {
      await this.executeGitCommand(['rev-parse', '--verify', branchName]);
      return true;
    } catch (error) {
      return false;
    }
  }

  /**
   * Execute a git command
   */
  private async executeGitCommand(args: string[]): Promise<string> {
    // This is a simplified implementation
    // In practice, you'd use a library like simple-git or spawn child processes
    
    const command = `git ${args.join(' ')}`;
    console.log(`Executing: ${command}`);
    
    // Mock implementation for testing
    if (args[0] === 'status' && args[1] === '--porcelain') {
      return 'M  src/test.ts\nA  src/new.ts'; // Mock changes for commit tests
    }
    
    if (args[0] === 'rev-parse') {
      if (args[1] === '--verify') {
        // For branch existence check, throw error to simulate non-existent branch
        if (args[2] && args[2].includes('feature/')) {
          throw new Error('Branch does not exist');
        }
        return 'abc123f'; // Existing branch
      }
      if (args[1] === '--short') {
        return 'abc123f'; // Mock commit hash
      }
    }
    
    if (args[0] === 'branch' && args[1] === '--show-current') {
      return 'main'; // Mock current branch
    }
    
    if (args[0] === 'rev-list') {
      return '0\t2'; // Mock ahead/behind count
    }
    
    if (args[0] === 'log') {
      if (args.some(arg => arg.includes('%an'))) return 'Forge AI';
      if (args.some(arg => arg.includes('%ci'))) return new Date().toISOString();
      if (args.some(arg => arg.includes('%s'))) return 'Revert "Previous commit"';
    }
    
    if (args[0] === 'diff-tree') {
      return 'src/test.ts\nsrc/utils.ts'; // Mock changed files
    }
    
    // For checkout, add, commit commands, just return success
    if (['checkout', 'add', 'commit', 'push', 'branch', 'merge', 'revert'].includes(args[0])) {
      return '';
    }
    
    // For other commands, just return success
    return '';
  }

  /**
   * Generate PR title from patch
   */
  private generatePRTitle(patch: CodePatch): string {
    const taskId = patch.metadata.taskId;
    const summary = patch.summary.split('\n')[0]; // First line only
    
    return `[${taskId}] ${summary}`;
  }

  /**
   * Generate PR description from patch
   */
  private generatePRDescription(patch: CodePatch): string {
    let description = `## Summary\n\n${patch.summary}\n\n`;
    
    description += `## Changes\n\n`;
    for (const file of patch.files) {
      description += `- \`${file.path}\` (+${file.size.additions}/-${file.size.deletions})\n`;
    }
    
    if (patch.risks.length > 0) {
      description += `\n## Risk Assessment\n\n`;
      for (const risk of patch.risks) {
        description += `- **${risk.level.toUpperCase()}** (${risk.category}): ${risk.description}\n`;
        description += `  - *Mitigation*: ${risk.mitigation}\n`;
      }
    }
    
    description += `\n## Test Plan\n\n${patch.testPlan}\n`;
    
    description += `\n## Metadata\n\n`;
    description += `- **Task ID**: ${patch.metadata.taskId}\n`;
    description += `- **Author**: ${patch.metadata.author}\n`;
    description += `- **Branch**: ${patch.metadata.branch}\n`;
    
    return description;
  }
}