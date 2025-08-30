import { describe, it, expect, vi, beforeEach } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { AnthropicProvider } from './anthropic.js';
import type { ModelMessage, ChatOptions } from '@forge/core';

// Mock the Anthropic SDK
vi.mock('@anthropic-ai/sdk');

describe('AnthropicProvider', () => {
  let provider: AnthropicProvider;
  let mockClient: {
    messages: {
      create: ReturnType<typeof vi.fn>;
    };
  };

  beforeEach(() => {
    mockClient = {
      messages: {
        create: vi.fn()
      }
    };
    
    (Anthropic as any).mockImplementation(() => mockClient);
    provider = new AnthropicProvider('test-api-key');
  });

  describe('constructor', () => {
    it('should initialize with provided API key', () => {
      expect(Anthropic).toHaveBeenCalledWith({
        apiKey: 'test-api-key'
      });
    });

    it('should use environment variable if no API key provided', () => {
      process.env.ANTHROPIC_API_KEY = 'env-api-key';
      new AnthropicProvider();
      expect(Anthropic).toHaveBeenCalledWith({
        apiKey: 'env-api-key'
      });
    });
  });

  describe('properties', () => {
    it('should have correct provider properties', () => {
      expect(provider.name).toBe('anthropic');
      expect(provider.supportsToolUse).toBe(true);
      expect(provider.supportsJSON).toBe(true);
      expect(provider.models).toContain('claude-3-5-sonnet-20241022');
    });
  });

  describe('validateModel', () => {
    it('should validate supported models', () => {
      expect(provider.validateModel('claude-3-5-sonnet-20241022')).toBe(true);
      expect(provider.validateModel('claude-3-opus-20240229')).toBe(true);
    });

    it('should reject unsupported models', () => {
      expect(provider.validateModel('gpt-4')).toBe(false);
      expect(provider.validateModel('invalid-model')).toBe(false);
    });
  });

  describe('chat', () => {
    const mockResponse: Anthropic.Message = {
      id: 'msg_123',
      type: 'message',
      role: 'assistant',
      content: [
        {
          type: 'text',
          text: 'Hello, how can I help you?'
        }
      ],
      model: 'claude-3-5-sonnet-20241022',
      stop_reason: 'end_turn',
      stop_sequence: null,
      usage: {
        input_tokens: 10,
        output_tokens: 20
      }
    };

    beforeEach(() => {
      mockClient.messages.create.mockResolvedValue(mockResponse);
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
        model: 'claude-3-5-sonnet-20241022',
        finishReason: 'stop'
      });
    });

    it('should handle system messages', async () => {
      const messages: ModelMessage[] = [
        { role: 'system', content: 'You are a helpful assistant' },
        { role: 'user', content: 'Hello' }
      ];

      await provider.chat(messages);

      expect(mockClient.messages.create).toHaveBeenCalledWith(
        expect.objectContaining({
          system: 'You are a helpful assistant',
          messages: [{ role: 'user', content: 'Hello' }]
        })
      );
    });

    it('should handle tool calls', async () => {
      const mockResponseWithTools: Anthropic.Message = {
        ...mockResponse,
        content: [
          {
            type: 'text',
            text: 'I need to use a tool.'
          },
          {
            type: 'tool_use',
            id: 'tool_123',
            name: 'get_weather',
            input: { location: 'San Francisco' }
          }
        ]
      };

      mockClient.messages.create.mockResolvedValue(mockResponseWithTools);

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
        id: 'tool_123',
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
            id: 'tool_123',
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
          toolCallId: 'tool_123'
        }
      ];

      await provider.chat(messages);

      expect(mockClient.messages.create).toHaveBeenCalledWith(
        expect.objectContaining({
          messages: expect.arrayContaining([
            {
              role: 'user',
              content: [
                {
                  type: 'tool_result',
                  tool_use_id: 'tool_123',
                  content: 'Sunny, 72°F'
                }
              ]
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
        model: 'claude-3-opus-20240229',
        maxTokens: 1000,
        temperature: 0.7
      };

      await provider.chat(messages, options);

      expect(mockClient.messages.create).toHaveBeenCalledWith(
        expect.objectContaining({
          model: 'claude-3-opus-20240229',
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
        headers: { 'retry-after': '60' }
      };

      mockClient.messages.create.mockRejectedValue(apiError);

      const messages: ModelMessage[] = [
        { role: 'user', content: 'Hello' }
      ];

      await expect(provider.chat(messages)).rejects.toThrow(
        'Anthropic API error: Rate limit exceeded'
      );
    });

    it('should map finish reasons correctly', async () => {
      const testCases = [
        { stopReason: 'end_turn', expected: 'stop' },
        { stopReason: 'max_tokens', expected: 'length' },
        { stopReason: 'tool_use', expected: 'tool_calls' },
        { stopReason: 'stop_sequence', expected: 'stop' },
        { stopReason: null, expected: 'stop' }
      ];

      for (const testCase of testCases) {
        mockClient.messages.create.mockResolvedValue({
          ...mockResponse,
          stop_reason: testCase.stopReason
        });

        const response = await provider.chat([{ role: 'user', content: 'test' }]);
        expect(response.finishReason).toBe(testCase.expected);
      }
    });
  });

  describe('error handling', () => {
    it('should handle rate limit errors with retry-after header', async () => {
      const apiError = {
        message: 'Rate limit exceeded',
        status: 429,
        headers: { 'retry-after': '60' }
      };

      mockClient.messages.create.mockRejectedValue(apiError);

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

      mockClient.messages.create.mockRejectedValue(apiError);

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

      mockClient.messages.create.mockRejectedValue(apiError);

      try {
        await provider.chat([{ role: 'user', content: 'Hello' }]);
      } catch (error: any) {
        expect(error.code).toBe('SERVER_ERROR');
        expect(error.retryable).toBe(true);
      }
    });

    it('should handle unknown errors', async () => {
      mockClient.messages.create.mockRejectedValue(new Error('Unknown error'));

      try {
        await provider.chat([{ role: 'user', content: 'Hello' }]);
      } catch (error: any) {
        expect(error.code).toBe('PROVIDER_ERROR');
        expect(error.retryable).toBe(false);
      }
    });
  });
});