import * as fs from 'fs/promises';
import * as path from 'path';
import * as fastGlob from 'fast-glob';
import ignore from 'ignore';
import { LanguageDetector } from './language-detector.js';
import { FileInfo, CrawlOptions, CrawlResult, CrawlOptionsSchema } from './types.js';

export class FileSystemCrawler {
  private options: CrawlOptions;
  private ignoreFilter: ReturnType<typeof ignore> | null = null;
  
  constructor(options: Partial<CrawlOptions>) {
    this.options = CrawlOptionsSchema.parse(options);
  }
  
  /**
   * Crawl the file system and return file information
   */
  async crawl(): Promise<CrawlResult> {
    const startTime = Date.now();
    const result: CrawlResult = {
      files: [],
      totalFiles: 0,
      totalSize: 0,
      errors: [],
      duration: 0,
    };
    
    try {
      // Initialize ignore filter
      await this.initializeIgnoreFilter();
      
      // Get all files using fast-glob
      const globPatterns = this.options.includePatterns.map(pattern => 
        path.join(this.options.rootPath, pattern)
      );
      
      const filePaths = await fastGlob.default(globPatterns, {
        ignore: this.options.ignorePatterns,
        absolute: true,
        followSymbolicLinks: this.options.followSymlinks,
        onlyFiles: true,
        dot: true, // Include dotfiles
      });
      
      // Process files in batches
      const batches = this.createBatches(filePaths, this.options.batchSize);
      
      for (const batch of batches) {
        const batchResults = await Promise.allSettled(
          batch.map(filePath => this.processFile(filePath as string))
        );
        
        for (let i = 0; i < batchResults.length; i++) {
          const batchResult = batchResults[i];
          const filePath = batch[i];
          
          if (batchResult.status === 'fulfilled' && batchResult.value) {
            const fileInfo = batchResult.value;
            
            // Apply ignore filter
            if (this.shouldIgnoreFile(fileInfo.relativePath)) {
              continue;
            }
            
            result.files.push(fileInfo);
            result.totalSize += fileInfo.size;
          } else if (batchResult.status === 'rejected') {
            result.errors.push({
              path: filePath as string,
              error: (batchResult as PromiseRejectedResult).reason?.message || 'Unknown error',
            });
          }
        }
      }
      
      result.totalFiles = result.files.length;
      result.duration = Date.now() - startTime;
      
      return result;
    } catch (error) {
      result.errors.push({
        path: this.options.rootPath,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      result.duration = Date.now() - startTime;
      return result;
    }
  }
  
  /**
   * Process a single file and extract information
   */
  private async processFile(filePath: string): Promise<FileInfo | null> {
    try {
      const stats = await fs.stat(filePath);
      
      // Skip if file is too large
      if (stats.size > this.options.maxFileSize) {
        return null;
      }
      
      const relativePath = path.relative(this.options.rootPath, filePath);
      const languageInfo = LanguageDetector.detectLanguage(filePath);
      const isText = LanguageDetector.isTextFile(filePath);
      
      // Detect encoding for text files
      let encoding: string | undefined;
      if (isText && stats.size > 0) {
        encoding = await this.detectEncoding(filePath);
      }
      
      return {
        path: filePath,
        relativePath,
        size: stats.size,
        mtime: stats.mtime,
        language: languageInfo.language,
        mimeType: languageInfo.mimeType,
        isText,
        encoding,
      };
    } catch (error) {
      // File might have been deleted or is inaccessible
      return null;
    }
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
    
    const gitignorePath = path.join(this.options.rootPath, '.gitignore');
    
    try {
      const gitignoreContent = await fs.readFile(gitignorePath, 'utf-8');
      this.ignoreFilter.add(gitignoreContent);
    } catch (error) {
      // .gitignore doesn't exist or is not readable, continue without it
    }
    
    // Also check for global .gitignore
    try {
      const homeDir = process.env['HOME'] || process.env['USERPROFILE'];
      if (homeDir) {
        const globalGitignorePath = path.join(homeDir, '.gitignore_global');
        const globalGitignoreContent = await fs.readFile(globalGitignorePath, 'utf-8');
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
  
  /**
   * Create batches from an array
   */
  private createBatches<T>(items: T[], batchSize: number): T[][] {
    const batches: T[][] = [];
    for (let i = 0; i < items.length; i += batchSize) {
      batches.push(items.slice(i, i + batchSize));
    }
    return batches;
  }
  
  /**
   * Detect file encoding (simplified implementation)
   */
  private async detectEncoding(filePath: string): Promise<string> {
    try {
      // Read first few bytes to detect BOM
      const buffer = await fs.readFile(filePath, { encoding: null });
      
      if (buffer.length >= 3) {
        // UTF-8 BOM
        if (buffer[0] === 0xEF && buffer[1] === 0xBB && buffer[2] === 0xBF) {
          return 'utf-8';
        }
      }
      
      if (buffer.length >= 2) {
        // UTF-16 BOM
        if (buffer[0] === 0xFF && buffer[1] === 0xFE) {
          return 'utf-16le';
        }
        if (buffer[0] === 0xFE && buffer[1] === 0xFF) {
          return 'utf-16be';
        }
      }
      
      // Default to UTF-8 for text files
      return 'utf-8';
    } catch (error) {
      return 'utf-8';
    }
  }
  
  /**
   * Get file information for a specific file
   */
  async getFileInfo(filePath: string): Promise<FileInfo | null> {
    const absolutePath = path.isAbsolute(filePath) 
      ? filePath 
      : path.join(this.options.rootPath, filePath);
      
    return this.processFile(absolutePath);
  }
  
  /**
   * Check if a path exists and is accessible
   */
  async pathExists(filePath: string): Promise<boolean> {
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }
}