import { GoogleGenerativeAI, Content } from '@google/generative-ai';
import type {
  LLMProvider,
  ModelMessage,
  ChatOptions,
  ChatResponse,
  ToolCall,
  ToolDef
} from '@forge/core';
import { ProviderError } from '../types/index.js';

export class GoogleProvider implements LLMProvider {
  readonly name = 'google';
  readonly supportsToolUse = true;
  readonly supportsJSON = true;
  readonly models = [
    'gemini-1.5-pro',
    'gemini-1.5-flash',
    'gemini-1.0-pro',
    'gemini-pro-vision'
  ];

  private client: GoogleGenerativeAI;

  constructor(apiKey?: string) {
    this.client = new GoogleGenerativeAI(
      apiKey || process.env['GOOGLE_API_KEY'] || ''
    );
  }

  validateModel(model: string): boolean {
    return this.models.includes(model);
  }

  async chat(messages: ModelMessage[], opts: ChatOptions = {}): Promise<ChatResponse> {
    try {
      const model = opts.model || 'gemini-1.5-pro';
      
      if (!this.validateModel(model)) {
        throw new ProviderError(
          `Invalid model: ${model}. Supported models: ${this.models.join(', ')}`,
          'INVALID_MODEL',
          false
        );
      }

      const generativeModel = this.client.getGenerativeModel({ 
        model,
        ...(opts.maxTokens || opts.temperature !== undefined ? {
          generationConfig: {
            ...(opts.maxTokens && { maxOutputTokens: opts.maxTokens }),
            ...(opts.temperature !== undefined && { temperature: opts.temperature })
          }
        } : {}),
        ...(opts.tools && { tools: [{ functionDeclarations: this.convertTools(opts.tools) }] })
      });

      // Convert messages to Google format
      const { systemInstruction, contents } = this.convertMessages(messages);

      const startTime = Date.now();
      
      let result;
      if (systemInstruction) {
        // Create a new model instance with system instruction
        const modelWithSystem = this.client.getGenerativeModel({
          model,
          ...(opts.maxTokens || opts.temperature !== undefined ? {
            generationConfig: {
              ...(opts.maxTokens && { maxOutputTokens: opts.maxTokens }),
              ...(opts.temperature !== undefined && { temperature: opts.temperature })
            }
          } : {}),
          ...(opts.tools && { tools: [{ functionDeclarations: this.convertTools(opts.tools) }] })
        });
        result = await modelWithSystem.generateContent({ 
          contents,
          systemInstruction 
        } as any);
      } else {
        result = await generativeModel.generateContent({ contents });
      }

      const latency = Date.now() - startTime;

      return this.convertResponse(result, model, latency);
    } catch (error) {
      throw this.handleError(error);
    }
  }

  private convertMessages(messages: ModelMessage[]): { systemInstruction?: string; contents: Content[] } {
    let systemInstruction: string | undefined;
    const contents: Content[] = [];
    
    // Extract system message
    const systemMessage = messages.find(m => m.role === 'system');
    if (systemMessage) {
      systemInstruction = systemMessage.content;
    }

    // Convert other messages
    const nonSystemMessages = messages.filter(m => m.role !== 'system');
    
    for (let i = 0; i < nonSystemMessages.length; i++) {
      const msg = nonSystemMessages[i];
      if (!msg) continue;
      
      if (msg.role === 'tool') {
        // Tool results need to be combined with the previous assistant message
        const prevContent = contents[contents.length - 1];
        if (prevContent && prevContent.role === 'model') {
          (prevContent.parts as any[]).push({
            functionResponse: {
              name: msg.name || 'unknown_function',
              response: { result: msg.content }
            }
          });
        }
        continue;
      }

      const parts: any[] = [];
      
      if (msg.content) {
        parts.push({ text: msg.content });
      }

      if (msg.toolCalls && msg.toolCalls.length > 0) {
        msg.toolCalls.forEach(toolCall => {
          parts.push({
            functionCall: {
              name: toolCall.function.name,
              args: JSON.parse(toolCall.function.arguments)
            }
          });
        });
      }

      contents.push({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts
      });
    }

    return { 
      ...(systemInstruction && { systemInstruction }), 
      contents 
    };
  }

  private convertTools(tools: ToolDef[]) {
    return tools.map(tool => ({
      name: tool.function.name,
      description: tool.function.description,
      parameters: tool.function.parameters
    }));
  }

  private convertResponse(
    result: any,
    model: string,
    _latency: number
  ): ChatResponse {
    const response = result.response;
    const candidates = response.candidates;
    
    if (!candidates || candidates.length === 0) {
      throw new ProviderError(
        'No response candidates from Google API',
        'NO_RESPONSE',
        false
      );
    }

    const candidate = candidates[0];
    const content = candidate.content;
    
    let textContent = '';
    const toolCalls: ToolCall[] = [];

    content.parts.forEach((part: any, index: number) => {
      if (part.text) {
        textContent += part.text;
      } else if (part.functionCall) {
        toolCalls.push({
          id: `call_${index}`,
          type: 'function',
          function: {
            name: part.functionCall.name,
            arguments: JSON.stringify(part.functionCall.args)
          }
        });
      }
    });

    return {
      content: textContent,
      ...(toolCalls.length > 0 && { toolCalls }),
      usage: {
        inputTokens: response.usageMetadata?.promptTokenCount || 0,
        outputTokens: response.usageMetadata?.candidatesTokenCount || 0,
        totalTokens: response.usageMetadata?.totalTokenCount || 0
      },
      model,
      finishReason: this.mapFinishReason(candidate.finishReason)
    };
  }

  private mapFinishReason(finishReason: string): ChatResponse['finishReason'] {
    switch (finishReason) {
      case 'STOP':
        return 'stop';
      case 'MAX_TOKENS':
        return 'length';
      case 'SAFETY':
        return 'content_filter';
      case 'RECITATION':
        return 'content_filter';
      default:
        return 'stop';
    }
  }

  private handleError(error: unknown): ProviderError {
    // Handle Error instances first
    if (error instanceof Error) {
      // Check for specific Google API error patterns in the message
      if (error.message?.includes('API key')) {
        return new ProviderError(
          `Google API error: ${error.message}`,
          'AUTHENTICATION_ERROR',
          false,
          401
        );
      }
      
      if (error.message?.includes('quota') || error.message?.includes('rate limit') || error.message?.includes('Quota exceeded')) {
        return new ProviderError(
          `Google API error: ${error.message}`,
          'RATE_LIMIT_ERROR',
          true,
          429
        );
      }
      
      if (error.message?.includes('model not found')) {
        return new ProviderError(
          `Google API error: ${error.message}`,
          'MODEL_NOT_FOUND',
          false,
          404
        );
      }

      return new ProviderError(
        `Google provider error: ${error.message}`,
        'PROVIDER_ERROR',
        false
      );
    }

    // Google AI SDK errors (objects with message property)
    if (error && typeof error === 'object' && 'message' in error) {
      const errorObj = error as { message?: string; status?: number };
      
      // Check for specific Google API error patterns
      if (errorObj.message?.includes('API key')) {
        return new ProviderError(
          `Google API error: ${errorObj.message}`,
          'AUTHENTICATION_ERROR',
          false,
          401
        );
      }
      
      if (errorObj.message?.includes('quota') || errorObj.message?.includes('rate limit')) {
        return new ProviderError(
          `Google API error: ${errorObj.message}`,
          'RATE_LIMIT_ERROR',
          true,
          429
        );
      }
      
      if (errorObj.message?.includes('model not found')) {
        return new ProviderError(
          `Google API error: ${errorObj.message}`,
          'MODEL_NOT_FOUND',
          false,
          404
        );
      }

      // Check if it has status code
      if (errorObj.status) {
        const isRetryable = errorObj.status >= 500 || errorObj.status === 429;
        return new ProviderError(
          `Google API error: ${errorObj.message}`,
          this.mapErrorCode(errorObj.status),
          isRetryable,
          errorObj.status
        );
      }

      return new ProviderError(
        `Google API error: ${errorObj.message}`,
        'API_ERROR',
        false
      );
    }

    return new ProviderError(
      'Unknown Google provider error',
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