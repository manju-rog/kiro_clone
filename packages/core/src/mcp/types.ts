/**
 * MCP (Model Context Protocol) Types and Interfaces
 * 
 * Defines the core types for MCP server communication, tool schemas,
 * and protocol messages according to the MCP specification.
 */

export interface MCPServer {
  id: string;
  name: string;
  command: string;
  args: string[];
  env?: Record<string, string>;
  disabled?: boolean;
  autoApprove?: string[];
  healthCheckUrl?: string;
  reconnectDelay?: number;
  maxReconnectAttempts?: number;
}

export interface MCPServerStatus {
  serverId: string;
  status: 'connected' | 'disconnected' | 'error' | 'reconnecting';
  lastConnected?: Date;
  lastError?: string;
  reconnectAttempts: number;
  tools: MCPTool[];
}

export interface MCPTool {
  name: string;
  description: string;
  inputSchema: ToolInputSchema;
  serverId: string;
  approved?: boolean;
}

export interface ToolInputSchema {
  type: 'object';
  properties: Record<string, SchemaProperty>;
  required?: string[];
}

export interface SchemaProperty {
  type: 'string' | 'number' | 'boolean' | 'array' | 'object';
  description?: string;
  enum?: any[];
  items?: SchemaProperty;
  properties?: Record<string, SchemaProperty>;
}

export interface MCPMessage {
  jsonrpc: '2.0';
  id?: string | number;
  method?: string;
  params?: any;
  result?: any;
  error?: MCPError;
}

export interface MCPError {
  code: number;
  message: string;
  data?: any;
}

export interface ToolCallRequest {
  name: string;
  arguments: Record<string, any>;
  sessionId?: string;
  userId?: string;
}

export interface ToolCallResponse {
  success: boolean;
  result?: any;
  error?: string;
  metadata: {
    executionTimeMs: number;
    serverId: string;
    toolName: string;
    timestamp: Date;
  };
}

export interface MCPClientConfig {
  servers: MCPServer[];
  defaultTimeout: number;
  maxConcurrentCalls: number;
  enableLogging: boolean;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
}

export interface ServerCapabilities {
  tools?: {
    listChanged?: boolean;
  };
  resources?: {
    subscribe?: boolean;
    listChanged?: boolean;
  };
  prompts?: {
    listChanged?: boolean;
  };
  logging?: {};
}

export interface ClientCapabilities {
  roots?: {
    listChanged?: boolean;
  };
  sampling?: {};
}

export interface InitializeRequest {
  protocolVersion: string;
  capabilities: ClientCapabilities;
  clientInfo: {
    name: string;
    version: string;
  };
}

export interface InitializeResponse {
  protocolVersion: string;
  capabilities: ServerCapabilities;
  serverInfo: {
    name: string;
    version: string;
  };
}

export type MCPEventType = 
  | 'server_connected'
  | 'server_disconnected' 
  | 'server_error'
  | 'tool_registered'
  | 'tool_called'
  | 'tool_completed'
  | 'tool_failed';

export interface MCPEvent {
  type: MCPEventType;
  serverId: string;
  timestamp: Date;
  data?: any;
}

export interface MCPClientEventEmitter {
  on(event: MCPEventType, listener: (event: MCPEvent) => void): void;
  off(event: MCPEventType, listener: (event: MCPEvent) => void): void;
  emit(event: MCPEventType, data: Omit<MCPEvent, 'type' | 'timestamp'>): void;
}