// Database schema definitions
import type { Database } from 'better-sqlite3';

export interface DatabaseSchema {
  version: number;
  tables: TableDefinition[];
  indexes: IndexDefinition[];
}

export interface TableDefinition {
  name: string;
  sql: string;
}

export interface IndexDefinition {
  name: string;
  table: string;
  columns: string[];
  unique?: boolean;
}

// Current schema version
export const CURRENT_SCHEMA_VERSION = 1;

// Schema definition for version 1
export const SCHEMA_V1: DatabaseSchema = {
  version: 1,
  tables: [
    // Sessions table
    {
      name: 'sessions',
      sql: `
        CREATE TABLE sessions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          workspace_id TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          last_active_at INTEGER NOT NULL,
          state_json TEXT NOT NULL,
          metadata_json TEXT NOT NULL,
          UNIQUE(user_id, workspace_id)
        )
      `
    },
    
    // Telemetry events table
    {
      name: 'telemetry_events',
      sql: `
        CREATE TABLE telemetry_events (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL,
          timestamp INTEGER NOT NULL,
          event_type TEXT NOT NULL,
          data_json TEXT NOT NULL,
          costs_json TEXT NOT NULL,
          performance_json TEXT NOT NULL,
          context_json TEXT NOT NULL,
          FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
        )
      `
    },
    
    // Specs metadata table
    {
      name: 'specs',
      sql: `
        CREATE TABLE specs (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          version TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          author TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('draft', 'approved', 'implemented')),
          session_id TEXT,
          requirements_json TEXT,
          design_json TEXT,
          tasks_json TEXT,
          FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE SET NULL
        )
      `
    },
    
    // Tasks table
    {
      name: 'tasks',
      sql: `
        CREATE TABLE tasks (
          id TEXT PRIMARY KEY,
          spec_id TEXT NOT NULL,
          title TEXT NOT NULL,
          description TEXT NOT NULL,
          type TEXT NOT NULL CHECK (type IN ('implementation', 'testing', 'documentation', 'refactoring')),
          status TEXT NOT NULL CHECK (status IN ('not_started', 'in_progress', 'completed', 'blocked')),
          priority TEXT NOT NULL CHECK (priority IN ('low', 'medium', 'high', 'critical')),
          estimated_hours REAL NOT NULL,
          actual_hours REAL,
          assigned_model TEXT,
          requirements_json TEXT NOT NULL,
          dependencies_json TEXT NOT NULL,
          artifacts_json TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          completed_at INTEGER,
          FOREIGN KEY (spec_id) REFERENCES specs(id) ON DELETE CASCADE
        )
      `
    },
    
    // Code patches table
    {
      name: 'code_patches',
      sql: `
        CREATE TABLE code_patches (
          id TEXT PRIMARY KEY,
          task_id TEXT NOT NULL,
          author TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          branch TEXT NOT NULL,
          commit_message TEXT NOT NULL,
          review_status TEXT NOT NULL CHECK (review_status IN ('pending', 'approved', 'rejected')),
          files_json TEXT NOT NULL,
          summary TEXT NOT NULL,
          risks_json TEXT NOT NULL,
          test_plan TEXT NOT NULL,
          validation_json TEXT NOT NULL,
          FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
        )
      `
    },
    
    // Hooks table
    {
      name: 'hooks',
      sql: `
        CREATE TABLE hooks (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          description TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 1,
          trigger_json TEXT NOT NULL,
          actions_json TEXT NOT NULL,
          guardrails_json TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          last_triggered INTEGER,
          trigger_count INTEGER NOT NULL DEFAULT 0,
          success_count INTEGER NOT NULL DEFAULT 0,
          failure_count INTEGER NOT NULL DEFAULT 0
        )
      `
    },
    
    // Hook execution results table
    {
      name: 'hook_results',
      sql: `
        CREATE TABLE hook_results (
          id TEXT PRIMARY KEY,
          hook_id TEXT NOT NULL,
          triggered_at INTEGER NOT NULL,
          success INTEGER NOT NULL,
          duration INTEGER NOT NULL,
          costs_json TEXT NOT NULL,
          errors_json TEXT NOT NULL,
          actions_json TEXT NOT NULL,
          FOREIGN KEY (hook_id) REFERENCES hooks(id) ON DELETE CASCADE
        )
      `
    },
    
    // Repository indexes table
    {
      name: 'repo_indexes',
      sql: `
        CREATE TABLE repo_indexes (
          id TEXT PRIMARY KEY,
          repo_path TEXT NOT NULL UNIQUE,
          symbols_json TEXT NOT NULL,
          dependencies_json TEXT NOT NULL,
          last_updated INTEGER NOT NULL,
          file_count INTEGER NOT NULL,
          total_size INTEGER NOT NULL
        )
      `
    },
    
    // Code chunks for vector search
    {
      name: 'code_chunks',
      sql: `
        CREATE TABLE code_chunks (
          id TEXT PRIMARY KEY,
          repo_id TEXT NOT NULL,
          file_path TEXT NOT NULL,
          start_line INTEGER NOT NULL,
          end_line INTEGER NOT NULL,
          content TEXT NOT NULL,
          language TEXT NOT NULL,
          symbols_json TEXT NOT NULL,
          embedding BLOB,
          created_at INTEGER NOT NULL,
          FOREIGN KEY (repo_id) REFERENCES repo_indexes(id) ON DELETE CASCADE
        )
      `
    },
    
    // Model provider status table
    {
      name: 'provider_status',
      sql: `
        CREATE TABLE provider_status (
          provider_name TEXT PRIMARY KEY,
          available INTEGER NOT NULL DEFAULT 1,
          latency REAL NOT NULL DEFAULT 0,
          error_rate REAL NOT NULL DEFAULT 0,
          last_error TEXT,
          rate_limit_remaining INTEGER,
          last_updated INTEGER NOT NULL
        )
      `
    },
    
    // Cost tracking table
    {
      name: 'cost_tracking',
      sql: `
        CREATE TABLE cost_tracking (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL,
          task_id TEXT,
          provider TEXT NOT NULL,
          model TEXT NOT NULL,
          input_tokens INTEGER NOT NULL,
          output_tokens INTEGER NOT NULL,
          cost_usd REAL NOT NULL,
          timestamp INTEGER NOT NULL,
          task_type TEXT,
          FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE,
          FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL
        )
      `
    }
  ],
  
  indexes: [
    // Session indexes
    { name: 'idx_sessions_user_workspace', table: 'sessions', columns: ['user_id', 'workspace_id'], unique: true },
    { name: 'idx_sessions_last_active', table: 'sessions', columns: ['last_active_at'] },
    
    // Telemetry indexes
    { name: 'idx_telemetry_session_timestamp', table: 'telemetry_events', columns: ['session_id', 'timestamp'] },
    { name: 'idx_telemetry_event_type', table: 'telemetry_events', columns: ['event_type'] },
    { name: 'idx_telemetry_timestamp', table: 'telemetry_events', columns: ['timestamp'] },
    
    // Specs indexes
    { name: 'idx_specs_status', table: 'specs', columns: ['status'] },
    { name: 'idx_specs_session', table: 'specs', columns: ['session_id'] },
    { name: 'idx_specs_updated', table: 'specs', columns: ['updated_at'] },
    
    // Tasks indexes
    { name: 'idx_tasks_spec_status', table: 'tasks', columns: ['spec_id', 'status'] },
    { name: 'idx_tasks_status', table: 'tasks', columns: ['status'] },
    { name: 'idx_tasks_priority', table: 'tasks', columns: ['priority'] },
    { name: 'idx_tasks_updated', table: 'tasks', columns: ['updated_at'] },
    
    // Code patches indexes
    { name: 'idx_patches_task', table: 'code_patches', columns: ['task_id'] },
    { name: 'idx_patches_status', table: 'code_patches', columns: ['review_status'] },
    { name: 'idx_patches_created', table: 'code_patches', columns: ['created_at'] },
    
    // Hooks indexes
    { name: 'idx_hooks_enabled', table: 'hooks', columns: ['enabled'] },
    { name: 'idx_hooks_last_triggered', table: 'hooks', columns: ['last_triggered'] },
    
    // Hook results indexes
    { name: 'idx_hook_results_hook_triggered', table: 'hook_results', columns: ['hook_id', 'triggered_at'] },
    { name: 'idx_hook_results_success', table: 'hook_results', columns: ['success'] },
    
    // Repository indexes
    { name: 'idx_repo_indexes_updated', table: 'repo_indexes', columns: ['last_updated'] },
    
    // Code chunks indexes
    { name: 'idx_code_chunks_repo_file', table: 'code_chunks', columns: ['repo_id', 'file_path'] },
    { name: 'idx_code_chunks_language', table: 'code_chunks', columns: ['language'] },
    
    // Provider status indexes
    { name: 'idx_provider_status_available', table: 'provider_status', columns: ['available'] },
    { name: 'idx_provider_status_updated', table: 'provider_status', columns: ['last_updated'] },
    
    // Cost tracking indexes
    { name: 'idx_cost_session_timestamp', table: 'cost_tracking', columns: ['session_id', 'timestamp'] },
    { name: 'idx_cost_provider_model', table: 'cost_tracking', columns: ['provider', 'model'] },
    { name: 'idx_cost_task', table: 'cost_tracking', columns: ['task_id'] },
    { name: 'idx_cost_timestamp', table: 'cost_tracking', columns: ['timestamp'] }
  ]
};

// All schema versions (for migrations)
export const ALL_SCHEMAS: DatabaseSchema[] = [
  SCHEMA_V1
];