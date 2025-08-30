import OpenAI from 'openai';
import type {
  LLMProvider,
  ModelMessage,
  ChatOptions,
  ChatResponse,
  ToolCall,
  ToolDef
} from '@forge/core';
import { ProviderError } from '../types/index.js';

export class OpenAIProvider implements LLMProvider {
  readonly name = 'openai';
  readonly supportsToolUse = true;
  readonly supportsJSON = true;
  readonly models = [
    'gpt-4o',
    'gpt-4o-mini',
    'gpt-4-turbo',
    'gpt-4-turbo-preview',
    'gpt-4',
    'gpt-3.5-turbo',
    'o1-preview',
    'o1-mini'
  ];

  private client: OpenAI;

  constructor(apiKey?: string, baseURL?: string) {
    this.client = new OpenAI({
      apiKey: apiKey || process.env['OPENAI_API_KEY'],
      baseURL
    });
  }

  validateModel(model: string): boolean {
    return this.models.includes(model);
  }

  async chat(messages: ModelMessage[], opts: ChatOptions = {}): Promise<ChatResponse> {
    try {
      const model = opts.model || 'gpt-4o';
      
      if (!this.validateModel(model)) {
        throw new ProviderError(
          `Invalid model: ${model}. Supported models: ${this.models.join(', ')}`,
          'INVALID_MODEL',
          false
        );
      }

      // Convert messages to OpenAI format
      const openaiMessages = this.convertMessages(messages);

      // Build request parameters
      const requestParams: OpenAI.ChatCompletionCreateParams = {
        model,
        messages: openaiMessages,
        ...(opts.maxTokens && { max_tokens: opts.maxTokens }),
        ...(opts.temperature !== undefined && { temperature: opts.temperature }),
        ...(opts.tools && { tools: this.convertTools(opts.tools) }),
        ...(opts.toolChoice && { tool_choice: this.convertToolChoice(opts.toolChoice) }),
        ...(opts.jsonMode && { response_format: { type: 'json_object' } })
      };

      // O1 models don't support some parameters
      if (model.startsWith('o1-')) {
        delete requestParams.temperature;
        delete requestParams.tools;
        delete requestParams.tool_choice;
        delete requestParams.response_format;
      }

      const startTime = Date.now();
      const response = await this.client.chat.completions.create(requestParams);
      const latency = Date.now() - startTime;

      return this.convertResponse(response, model, latency);
    } catch (error) {
      throw this.handleError(error);
    }
  }

  private convertMessages(messages: ModelMessage[]): OpenAI.ChatCompletionMessageParam[] {
    return messages.map(msg => {
      if (msg.role === 'tool') {
        return {
          role: 'tool',
          content: msg.content,
          tool_call_id: msg.toolCallId!
        };
      }

      if (msg.toolCalls && msg.toolCalls.length > 0) {
        return {
          role: 'assistant',
          content: msg.content || null,
          tool_calls: msg.toolCalls.map(toolCall => ({
            id: toolCall.id,
            type: 'function' as const,
            function: {
              name: toolCall.function.name,
              arguments: toolCall.function.arguments
            }
          }))
        };
      }

      return {
        role: msg.role as 'system' | 'user' | 'assistant',
        content: msg.content,
        ...(msg.name && { name: msg.name })
      };
    });
  }

  private convertTools(tools: ToolDef[]): OpenAI.ChatCompletionTool[] {
    return tools.map(tool => ({
      type: 'function',
      function: {
        name: tool.function.name,
        description: tool.function.description,
        parameters: tool.function.parameters
      }
    }));
  }

  private convertToolChoice(toolChoice: ChatOptions['toolChoice']): OpenAI.ChatCompletionToolChoiceOption {
    if (toolChoice === 'auto') {
      return 'auto';
    }
    if (toolChoice === 'none') {
      return 'none';
    }
    if (typeof toolChoice === 'object' && toolChoice.type === 'function') {
      return {
        type: 'function',
        function: { name: toolChoice.function.name }
      };
    }
    return 'auto';
  }

  private convertResponse(
    response: OpenAI.ChatCompletion,
    model: string,
    _latency: number
  ): ChatResponse {
    const choice = response.choices[0];
    if (!choice) {
      throw new ProviderError('No response choice from OpenAI API', 'NO_RESPONSE', false);
    }
    const message = choice.message;

    const toolCalls: ToolCall[] = message.tool_calls?.map(toolCall => ({
      id: toolCall.id,
      type: 'function',
      function: {
        name: toolCall.function.name,
        arguments: toolCall.function.arguments
      }
    })) || [];

    return {
      content: message.content || '',
      ...(toolCalls.length > 0 && { toolCalls }),
      usage: {
        inputTokens: response.usage?.prompt_tokens || 0,
        outputTokens: response.usage?.completion_tokens || 0,
        totalTokens: response.usage?.total_tokens || 0
      },
      model,
      finishReason: this.mapFinishReason(choice.finish_reason)
    };
  }

  private mapFinishReason(finishReason: string | null): ChatResponse['finishReason'] {
    switch (finishReason) {
      case 'stop':
        return 'stop';
      case 'length':
        return 'length';
      case 'tool_calls':
        return 'tool_calls';
      case 'content_filter':
        return 'content_filter';
      default:
        return 'stop';
    }
  }

  private handleError(error: unknown): ProviderError {
    if (error instanceof OpenAI.APIError) {
      const isRetryable = error.status >= 500 || error.status === 429;
      
      let rateLimitReset: Date | undefined;
      if (error.status === 429) {
        // OpenAI uses different headers for rate limit reset
        const resetTime = error.headers?.['x-ratelimit-reset-tokens'] || 
                         error.headers?.['x-ratelimit-reset-requests'];
        if (resetTime) {
          rateLimitReset = new Date(parseInt(resetTime) * 1000);
        }
      }

      return new ProviderError(
        `OpenAI API error: ${error.message}`,
        this.mapErrorCode(error.status),
        isRetryable,
        error.status,
        rateLimitReset
      );
    }

    // Check if it's an error with status property (for mocked errors)
    if (error && typeof error === 'object' && 'status' in error) {
      const errorObj = error as { status: number; message?: string; headers?: Record<string, string> };
      const isRetryable = errorObj.status >= 500 || errorObj.status === 429;
      
      let rateLimitReset: Date | undefined;
      if (errorObj.status === 429 && errorObj.headers?.['x-ratelimit-reset-tokens']) {
        const resetTime = errorObj.headers['x-ratelimit-reset-tokens'];
        rateLimitReset = new Date(parseInt(resetTime) * 1000);
      }

      return new ProviderError(
        `OpenAI API error: ${errorObj.message || 'Unknown API error'}`,
        this.mapErrorCode(errorObj.status),
        isRetryable,
        errorObj.status,
        rateLimitReset
      );
    }

    if (error instanceof Error) {
      return new ProviderError(
        `OpenAI provider error: ${error.message}`,
        'PROVIDER_ERROR',
        false
      );
    }

    return new ProviderError(
      'Unknown OpenAI provider error',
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