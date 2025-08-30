import { SymbolIndexer } from './symbol-indexer.js';
import { ChokidarFileSystemWatcher, FileSystemWatcher } from './watcher.js';
import { ASTParseResult, WatchEvent, ParseOptions } from './types.js';
import { EventEmitter } from 'events';

export interface IncrementalParseOptions extends Partial<ParseOptions> {
  watchOptions?: {
    debounceMs?: number;
    batchSize?: number;
    maxRetries?: number;
  };
}

export class IncrementalParser extends EventEmitter {
  private symbolIndexer: SymbolIndexer;
  private fileWatcher: FileSystemWatcher | null = null;
  private parseQueue: Set<string> = new Set();
  private isProcessing = false;
  private options: IncrementalParseOptions;

  constructor(options: IncrementalParseOptions = {}) {
    super();
    this.symbolIndexer = new SymbolIndexer();
    this.options = {
      ...options,
      watchOptions: {
        debounceMs: 500,
        batchSize: 10,
        maxRetries: 3,
        ...options.watchOptions,
      },
    };
  }

  async startWatching(rootPath: string): Promise<void> {
    if (this.fileWatcher) {
      await this.stopWatching();
    }

    this.fileWatcher = new ChokidarFileSystemWatcher({
      rootPath,
      debounceMs: this.options.watchOptions?.debounceMs || 500,
      includePatterns: ['**/*.{ts,js,py,java,go,rs}'],
      respectGitignore: true,
    });

    this.fileWatcher.on('change', this.handleFileChange.bind(this));
    this.fileWatcher.on('error', (error) => {
      this.emit('error', error);
    });

    await this.fileWatcher.start();
    this.emit('watching', rootPath);
  }

  async stopWatching(): Promise<void> {
    if (this.fileWatcher) {
      await this.fileWatcher.stop();
      this.fileWatcher = null;
    }
  }

  private async handleFileChange(event: WatchEvent): Promise<void> {
    switch (event.type) {
      case 'add':
      case 'change':
        this.queueForParsing(event.path);
        break;
      case 'unlink':
        this.symbolIndexer.removeFile(event.path);
        this.emit('fileRemoved', event.path);
        break;
    }
  }

  private queueForParsing(filePath: string): void {
    this.parseQueue.add(filePath);
    this.processQueue();
  }

  private async processQueue(): Promise<void> {
    if (this.isProcessing || this.parseQueue.size === 0) {
      return;
    }

    this.isProcessing = true;
    const batchSize = this.options.watchOptions!.batchSize!;
    
    try {
      while (this.parseQueue.size > 0) {
        const batch = Array.from(this.parseQueue).slice(0, batchSize);
        this.parseQueue.clear();

        const results = await this.processBatch(batch);
        
        for (const result of results) {
          this.emit('fileParsed', result);
        }

        // Small delay to prevent overwhelming the system
        if (this.parseQueue.size > 0) {
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      }
    } catch (error) {
      this.emit('error', error);
    } finally {
      this.isProcessing = false;
    }
  }

  private async processBatch(filePaths: string[]): Promise<ASTParseResult[]> {
    const results: ASTParseResult[] = [];
    
    for (const filePath of filePaths) {
      let retries = 0;
      const maxRetries = this.options.watchOptions!.maxRetries!;
      
      while (retries <= maxRetries) {
        try {
          const result = await this.symbolIndexer.indexFile(filePath, this.options);
          results.push(result);
          break;
        } catch (error) {
          retries++;
          if (retries > maxRetries) {
            results.push({
              filePath,
              language: 'unknown',
              symbols: [],
              imports: [],
              exports: [],
              errors: [{ message: `Failed after ${maxRetries} retries: ${error}` }],
              parseTime: 0,
            });
          } else {
            // Exponential backoff
            await new Promise(resolve => setTimeout(resolve, Math.pow(2, retries) * 100));
          }
        }
      }
    }
    
    return results;
  }

  async parseFile(filePath: string): Promise<ASTParseResult> {
    return this.symbolIndexer.indexFile(filePath, this.options);
  }

  async parseFiles(filePaths: string[]): Promise<ASTParseResult[]> {
    return this.symbolIndexer.indexFiles(filePaths, this.options);
  }

  // Delegate methods to symbol indexer
  findSymbolsByName(name: string) {
    return this.symbolIndexer.findSymbolsByName(name);
  }

  findSymbolsByType(type: any) {
    return this.symbolIndexer.findSymbolsByType(type);
  }

  findSymbolsInFile(filePath: string) {
    return this.symbolIndexer.findSymbolsInFile(filePath);
  }

  findDependencies(symbolId: string) {
    return this.symbolIndexer.findDependencies(symbolId);
  }

  findReferences(symbolId: string) {
    return this.symbolIndexer.findReferences(symbolId);
  }

  getSymbolHierarchy(symbolId: string) {
    return this.symbolIndexer.getSymbolHierarchy(symbolId);
  }

  getIndex() {
    return this.symbolIndexer.getIndex();
  }

  getStats() {
    return this.symbolIndexer.getStats();
  }

  clear() {
    this.symbolIndexer.clear();
    this.parseQueue.clear();
  }

  // Health check methods
  isHealthy(): boolean {
    return !this.isProcessing || this.parseQueue.size < 100; // Arbitrary threshold
  }

  getQueueSize(): number {
    return this.parseQueue.size;
  }

  isWatching(): boolean {
    return this.fileWatcher !== null;
  }
}