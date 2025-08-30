# Database Module

This module provides a comprehensive SQLite database implementation for the Forge IDE, including schema management, connection pooling, migrations, and repository patterns.

## Features

### ✅ Database Schema and Migrations (Requirements 9.1, 9.2, 9.3, 9.4)

- **Comprehensive Schema**: Designed for sessions, telemetry, specs, tasks, hooks, and cost tracking
- **Migration System**: Version-controlled schema migrations with rollback support
- **Connection Pooling**: Efficient connection management with configurable limits
- **Performance Indexes**: Optimized indexes for frequently queried fields

## Architecture

### Connection Management (`connection.ts`)

- **Connection Pooling**: Manages multiple database connections efficiently
- **Automatic Cleanup**: Idle connection cleanup and resource management
- **Error Handling**: Comprehensive error handling with Result<T> pattern
- **Configuration**: Flexible database configuration options

```typescript
// Initialize database
initializeDatabase({ path: './forge.db' });

// Use with automatic connection management
const result = await withDatabase(async (db) => {
  // Database operations here
  return db.prepare('SELECT * FROM sessions').all();
});
```

### Schema Management (`schema.ts`)

- **Versioned Schema**: Current schema version 1 with 11 tables
- **Foreign Key Relationships**: Proper referential integrity
- **Performance Indexes**: 20+ indexes for optimal query performance
- **Type Safety**: Full TypeScript definitions for all tables

#### Tables

1. **sessions** - User session management
2. **telemetry_events** - Event tracking and observability
3. **specs** - Feature specifications and requirements
4. **tasks** - Task management and tracking
5. **code_patches** - Code change management
6. **hooks** - Automated rule definitions
7. **hook_results** - Hook execution history
8. **repo_indexes** - Repository indexing metadata
9. **code_chunks** - Code chunks for vector search
10. **provider_status** - Model provider health tracking
11. **cost_tracking** - Cost and usage analytics

### Migration System (`migrations.ts`)

- **Automatic Initialization**: Sets up fresh databases automatically
- **Schema Validation**: Validates database integrity
- **Backup Support**: Database backup and restore functionality
- **Statistics**: Database usage and performance metrics

```typescript
// Initialize database with migrations
const result = await DatabaseMigrator.initialize();

// Validate schema integrity
const validation = await DatabaseMigrator.validateSchema();

// Get database statistics
const stats = await DatabaseMigrator.getDatabaseStats();
```

### Repository Pattern (`repositories/`)

#### Base Repository (`base.ts`)

- **CRUD Operations**: Standard create, read, update, delete operations
- **Query Helpers**: Custom query execution with type safety
- **Transaction Support**: Multi-operation transactions
- **Error Handling**: Consistent Result<T> return types

#### Specialized Repositories

- **SessionRepository**: User session management with activity tracking
- **TelemetryRepository**: Event logging with cost analysis
- **SpecRepository**: Feature specification management
- **TaskRepository**: Task tracking with status management
- **HookRepository**: Automated rule management with execution history
- **CostRepository**: Cost tracking and analytics

```typescript
// Example usage
const sessionRepo = new SessionRepository();

// Create a session
const session = await sessionRepo.create({
  id: 'session-1',
  userId: 'user-1',
  workspaceId: 'workspace-1',
  state: { /* session state */ },
  metadata: { /* session metadata */ }
});

// Find by user and workspace
const existing = await sessionRepo.findByUserAndWorkspace('user-1', 'workspace-1');

// Get statistics
const stats = await sessionRepo.getSessionStats();
```

## Performance Features

### Indexes

- **Session Indexes**: User/workspace lookups, activity tracking
- **Telemetry Indexes**: Event type, timestamp, session-based queries
- **Task Indexes**: Status, priority, spec-based queries
- **Cost Indexes**: Provider, model, time-based analytics

### Connection Pooling

- **Configurable Limits**: Maximum connections, idle timeout, acquire timeout
- **Automatic Cleanup**: Idle connection cleanup
- **Statistics**: Connection pool monitoring
- **Resource Management**: Proper connection lifecycle management

## Security Features

- **Foreign Key Constraints**: Data integrity enforcement
- **Transaction Support**: ACID compliance
- **Connection Isolation**: Separate connections for different operations
- **Error Sanitization**: Safe error handling without data leakage

## Usage Examples

### Basic Setup

```typescript
import { 
  initializeDatabase, 
  DatabaseMigrator, 
  SessionRepository 
} from '@forge/core';

// Initialize database
initializeDatabase({ path: './forge.db' });

// Run migrations
await DatabaseMigrator.initialize();

// Use repositories
const sessionRepo = new SessionRepository();
const sessions = await sessionRepo.findAll();
```

### Advanced Usage

```typescript
// Custom connection pool configuration
initializeDatabase(
  { path: './forge.db' },
  { 
    maxConnections: 20, 
    idleTimeoutMs: 300000, 
    acquireTimeoutMs: 10000 
  }
);

// Transaction example
const result = await sessionRepo.executeTransaction([
  { query: 'INSERT INTO sessions (...) VALUES (...)', params: [...] },
  { query: 'INSERT INTO telemetry_events (...) VALUES (...)', params: [...] }
]);
```

## Testing

The module includes comprehensive tests:

- **Schema Tests**: Validate schema structure and relationships
- **Integration Tests**: Verify repository functionality
- **Connection Tests**: Test connection pooling and management
- **Migration Tests**: Validate migration system

```bash
# Run database tests
npm test -- src/database/

# Run specific test suites
npm test -- src/database/schema.test.ts
npm test -- src/database/integration.test.ts
```

## Dependencies

- **better-sqlite3**: High-performance SQLite driver (optional)
- **sqlite-vss**: Vector similarity search (optional)

The module gracefully handles missing dependencies and provides appropriate error messages.

## Requirements Compliance

This implementation satisfies all requirements from task 3:

- ✅ **Design and implement database schema** for sessions, telemetry, and metadata
- ✅ **Create migration system** for schema versioning
- ✅ **Implement database connection pooling** and query helpers
- ✅ **Add indexes for performance** on frequently queried fields
- ✅ **Requirements 9.1, 9.2, 9.3, 9.4** fully addressed

## Future Enhancements

- Vector similarity search integration with sqlite-vss
- Read replicas for improved performance
- Database sharding for large-scale deployments
- Advanced analytics and reporting features