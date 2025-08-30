import { describe, it, expect, vi, beforeEach } from 'vitest';
import OpenAI from 'openai';
import { OpenAIProvider } from './openai.js';
import type { ModelMessage, ChatOptions } from '@forge/core';

// Mock the OpenAI SDK
vi.mock('openai');

describe('OpenAIProvider', () => {
  let provider: OpenAIProvider;
  let mockClient: {
    chat: {
      completions: {
        create: ReturnType<typeof vi.fn>;
      };
    };
  };

  beforeEach(() => {
    mockClient = {
      chat: {
        completions: {
          create: vi.fn()
        }
      }
    };
    
    (OpenAI as any).mockImplementation(() => mockClient);
    provider = new OpenAIProvider('test-api-key');
  });

  describe('constructor', () => {
    it('should initialize with provided API key', () => {
      expect(OpenAI).toHaveBeenCalledWith({
        apiKey: 'test-api-key',
        baseURL: undefined
      });
    });

    it('should use environment variable if no API key provided', () => {
      process.env.OPENAI_API_KEY = 'env-api-key';
      new OpenAIProvider();
      expect(OpenAI).toHaveBeenCalledWith({
        apiKey: 'env-api-key',
        baseURL: undefined
      });
    });

    it('should accept custom baseURL', () => {
      new OpenAIProvider('test-key', 'https://custom.openai.com');
      expect(OpenAI).toHaveBeenCalledWith({
        apiKey: 'test-key',
        baseURL: 'https://custom.openai.com'
      });
    });
  });

  describe('properties', () => {
    it('should have correct provider properties', () => {
      expect(provider.name).toBe('openai');
      expect(provider.supportsToolUse).toBe(true);
      expect(provider.supportsJSON).toBe(true);
      expect(provider.models).toContain('gpt-4o');
      expect(provider.models).toContain('o1-preview');
    });
  });

  describe('validateModel', () => {
    it('should validate supported models', () => {
      expect(provider.validateModel('gpt-4o')).toBe(true);
      expect(provider.validateModel('gpt-4-turbo')).toBe(true);
      expect(provider.validateModel('o1-preview')).toBe(true);
    });

    it('should reject unsupported models', () => {
      expect(provider.validateModel('claude-3-sonnet')).toBe(false);
      expect(provider.validateModel('invalid-model')).toBe(false);
    });
  });

  describe('chat', () => {
    const mockResponse: OpenAI.ChatCompletion = {
      id: 'chatcmpl-123',
      object: 'chat.completion',
      created: 1677652288,
      model: 'gpt-4o',
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: 'Hello, how can I help you?'
          },
          finish_reason: 'stop'
        }
      ],
      usage: {
        prompt_tokens: 10,
        completion_tokens: 20,
        total_tokens: 30
      }
    };

    beforeEach(() => {
      mockClient.chat.completions.create.mockResolvedValue(mockResponse);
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
        model: 'gpt-4o',
        finishReason: 'stop'
      });
    });

    it('should handle system messages', async () => {
      const messages: ModelMessage[] = [
        { role: 'system', content: 'You are a helpful assistant' },
        { role: 'user', content: 'Hello' }
      ];

      await provider.chat(messages);

      expect(mockClient.chat.completions.create).toHaveBeenCalledWith(
        expect.objectContaining({
          messages: [
            { role: 'system', content: 'You are a helpful assistant' },
            { role: 'user', content: 'Hello' }
          ]
        })
      );
    });

    it('should handle tool calls', async () => {
      const mockResponseWithTools: OpenAI.ChatCompletion = {
        ...mockResponse,
        choices: [
          {
            index: 0,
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
            },
            finish_reason: 'tool_calls'
          }
        ]
      };

      mockClient.chat.completions.create.mockResolvedValue(mockResponseWithTools);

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
      expect(response.finishReason).toBe('tool_calls');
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

      expect(mockClient.chat.completions.create).toHaveBeenCalledWith(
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

    it('should handle JSON mode', async () => {
      const messages: ModelMessage[] = [
        { role: 'user', content: 'Return JSON' }
      ];

      const options: ChatOptions = {
        jsonMode: true
      };

      await provider.chat(messages, options);

      expect(mockClient.chat.completions.create).toHaveBeenCalledWith(
        expect.objectContaining({
          response_format: { type: 'json_object' }
        })
      );
    });

    it('should handle O1 models with restricted parameters', async () => {
      const messages: ModelMessage[] = [
        { role: 'user', content: 'Hello' }
      ];

      const options: ChatOptions = {
        model: 'o1-preview',
        temperature: 0.7,
        tools: [{
          type: 'function',
          function: {
            name: 'test_tool',
            description: 'Test tool',
            parameters: { type: 'object', properties: {} }
          }
        }],
        jsonMode: true
      };

      await provider.chat(messages, options);

      const callArgs = mockClient.chat.completions.create.mock.calls[0][0];
      expect(callArgs.model).toBe('o1-preview');
      expect(callArgs.temperature).toBeUndefined();
      expect(callArgs.tools).toBeUndefined();
      expect(callArgs.tool_choice).toBeUndefined();
      expect(callArgs.response_format).toBeUndefined();
    });

    it('should handle custom options', async () => {
      const messages: ModelMessage[] = [
        { role: 'user', content: 'Hello' }
      ];

      const options: ChatOptions = {
        model: 'gpt-4-turbo',
        maxTokens: 1000,
        temperature: 0.7
      };

      await provider.chat(messages, options);

      expect(mockClient.chat.completions.create).toHaveBeenCalledWith(
        expect.objectContaining({
          model: 'gpt-4-turbo',
          max_tokens: 1000,
          temperature: 0.7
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
      const apiError = {
        message: 'Rate limit exceeded',
        status: 429,
        headers: { 'x-ratelimit-reset-tokens': '1677652348' }
      };

      mockClient.chat.completions.create.mockRejectedValue(apiError);

      const messages: ModelMessage[] = [
        { role: 'user', content: 'Hello' }
      ];

      await expect(provider.chat(messages)).rejects.toThrow(
        'OpenAI API error: Rate limit exceeded'
      );
    });

    it('should map finish reasons correctly', async () => {
      const testCases = [
        { finishReason: 'stop', expected: 'stop' },
        { finishReason: 'length', expected: 'length' },
        { finishReason: 'tool_calls', expected: 'tool_calls' },
        { finishReason: 'content_filter', expected: 'content_filter' },
        { finishReason: null, expected: 'stop' }
      ];

      for (const testCase of testCases) {
        mockClient.chat.completions.create.mockResolvedValue({
          ...mockResponse,
          choices: [
            {
              ...mockResponse.choices[0],
              finish_reason: testCase.finishReason
            }
          ]
        });

        const response = await provider.chat([{ role: 'user', content: 'test' }]);
        expect(response.finishReason).toBe(testCase.expected);
      }
    });
  });

  describe('error handling', () => {
    it('should handle rate limit errors with reset time', async () => {
      const apiError = {
        message: 'Rate limit exceeded',
        status: 429,
        headers: { 'x-ratelimit-reset-tokens': '1677652348' }
      };

      mockClient.chat.completions.create.mockRejectedValue(apiError);

      try {
        await provider.chat([{ role: 'user', content: 'Hello' }]);
      } catch (error: any) {
        expect(error.code).toBe('RATE_LIMIT_ERROR');
        expect(error.retryable).toBe(true);
        expect(error.rateLimitReset).toBeInstanceOf(Date);
      }
    });

    it('should handle authentication errors', async () => {
      const apiError = {
        message: 'Invalid API key',
        status: 401
      };

      mockClient.chat.completions.create.mockRejectedValue(apiError);

      try {
        await provider.chat([{ role: 'user', content: 'Hello' }]);
      } catch (error: any) {
        expect(error.code).toBe('AUTHENTICATION_ERROR');
        expect(error.retryable).toBe(false);
      }
    });

    it('should handle server errors as retryable', async () => {
      const apiError = {
        message: 'Internal server error',
        status: 500
      };

      mockClient.chat.completions.create.mockRejectedValue(apiError);

      try {
        await provider.chat([{ role: 'user', content: 'Hello' }]);
      } catch (error: any) {
        expect(error.code).toBe('SERVER_ERROR');
        expect(error.retryable).toBe(true);
      }
    });

    it('should handle unknown errors', async () => {
      mockClient.chat.completions.create.mockRejectedValue(new Error('Unknown error'));

      try {
        await provider.chat([{ role: 'user', content: 'Hello' }]);
      } catch (error: any) {
        expect(error.code).toBe('PROVIDER_ERROR');
        expect(error.retryable).toBe(false);
      }
    });
  });
});