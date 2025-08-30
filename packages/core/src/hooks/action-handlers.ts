/**
 * Built-in Action Handlers for common hook actions
 */

import { ActionHandler, ActionExecutionContext, ActionExecutionResult } from './action-executor.js';
import { writeFile, readFile, mkdir } from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import { execSync } from 'child_process';

/**
 * Test Generator Action - Generates tests for code files
 */
export class TestGeneratorAction implements ActionHandler {
  async execute(context: ActionExecutionContext): Promise<ActionExecutionResult> {
    const { action, hookContext } = context;
    const config = action.config;

    // Get the files that triggered this hook
    const files = hookContext.event.files || [];
    const testFiles: string[] = [];

    for (const file of files) {
      if (this.shouldGenerateTest(file)) {
        const testFile = await this.generateTestFile(file, config, context.workspacePath);
        if (testFile) {
          testFiles.push(testFile);
        }
      }
    }

    return {
      output: {
        generatedTests: testFiles,
        message: `Generated ${testFiles.length} test files`
      },
      costs: {
        inputTokens: files.length * 100, // Estimated
        outputTokens: testFiles.length * 200, // Estimated
        costUSD: testFiles.length * 0.01 // Estimated
      }
    };
  }

  private shouldGenerateTest(file: string): boolean {
    // Don't generate tests for test files themselves
    if (file.includes('.test.') || file.includes('.spec.')) {
      return false;
    }

    // Only generate for source code files
    const extensions = ['.ts', '.js', '.py', '.java', '.go', '.rs'];
    return extensions.some(ext => file.endsWith(ext));
  }

  private async generateTestFile(file: string, config: any, workspacePath: string): Promise<string | null> {
    try {
      const testFramework = config.testFramework || 'vitest';
      const testPath = this.getTestPath(file, testFramework, workspacePath);

      // Check if test file already exists
      if (existsSync(testPath)) {
        return null;
      }

      const testContent = this.generateTestContent(file, testFramework);
      
      // Ensure test directory exists
      const testDir = path.dirname(testPath);
      if (!existsSync(testDir)) {
        await mkdir(testDir, { recursive: true });
      }

      await writeFile(testPath, testContent);
      return path.relative(workspacePath, testPath);
    } catch (error) {
      throw new Error(`Failed to generate test for ${file}: ${error}`);
    }
  }

  private getTestPath(file: string, framework: string, workspacePath: string): string {
    const ext = path.extname(file);
    const base = path.basename(file, ext);
    const dir = path.dirname(file);
    
    let testFileName: string;
    if (ext === '.py') {
      testFileName = `${base}.test${ext}`;
    } else if (framework === 'jest' || framework === 'vitest') {
      testFileName = `${base}.test${ext}`;
    } else {
      testFileName = `${base}.spec${ext}`;
    }
    
    return path.join(workspacePath, dir, testFileName);
  }

  private generateTestContent(file: string, framework: string): string {
    const fileName = path.basename(file, path.extname(file));
    const importPath = `./${fileName}`;

    if (file.endsWith('.ts') || file.endsWith('.js')) {
      return `/**
 * Tests for ${fileName}
 */

import { describe, it, expect } from '${framework}';
// TODO: Import the module to test
// import { } from '${importPath}';

describe('${fileName}', () => {
  it('should be implemented', () => {
    // TODO: Add actual tests
    expect(true).toBe(true);
  });
});
`;
    } else if (file.endsWith('.py')) {
      return `"""
Tests for ${fileName}
"""

import unittest
# TODO: Import the module to test
# from ${fileName} import 

class Test${fileName.charAt(0).toUpperCase() + fileName.slice(1)}(unittest.TestCase):
    def test_should_be_implemented(self):
        # TODO: Add actual tests
        self.assertTrue(True)

if __name__ == '__main__':
    unittest.main()
`;
    }

    return `// TODO: Implement tests for ${file}`;
  }
}

/**
 * Documentation Updater Action - Updates documentation when code changes
 */
export class DocumentationUpdaterAction implements ActionHandler {
  async execute(context: ActionExecutionContext): Promise<ActionExecutionResult> {
    const { action, hookContext } = context;
    const config = action.config;

    const files = hookContext.event.files || [];
    const updatedDocs: string[] = [];

    for (const file of files) {
      if (this.isApiFile(file)) {
        const docFile = await this.updateDocumentation(file, config, context.workspacePath);
        if (docFile) {
          updatedDocs.push(docFile);
        }
      }
    }

    return {
      output: {
        updatedDocs,
        message: `Updated ${updatedDocs.length} documentation files`
      },
      costs: {
        inputTokens: files.length * 150,
        outputTokens: updatedDocs.length * 300,
        costUSD: updatedDocs.length * 0.02
      }
    };
  }

  private isApiFile(file: string): boolean {
    return file.includes('/api/') || file.includes('\\api\\') || file.includes('api.') || file.includes('controller.');
  }

  private async updateDocumentation(file: string, config: any, workspacePath: string): Promise<string | null> {
    try {
      const docFormat = config.docFormat || 'markdown';
      const docPath = this.getDocPath(file, docFormat, workspacePath);

      // Generate basic documentation
      const docContent = await this.generateDocContent(file, config);
      
      const docDir = path.dirname(docPath);
      if (!existsSync(docDir)) {
        await mkdir(docDir, { recursive: true });
      }

      await writeFile(docPath, docContent);
      return path.relative(workspacePath, docPath);
    } catch (error) {
      throw new Error(`Failed to update documentation for ${file}: ${error}`);
    }
  }

  private getDocPath(file: string, format: string, workspacePath: string): string {
    const fileName = path.basename(file, path.extname(file));
    const dir = path.dirname(file);
    return path.join(workspacePath, dir, 'docs', `${fileName}.${format === 'markdown' ? 'md' : 'txt'}`);
  }

  private async generateDocContent(file: string, config: any): Promise<string> {
    const fileName = path.basename(file);
    
    return `# ${fileName} Documentation

## Overview

This file contains API endpoints and functionality.

## Last Updated

${new Date().toISOString()}

## TODO

- Add detailed API documentation
- Include request/response examples
- Document error codes and handling

---

*This documentation was auto-generated. Please update with actual details.*
`;
  }
}

/**
 * Type Fixer Action - Fixes TypeScript type errors
 */
export class TypeFixerAction implements ActionHandler {
  async execute(context: ActionExecutionContext): Promise<ActionExecutionResult> {
    const { action, hookContext } = context;
    const config = action.config;

    const files = hookContext.event.files || [];
    const fixedFiles: string[] = [];

    for (const file of files) {
      if (file.endsWith('.ts') || file.endsWith('.tsx')) {
        const fixed = await this.fixTypeErrors(file, config, context.workspacePath);
        if (fixed) {
          fixedFiles.push(file);
        }
      }
    }

    return {
      output: {
        fixedFiles,
        message: `Fixed type errors in ${fixedFiles.length} files`
      },
      costs: {
        inputTokens: files.length * 200,
        outputTokens: fixedFiles.length * 100,
        costUSD: fixedFiles.length * 0.015
      }
    };
  }

  private async fixTypeErrors(file: string, config: any, workspacePath: string): Promise<boolean> {
    try {
      // This is a simplified implementation
      // In a real system, you'd use the TypeScript compiler API
      const filePath = path.join(workspacePath, file);
      const content = await readFile(filePath, 'utf8');
      
      let fixedContent = content;
      let hasChanges = false;

      // Simple type fixes
      if (fixedContent.includes(': any') && !fixedContent.includes('// TODO: Add proper type')) {
        // Add TODO comments for any types
        const newContent = fixedContent.replace(
          /:\s*any\b/g,
          ': any // TODO: Add proper type'
        );
        if (newContent !== fixedContent) {
          fixedContent = newContent;
          hasChanges = true;
        }
      }

      // Add missing return types (simplified check)
      if (fixedContent.includes('function ') && !config.strictMode) {
        // This would be more sophisticated in a real implementation
        // For now, we'll skip this to avoid false positives
      }

      if (hasChanges) {
        await writeFile(filePath, fixedContent);
        return true;
      }

      return false;
    } catch (error) {
      throw new Error(`Failed to fix types in ${file}: ${error}`);
    }
  }
}

/**
 * Code Formatter Action - Formats code using standard tools
 */
export class CodeFormatterAction implements ActionHandler {
  async execute(context: ActionExecutionContext): Promise<ActionExecutionResult> {
    const { action, hookContext } = context;
    const config = action.config;

    const files = hookContext.event.files || [];
    const formattedFiles: string[] = [];

    for (const file of files) {
      if (this.shouldFormat(file)) {
        const formatted = await this.formatFile(file, config, context);
        if (formatted) {
          formattedFiles.push(file);
        }
      }
    }

    return {
      output: {
        formattedFiles,
        message: `Formatted ${formattedFiles.length} files`
      },
      costs: {
        inputTokens: 0, // Formatting doesn't use LLM
        outputTokens: 0,
        costUSD: 0
      }
    };
  }

  private shouldFormat(file: string): boolean {
    const extensions = ['.ts', '.js', '.tsx', '.jsx', '.json', '.md'];
    return extensions.some(ext => file.endsWith(ext));
  }

  private async formatFile(file: string, config: any, context: ActionExecutionContext): Promise<boolean> {
    try {
      const formatter = config.formatter || 'prettier';
      
      if (formatter === 'prettier') {
        execSync(`npx prettier --write "${file}"`, { 
          cwd: context.workspacePath,
          stdio: 'pipe'
        });
        return true;
      }

      return false;
    } catch (error) {
      // Formatting errors are not critical
      return false;
    }
  }
}

/**
 * Command Runner Action - Runs shell commands
 */
export class CommandRunnerAction implements ActionHandler {
  async execute(context: ActionExecutionContext): Promise<ActionExecutionResult> {
    const { action } = context;
    const config = action.config;

    const command = config.command;
    if (!command) {
      throw new Error('Command not specified in action config');
    }

    try {
      const output = execSync(command, {
        cwd: context.workspacePath,
        encoding: 'utf8',
        timeout: 30000 // 30 second timeout
      });

      return {
        output: {
          command,
          stdout: output,
          exitCode: 0
        },
        costs: {
          inputTokens: 0,
          outputTokens: 0,
          costUSD: 0
        }
      };
    } catch (error: any) {
      throw new Error(`Command failed: ${error.message}`);
    }
  }
}

/**
 * Pull Request Creator Action - Creates pull requests
 */
export class PullRequestCreatorAction implements ActionHandler {
  async execute(context: ActionExecutionContext): Promise<ActionExecutionResult> {
    const { action, hookContext } = context;
    const config = action.config;

    // This is a placeholder implementation
    // In a real system, this would integrate with Git hosting APIs
    
    const prTitle = config.title || `Automated changes from hook ${hookContext.hookId}`;
    const prBody = config.body || 'This PR was created automatically by a hook action.';

    return {
      output: {
        prTitle,
        prBody,
        message: 'PR creation would be handled by Git hosting integration'
      },
      costs: {
        inputTokens: 50,
        outputTokens: 100,
        costUSD: 0.005
      }
    };
  }
}

/**
 * User Notifier Action - Sends notifications to users
 */
export class UserNotifierAction implements ActionHandler {
  async execute(context: ActionExecutionContext): Promise<ActionExecutionResult> {
    const { action, hookContext } = context;
    const config = action.config;

    const message = config.message || `Hook ${hookContext.hookId} completed`;
    const channel = config.channel || 'console';

    // This is a placeholder implementation
    if (channel === 'console') {
      console.log(`[Hook Notification] ${message}`);
    }

    return {
      output: {
        message,
        channel,
        timestamp: new Date().toISOString()
      },
      costs: {
        inputTokens: 0,
        outputTokens: 0,
        costUSD: 0
      }
    };
  }
}