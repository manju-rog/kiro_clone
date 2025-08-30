import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import { FileSystemCrawler } from './crawler.js';
import { createFileSystemWatcher } from './watcher.js';
import { LanguageDetector } from './language-detector.js';

describe('Context Engine Integration', () => {
  let tempDir: string;
  
  beforeEach(async () => {
    // Create a temporary directory for testing
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'forge-context-test-'));
    
    // Create a sample project structure
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });
    await fs.mkdir(path.join(tempDir, 'tests'), { recursive: true });
    await fs.mkdir(path.join(tempDir, 'node_modules'), { recursive: true });
    await fs.mkdir(path.join(tempDir, '.git'), { recursive: true });
    
    // Create sample files
    await fs.writeFile(
      path.join(tempDir, 'src', 'index.ts'),
      `export class Calculator {
  add(a: number, b: number): number {
    return a + b;
  }
  
  subtract(a: number, b: number): number {
    return a - b;
  }
}`
    );
    
    await fs.writeFile(
      path.join(tempDir, 'src', 'utils.js'),
      `function formatNumber(num) {
  return num.toLocaleString();
}

module.exports = { formatNumber };`
    );
    
    await fs.writeFile(
      path.join(tempDir, 'tests', 'calculator.test.ts'),
      `import { Calculator } from '../src/index';

describe('Calculator', () => {
  it('should add numbers correctly', () => {
    const calc = new Calculator();
    expect(calc.add(2, 3)).toBe(5);
  });
});`
    );
    
    await fs.writeFile(
      path.join(tempDir, 'package.json'),
      JSON.stringify({
        name: 'test-project',
        version: '1.0.0',
        dependencies: {
          'lodash': '^4.17.21'
        }
      }, null, 2)
    );
    
    await fs.writeFile(
      path.join(tempDir, 'README.md'),
      `# Test Project

This is a test project for the context engine.

## Features

- Calculator functionality
- TypeScript support
- Jest testing
`
    );
    
    await fs.writeFile(
      path.join(tempDir, '.gitignore'),
      `node_modules/
dist/
*.log
.env
`
    );
    
    // Create some files that should be ignored
    await fs.mkdir(path.join(tempDir, 'node_modules', 'lodash'), { recursive: true });
    await fs.writeFile(
      path.join(tempDir, 'node_modules', 'lodash', 'index.js'),
      'module.exports = {};'
    );
    
    await fs.writeFile(
      path.join(tempDir, '.git', 'config'),
      '[core]\n\trepositoryformatversion = 0'
    );
    
    await fs.writeFile(
      path.join(tempDir, 'debug.log'),
      'Debug log content'
    );
  });
  
  afterEach(async () => {
    // Clean up temporary directory
    await fs.rm(tempDir, { recursive: true, force: true });
  });
  
  describe('FileSystemCrawler Integration', () => {
    it('should crawl a real project structure', async () => {
      const crawler = new FileSystemCrawler({
        rootPath: tempDir,
        respectGitignore: true,
        batchSize: 10,
      });
      
      const result = await crawler.crawl();
      
      // Should find the main source files but ignore node_modules, .git, and .log files
      expect(result.files.length).toBeGreaterThan(0);
      expect(result.totalFiles).toBe(result.files.length);
      expect(result.totalSize).toBeGreaterThan(0);
      expect(result.errors).toHaveLength(0);
      expect(result.duration).toBeGreaterThan(0);
      
      // Check that we found the expected files
      const filePaths = result.files.map(f => f.relativePath);
      expect(filePaths).toContain('src/index.ts');
      expect(filePaths).toContain('src/utils.js');
      expect(filePaths).toContain('tests/calculator.test.ts');
      expect(filePaths).toContain('package.json');
      expect(filePaths).toContain('README.md');
      expect(filePaths).toContain('.gitignore');
      
      // Check that ignored files are not included
      expect(filePaths).not.toContain('node_modules/lodash/index.js');
      expect(filePaths).not.toContain('.git/config');
      expect(filePaths).not.toContain('debug.log');
      
      // Verify file information
      const indexFile = result.files.find(f => f.relativePath === 'src/index.ts');
      expect(indexFile).toBeDefined();
      expect(indexFile!.language).toBe('typescript');
      expect(indexFile!.isText).toBe(true);
      expect(indexFile!.size).toBeGreaterThan(0);
      expect(indexFile!.encoding).toBe('utf-8');
      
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
  
  describe('FileSystemWatcher Integration', () => {
    it('should watch for file changes', async () => {
      const watcher = createFileSystemWatcher({
        rootPath: tempDir,
        debounceMs: 50,
      });
      
      await watcher.start();
      
      const events: any[] = [];
      watcher.on('change', (event) => {
        events.push(event);
      });
      
      // Create a new file
      await fs.writeFile(
        path.join(tempDir, 'src', 'new-file.ts'),
        'export const newFunction = () => "hello";'
      );
      
      // Wait for the event to be processed
      await new Promise(resolve => setTimeout(resolve, 100));
      
      expect(events.length).toBeGreaterThan(0);
      const addEvent = events.find(e => e.type === 'add' && e.relativePath === 'src/new-file.ts');
      expect(addEvent).toBeDefined();
      
      // Modify the file
      await fs.writeFile(
        path.join(tempDir, 'src', 'new-file.ts'),
        'export const newFunction = () => "hello world";'
      );
      
      // Wait for the event to be processed
      await new Promise(resolve => setTimeout(resolve, 100));
      
      const changeEvent = events.find(e => e.type === 'change' && e.relativePath === 'src/new-file.ts');
      expect(changeEvent).toBeDefined();
      
      // Delete the file
      await fs.unlink(path.join(tempDir, 'src', 'new-file.ts'));
      
      // Wait for the event to be processed
      await new Promise(resolve => setTimeout(resolve, 100));
      
      const unlinkEvent = events.find(e => e.type === 'unlink' && e.relativePath === 'src/new-file.ts');
      expect(unlinkEvent).toBeDefined();
      
      await watcher.stop();
    });
  });
  
  describe('LanguageDetector Integration', () => {
    it('should detect languages for real files', async () => {
      const files = [
        'src/index.ts',
        'src/utils.js',
        'tests/calculator.test.ts',
        'package.json',
        'README.md',
        '.gitignore',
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
        } else if (file.endsWith('.js')) {
          expect(languageInfo.language).toBe('javascript');
        } else if (file.endsWith('.json')) {
          expect(languageInfo.language).toBe('json');
        } else if (file.endsWith('.md')) {
          expect(languageInfo.language).toBe('markdown');
        } else if (file === '.gitignore') {
          expect(languageInfo.language).toBe('gitignore');
        }
      }
    });
  });
  
  describe('End-to-End Workflow', () => {
    it('should crawl and then watch for changes', async () => {
      // First, crawl the existing files
      const crawler = new FileSystemCrawler({
        rootPath: tempDir,
        respectGitignore: true,
      });
      
      const initialCrawl = await crawler.crawl();
      expect(initialCrawl.files.length).toBeGreaterThan(0);
      
      // Then start watching
      const watcher = createFileSystemWatcher({
        rootPath: tempDir,
        respectGitignore: true,
        debounceMs: 50,
      });
      
      await watcher.start();
      
      const watchEvents: any[] = [];
      watcher.on('change', (event) => {
        watchEvents.push(event);
      });
      
      // Add a new file that should be detected
      await fs.writeFile(
        path.join(tempDir, 'src', 'components.tsx'),
        `import React from 'react';

export const Button: React.FC<{ label: string }> = ({ label }) => {
  return <button>{label}</button>;
};`
      );
      
      // Wait for the watch event
      await new Promise(resolve => setTimeout(resolve, 100));
      
      // Verify the watch event
      expect(watchEvents.length).toBeGreaterThan(0);
      const addEvent = watchEvents.find(e => 
        e.type === 'add' && e.relativePath === 'src/components.tsx'
      );
      expect(addEvent).toBeDefined();
      
      // Verify we can get info about the new file
      const newFileInfo = await crawler.getFileInfo('src/components.tsx');
      expect(newFileInfo).toBeDefined();
      expect(newFileInfo!.language).toBe('typescript'); // .tsx is detected as typescript
      expect(newFileInfo!.isText).toBe(true);
      
      await watcher.stop();
    });
  });
});