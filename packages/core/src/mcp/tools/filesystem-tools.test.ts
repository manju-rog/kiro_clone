/**
 * Filesystem Tools Tests
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { FilesystemTools } from './filesystem-tools.js';
import { ToolCallRequest } from '../types.js';

// Mock fs promises
vi.mock('node:fs/promises', () => ({
  readFile: vi.fn(),
  writeFile: vi.fn(),
  readdir: vi.fn(),
  stat: vi.fn(),
  access: vi.fn(),
  mkdir: vi.fn()
}));

describe('FilesystemTools', () => {
  let tools: FilesystemTools;

  beforeEach(async () => {
    tools = new FilesystemTools({
      workspaceRoot: '/test/workspace',
      allowWrite: true,
      maxFileSize: 1024
    });
    vi.clearAllMocks();
  });

  describe('Tool Registration', () => {
    it('should provide filesystem tools', () => {
      const availableTools = tools.getTools();
      expect(availableTools.length).toBeGreaterThan(0);
      
      const toolNames = availableTools.map(t => t.name);
      expect(toolNames).toContain('read_file');
      expect(toolNames).toContain('list_directory');
      expect(toolNames).toContain('write_file');
    });

    it('should exclude write tools when disabled', () => {
      const readOnlyTools = new FilesystemTools({
        workspaceRoot: '/test/workspace',
        allowWrite: false
      });
      
      const availableTools = readOnlyTools.getTools();
      const toolNames = availableTools.map(t => t.name);
      
      expect(toolNames).toContain('read_file');
      expect(toolNames).not.toContain('write_file');
    });
  });

  describe('File Reading', () => {
    it('should read file successfully', async () => {
      const { stat, readFile } = await import('node:fs/promises');
      vi.mocked(stat).mockResolvedValue({ size: 100 } as any);
      vi.mocked(readFile).mockResolvedValue('file content');

      const request: ToolCallRequest = {
        name: 'read_file',
        arguments: { path: 'test.txt' }
      };

      const response = await tools.executeTool(request);
      
      expect(response.success).toBe(true);
      expect(response.result.content).toBe('file content');
      expect(response.result.size).toBe(100);
    });

    it('should reject files that are too large', async () => {
      const { stat } = await import('node:fs/promises');
      vi.mocked(stat).mockResolvedValue({ size: 2048 } as any); // Larger than maxFileSize

      const request: ToolCallRequest = {
        name: 'read_file',
        arguments: { path: 'large.txt' }
      };

      const response = await tools.executeTool(request);
      
      expect(response.success).toBe(false);
      expect(response.error).toContain('File too large');
    });

    it('should reject paths outside workspace', async () => {
      const request: ToolCallRequest = {
        name: 'read_file',
        arguments: { path: '../../../etc/passwd' }
      };

      const response = await tools.executeTool(request);
      
      expect(response.success).toBe(false);
      expect(response.error).toContain('Path outside workspace');
    });
  });

  describe('Directory Listing', () => {
    it('should list directory contents', async () => {
      const mockEntries = [
        { name: 'file1.txt', isDirectory: () => false, isFile: () => true },
        { name: 'subdir', isDirectory: () => true, isFile: () => false }
      ];
      
      const { readdir, stat } = await import('node:fs/promises');
      vi.mocked(readdir).mockResolvedValue(mockEntries as any);
      vi.mocked(stat).mockResolvedValue({ size: 100 } as any);

      const request: ToolCallRequest = {
        name: 'list_directory',
        arguments: { path: '.' }
      };

      const response = await tools.executeTool(request);
      
      expect(response.success).toBe(true);
      expect(response.result.entries).toHaveLength(2);
      expect(response.result.entries[0].name).toBe('file1.txt');
      expect(response.result.entries[0].type).toBe('file');
    });
  });

  describe('File Writing', () => {
    it('should write file successfully', async () => {
      const { stat, writeFile } = await import('node:fs/promises');
      vi.mocked(stat).mockResolvedValue({ size: 50 } as any);

      const request: ToolCallRequest = {
        name: 'write_file',
        arguments: { 
          path: 'output.txt',
          content: 'test content'
        }
      };

      const response = await tools.executeTool(request);
      
      expect(response.success).toBe(true);
      expect(response.result.written).toBe(true);
      expect(vi.mocked(writeFile)).toHaveBeenCalledWith(
        expect.stringContaining('output.txt'),
        'test content',
        'utf-8'
      );
    });

    it('should create directories when requested', async () => {
      const { stat, mkdir } = await import('node:fs/promises');
      vi.mocked(stat).mockResolvedValue({ size: 50 } as any);

      const request: ToolCallRequest = {
        name: 'write_file',
        arguments: { 
          path: 'new/dir/file.txt',
          content: 'content',
          create_dirs: true
        }
      };

      await tools.executeTool(request);
      
      expect(vi.mocked(mkdir)).toHaveBeenCalled();
    });
  });

  describe('Security Controls', () => {
    it('should respect blocked paths', async () => {
      const secureTools = new FilesystemTools({
        workspaceRoot: '/test/workspace',
        blockedPaths: ['secrets/', '.env']
      });

      const request: ToolCallRequest = {
        name: 'read_file',
        arguments: { path: 'secrets/api-key.txt' }
      };

      const response = await secureTools.executeTool(request);
      
      expect(response.success).toBe(false);
      expect(response.error).toContain('Access denied to blocked path');
    });

    it('should enforce allowed paths when specified', async () => {
      const restrictedTools = new FilesystemTools({
        workspaceRoot: '/test/workspace',
        allowedPaths: ['src/', 'docs/']
      });

      const request: ToolCallRequest = {
        name: 'read_file',
        arguments: { path: 'config/database.yml' }
      };

      const response = await restrictedTools.executeTool(request);
      
      expect(response.success).toBe(false);
      expect(response.error).toContain('Access denied to path');
    });
  });
});