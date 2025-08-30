# Implementation Plan

- [x] 1. Project Foundation and Core Infrastructure
  - Set up monorepo structure with TypeScript, ESLint, and build tooling
  - Create package.json files for all services and packages
  - Configure shared TypeScript configuration and build scripts
  - Set up CI/CD pipeline with linting, type checking, and testing
  - _Requirements: All requirements depend on solid foundation_

- [x] 2. Core Type Definitions and Interfaces
  - Define core TypeScript interfaces for ModelMessage, ToolDef, LLM provider contract
  - Create types for SpecEngine, ContextEngine, EditEngine interfaces
  - Implement data models for Session, TelemetryEvent, CodePatch, TaskGraph
  - Create error types and result wrapper types for consistent error handling
  - _Requirements: 2.1, 2.2, 2.3, 9.1, 9.2_

- [x] 3. SQLite Database Schema and Migrations
  - Design and implement database schema for sessions, telemetry, and metadata
  - Create migration system for schema versioning
  - Implement database connection pooling and query helpers
  - Add indexes for performance on frequently queried fields
  - _Requirements: 9.1, 9.2, 9.3, 9.4_

- [x] 4. Model Provider Adapters
- [x] 4.1 Implement Anthropic Claude adapter
  - Create AnthropicProvider class implementing LLM interface
  - Handle API authentication, request formatting, and response parsing
  - Implement tool use support and JSON mode for Claude
  - Add error handling for rate limits, timeouts, and API errors
  - Write unit tests with mocked API responses
  - _Requirements: 2.1, 2.2, 2.5_

- [x] 4.2 Implement OpenAI adapter
  - Create OpenAIProvider class with GPT-4 and O3 model support
  - Handle streaming responses and tool calling
  - Implement cost tracking and token counting
  - Add retry logic with exponential backoff
  - Write unit tests covering all model variants
  - _Requirements: 2.1, 2.2, 2.5_

- [x] 4.3 Implement Google Gemini adapter
  - Create GoogleProvider class for Gemini models
  - Handle Google's specific API format and authentication
  - Implement JSON mode and function calling
  - Add proper error mapping from Google API errors
  - Write unit tests with mock responses
  - _Requirements: 2.1, 2.2, 2.5_

- [x] 4.4 Implement Ollama local model adapter
  - Create OllamaProvider class for local model execution
  - Handle local API communication and model management
  - Implement model availability checking and error handling
  - Add support for custom model configurations
  - Write integration tests with actual Ollama instance
  - _Requirements: 2.1, 2.2, 2.5_

- [x] 5. Model Router and Policy Engine
  - Implement ModelRouter class with provider registration and selection logic
  - Create policy-based routing system for task types and constraints
  - Implement fallback logic with exponential backoff and circuit breakers
  - Add cost tracking and budget enforcement per task and session
  - Create configuration system for model policies and preferences
  - Write unit tests for routing decisions and fallback scenarios
  - _Requirements: 2.2, 2.3, 2.4, 2.5, 9.1, 9.5_

- [-] 6. Repository Indexing and Context Engine
- [x] 6.1 Implement file system crawler and watcher
  - Create file system crawler that respects .gitignore and custom ignore patterns
  - Implement file watcher for incremental updates
  - Add support for language detection and file type classification
  - Handle large repositories with efficient batching
  - Write tests for various repository structures and edge cases
  - _Requirements: 4.1, 4.2, 4.6_

- [x] 6.2 Implement AST parsing with tree-sitter
  - Integrate tree-sitter parsers for major languages (TypeScript, Python, Java, Go, Rust)
  - Extract symbols, functions, classes, and imports from AST
  - Build symbol index with cross-references and dependencies
  - Implement incremental parsing for changed files
  - Write tests for symbol extraction accuracy across languages
  - _Requirements: 4.1, 4.2, 4.3_

- [x] 6.3 Implement vector embeddings and semantic search
  - Set up sqlite-vss for vector storage and similarity search
  - Implement code chunking strategy that respects language boundaries
  - Generate embeddings for code chunks using appropriate models
  - Create hybrid search combining keyword, AST, and semantic search
  - Add recency and locality boosting for search relevance
  - Write tests for search accuracy and performance
  - _Requirements: 4.1, 4.2, 4.3, 4.4_

- [x] 6.4 Implement context retrieval and citation system
  - Create context window management with token counting
  - Implement citation system with file paths and line ranges
  - Add context prioritization based on relevance and recency
  - Create context chunking that maintains code coherence
  - Implement "Open file" and "Preview diff" functionality
  - Write tests for context quality and citation accuracy
  - _Requirements: 4.3, 4.4, 4.5, 4.6_

- [x] 7. Spec Engine Implementation
- [x] 7.1 Implement requirements generation
  - Create prompt templates for requirements extraction from user input
  - Implement EARS format generation for acceptance criteria
  - Add user story generation with proper role/want/benefit structure
  - Create validation for requirements completeness and clarity
  - Write tests for requirements quality across different input types
  - _Requirements: 1.1, 1.2_

- [x] 7.2 Implement design document generation
  - Create design document templates with architecture sections
  - Implement Mermaid diagram generation for C4 and sequence diagrams
  - Add component specification and interface definition generation
  - Create data model and error handling strategy generation
  - Write tests for design document completeness and accuracy
  - _Requirements: 1.2, 1.3_

- [x] 7.3 Implement task graph generation
  - Create task breakdown logic that converts design into actionable steps
  - Implement dependency analysis and task ordering
  - Add effort estimation and model policy assignment per task
  - Create task validation to ensure all requirements are covered
  - Write tests for task graph completeness and logical ordering
  - _Requirements: 1.3, 1.4, 2.4_

- [x] 8. Safe Code Editing Engine
- [x] 8.1 Implement patch generation system
  - Create AST-aware code modification that generates minimal diffs
  - Implement unified diff format generation with proper context
  - Add change impact analysis and risk assessment
  - Create patch validation to ensure syntactic correctness
  - Write tests for patch quality and minimality across languages
  - _Requirements: 3.1, 3.2, 3.4_

- [x] 8.2 Implement branch and PR management
  - Create Git integration for branch creation and management
  - Implement PR creation with summaries, risks, and test results
  - Add commit message generation with task references
  - Create branch cleanup and merge conflict detection
  - Write tests for Git operations and PR formatting
  - _Requirements: 3.2, 3.4, 3.6_

- [x] 8.3 Implement code validation pipeline
  - Create linting integration for multiple languages and tools
  - Implement type checking for TypeScript, Python, and other typed languages
  - Add syntax validation and compilation checks
  - Create validation result aggregation and reporting
  - Write tests for validation accuracy and error reporting
  - _Requirements: 3.3, 3.5_

- [x] 9. Sandbox Runner and Container Orchestration
- [x] 9.1 Implement container management
  - Create Docker/Podman integration for container lifecycle management
  - Implement container image selection based on language and framework
  - Add resource limits (CPU, memory, disk) and timeout enforcement
  - Create container cleanup and garbage collection
  - Write tests for container creation, execution, and cleanup
  - _Requirements: 7.1, 7.2, 7.4_

- [x] 9.2 Implement sandboxed test execution
  - Create test runner integration for major frameworks (Jest, pytest, JUnit, etc.)
  - Implement test result parsing and reporting
  - Add coverage collection and analysis
  - Create test failure analysis and remediation suggestions
  - Write tests for test execution accuracy and result parsing
  - _Requirements: 3.3, 3.5, 7.1_

- [x] 9.3 Implement network and security isolation
  - Configure container networking with egress disabled by default
  - Implement opt-in network access with user approval
  - Add file system isolation and temporary directory management
  - Create secret detection and environment variable sanitization
  - Write security tests for isolation effectiveness
  - _Requirements: 7.2, 7.3, 8.1, 8.4_

- [-] 10. Agent Hooks System
- [x] 10.1 Implement hook trigger system
  - Create event detection for commits, test failures, and file changes
  - Implement trigger condition evaluation with pattern matching
  - Add hook registration and configuration management
  - Create trigger debouncing and rate limiting
  - Write tests for trigger accuracy and performance
  - _Requirements: 5.1, 5.2, 5.6_

- [x] 10.2 Implement hook action execution
  - Create action execution engine with sandboxed environment
  - Implement common actions: test generation, documentation updates, type fixes
  - Add action result validation and success/failure detection
  - Create action chaining and dependency management
  - Write tests for action execution and result handling
  - _Requirements: 5.2, 5.3, 5.6_

- [x] 10.3 Implement hook guardrails and approval system
  - Create approval gate system for hook-generated changes
  - Implement diff size limits and complexity analysis
  - Add user notification and approval UI integration
  - Create hook execution logging and audit trails
  - Write tests for guardrail enforcement and approval workflows
  - _Requirements: 5.3, 5.4, 5.5, 5.6_

- [x] 11. MCP Client and Tool Integration
- [x] 11.1 Implement MCP protocol client
  - Create MCP server discovery and registration system
  - Implement tool schema introspection and validation
  - Add tool call routing and response handling
  - Create MCP server health monitoring and reconnection
  - Write tests for MCP protocol compliance and error handling
  - _Requirements: 6.1, 6.2, 6.5_

- [x] 11.2 Implement bundled tool providers
  - Create filesystem tools (read, write, list, search) with security controls
  - Implement Git tools (status, diff, commit, branch) with repository safety
  - Add build system tools (npm, pip, maven, cargo) with sandboxing
  - Create database tools (SQL execution) with connection management
  - Write tests for tool functionality and security boundaries
  - _Requirements: 6.3, 6.4, 6.5_

- [x] 11.3 Implement tool call logging and auditing
  - Create structured logging for all tool calls with inputs and outputs
  - Implement tool call performance tracking and error analysis
  - Add tool usage analytics and optimization recommendations
  - Create tool call replay and debugging capabilities
  - Write tests for logging completeness and audit trail integrity
  - _Requirements: 6.2, 6.4, 9.2, 9.5_

- [x] 12. Privacy and Security Implementation
- [x] 12.1 Implement secret detection and masking
  - Create pattern-based secret detection for common token formats
  - Implement secret masking in prompts, logs, and outputs
  - Add custom secret pattern configuration
  - Create secret detection bypass for approved contexts
  - Write tests for secret detection accuracy and false positive rates
  - _Requirements: 8.1, 8.5_

- [x] 12.2 Implement red zone path filtering
  - Create configurable path exclusion system for sensitive directories
  - Implement file content filtering before model processing
  - Add red zone violation detection and alerting
  - Create override system for authorized access
  - Write tests for path filtering effectiveness and configuration
  - _Requirements: 8.3, 8.5_

- [x] 12.3 Implement local-first data handling
  - Create local storage system for all user data and telemetry
  - Implement opt-in cloud sync with clear data sharing consent
  - Add data export and deletion capabilities
  - Create privacy dashboard showing data usage and sharing
  - Write tests for data locality and consent enforcement
  - _Requirements: 8.2, 8.4, 8.6_

- [x] 13. Orchestrator Service Implementation
- [x] 13.1 Implement core orchestrator server
  - Create Express/Fastify HTTP server with gRPC support
  - Implement session management and state persistence
  - Add request routing to appropriate engines (spec, edit, context, hooks)
  - Create middleware for authentication, logging, and error handling
  - Write tests for server functionality and API contracts
  - _Requirements: All requirements - orchestrator coordinates everything_

- [x] 13.2 Implement service coordination and messaging
  - Create message queue system for inter-service communication
  - Implement service health monitoring and restart capabilities
  - Add load balancing for concurrent requests
  - Create graceful shutdown and cleanup procedures
  - Write tests for service coordination and failure recovery
  - _Requirements: 9.1, 9.5, 9.6_

- [x] 14. VS Code Extension Implementation
- [x] 14.1 Implement extension core and activation
  - Create VS Code extension manifest and activation events
  - Implement extension lifecycle management and configuration
  - Add command registration and menu integration
  - Create extension settings and workspace configuration
  - Write tests for extension activation and command handling
  - _Requirements: 10.1, 10.2, 10.6_

- [x] 14.2 Implement chat interface and webview
  - Create chat webview with message history and context display
  - Implement real-time communication with orchestrator service
  - Add message formatting with code highlighting and citations
  - Create context map visualization showing active files and symbols
  - Write tests for webview functionality and message handling
  - _Requirements: 10.2, 10.3, 4.5_

- [x] 14.3 Implement spec and task management UI
  - Create tree view for specs, requirements, design, and tasks
  - Implement task status tracking and progress visualization
  - Add spec document editing and approval workflows
  - Create task execution controls and status monitoring
  - Write tests for UI state management and user interactions
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 10.2_

- [x] 14.4 Implement diff viewer and code review
  - Create integrated diff viewer using VS Code's native diff capabilities
  - Implement patch preview with syntax highlighting and folding
  - Add approval controls and change rejection capabilities
  - Create side-by-side and unified diff view options
  - Write tests for diff rendering and user interaction handling
  - _Requirements: 3.1, 3.6, 10.3, 10.4_

- [x] 14.5 Implement hook management interface
  - Create hook configuration UI with rule builder
  - Implement hook testing and dry-run capabilities
  - Add hook execution history and result visualization
  - Create hook template library and sharing
  - Write tests for hook configuration and management workflows
  - _Requirements: 5.1, 5.2, 5.4, 5.5, 10.2_

- [x] 14.6 Implement telemetry and observability dashboard
  - Create cost tracking display with real-time updates
  - Implement performance metrics visualization (tokens, latency, success rates)
  - Add model usage analytics and optimization recommendations
  - Create tool call history and debugging interface
  - Write tests for metrics accuracy and dashboard functionality
  - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 10.2_

- [x] 15. Integration Testing and E2E Workflows
 - [x] 15.1 Implement end-to-end spec workflow tests
  - Create test scenarios for complete prompt-to-PR workflows
  - Implement automated testing with sample repositories
  - Add test coverage for error scenarios and edge cases
  - Create performance benchmarks for large repositories
  - Write tests validating requirements traceability through implementation
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5_

- [x] 15.2 Implement model provider integration tests
  - Create integration tests for all supported model providers
  - Implement fallback scenario testing with simulated failures
  - Add cost tracking validation across different providers
  - Create load testing for concurrent model requests
  - Write tests for model policy enforcement and routing accuracy
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_

- [x] 15.3 Implement security and privacy validation tests
  - Create tests for secret detection and masking effectiveness
  - Implement sandbox isolation validation with security scanning
  - Add privacy compliance testing for data handling
  - Create penetration testing for container escape scenarios
  - Write tests for red zone enforcement and access controls
  - _Requirements: 7.2, 7.3, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6_

- [x] 16. Documentation and Developer Experience
 - [x] 16.1 Create comprehensive API documentation
  - Document all public APIs with OpenAPI/Swagger specifications
  - Create developer guides for extending Forge with custom tools
  - Add architecture decision records (ADRs) for major design choices
  - Create troubleshooting guides and FAQ documentation
  - Write contribution guidelines and development setup instructions
  - _Requirements: Support for all requirements through proper documentation_

- [x] 16.2 Create user guides and tutorials
  - Write getting started guide with sample workflows
  - Create advanced usage tutorials for hooks and custom tools
  - Add best practices guide for prompt engineering and spec writing
  - Create video tutorials for common use cases
  - Write migration guide for users coming from other AI coding tools
  - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5_

- [x] 17. Performance Optimization and Polish
 - [x] 17.1 Implement performance optimizations
  - Add caching layers for frequently accessed data (context, embeddings, model responses)
  - Implement lazy loading and pagination for large datasets
  - Add connection pooling and request batching optimizations
  - Create memory usage optimization for large repositories
  - Write performance tests and establish benchmarks
  - _Requirements: 4.4, 4.6, 9.5, 9.6_

- [x] 17.2 Implement error handling and user experience polish
  - Create comprehensive error messages with actionable suggestions
  - Implement graceful degradation for partial system failures
  - Add progress indicators and cancellation support for long operations
  - Create user onboarding flow and feature discovery
  - Write usability tests and gather user feedback
  - _Requirements: All requirements benefit from polished UX_
