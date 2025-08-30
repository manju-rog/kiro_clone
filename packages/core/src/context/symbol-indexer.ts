import { ASTParser } from './ast-parser.js';
import { LanguageDetector } from './language-detector.js';
import {
  SymbolIndex,
  ASTParseResult,
  Symbol,
  SymbolType,
  ParseOptions,
} from './types.js';

export class SymbolIndexer {
  private astParser: ASTParser;
  private index: SymbolIndex;

  constructor() {
    this.astParser = new ASTParser();
    this.index = {
      symbols: {},
      symbolsByFile: {},
      symbolsByType: {},
      dependencies: {},
      references: {},
      lastUpdated: new Date(),
    };
  }

  async indexFile(filePath: string, options: Partial<ParseOptions> = {}): Promise<ASTParseResult> {
    const languageInfo = LanguageDetector.detectLanguage(filePath);
    const parseResult = await this.astParser.parseFile(filePath, languageInfo.language, options);
    
    this.updateIndex(parseResult);
    return parseResult;
  }

  async indexFiles(filePaths: string[], options: Partial<ParseOptions> = {}): Promise<ASTParseResult[]> {
    const results: ASTParseResult[] = [];
    
    for (const filePath of filePaths) {
      try {
        const result = await this.indexFile(filePath, options);
        results.push(result);
      } catch (error) {
        results.push({
          filePath,
          language: 'unknown',
          symbols: [],
          imports: [],
          exports: [],
          errors: [{ message: error instanceof Error ? error.message : 'Unknown error' }],
          parseTime: 0,
        });
      }
    }

    this.buildCrossReferences();
    return results;
  }

  private updateIndex(parseResult: ASTParseResult): void {
    const { filePath, symbols, imports, exports } = parseResult;

    // Clear existing symbols for this file
    if (this.index.symbolsByFile[filePath]) {
      for (const symbolId of this.index.symbolsByFile[filePath]) {
        delete this.index.symbols[symbolId];
        
        // Remove from type index
        for (const typeSymbols of Object.values(this.index.symbolsByType)) {
          const index = typeSymbols.indexOf(symbolId);
          if (index > -1) {
            typeSymbols.splice(index, 1);
          }
        }
      }
    }

    // Add new symbols
    const fileSymbolIds: string[] = [];
    
    for (const symbol of symbols) {
      const symbolId = this.createSymbolId(filePath, symbol);
      
      this.index.symbols[symbolId] = {
        ...symbol,
        dependencies: this.extractDependencies(symbol, imports, exports),
      };
      
      fileSymbolIds.push(symbolId);
      
      // Update type index
      if (!this.index.symbolsByType[symbol.type]) {
        this.index.symbolsByType[symbol.type] = [];
      }
      this.index.symbolsByType[symbol.type]!.push(symbolId);
    }

    this.index.symbolsByFile[filePath] = fileSymbolIds;
    this.index.lastUpdated = new Date();
  }

  private buildCrossReferences(): void {
    // Build references between symbols
    for (const [symbolId, symbol] of Object.entries(this.index.symbols)) {
      this.index.references[symbolId] = this.findSymbolReferences(symbol);
      this.index.dependencies[symbolId] = symbol.dependencies;
    }
  }

  private findSymbolReferences(symbol: Symbol): string[] {
    const references: string[] = [];
    
    // Find symbols that reference this symbol
    for (const [otherId, otherSymbol] of Object.entries(this.index.symbols)) {
      if (otherId === this.createSymbolId('', symbol)) continue;
      
      // Check if other symbol depends on this symbol
      if (otherSymbol.dependencies.includes(symbol.name)) {
        references.push(otherId);
      }
    }
    
    return references;
  }

  private extractDependencies(symbol: Symbol, imports: any[], exports: any[]): string[] {
    const dependencies: string[] = [];
    
    // Extract dependencies from imports that might be used by this symbol
    for (const imp of imports) {
      for (const specifier of imp.specifiers) {
        // Simple heuristic: if symbol name contains import name, it's a dependency
        if (symbol.name.includes(specifier.name) || symbol.detail?.includes(specifier.name)) {
          dependencies.push(specifier.name);
        }
      }
    }
    
    return dependencies;
  }

  private createSymbolId(filePath: string, symbol: Symbol): string {
    return `${filePath}:${symbol.name}:${symbol.type}:${symbol.range.start.line}`;
  }

  // Query methods
  findSymbolsByName(name: string): Symbol[] {
    return Object.values(this.index.symbols).filter(symbol => 
      symbol.name === name || symbol.name.includes(name)
    );
  }

  findSymbolsByType(type: SymbolType): Symbol[] {
    const symbolIds = this.index.symbolsByType[type] || [];
    return symbolIds.map(id => this.index.symbols[id]).filter((s): s is Symbol => Boolean(s));
  }

  findSymbolsInFile(filePath: string): Symbol[] {
    const symbolIds = this.index.symbolsByFile[filePath] || [];
    return symbolIds.map(id => this.index.symbols[id]).filter((s): s is Symbol => Boolean(s));
  }

  findDependencies(symbolId: string): Symbol[] {
    const dependencies = this.index.dependencies[symbolId] || [];
    return dependencies
      .map(dep => this.findSymbolsByName(dep))
      .flat();
  }

  findReferences(symbolId: string): Symbol[] {
    const references = this.index.references[symbolId] || [];
    return references.map(id => this.index.symbols[id]).filter((s): s is Symbol => Boolean(s));
  }

  getSymbolHierarchy(symbolId: string): Symbol[] {
    const symbol = this.index.symbols[symbolId];
    if (!symbol) return [];

    const hierarchy: Symbol[] = [symbol];
    
    // Add parent symbols
    let current = symbol;
    while (current.parent) {
      const parent = this.findSymbolsByName(current.parent)[0];
      if (parent) {
        hierarchy.unshift(parent);
        current = parent;
      } else {
        break;
      }
    }

    return hierarchy;
  }

  removeFile(filePath: string): void {
    const symbolIds = this.index.symbolsByFile[filePath] || [];
    
    // Remove symbols
    for (const symbolId of symbolIds) {
      delete this.index.symbols[symbolId];
      delete this.index.dependencies[symbolId];
      delete this.index.references[symbolId];
      
      // Remove from type index
      for (const typeSymbols of Object.values(this.index.symbolsByType)) {
        const index = typeSymbols.indexOf(symbolId);
        if (index > -1) {
          typeSymbols.splice(index, 1);
        }
      }
    }
    
    delete this.index.symbolsByFile[filePath];
    this.index.lastUpdated = new Date();
  }

  getIndex(): SymbolIndex {
    return { ...this.index };
  }

  getStats() {
    return {
      totalSymbols: Object.keys(this.index.symbols).length,
      totalFiles: Object.keys(this.index.symbolsByFile).length,
      symbolsByType: Object.fromEntries(
        Object.entries(this.index.symbolsByType).map(([type, symbols]) => [type, symbols.length])
      ),
      lastUpdated: this.index.lastUpdated,
    };
  }

  clear(): void {
    this.index = {
      symbols: {},
      symbolsByFile: {},
      symbolsByType: {},
      dependencies: {},
      references: {},
      lastUpdated: new Date(),
    };
  }
}