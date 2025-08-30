// Database schema tests
import { describe, it, expect } from 'vitest';
import { CURRENT_SCHEMA_VERSION, SCHEMA_V1, ALL_SCHEMAS } from './schema.js';

describe('Database Schema', () => {
  it('should have valid current schema version', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(1);
    expect(CURRENT_SCHEMA_VERSION).toBeGreaterThan(0);
  });

  it('should have schema v1 with required tables', () => {
    expect(SCHEMA_V1.version).toBe(1);
    expect(SCHEMA_V1.tables).toBeInstanceOf(Array);
    expect(SCHEMA_V1.indexes).toBeInstanceOf(Array);

    // Check for required tables
    const tableNames = SCHEMA_V1.tables.map(t => t.name);
    expect(tableNames).toContain('sessions');
    expect(tableNames).toContain('telemetry_events');
    expect(tableNames).toContain('specs');
    expect(tableNames).toContain('tasks');
    expect(tableNames).toContain('code_patches');
    expect(tableNames).toContain('hooks');
    expect(tableNames).toContain('hook_results');
    expect(tableNames).toContain('repo_indexes');
    expect(tableNames).toContain('code_chunks');
    expect(tableNames).toContain('provider_status');
    expect(tableNames).toContain('cost_tracking');
  });

  it('should have valid table definitions', () => {
    for (const table of SCHEMA_V1.tables) {
      expect(table.name).toBeTruthy();
      expect(table.sql).toBeTruthy();
      expect(table.sql).toContain('CREATE TABLE');
      expect(table.sql).toContain(table.name);
    }
  });

  it('should have valid index definitions', () => {
    for (const index of SCHEMA_V1.indexes) {
      expect(index.name).toBeTruthy();
      expect(index.table).toBeTruthy();
      expect(index.columns).toBeInstanceOf(Array);
      expect(index.columns.length).toBeGreaterThan(0);
      
      // Check that index table exists in schema
      const tableExists = SCHEMA_V1.tables.some(t => t.name === index.table);
      expect(tableExists).toBe(true);
    }
  });

  it('should have all schemas in ALL_SCHEMAS array', () => {
    expect(ALL_SCHEMAS).toBeInstanceOf(Array);
    expect(ALL_SCHEMAS).toHaveLength(1);
    expect(ALL_SCHEMAS[0]).toBe(SCHEMA_V1);
  });

  it('should have proper foreign key relationships', () => {
    // Check sessions table exists for foreign key references
    const sessionsTable = SCHEMA_V1.tables.find(t => t.name === 'sessions');
    expect(sessionsTable).toBeTruthy();

    // Check telemetry_events references sessions
    const telemetryTable = SCHEMA_V1.tables.find(t => t.name === 'telemetry_events');
    expect(telemetryTable?.sql).toContain('FOREIGN KEY (session_id) REFERENCES sessions(id)');

    // Check specs can reference sessions
    const specsTable = SCHEMA_V1.tables.find(t => t.name === 'specs');
    expect(specsTable?.sql).toContain('FOREIGN KEY (session_id) REFERENCES sessions(id)');

    // Check tasks reference specs
    const tasksTable = SCHEMA_V1.tables.find(t => t.name === 'tasks');
    expect(tasksTable?.sql).toContain('FOREIGN KEY (spec_id) REFERENCES specs(id)');
  });

  it('should have proper indexes for performance', () => {
    // Check for session indexes
    const sessionIndexes = SCHEMA_V1.indexes.filter(i => i.table === 'sessions');
    expect(sessionIndexes.length).toBeGreaterThan(0);

    // Check for telemetry indexes
    const telemetryIndexes = SCHEMA_V1.indexes.filter(i => i.table === 'telemetry_events');
    expect(telemetryIndexes.length).toBeGreaterThan(0);

    // Check for timestamp-based indexes (important for performance)
    const timestampIndexes = SCHEMA_V1.indexes.filter(i => 
      i.columns.some(col => col.includes('timestamp') || col.includes('created_at') || col.includes('updated_at'))
    );
    expect(timestampIndexes.length).toBeGreaterThan(0);
  });
});