import { describe, it, expect } from 'vitest';
import { ChatMessage, ChatContext, ContextFile, ContextSymbol } from './chat-types';

describe('Chat Types', () => {
  describe('ChatMessage', () => {
    it('should create a valid user message', () => {
      const message: ChatMessage = {
        id: 'test-id',
        type: 'user',
        content: 'Hello, Forge!',
        timestamp: new Date('2024-01-01T10:00:00Z')
      };

      expect(message.id).toBe('test-id');
      expect(message.type).toBe('user');
      expect(message.content).toBe('Hello, Forge!');
      expect(message.timestamp).toEqual(new Date('2024-01-01T10:00:00Z'));
    });

    it('should create a valid assistant message with citations', () => {
      const message: ChatMessage = {
        id: 'test-id',
        type: 'assistant',
        content: 'Here is the code you requested',
        timestamp: new Date('2024-01-01T10:00:00Z'),
        citations: [
          { file: 'test.ts', line: 10 },
          { file: 'another.js' }
        ],
        metadata: {
          tokens: 150,
          cost: 0.001,
          model: 'claude-3-5-sonnet',
          duration: 1500
        }
      };

      expect(message.citations).toHaveLength(2);
      expect(message.citations![0]).toEqual({ file: 'test.ts', line: 10 });
      expect(message.citations![1]).toEqual({ file: 'another.js' });
      expect(message.metadata?.tokens).toBe(150);
      expect(message.metadata?.cost).toBe(0.001);
    });
  });

  describe('ContextFile', () => {
    it('should create a valid context file', () => {
      const file: ContextFile = {
        path: '/workspace/src/test.ts',
        name: 'test.ts',
        language: 'typescript',
        size: 2048,
        lastModified: new Date('2024-01-01T10:00:00Z'),
        isActive: true,
        lineCount: 100
      };

      expect(file.path).toBe('/workspace/src/test.ts');
      expect(file.name).toBe('test.ts');
      expect(file.language).toBe('typescript');
      expect(file.size).toBe(2048);
      expect(file.isActive).toBe(true);
      expect(file.lineCount).toBe(100);
    });
  });

  describe('ContextSymbol', () => {
    it('should create a valid function symbol', () => {
      const symbol: ContextSymbol = {
        name: 'calculateSum',
        type: 'function',
        file: '/workspace/src/math.ts',
        line: 15,
        scope: 'MathUtils',
        signature: 'function calculateSum(a: number, b: number): number'
      };

      expect(symbol.name).toBe('calculateSum');
      expect(symbol.type).toBe('function');
      expect(symbol.file).toBe('/workspace/src/math.ts');
      expect(symbol.line).toBe(15);
      expect(symbol.scope).toBe('MathUtils');
      expect(symbol.signature).toBe('function calculateSum(a: number, b: number): number');
    });

    it('should create a valid class symbol', () => {
      const symbol: ContextSymbol = {
        name: 'UserService',
        type: 'class',
        file: '/workspace/src/services/user.ts',
        line: 5
      };

      expect(symbol.name).toBe('UserService');
      expect(symbol.type).toBe('class');
      expect(symbol.file).toBe('/workspace/src/services/user.ts');
      expect(symbol.line).toBe(5);
    });
  });

  describe('ChatContext', () => {
    it('should create a valid context with files and symbols', () => {
      const context: ChatContext = {
        files: [
          {
            path: '/workspace/src/test.ts',
            name: 'test.ts',
            language: 'typescript',
            size: 1024,
            lastModified: new Date('2024-01-01T10:00:00Z')
          }
        ],
        symbols: [
          {
            name: 'testFunction',
            type: 'function',
            file: '/workspace/src/test.ts',
            line: 10
          }
        ]
      };

      expect(context.files).toHaveLength(1);
      expect(context.symbols).toHaveLength(1);
      expect(context.files[0].name).toBe('test.ts');
      expect(context.symbols[0].name).toBe('testFunction');
    });

    it('should create an empty context', () => {
      const context: ChatContext = {
        files: [],
        symbols: []
      };

      expect(context.files).toHaveLength(0);
      expect(context.symbols).toHaveLength(0);
    });
  });
});