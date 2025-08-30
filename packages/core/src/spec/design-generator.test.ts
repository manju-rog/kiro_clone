import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DesignGenerator } from './design-generator.js';
import { ModelRouter } from '../router/model-router.js';
import { RequirementsDoc, RepoContext, ModelResponse } from '../types/index.js';

// Mock ModelRouter
const mockModelRouter = {
  route: vi.fn()
} as unknown as ModelRouter;

describe('DesignGenerator', () => {
  let generator: DesignGenerator;
  let mockRequirements: RequirementsDoc;
  let mockRepoContext: RepoContext;

  beforeEach(() => {
    generator = new DesignGenerator(mockModelRouter);
    
    mockRequirements = {
      introduction: 'User authentication system for secure access',
      requirements: [{
        id: 'req-1',
        title: 'User Login',
        description: 'As a user, I want to log in with credentials, so that I can access my account',
        role: 'user',
        want: 'log in with credentials',
        benefit: 'access my account',
        acceptanceCriteria: [{
          id: 'ac-1',
          description: 'WHEN user enters valid credentials THEN system SHALL authenticate successfully',
          type: 'when_then',
          condition: 'user enters valid credentials',
          expectedResult: 'system SHALL authenticate successfully'
        }],
        priority: 'high'
      }],
      metadata: {
        id: 'spec-1',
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

  describe('generateDesign', () => {
    it('should generate design from requirements', async () => {
      const mockResponse: ModelResponse = {
        response: {
          content: `# Auth System Technical Design

## Overview

This design implements a secure user authentication system using JWT tokens and bcrypt password hashing.

## Architecture

The system follows a layered architecture with clear separation of concerns.

### Patterns
- Repository pattern for data access
- Middleware pattern for authentication
- Factory pattern for token generation

### Constraints
- Must use HTTPS in production
- Passwords must be hashed with bcrypt
- JWT tokens expire after 24 hours

## Components

### Component: AuthController

**Description:** Handles HTTP requests for authentication endpoints

**Responsibilities:**
- Validate user input
- Coordinate with AuthService
- Return appropriate HTTP responses

**Interface:**
\`\`\`typescript
interface AuthController {
  login(req: Request, res: Response): Promise<void>;
  logout(req: Request, res: Response): Promise<void>;
}
\`\`\`

**Dependencies:** AuthService, ValidationMiddleware

### Component: AuthService

**Description:** Core business logic for authentication

**Responsibilities:**
- Authenticate user credentials
- Generate JWT tokens
- Manage user sessions

**Interface:**
\`\`\`typescript
interface AuthService {
  authenticate(email: string, password: string): Promise<AuthResult>;
  generateToken(userId: string): Promise<string>;
}
\`\`\`

**Dependencies:** UserRepository, TokenService

## Diagrams

### System Context

\`\`\`mermaid
C4Context
    title Authentication System Context
    
    Person(user, "User", "Application user")
    System(authSystem, "Auth System", "Handles user authentication")
    System_Ext(database, "Database", "User data storage")
    
    Rel(user, authSystem, "Authenticates with")
    Rel(authSystem, database, "Stores/retrieves user data")
\`\`\`

### Authentication Flow

\`\`\`mermaid
sequenceDiagram
    title User Login Flow
    
    participant User
    participant AuthController
    participant AuthService
    participant Database
    
    User->>AuthController: POST /login
    AuthController->>AuthService: authenticate(email, password)
    AuthService->>Database: findUser(email)
    Database-->>AuthService: user data
    AuthService->>AuthService: validatePassword(password, hash)
    AuthService-->>AuthController: AuthResult
    AuthController-->>User: JWT token
\`\`\`

## Error Handling

### Error Types
- ValidationError: Invalid input data
- AuthenticationError: Invalid credentials
- AuthorizationError: Insufficient permissions

### Strategies
- Input validation at controller level
- Centralized error handling middleware
- Structured error responses

## Testing Strategy

### Unit Tests
- Test each component in isolation
- Mock external dependencies
- Achieve 90% code coverage

### Integration Tests
- Test API endpoints end-to-end
- Use test database
- Verify authentication flows

### Security Tests
- Test password hashing
- Verify JWT token validation
- Test rate limiting`,
          toolCalls: [],
          usage: { inputTokens: 200, outputTokens: 800, totalTokens: 1000 },
          model: 'claude-3-5-sonnet-20241022',
          finishReason: 'stop'
        },
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-20241022',
        latencyMs: 2000,
        costUSD: 0.02
      };

      vi.mocked(mockModelRouter.route).mockResolvedValue({ success: true, data: mockResponse });

      const result = await generator.generateDesign(mockRequirements, mockRepoContext);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.overview).toContain('authentication system');
        expect(result.data.components).toHaveLength(2);
        expect(result.data.components[0].name).toBe('AuthController');
        expect(result.data.components[1].name).toBe('AuthService');
        expect(result.data.diagrams).toHaveLength(2);
        expect(result.data.diagrams[0].type).toBe('c4');
        expect(result.data.diagrams[1].type).toBe('sequence');
      }
    });

    it('should handle model router errors', async () => {
      vi.mocked(mockModelRouter.route).mockResolvedValue({ 
        success: false, 
        error: new Error('Model unavailable') 
      });

      const result = await generator.generateDesign(mockRequirements, mockRepoContext);

      expect(result.success).toBe(false);
      expect(result.error?.message).toContain('Model unavailable');
    });

    it('should handle malformed model responses', async () => {
      const mockResponse: ModelResponse = {
        response: {
          content: 'Invalid design without proper structure',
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

      const result = await generator.generateDesign(mockRequirements, mockRepoContext);

      expect(result.success).toBe(true);
      if (result.success) {
        // Should still create a design object even with minimal content
        expect(result.data.overview).toBeDefined();
        expect(result.data.components).toBeDefined();
        expect(result.data.diagrams).toBeDefined();
      }
    });
  });

  describe('refineDesign', () => {
    it('should refine existing design', async () => {
      const existingDesign = {
        overview: 'Basic auth system',
        architecture: {
          overview: 'Simple layered architecture',
          patterns: ['MVC'],
          constraints: ['HTTPS only'],
          decisions: []
        },
        components: [{
          name: 'AuthController',
          description: 'Handles auth requests',
          responsibilities: ['Handle requests'],
          interfaces: [{
            name: 'AuthController',
            methods: [],
            properties: []
          }],
          dependencies: []
        }],
        diagrams: [],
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
          levels: [],
          frameworks: [],
          coverage: { target: 80, excludes: [], reports: [] },
          automation: { triggers: [], pipeline: [], notifications: [] }
        },
        metadata: {
          id: 'design-1',
          name: 'auth-system',
          version: '1.0.0',
          createdAt: new Date(),
          updatedAt: new Date(),
          author: 'Test',
          status: 'draft' as const
        }
      };

      const mockResponse: ModelResponse = {
        response: {
          content: `# Enhanced Auth System Design

## Overview

This enhanced design implements a comprehensive authentication system with advanced security features including rate limiting, account lockout, and audit logging.

## Architecture

The system uses a microservices architecture with event-driven communication.

### Patterns
- Repository pattern for data access
- Event sourcing for audit trails
- Circuit breaker for external services

## Components

### Component: AuthController

**Description:** Enhanced HTTP controller with comprehensive validation and security features

**Responsibilities:**
- Advanced input validation
- Rate limiting enforcement
- Security headers management
- Audit logging

**Interface:**
\`\`\`typescript
interface AuthController {
  login(req: Request, res: Response): Promise<void>;
  logout(req: Request, res: Response): Promise<void>;
  refreshToken(req: Request, res: Response): Promise<void>;
}
\`\`\`

**Dependencies:** AuthService, RateLimiter, AuditLogger`,
          toolCalls: [],
          usage: { inputTokens: 300, outputTokens: 400, totalTokens: 700 },
          model: 'claude-3-5-sonnet-20241022',
          finishReason: 'stop'
        },
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-20241022',
        latencyMs: 1500,
        costUSD: 0.015
      };

      vi.mocked(mockModelRouter.route).mockResolvedValue({ success: true, data: mockResponse });

      const result = await generator.refineDesign(
        existingDesign,
        'Add security features and rate limiting'
      );

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.overview).toContain('comprehensive authentication system');
        expect(result.data.metadata.version).toBe('1.0.1'); // Version incremented
      }
    });
  });

  describe('validateDesign', () => {
    it('should validate well-formed design', async () => {
      const validDesign = {
        overview: 'A comprehensive authentication system with JWT tokens and secure password handling.',
        architecture: {
          overview: 'Layered architecture with clear separation of concerns',
          patterns: ['Repository', 'Factory', 'Middleware'],
          constraints: ['HTTPS only', 'Password complexity requirements'],
          decisions: []
        },
        components: [{
          name: 'AuthService',
          description: 'Core authentication business logic',
          responsibilities: ['Authenticate users', 'Generate tokens', 'Validate sessions'],
          interfaces: [{
            name: 'AuthService',
            methods: [{
              name: 'authenticate',
              parameters: [],
              returnType: 'Promise<AuthResult>',
              description: 'Authenticates user credentials'
            }],
            properties: []
          }],
          dependencies: ['UserRepository', 'TokenService']
        }],
        diagrams: [{
          type: 'c4' as const,
          title: 'System Context',
          content: 'C4Context\n    title System Context\n    Person(user, "User")',
          description: 'High-level system context'
        }],
        dataModels: [],
        errorHandling: {
          errorTypes: [],
          strategies: [],
          logging: {
            levels: ['error', 'warn', 'info'],
            format: 'structured',
            destinations: ['console', 'file']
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
          coverage: { target: 85, excludes: [], reports: ['html'] },
          automation: { triggers: ['commit'], pipeline: ['test'], notifications: [] }
        },
        metadata: {
          id: 'design-1',
          name: 'auth-system',
          version: '1.0.0',
          createdAt: new Date(),
          updatedAt: new Date(),
          author: 'Test',
          status: 'draft' as const
        }
      };

      // Mock validation responses
      const mockValidationResponse: ModelResponse = {
        response: {
          content: 'Completeness score: 9/10. The design covers all major aspects comprehensively.',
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

      const result = await generator.validateDesign(validDesign);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.isValid).toBe(true);
        expect(result.data.errors).toHaveLength(0);
      }
    });

    it('should identify structural issues', async () => {
      const invalidDesign = {
        overview: '', // Empty overview
        architecture: {
          overview: '',
          patterns: [],
          constraints: [],
          decisions: []
        },
        components: [], // No components
        diagrams: [],
        dataModels: [],
        errorHandling: {
          errorTypes: [],
          strategies: [],
          logging: {
            levels: [],
            format: '',
            destinations: []
          }
        },
        testingStrategy: {
          levels: [],
          frameworks: [],
          coverage: { target: 0, excludes: [], reports: [] },
          automation: { triggers: [], pipeline: [], notifications: [] }
        },
        metadata: {
          id: 'design-1',
          name: 'auth-system',
          version: '1.0.0',
          createdAt: new Date(),
          updatedAt: new Date(),
          author: 'Test',
          status: 'draft' as const
        }
      };

      const result = await generator.validateDesign(invalidDesign);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.isValid).toBe(false);
        expect(result.data.errors.length).toBeGreaterThan(0);
        
        const errorMessages = result.data.errors.map(e => e.message);
        expect(errorMessages.some(msg => msg.includes('overview'))).toBe(true);
        expect(errorMessages.some(msg => msg.includes('component'))).toBe(true);
      }
    });
  });

  describe('diagram parsing', () => {
    it('should correctly identify diagram types', () => {
      const generator = new DesignGenerator(mockModelRouter);
      
      // Access private method for testing
      const parseDiagrams = (generator as any).parseDiagrams.bind(generator);
      
      const text = `
\`\`\`mermaid
C4Context
    title System Context Diagram
    Person(user, "User")
\`\`\`

\`\`\`mermaid
sequenceDiagram
    title Login Flow
    User->>System: login
\`\`\`

\`\`\`mermaid
flowchart TD
    A --> B
\`\`\`
`;

      const diagrams = parseDiagrams(text);
      
      expect(diagrams).toHaveLength(3);
      expect(diagrams[0].type).toBe('c4');
      expect(diagrams[0].title).toBe('System Context Diagram');
      expect(diagrams[1].type).toBe('sequence');
      expect(diagrams[1].title).toBe('Login Flow');
      expect(diagrams[2].type).toBe('flow');
    });
  });

  describe('component parsing', () => {
    it('should extract component information correctly', () => {
      const generator = new DesignGenerator(mockModelRouter);
      
      // Access private method for testing
      const parseComponents = (generator as any).parseComponents.bind(generator);
      
      const text = `
### Component: UserService

**Description:** Manages user data and operations

**Responsibilities:**
- Create new users
- Update user profiles
- Validate user data

**Dependencies:**
- UserRepository
- ValidationService

### Component: AuthController

**Description:** Handles authentication requests

**Responsibilities:**
- Process login requests
- Generate JWT tokens

**Dependencies:**
- AuthService
`;

      const components = parseComponents(text);
      
      expect(components).toHaveLength(2);
      expect(components[0].name).toBe('UserService');
      expect(components[0].description).toBe('Manages user data and operations');
      expect(components[0].responsibilities).toHaveLength(3);
      expect(components[0].dependencies).toHaveLength(2);
      expect(components[1].name).toBe('AuthController');
    });
  });

  describe('edge cases', () => {
    it('should handle empty requirements', async () => {
      const emptyRequirements = {
        ...mockRequirements,
        requirements: []
      };

      const mockResponse: ModelResponse = {
        response: {
          content: `# Minimal Design

## Overview

Basic design structure.

## Architecture

Simple architecture.

## Components

### Component: BasicComponent

**Description:** Basic component

**Responsibilities:**
- Basic functionality

**Dependencies:** None`,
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

      const result = await generator.generateDesign(emptyRequirements, mockRepoContext);
      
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
          content: `# Basic Design

## Overview

JavaScript-based design.

## Architecture

Standard architecture.

## Components

### Component: MainComponent

**Description:** Main component

**Responsibilities:**
- Core functionality`,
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

      const result = await generator.generateDesign(mockRequirements, minimalContext);
      
      expect(result.success).toBe(true);
    });
  });
});