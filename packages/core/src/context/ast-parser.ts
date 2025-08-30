import { readFile } from 'fs/promises';
import { 
  ASTParseResult, 
  Symbol, 
  Import, 
  Export, 
  SymbolType, 
  Range, 
  Position,
  ParseOptions,
  ParseOptionsSchema
} from './types.js';

export class ASTParser {
  private supportedLanguages = ['typescript', 'javascript', 'python', 'java', 'go', 'rust'];

  constructor() {
    // Initialize regex-based parsers for now
  }

  async parseFile(
    filePath: string, 
    language: string, 
    options: Partial<ParseOptions> = {}
  ): Promise<ASTParseResult> {
    const startTime = Date.now();
    const opts = ParseOptionsSchema.parse(options);
    
    try {
      if (!this.supportedLanguages.includes(language.toLowerCase())) {
        return {
          filePath,
          language,
          symbols: [],
          imports: [],
          exports: [],
          errors: [{ message: `Unsupported language: ${language}` }],
          parseTime: Date.now() - startTime,
        };
      }

      const content = await readFile(filePath, 'utf-8');
      const symbols: Symbol[] = [];
      const imports: Import[] = [];
      const exports: Export[] = [];
      const errors: Array<{ message: string; range?: Range }> = [];

      // Extract symbols based on language using regex-based parsing
      switch (language.toLowerCase()) {
        case 'typescript':
        case 'javascript':
          this.extractTypeScriptSymbols(content, symbols, imports, exports, opts);
          break;
        case 'python':
          this.extractPythonSymbols(content, symbols, imports, exports, opts);
          break;
        case 'java':
          this.extractJavaSymbols(content, symbols, imports, exports, opts);
          break;
        case 'go':
          this.extractGoSymbols(content, symbols, imports, exports, opts);
          break;
        case 'rust':
          this.extractRustSymbols(content, symbols, imports, exports, opts);
          break;
      }

      return {
        filePath,
        language,
        symbols,
        imports,
        exports,
        errors,
        parseTime: Date.now() - startTime,
      };
    } catch (error) {
      return {
        filePath,
        language,
        symbols: [],
        imports: [],
        exports: [],
        errors: [{ message: error instanceof Error ? error.message : 'Unknown parsing error' }],
        parseTime: Date.now() - startTime,
      };
    }
  }

  private extractTypeScriptSymbols(
    content: string,
    symbols: Symbol[],
    imports: Import[],
    exports: Export[],
    options: ParseOptions
  ): void {
    const lines = content.split('\n');
    
    // Extract classes first (higher priority)
    const classRegex = /(?:export\s+)?(?:abstract\s+)?class\s+(\w+)/g;
    this.extractWithRegex(content, classRegex, 'class', symbols);
    
    // Extract interfaces
    const interfaceRegex = /(?:export\s+)?interface\s+(\w+)/g;
    this.extractWithRegex(content, interfaceRegex, 'interface', symbols);
    
    // Extract types
    const typeRegex = /(?:export\s+)?type\s+(\w+)/g;
    this.extractWithRegex(content, typeRegex, 'type', symbols);
    
    // Extract functions (avoid matching class methods)
    const functionRegex = /(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*\(/g;
    const arrowFunctionRegex = /(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=\s*(?:\([^)]*\)\s*=>|async\s*\([^)]*\)\s*=>)/g;
    
    this.extractWithRegex(content, functionRegex, 'function', symbols);
    this.extractWithRegex(content, arrowFunctionRegex, 'function', symbols);
    
    // Extract variables/constants (but not functions)
    const varRegex = /(?:export\s+)?(?:const|let|var)\s+(\w+)(?!\s*=\s*(?:\([^)]*\)\s*=>|async\s*\([^)]*\)\s*=>|function))/g;
    this.extractWithRegex(content, varRegex, 'variable', symbols);
    
    // Extract imports
    const importRegex = /import\s+(?:{[^}]+}|\w+|\*\s+as\s+\w+)\s+from\s+['"]([^'"]+)['"]/g;
    this.extractImportsWithRegex(content, importRegex, imports);
    
    // Extract exports
    const exportRegex = /export\s+(?:{[^}]+}|(?:const|let|var|function|class|interface|type)\s+(\w+))/g;
    this.extractExportsWithRegex(content, exportRegex, exports);
  }

  private extractPythonSymbols(
    content: string,
    symbols: Symbol[],
    imports: Import[],
    exports: Export[],
    options: ParseOptions
  ): void {
    // Extract functions
    const functionRegex = /(?:async\s+)?def\s+(\w+)\s*\(/g;
    this.extractWithRegex(content, functionRegex, 'function', symbols);
    
    // Extract classes
    const classRegex = /class\s+(\w+)(?:\([^)]*\))?:/g;
    this.extractWithRegex(content, classRegex, 'class', symbols);
    
    // Extract imports
    const importRegex = /(?:from\s+[\w.]+\s+)?import\s+([\w\s,*]+)/g;
    this.extractImportsWithRegex(content, importRegex, imports);
  }

  private extractJavaSymbols(
    content: string,
    symbols: Symbol[],
    imports: Import[],
    exports: Export[],
    options: ParseOptions
  ): void {
    // Extract methods
    const methodRegex = /(?:public|private|protected)?\s*(?:static\s+)?(?:\w+\s+)*(\w+)\s*\([^)]*\)\s*{/g;
    this.extractWithRegex(content, methodRegex, 'method', symbols);
    
    // Extract classes
    const classRegex = /(?:public\s+)?(?:abstract\s+)?class\s+(\w+)/g;
    this.extractWithRegex(content, classRegex, 'class', symbols);
    
    // Extract interfaces
    const interfaceRegex = /(?:public\s+)?interface\s+(\w+)/g;
    this.extractWithRegex(content, interfaceRegex, 'interface', symbols);
    
    // Extract imports
    const importRegex = /import\s+(?:static\s+)?([\w.]+(?:\.\*)?);/g;
    this.extractImportsWithRegex(content, importRegex, imports);
  }

  private extractGoSymbols(
    content: string,
    symbols: Symbol[],
    imports: Import[],
    exports: Export[],
    options: ParseOptions
  ): void {
    // Extract functions
    const functionRegex = /func\s+(?:\([^)]*\)\s+)?(\w+)\s*\(/g;
    this.extractWithRegex(content, functionRegex, 'function', symbols);
    
    // Extract types
    const typeRegex = /type\s+(\w+)\s+(?:struct|interface)/g;
    this.extractWithRegex(content, typeRegex, 'type', symbols);
    
    // Extract imports
    const importRegex = /import\s+(?:\(\s*)?(?:"([^"]+)"|`([^`]+)`)/g;
    this.extractImportsWithRegex(content, importRegex, imports);
  }

  private extractRustSymbols(
    content: string,
    symbols: Symbol[],
    imports: Import[],
    exports: Export[],
    options: ParseOptions
  ): void {
    // Extract functions
    const functionRegex = /(?:pub\s+)?(?:async\s+)?fn\s+(\w+)\s*\(/g;
    this.extractWithRegex(content, functionRegex, 'function', symbols);
    
    // Extract structs
    const structRegex = /(?:pub\s+)?struct\s+(\w+)/g;
    this.extractWithRegex(content, structRegex, 'struct', symbols);
    
    // Extract enums
    const enumRegex = /(?:pub\s+)?enum\s+(\w+)/g;
    this.extractWithRegex(content, enumRegex, 'enum', symbols);
    
    // Extract traits
    const traitRegex = /(?:pub\s+)?trait\s+(\w+)/g;
    this.extractWithRegex(content, traitRegex, 'trait', symbols);
    
    // Extract impl blocks
    const implRegex = /impl(?:\s*<[^>]*>)?\s+(?:\w+\s+for\s+)?(\w+)/g;
    this.extractWithRegex(content, implRegex, 'impl', symbols);
    
    // Extract use statements
    const useRegex = /use\s+([\w::{},\s*]+);/g;
    this.extractImportsWithRegex(content, useRegex, imports);
  }

  // Helper methods for regex-based extraction
  private extractWithRegex(
    content: string,
    regex: RegExp,
    symbolType: SymbolType,
    symbols: Symbol[]
  ): void {
    const lines = content.split('\n');
    let match;
    
    while ((match = regex.exec(content)) !== null) {
      const name = match[1];
      if (name && name.trim()) {
        const position = this.getPositionFromIndex(content, match.index);
        symbols.push({
          name: name.trim(),
          type: symbolType,
          range: {
            start: position,
            end: { line: position.line, column: position.column + match[0].length },
          },
          children: [],
          references: [],
          dependencies: [],
        });
      }
    }
  }

  private extractImportsWithRegex(
    content: string,
    regex: RegExp,
    imports: Import[]
  ): void {
    let match;
    
    while ((match = regex.exec(content)) !== null) {
      const source = match[1];
      if (source && source.trim()) {
        const position = this.getPositionFromIndex(content, match.index);
        imports.push({
          source: source.trim(),
          specifiers: [],
          range: {
            start: position,
            end: { line: position.line, column: position.column + match[0].length },
          },
          isTypeOnly: false,
        });
      }
    }
  }

  private extractExportsWithRegex(
    content: string,
    regex: RegExp,
    exports: Export[]
  ): void {
    let match;
    
    while ((match = regex.exec(content)) !== null) {
      const name = match[1];
      if (name && name.trim()) {
        const position = this.getPositionFromIndex(content, match.index);
        exports.push({
          name: name.trim(),
          range: {
            start: position,
            end: { line: position.line, column: position.column + match[0].length },
          },
          isDefault: false,
          isTypeOnly: false,
        });
      }
    }
  }

  private getPositionFromIndex(content: string, index: number): Position {
    const beforeIndex = content.substring(0, index);
    const lines = beforeIndex.split('\n');
    const lastLine = lines[lines.length - 1];
    return {
      line: lines.length - 1,
      column: lastLine ? lastLine.length : 0,
    };
  }

  getSupportedLanguages(): string[] {
    return [...this.supportedLanguages];
  }
}