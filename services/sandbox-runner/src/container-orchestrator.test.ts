/**
 * Tests for Container Orchestrator
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ContainerOrchestrator, ExecutionUtils } from './container-orchestrator.js';
import { ExecutionRequest, FileInput } from './types.js';

// Mock the DockerManager
vi.mock('./docker-manager.js', () => ({
  DockerManager: vi.fn().mockImplementation(() => ({
    createContainer: vi.fn().mockResolvedValue('test-container-id'),
    executeCommand: vi.fn().mockResolvedValue({
      exitCode: 0,
      stdout: 'Test output',
      stderr: '',
      executionTimeMs: 100,
      resourceUsage: {
        peakMemoryBytes: 1024 * 1024,
        cpuTimeMs: 50,
        diskIOBytes: 1024
      }
    }),
    destroyContainer: vi.fn().mockResolvedValue(undefined),
    listContainers: vi.fn().mockResolvedValue([]),
    getContainerLogs: vi.fn().mockResolvedValue({
      stdout: 'Container logs',
      stderr: ''
    }),
    copyFilesToContainer: vi.fn().mockResolvedValue(undefined),
    copyFilesFromContainer: vi.fn().mockResolvedValue({}),
    cleanup: vi.fn().mockResolvedValue(undefined),
    shutdown: vi.fn().mockResolvedValue(undefined)
  }))
}));

describe('ContainerOrchestrator', () => {
  let orchestrator: ContainerOrchestrator;

  beforeEach(() => {
    vi.clearAllMocks();
    orchestrator = new ContainerOrchestrator({
      maxConcurrentContainers: 5,
      defaultTimeoutMs: 30000
    });
  });

  afterEach(async () => {
    await orchestrator.shutdown();
  });

  describe('execute', () => {
    it('should execute a basic request', async () => {
      const request: ExecutionRequest = {
        command: ['echo', 'hello'],
        config: {
          image: 'node:20-alpine'
        }
      };

      const result = await orchestrator.execute(request);

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe('Test output');
      expect(result.executionTimeMs).toBe(100);
    });

    it('should execute request with files', async () => {
      const files: FileInput[] = [
        {
          path: 'test.js',
          content: 'console.log("Hello World");'
        }
      ];

      const request: ExecutionRequest = {
        command: ['node', 'test.js'],
        config: {
          image: 'node:20-alpine'
        },
        files
      };

      const result = await orchestrator.execute(request);

      expect(result.exitCode).toBe(0);
    });

    it('should execute request with input', async () => {
      const request: ExecutionRequest = {
        command: ['cat'],
        config: {
          image: 'alpine:latest'
        },
        input: 'test input data'
      };

      const result = await orchestrator.execute(request);

      expect(result.exitCode).toBe(0);
    });

    it('should respect concurrent container limit', async () => {
      const orchestratorLimited = new ContainerOrchestrator({
        maxConcurrentContainers: 1
      });

      const request: ExecutionRequest = {
        command: ['sleep', '1'],
        config: {
          image: 'alpine:latest'
        }
      };

      // Start first execution
      const execution1 = orchestratorLimited.execute(request);
      
      // Second execution should be rejected
      await expect(orchestratorLimited.execute(request))
        .rejects.toThrow('Maximum concurrent containers (1) exceeded');

      await execution1;
      await orchestratorLimited.shutdown();
    });
  });

  describe('executeForLanguage', () => {
    it('should execute for TypeScript', async () => {
      const result = await orchestrator.executeForLanguage(
        'typescript',
        ['npm', 'test'],
        {
          files: [
            {
              path: 'package.json',
              content: JSON.stringify({ scripts: { test: 'echo "test"' } })
            }
          ]
        }
      );

      expect(result.exitCode).toBe(0);
    });

    it('should execute for Python', async () => {
      const result = await orchestrator.executeForLanguage(
        'python',
        ['python', '-m', 'pytest'],
        {
          framework: 'pytest',
          files: [
            {
              path: 'test_example.py',
              content: 'def test_example(): assert True'
            }
          ]
        }
      );

      expect(result.exitCode).toBe(0);
    });

    it('should execute for Java with Maven', async () => {
      const result = await orchestrator.executeForLanguage(
        'java',
        ['mvn', 'test'],
        {
          framework: 'maven',
          files: [
            {
              path: 'pom.xml',
              content: '<project></project>'
            }
          ]
        }
      );

      expect(result.exitCode).toBe(0);
    });

    it('should throw error for unsupported language', async () => {
      await expect(
        orchestrator.executeForLanguage('unsupported', ['echo', 'hello'])
      ).rejects.toThrow('Unsupported language: unsupported');
    });
  });

  describe('getActiveContainers', () => {
    it('should return active containers', async () => {
      const containers = await orchestrator.getActiveContainers();
      expect(Array.isArray(containers)).toBe(true);
    });
  });

  describe('getContainerLogs', () => {
    it('should get container logs', async () => {
      const logs = await orchestrator.getContainerLogs('test-container-id');
      expect(logs.stdout).toBe('Container logs');
    });
  });

  describe('cleanup', () => {
    it('should cleanup containers', async () => {
      await expect(orchestrator.cleanup()).resolves.not.toThrow();
    });
  });
});

describe('ExecutionUtils', () => {
  let orchestrator: ContainerOrchestrator;
  let utils: ExecutionUtils;

  beforeEach(() => {
    orchestrator = new ContainerOrchestrator();
    utils = new ExecutionUtils(orchestrator);
  });

  afterEach(async () => {
    await orchestrator.shutdown();
  });

  describe('runTests', () => {
    it('should run JavaScript tests', async () => {
      const projectFiles: FileInput[] = [
        {
          path: 'package.json',
          content: JSON.stringify({
            scripts: { test: 'jest' },
            devDependencies: { jest: '^29.0.0' }
          })
        },
        {
          path: 'test.js',
          content: 'test("example", () => expect(1).toBe(1));'
        }
      ];

      const result = await utils.runTests(
        'javascript',
        ['npm', 'test'],
        projectFiles
      );

      expect(result.exitCode).toBe(0);
    });

    it('should run Python tests', async () => {
      const projectFiles: FileInput[] = [
        {
          path: 'test_example.py',
          content: 'def test_example(): assert True'
        }
      ];

      const result = await utils.runTests(
        'python',
        ['python', '-m', 'pytest'],
        projectFiles,
        { framework: 'pytest' }
      );

      expect(result.exitCode).toBe(0);
    });
  });

  describe('buildProject', () => {
    it('should build TypeScript project', async () => {
      const projectFiles: FileInput[] = [
        {
          path: 'tsconfig.json',
          content: JSON.stringify({ compilerOptions: { target: 'es2020' } })
        },
        {
          path: 'src/index.ts',
          content: 'console.log("Hello World");'
        }
      ];

      const result = await utils.buildProject(
        'typescript',
        ['npx', 'tsc'],
        projectFiles
      );

      expect(result.exitCode).toBe(0);
    });

    it('should build Go project', async () => {
      const projectFiles: FileInput[] = [
        {
          path: 'go.mod',
          content: 'module example\n\ngo 1.21'
        },
        {
          path: 'main.go',
          content: 'package main\n\nfunc main() { println("Hello") }'
        }
      ];

      const result = await utils.buildProject(
        'go',
        ['go', 'build'],
        projectFiles
      );

      expect(result.exitCode).toBe(0);
    });
  });

  describe('lintCode', () => {
    it('should lint JavaScript code', async () => {
      const sourceFiles: FileInput[] = [
        {
          path: '.eslintrc.json',
          content: JSON.stringify({ extends: ['eslint:recommended'] })
        },
        {
          path: 'src/index.js',
          content: 'console.log("Hello World");'
        }
      ];

      const result = await utils.lintCode(
        'javascript',
        ['npx', 'eslint', 'src/'],
        sourceFiles
      );

      expect(result.exitCode).toBe(0);
    });
  });

  describe('typeCheck', () => {
    it('should type check TypeScript code', async () => {
      const sourceFiles: FileInput[] = [
        {
          path: 'tsconfig.json',
          content: JSON.stringify({ compilerOptions: { strict: true } })
        },
        {
          path: 'src/index.ts',
          content: 'const x: number = 42;'
        }
      ];

      const result = await utils.typeCheck(
        'typescript',
        ['npx', 'tsc', '--noEmit'],
        sourceFiles
      );

      expect(result.exitCode).toBe(0);
    });
  });
});