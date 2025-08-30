import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SpecEngine } from './spec-engine.js';
import { ModelRouter } from '../router/model-router.js';
import { RepoContext, ModelResponse } from '../types/index.js';

// Mock ModelRouter
const mockModelRouter = {
  route: vi.fn()
} as unknown as ModelRouter;

describe('SpecEngine', () => {
  let specEngine: SpecEngine;
  let mockRepoContext: RepoContext;

  beforeEach(() => {
    specEngine = new SpecEngine(mockModelRouter);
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

  describe('generateCompleteSpec', () => {
    it('should generate complete spec workflow', async () => {
      // Mock requirements generation
      const mockRequirementsResponse: ModelResponse = {
        response: {
          content: `# Requirements Document

## Introduction

User authentication system for secure access to the application.

## Requirements

### Requirement 1

**User Story:** As a user, I want to log in with email and password, so that I can access my account

#### Acceptance Criteria

1. WHEN user enters valid credentials THEN system SHALL authenticate successfully
2. IF credentials are invalid THEN system SHALL display error message`,
          toolCalls: [],
          usage: { inputTokens: 100, outputTokens: 200, totalTokens: 300 },
          model: 'claude-3-5-sonnet-20241022',
          finishReason: 'stop'
        },
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-20241022',
        latencyMs: 1500,
        costUSD: 0.01
      };

      // Mock design generation
      const mockDesignResponse: ModelResponse = {
        response: {
          content: `# Auth System Technical Design

## Overview

Authentication system using JWT tokens and secure password handling.

## Architecture

Layered architecture with clear separation of concerns.

## Components

### Component: AuthController

**Description:** Handles authentication HTTP requests

**Responsibilities:**
- Validate input
- Coordinate with AuthService

**Interface:**
\`\`\`typescript
interface AuthController {
  login(req: Request, res: Response): Promise<void>;
}
\`\`\`

**Dependencies:** AuthService

### Component: AuthService

**Description:** Core authentication logic

**Responsibilities:**
- Authenticate users
- Generate tokens

**Interface:**
\`\`\`typescript
interface AuthService {
  authenticate(email: string, password: string): Promise<AuthResult>;
}
\`\`\`

**Dependencies:** UserRepository

## Diagrams

### System Context

\`\`\`mermaid
C4Context
    title Authentication System
    Person(user, "User")
    System(auth, "Auth System")
    Rel(user, auth, "authenticates")
\`\`\`

## Error Handling

Standard error handling with proper HTTP status codes.

## Testing Strategy

Unit and integration testing with 90% coverage target.`,
          toolCalls: [],
          usage: { inputTokens: 200, outputTokens: 600, totalTokens: 800 },
          model: 'claude-3-5-sonnet-20241022',
          finishReason: 'stop'
        },
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-20241022',
        latencyMs: 2000,
        costUSD: 0.02
      };

      // Mock task generation
      const mockTasksResponse: ModelResponse = {
        response: {
          content: `# Implementation Plan

- [ ] 1. Set up project structure
  - Create directory structure for controllers and services
  - Set up TypeScript configuration
  - _Requirements: foundation_

- [ ] 2. Implement AuthService
  - Create AuthService class with authentication logic
  - Add password verification and JWT generation
  - _Requirements: authentication-logic_

- [ ] 3. Implement AuthController
  - Create HTTP endpoints for login
  - Add input validation and error handling
  - _Requirements: http-api_

- [ ] 4. Write comprehensive tests
  - Unit tests for AuthService and AuthController
  - Integration tests for authentication flow
  - _Requirements: testing-coverage_`,
          toolCalls: [],
          usage: { inputTokens: 300, outputTokens: 800, totalTokens: 1100 },
          model: 'claude-3-5-sonnet-20241022',
          finishReason: 'stop'
        },
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-20241022',
        latencyMs: 2500,
        costUSD: 0.025
      };

      // Mock validation responses
      const mockValidationResponse: ModelResponse = {
        response: {
          content: 'Score: 8/10. Good coverage and structure.',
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

      vi.mocked(mockModelRouter.route)
        .mockResolvedValueOnce({ success: true, data: mockRequirementsResponse })
        .mockResolvedValueOnce({ success: true, data: mockValidationResponse })
        .mockResolvedValueOnce({ success: true, data: mockValidationResponse })
        .mockResolvedValueOnce({ success: true, data: mockValidationResponse })
        .mockResolvedValueOnce({ success: true, data: mockDesignResponse })
        .mockResolvedValueOnce({ success: true, data: mockValidationResponse })
        .mockResolvedValueOnce({ success: true, data: mockValidationResponse })
        .mockResolvedValueOnce({ success: true, data: mockValidationResponse })
        .mockResolvedValueOnce({ success: true, data: mockTasksResponse });

      const result = await specEngine.generateCompleteSpec(
        'Create a user authentication system',
        mockRepoContext
      );

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.requirements).toBeDefined();
        expect(result.data.design).toBeDefined();
        expect(result.data.tasks).toBeDefined();
        
        expect(result.data.requirements.requirements).toHaveLength(1);
        expect(result.data.design.components).toHaveLength(2);
        expect(result.data.tasks.tasks).toHaveLength(4);
      }
    });

    it('should handle requirements generation failure', async () => {
      vi.mocked(mockModelRouter.route).mockResolvedValue({ 
        success: false, 
        error: new Error('Model unavailable') 
      });

      const result = await specEngine.generateCompleteSpec(
        'Create a feature',
        mockRepoContext
      );

      expect(result.success).toBe(false);
      expect(result.error?.message).toContain('Model unavailable');
    });
  });

  describe('individual generators', () => {
    it('should generate requirements', async () => {
      const mockResponse: ModelResponse = {
        response: {
          content: `# Requirements Document

## Introduction

Test feature requirements.

## Requirements

### Requirement 1

**User Story:** As a user, I want functionality, so that I can achieve goals

#### Acceptance Criteria

1. WHEN user performs action THEN system SHALL respond`,
          toolCalls: [],
          usage: { inputTokens: 50, outputTokens: 100, totalTokens: 150 },
          model: 'claude-3-5-sonnet-20241022',
          finishReason: 'stop'
        },
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-20241022',
        latencyMs: 1000,
        costUSD: 0.005
      };

      vi.mocked(mockModelRouter.route).mockResolvedValue({ success: true, data: mockResponse });

      const result = await specEngine.generateRequirements(
        'Create test feature',
        mockRepoContext
      );

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.requirements).toHaveLength(1);
        expect(result.data.introduction).toContain('Test feature');
      }
    });

    it('should generate design from requirements', async () => {
      const mockRequirements = {
        introduction: 'Test requirements',
        requirements: [{
          id: 'req-1',
          title: 'Test Requirement',
          description: 'As a user, I want functionality, so that I can achieve goals',
          role: 'user',
          want: 'functionality',
          benefit: 'achieve goals',
          acceptanceCriteria: [{
            id: 'ac-1',
            description: 'WHEN user acts THEN system SHALL respond',
            type: 'when_then' as const,
            condition: 'user acts',
            expectedResult: 'system SHALL respond'
          }],
          priority: 'medium' as const
        }],
        metadata: {
          id: 'req-1',
          name: 'test-feature',
          version: '1.0.0',
          createdAt: new Date(),
          updatedAt: new Date(),
          author: 'Test',
          status: 'draft' as const
        }
      };

      const mockResponse: ModelResponse = {
        response: {
          content: `# Test Feature Design

## Overview

Technical design for test feature.

## Architecture

Simple architecture.

## Components

### Component: TestComponent

**Description:** Main component

**Responsibilities:**
- Handle requests

**Interface:**
\`\`\`typescript
interface TestComponent {
  process(): void;
}
\`\`\`

**Dependencies:** None`,
          toolCalls: [],
          usage: { inputTokens: 150, outputTokens: 300, totalTokens: 450 },
          model: 'claude-3-5-sonnet-20241022',
          finishReason: 'stop'
        },
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-20241022',
        latencyMs: 1500,
        costUSD: 0.012
      };

      // Mock validation calls
      const mockValidationResponse: ModelResponse = {
        response: {
          content: 'Score: 8/10. Good structure.',
          toolCalls: [],
          usage: { inputTokens: 50, outputTokens: 25, totalTokens: 75 },
          model: 'claude-3-5-sonnet-20241022',
          finishReason: 'stop'
        },
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-20241022',
        latencyMs: 300,
        costUSD: 0.002
      };

      vi.mocked(mockModelRouter.route)
        .mockResolvedValueOnce({ success: true, data: mockValidationResponse })
        .mockResolvedValueOnce({ success: true, data: mockValidationResponse })
        .mockResolvedValueOnce({ success: true, data: mockValidationResponse })
        .mockResolvedValueOnce({ success: true, data: mockResponse });

      const result = await specEngine.generateDesign(mockRequirements, mockRepoContext);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.components).toHaveLength(1);
        expect(result.data.components[0].name).toBe('TestComponent');
      }
    });
  });

  describe('validation', () => {
    it('should validate complete spec', async () => {
      const mockRequirements = {
        introduction: 'Test requirements with sufficient detail for validation',
        requirements: [{
          id: 'req-1',
          title: 'Test Requirement',
          description: 'As a user, I want functionality, so that I can achieve goals',
          role: 'user',
          want: 'functionality',
          benefit: 'achieve goals',
          acceptanceCriteria: [{
            id: 'ac-1',
            description: 'WHEN user acts THEN system SHALL respond',
            type: 'when_then' as const,
            condition: 'user acts',
            expectedResult: 'system SHALL respond'
          }],
          priority: 'medium' as const
        }],
        metadata: {
          id: 'req-1',
          name: 'test-feature',
          version: '1.0.0',
          createdAt: new Date(),
          updatedAt: new Date(),
          author: 'Test',
          status: 'draft' as const
        }
      };

      const mockDesign = {
        overview: 'Comprehensive technical design for the test feature with detailed architecture',
        architecture: {
          overview: 'Well-structured architecture with clear patterns',
          patterns: ['MVC'],
          constraints: ['Security'],
          decisions: []
        },
        components: [{
          name: 'TestComponent',
          description: 'Main component handling core functionality',
          responsibilities: ['Process requests', 'Validate input', 'Return responses'],
          interfaces: [{
            name: 'TestComponent',
            methods: [{
              name: 'process',
              parameters: [],
              returnType: 'void',
              description: 'Process requests'
            }],
            properties: []
          }],
          dependencies: []
        }],
        diagrams: [{
          type: 'c4' as const,
          title: 'System Context',
          content: 'C4Context\n    title Test System',
          description: 'System context diagram'
        }],
        dataModels: [],
        errorHandling: {
          errorTypes: [],
          strategies: [],
          logging: {
            levels: ['error'],
            format: 'json',
            destinations: ['console']
          }
        },
        testingStrategy: {
          levels: [{
            level: 'unit' as const,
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
          name: 'test-feature',
          version: '1.0.0',
          createdAt: new Date(),
          updatedAt: new Date(),
          author: 'Test',
          status: 'draft' as const
        }
      };

      const mockTasks = {
        tasks: [{
          id: 'task-1',
          title: 'Implement TestComponent with comprehensive functionality',
          description: 'Create TestComponent class with process method and proper error handling',
          type: 'implementation' as const,
          status: 'not_started' as const,
          priority: 'high' as const,
          estimatedHours: 4,
          assignedModel: 'claude-3-5-sonnet-20241022',
          requirements: ['req-1'],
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
          totalEstimatedHours: 4,
          totalEstimatedCost: 0.02,
          criticalPath: ['task-1'],
          parallelizable: []
        }
      };

      const result = await specEngine.validateCompleteSpec(
        mockRequirements,
        mockDesign,
        mockTasks
      );

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.requirements).toBeDefined();
        expect(result.data.design).toBeDefined();
        expect(result.data.tasks).toBeDefined();
        expect(result.data.overall).toBeDefined();
        expect(result.data.overall.isValid).toBe(true);
      }
    });
  });

  describe('utility methods', () => {
    it('should provide spec summary', () => {
      const mockRequirements = {
        introduction: 'Test',
        requirements: [{ id: '1' }, { id: '2' }] as any,
        metadata: {} as any
      };

      const mockDesign = {
        components: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] as any,
        overview: '',
        architecture: {} as any,
        diagrams: [],
        dataModels: [],
        errorHandling: {} as any,
        testingStrategy: {} as any,
        metadata: {} as any
      };

      const mockTasks = {
        tasks: [{ id: '1' }, { id: '2' }, { id: '3' }, { id: '4' }] as any,
        dependencies: [],
        estimates: [],
        modelPolicies: [],
        metadata: {
          totalEstimatedHours: 20,
          totalEstimatedCost: 0.5,
          criticalPath: ['task-1', 'task-2'],
          parallelizable: []
        }
      };

      const summary = specEngine.getSpecSummary(mockRequirements, mockDesign, mockTasks);

      expect(summary.requirementCount).toBe(2);
      expect(summary.componentCount).toBe(3);
      expect(summary.taskCount).toBe(4);
      expect(summary.estimatedHours).toBe(20);
      expect(summary.estimatedCost).toBe(0.5);
      expect(summary.criticalPath).toEqual(['task-1', 'task-2']);
    });

    it('should calculate spec health', () => {
      const mockRequirements = {
        introduction: 'Test',
        requirements: [{ title: 'auth requirement' }] as any,
        metadata: {} as any
      };

      const mockDesign = {
        components: [{ name: 'AuthService' }] as any,
        diagrams: [{ type: 'c4' }] as any,
        errorHandling: { errorTypes: [{ name: 'AuthError' }] } as any,
        overview: '',
        architecture: {} as any,
        dataModels: [],
        testingStrategy: {} as any,
        metadata: {} as any
      };

      const mockTasks = {
        tasks: [
          { type: 'implementation', estimatedHours: 5, assignedModel: 'claude', requirements: ['req-1'] },
          { type: 'testing', estimatedHours: 3, assignedModel: 'claude', requirements: ['req-1'] }
        ] as any,
        dependencies: [],
        estimates: [],
        modelPolicies: [],
        metadata: {} as any
      };

      const health = specEngine.getSpecHealth(mockRequirements, mockDesign, mockTasks);

      expect(health.completeness).toBeGreaterThan(0);
      expect(health.consistency).toBeGreaterThan(0);
      expect(health.implementability).toBeGreaterThan(0);
      expect(health.overall).toBeGreaterThan(0);
    });
  });

  describe('error handling', () => {
    it('should handle validation failures gracefully', async () => {
      const invalidRequirements = {
        introduction: '', // Empty introduction
        requirements: [], // No requirements
        metadata: null as any // Invalid metadata
      };

      const result = await specEngine.validateRequirements(invalidRequirements);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.isValid).toBe(false);
        expect(result.data.errors.length).toBeGreaterThan(0);
      }
    });

    it('should handle refinement operations', async () => {
      const mockRequirements = {
        introduction: 'Test requirements',
        requirements: [{
          id: 'req-1',
          title: 'Test',
          description: 'As a user, I want test, so that I can test',
          role: 'user',
          want: 'test',
          benefit: 'test',
          acceptanceCriteria: [{
            id: 'ac-1',
            description: 'WHEN test THEN system SHALL test',
            type: 'when_then' as const,
            condition: 'test',
            expectedResult: 'system SHALL test'
          }],
          priority: 'medium' as const
        }],
        metadata: {
          id: 'req-1',
          name: 'test',
          version: '1.0.0',
          createdAt: new Date(),
          updatedAt: new Date(),
          author: 'Test',
          status: 'draft' as const
        }
      };

      const mockResponse: ModelResponse = {
        response: {
          content: `# Enhanced Requirements

## Introduction

Enhanced test requirements with more detail.

## Requirements

### Requirement 1

**User Story:** As a user, I want enhanced test functionality, so that I can achieve better results

#### Acceptance Criteria

1. WHEN user performs enhanced action THEN system SHALL provide enhanced response`,
          toolCalls: [],
          usage: { inputTokens: 100, outputTokens: 200, totalTokens: 300 },
          model: 'claude-3-5-sonnet-20241022',
          finishReason: 'stop'
        },
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-20241022',
        latencyMs: 1200,
        costUSD: 0.008
      };

      vi.mocked(mockModelRouter.route).mockResolvedValue({ success: true, data: mockResponse });

      const result = await specEngine.refineRequirements(
        mockRequirements,
        'Add more detail and clarity'
      );

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.introduction).toContain('Enhanced');
        expect(result.data.metadata.version).toBe('1.0.1');
      }
    });
  });
});