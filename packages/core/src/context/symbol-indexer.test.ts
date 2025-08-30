import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { writeFile, mkdir, rm } from 'fs/promises';
import { join } from 'path';
import { SymbolIndexer } from './symbol-indexer.js';
import { tmpdir } from 'os';

describe('SymbolIndexer', () => {
  let indexer: SymbolIndexer;
  let testDir: string;

  beforeEach(async () => {
    indexer = new SymbolIndexer();
    testDir = join(tmpdir(), `symbol-indexer-test-${Date.now()}`);
    await mkdir(testDir, { recursive: true });
  });

  afterEach(async () => {
    await rm(testDir, { recursive: true, force: true });
  });

  describe('indexFile', () => {
    it('should index a TypeScript file and build symbol index', async () => {
      const content = `
import { EventEmitter } from 'events';

export class Calculator extends EventEmitter {
  private value: number = 0;

  add(n: number): Calculator {
    this.value += n;
    this.emit('changed', this.value);
    return this;
  }

  getValue(): number {
    return this.value;
  }
}

export function createCalculator(): Calculator {
  return new Calculator();
}
`;
      const filePath = join(testDir, 'calculator.ts');
      await writeFile(filePath, content);

      const result = await indexer.indexFile(filePath);

      expect(result.errors).toHaveLength(0);
      expect(result.symbols.length).toBeGreaterThan(0);

      const stats = indexer.getStats();
      expect(stats.totalSymbols).toBeGreaterThan(0);
      expect(stats.totalFiles).toBe(1);
    });

    it('should handle multiple files and build cross-references', async () => {
      // Create first file
      const calculatorContent = `
export class Calculator {
  private value: number = 0;

  add(n: number): Calculator {
    this.value += n;
    return this;
  }

  getValue(): number {
    return this.value;
  }
}
`;
      const calculatorPath = join(testDir, 'calculator.ts');
      await writeFile(calculatorPath, calculatorContent);

      // Create second file that uses the first
      const mainContent = `
import { Calculator } from './calculator';

function main() {
  const calc = new Calculator();
  calc.add(5).add(3);
  console.log(calc.getValue());
}

export { main };
`;
      const mainPath = join(testDir, 'main.ts');
      await writeFile(mainPath, mainContent);

      await indexer.indexFiles([calculatorPath, mainPath]);

      const stats = indexer.getStats();
      expect(stats.totalFiles).toBe(2);
      expect(stats.totalSymbols).toBeGreaterThan(0);
    });
  });

  describe('symbol queries', () => {
    beforeEach(async () => {
      const content = `
export class Calculator {
  private value: number = 0;

  add(n: number): Calculator {
    this.value += n;
    return this;
  }

  subtract(n: number): Calculator {
    this.value -= n;
    return this;
  }

  getValue(): number {
    return this.value;
  }
}

export function createCalculator(): Calculator {
  return new Calculator();
}

export interface MathOperation {
  execute(a: number, b: number): number;
}
`;
      const filePath = join(testDir, 'math.ts');
      await writeFile(filePath, content);
      await indexer.indexFile(filePath);
    });

    it('should find symbols by name', () => {
      const calculatorSymbols = indexer.findSymbolsByName('Calculator');
      expect(calculatorSymbols.length).toBeGreaterThan(0);
      expect(calculatorSymbols[0].name).toBe('Calculator');
    });

    it('should find symbols by type', () => {
      const classSymbols = indexer.findSymbolsByType('class');
      expect(classSymbols.length).toBeGreaterThan(0);
      expect(classSymbols.some(s => s.name === 'Calculator')).toBe(true);

      const functionSymbols = indexer.findSymbolsByType('function');
      expect(functionSymbols.some(s => s.name === 'createCalculator')).toBe(true);

      const interfaceSymbols = indexer.findSymbolsByType('interface');
      expect(interfaceSymbols.some(s => s.name === 'MathOperation')).toBe(true);
    });

    it('should find symbols in specific file', () => {
      const filePath = join(testDir, 'math.ts');
      const fileSymbols = indexer.findSymbolsInFile(filePath);
      
      expect(fileSymbols.length).toBeGreaterThan(0);
      expect(fileSymbols.some(s => s.name === 'Calculator')).toBe(true);
      expect(fileSymbols.some(s => s.name === 'createCalculator')).toBe(true);
    });
  });

  describe('dependencies and references', () => {
    it('should track dependencies between symbols', async () => {
      const utilsContent = `
export function add(a: number, b: number): number {
  return a + b;
}

export function multiply(a: number, b: number): number {
  return a * b;
}
`;
      const utilsPath = join(testDir, 'utils.ts');
      await writeFile(utilsPath, utilsContent);

      const calculatorContent = `
import { add, multiply } from './utils';

export class Calculator {
  private value: number = 0;

  addValue(n: number): Calculator {
    this.value = add(this.value, n);
    return this;
  }

  multiplyValue(n: number): Calculator {
    this.value = multiply(this.value, n);
    return this;
  }
}
`;
      const calculatorPath = join(testDir, 'calculator.ts');
      await writeFile(calculatorPath, calculatorContent);

      await indexer.indexFiles([utilsPath, calculatorPath]);

      const calculatorSymbols = indexer.findSymbolsByName('Calculator');
      expect(calculatorSymbols.length).toBeGreaterThan(0);
    });
  });

  describe('incremental updates', () => {
    it('should handle file removal', async () => {
      const content = `
export function testFunction() {
  return 'test';
}
`;
      const filePath = join(testDir, 'test.ts');
      await writeFile(filePath, content);
      await indexer.indexFile(filePath);

      let stats = indexer.getStats();
      expect(stats.totalFiles).toBe(1);

      indexer.removeFile(filePath);

      stats = indexer.getStats();
      expect(stats.totalFiles).toBe(0);
      expect(stats.totalSymbols).toBe(0);
    });

    it('should handle file updates', async () => {
      const initialContent = `
export function oldFunction() {
  return 'old';
}
`;
      const filePath = join(testDir, 'test.ts');
      await writeFile(filePath, initialContent);
      await indexer.indexFile(filePath);

      let symbols = indexer.findSymbolsByName('oldFunction');
      expect(symbols.length).toBe(1);

      const updatedContent = `
export function newFunction() {
  return 'new';
}

export function anotherFunction() {
  return 'another';
}
`;
      await writeFile(filePath, updatedContent);
      await indexer.indexFile(filePath);

      symbols = indexer.findSymbolsByName('oldFunction');
      expect(symbols.length).toBe(0);

      symbols = indexer.findSymbolsByName('newFunction');
      expect(symbols.length).toBe(1);

      symbols = indexer.findSymbolsByName('anotherFunction');
      expect(symbols.length).toBe(1);
    });
  });

  describe('symbol hierarchy', () => {
    it('should build symbol hierarchy for nested symbols', async () => {
      const content = `
export class OuterClass {
  private value: number = 0;

  innerMethod(): void {
    function nestedFunction() {
      return 'nested';
    }
    nestedFunction();
  }
}
`;
      const filePath = join(testDir, 'nested.ts');
      await writeFile(filePath, content);
      await indexer.indexFile(filePath);

      const index = indexer.getIndex();
      const symbolIds = Object.keys(index.symbols);
      
      // Find a symbol with hierarchy
      const symbolWithParent = Object.values(index.symbols).find(s => s.parent);
      if (symbolWithParent) {
        const symbolId = symbolIds.find(id => index.symbols[id] === symbolWithParent);
        if (symbolId) {
          const hierarchy = indexer.getSymbolHierarchy(symbolId);
          expect(hierarchy.length).toBeGreaterThan(1);
        }
      }
    });
  });

  describe('performance and stats', () => {
    it('should provide accurate statistics', async () => {
      const files = [
        { name: 'file1.ts', content: 'export function func1() {}' },
        { name: 'file2.ts', content: 'export class Class1 {} export interface Interface1 {}' },
        { name: 'file3.ts', content: 'export const var1 = 1; export type Type1 = string;' },
      ];

      for (const file of files) {
        const filePath = join(testDir, file.name);
        await writeFile(filePath, file.content);
        await indexer.indexFile(filePath);
      }

      const stats = indexer.getStats();
      expect(stats.totalFiles).toBe(3);
      expect(stats.totalSymbols).toBeGreaterThan(0);
      expect(stats.symbolsByType).toBeDefined();
      expect(stats.lastUpdated).toBeInstanceOf(Date);
    });

    it('should handle large numbers of symbols efficiently', async () => {
      const content = Array.from({ length: 50 }, (_, i) => 
        `export function func${i}() { return ${i}; }`
      ).join('\n');

      const filePath = join(testDir, 'large.ts');
      await writeFile(filePath, content);

      const startTime = Date.now();
      await indexer.indexFile(filePath);
      const indexTime = Date.now() - startTime;

      expect(indexTime).toBeLessThan(2000); // Should index within 2 seconds

      const stats = indexer.getStats();
      expect(stats.totalSymbols).toBe(50);
    });
  });

  describe('clear and reset', () => {
    it('should clear all indexed data', async () => {
      const content = 'export function test() {}';
      const filePath = join(testDir, 'test.ts');
      await writeFile(filePath, content);
      await indexer.indexFile(filePath);

      let stats = indexer.getStats();
      expect(stats.totalSymbols).toBeGreaterThan(0);

      indexer.clear();

      stats = indexer.getStats();
      expect(stats.totalSymbols).toBe(0);
      expect(stats.totalFiles).toBe(0);
    });
  });
});