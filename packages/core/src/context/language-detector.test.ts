import { describe, it, expect } from 'vitest';
import { LanguageDetector } from './language-detector.js';

describe('LanguageDetector', () => {
  describe('detectLanguage', () => {
    it('should detect TypeScript files', () => {
      const result = LanguageDetector.detectLanguage('/path/to/file.ts');
      expect(result).toMatchObject({
        language: 'typescript',
        confidence: 0.8,
        extension: '.ts',
      });
    });
    
    it('should detect JavaScript files', () => {
      const result = LanguageDetector.detectLanguage('/path/to/file.js');
      expect(result).toMatchObject({
        language: 'javascript',
        confidence: 0.8,
        extension: '.js',
      });
    });
    
    it('should detect Python files', () => {
      const result = LanguageDetector.detectLanguage('/path/to/script.py');
      expect(result).toMatchObject({
        language: 'python',
        confidence: 0.8,
        extension: '.py',
      });
    });
    
    it('should detect Java files', () => {
      const result = LanguageDetector.detectLanguage('/path/to/Main.java');
      expect(result).toMatchObject({
        language: 'java',
        confidence: 0.8,
        extension: '.java',
      });
    });
    
    it('should detect Go files', () => {
      const result = LanguageDetector.detectLanguage('/path/to/main.go');
      expect(result).toMatchObject({
        language: 'go',
        confidence: 0.8,
        extension: '.go',
      });
    });
    
    it('should detect Rust files', () => {
      const result = LanguageDetector.detectLanguage('/path/to/main.rs');
      expect(result).toMatchObject({
        language: 'rust',
        confidence: 0.8,
        extension: '.rs',
      });
    });
    
    it('should detect C/C++ files', () => {
      expect(LanguageDetector.detectLanguage('/path/to/main.c')).toMatchObject({
        language: 'c',
        confidence: 0.8,
        extension: '.c',
      });
      
      expect(LanguageDetector.detectLanguage('/path/to/main.cpp')).toMatchObject({
        language: 'cpp',
        confidence: 0.8,
        extension: '.cpp',
      });
      
      expect(LanguageDetector.detectLanguage('/path/to/header.h')).toMatchObject({
        language: 'c',
        confidence: 0.8,
        extension: '.h',
      });
      
      expect(LanguageDetector.detectLanguage('/path/to/header.hpp')).toMatchObject({
        language: 'cpp',
        confidence: 0.8,
        extension: '.hpp',
      });
    });
    
    it('should detect web technologies', () => {
      expect(LanguageDetector.detectLanguage('/path/to/index.html')).toMatchObject({
        language: 'html',
        confidence: 0.8,
        extension: '.html',
      });
      
      expect(LanguageDetector.detectLanguage('/path/to/styles.css')).toMatchObject({
        language: 'css',
        confidence: 0.8,
        extension: '.css',
      });
      
      expect(LanguageDetector.detectLanguage('/path/to/styles.scss')).toMatchObject({
        language: 'scss',
        confidence: 0.8,
        extension: '.scss',
      });
    });
    
    it('should detect config and data files', () => {
      expect(LanguageDetector.detectLanguage('/path/to/config.json')).toMatchObject({
        language: 'json',
        confidence: 0.8,
        extension: '.json',
      });
      
      expect(LanguageDetector.detectLanguage('/path/to/config.yaml')).toMatchObject({
        language: 'yaml',
        confidence: 0.8,
        extension: '.yaml',
      });
      
      expect(LanguageDetector.detectLanguage('/path/to/config.toml')).toMatchObject({
        language: 'toml',
        confidence: 0.8,
        extension: '.toml',
      });
      
      expect(LanguageDetector.detectLanguage('/path/to/data.xml')).toMatchObject({
        language: 'xml',
        confidence: 0.8,
        extension: '.xml',
      });
    });
    
    it('should detect markdown files', () => {
      expect(LanguageDetector.detectLanguage('/path/to/README.md')).toMatchObject({
        language: 'markdown',
        confidence: 0.8,
        extension: '.md',
      });
      
      expect(LanguageDetector.detectLanguage('/path/to/doc.markdown')).toMatchObject({
        language: 'markdown',
        confidence: 0.8,
        extension: '.markdown',
      });
    });
    
    it('should detect special filenames', () => {
      expect(LanguageDetector.detectLanguage('/path/to/Dockerfile')).toMatchObject({
        language: 'dockerfile',
        confidence: 0.9,
      });
      
      expect(LanguageDetector.detectLanguage('/path/to/Makefile')).toMatchObject({
        language: 'makefile',
        confidence: 0.9,
      });
      
      expect(LanguageDetector.detectLanguage('/path/to/.gitignore')).toMatchObject({
        language: 'gitignore',
        confidence: 0.9,
      });
      
      expect(LanguageDetector.detectLanguage('/path/to/package.json')).toMatchObject({
        language: 'json',
        confidence: 0.9,
      });
    });
    
    it('should handle files without extensions', () => {
      const result = LanguageDetector.detectLanguage('/path/to/script');
      expect(result).toMatchObject({
        language: 'text',
        confidence: 0.3,
      });
    });
    
    it('should handle unknown extensions', () => {
      const result = LanguageDetector.detectLanguage('/path/to/file.unknown');
      expect(result).toMatchObject({
        language: 'unknown',
        confidence: 0.1,
        extension: '.unknown',
      });
    });
    
    it('should include MIME type when available', () => {
      const result = LanguageDetector.detectLanguage('/path/to/file.js');
      expect(result.mimeType).toBeDefined();
    });
  });
  
  describe('isTextFile', () => {
    it('should identify text files correctly', () => {
      expect(LanguageDetector.isTextFile('/path/to/file.js')).toBe(true);
      expect(LanguageDetector.isTextFile('/path/to/file.ts')).toBe(true);
      expect(LanguageDetector.isTextFile('/path/to/file.py')).toBe(true);
      expect(LanguageDetector.isTextFile('/path/to/file.java')).toBe(true);
      expect(LanguageDetector.isTextFile('/path/to/file.go')).toBe(true);
      expect(LanguageDetector.isTextFile('/path/to/file.rs')).toBe(true);
      expect(LanguageDetector.isTextFile('/path/to/file.c')).toBe(true);
      expect(LanguageDetector.isTextFile('/path/to/file.cpp')).toBe(true);
      expect(LanguageDetector.isTextFile('/path/to/file.html')).toBe(true);
      expect(LanguageDetector.isTextFile('/path/to/file.css')).toBe(true);
      expect(LanguageDetector.isTextFile('/path/to/file.json')).toBe(true);
      expect(LanguageDetector.isTextFile('/path/to/file.yaml')).toBe(true);
      expect(LanguageDetector.isTextFile('/path/to/file.md')).toBe(true);
      expect(LanguageDetector.isTextFile('/path/to/file.txt')).toBe(true);
    });
    
    it('should identify binary files correctly', () => {
      expect(LanguageDetector.isTextFile('/path/to/image.jpg')).toBe(false);
      expect(LanguageDetector.isTextFile('/path/to/image.png')).toBe(false);
      expect(LanguageDetector.isTextFile('/path/to/video.mp4')).toBe(false);
      expect(LanguageDetector.isTextFile('/path/to/audio.mp3')).toBe(false);
      expect(LanguageDetector.isTextFile('/path/to/document.pdf')).toBe(false);
      expect(LanguageDetector.isTextFile('/path/to/archive.zip')).toBe(false);
      expect(LanguageDetector.isTextFile('/path/to/executable.exe')).toBe(false);
      expect(LanguageDetector.isTextFile('/path/to/library.dll')).toBe(false);
      expect(LanguageDetector.isTextFile('/path/to/database.sqlite')).toBe(false);
    });
    
    it('should handle unknown extensions based on MIME type', () => {
      // This would depend on the mime library's behavior
      // For unknown extensions, it should return false if no MIME type is found
      expect(LanguageDetector.isTextFile('/path/to/file.unknownext')).toBe(false);
    });
  });
  
  describe('getSupportedLanguages', () => {
    it('should return a sorted list of supported languages', () => {
      const languages = LanguageDetector.getSupportedLanguages();
      
      expect(languages).toBeInstanceOf(Array);
      expect(languages.length).toBeGreaterThan(0);
      expect(languages).toContain('typescript');
      expect(languages).toContain('javascript');
      expect(languages).toContain('python');
      expect(languages).toContain('java');
      expect(languages).toContain('go');
      expect(languages).toContain('rust');
      
      // Check that it's sorted
      const sortedLanguages = [...languages].sort();
      expect(languages).toEqual(sortedLanguages);
    });
  });
  
  describe('isLanguageSupported', () => {
    it('should return true for languages with advanced parsing support', () => {
      expect(LanguageDetector.isLanguageSupported('typescript')).toBe(true);
      expect(LanguageDetector.isLanguageSupported('javascript')).toBe(true);
      expect(LanguageDetector.isLanguageSupported('python')).toBe(true);
      expect(LanguageDetector.isLanguageSupported('java')).toBe(true);
      expect(LanguageDetector.isLanguageSupported('go')).toBe(true);
      expect(LanguageDetector.isLanguageSupported('rust')).toBe(true);
      expect(LanguageDetector.isLanguageSupported('cpp')).toBe(true);
      expect(LanguageDetector.isLanguageSupported('c')).toBe(true);
      expect(LanguageDetector.isLanguageSupported('csharp')).toBe(true);
      expect(LanguageDetector.isLanguageSupported('php')).toBe(true);
      expect(LanguageDetector.isLanguageSupported('ruby')).toBe(true);
      expect(LanguageDetector.isLanguageSupported('swift')).toBe(true);
    });
    
    it('should return false for languages without advanced parsing support', () => {
      expect(LanguageDetector.isLanguageSupported('html')).toBe(false);
      expect(LanguageDetector.isLanguageSupported('css')).toBe(false);
      expect(LanguageDetector.isLanguageSupported('json')).toBe(false);
      expect(LanguageDetector.isLanguageSupported('yaml')).toBe(false);
      expect(LanguageDetector.isLanguageSupported('markdown')).toBe(false);
      expect(LanguageDetector.isLanguageSupported('text')).toBe(false);
      expect(LanguageDetector.isLanguageSupported('unknown')).toBe(false);
    });
  });
});