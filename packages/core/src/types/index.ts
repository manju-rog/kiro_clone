// Core Type Definitions for Forge IDE

// ============================================================================
// Result and Error Types
// ============================================================================

export type Result<T, E = Error> = 
  | { success: true; data: T }
  | { success: false; error: E };

export interface ForgeError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
  cause?: Error;
}

export type ErrorCode = 
  | 'MODEL_ERROR'
  | 'VALIDATION_ERROR' 
  | 'SYSTEM_ERROR'
  | 'SECURITY_ERROR'
  | 'TIMEOUT_ERROR'
  | 'RATE_LIMIT_ERROR'
  | 'NETWORK_ERROR'
  | 'PERMISSION_ERROR';

// ============================================================================
// Model and LLM Provider Types
// ============================================================================

export interface ModelMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  name?: string;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ToolDef {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: {
      type: 'object';
      properties: Record<string, {
        type: string;
        description?: string;
        enum?: string[];
      }>;
      required?: string[];
    };
  };
}

export interface ChatOptions {
  model?: string;
  maxTokens?: number;
  temperature?: number;
  tools?: ToolDef[];
  toolChoice?: 'auto' | 'none' | { type: 'function'; function: { name: string } };
  jsonMode?: boolean;
  timeoutMs?: number;
}

export interface ChatResponse {
  content: string;
  toolCalls?: ToolCall[];
  usage: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
  model: string;
  finishReason: 'stop' | 'length' | 'tool_calls' | 'content_filter';
}

export interface LLMProvider {
  readonly name: string;
  readonly supportsToolUse: boolean;
  readonly supportsJSON: boolean;
  readonly models: string[];
  chat(messages: ModelMessage[], opts: ChatOptions): Promise<ChatResponse>;
  validateModel(model: string): boolean;
}

export interface ModelRequest {
  messages: ModelMessage[];
  options: ChatOptions;
  taskType: string;
  priority: 'low' | 'normal' | 'high';
}

export interface ModelResponse {
  response: ChatResponse;
  provider: string;
  model: string;
  latencyMs: number;
  costUSD: number;
}

export interface ModelPolicy {
  taskType: string;
  primaryModel: string;
  fallbackModels: string[];
  constraints: {
    maxTokens?: number;
    timeoutMs?: number;
    costBudgetUSD?: number;
  };
}

// ============================================================================
// Repository and Context Types
// ============================================================================

export interface RepoContext {
  rootPath: string;
  gitBranch: string;
  language: string;
  framework?: string;
  packageManager?: string;
  testFramework?: string;
}

export interface SymbolIndex {
  symbols: Symbol[];
  references: Reference[];
  dependencies: Dependency[];
}

export interface Symbol {
  name: string;
  kind: 'function' | 'class' | 'interface' | 'variable' | 'type' | 'module';
  filePath: string;
  startLine: number;
  endLine: number;
  signature?: string;
  documentation?: string;
}

export interface Reference {
  symbolName: string;
  filePath: string;
  line: number;
  column: number;
  isDefinition: boolean;
}

export interface Dependency {
  from: string;
  to: string;
  type: 'import' | 'require' | 'extends' | 'implements';
}

export interface VectorIndex {
  chunks: CodeChunk[];
  embeddings: number[][];
  lastUpdated: Date;
}

export interface CodeChunk {
  id: string;
  filePath: string;
  startLine: number;
  endLine: number;
  content: string;
  language: string;
  symbols: string[];
}

export interface DependencyGraph {
  nodes: DependencyNode[];
  edges: DependencyEdge[];
}

export interface DependencyNode {
  id: string;
  filePath: string;
  type: 'file' | 'module' | 'package';
}

export interface DependencyEdge {
  from: string;
  to: string;
  type: string;
  weight: number;
}

export interface RepoIndex {
  symbols: SymbolIndex;
  embeddings: VectorIndex;
  dependencies: DependencyGraph;
  lastUpdated: Date;
}

export interface SearchQuery {
  text?: string;
  regex?: string;
  filePattern?: string;
  symbolType?: string;
  semantic?: boolean;
  maxResults?: number;
}

export interface SearchResult {
  filePath: string;
  line: number;
  column: number;
  content: string;
  score: number;
  context: string[];
}

export interface ContextChunk {
  filePath: string;
  startLine: number;
  endLine: number;
  content: string;
  relevanceScore: number;
  citations: Citation[];
}

export interface Citation {
  filePath: string;
  startLine: number;
  endLine: number;
  reason: string;
}

export interface ContextWindow {
  chunks: ContextChunk[];
  totalTokens: number;
  maxTokens: number;
}
// ============================================================================
// Spec Engine Types
// ============================================================================

export interface SpecMetadata {
  id: string;
  name: string;
  version: string;
  createdAt: Date;
  updatedAt: Date;
  author: string;
  status: 'draft' | 'approved' | 'implemented';
}

export interface UserStory {
  id: string;
  title: string;
  description: string;
  role: string;
  want: string;
  benefit: string;
  acceptanceCriteria: AcceptanceCriterion[];
  priority: 'low' | 'medium' | 'high' | 'critical';
}

export interface AcceptanceCriterion {
  id: string;
  description: string;
  type: 'when_then' | 'if_then' | 'given_when_then';
  condition: string;
  expectedResult: string;
}

export interface RequirementsDoc {
  introduction: string;
  requirements: UserStory[];
  metadata: SpecMetadata;
}

export interface ArchitectureSection {
  overview: string;
  patterns: string[];
  constraints: string[];
  decisions: ArchitectureDecision[];
}

export interface ArchitectureDecision {
  id: string;
  title: string;
  context: string;
  decision: string;
  consequences: string[];
  alternatives: string[];
}

export interface ComponentSpec {
  name: string;
  description: string;
  responsibilities: string[];
  interfaces: InterfaceSpec[];
  dependencies: string[];
}

export interface InterfaceSpec {
  name: string;
  methods: MethodSpec[];
  properties: PropertySpec[];
}

export interface MethodSpec {
  name: string;
  parameters: ParameterSpec[];
  returnType: string;
  description: string;
}

export interface ParameterSpec {
  name: string;
  type: string;
  optional: boolean;
  description: string;
}

export interface PropertySpec {
  name: string;
  type: string;
  readonly: boolean;
  description: string;
}

export interface DiagramSpec {
  type: 'c4' | 'sequence' | 'class' | 'flow';
  title: string;
  content: string;
  description: string;
}

export interface DataModelSpec {
  name: string;
  properties: PropertySpec[];
  relationships: RelationshipSpec[];
  constraints: string[];
}

export interface RelationshipSpec {
  type: 'one-to-one' | 'one-to-many' | 'many-to-many';
  target: string;
  description: string;
}

export interface ErrorHandlingSpec {
  errorTypes: ErrorTypeSpec[];
  strategies: ErrorStrategySpec[];
  logging: LoggingSpec;
}

export interface ErrorTypeSpec {
  name: string;
  code: string;
  description: string;
  recovery: string[];
}

export interface ErrorStrategySpec {
  pattern: string;
  description: string;
  implementation: string;
}

export interface LoggingSpec {
  levels: string[];
  format: string;
  destinations: string[];
}

export interface TestingStrategySpec {
  levels: TestLevelSpec[];
  frameworks: string[];
  coverage: CoverageSpec;
  automation: AutomationSpec;
}

export interface TestLevelSpec {
  level: 'unit' | 'integration' | 'e2e' | 'performance';
  description: string;
  tools: string[];
  coverage: number;
}

export interface CoverageSpec {
  target: number;
  excludes: string[];
  reports: string[];
}

export interface AutomationSpec {
  triggers: string[];
  pipeline: string[];
  notifications: string[];
}

export interface DesignDoc {
  overview: string;
  architecture: ArchitectureSection;
  components: ComponentSpec[];
  diagrams: DiagramSpec[];
  dataModels: DataModelSpec[];
  errorHandling: ErrorHandlingSpec;
  testingStrategy: TestingStrategySpec;
  metadata: SpecMetadata;
}

// ============================================================================
// Task and Planning Types
// ============================================================================

export interface Task {
  id: string;
  title: string;
  description: string;
  type: 'implementation' | 'testing' | 'documentation' | 'refactoring';
  status: 'not_started' | 'in_progress' | 'completed' | 'blocked';
  priority: 'low' | 'medium' | 'high' | 'critical';
  estimatedHours: number;
  actualHours?: number;
  assignedModel?: string;
  requirements: string[];
  dependencies: string[];
  artifacts: TaskArtifact[];
  createdAt: Date;
  updatedAt: Date;
  completedAt?: Date;
}

export interface TaskArtifact {
  type: 'code' | 'test' | 'documentation' | 'diagram';
  path: string;
  description: string;
}

export interface TaskDependency {
  from: string;
  to: string;
  type: 'blocks' | 'depends_on' | 'related';
}

export interface TaskEstimate {
  taskId: string;
  estimatedTokens: number;
  estimatedCostUSD: number;
  complexity: 'low' | 'medium' | 'high';
  confidence: number;
}

export interface TaskGraph {
  tasks: Task[];
  dependencies: TaskDependency[];
  estimates: TaskEstimate[];
  modelPolicies: ModelPolicy[];
  metadata: {
    totalEstimatedHours: number;
    totalEstimatedCost: number;
    criticalPath: string[];
    parallelizable: string[][];
  };
}

// ============================================================================
// Code Editing Types
// ============================================================================

export interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export interface DiffLine {
  type: 'context' | 'addition' | 'deletion';
  content: string;
  oldLineNumber?: number;
  newLineNumber?: number;
}

export interface FilePatch {
  path: string;
  diff: string;
  changeType: 'create' | 'modify' | 'delete' | 'rename';
  hunks: DiffHunk[];
  oldPath?: string;
  language: string;
  size: {
    additions: number;
    deletions: number;
    changes: number;
  };
}

export interface PatchMetadata {
  id: string;
  taskId: string;
  author: string;
  createdAt: Date;
  branch: string;
  commitMessage: string;
  reviewStatus: 'pending' | 'approved' | 'rejected';
}

export interface CodePatch {
  files: FilePatch[];
  summary: string;
  risks: RiskAssessment[];
  testPlan: string;
  metadata: PatchMetadata;
  validation: ValidationResult;
}

export interface RiskAssessment {
  level: 'low' | 'medium' | 'high' | 'critical';
  category: 'breaking_change' | 'performance' | 'security' | 'compatibility';
  description: string;
  mitigation: string;
}

export interface ValidationResult {
  isValid: boolean;
  errors: ValidationError[];
  warnings: ValidationWarning[];
  linting: LintResult[];
  typeChecking: TypeCheckResult[];
  tests: TestResult[];
}

export interface ValidationError {
  file: string;
  line: number;
  column: number;
  message: string;
  rule: string;
  severity: 'error' | 'warning';
}

export interface ValidationWarning {
  file: string;
  line: number;
  column: number;
  message: string;
  rule: string;
}

export interface LintResult {
  file: string;
  issues: LintIssue[];
  passed: boolean;
}

export interface LintIssue {
  line: number;
  column: number;
  message: string;
  rule: string;
  severity: 'error' | 'warning' | 'info';
}

export interface TypeCheckResult {
  file: string;
  errors: TypeCheckError[];
  passed: boolean;
}

export interface TypeCheckError {
  line: number;
  column: number;
  message: string;
  code: number;
}

export interface TestResult {
  file: string;
  passed: boolean;
  duration: number;
  tests: TestCase[];
  coverage?: CoverageResult;
}

export interface TestCase {
  name: string;
  status: 'passed' | 'failed' | 'skipped';
  duration: number;
  error?: string;
}

export interface CoverageResult {
  lines: number;
  functions: number;
  branches: number;
  statements: number;
}

export interface PatchResult {
  success: boolean;
  commitHash?: string;
  branch: string;
  pullRequestUrl?: string;
  errors: string[];
}

// ============================================================================
// Session Management Types
// ============================================================================

export interface Session {
  id: string;
  userId: string;
  workspaceId: string;
  createdAt: Date;
  lastActiveAt: Date;
  state: SessionState;
  metadata: SessionMetadata;
}

export interface SessionState {
  currentSpec?: string;
  activeTask?: string;
  modelPreferences: ModelPreferences;
  contextWindow: ContextWindow;
  workingBranch?: string;
}

export interface SessionMetadata {
  version: string;
  clientVersion: string;
  platform: string;
  workspace: {
    name: string;
    path: string;
    language: string;
    framework?: string;
  };
}

export interface ModelPreferences {
  defaultProvider: string;
  defaultModel: string;
  policies: ModelPolicy[];
  budgets: {
    daily?: number;
    monthly?: number;
    perTask?: number;
  };
}

// ============================================================================
// Telemetry and Observability Types
// ============================================================================

export interface TelemetryEvent {
  id: string;
  sessionId: string;
  timestamp: Date;
  eventType: TelemetryEventType;
  data: Record<string, unknown>;
  costs: CostBreakdown;
  performance: PerformanceMetrics;
  context: TelemetryContext;
}

export type TelemetryEventType = 
  | 'task_started'
  | 'task_completed'
  | 'task_failed'
  | 'model_call'
  | 'tool_call'
  | 'patch_generated'
  | 'patch_applied'
  | 'test_run'
  | 'error_occurred'
  | 'user_action';

export interface CostBreakdown {
  inputTokens: number;
  outputTokens: number;
  costUSD: number;
  model: string;
  provider: string;
  taskType: string;
}

export interface PerformanceMetrics {
  latencyMs: number;
  tokensPerSecond: number;
  memoryUsageMB: number;
  cpuUsagePercent: number;
  cacheHitRate?: number;
}

export interface TelemetryContext {
  taskId?: string;
  specId?: string;
  filePath?: string;
  operation: string;
  userAgent: string;
}

// ============================================================================
// Hook System Types
// ============================================================================

export interface Hook {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  trigger: HookTrigger;
  actions: HookAction[];
  guardrails: HookGuardrails;
  metadata: HookMetadata;
}

export interface HookTrigger {
  event: HookEventType;
  conditions: TriggerCondition[];
  debounceMs: number;
}

export type HookEventType = 
  | 'commit'
  | 'test_failure'
  | 'pr_created'
  | 'doc_drift'
  | 'file_changed'
  | 'build_failed'
  | 'dependency_updated';

export interface TriggerCondition {
  type: 'file_pattern' | 'branch_pattern' | 'test_pattern' | 'custom';
  pattern: string;
  negate: boolean;
}

export interface HookAction {
  id: string;
  type: HookActionType;
  config: Record<string, unknown>;
  timeout: number;
  retries: number;
}

export type HookActionType = 
  | 'generate_tests'
  | 'update_docs'
  | 'fix_types'
  | 'format_code'
  | 'update_dependencies'
  | 'run_custom_tool';

export interface HookGuardrails {
  maxDiffSize: number;
  requireApproval: boolean;
  allowedPaths: string[];
  blockedPaths: string[];
  maxCostUSD: number;
  maxExecutionTime: number;
}

export interface HookMetadata {
  createdAt: Date;
  updatedAt: Date;
  lastTriggered?: Date;
  triggerCount: number;
  successCount: number;
  failureCount: number;
}

export interface HookContext {
  event: RepoEvent;
  session: Session;
  workspace: RepoContext;
  triggeredAt: Date;
}

export interface RepoEvent {
  type: HookEventType;
  timestamp: Date;
  data: Record<string, unknown>;
  files: string[];
  branch: string;
  commit?: string;
}

export interface HookResult {
  success: boolean;
  actions: HookActionResult[];
  duration: number;
  costs: CostBreakdown;
  errors: string[];
}

export interface HookActionResult {
  actionId: string;
  success: boolean;
  output: string;
  artifacts: string[];
  duration: number;
  error?: string;
}

// ============================================================================
// Engine Interface Types
// ============================================================================

export interface SpecEngine {
  generateRequirements(prompt: string, context: RepoContext): Promise<Result<RequirementsDoc>>;
  generateDesign(requirements: RequirementsDoc, context: RepoContext): Promise<Result<DesignDoc>>;
  generateTasks(design: DesignDoc, context: RepoContext): Promise<Result<TaskGraph>>;
  validateRequirements(requirements: RequirementsDoc): Promise<Result<ValidationResult>>;
  validateDesign(design: DesignDoc): Promise<Result<ValidationResult>>;
  validateTasks(tasks: TaskGraph): Promise<Result<ValidationResult>>;
}

export interface ContextEngine {
  indexRepository(repoPath: string): Promise<Result<RepoIndex>>;
  updateIndex(repoPath: string, changedFiles: string[]): Promise<Result<void>>;
  search(query: SearchQuery): Promise<Result<SearchResult[]>>;
  getContext(files: string[], maxTokens: number): Promise<Result<ContextChunk[]>>;
  getSymbols(filePath: string): Promise<Result<Symbol[]>>;
  getDependencies(filePath: string): Promise<Result<Dependency[]>>;
  findReferences(symbol: string): Promise<Result<Reference[]>>;
}

export interface EditEngine {
  generatePatch(task: Task, context: ContextChunk[]): Promise<Result<CodePatch>>;
  validatePatch(patch: CodePatch): Promise<Result<ValidationResult>>;
  applyPatch(patch: CodePatch, branch: string): Promise<Result<PatchResult>>;
  previewPatch(patch: CodePatch): Promise<Result<string>>;
  rollbackPatch(patchId: string): Promise<Result<void>>;
}

export interface ModelRouter {
  route(request: ModelRequest): Promise<Result<ModelResponse>>;
  registerProvider(provider: LLMProvider): void;
  setPolicy(policy: ModelPolicy): void;
  getAvailableModels(): string[];
  getProviderStatus(): Record<string, ProviderStatus>;
}

export interface ProviderStatus {
  available: boolean;
  latency: number;
  errorRate: number;
  lastError?: string;
  rateLimitRemaining?: number;
}

export interface HooksEngine {
  registerHook(hook: Hook): Promise<Result<void>>;
  unregisterHook(hookId: string): Promise<Result<void>>;
  evaluateTriggers(event: RepoEvent): Promise<Result<Hook[]>>;
  executeHook(hook: Hook, context: HookContext): Promise<Result<HookResult>>;
  getHooks(): Promise<Result<Hook[]>>;
  getHookHistory(hookId: string): Promise<Result<HookResult[]>>;
}

export interface SandboxRunner {
  createContainer(config: ContainerConfig): Promise<Result<Container>>;
  executeCommand(containerId: string, command: string): Promise<Result<ExecutionResult>>;
  destroyContainer(containerId: string): Promise<Result<void>>;
  listContainers(): Promise<Result<Container[]>>;
}

export interface ContainerConfig {
  image: string;
  workingDir: string;
  environment: Record<string, string>;
  mounts: Mount[];
  limits: ResourceLimits;
  network: NetworkConfig;
}

export interface Mount {
  source: string;
  target: string;
  readonly: boolean;
}

export interface ResourceLimits {
  memory: string;
  cpu: string;
  timeout: number;
}

export interface NetworkConfig {
  enabled: boolean;
  allowedHosts: string[];
}

export interface Container {
  id: string;
  status: 'created' | 'running' | 'stopped' | 'error';
  config: ContainerConfig;
  createdAt: Date;
}

export interface ExecutionResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  duration: number;
}

// ============================================================================
// Configuration Types
// ============================================================================

export interface ForgeConfig {
  version: string;
  workspaceRoot: string;
  models: ModelConfig;
  security: SecurityConfig;
  telemetry: TelemetryConfig;
  hooks: HookConfig;
  sandbox: SandboxConfig;
}

export interface ModelConfig {
  providers: ProviderConfig[];
  defaultProvider: string;
  defaultModel: string;
  policies: ModelPolicy[];
  budgets: BudgetConfig;
}

export interface ProviderConfig {
  name: string;
  apiKey?: string;
  baseUrl?: string;
  models: string[];
  enabled: boolean;
}

export interface BudgetConfig {
  daily: number;
  monthly: number;
  perTask: number;
  alertThreshold: number;
}

export interface SecurityConfig {
  secretPatterns: string[];
  redZonePaths: string[];
  allowedHosts: string[];
  sandboxEnabled: boolean;
}

export interface TelemetryConfig {
  enabled: boolean;
  localOnly: boolean;
  retentionDays: number;
  anonymize: boolean;
}

export interface HookConfig {
  enabled: boolean;
  maxConcurrent: number;
  defaultTimeout: number;
  defaultRetries: number;
}

export interface SandboxConfig {
  runtime: 'docker' | 'podman';
  defaultImage: string;
  networkEnabled: boolean;
  resourceLimits: ResourceLimits;
}