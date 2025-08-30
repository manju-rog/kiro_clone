import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Ollama } from 'ollama';
import { OllamaProvider } from './ollama.js';
import type { ModelMessage, ChatOptions } from '@forge/core';

// Mock the Ollama SDK
vi.mock('ollama');

describe('OllamaProvider', () => {
  let provider: OllamaProvider;
  let mockClient: {
    chat: ReturnType<typeof vi.fn>;
    list: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockClient = {
      chat: vi.fn(),
      list: vi.fn()
    };
    
    (Ollama as any).mockImplementation(() => mockClient);
    provider = new OllamaProvider('http://localhost:11434');
  });

  describe('constructor', () => {
    it('should initialize with provided host', () => {
      expect(Ollama).toHaveBeenCalledWith({
        host: 'http://localhost:11434'
      });
    });

    it('should use environment variable if no host provided', () => {
      process.env.OLLAMA_HOST = 'http://custom-host:11434';
      new OllamaProvider();
      expect(Ollama).toHaveBeenCalledWith({
        host: 'http://custom-host:11434'
      });
    });

    it('should use default host if no host or env var provided', () => {
      delete process.env.OLLAMA_HOST;
      new OllamaProvider();
      expect(Ollama).toHaveBeenCalledWith({
        host: 'http://localhost:11434'
      });
    });
  });

  describe('properties', () => {
    it('should have correct provider properties', () => {
      expect(provider.name).toBe('ollama');
      expect(provider.supportsToolUse).toBe(true);
      expect(provider.supportsJSON).toBe(true);
      expect(Array.isArray(provider.models)).toBe(true);
    });
  });

  describe('getAvailableModels', () => {
    it('should fetch available models from Ollama', async () => {
      const mockModels = {
        models: [
          { name: 'llama3.2' },
          { name: 'codellama' },
          { name: 'mistral' }
        ]
      };

      mockClient.list.mockResolvedValue(mockModels);

      const models = await provider.getAvailableModels();

      expect(models).toEqual(['llama3.2', 'codellama', 'mistral']);
      expect(mockClient.list).toHaveBeenCalled();
    });

    it('should handle errors when fetching models', async () => {
      const error = new Error('Connection refused');
      mockClient.list.mockRejectedValue(error);

      await expect(provider.getAvailableModels()).rejects.toThrow(
        'Ollama connection error: Connection refused'
      );
    });
  });

  describe('validateModel', () => {
    beforeEach(async () => {
      const mockModels = {
        models: [
          { name: 'llama3.2' },
          { name: 'codellama' }
        ]
      };
      mockClient.list.mockResolvedValue(mockModels);
      
      // Manually set available models to simulate refresh
      (provider as any).availableModels = ['llama3.2', 'codellama'];
      (provider as any).models = ['llama3.2', 'codellama'];
    });

    it('should validate available models', () => {
      expect(provider.validateModel('llama3.2')).toBe(true);
      expect(provider.validateModel('codellama')).toBe(true);
    });

    it('should reject unavailable models', () => {
      expect(provider.validateModel('gpt-4')).toBe(false);
      expect(provider.validateModel('invalid-model')).toBe(false);
    });
  });

  describe('chat', () => {
    const mockResponse = {
      message: {
        role: 'assistant',
        content: 'Hello, how can I help you?'
      },
      done_reason: 'stop',
      prompt_eval_count: 10,
      eval_count: 20
    };

    beforeEach(async () => {
      const mockModels = {
        models: [{ name: 'llama3.2' }]
      };
      mockClient.list.mockResolvedValue(mockModels);
      mockClient.chat.mockResolvedValue(mockResponse);
      
      // Manually set available models
      (provider as any).availableModels = ['llama3.2'];
      (provider as any).models = ['llama3.2'];
    });

    it('should handle basic chat messages', async () => {
      const messages: ModelMessage[] = [
        { role: 'user', content: 'Hello' }
      ];

      const response = await provider.chat(messages);

      expect(response).toEqual({
        content: 'Hello, how can I help you?',
        usage: {
          inputTokens: 10,
          outputTokens: 20,
          totalTokens: 30
        },
        model: 'llama3.2',
        finishReason: 'stop'
      });
    });

    it('should handle system messages', async () => {
      const messages: ModelMessage[] = [
        { role: 'system', content: 'You are a helpful assistant' },
        { role: 'user', content: 'Hello' }
      ];

      await provider.chat(messages);

      expect(mockClient.chat).toHaveBeenCalledWith(
        expect.objectContaining({
          messages: [
            { role: 'system', content: 'You are a helpful assistant' },
            { role: 'user', content: 'Hello' }
          ]
        })
      );
    });

    it('should handle tool calls', async () => {
      const mockResponseWithTools = {
        ...mockResponse,
        message: {
          role: 'assistant',
          content: 'I need to use a tool.',
          tool_calls: [
            {
              id: 'call_123',
              type: 'function',
              function: {
                name: 'get_weather',
                arguments: JSON.stringify({ location: 'San Francisco' })
              }
            }
          ]
        }
      };

      mockClient.chat.mockResolvedValue(mockResponseWithTools);

      const messages: ModelMessage[] = [
        { role: 'user', content: 'What is the weather in San Francisco?' }
      ];

      const options: ChatOptions = {
        tools: [{
          type: 'function',
          function: {
            name: 'get_weather',
            description: 'Get weather information',
            parameters: {
              type: 'object',
              properties: {
                location: { type: 'string', description: 'City name' }
              },
              required: ['location']
            }
          }
        }]
      };

      const response = await provider.chat(messages, options);

      expect(response.content).toBe('I need to use a tool.');
      expect(response.toolCalls).toEqual([{
        id: 'call_123',
        type: 'function',
        function: {
          name: 'get_weather',
          arguments: JSON.stringify({ location: 'San Francisco' })
        }
      }]);
    });

    it('should handle tool results', async () => {
      const messages: ModelMessage[] = [
        { role: 'user', content: 'What is the weather?' },
        { 
          role: 'assistant', 
          content: 'I need to check the weather.',
          toolCalls: [{
            id: 'call_123',
            type: 'function',
            function: {
              name: 'get_weather',
              arguments: JSON.stringify({ location: 'San Francisco' })
            }
          }]
        },
        {
          role: 'tool',
          content: 'Sunny, 72°F',
          toolCallId: 'call_123'
        }
      ];

      await provider.chat(messages);

      expect(mockClient.chat).toHaveBeenCalledWith(
        expect.objectContaining({
          messages: expect.arrayContaining([
            {
              role: 'tool',
              content: 'Sunny, 72°F',
              tool_call_id: 'call_123'
            }
          ])
        })
      );
    });

    it('should handle custom options', async () => {
      const messages: ModelMessage[] = [
        { role: 'user', content: 'Hello' }
      ];

      const options: ChatOptions = {
        model: 'llama3.2',
        maxTokens: 1000,
        temperature: 0.7
      };

      await provider.chat(messages, options);

      expect(mockClient.chat).toHaveBeenCalledWith(
        expect.objectContaining({
          model: 'llama3.2',
          options: {
            num_predict: 1000,
            temperature: 0.7
          }
        })
      );
    });

    it('should throw error for invalid model', async () => {
      const messages: ModelMessage[] = [
        { role: 'user', content: 'Hello' }
      ];

      const options: ChatOptions = {
        model: 'invalid-model'
      };

      await expect(provider.chat(messages, options)).rejects.toThrow(
        'Invalid model: invalid-model'
      );
    });

    it('should handle API errors', async () => {
      const apiError = new Error('Connection refused');
      mockClient.chat.mockRejectedValue(apiError);

      const messages: ModelMessage[] = [
        { role: 'user', content: 'Hello' }
      ];

      await expect(provider.chat(messages)).rejects.toThrow(
        'Ollama connection error: Connection refused'
      );
    });

    it('should map finish reasons correctly', async () => {
      const testCases = [
        { doneReason: 'stop', expected: 'stop' },
        { doneReason: 'length', expected: 'length' },
        { doneReason: 'tool_calls', expected: 'tool_calls' },
        { doneReason: undefined, expected: 'stop' }
      ];

      for (const testCase of testCases) {
        mockClient.chat.mockResolvedValue({
          ...mockResponse,
          done_reason: testCase.doneReason
        });

        const response = await provider.chat([{ role: 'user', content: 'test' }]);
        expect(response.finishReason).toBe(testCase.expected);
      }
    });
  });

  describe('error handling', () => {
    beforeEach(async () => {
      const mockModels = {
        models: [{ name: 'llama3.2' }]
      };
      mockClient.list.mockResolvedValue(mockModels);
      
      // Manually set available models
      (provider as any).availableModels = ['llama3.2'];
      (provider as any).models = ['llama3.2'];
    });

    it('should handle connection errors', async () => {
      const connectionError = new Error('connect ECONNREFUSED 127.0.0.1:11434');
      mockClient.chat.mockRejectedValue(connectionError);

      try {
        await provider.chat([{ role: 'user', content: 'Hello' }]);
      } catch (error: any) {
        expect(error.code).toBe('CONNECTION_ERROR');
        expect(error.retryable).toBe(true);
        expect(error.message).toContain('Is Ollama running?');
      }
    });

    it('should handle model not found errors', async () => {
      const modelError = new Error('model "nonexistent" not found');
      mockClient.chat.mockRejectedValue(modelError);

      try {
        await provider.chat([{ role: 'user', content: 'Hello' }]);
      } catch (error: any) {
        expect(error.code).toBe('MODEL_NOT_FOUND');
        expect(error.retryable).toBe(false);
      }
    });

    it('should handle timeout errors', async () => {
      const timeoutError = new Error('Request timeout after 30000ms');
      mockClient.chat.mockRejectedValue(timeoutError);

      try {
        await provider.chat([{ role: 'user', content: 'Hello' }]);
      } catch (error: any) {
        expect(error.code).toBe('TIMEOUT_ERROR');
        expect(error.retryable).toBe(true);
      }
    });

    it('should handle API errors with error property', async () => {
      const apiError = { error: 'Invalid request format' };
      mockClient.chat.mockRejectedValue(apiError);

      try {
        await provider.chat([{ role: 'user', content: 'Hello' }]);
      } catch (error: any) {
        expect(error.code).toBe('API_ERROR');
        expect(error.message).toContain('Invalid request format');
      }
    });

    it('should handle HTTP-like errors', async () => {
      const httpError = {
        status: 500,
        message: 'Internal server error'
      };
      mockClient.chat.mockRejectedValue(httpError);

      try {
        await provider.chat([{ role: 'user', content: 'Hello' }]);
      } catch (error: any) {
        expect(error.code).toBe('SERVER_ERROR');
        expect(error.retryable).toBe(true);
        expect(error.statusCode).toBe(500);
      }
    });

    it('should handle unknown errors', async () => {
      mockClient.chat.mockRejectedValue('Unknown error');

      try {
        await provider.chat([{ role: 'user', content: 'Hello' }]);
      } catch (error: any) {
        expect(error.code).toBe('UNKNOWN_ERROR');
        expect(error.retryable).toBe(false);
      }
    });
  });
});