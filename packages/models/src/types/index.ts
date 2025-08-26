// Model provider types
export interface ModelProvider {
  name: string;
  chat(messages: unknown[]): Promise<unknown>;
}
