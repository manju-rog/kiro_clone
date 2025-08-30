import Anthropic from '@anthropic-ai/sdk';
import type {
  LLMProvider,
  ModelMessage,
  ChatOptions,
  ChatResponse,
  ToolCall,
  ToolDef
} from '@forge/core';
import { ProviderError } from '../types/index.js';

export class AnthropicProvider implements LLMProvider {
  readonly name = 'anthropic';
  readonly supportsToolUse = true;
  readonly supportsJSON = true;
  readonly models = [
    'claude-3-5-sonnet-20241022',
    'claude-3-5-haiku-20241022',
    'claude-3-opus-20240229',
    'claude-3-sonnet-20240229',
    'claude-3-haiku-20240307'
  ];

  private client: Anthropic;

  constructor(apiKey?: string) {
    this.client = new Anthropic({
      apiKey: apiKey || process.env['ANTHROPIC_API_KEY']
    });
  }

  validateModel(model: string): boolean {
    return this.models.includes(model);
  }

  async chat(messages: ModelMessage[], opts: ChatOptions = {}): Promise<ChatResponse> {
    try {
      const model = opts.model || 'claude-3-5-sonnet-20241022';
      
      if (!this.validateModel(model)) {
        throw new ProviderError(
          `Invalid model: ${model}. Supported models: ${this.models.join(', ')}`,
          'INVALID_MODEL',
          false
        );
      }

      // Convert messages to Anthropic format
      const anthropicMessages = this.convertMessages(messages);
      
      // Extract system message if present
      const systemMessage = messages.find(m => m.role === 'system')?.content;

      // Build request parameters
      const requestParams: Anthropic.MessageCreateParams = {
        model,
        max_tokens: opts.maxTokens || 4096,
        messages: anthropicMessages,
        ...(opts.temperature !== undefined && { temperature: opts.temperature }),
        ...(systemMessage && { system: systemMessage }),
        ...(opts.tools && { tools: this.convertTools(opts.tools) }),
        ...(opts.toolChoice && { tool_choice: this.convertToolChoice(opts.toolChoice) })
      };

      const startTime = Date.now();
      const response = await this.client.messages.create(requestParams);
      const latency = Date.now() - startTime;

      return this.convertResponse(response, model, latency);
    } catch (error) {
      throw this.handleError(error);
    }
  }

  private convertMessages(messages: ModelMessage[]): any[] {
    return messages
      .filter(m => m.role !== 'system') // System messages handled separately
      .map(msg => {
        if (msg.role === 'tool') {
          return {
            role: 'user',
            content: [
              {
                type: 'tool_result',
                tool_use_id: msg.toolCallId!,
                content: msg.content
              }
            ]
          };
        }

        if (msg.toolCalls && msg.toolCalls.length > 0) {
          const content: any[] = [];
          
          if (msg.content) {
            content.push({
              type: 'text',
              text: msg.content
            });
          }

          msg.toolCalls.forEach(toolCall => {
            content.push({
              type: 'tool_use',
              id: toolCall.id,
              name: toolCall.function.name,
              input: JSON.parse(toolCall.function.arguments)
            });
          });

          return {
            role: 'assistant',
            content
          };
        }

        return {
          role: msg.role as 'user' | 'assistant',
          content: msg.content
        };
      });
  }

  private convertTools(tools: ToolDef[]): any[] {
    return tools.map(tool => ({
      name: tool.function.name,
      description: tool.function.description,
      input_schema: tool.function.parameters
    }));
  }

  private convertToolChoice(toolChoice: ChatOptions['toolChoice']): any {
    if (toolChoice === 'auto') {
      return { type: 'auto' };
    }
    if (toolChoice === 'none') {
      return { type: 'any' }; // Anthropic doesn't have 'none', use 'any'
    }
    if (typeof toolChoice === 'object' && toolChoice.type === 'function') {
      return {
        type: 'tool',
        name: toolChoice.function.name
      };
    }
    return { type: 'auto' };
  }

  private convertResponse(
    response: Anthropic.Message,
    model: string,
    _latency: number
  ): ChatResponse {
    let content = '';
    const toolCalls: ToolCall[] = [];

    response.content.forEach((block: any) => {
      if (block.type === 'text') {
        content += block.text;
      } else if (block.type === 'tool_use') {
        toolCalls.push({
          id: block.id,
          type: 'function',
          function: {
            name: block.name,
            arguments: JSON.stringify(block.input)
          }
        });
      }
    });

    return {
      content,
      ...(toolCalls.length > 0 && { toolCalls }),
      usage: {
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
        totalTokens: response.usage.input_tokens + response.usage.output_tokens
      },
      model,
      finishReason: this.mapStopReason(response.stop_reason)
    };
  }

  private mapStopReason(stopReason: string | null): ChatResponse['finishReason'] {
    switch (stopReason) {
      case 'end_turn':
        return 'stop';
      case 'max_tokens':
        return 'length';
      case 'tool_use':
        return 'tool_calls';
      case 'stop_sequence':
        return 'stop';
      default:
        return 'stop';
    }
  }

  private handleError(error: unknown): ProviderError {
    if (error instanceof Anthropic.APIError) {
      const status = error.status || 500;
      const isRetryable = status >= 500 || status === 429;
      
      let rateLimitReset: Date | undefined;
      if (status === 429 && error.headers?.['retry-after']) {
        const retryAfter = parseInt(error.headers['retry-after']);
        rateLimitReset = new Date(Date.now() + retryAfter * 1000);
      }

      return new ProviderError(
        `Anthropic API error: ${error.message}`,
        this.mapErrorCode(status),
        isRetryable,
        status,
        rateLimitReset
      );
    }

    // Check if it's an error with status property (for mocked errors)
    if (error && typeof error === 'object' && 'status' in error) {
      const errorObj = error as { status: number; message?: string; headers?: Record<string, string> };
      const isRetryable = errorObj.status >= 500 || errorObj.status === 429;
      
      let rateLimitReset: Date | undefined;
      if (errorObj.status === 429 && errorObj.headers?.['retry-after']) {
        const retryAfter = parseInt(errorObj.headers['retry-after']);
        rateLimitReset = new Date(Date.now() + retryAfter * 1000);
      }

      return new ProviderError(
        `Anthropic API error: ${errorObj.message || 'Unknown API error'}`,
        this.mapErrorCode(errorObj.status),
        isRetryable,
        errorObj.status,
        rateLimitReset
      );
    }

    if (error instanceof Error) {
      return new ProviderError(
        `Anthropic provider error: ${error.message}`,
        'PROVIDER_ERROR',
        false
      );
    }

    return new ProviderError(
      'Unknown Anthropic provider error',
      'UNKNOWN_ERROR',
      false
    );
  }

  private mapErrorCode(status: number): string {
    switch (status) {
      case 400:
        return 'INVALID_REQUEST';
      case 401:
        return 'AUTHENTICATION_ERROR';
      case 403:
        return 'PERMISSION_DENIED';
      case 404:
        return 'MODEL_NOT_FOUND';
      case 429:
        return 'RATE_LIMIT_ERROR';
      case 500:
      case 502:
      case 503:
      case 504:
        return 'SERVER_ERROR';
      default:
        return 'API_ERROR';
    }
  }
}

