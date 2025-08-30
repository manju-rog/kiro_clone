import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { writeFile, mkdir, rm } from 'fs/promises';
import { join } from 'path';
import { ASTParser } from './ast-parser.js';
import { tmpdir } from 'os';

describe('ASTParser', () => {
  let parser: ASTParser;
  let testDir: string;

  beforeEach(async () => {
    parser = new ASTParser();
    testDir = join(tmpdir(), `ast-parser-test-${Date.now()}`);
    await mkdir(testDir, { recursive: true });
  });

  afterEach(async () => {
    await rm(testDir, { recursive: true, force: true });
  });

  describe('TypeScript/JavaScript parsing', () => {
    it('should extract functions from TypeScript', async () => {
      const content = `
function greet(name: string): string {
  return \`Hello, \${name}!\`;
}

const add = (a: number, b: number): number => {
  return a + b;
};

export function multiply(x: number, y: number): number {
  return x * y;
}
`;
      const filePath = join(testDir, 'test.ts');
      await writeFile(filePath, content);

      const result = await parser.parseFile(filePath, 'typescript');

      expect(result.errors).toHaveLength(0);
      expect(result.symbols).toHaveLength(3);
      
      const functionNames = result.symbols.map(s => s.name);
      expect(functionNames).toContain('greet');
      expect(functionNames).toContain('add');
      expect(functionNames).toContain('multiply');
      
      const greetSymbol = result.symbols.find(s => s.name === 'greet');
      expect(greetSymbol?.type).toBe('function');
      expect(greetSymbol?.range.start.line).toBe(1);
    });

    it('should extract classes and methods from TypeScript', async () => {
      const content = `
class Calculator {
  private value: number = 0;

  add(n: number): Calculator {
    this.value += n;
    return this;
  }

  getValue(): number {
    return this.value;
  }
}

interface Drawable {
  draw(): void;
}

type Point = {
  x: number;
  y: number;
};
`;
      const filePath = join(testDir, 'classes.ts');
      await writeFile(filePath, content);

      const result = await parser.parseFile(filePath, 'typescript');

      expect(result.errors).toHaveLength(0);
      
      const classSymbol = result.symbols.find(s => s.name === 'Calculator');
      expect(classSymbol?.type).toBe('class');
      
      const interfaceSymbol = result.symbols.find(s => s.name === 'Drawable');
      expect(interfaceSymbol?.type).toBe('interface');
      
      const typeSymbol = result.symbols.find(s => s.name === 'Point');
      expect(typeSymbol?.type).toBe('type');
    });

    it('should extract imports and exports', async () => {
      const content = `
import { readFile } from 'fs/promises';
import path from 'path';
import * as util from 'util';

export const VERSION = '1.0.0';
export default function main() {
  console.log('Hello');
}
`;
      const filePath = join(testDir, 'imports.ts');
      await writeFile(filePath, content);

      const result = await parser.parseFile(filePath, 'typescript');

      expect(result.imports.length).toBeGreaterThan(0);
      expect(result.exports.length).toBeGreaterThan(0);
    });
  });

  describe('Python parsing', () => {
    it('should extract functions and classes from Python', async () => {
      const content = `
def greet(name):
    """Greet a person by name."""
    return f"Hello, {name}!"

class Calculator:
    def __init__(self):
        self.value = 0
    
    def add(self, n):
        self.value += n
        return self
    
    def get_value(self):
        return self.value

async def fetch_data(url):
    # Async function
    pass
`;
      const filePath = join(testDir, 'test.py');
      await writeFile(filePath, content);

      const result = await parser.parseFile(filePath, 'python');

      expect(result.errors).toHaveLength(0);
      
      const functionNames = result.symbols.map(s => s.name);
      expect(functionNames).toContain('greet');
      expect(functionNames).toContain('Calculator');
      expect(functionNames).toContain('fetch_data');
      
      const classSymbol = result.symbols.find(s => s.name === 'Calculator');
      expect(classSymbol?.type).toBe('class');
    });

    it('should extract Python imports', async () => {
      const content = `
import os
import sys
from pathlib import Path
from typing import List, Dict, Optional
`;
      const filePath = join(testDir, 'imports.py');
      await writeFile(filePath, content);

      const result = await parser.parseFile(filePath, 'python');

      expect(result.imports.length).toBeGreaterThan(0);
    });
  });

  describe('Java parsing', () => {
    it('should extract classes and methods from Java', async () => {
      const content = `
package com.example;

import java.util.List;
import java.util.ArrayList;

public class Calculator {
    private int value = 0;
    
    public Calculator add(int n) {
        this.value += n;
        return this;
    }
    
    public int getValue() {
        return this.value;
    }
}

interface Drawable {
    void draw();
}
`;
      const filePath = join(testDir, 'Calculator.java');
      await writeFile(filePath, content);

      const result = await parser.parseFile(filePath, 'java');

      expect(result.errors).toHaveLength(0);
      
      const classSymbol = result.symbols.find(s => s.name === 'Calculator');
      expect(classSymbol?.type).toBe('class');
      
      const interfaceSymbol = result.symbols.find(s => s.name === 'Drawable');
      expect(interfaceSymbol?.type).toBe('interface');
    });
  });

  describe('Go parsing', () => {
    it('should extract functions and types from Go', async () => {
      const content = `
package main

import (
    "fmt"
    "net/http"
)

type Calculator struct {
    value int
}

func (c *Calculator) Add(n int) *Calculator {
    c.value += n
    return c
}

func (c *Calculator) GetValue() int {
    return c.value
}

func main() {
    fmt.Println("Hello, World!")
}
`;
      const filePath = join(testDir, 'main.go');
      await writeFile(filePath, content);

      const result = await parser.parseFile(filePath, 'go');

      expect(result.errors).toHaveLength(0);
      
      const functionNames = result.symbols.map(s => s.name);
      expect(functionNames).toContain('main');
      
      const typeSymbol = result.symbols.find(s => s.name === 'Calculator');
      expect(typeSymbol?.type).toBe('type');
    });
  });

  describe('Rust parsing', () => {
    it('should extract functions, structs, and traits from Rust', async () => {
      const content = `
use std::fmt;

struct Calculator {
    value: i32,
}

impl Calculator {
    fn new() -> Self {
        Calculator { value: 0 }
    }
    
    fn add(&mut self, n: i32) -> &mut Self {
        self.value += n;
        self
    }
    
    fn get_value(&self) -> i32 {
        self.value
    }
}

trait Drawable {
    fn draw(&self);
}

enum Color {
    Red,
    Green,
    Blue,
}

fn main() {
    println!("Hello, world!");
}
`;
      const filePath = join(testDir, 'main.rs');
      await writeFile(filePath, content);

      const result = await parser.parseFile(filePath, 'rust');

      expect(result.errors).toHaveLength(0);
      
      const structSymbol = result.symbols.find(s => s.name === 'Calculator');
      expect(structSymbol?.type).toBe('struct');
      
      const traitSymbol = result.symbols.find(s => s.name === 'Drawable');
      expect(traitSymbol?.type).toBe('trait');
      
      const enumSymbol = result.symbols.find(s => s.name === 'Color');
      expect(enumSymbol?.type).toBe('enum');
    });
  });

  describe('Error handling', () => {
    it('should handle unsupported languages gracefully', async () => {
      const content = 'some content';
      const filePath = join(testDir, 'test.unknown');
      await writeFile(filePath, content);

      const result = await parser.parseFile(filePath, 'unknown');

      expect(result.errors).toHaveLength(1);
      expect(result.errors[0].message).toContain('Unsupported language');
      expect(result.symbols).toHaveLength(0);
    });

    it('should handle malformed files gracefully', async () => {
      const content = 'function incomplete(';
      const filePath = join(testDir, 'malformed.js');
      await writeFile(filePath, content);

      const result = await parser.parseFile(filePath, 'javascript');

      // Should not throw, but may have parsing errors
      expect(result.filePath).toBe(filePath);
      expect(result.language).toBe('javascript');
    });

    it('should handle non-existent files gracefully', async () => {
      const filePath = join(testDir, 'nonexistent.ts');

      const result = await parser.parseFile(filePath, 'typescript');

      expect(result.errors).toHaveLength(1);
      expect(result.symbols).toHaveLength(0);
    });
  });

  describe('Performance', () => {
    it('should parse files within reasonable time limits', async () => {
      const content = `
// Generate a large TypeScript file
${Array.from({ length: 100 }, (_, i) => `
function func${i}(param: string): string {
  return \`Function \${param} number ${i}\`;
}

class Class${i} {
  private value${i}: number = ${i};
  
  method${i}(): number {
    return this.value${i};
  }
}
`).join('\n')}
`;
      const filePath = join(testDir, 'large.ts');
      await writeFile(filePath, content);

      const startTime = Date.now();
      const result = await parser.parseFile(filePath, 'typescript');
      const parseTime = Date.now() - startTime;

      expect(parseTime).toBeLessThan(5000); // Should parse within 5 seconds
      expect(result.symbols.length).toBeGreaterThan(100);
    });
  });

  describe('getSupportedLanguages', () => {
    it('should return list of supported languages', () => {
      const languages = parser.getSupportedLanguages();
      
      expect(languages).toContain('typescript');
      expect(languages).toContain('javascript');
      expect(languages).toContain('python');
      expect(languages).toContain('java');
      expect(languages).toContain('go');
      expect(languages).toContain('rust');
    });
  });
});