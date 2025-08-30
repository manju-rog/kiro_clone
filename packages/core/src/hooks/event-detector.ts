/**
 * Event Detector - Monitors repository for events that can trigger hooks
 */

import { EventEmitter } from 'events';
import { watch, FSWatcher } from 'chokidar';
import { execSync } from 'child_process';
import path from 'path';
import { RepoEvent, HookEventType } from './types.js';

export interface EventDetectorConfig {
  workspacePath: string;
  watchPatterns?: string[];
  ignorePatterns?: string[];
  gitEnabled?: boolean;
  testEnabled?: boolean;
  debounceMs?: number;
}

export class EventDetector extends EventEmitter {
  private config: EventDetectorConfig;
  private fileWatcher?: FSWatcher;
  private gitWatcher?: NodeJS.Timeout;
  private lastCommit?: string;
  private isDestroyed = false;

  constructor(config: EventDetectorConfig) {
    super();
    this.config = {
      watchPatterns: ['**/*'],
      ignorePatterns: [
        '**/node_modules/**',
        '**/.git/**',
        '**/dist/**',
        '**/build/**',
        '**/.turbo/**',
        '**/.next/**'
      ],
      gitEnabled: true,
      testEnabled: true,
      debounceMs: 1000,
      ...config
    };
  }

  /**
   * Start monitoring for events
   */
  async start(): Promise<void> {
    if (this.isDestroyed) {
      throw new Error('EventDetector has been destroyed');
    }

    // Start file watching
    await this.startFileWatching();

    // Start git monitoring
    if (this.config.gitEnabled) {
      this.startGitMonitoring();
    }

    this.emit('detector-started');
  }

  /**
   * Stop monitoring for events
   */
  async stop(): Promise<void> {
    if (this.fileWatcher) {
      await this.fileWatcher.close();
      this.fileWatcher = undefined;
    }

    if (this.gitWatcher) {
      clearInterval(this.gitWatcher);
      this.gitWatcher = undefined;
    }

    this.emit('detector-stopped');
  }

  /**
   * Start file system watching
   */
  private async startFileWatching(): Promise<void> {
    const watchPaths = this.config.watchPatterns!.map(pattern => 
      path.join(this.config.workspacePath, pattern)
    );

    this.fileWatcher = watch(watchPaths, {
      ignored: this.config.ignorePatterns,
      ignoreInitial: true,
      persistent: true,
      followSymlinks: false,
      awaitWriteFinish: {
        stabilityThreshold: 100,
        pollInterval: 100
      }
    });

    // Debounce file changes
    let changeTimeout: NodeJS.Timeout | undefined;
    const pendingChanges = new Set<string>();

    const emitFileChanges = () => {
      if (pendingChanges.size === 0) return;

      const files = Array.from(pendingChanges);
      pendingChanges.clear();

      const event: RepoEvent = {
        type: 'file_change',
        data: {
          changeType: 'modified',
          files
        },
        files,
        timestamp: new Date()
      };

      this.emit('repo-event', event);
    };

    this.fileWatcher.on('change', (filePath: string) => {
      const relativePath = path.relative(this.config.workspacePath, filePath);
      pendingChanges.add(relativePath);

      if (changeTimeout) {
        clearTimeout(changeTimeout);
      }

      changeTimeout = setTimeout(emitFileChanges, this.config.debounceMs);
    });

    this.fileWatcher.on('add', (filePath: string) => {
      const relativePath = path.relative(this.config.workspacePath, filePath);
      
      const event: RepoEvent = {
        type: 'file_change',
        data: {
          changeType: 'created',
          file: relativePath
        },
        files: [relativePath],
        timestamp: new Date()
      };

      this.emit('repo-event', event);
    });

    this.fileWatcher.on('unlink', (filePath: string) => {
      const relativePath = path.relative(this.config.workspacePath, filePath);
      
      const event: RepoEvent = {
        type: 'file_change',
        data: {
          changeType: 'deleted',
          file: relativePath
        },
        files: [relativePath],
        timestamp: new Date()
      };

      this.emit('repo-event', event);
    });

    this.fileWatcher.on('error', (error) => {
      this.emit('error', error);
    });
  }

  /**
   * Start git monitoring
   */
  private startGitMonitoring(): void {
    // Check for new commits every 5 seconds
    this.gitWatcher = setInterval(() => {
      this.checkForNewCommits();
    }, 5000);

    // Initial check
    this.checkForNewCommits();
  }

  /**
   * Check for new commits
   */
  private checkForNewCommits(): void {
    try {
      const currentCommit = execSync('git rev-parse HEAD', {
        cwd: this.config.workspacePath,
        encoding: 'utf8'
      }).trim();

      if (this.lastCommit && this.lastCommit !== currentCommit) {
        this.handleNewCommit(currentCommit);
      }

      this.lastCommit = currentCommit;
    } catch (error) {
      // Git repository might not exist or be initialized
      // This is not necessarily an error, so we don't emit it
    }
  }

  /**
   * Handle a new commit
   */
  private handleNewCommit(commitHash: string): void {
    try {
      // Get commit details
      const commitInfo = execSync(
        `git show --format="%H|%an|%ae|%s|%b" --name-only ${commitHash}`,
        {
          cwd: this.config.workspacePath,
          encoding: 'utf8'
        }
      );

      const lines = commitInfo.split('\n');
      const [hash, author, email, subject, body] = lines[0].split('|');
      const files = lines.slice(2).filter(line => line.trim() !== '');

      // Get branch name
      let branch: string | undefined;
      try {
        branch = execSync('git branch --show-current', {
          cwd: this.config.workspacePath,
          encoding: 'utf8'
        }).trim();
      } catch {
        // Might be in detached HEAD state
      }

      const event: RepoEvent = {
        type: 'commit',
        data: {
          hash,
          author,
          email,
          message: subject,
          body: body || '',
          files
        },
        files,
        branch,
        commit: hash,
        timestamp: new Date()
      };

      this.emit('repo-event', event);

      // Check if this might be a test failure commit
      if (this.config.testEnabled) {
        this.checkForTestFailures(files);
      }

    } catch (error) {
      this.emit('error', new Error(`Failed to process commit ${commitHash}: ${error}`));
    }
  }

  /**
   * Check for test failures
   */
  private checkForTestFailures(changedFiles: string[]): void {
    // Look for test files in changed files
    const testFiles = changedFiles.filter(file => 
      file.includes('.test.') || 
      file.includes('.spec.') || 
      file.includes('__tests__/')
    );

    if (testFiles.length === 0) return;

    // This is a simplified check - in a real implementation,
    // you'd want to actually run the tests and parse results
    setTimeout(() => {
      const event: RepoEvent = {
        type: 'test_failure',
        data: {
          testFiles,
          // Mock test results - in reality, this would come from test runner
          testResults: {
            failed: testFiles.map(file => ({ file, name: 'mock-test' })),
            passed: [],
            total: testFiles.length
          }
        },
        files: testFiles,
        timestamp: new Date()
      };

      this.emit('repo-event', event);
    }, 2000); // Simulate test run delay
  }

  /**
   * Manually trigger an event (for testing or external integrations)
   */
  triggerEvent(event: RepoEvent): void {
    this.emit('repo-event', event);
  }

  /**
   * Check if detector is running
   */
  isRunning(): boolean {
    return !this.isDestroyed && (!!this.fileWatcher || !!this.gitWatcher);
  }

  /**
   * Destroy the detector and clean up resources
   */
  async destroy(): Promise<void> {
    this.isDestroyed = true;
    await this.stop();
    this.removeAllListeners();
  }
}