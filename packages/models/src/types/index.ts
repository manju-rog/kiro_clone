// Re-export core types for convenience
export type {
  LLMProvider,
  ModelMessage,
  ChatOptions,
  ChatResponse,
  ToolCall,
  ToolDef,
  Result,
  ForgeError
} from '@forge/core';

// Provider-specific error types
export interface ProviderError extends Error {
  code: string;
  statusCode?: number;
  retryable: boolean;
  rateLimitReset?: Date;
}

// Custom error class for provider-specific errors
export class ProviderError extends Error implements ProviderError {
  constructor(
    message: string,
    public code: string,
    public retryable: boolean,
    public statusCode?: number,
    public rateLimitReset?: Date
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}
