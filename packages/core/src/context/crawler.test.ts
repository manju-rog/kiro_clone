import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs/promises';
import * as path from 'path';
import { FileSystemCrawler } from './crawler.js';
import { CrawlOptions } from './types.js';

// Mock fs module
vi.mock('fs/promises');
const mockFs = vi.mocked(fs);

// Mock fast-glob
vi.mock('fast-glob', () => ({
  default: vi.fn(),
}));

// Mock ignore
const mockIgnoreInstance = {
  add: vi.fn(),
  ignores: vi.fn(() => false),
};

vi.mock('ignore', () => ({
  default: vi.fn(() => mockIgnoreInstance),
}));

describe('FileSystemCrawler', () => {
  let tempDir: string;
  let crawler: FileSystemCrawler;
  
  beforeEach(() => {
    tempDir = '/tmp/test-repo';
    vi.clearAllMocks();
  });
  
  afterEach(() => {
    vi.resetAllMocks();
  });
  
  describe('constructor', () => {
    it('should create crawler with default options', () => {
      crawler = new FileSystemCrawler({ rootPath: tempDir });
      expect(crawler).toBeInstanceOf(FileSystemCrawler);
    });
    
    it('should validate options with zod schema', () => {
      expect(() => {
        new FileSystemCrawler({ rootPath: '' });
      }).toThrow();
    });
  });
  
  describe('crawl', () => {
    beforeEach(() => {
      crawler = new FileSystemCrawler({
        rootPath: tempDir,
        batchSize: 2,
      });
    });
    
    it('should crawl files successfully', async () => {
      // Mock fast-glob to return file paths
      const mockGlob = await import('fast-glob');
      vi.mocked(mockGlob.default).mockResolvedValue([
        '/tmp/test-repo/src/index.ts',
        '/tmp/test-repo/src/utils.js',
        '/tmp/test-repo/README.md',
      ]);
      
      // Mock fs.stat for each file
      mockFs.stat.mockImplementation(async (filePath) => {
        const mockStats = {
          size: 1000,
          mtime: new Date('2023-01-01'),
          isFile: () => true,
          isDirectory: () => false,
        } as any;
        return mockStats;
      });
      
      // Mock .gitignore reading
      mockFs.readFile.mockRejectedValue(new Error('File not found'));
      
      const result = await crawler.crawl();
      
      expect(result.files).toHaveLength(3);
      expect(result.totalFiles).toBe(3);
      expect(result.totalSize).toBe(3000);
      expect(result.errors).toHaveLength(0);
      expect(result.duration).toBeGreaterThan(0);
      
      // Check file info structure
      const firstFile = result.files[0];
      expect(firstFile).toMatchObject({
        path: expect.stringContaining('index.ts'),
        relativePath: expect.stringContaining('src/index.ts'),
        size: 1000,
        mtime: expect.any(Date),
        language: 'typescript',
        isText: true,
      });
    });
    
    it('should handle file processing errors gracefully', async () => {
      const mockGlob = await import('fast-glob');
      vi.mocked(mockGlob.default).mockResolvedValue([
        '/tmp/test-repo/src/index.ts',
        '/tmp/test-repo/src/broken.js',
      ]);
      
      mockFs.stat.mockImplementation(async (filePath) => {
        if (filePath.includes('broken.js')) {
          throw new Error('Permission denied');
        }
        return {
          size: 1000,
          mtime: new Date('2023-01-01'),
          isFile: () => true,
          isDirectory: () => false,
        } as any;
      });
      
      mockFs.readFile.mockRejectedValue(new Error('File not found'));
      
      const result = await crawler.crawl();
      
      expect(result.files).toHaveLength(1);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toMatchObject({
        path: expect.stringContaining('broken.js'),
        error: 'Permission denied',
      });
    });
    
    it('should respect file size limits', async () => {
      crawler = new FileSystemCrawler({
        rootPath: tempDir,
        maxFileSize: 500, // 500 bytes limit
      });
      
      const mockGlob = await import('fast-glob');
      vi.mocked(mockGlob.default).mockResolvedValue([
        '/tmp/test-repo/small.txt',
        '/tmp/test-repo/large.txt',
      ]);
      
      mockFs.stat.mockImplementation(async (filePath) => {
        const size = filePath.includes('large.txt') ? 1000 : 100;
        return {
          size,
          mtime: new Date('2023-01-01'),
          isFile: () => true,
          isDirectory: () => false,
        } as any;
      });
      
      mockFs.readFile.mockRejectedValue(new Error('File not found'));
      
      const result = await crawler.crawl();
      
      expect(result.files).toHaveLength(1);
      expect(result.files[0].path).toContain('small.txt');
    });
    
    it('should process files in batches', async () => {
      const mockGlob = await import('fast-glob');
      vi.mocked(mockGlob.default).mockResolvedValue([
        '/tmp/test-repo/file1.ts',
        '/tmp/test-repo/file2.ts',
        '/tmp/test-repo/file3.ts',
        '/tmp/test-repo/file4.ts',
        '/tmp/test-repo/file5.ts',
      ]);
      
      mockFs.stat.mockResolvedValue({
        size: 100,
        mtime: new Date('2023-01-01'),
        isFile: () => true,
        isDirectory: () => false,
      } as any);
      
      mockFs.readFile.mockRejectedValue(new Error('File not found'));
      
      const result = await crawler.crawl();
      
      expect(result.files).toHaveLength(5);
      expect(mockFs.stat).toHaveBeenCalledTimes(5);
    });
  });
  
  describe('getFileInfo', () => {
    beforeEach(() => {
      crawler = new FileSystemCrawler({ rootPath: tempDir });
    });
    
    it('should get file info for a specific file', async () => {
      mockFs.stat.mockResolvedValue({
        size: 1000,
        mtime: new Date('2023-01-01'),
        isFile: () => true,
        isDirectory: () => false,
      } as any);
      
      mockFs.readFile.mockResolvedValue(Buffer.from('test content'));
      
      const fileInfo = await crawler.getFileInfo('src/index.ts');
      
      expect(fileInfo).toMatchObject({
        path: expect.stringContaining('src/index.ts'),
        relativePath: 'src/index.ts',
        size: 1000,
        language: 'typescript',
        isText: true,
        encoding: 'utf-8',
      });
    });
    
    it('should return null for inaccessible files', async () => {
      mockFs.stat.mockRejectedValue(new Error('File not found'));
      
      const fileInfo = await crawler.getFileInfo('nonexistent.ts');
      
      expect(fileInfo).toBeNull();
    });
  });
  
  describe('pathExists', () => {
    beforeEach(() => {
      crawler = new FileSystemCrawler({ rootPath: tempDir });
    });
    
    it('should return true for existing paths', async () => {
      mockFs.access.mockResolvedValue(undefined);
      
      const exists = await crawler.pathExists('/tmp/test-repo/src/index.ts');
      
      expect(exists).toBe(true);
    });
    
    it('should return false for non-existing paths', async () => {
      mockFs.access.mockRejectedValue(new Error('File not found'));
      
      const exists = await crawler.pathExists('/tmp/test-repo/nonexistent.ts');
      
      expect(exists).toBe(false);
    });
  });
  
  describe('encoding detection', () => {
    beforeEach(() => {
      crawler = new FileSystemCrawler({ rootPath: tempDir });
    });
    
    it('should detect UTF-8 BOM', async () => {
      const mockGlob = await import('fast-glob');
      vi.mocked(mockGlob.default).mockResolvedValue(['/tmp/test-repo/utf8-bom.txt']);
      
      mockFs.stat.mockResolvedValue({
        size: 100,
        mtime: new Date('2023-01-01'),
        isFile: () => true,
        isDirectory: () => false,
      } as any);
      
      // Mock UTF-8 BOM
      mockFs.readFile.mockImplementation(async (filePath, options) => {
        if (options && typeof options === 'object' && options.encoding === null) {
          return Buffer.from([0xEF, 0xBB, 0xBF, 0x48, 0x65, 0x6C, 0x6C, 0x6F]); // UTF-8 BOM + "Hello"
        }
        return 'Hello';
      });
      
      const result = await crawler.crawl();
      
      expect(result.files[0].encoding).toBe('utf-8');
    });
    
    it('should detect UTF-16 LE BOM', async () => {
      const mockGlob = await import('fast-glob');
      vi.mocked(mockGlob.default).mockResolvedValue(['/tmp/test-repo/utf16le.txt']);
      
      mockFs.stat.mockResolvedValue({
        size: 100,
        mtime: new Date('2023-01-01'),
        isFile: () => true,
        isDirectory: () => false,
      } as any);
      
      // Mock UTF-16 LE BOM
      mockFs.readFile.mockImplementation(async (filePath, options) => {
        if (options && typeof options === 'object' && options.encoding === null) {
          return Buffer.from([0xFF, 0xFE, 0x48, 0x00, 0x65, 0x00]); // UTF-16 LE BOM + "He"
        }
        return 'He';
      });
      
      const result = await crawler.crawl();
      
      expect(result.files[0].encoding).toBe('utf-16le');
    });
    
    it('should default to UTF-8 for files without BOM', async () => {
      const mockGlob = await import('fast-glob');
      vi.mocked(mockGlob.default).mockResolvedValue(['/tmp/test-repo/plain.txt']);
      
      mockFs.stat.mockResolvedValue({
        size: 100,
        mtime: new Date('2023-01-01'),
        isFile: () => true,
        isDirectory: () => false,
      } as any);
      
      mockFs.readFile.mockImplementation(async (filePath, options) => {
        if (options && typeof options === 'object' && options.encoding === null) {
          return Buffer.from('Hello World');
        }
        return 'Hello World';
      });
      
      const result = await crawler.crawl();
      
      expect(result.files[0].encoding).toBe('utf-8');
    });
  });
});