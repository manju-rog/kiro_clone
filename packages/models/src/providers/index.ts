// Model provider implementations
export class AnthropicProvider {
  name = 'anthropic';

  async chat(_messages: unknown[]): Promise<unknown> {
    // Placeholder implementation
    return { content: 'Hello from Anthropic' };
  }
}
