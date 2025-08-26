# Forge Technical Design Document

## Overview

Forge is a model-agnostic agentic IDE built as a VS Code extension with a local orchestration service. The architecture follows a microservices pattern with clear separation between UI, orchestration, execution, and storage layers. The system prioritizes security, observability, and extensibility while maintaining a smooth developer experience.

## Architecture

### High-Level Architecture

```mermaid
C4Context
    title System Context Diagram for Forge

    Person(developer, "Developer", "Uses Forge to build software")
    System(forge, "Forge IDE", "AI-powered development environment")

    System_Ext(llm_providers, "LLM Providers", "Anthropic, OpenAI, Google, etc.")
    System_Ext(git_hosting, "Git Hosting", "GitHub, GitLab, etc.")
    System_Ext(mcp_servers, "MCP Servers", "External tools and services")
    System_Ext(containers, "Container Runtime", "Docker/Podman")

    Rel(developer, forge, "Uses")
    Rel(forge, llm_providers, "API calls")
    Rel(forge, git_hosting, "Git operations")
    Rel(forge, mcp_servers, "Tool calls")
    Rel(forge, containers, "Sandboxed execution")
```

### Container Architecture

```mermaid
C4Container
    title Container Diagram for Forge

    Container(vscode_ext, "VS Code Extension", "TypeScript", "User interface and IDE integration")
    Container(orchestrator, "Orchestrator Service", "Node.js/TypeScript", "Core business logic and coordination")
    Container(indexer, "Indexing Worker", "Node.js/TypeScript", "Repository analysis and search")
    Container(sandbox_runner, "Sandbox Runner", "Node.js/TypeScript", "Container orchestration")

    ContainerDb(sqlite_db, "SQLite Database", "SQLite", "Metadata, sessions, telemetry")
    ContainerDb(vector_store, "Vector Store", "sqlite-vss", "Code embeddings")
    ContainerDb(file_cache, "File Cache", "File System", "Temporary files and artifacts")

    Container_Ext(docker, "Docker Engine", "Container Runtime", "Isolated execution environment")

    Rel(vscode_ext, orchestrator, "gRPC/HTTP")
    Rel(orchestrator, indexer, "Message Queue")
    Rel(orchestrator, sandbox_runner, "HTTP API")
    Rel(orchestrator, sqlite_db, "SQL queries")
    Rel(indexer, vector_store, "Vector operations")
    Rel(indexer, file_cache, "File I/O")
    Rel(sandbox_runner, docker, "Container API")
```

### Component Architecture

```mermaid
C4Component
    title Component Diagram for Orchestrator Service

    Component(spec_engine, "Spec Engine", "TypeScript", "Requirements, design, task generation")
    Component(plan_engine, "Plan Engine", "TypeScript", "Task planning and dependency resolution")
    Component(edit_engine, "Edit Engine", "TypeScript", "Safe patch generation")
    Component(verify_engine, "Verify Engine", "TypeScript", "Testing and validation")
    Component(context_engine, "Context Engine", "TypeScript", "Code search and retrieval")
    Component(hooks_engine, "Hooks Engine", "TypeScript", "Automated rule execution")

    Component(model_router, "Model Router", "TypeScript", "LLM provider routing and fallback")
    Component(mcp_client, "MCP Client", "TypeScript", "Tool integration")
    Component(telemetry, "Telemetry", "TypeScript", "Metrics and observability")

    ComponentDb(providers, "Model Providers", "TypeScript", "Anthropic, OpenAI, Google, etc.")
    ComponentDb(tools, "Tool Registry", "TypeScript", "FS, Git, Build, Test tools")

    Rel(spec_engine, model_router, "LLM calls")
    Rel(plan_engine, context_engine, "Code analysis")
    Rel(edit_engine, verify_engine, "Validation")
    Rel(hooks_engine, mcp_client, "Tool calls")
    Rel(model_router, providers, "Provider selection")
    Rel(mcp_client, tools, "Tool execution")
    Rel_Back(telemetry, spec_engine, "Metrics collection")
```

## Components and Interfaces

### Core Modules

#### Spec Engine (`core/spec`)

Responsible for generating requirements, design documents, and task graphs from user prompts.

```typescript
interface SpecEngine {
  generateRequirements(prompt: string, context: RepoContext): Promise<RequirementsDoc>;
  generateDesign(requirements: RequirementsDoc, context: RepoContext): Promise<DesignDoc>;
  generateTasks(design: DesignDoc, context: RepoContext): Promise<TaskGraph>;
}

interface RequirementsDoc {
  introduction: string;
  requirements: UserStory[];
  metadata: SpecMetadata;
}

interface DesignDoc {
  overview: string;
  architecture: ArchitectureSection;
  components: ComponentSpec[];
  diagrams: DiagramSpec[];
  dataModels: DataModelSpec[];
  errorHandling: ErrorHandlingSpec;
  testingStrategy: TestingStrategySpec;
}

interface TaskGraph {
  tasks: Task[];
  dependencies: TaskDependency[];
  estimates: TaskEstimate[];
  modelPolicies: ModelPolicy[];
}
```

#### Model Router (`core/models`)

Handles LLM provider selection, routing, and fallback logic.

```typescript
interface ModelRouter {
  route(request: ModelRequest): Promise<ModelResponse>;
  registerProvider(provider: LLMProvider): void;
  setPolicy(policy: ModelPolicy): void;
}

interface LLMProvider {
  readonly name: string;
  readonly supportsToolUse: boolean;
  readonly supportsJSON: boolean;
  chat(messages: ModelMessage[], opts: ChatOptions): Promise<ChatResponse>;
}

interface ModelPolicy {
  taskType: string;
  primaryModel: string;
  fallbackModels: string[];
  constraints: {
    maxTokens?: number;
    timeoutMs?: number;
    costBudgetUSD?: number;
  };
}
```

#### Context Engine (`core/context`)

Provides intelligent code search and context retrieval.

```typescript
interface ContextEngine {
  indexRepository(repoPath: string): Promise<RepoIndex>;
  search(query: SearchQuery): Promise<SearchResult[]>;
  getContext(files: string[], maxTokens: number): Promise<ContextChunk[]>;
}

interface RepoIndex {
  symbols: SymbolIndex;
  embeddings: VectorIndex;
  dependencies: DependencyGraph;
  lastUpdated: Date;
}

interface SearchQuery {
  text?: string;
  regex?: string;
  filePattern?: string;
  symbolType?: string;
  semantic?: boolean;
}
```

#### Edit Engine (`core/edit`)

Generates safe, reviewable code patches.

```typescript
interface EditEngine {
  generatePatch(task: Task, context: ContextChunk[]): Promise<CodePatch>;
  validatePatch(patch: CodePatch): Promise<ValidationResult>;
  applyPatch(patch: CodePatch, branch: string): Promise<PatchResult>;
}

interface CodePatch {
  files: FilePatch[];
  summary: string;
  risks: string[];
  testPlan: string;
  metadata: PatchMetadata;
}

interface FilePatch {
  path: string;
  diff: string;
  changeType: 'create' | 'modify' | 'delete';
  hunks: DiffHunk[];
}
```

#### Hooks Engine (`core/hooks`)

Manages automated rules and triggers.

```typescript
interface HooksEngine {
  registerHook(hook: Hook): void;
  evaluateTriggers(event: RepoEvent): Promise<Hook[]>;
  executeHook(hook: Hook, context: HookContext): Promise<HookResult>;
}

interface Hook {
  id: string;
  name: string;
  trigger: HookTrigger;
  actions: HookAction[];
  guardrails: HookGuardrails;
}

interface HookTrigger {
  event: 'commit' | 'test_failure' | 'pr_created' | 'doc_drift';
  conditions: TriggerCondition[];
}
```

### Data Models

#### Session Management

```typescript
interface Session {
  id: string;
  userId: string;
  workspaceId: string;
  createdAt: Date;
  lastActiveAt: Date;
  state: SessionState;
}

interface SessionState {
  currentSpec?: string;
  activeTask?: string;
  modelPreferences: ModelPreferences;
  contextWindow: ContextWindow;
}
```

#### Telemetry and Observability

```typescript
interface TelemetryEvent {
  id: string;
  sessionId: string;
  timestamp: Date;
  eventType: string;
  data: Record<string, any>;
  costs: CostBreakdown;
  performance: PerformanceMetrics;
}

interface CostBreakdown {
  inputTokens: number;
  outputTokens: number;
  costUSD: number;
  model: string;
  provider: string;
}
```

## Error Handling

### Error Categories

1. **Model Errors**: API failures, rate limits, timeouts
2. **Validation Errors**: Invalid patches, test failures, lint errors
3. **System Errors**: Container failures, file system issues
4. **Security Errors**: Secret detection, permission violations

### Error Handling Strategy

```mermaid
sequenceDiagram
    participant User
    participant Orchestrator
    participant ModelRouter
    participant Provider
    participant Fallback

    User->>Orchestrator: Execute task
    Orchestrator->>ModelRouter: Route request
    ModelRouter->>Provider: Primary model call
    Provider-->>ModelRouter: Error (timeout/rate limit)
    ModelRouter->>Fallback: Fallback model call
    Fallback-->>ModelRouter: Success
    ModelRouter-->>Orchestrator: Response
    Orchestrator-->>User: Result with fallback notice
```

### Retry and Fallback Logic

- **Exponential backoff** for rate limits and temporary failures
- **Model fallback** based on capability requirements
- **Context reduction** for token limit errors
- **Graceful degradation** when all models fail

## Testing Strategy

### Unit Testing

- **Core modules**: 90%+ coverage for spec, edit, context engines
- **Model adapters**: Mock-based testing with real API contract validation
- **Hooks engine**: Rule evaluation and action execution testing

### Integration Testing

- **End-to-end workflows**: Prompt → spec → implementation → PR
- **Model provider integration**: Real API calls with test accounts
- **Container orchestration**: Sandbox creation and cleanup
- **VS Code extension**: Webview and command integration

### Security Testing

- **Secret detection**: Ensure tokens are masked in all outputs
- **Sandbox isolation**: Verify container security boundaries
- **Input validation**: Test against malicious prompts and code injection

### Performance Testing

- **Large repository indexing**: Test with repos up to 100k files
- **Context retrieval**: Sub-second search response times
- **Model routing**: Latency and throughput under load

## Deployment Architecture

### Local Development

```mermaid
graph TB
    subgraph "Developer Machine"
        VSCode[VS Code + Extension]
        Orchestrator[Orchestrator Service]
        Docker[Docker Engine]
        SQLite[(SQLite DB)]

        VSCode --> Orchestrator
        Orchestrator --> Docker
        Orchestrator --> SQLite
    end

    subgraph "External Services"
        Anthropic[Anthropic API]
        OpenAI[OpenAI API]
        GitHub[GitHub API]
    end

    Orchestrator --> Anthropic
    Orchestrator --> OpenAI
    Orchestrator --> GitHub
```

### Security Boundaries

- **Process isolation**: Extension, orchestrator, and containers run in separate processes
- **Network isolation**: Containers have no network access by default
- **File system isolation**: Sandboxes use temporary directories with cleanup
- **Secret isolation**: Environment variables and config files are never exposed to models

## Scalability Considerations

### Performance Optimization

- **Incremental indexing**: Only re-index changed files
- **Context caching**: Cache frequently accessed code snippets
- **Model response caching**: Cache responses for identical requests
- **Parallel execution**: Run independent tasks concurrently

### Resource Management

- **Memory limits**: Container memory limits based on task type
- **Token budgets**: Per-task and per-session token limits
- **Concurrent limits**: Maximum parallel model requests and containers
- **Cleanup policies**: Automatic cleanup of old sessions and artifacts

This design provides a robust, secure, and extensible foundation for Forge while maintaining the flexibility to adapt to different development workflows and requirements.
