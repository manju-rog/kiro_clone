/**
 * Tests for Action Handlers
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  TestGeneratorAction,
  DocumentationUpdaterAction,
  TypeFixerAction,
  UserNotifierAction
} from './action-handlers.js';
import { ActionExecutionContext } from './action-executor.js';
import { HookAction, HookContext } from './types.js';
import { tmpdir } from 'os';
import { mkdtemp, rm, writeFile, readFile, mkdir } from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';

describe('Action Handlers', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(tmpdir(), 'action-handlers-test-'));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  describe('TestGeneratorAction', () => {
    it('should generate test files for source code', async () => {
      const handler = new TestGeneratorAction();
      
      // Create a source file
      const sourceFile = path.join(tempDir, 'utils.ts');
      await writeFile(sourceFile, 'export function add(a: number, b: number) { return a + b; }');

      const context = createTestContext(['utils.ts'], {
        testFramework: 'vitest'
      }, tempDir);

      const result = await handler.execute(context);

      expect(result.output.generatedTests).toHaveLength(1);
      expect(result.output.generatedTests[0]).toContain('utils.test.ts');
      
      // Check if test file was actually created
      const testFile = path.join(tempDir, 'utils.test.ts');
      expect(existsSync(testFile)).toBe(true);
      
      const testContent = await readFile(testFile, 'utf8');
      expect(testContent).toContain('describe(\'utils\'');
      expect(testContent).toContain('vitest');
    });

    it('should not generate tests for test files', async () => {
      const handler = new TestGeneratorAction();
      
      const context = createTestContext(['utils.test.ts'], {
        testFramework: 'vitest'
      }, tempDir);

      const result = await handler.execute(context);

      expect(result.output.generatedTests).toHaveLength(0);
    });

    it('should generate Python tests', async () => {
      const handler = new TestGeneratorAction();
      
      // Create a Python source file
      const sourceFile = path.join(tempDir, 'calculator.py');
      await writeFile(sourceFile, 'def add(a, b):\n    return a + b');

      const context = createTestContext(['calculator.py'], {
        testFramework: 'unittest'
      }, tempDir);

      const result = await handler.execute(context);

      expect(result.output.generatedTests).toHaveLength(1);
      
      const testFile = path.join(tempDir, 'calculator.test.py');
      expect(existsSync(testFile)).toBe(true);
      
      const testContent = await readFile(testFile, 'utf8');
      expect(testContent).toContain('unittest');
      expect(testContent).toContain('TestCalculator');
    });
  });

  describe('DocumentationUpdaterAction', () => {
    it('should generate documentation for API files', async () => {
      const handler = new DocumentationUpdaterAction();
      
      // Create an API file
      const apiDir = path.join(tempDir, 'api');
      await mkdir(apiDir, { recursive: true });
      const apiFile = path.join(apiDir, 'users.ts');
      await writeFile(apiFile, 'export class UsersController {}');

      const context = createTestContext(['api/users.ts'], {
        docFormat: 'markdown'
      }, tempDir);

      const result = await handler.execute(context);

      expect(result.output.updatedDocs).toHaveLength(1);
      
      const docFile = path.join(tempDir, 'api', 'docs', 'users.md');
      expect(existsSync(docFile)).toBe(true);
      
      const docContent = await readFile(docFile, 'utf8');
      expect(docContent).toContain('# users.ts Documentation');
      expect(docContent).toContain('## Overview');
    });

    it('should skip non-API files', async () => {
      const handler = new DocumentationUpdaterAction();
      
      const context = createTestContext(['utils.ts'], {
        docFormat: 'markdown'
      }, tempDir);

      const result = await handler.execute(context);

      expect(result.output.updatedDocs).toHaveLength(0);
    });
  });

  describe('TypeFixerAction', () => {
    it('should add TODO comments for any types', async () => {
      const handler = new TypeFixerAction();
      
      // Create a TypeScript file with any types
      const tsFile = path.join(tempDir, 'example.ts');
      const originalContent = 'function test(param: any) { return param; }';
      await writeFile(tsFile, originalContent);

      const context = createTestContext(['example.ts'], {
        strictMode: false
      }, tempDir);

      const result = await handler.execute(context);

      expect(result.output.fixedFiles).toHaveLength(1);
      
      const fixedContent = await readFile(tsFile, 'utf8');
      expect(fixedContent).toContain('any // TODO: Add proper type');
    });

    it('should skip files without type issues', async () => {
      const handler = new TypeFixerAction();
      
      // Create a TypeScript file without any types
      const tsFile = path.join(tempDir, 'example.ts');
      const originalContent = 'function test(param: string): string { return param; }';
      await writeFile(tsFile, originalContent);

      const context = createTestContext(['example.ts'], {
        strictMode: false
      }, tempDir);

      const result = await handler.execute(context);

      expect(result.output.fixedFiles).toHaveLength(0);
    });
  });

  describe('UserNotifierAction', () => {
    it('should send console notifications', async () => {
      const handler = new UserNotifierAction();
      
      const context = createTestContext([], {
        message: 'Test notification',
        channel: 'console'
      }, tempDir);

      const result = await handler.execute(context);

      expect(result.output.message).toBe('Test notification');
      expect(result.output.channel).toBe('console');
      expect(result.output.timestamp).toBeDefined();
    });

    it('should use default message when not provided', async () => {
      const handler = new UserNotifierAction();
      
      const context = createTestContext([], {
        channel: 'console'
      }, tempDir);

      const result = await handler.execute(context);

      expect(result.output.message).toContain('Hook test-hook completed');
    });
  });
});

// Helper function to create test context
function createTestContext(files: string[], config: any, workspacePath?: string): ActionExecutionContext {
  const action: HookAction = {
    id: 'test-action',
    type: 'generate_tests',
    config,
    timeout: 5000,
    retries: 1
  };

  const hookContext: HookContext = {
    hookId: 'test-hook',
    triggerId: 'test-trigger',
    event: {
      type: 'file_change',
      data: { changeType: 'modified' },
      files,
      timestamp: new Date()
    },
    workspace: workspacePath || tempDir,
    timestamp: new Date(),
    metadata: {}
  };

  return {
    action,
    hookContext,
    workspacePath: workspacePath || tempDir
  };
}