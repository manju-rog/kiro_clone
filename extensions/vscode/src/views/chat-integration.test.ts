import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ChatMessage, ChatContext, ContextFile, ContextSymbol } from './chat-types';

// Mock fetch for testing
global.fetch = vi.fn();

describe('Chat Integration Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should create valid chat message structure', () => {
    const message: ChatMessage = {
      id: 'test-id',
      type: 'user',
      content: 'Hello, can you help me?',
      timestamp: new Date(),
      context: {
        files: [],
        symbols: []
      }
    };

    expect(message.id).toBe('test-id');
    expect(message.type).toBe('user');
    expect(message.content).toBe('Hello, can you help me?');
    expect(message.timestamp).toBeInstanceOf(Date);
    expect(message.context).toBeDefined();
  });

  it('should create valid context file structure', () => {
    const contextFile: ContextFile = {
      path: '/src/components/Button.tsx',
      name: 'Button.tsx',
      language: 'typescript',
      size: 1024,
      lastModified: new Date(),
      isActive: true,
      lineCount: 45
    };

    expect(contextFile.path).toBe('/src/components/Button.tsx');
    expect(contextFile.name).toBe('Button.tsx');
    expect(contextFile.language).toBe('typescript');
    expect(contextFile.size).toBe(1024);
    expect(contextFile.isActive).toBe(true);
    expect(contextFile.lineCount).toBe(45);
  });

  it('should create valid context symbol structure', () => {
    const contextSymbol: ContextSymbol = {
      name: 'Button',
      type: 'function',
      file: '/src/components/Button.tsx',
      line: 12,
      scope: 'global',
      signature: 'function Button(props: ButtonProps): JSX.Element'
    };

    expect(contextSymbol.name).toBe('Button');
    expect(contextSymbol.type).toBe('function');
    expect(contextSymbol.file).toBe('/src/components/Button.tsx');
    expect(contextSymbol.line).toBe(12);
    expect(contextSymbol.scope).toBe('global');
    expect(contextSymbol.signature).toBe('function Button(props: ButtonProps): JSX.Element');
  });

  it('should create valid chat context structure', () => {
    const contextFile: ContextFile = {
      path: '/src/test.ts',
      name: 'test.ts',
      language: 'typescript',
      size: 512,
      lastModified: new Date()
    };

    const contextSymbol: ContextSymbol = {
      name: 'testFunction',
      type: 'function',
      file: '/src/test.ts',
      line: 5
    };

    const context: ChatContext = {
      files: [contextFile],
      symbols: [contextSymbol]
    };

    expect(context.files).toHaveLength(1);
    expect(context.symbols).toHaveLength(1);
    expect(context.files[0]).toBe(contextFile);
    expect(context.symbols[0]).toBe(contextSymbol);
  });

  it('should handle assistant message with metadata', () => {
    const message: ChatMessage = {
      id: 'assistant-msg',
      type: 'assistant',
      content: 'I can help you with that! Here\'s what I found in [Button.tsx:12]',
      timestamp: new Date(),
      citations: [
        { file: 'Button.tsx', line: 12 }
      ],
      metadata: {
        tokens: 150,
        cost: 0.001,
        model: 'claude-3-5-sonnet-20241022',
        duration: 1200
      }
    };

    expect(message.type).toBe('assistant');
    expect(message.citations).toHaveLength(1);
    expect(message.citations![0].file).toBe('Button.tsx');
    expect(message.citations![0].line).toBe(12);
    expect(message.metadata?.tokens).toBe(150);
    expect(message.metadata?.cost).toBe(0.001);
    expect(message.metadata?.model).toBe('claude-3-5-sonnet-20241022');
    expect(message.metadata?.duration).toBe(1200);
  });

  it('should handle error message', () => {
    const message: ChatMessage = {
      id: 'error-msg',
      type: 'error',
      content: 'Failed to connect to orchestrator service',
      timestamp: new Date()
    };

    expect(message.type).toBe('error');
    expect(message.content).toContain('Failed to connect');
  });

  it('should handle system message', () => {
    const message: ChatMessage = {
      id: 'system-msg',
      type: 'system',
      content: 'Welcome to Forge! Ask me anything about your code.',
      timestamp: new Date()
    };

    expect(message.type).toBe('system');
    expect(message.content).toContain('Welcome to Forge');
  });

  it('should validate symbol types', () => {
    const validTypes: ContextSymbol['type'][] = [
      'function', 'class', 'interface', 'variable', 'constant', 'type'
    ];

    validTypes.forEach(type => {
      const symbol: ContextSymbol = {
        name: 'TestSymbol',
        type,
        file: '/test.ts',
        line: 1
      };

      expect(symbol.type).toBe(type);
    });
  });

  it('should validate message types', () => {
    const validTypes: ChatMessage['type'][] = [
      'user', 'assistant', 'system', 'error'
    ];

    validTypes.forEach(type => {
      const message: ChatMessage = {
        id: 'test',
        type,
        content: 'Test message',
        timestamp: new Date()
      };

      expect(message.type).toBe(type);
    });
  });
});