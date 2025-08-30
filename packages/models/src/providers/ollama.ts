import { Ollama } from 'ollama';
import type {
  LLMProvider,
  ModelMessage,
  ChatOptions,
  ChatResponse,
  ToolCall,
  ToolDef
} from '@forge/core';
import { ProviderError } from '../types/index.js';

export class OllamaProvider implements LLMProvider {
  readonly name = 'ollama';
  readonly supportsToolUse = true;
  readonly supportsJSON = true;
  readonly models: string[] = []; // Will be populated dynamically

  private client: Ollama;
  private availableModels: string[] = [];
  private lastModelCheck: Date | null = null;
  private modelCheckInterval = 5 * 60 * 1000; // 5 minutes

  constructor(host?: string) {
    this.client = new Ollama({
      host: host || process.env['OLLAMA_HOST'] || 'http://localhost:11434'
    });
  }

  validateModel(model: string): boolean {
    return this.availableModels.includes(model);
  }

  async validateModelAsync(model: string): Promise<boolean> {
    await this.refreshModelsIfNeeded();
    return this.availableModels.includes(model);
  }

  async chat(messages: ModelMessage[], opts: ChatOptions = {}): Promise<ChatResponse> {
    try {
      const model = opts.model || 'llama3.2';
      
      // Refresh models if needed
      await this.refreshModelsIfNeeded();
      
      if (!this.validateModel(model)) {
        throw new ProviderError(
          `Invalid model: ${model}. Available models: ${this.availableModels.join(', ')}`,
          'INVALID_MODEL',
          false
        );
      }

      // Convert messages to Ollama format
      const ollamaMessages = this.convertMessages(messages);

      // Build request parameters
      const requestParams: any = {
        model,
        messages: ollamaMessages,
        stream: false,
        options: {
          ...(opts.maxTokens && { num_predict: opts.maxTokens }),
          ...(opts.temperature !== undefined && { temperature: opts.temperature })
        }
      };

      // Add tools if supported and provided
      if (opts.tools && opts.tools.length > 0) {
        requestParams.tools = this.convertTools(opts.tools);
      }

      const startTime = Date.now();
      const response = await this.client.chat(requestParams);
      const latency = Date.now() - startTime;

      return this.convertResponse(response, model, latency);
    } catch (error) {
      throw this.handleError(error);
    }
  }

  async getAvailableModels(): Promise<string[]> {
    try {
      const response = await this.client.list();
      return response.models.map(model => model.name);
    } catch (error) {
      throw this.handleError(error);
    }
  }

  private async refreshModelsIfNeeded(): Promise<void> {
    const now = new Date();
    if (!this.lastModelCheck || 
        (now.getTime() - this.lastModelCheck.getTime()) > this.modelCheckInterval) {
      try {
        const models = await this.getAvailableModels();
        this.availableModels = models;
        this.lastModelCheck = now;
        // Update the readonly models property
        (this as { models: string[] }).models = [...this.availableModels];
      } catch (error) {
        // If we can't refresh models, keep using the cached ones
        console.warn('Failed to refresh Ollama models:', error);
      }
    }
  }

  private convertMessages(messages: ModelMessage[]): any[] {
    return messages.map(msg => {
      if (msg.role === 'tool') {
        return {
          role: 'tool',
          content: msg.content,
          tool_call_id: msg.toolCallId
        };
      }

      const message: any = {
        role: msg.role,
        content: msg.content
      };

      if (msg.toolCalls && msg.toolCalls.length > 0) {
        message.tool_calls = msg.toolCalls.map(toolCall => ({
          id: toolCall.id,
          type: 'function',
          function: {
            name: toolCall.function.name,
            arguments: toolCall.function.arguments
          }
        }));
      }

      return message;
    });
  }

  private convertTools(tools: ToolDef[]): any[] {
    return tools.map(tool => ({
      type: 'function',
      function: {
        name: tool.function.name,
        description: tool.function.description,
        parameters: tool.function.parameters
      }
    }));
  }

  private convertResponse(
    response: any,
    model: string,
    _latency: number
  ): ChatResponse {
    const message = response.message;
    const content = message.content || '';
    const toolCalls: ToolCall[] = [];

    // Handle tool calls if present
    if (message.tool_calls && Array.isArray(message.tool_calls)) {
      message.tool_calls.forEach((toolCall: any) => {
        toolCalls.push({
          id: toolCall.id,
          type: 'function',
          function: {
            name: toolCall.function.name,
            arguments: toolCall.function.arguments
          }
        });
      });
    }

    return {
      content,
      ...(toolCalls.length > 0 && { toolCalls }),
      usage: {
        inputTokens: response.prompt_eval_count || 0,
        outputTokens: response.eval_count || 0,
        totalTokens: (response.prompt_eval_count || 0) + (response.eval_count || 0)
      },
      model,
      finishReason: this.mapFinishReason(response.done_reason)
    };
  }

  private mapFinishReason(doneReason: string | undefined): ChatResponse['finishReason'] {
    switch (doneReason) {
      case 'stop':
        return 'stop';
      case 'length':
        return 'length';
      case 'tool_calls':
        return 'tool_calls';
      default:
        return 'stop';
    }
  }

  private handleError(error: unknown): ProviderError {
    if (error instanceof Error) {
      // Check for specific Ollama error patterns
      if (error.message?.includes('connection refused') || 
          error.message?.includes('ECONNREFUSED') ||
          error.message?.includes('Connection refused')) {
        return new ProviderError(
          `Ollama connection error: ${error.message}. Is Ollama running?`,
          'CONNECTION_ERROR',
          true,
          503
        );
      }

      if (error.message?.includes('model') && error.message?.includes('not found')) {
        return new ProviderError(
          `Ollama model error: ${error.message}`,
          'MODEL_NOT_FOUND',
          false,
          404
        );
      }

      if (error.message?.includes('timeout')) {
        return new ProviderError(
          `Ollama timeout error: ${error.message}`,
          'TIMEOUT_ERROR',
          true,
          408
        );
      }

      return new ProviderError(
        `Ollama provider error: ${error.message}`,
        'PROVIDER_ERROR',
        false
      );
    }

    // Handle response errors from Ollama API
    if (error && typeof error === 'object' && 'error' in error) {
      const errorObj = error as { error: string };
      return new ProviderError(
        `Ollama API error: ${errorObj.error}`,
        'API_ERROR',
        false
      );
    }

    // Handle HTTP-like errors
    if (error && typeof error === 'object' && 'status' in error) {
      const errorObj = error as { status: number; message?: string };
      const isRetryable = errorObj.status >= 500 || errorObj.status === 429;
      
      return new ProviderError(
        `Ollama HTTP error: ${errorObj.message || 'Unknown error'}`,
        this.mapErrorCode(errorObj.status),
        isRetryable,
        errorObj.status
      );
    }

    return new ProviderError(
      'Unknown Ollama provider error',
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
      case 408:
        return 'TIMEOUT_ERROR';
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