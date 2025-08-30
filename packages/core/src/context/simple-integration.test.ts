import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import { FileSystemCrawler } from './crawler.js';
import { LanguageDetector } from './language-detector.js';

describe('Context Engine Simple Integration', () => {
  let tempDir: string;
  
  beforeEach(async () => {
    // Create a temporary directory for testing
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'forge-context-simple-'));
    
    // Create a simple project structure
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });
    
    // Create sample files
    await fs.writeFile(
      path.join(tempDir, 'src', 'index.ts'),
      `export class Calculator {
  add(a: number, b: number): number {
    return a + b;
  }
}`
    );
    
    await fs.writeFile(
      path.join(tempDir, 'package.json'),
      JSON.stringify({
        name: 'test-project',
        version: '1.0.0',
      }, null, 2)
    );
    
    await fs.writeFile(
      path.join(tempDir, 'README.md'),
      `# Test Project\n\nThis is a test project.`
    );
  });
  
  afterEach(async () => {
    // Clean up temporary directory
    await fs.rm(tempDir, { recursive: true, force: true });
  });
  
  describe('FileSystemCrawler Real Files', () => {
    it('should crawl real files successfully', async () => {
      const crawler = new FileSystemCrawler({
        rootPath: tempDir,
        respectGitignore: false, // Disable gitignore for simpler test
        batchSize: 10,
      });
      
      const result = await crawler.crawl();
      
      expect(result.files.length).toBeGreaterThan(0);
      expect(result.totalFiles).toBe(result.files.length);
      expect(result.totalSize).toBeGreaterThan(0);
      expect(result.errors).toHaveLength(0);
      expect(result.duration).toBeGreaterThan(0);
      
      // Check that we found the expected files
      const filePaths = result.files.map(f => f.relativePath);
      expect(filePaths).toContain('src/index.ts');
      expect(filePaths).toContain('package.json');
      expect(filePaths).toContain('README.md');
      
      // Verify file information
      const indexFile = result.files.find(f => f.relativePath === 'src/index.ts');
      expect(indexFile).toBeDefined();
      expect(indexFile!.language).toBe('typescript');
      expect(indexFile!.isText).toBe(true);
      expect(indexFile!.size).toBeGreaterThan(0);
      
      const packageFile = result.files.find(f => f.relativePath === 'package.json');
      expect(packageFile).toBeDefined();
      expect(packageFile!.language).toBe('json');
      expect(packageFile!.isText).toBe(true);
      
      const readmeFile = result.files.find(f => f.relativePath === 'README.md');
      expect(readmeFile).toBeDefined();
      expect(readmeFile!.language).toBe('markdown');
      expect(readmeFile!.isText).toBe(true);
    });
    
    it('should get file info for specific files', async () => {
      const crawler = new FileSystemCrawler({
        rootPath: tempDir,
        respectGitignore: false,
      });
      
      const fileInfo = await crawler.getFileInfo('src/index.ts');
      
      expect(fileInfo).toBeDefined();
      expect(fileInfo!.relativePath).toBe('src/index.ts');
      expect(fileInfo!.language).toBe('typescript');
      expect(fileInfo!.isText).toBe(true);
      expect(fileInfo!.size).toBeGreaterThan(0);
    });
    
    it('should check path existence', async () => {
      const crawler = new FileSystemCrawler({
        rootPath: tempDir,
      });
      
      expect(await crawler.pathExists('src/index.ts')).toBe(true);
      expect(await crawler.pathExists('src/nonexistent.ts')).toBe(false);
    });
  });
  
  describe('LanguageDetector Real Files', () => {
    it('should detect languages for real files', async () => {
      const files = [
        'src/index.ts',
        'package.json',
        'README.md',
      ];
      
      for (const file of files) {
        const fullPath = path.join(tempDir, file);
        const languageInfo = LanguageDetector.detectLanguage(fullPath);
        const isText = LanguageDetector.isTextFile(fullPath);
        
        expect(languageInfo.language).toBeDefined();
        expect(languageInfo.confidence).toBeGreaterThan(0);
        expect(isText).toBe(true);
        
        // Verify specific languages
        if (file.endsWith('.ts')) {
          expect(languageInfo.language).toBe('typescript');
        } else if (file.endsWith('.json')) {
          expect(languageInfo.language).toBe('json');
        } else if (file.endsWith('.md')) {
          expect(languageInfo.language).toBe('markdown');
        }
      }
    });
  });
});