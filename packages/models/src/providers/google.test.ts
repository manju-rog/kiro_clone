import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { GoogleProvider } from './google.js';
import type { ModelMessage, ChatOptions } from '@forge/core';

// Mock the Google Generative AI SDK
vi.mock('@google/generative-ai');

describe('GoogleProvider', () => {
  let provider: GoogleProvider;
  let mockClient: {
    getGenerativeModel: ReturnType<typeof vi.fn>;
  };
  let mockModel: {
    generateContent: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockModel = {
      generateContent: vi.fn()
    };

    mockClient = {
      getGenerativeModel: vi.fn().mockReturnValue(mockModel)
    };
    
    (GoogleGenerativeAI as any).mockImplementation(() => mockClient);
    provider = new GoogleProvider('test-api-key');
  });

  describe('constructor', () => {
    it('should initialize with provided API key', () => {
      expect(GoogleGenerativeAI).toHaveBeenCalledWith('test-api-key');
    });

    it('should use environment variable if no API key provided', () => {
      process.env.GOOGLE_API_KEY = 'env-api-key';
      new GoogleProvider();
      expect(GoogleGenerativeAI).toHaveBeenCalledWith('env-api-key');
    });
  });

  describe('properties', () => {
    it('should have correct provider properties', () => {
      expect(provider.name).toBe('google');
      expect(provider.supportsToolUse).toBe(true);
      expect(provider.supportsJSON).toBe(true);
      expect(provider.models).toContain('gemini-1.5-pro');
      expect(provider.models).toContain('gemini-1.5-flash');
    });
  });

  describe('validateModel', () => {
    it('should validate supported models', () => {
      expect(provider.validateModel('gemini-1.5-pro')).toBe(true);
      expect(provider.validateModel('gemini-1.5-flash')).toBe(true);
      expect(provider.validateModel('gemini-1.0-pro')).toBe(true);
    });

    it('should reject unsupported models', () => {
      expect(provider.validateModel('gpt-4')).toBe(false);
      expect(provider.validateModel('claude-3-sonnet')).toBe(false);
    });
  });

  describe('chat', () => {
    const mockResponse = {
      response: {
        candidates: [
          {
            content: {
              parts: [
                { text: 'Hello, how can I help you?' }
              ]
            },
            finishReason: 'STOP'
          }
        ],
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 20,
          totalTokenCount: 30
        }
      }
    };

    beforeEach(() => {
      mockModel.generateContent.mockResolvedValue(mockResponse);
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
        model: 'gemini-1.5-pro',
        finishReason: 'stop'
      });
    });

    it('should handle system messages', async () => {
      const messages: ModelMessage[] = [
        { role: 'system', content: 'You are a helpful assistant' },
        { role: 'user', content: 'Hello' }
      ];

      await provider.chat(messages);

      // Check that generateContent was called with systemInstruction
      expect(mockModel.generateContent).toHaveBeenCalledWith(
        expect.objectContaining({
          systemInstruction: 'You are a helpful assistant'
        })
      );
    });

    it('should handle tool calls', async () => {
      const mockResponseWithTools = {
        response: {
          candidates: [
            {
              content: {
                parts: [
                  { text: 'I need to use a tool.' },
                  {
                    functionCall: {
                      name: 'get_weather',
                      args: { location: 'San Francisco' }
                    }
                  }
                ]
              },
              finishReason: 'STOP'
            }
          ],
          usageMetadata: {
            promptTokenCount: 10,
            candidatesTokenCount: 20,
            totalTokenCount: 30
          }
        }
      };

      mockModel.generateContent.mockResolvedValue(mockResponseWithTools);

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
        id: 'call_1',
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
          toolCallId: 'call_123',
          name: 'get_weather'
        }
      ];

      await provider.chat(messages);

      expect(mockModel.generateContent).toHaveBeenCalledWith({
        contents: [
          {
            role: 'user',
            parts: [{ text: 'What is the weather?' }]
          },
          {
            role: 'model',
            parts: [
              { text: 'I need to check the weather.' },
              {
                functionCall: {
                  name: 'get_weather',
                  args: { location: 'San Francisco' }
                }
              },
              {
                functionResponse: {
                  name: 'get_weather',
                  response: { result: 'Sunny, 72°F' }
                }
              }
            ]
          }
        ]
      });
    });

    it('should handle custom options', async () => {
      const messages: ModelMessage[] = [
        { role: 'user', content: 'Hello' }
      ];

      const options: ChatOptions = {
        model: 'gemini-1.5-flash',
        maxTokens: 1000,
        temperature: 0.7
      };

      await provider.chat(messages, options);

      expect(mockClient.getGenerativeModel).toHaveBeenCalledWith(
        expect.objectContaining({
          model: 'gemini-1.5-flash',
          generationConfig: {
            maxOutputTokens: 1000,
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
      const apiError = {
        message: 'API key is invalid',
        status: 401
      };

      mockModel.generateContent.mockRejectedValue(apiError);

      const messages: ModelMessage[] = [
        { role: 'user', content: 'Hello' }
      ];

      await expect(provider.chat(messages)).rejects.toThrow(
        'Google API error: API key is invalid'
      );
    });

    it('should handle no response candidates', async () => {
      const emptyResponse = {
        response: {
          candidates: [],
          usageMetadata: {
            promptTokenCount: 10,
            candidatesTokenCount: 0,
            totalTokenCount: 10
          }
        }
      };

      mockModel.generateContent.mockResolvedValue(emptyResponse);

      const messages: ModelMessage[] = [
        { role: 'user', content: 'Hello' }
      ];

      await expect(provider.chat(messages)).rejects.toThrow(
        'No response candidates from Google API'
      );
    });

    it('should map finish reasons correctly', async () => {
      const testCases = [
        { finishReason: 'STOP', expected: 'stop' },
        { finishReason: 'MAX_TOKENS', expected: 'length' },
        { finishReason: 'SAFETY', expected: 'content_filter' },
        { finishReason: 'RECITATION', expected: 'content_filter' },
        { finishReason: 'OTHER', expected: 'stop' }
      ];

      for (const testCase of testCases) {
        mockModel.generateContent.mockResolvedValue({
          response: {
            candidates: [
              {
                content: {
                  parts: [{ text: 'test response' }]
                },
                finishReason: testCase.finishReason
              }
            ],
            usageMetadata: {
              promptTokenCount: 10,
              candidatesTokenCount: 20,
              totalTokenCount: 30
            }
          }
        });

        const response = await provider.chat([{ role: 'user', content: 'test' }]);
        expect(response.finishReason).toBe(testCase.expected);
      }
    });
  });

  describe('error handling', () => {
    it('should handle authentication errors', async () => {
      const apiError = {
        message: 'API key is invalid'
      };

      mockModel.generateContent.mockRejectedValue(apiError);

      try {
        await provider.chat([{ role: 'user', content: 'Hello' }]);
      } catch (error: any) {
        expect(error.code).toBe('AUTHENTICATION_ERROR');
        expect(error.retryable).toBe(false);
      }
    });

    it('should handle rate limit errors', async () => {
      const apiError = new Error('Quota exceeded for requests');

      mockModel.generateContent.mockRejectedValue(apiError);

      try {
        await provider.chat([{ role: 'user', content: 'Hello' }]);
      } catch (error: any) {
        expect(error.code).toBe('RATE_LIMIT_ERROR');
        expect(error.retryable).toBe(true);
      }
    });

    it('should handle model not found errors', async () => {
      const apiError = {
        message: 'model not found'
      };

      mockModel.generateContent.mockRejectedValue(apiError);

      try {
        await provider.chat([{ role: 'user', content: 'Hello' }]);
      } catch (error: any) {
        expect(error.code).toBe('MODEL_NOT_FOUND');
        expect(error.retryable).toBe(false);
      }
    });

    it('should handle server errors as retryable', async () => {
      const apiError = {
        message: 'Internal server error',
        status: 500
      };

      mockModel.generateContent.mockRejectedValue(apiError);

      try {
        await provider.chat([{ role: 'user', content: 'Hello' }]);
      } catch (error: any) {
        expect(error.code).toBe('SERVER_ERROR');
        expect(error.retryable).toBe(true);
      }
    });

    it('should handle unknown errors', async () => {
      mockModel.generateContent.mockRejectedValue(new Error('Unknown error'));

      try {
        await provider.chat([{ role: 'user', content: 'Hello' }]);
      } catch (error: any) {
        expect(error.code).toBe('PROVIDER_ERROR');
        expect(error.retryable).toBe(false);
      }
    });
  });
});