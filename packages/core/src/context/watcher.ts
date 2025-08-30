import * as chokidar from 'chokidar';
import * as path from 'path';
import ignore from 'ignore';
import { EventEmitter } from 'events';
import { WatchEvent, WatchOptions, WatchOptionsSchema } from './types.js';
import { LanguageDetector } from './language-detector.js';

export interface FileSystemWatcher {
  on(event: 'change', listener: (event: WatchEvent) => void): this;
  on(event: 'error', listener: (error: Error) => void): this;
  on(event: 'ready', listener: () => void): this;
  start(): Promise<void>;
  stop(): Promise<void>;
  isWatching(): boolean;
}

export class ChokidarFileSystemWatcher extends EventEmitter implements FileSystemWatcher {
  private options: WatchOptions;
  private watcher: chokidar.FSWatcher | null = null;
  private ignoreFilter: ReturnType<typeof ignore> | null = null;
  private debounceTimers: Map<string, NodeJS.Timeout> = new Map();
  private isReady = false;
  
  constructor(options: Partial<WatchOptions>) {
    super();
    this.options = WatchOptionsSchema.parse(options);
  }
  
  /**
   * Start watching the file system
   */
  async start(): Promise<void> {
    if (this.watcher) {
      throw new Error('Watcher is already started');
    }
    
    // Initialize ignore filter
    await this.initializeIgnoreFilter();
    
    // Create chokidar watcher
    const watchPatterns = this.options.includePatterns.map(pattern =>
      path.join(this.options.rootPath, pattern)
    );
    
    this.watcher = chokidar.watch(watchPatterns, {
      ignored: this.options.ignorePatterns,
      persistent: this.options.persistent,
      ignoreInitial: true,
      followSymlinks: false,
      awaitWriteFinish: {
        stabilityThreshold: 100,
        pollInterval: 50,
      },
    });
    
    // Set up event handlers
    this.setupEventHandlers();
    
    // Wait for ready event
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Watcher failed to initialize within timeout'));
      }, 10000);
      
      this.watcher!.on('ready', () => {
        clearTimeout(timeout);
        this.isReady = true;
        this.emit('ready');
        resolve();
      });
      
      this.watcher!.on('error', (error) => {
        clearTimeout(timeout);
        reject(error);
      });
    });
  }
  
  /**
   * Stop watching the file system
   */
  async stop(): Promise<void> {
    if (!this.watcher) {
      return;
    }
    
    // Clear all debounce timers
    this.debounceTimers.forEach(timer => clearTimeout(timer));
    this.debounceTimers.clear();
    
    // Close watcher
    await this.watcher.close();
    this.watcher = null;
    this.isReady = false;
  }
  
  /**
   * Check if the watcher is currently active
   */
  isWatching(): boolean {
    return this.watcher !== null && this.isReady;
  }
  
  /**
   * Set up event handlers for the chokidar watcher
   */
  private setupEventHandlers(): void {
    if (!this.watcher) return;
    
    this.watcher.on('add', (filePath, stats) => {
      this.handleFileEvent('add', filePath, stats);
    });
    
    this.watcher.on('change', (filePath, stats) => {
      this.handleFileEvent('change', filePath, stats);
    });
    
    this.watcher.on('unlink', (filePath) => {
      this.handleFileEvent('unlink', filePath);
    });
    
    this.watcher.on('addDir', (dirPath, stats) => {
      this.handleFileEvent('addDir', dirPath, stats);
    });
    
    this.watcher.on('unlinkDir', (dirPath) => {
      this.handleFileEvent('unlinkDir', dirPath);
    });
    
    this.watcher.on('error', (error) => {
      this.emit('error', error);
    });
  }
  
  /**
   * Handle file system events with debouncing
   */
  private handleFileEvent(
    eventType: WatchEvent['type'],
    filePath: string,
    stats?: { size: number; mtime: Date }
  ): void {
    const relativePath = path.relative(this.options.rootPath, filePath);
    
    // Apply ignore filter
    if (this.shouldIgnoreFile(relativePath)) {
      return;
    }
    
    // Skip non-text files for most events (except unlink)
    if (eventType !== 'unlink' && eventType !== 'unlinkDir') {
      if (!LanguageDetector.isTextFile(filePath)) {
        return;
      }
    }
    
    // Debounce the event
    const debounceKey = `${eventType}:${filePath}`;
    
    // Clear existing timer
    const existingTimer = this.debounceTimers.get(debounceKey);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }
    
    // Set new timer
    const timer = setTimeout(() => {
      this.debounceTimers.delete(debounceKey);
      
      const watchEvent: WatchEvent = {
        type: eventType,
        path: filePath,
        relativePath,
        stats: stats ? {
          size: stats.size,
          mtime: stats.mtime,
        } : undefined,
      };
      
      this.emit('change', watchEvent);
    }, this.options.debounceMs);
    
    this.debounceTimers.set(debounceKey, timer);
  }
  
  /**
   * Initialize ignore filter from .gitignore and custom patterns
   */
  private async initializeIgnoreFilter(): Promise<void> {
    this.ignoreFilter = ignore();
    
    // Add custom ignore patterns
    if (this.options.ignorePatterns.length > 0) {
      this.ignoreFilter.add(this.options.ignorePatterns);
    }
    
    // Add .gitignore patterns if requested
    if (this.options.respectGitignore) {
      await this.loadGitignorePatterns();
    }
    
    // Add common ignore patterns
    this.ignoreFilter.add([
      'node_modules/**',
      '.git/**',
      '.svn/**',
      '.hg/**',
      '.DS_Store',
      'Thumbs.db',
      '*.tmp',
      '*.temp',
      '*.log',
      '.turbo/**',
      'dist/**',
      'build/**',
      'coverage/**',
      '.nyc_output/**',
    ]);
  }
  
  /**
   * Load .gitignore patterns
   */
  private async loadGitignorePatterns(): Promise<void> {
    if (!this.ignoreFilter) return;
    
    const { readFile } = await import('fs/promises');
    const gitignorePath = path.join(this.options.rootPath, '.gitignore');
    
    try {
      const gitignoreContent = await readFile(gitignorePath, 'utf-8');
      this.ignoreFilter.add(gitignoreContent);
    } catch (error) {
      // .gitignore doesn't exist or is not readable, continue without it
    }
    
    // Also check for global .gitignore
    try {
      const homeDir = process.env['HOME'] || process.env['USERPROFILE'];
      if (homeDir) {
        const globalGitignorePath = path.join(homeDir, '.gitignore_global');
        const globalGitignoreContent = await readFile(globalGitignorePath, 'utf-8');
        this.ignoreFilter.add(globalGitignoreContent);
      }
    } catch (error) {
      // Global .gitignore doesn't exist, continue without it
    }
  }
  
  /**
   * Check if a file should be ignored
   */
  private shouldIgnoreFile(relativePath: string): boolean {
    if (!this.ignoreFilter) return false;
    return this.ignoreFilter.ignores(relativePath);
  }
}

/**
 * Factory function to create a file system watcher
 */
export function createFileSystemWatcher(options: Partial<WatchOptions>): FileSystemWatcher {
  return new ChokidarFileSystemWatcher(options);
}