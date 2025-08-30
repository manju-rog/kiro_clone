import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RequirementsGenerator } from './requirements-generator.js';
import { ModelRouter } from '../router/model-router.js';
import { RepoContext, ModelResponse, ChatResponse } from '../types/index.js';

// Mock ModelRouter
const mockModelRouter = {
  route: vi.fn()
} as unknown as ModelRouter;

describe('RequirementsGenerator', () => {
  let generator: RequirementsGenerator;
  let mockRepoContext: RepoContext;

  beforeEach(() => {
    generator = new RequirementsGenerator(mockModelRouter);
    mockRepoContext = {
      rootPath: '/test/repo',
      gitBranch: 'main',
      language: 'typescript',
      framework: 'react',
      packageManager: 'npm',
      testFramework: 'vitest'
    };
    vi.clearAllMocks();
  });

  describe('generateRequirements', () => {
    it('should generate requirements from user prompt', async () => {
      const mockResponse: ModelResponse = {
        response: {
          content: `# Requirements Document

## Introduction

This feature will implement a user authentication system for the application.

## Requirements

### Requirement 1

**User Story:** As a user, I want to log in with email and password, so that I can access my account

#### Acceptance Criteria

1. WHEN a user enters valid credentials THEN the system SHALL authenticate and redirect to dashboard
2. IF credentials are invalid THEN the system SHALL display an error message
3. WHEN login fails 3 times THEN the system SHALL lock the account for 15 minutes`,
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

      vi.mocked(mockModelRouter.route).mockResolvedValue({ success: true, data: mockResponse });

      const result = await generator.generateRequirements(
        'Create a user authentication system',
        mockRepoContext
      );

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.introduction).toContain('authentication system');
        expect(result.data.requirements).toHaveLength(1);
        expect(result.data.requirements[0].role).toBe('user');
        expect(result.data.requirements[0].want).toContain('log in');
        expect(result.data.requirements[0].benefit).toContain('access my account');
        expect(result.data.requirements[0].acceptanceCriteria).toHaveLength(3);
        expect(result.data.metadata.status).toBe('draft');
      }
    });

    it('should handle model router errors', async () => {
      vi.mocked(mockModelRouter.route).mockResolvedValue({ 
        success: false, 
        error: new Error('Model unavailable') 
      });

      const result = await generator.generateRequirements(
        'Create a feature',
        mockRepoContext
      );

      expect(result.success).toBe(false);
      expect(result.error?.message).toContain('Model unavailable');
    });

    it('should handle malformed model responses', async () => {
      const mockResponse: ModelResponse = {
        response: {
          content: 'Invalid response without proper structure',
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

      const result = await generator.generateRequirements(
        'Create a feature',
        mockRepoContext
      );

      expect(result.success).toBe(false);
      expect(result.error?.message).toContain('Could not find requirements section');
    });
  });

  describe('refineRequirements', () => {
    it('should refine existing requirements', async () => {
      const existingRequirements = {
        introduction: 'Basic auth system',
        requirements: [{
          id: 'req-1',
          title: 'Login',
          description: 'As a user, I want to login, so that I can use the app',
          role: 'user',
          want: 'login',
          benefit: 'use the app',
          acceptanceCriteria: [{
            id: 'ac-1',
            description: 'WHEN user logs in THEN system SHALL authenticate',
            type: 'when_then' as const,
            condition: 'user logs in',
            expectedResult: 'system SHALL authenticate'
          }],
          priority: 'medium' as const
        }],
        metadata: {
          id: 'spec-1',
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
          content: `# Requirements Document

## Introduction

This feature implements a comprehensive user authentication system with security best practices.

## Requirements

### Requirement 1

**User Story:** As a user, I want to log in with email and password using secure authentication, so that I can safely access my personal account

#### Acceptance Criteria

1. WHEN a user enters valid email and password THEN the system SHALL authenticate using bcrypt hashing
2. IF credentials are invalid THEN the system SHALL display a generic error message without revealing which field is wrong
3. WHEN login fails 3 times THEN the system SHALL temporarily lock the account for 15 minutes`,
          toolCalls: [],
          usage: { inputTokens: 150, outputTokens: 250, totalTokens: 400 },
          model: 'claude-3-5-sonnet-20241022',
          finishReason: 'stop'
        },
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-20241022',
        latencyMs: 1200,
        costUSD: 0.012
      };

      vi.mocked(mockModelRouter.route).mockResolvedValue({ success: true, data: mockResponse });

      const result = await generator.refineRequirements(
        existingRequirements,
        'Add security considerations'
      );

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.introduction).toContain('comprehensive');
        expect(result.data.requirements[0].want).toContain('secure authentication');
        expect(result.data.metadata.version).toBe('1.0.1'); // Version incremented
      }
    });
  });

  describe('validateRequirements', () => {
    it('should validate well-formed requirements', async () => {
      const validRequirements = {
        introduction: 'A comprehensive authentication system for secure user access.',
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
            type: 'when_then' as const,
            condition: 'user enters valid credentials',
            expectedResult: 'system SHALL authenticate successfully'
          }],
          priority: 'high' as const
        }],
        metadata: {
          id: 'spec-1',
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
          content: 'Completeness score: 8/10. The requirements cover the main functionality well.',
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

      const result = await generator.validateRequirements(validRequirements);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.isValid).toBe(true);
        expect(result.data.errors).toHaveLength(0);
      }
    });

    it('should identify structural issues', async () => {
      const invalidRequirements = {
        introduction: '', // Empty introduction
        requirements: [{
          id: 'req-1',
          title: 'Login',
          description: 'Login functionality',
          role: '', // Missing role
          want: 'login',
          benefit: 'access',
          acceptanceCriteria: [], // No acceptance criteria
          priority: 'invalid' as any // Invalid priority
        }],
        metadata: {
          id: 'spec-1',
          name: 'auth-system',
          version: '1.0.0',
          createdAt: new Date(),
          updatedAt: new Date(),
          author: 'Test',
          status: 'draft' as const
        }
      };

      const result = await generator.validateRequirements(invalidRequirements);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.isValid).toBe(false);
        expect(result.data.errors.length).toBeGreaterThan(0);
        
        const errorMessages = result.data.errors.map(e => e.message);
        expect(errorMessages.some(msg => msg.includes('introduction'))).toBe(true);
        expect(errorMessages.some(msg => msg.includes('acceptance criteria'))).toBe(true);
        expect(errorMessages.some(msg => msg.includes('priority'))).toBe(true);
      }
    });
  });

  describe('EARS format validation', () => {
    it('should validate correct EARS patterns', () => {
      const generator = new RequirementsGenerator(mockModelRouter);
      
      // Access private method for testing
      const isValidEARS = (generator as any).isValidEARSFormat.bind(generator);

      expect(isValidEARS('WHEN user clicks button THEN system SHALL save data')).toBe(true);
      expect(isValidEARS('IF user is authenticated THEN system SHALL show dashboard')).toBe(true);
      expect(isValidEARS('GIVEN user has permissions WHEN user accesses page THEN system SHALL display content')).toBe(true);
      expect(isValidEARS('WHERE user is admin system SHALL allow configuration')).toBe(true);
      
      // Invalid formats
      expect(isValidEARS('User should be able to login')).toBe(false);
      expect(isValidEARS('The system will authenticate users')).toBe(false);
    });
  });

  describe('user story parsing', () => {
    it('should extract role, want, and benefit correctly', async () => {
      const generator = new RequirementsGenerator(mockModelRouter);
      
      const requirementsText = `
### Requirement 1

**User Story:** As a developer, I want to write unit tests easily, so that I can ensure code quality

#### Acceptance Criteria

1. WHEN developer runs tests THEN system SHALL execute all test cases
2. IF test fails THEN system SHALL display clear error message
`;

      // Access private method for testing
      const parseUserStories = (generator as any).parseUserStories.bind(generator);
      const result = await parseUserStories(requirementsText);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toHaveLength(1);
        expect(result.data[0].role).toBe('developer');
        expect(result.data[0].want).toBe('write unit tests easily');
        expect(result.data[0].benefit).toBe('I can ensure code quality');
        expect(result.data[0].acceptanceCriteria).toHaveLength(2);
      }
    });
  });

  describe('edge cases', () => {
    it('should handle empty user prompt', async () => {
      const result = await generator.generateRequirements('', mockRepoContext);
      
      // Should still attempt to generate but may produce minimal requirements
      expect(mockModelRouter.route).toHaveBeenCalled();
    });

    it('should handle missing repo context fields', async () => {
      const minimalContext: RepoContext = {
        rootPath: '/test',
        gitBranch: 'main',
        language: 'javascript'
      };

      const mockResponse: ModelResponse = {
        response: {
          content: `# Requirements Document

## Introduction

Basic feature implementation.

## Requirements

### Requirement 1

**User Story:** As a user, I want basic functionality, so that I can use the feature

#### Acceptance Criteria

1. WHEN user interacts THEN system SHALL respond`,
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

      const result = await generator.generateRequirements(
        'Create basic feature',
        minimalContext
      );

      expect(result.success).toBe(true);
    });

    it('should handle very long user prompts', async () => {
      const longPrompt = 'Create a feature that '.repeat(100) + 'does something complex';
      
      const mockResponse: ModelResponse = {
        response: {
          content: `# Requirements Document

## Introduction

Complex feature with multiple requirements.

## Requirements

### Requirement 1

**User Story:** As a user, I want complex functionality, so that I can achieve my goals

#### Acceptance Criteria

1. WHEN user performs action THEN system SHALL handle complexity`,
          toolCalls: [],
          usage: { inputTokens: 500, outputTokens: 200, totalTokens: 700 },
          model: 'claude-3-5-sonnet-20241022',
          finishReason: 'stop'
        },
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-20241022',
        latencyMs: 2000,
        costUSD: 0.02
      };

      vi.mocked(mockModelRouter.route).mockResolvedValue({ success: true, data: mockResponse });

      const result = await generator.generateRequirements(longPrompt, mockRepoContext);
      
      expect(result.success).toBe(true);
      expect(mockModelRouter.route).toHaveBeenCalledWith(
        expect.objectContaining({
          messages: expect.arrayContaining([
            expect.objectContaining({
              content: expect.stringContaining(longPrompt)
            })
          ])
        })
      );
    });
  });
});