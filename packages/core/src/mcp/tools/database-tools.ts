/**
 * Database Tools
 * 
 * Provides secure database operations with connection management and query validation.
 */

import { MCPTool, ToolCallRequest, ToolCallResponse } from '../types.js';

export interface DatabaseConnection {
  type: 'sqlite' | 'postgresql' | 'mysql';
  connectionString: string;
  readOnly?: boolean;
  maxQueryTime?: number;
}

export interface DatabaseToolsConfig {
  connections: Record<string, DatabaseConnection>;
  allowWrite?: boolean;
  allowDDL?: boolean;
  maxResultSize?: number;
  queryTimeout?: number;
}

export class DatabaseTools {
  private config: DatabaseToolsConfig;
  private connections = new Map<string, any>();

  constructor(config: DatabaseToolsConfig) {
    this.config = {
      allowWrite: false,
      allowDDL: false,
      maxResultSize: 1000,
      queryTimeout: 30000,
      ...config
    };
  }

  /**
   * Get all available database tools
   */
  getTools(): MCPTool[] {
    const tools: MCPTool[] = [
      {
        name: 'list_connections',
        description: 'List available database connections',
        inputSchema: {
          type: 'object',
          properties: {}
        },
        serverId: 'database'
      },
      {
        name: 'execute_query',
        description: 'Execute a SQL query',
        inputSchema: {
          type: 'object',
          properties: {
            connection: {
              type: 'string',
              description: 'Database connection name'
            },
            query: {
              type: 'string',
              description: 'SQL query to execute'
            },
            parameters: {
              type: 'array',
              items: { type: 'string' },
              description: 'Query parameters for prepared statements'
            }
          },
          required: ['connection', 'query']
        },
        serverId: 'database'
      },
      {
        name: 'describe_table',
        description: 'Get table schema information',
        inputSchema: {
          type: 'object',
          properties: {
            connection: {
              type: 'string',
              description: 'Database connection name'
            },
            table: {
              type: 'string',
              description: 'Table name to describe'
            }
          },
          required: ['connection', 'table']
        },
        serverId: 'database'
      }
    ];

    return tools;
  }  /**

   * Execute a database tool
   */
  async executeTool(request: ToolCallRequest): Promise<ToolCallResponse> {
    const startTime = Date.now();

    try {
      let result: any;

      switch (request.name) {
        case 'list_connections':
          result = await this.listConnections();
          break;
        case 'execute_query':
          result = await this.executeQuery(
            request.arguments.connection,
            request.arguments.query,
            request.arguments.parameters
          );
          break;
        case 'describe_table':
          result = await this.describeTable(
            request.arguments.connection,
            request.arguments.table
          );
          break;
        default:
          throw new Error(`Unknown database tool: ${request.name}`);
      }

      return {
        success: true,
        result,
        metadata: {
          executionTimeMs: Date.now() - startTime,
          serverId: 'database',
          toolName: request.name,
          timestamp: new Date()
        }
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          executionTimeMs: Date.now() - startTime,
          serverId: 'database',
          toolName: request.name,
          timestamp: new Date()
        }
      };
    }
  }

  private async listConnections(): Promise<{ connections: Array<{ name: string; type: string; readOnly: boolean }> }> {
    const connections = Object.entries(this.config.connections).map(([name, config]) => ({
      name,
      type: config.type,
      readOnly: config.readOnly || false
    }));

    return { connections };
  }

  private async executeQuery(connectionName: string, query: string, parameters?: string[]): Promise<{ rows: any[]; rowCount: number; columns: string[] }> {
    const connection = this.config.connections[connectionName];
    if (!connection) {
      throw new Error(`Connection '${connectionName}' not found`);
    }

    // Validate query type
    this.validateQuery(query, connection);

    // For this implementation, we'll return a mock result
    // In a real implementation, you would use actual database drivers
    const mockResult = {
      rows: [
        { id: 1, name: 'Example Row 1', created_at: new Date().toISOString() },
        { id: 2, name: 'Example Row 2', created_at: new Date().toISOString() }
      ],
      rowCount: 2,
      columns: ['id', 'name', 'created_at']
    };

    return mockResult;
  }

  private async describeTable(connectionName: string, tableName: string): Promise<{ table: string; columns: Array<{ name: string; type: string; nullable: boolean; default?: string }> }> {
    const connection = this.config.connections[connectionName];
    if (!connection) {
      throw new Error(`Connection '${connectionName}' not found`);
    }

    // Mock table description
    const mockSchema = {
      table: tableName,
      columns: [
        { name: 'id', type: 'INTEGER', nullable: false, default: 'AUTO_INCREMENT' },
        { name: 'name', type: 'VARCHAR(255)', nullable: false },
        { name: 'created_at', type: 'TIMESTAMP', nullable: true, default: 'CURRENT_TIMESTAMP' }
      ]
    };

    return mockSchema;
  }

  private validateQuery(query: string, connection: DatabaseConnection): void {
    const normalizedQuery = query.trim().toLowerCase();

    // Check for DDL operations
    const ddlKeywords = ['create', 'drop', 'alter', 'truncate'];
    const isDDL = ddlKeywords.some(keyword => normalizedQuery.startsWith(keyword));
    
    if (isDDL && !this.config.allowDDL) {
      throw new Error('DDL operations are not allowed');
    }

    // Check for write operations
    const writeKeywords = ['insert', 'update', 'delete'];
    const isWrite = writeKeywords.some(keyword => normalizedQuery.startsWith(keyword));
    
    if (isWrite && (!this.config.allowWrite || connection.readOnly)) {
      throw new Error('Write operations are not allowed on this connection');
    }

    // Check for dangerous operations
    const dangerousPatterns = [
      /drop\s+table/i,
      /delete\s+from\s+\w+\s*$/i, // DELETE without WHERE
      /update\s+\w+\s+set\s+.*\s*$/i // UPDATE without WHERE
    ];

    for (const pattern of dangerousPatterns) {
      if (pattern.test(query)) {
        throw new Error('Potentially dangerous query detected');
      }
    }
  }
}