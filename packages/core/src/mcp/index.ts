/**
 * MCP (Model Context Protocol) Module
 * 
 * Provides MCP client functionality for tool integration and server management.
 */

export * from './types.js';
export * from './mcp-client.js';
export * from './server-registry.js';
export * from './tools/index.js';
export * from './audit/index.js';

// Re-export commonly used types for convenience
export type {
  MCPServer,
  MCPTool,
  ToolCallRequest,
  ToolCallResponse,
  MCPClientConfig,
  MCPEvent,
  MCPEventType
} from './types.js';