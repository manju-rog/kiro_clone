import * as path from 'path';
import * as mime from 'mime';
import { LanguageInfo } from './types.js';

// Language mappings based on file extensions
const EXTENSION_TO_LANGUAGE: Record<string, string> = {
  // JavaScript/TypeScript
  '.js': 'javascript',
  '.jsx': 'javascript',
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  
  // Python
  '.py': 'python',
  '.pyx': 'python',
  '.pyi': 'python',
  '.pyw': 'python',
  
  // Java/Kotlin/Scala
  '.java': 'java',
  '.kt': 'kotlin',
  '.kts': 'kotlin',
  '.scala': 'scala',
  '.sc': 'scala',
  
  // C/C++
  '.c': 'c',
  '.h': 'c',
  '.cpp': 'cpp',
  '.cxx': 'cpp',
  '.cc': 'cpp',
  '.hpp': 'cpp',
  '.hxx': 'cpp',
  
  // Go
  '.go': 'go',
  
  // Rust
  '.rs': 'rust',
  
  // C#
  '.cs': 'csharp',
  
  // PHP
  '.php': 'php',
  '.phtml': 'php',
  
  // Ruby
  '.rb': 'ruby',
  '.rbw': 'ruby',
  
  // Swift
  '.swift': 'swift',
  
  // Shell
  '.sh': 'shell',
  '.bash': 'shell',
  '.zsh': 'shell',
  '.fish': 'shell',
  
  // Web
  '.html': 'html',
  '.htm': 'html',
  '.css': 'css',
  '.scss': 'scss',
  '.sass': 'sass',
  '.less': 'less',
  
  // Config/Data
  '.json': 'json',
  '.yaml': 'yaml',
  '.yml': 'yaml',
  '.toml': 'toml',
  '.xml': 'xml',
  '.ini': 'ini',
  '.cfg': 'ini',
  '.conf': 'ini',
  
  // Markdown/Docs
  '.md': 'markdown',
  '.markdown': 'markdown',
  '.rst': 'restructuredtext',
  '.txt': 'text',
  
  // SQL
  '.sql': 'sql',
  
  // Docker
  '.dockerfile': 'dockerfile',
  'Dockerfile': 'dockerfile',
  
  // Makefile
  'Makefile': 'makefile',
  'makefile': 'makefile',
  '.mk': 'makefile',
};

// Common filename patterns
const FILENAME_PATTERNS: Array<{ pattern: RegExp; language: string }> = [
  { pattern: /^Dockerfile/, language: 'dockerfile' },
  { pattern: /^Makefile/, language: 'makefile' },
  { pattern: /^\.gitignore$/, language: 'gitignore' },
  { pattern: /^\.env/, language: 'dotenv' },
  { pattern: /^package\.json$/, language: 'json' },
  { pattern: /^tsconfig\.json$/, language: 'json' },
  { pattern: /^\.eslintrc/, language: 'json' },
  { pattern: /^\.prettierrc/, language: 'json' },
];

// Text file detection patterns
const TEXT_MIME_TYPES = [
  'text/',
  'application/json',
  'application/xml',
  'application/javascript',
  'application/typescript',
];

const BINARY_EXTENSIONS = new Set([
  '.exe', '.dll', '.so', '.dylib', '.a', '.lib',
  '.jpg', '.jpeg', '.png', '.gif', '.bmp', '.ico', '.svg',
  '.mp3', '.mp4', '.avi', '.mov', '.wav', '.flac',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.zip', '.tar', '.gz', '.bz2', '.7z', '.rar',
  '.bin', '.dat', '.db', '.sqlite', '.sqlite3',
]);

export class LanguageDetector {
  /**
   * Detect language information for a file
   */
  static detectLanguage(filePath: string): LanguageInfo {
    const basename = path.basename(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const mimeType = mime.getType(filePath) || undefined;
    
    // Check filename patterns first
    for (const { pattern, language } of FILENAME_PATTERNS) {
      if (pattern.test(basename)) {
        return {
          language,
          confidence: 0.9,
          extension: ext || undefined,
          mimeType,
        };
      }
    }
    
    // Check extension mapping
    const languageFromExt = EXTENSION_TO_LANGUAGE[ext];
    if (languageFromExt) {
      return {
        language: languageFromExt,
        confidence: 0.8,
        extension: ext,
        mimeType,
      };
    }
    
    // Special case for files without extension
    if (!ext) {
      // Check if it's a known filename
      const languageFromName = EXTENSION_TO_LANGUAGE[basename];
      if (languageFromName) {
        return {
          language: languageFromName,
          confidence: 0.7,
          mimeType,
        };
      }
      
      // Default to text for extensionless files
      return {
        language: 'text',
        confidence: 0.3,
        mimeType,
      };
    }
    
    // Default to unknown
    return {
      language: 'unknown',
      confidence: 0.1,
      extension: ext,
      mimeType,
    };
  }
  
  /**
   * Check if a file is likely to be a text file
   */
  static isTextFile(filePath: string): boolean {
    const ext = path.extname(filePath).toLowerCase();
    
    // Check if it's a known binary extension
    if (BINARY_EXTENSIONS.has(ext)) {
      return false;
    }
    
    // If we have a language mapping, assume it's text
    if (EXTENSION_TO_LANGUAGE[ext]) {
      return true;
    }
    
    // Check MIME type
    const mimeType = mime.getType(filePath);
    if (mimeType) {
      return TEXT_MIME_TYPES.some(prefix => mimeType.startsWith(prefix));
    }
    
    // Default to false for unknown extensions
    return false;
  }
  
  /**
   * Get supported languages
   */
  static getSupportedLanguages(): string[] {
    const languages = new Set(Object.values(EXTENSION_TO_LANGUAGE));
    FILENAME_PATTERNS.forEach(({ language }) => languages.add(language));
    return Array.from(languages).sort();
  }
  
  /**
   * Check if a language is supported for advanced parsing
   */
  static isLanguageSupported(language: string): boolean {
    const supportedForParsing = [
      'typescript', 'javascript', 'python', 'java', 'go', 'rust',
      'cpp', 'c', 'csharp', 'php', 'ruby', 'swift'
    ];
    return supportedForParsing.includes(language);
  }
}