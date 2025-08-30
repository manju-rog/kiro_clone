import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TaskGenerator } from './task-generator.js';
import { ModelRouter } from '../router/model-router.js';
import { DesignDoc, RepoContext, ModelResponse } from '../types/index.js';

// Mock ModelRouter
const mockModelRouter = {
  route: vi.fn()
} as unknown as ModelRouter;

describe('TaskGenerator', () => {
  let generator: TaskGenerator;
  let mockDesign: DesignDoc;
  let mockRepoContext: RepoContext;

  beforeEach(() => {
    generator = new TaskGenerator(mockModelRouter);
    
    mockDesign = {
      overview: 'Authentication system with JWT tokens and secure password handling',
      architecture: {
        overview: 'Layered architecture with clear separation of concerns',
        patterns: ['Repository', 'Factory', 'Middleware'],
        constraints: ['HTTPS only', 'Password complexity requirements'],
        decisions: []
      },
      components: [
        {
          name: 'AuthController',
          description: 'Handles HTTP requests for authentication endpoints',
          responsibilities: ['Validate input', 'Coordinate with AuthService', 'Return responses'],
          interfaces: [{
            name: 'AuthController',
            methods: [{
              name: 'login',
              parameters: [],
              returnType: 'Promise<void>',
              description: 'Handle login requests'
            }],
            properties: []
          }],
          dependencies: ['AuthService']
        },
        {
          name: 'AuthService',
          description: 'Core authentication business logic',
          responsibilities: ['Authenticate users', 'Generate tokens', 'Validate sessions'],
          interfaces: [{
            name: 'AuthService',
            methods: [{
              name: 'authenticate',
              parameters: [],
              returnType: 'Promise<AuthResult>',
              description: 'Authenticate user credentials'
            }],
            properties: []
          }],
          dependencies: ['UserRepository']
        }
      ],
      diagrams: [{
        type: 'c4',
        title: 'System Context',
        content: 'C4Context\n    title Authentication System Context',
        description: 'High-level system context'
      }],
      dataModels: [{
        name: 'User',
        properties: [],
        relationships: [],
        constraints: []
      }],
      errorHandling: {
        errorTypes: [],
        strategies: [],
        logging: {
          levels: ['error', 'warn', 'info'],
          format: 'structured',
          destinations: ['console']
        }
      },
      testingStrategy: {
        levels: [{
          level: 'unit',
          description: 'Unit tests',
          tools: ['vitest'],
          coverage: 90
        }],
        frameworks: ['vitest'],
        coverage: { target: 85, excludes: [], reports: [] },
        automation: { triggers: [], pipeline: [], notifications: [] }
      },
      metadata: {
        id: 'design-1',
        name: 'auth-system',
        version: '1.0.0',
        createdAt: new Date(),
        updatedAt: new Date(),
        author: 'Test',
        status: 'draft'
      }
    };

    mockRepoContext = {
      rootPath: '/test/repo',
      gitBranch: 'main',
      language: 'typescript',
      framework: 'express',
      packageManager: 'npm',
      testFramework: 'vitest'
    };

    vi.clearAllMocks();
  });

  describe('generateTasks', () => {
    it('should generate task graph from design', async () => {
      const mockResponse: ModelResponse = {
        response: {
          content: `# Implementation Plan

- [ ] 1. Set up project structure and core interfaces
  - Create directory structure for controllers, services, and repositories
  - Define TypeScript interfaces for AuthController and AuthService
  - Set up basic Express.js application structure
  - Configure TypeScript compilation and linting
  - _Requirements: Architecture foundation_

- [ ] 2. Implement User data model and repository
  - Create User interface with email, password hash, and metadata fields
  - Implement UserRepository with CRUD operations
  - Add password hashing utilities using bcrypt
  - Write unit tests for User model validation
  - _Requirements: Data persistence, User management_

- [ ] 3. Implement AuthService core logic
  - Create AuthService class implementing authentication interface
  - Implement authenticate method with password verification
  - Add JWT token generation and validation methods
  - Handle authentication errors and edge cases
  - Write comprehensive unit tests for AuthService
  - _Requirements: Authentication logic, Token management_

- [ ] 4. Implement AuthController HTTP endpoints
  - Create AuthController class with login and logout endpoints
  - Add input validation middleware for authentication requests
  - Implement proper HTTP status codes and error responses
  - Add rate limiting and security headers
  - Write integration tests for authentication endpoints
  - _Requirements: HTTP API, Input validation, Security_

- [ ] 5. Add comprehensive error handling
  - Define custom error types for authentication failures
  - Implement centralized error handling middleware
  - Add structured logging for authentication events
  - Create error response formatting utilities
  - Write tests for error scenarios and edge cases
  - _Requirements: Error handling, Logging, Monitoring_

- [ ] 6. Implement security features and testing
  - Add JWT token refresh mechanism
  - Implement account lockout after failed attempts
  - Add security headers and CORS configuration
  - Create end-to-end authentication flow tests
  - Perform security testing and vulnerability assessment
  - _Requirements: Security, Token refresh, Account protection_`,
          toolCalls: [],
          usage: { inputTokens: 300, outputTokens: 1200, totalTokens: 1500 },
          model: 'claude-3-5-sonnet-20241022',
          finishReason: 'stop'
        },
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-20241022',
        latencyMs: 2500,
        costUSD: 0.025
      };

      vi.mocked(mockModelRouter.route).mockResolvedValue({ success: true, data: mockResponse });

      const result = await generator.generateTasks(mockDesign, mockRepoContext);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.tasks).toHaveLength(6);
        expect(result.data.tasks[0].title).toContain('project structure');
        expect(result.data.tasks[1].title).toContain('User data model');
        expect(result.data.tasks[2].title).toContain('AuthService');
        expect(result.data.tasks[3].title).toContain('AuthController');
        expect(result.data.estimates).toHaveLength(6);
        expect(result.data.modelPolicies.length).toBeGreaterThan(0);
        expect(result.data.metadata.totalEstimatedHours).toBeGreaterThan(0);
      }
    });

    it('should handle model router errors', async () => {
      vi.mocked(mockModelRouter.route).mockResolvedValue({ 
        success: false, 
        error: new Error('Model unavailable') 
      });

      const result = await generator.generateTasks(mockDesign, mockRepoContext);

      expect(result.success).toBe(false);
      expect(result.error?.message).toContain('Model unavailable');
    });

    it('should handle malformed model responses', async () => {
      const mockResponse: ModelResponse = {
        response: {
          content: 'Invalid task list without proper structure',
          toolCalls: [],
          usage: { inputTokens: 50, outputTokens: 20, totalTokens: 70 },
          model: 'claude-3-5-sonnet-20241022',
          finishReason: 'stop'
        },
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-20241022',
        latencyMs: 800,
        costUSD: 0.005
      };

      vi.mocked(mockModelRouter.route).mockResolvedValue({ success: true, data: mockResponse });

      const result = await generator.generateTasks(mockDesign, mockRepoContext);

      expect(result.success).toBe(true);
      if (result.success) {
        // Should still create a task graph even with minimal content
        expect(result.data.tasks).toBeDefined();
        expect(result.data.dependencies).toBeDefined();
        expect(result.data.estimates).toBeDefined();
      }
    });
  });

  describe('refineTasks', () => {
    it('should refine existing task graph', async () => {
      const existingTasks = {
        tasks: [{
          id: 'task-1',
          title: 'Basic auth implementation',
          description: 'Implement basic authentication',
          type: 'implementation' as const,
          status: 'not_started' as const,
          priority: 'medium' as const,
          estimatedHours: 4,
          assignedModel: 'claude-3-5-sonnet-20241022',
          requirements: ['auth-requirement'],
          dependencies: [],
          artifacts: [],
          createdAt: new Date(),
          updatedAt: new Date()
        }],
        dependencies: [],
        estimates: [{
          taskId: 'task-1',
          estimatedTokens: 2000,
          estimatedCostUSD: 0.02,
          complexity: 'medium' as const,
          confidence: 0.8
        }],
        modelPolicies: [],
        metadata: {
          totalEstimatedHours: 4,
          totalEstimatedCost: 0.02,
          criticalPath: ['task-1'],
          parallelizable: []
        }
      };

      const mockResponse: ModelResponse = {
        response: {
          content: `# Enhanced Implementation Plan

- [ ] 1. Set up comprehensive project foundation
  - Create modular directory structure with proper separation of concerns
  - Define comprehensive TypeScript interfaces with proper error types
  - Set up Express.js with security middleware and configuration
  - Configure advanced TypeScript compilation with strict settings
  - Add comprehensive linting rules and pre-commit hooks
  - _Requirements: Architecture foundation, Security baseline_

- [ ] 2. Implement secure User data model with validation
  - Create User interface with comprehensive validation rules
  - Implement UserRepository with connection pooling and transactions
  - Add advanced password hashing with salt rounds and pepper
  - Implement user data encryption for sensitive fields
  - Write comprehensive unit and integration tests
  - _Requirements: Data security, User management, Compliance_

- [ ] 3. Implement robust AuthService with advanced features
  - Create AuthService with comprehensive authentication methods
  - Implement multi-factor authentication support
  - Add session management with Redis backing
  - Implement advanced JWT features (refresh tokens, blacklisting)
  - Add comprehensive audit logging and monitoring
  - Write extensive unit tests with edge case coverage
  - _Requirements: Authentication security, Session management, Monitoring_`,
          toolCalls: [],
          usage: { inputTokens: 200, outputTokens: 600, totalTokens: 800 },
          model: 'claude-3-5-sonnet-20241022',
          finishReason: 'stop'
        },
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-20241022',
        latencyMs: 1800,
        costUSD: 0.018
      };

      vi.mocked(mockModelRouter.route).mockResolvedValue({ success: true, data: mockResponse });

      const result = await generator.refineTasks(
        existingTasks,
        'Add security features and comprehensive testing'
      );

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.tasks.length).toBeGreaterThan(0);
        expect(result.data.tasks[0].title).toContain('comprehensive');
      }
    });
  });

  describe('validateTasks', () => {
    it('should validate well-formed task graph', async () => {
      const validTasks = {
        tasks: [
          {
            id: 'task-1',
            title: 'Implement AuthService authentication logic',
            description: 'Create AuthService class with authenticate method, password verification, and JWT token generation',
            type: 'implementation' as const,
            status: 'not_started' as const,
            priority: 'high' as const,
            estimatedHours: 6,
            assignedModel: 'claude-3-5-sonnet-20241022',
            requirements: ['auth-logic', 'token-generation'],
            dependencies: [],
            artifacts: [],
            createdAt: new Date(),
            updatedAt: new Date()
          },
          {
            id: 'task-2',
            title: 'Write comprehensive unit tests for AuthService',
            description: 'Create unit tests covering all AuthService methods, edge cases, and error scenarios',
            type: 'testing' as const,
            status: 'not_started' as const,
            priority: 'high' as const,
            estimatedHours: 3,
            assignedModel: 'claude-3-haiku-20240307',
            requirements: ['testing-coverage'],
            dependencies: ['task-1'],
            artifacts: [],
            createdAt: new Date(),
            updatedAt: new Date()
          }
        ],
        dependencies: [{
          from: 'task-2',
          to: 'task-1',
          type: 'depends_on' as const
        }],
        estimates: [
          {
            taskId: 'task-1',
            estimatedTokens: 3000,
            estimatedCostUSD: 0.03,
            complexity: 'high' as const,
            confidence: 0.8
          },
          {
            taskId: 'task-2',
            estimatedTokens: 1500,
            estimatedCostUSD: 0.015,
            complexity: 'medium' as const,
            confidence: 0.9
          }
        ],
        modelPolicies: [{
          taskType: 'implementation',
          primaryModel: 'claude-3-5-sonnet-20241022',
          fallbackModels: ['gpt-4o'],
          constraints: {
            maxTokens: 4000,
            timeoutMs: 30000,
            costBudgetUSD: 0.1
          }
        }],
        metadata: {
          totalEstimatedHours: 9,
          totalEstimatedCost: 0.045,
          criticalPath: ['task-1', 'task-2'],
          parallelizable: []
        }
      };

      // Mock validation responses
      const mockValidationResponse: ModelResponse = {
        response: {
          content: 'Coverage score: 9/10. The task graph comprehensively covers all design components.',
          toolCalls: [],
          usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
          model: 'claude-3-5-sonnet-20241022',
          finishReason: 'stop'
        },
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-20241022',
        latencyMs: 500,
        costUSD: 0.003
      };

      vi.mocked(mockModelRouter.route).mockResolvedValue({ success: true, data: mockValidationResponse });

      const result = await generator.validateTasks(validTasks, mockDesign);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.isValid).toBe(true);
        expect(result.data.errors).toHaveLength(0);
      }
    });

    it('should identify structural issues', async () => {
      const invalidTasks = {
        tasks: [
          {
            id: '', // Missing ID
            title: '', // Missing title
            description: '', // Missing description
            type: 'invalid' as any, // Invalid type
            status: 'not_started' as const,
            priority: 'invalid' as any, // Invalid priority
            estimatedHours: -1, // Invalid hours
            assignedModel: '',
            requirements: [], // No requirements
            dependencies: [],
            artifacts: [],
            createdAt: new Date(),
            updatedAt: new Date()
          }
        ],
        dependencies: [{
          from: 'nonexistent',
          to: 'also-nonexistent',
          type: 'depends_on' as const
        }],
        estimates: [],
        modelPolicies: [],
        metadata: {
          totalEstimatedHours: 0,
          totalEstimatedCost: 0,
          criticalPath: [],
          parallelizable: []
        }
      };

      const result = await generator.validateTasks(invalidTasks, mockDesign);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.isValid).toBe(false);
        expect(result.data.errors.length).toBeGreaterThan(0);
        
        const errorMessages = result.data.errors.map(e => e.message);
        expect(errorMessages.some(msg => msg.includes('Missing ID'))).toBe(true);
        expect(errorMessages.some(msg => msg.includes('Missing title'))).toBe(true);
        expect(errorMessages.some(msg => msg.includes('Invalid type'))).toBe(true);
      }
    });
  });

  describe('task parsing', () => {
    it('should correctly parse task details from markdown', () => {
      const generator = new TaskGenerator(mockModelRouter);
      
      // Access private method for testing
      const parseTaskDetails = (generator as any).parseTaskDetails.bind(generator);
      
      const taskNumber = '1';
      const title = 'Implement AuthService authentication logic';
      const details = `
  - Create AuthService class with authenticate method
  - Add password verification using bcrypt
  - Implement JWT token generation and validation
  - Handle authentication errors and edge cases
  - Model: claude-3-5-sonnet-20241022
  - 6 hours estimated
  - _Requirements: auth-logic, token-generation_
`;

      const task = parseTaskDetails(taskNumber, title, details);
      
      expect(task.id).toBe('task-1');
      expect(task.title).toBe(title);
      expect(task.type).toBe('implementation');
      expect(task.estimatedHours).toBe(6);
      expect(task.assignedModel).toBe('claude-3-5-sonnet-20241022');
      expect(task.requirements).toContain('auth-logic');
      expect(task.requirements).toContain('token-generation');
    });

    it('should determine task types correctly', () => {
      const generator = new TaskGenerator(mockModelRouter);
      
      // Access private method for testing
      const determineTaskType = (generator as any).determineTaskType.bind(generator);
      
      expect(determineTaskType('Write unit tests', 'Create test cases')).toBe('testing');
      expect(determineTaskType('Implement service', 'Create new service class')).toBe('implementation');
      expect(determineTaskType('Refactor code', 'Improve code structure')).toBe('refactoring');
      expect(determineTaskType('Add documentation', 'Document API methods')).toBe('documentation');
    });
  });

  describe('dependency analysis', () => {
    it('should detect circular dependencies', () => {
      const generator = new TaskGenerator(mockModelRouter);
      
      // Access private method for testing
      const detectCircularDependencies = (generator as any).detectCircularDependencies.bind(generator);
      
      const tasks = [
        { id: 'task-1', title: 'Task 1' },
        { id: 'task-2', title: 'Task 2' },
        { id: 'task-3', title: 'Task 3' }
      ];

      const circularDeps = [
        { from: 'task-1', to: 'task-2', type: 'depends_on' },
        { from: 'task-2', to: 'task-3', type: 'depends_on' },
        { from: 'task-3', to: 'task-1', type: 'depends_on' } // Creates cycle
      ];

      const result = detectCircularDependencies(tasks, circularDeps);
      
      expect(result.success).toBe(false);
      expect(result.error?.message).toContain('Circular dependency');
    });

    it('should calculate critical path', () => {
      const generator = new TaskGenerator(mockModelRouter);
      
      // Access private method for testing
      const calculateCriticalPath = (generator as any).calculateCriticalPath.bind(generator);
      
      const tasks = [
        { id: 'task-1', title: 'Task 1', estimatedHours: 2 },
        { id: 'task-2', title: 'Task 2', estimatedHours: 4 },
        { id: 'task-3', title: 'Task 3', estimatedHours: 3 }
      ];

      const dependencies = [
        { from: 'task-1', to: 'task-2', type: 'depends_on' },
        { from: 'task-2', to: 'task-3', type: 'depends_on' }
      ];

      const criticalPath = calculateCriticalPath(tasks, dependencies);
      
      expect(criticalPath).toContain('task-1');
      expect(criticalPath).toContain('task-2');
      expect(criticalPath).toContain('task-3');
    });
  });

  describe('edge cases', () => {
    it('should handle empty design', async () => {
      const emptyDesign = {
        ...mockDesign,
        components: [],
        diagrams: []
      };

      const mockResponse: ModelResponse = {
        response: {
          content: `# Minimal Implementation Plan

- [ ] 1. Basic setup task
  - Set up basic project structure
  - _Requirements: foundation_`,
          toolCalls: [],
          usage: { inputTokens: 50, outputTokens: 100, totalTokens: 150 },
          model: 'claude-3-5-sonnet-20241022',
          finishReason: 'stop'
        },
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-20241022',
        latencyMs: 800,
        costUSD: 0.005
      };

      vi.mocked(mockModelRouter.route).mockResolvedValue({ success: true, data: mockResponse });

      const result = await generator.generateTasks(emptyDesign, mockRepoContext);
      
      expect(result.success).toBe(true);
    });

    it('should handle missing repo context fields', async () => {
      const minimalContext: RepoContext = {
        rootPath: '/test',
        gitBranch: 'main',
        language: 'javascript'
      };

      const mockResponse: ModelResponse = {
        response: {
          content: `# JavaScript Implementation Plan

- [ ] 1. Setup JavaScript project
  - Initialize project structure
  - _Requirements: setup_`,
          toolCalls: [],
          usage: { inputTokens: 100, outputTokens: 150, totalTokens: 250 },
          model: 'claude-3-5-sonnet-20241022',
          finishReason: 'stop'
        },
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-20241022',
        latencyMs: 1000,
        costUSD: 0.008
      };

      vi.mocked(mockModelRouter.route).mockResolvedValue({ success: true, data: mockResponse });

      const result = await generator.generateTasks(mockDesign, minimalContext);
      
      expect(result.success).toBe(true);
    });
  });
});