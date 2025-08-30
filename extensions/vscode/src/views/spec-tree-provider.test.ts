import { describe, it, expect, beforeEach, vi, Mock } from 'vitest';
import * as vscode from 'vscode';
import * as fs from 'fs/promises';
import { SpecTreeProvider, SpecTreeItem } from './spec-tree-provider';
import { OrchestratorClient } from '../services/orchestrator-client';
import { TelemetryService } from '../services/telemetry-service';

// Mock VS Code API
vi.mock('vscode', () => ({
  TreeItem: class TreeItem {
    constructor(label: string, collapsibleState: number) {
      this.label = label;
      this.collapsibleState = collapsibleState;
    }
  },
  TreeItemCollapsibleState: {
    None: 0,
    Collapsed: 1,
    Expanded: 2
  },
  ThemeIcon: vi.fn().mockImplementation((id, color) => ({ id, color })),
  ThemeColor: vi.fn().mockImplementation((id) => ({ id })),
  Uri: {
    file: vi.fn().mockImplementation((path) => ({ fsPath: path }))
  },
  workspace: {
    findFiles: vi.fn(),
    createFileSystemWatcher: vi.fn().mockReturnValue({
      onDidCreate: vi.fn(),
      onDidChange: vi.fn(),
      onDidDelete: vi.fn(),
      dispose: vi.fn()
    })
  },
  EventEmitter: vi.fn().mockImplementation(() => ({
    event: vi.fn(),
    fire: vi.fn()
  }))
}));

// Mock fs/promises
vi.mock('fs/promises', () => ({
  readFile: vi.fn(),
  stat: vi.fn(),
  access: vi.fn()
}));

describe('SpecTreeProvider', () => {
  let provider: SpecTreeProvider;
  let mockOrchestratorClient: OrchestratorClient;
  let mockTelemetryService: TelemetryService;

  beforeEach(() => {
    mockOrchestratorClient = {} as OrchestratorClient;
    mockTelemetryService = {} as TelemetryService;
    
    provider = new SpecTreeProvider(mockOrchestratorClient, mockTelemetryService);
  });

  describe('getChildren', () => {
    it('should return empty array when no workspace folders', async () => {
      (vscode.workspace.findFiles as Mock).mockResolvedValue([]);
      
      const children = await provider.getChildren();
      
      expect(children).toEqual([]);
    });

    it('should return spec items for root level', async () => {
      const mockSpecFiles = [
        { fsPath: '/workspace/.kiro/specs/test-spec/requirements.md' }
      ];
      
      (vscode.workspace.findFiles as Mock).mockResolvedValue(mockSpecFiles);
      (fs.stat as Mock).mockResolvedValue({
        birthtime: new Date('2024-01-01'),
        mtime: new Date('2024-01-02')
      });
      (fs.access as Mock).mockResolvedValue(undefined);
      (fs.readFile as Mock).mockResolvedValue('# Test Requirements\n\nSome content here.');

      const children = await provider.getChildren();
      
      expect(children).toHaveLength(1);
      expect(children[0]).toBeInstanceOf(SpecTreeItem);
      expect(children[0].label).toBe('test-spec');
      expect(children[0].contextValue).toBe('spec');
    });

    it('should return spec documents for spec level', async () => {
      const mockSpecInfo = {
        name: 'test-spec',
        path: '/workspace/.kiro/specs/test-spec',
        status: 'draft' as const,
        documents: [
          {
            name: 'Requirements',
            path: '/workspace/.kiro/specs/test-spec/requirements.md',
            type: 'requirements' as const,
            status: 'draft' as const,
            lastModified: new Date()
          }
        ],
        createdAt: new Date(),
        lastModified: new Date()
      };

      const specItem = new SpecTreeItem(
        'test-spec',
        vscode.TreeItemCollapsibleState.Expanded,
        'spec',
        mockSpecInfo
      );

      const children = await provider.getChildren(specItem);
      
      expect(children).toHaveLength(1);
      expect(children[0].label).toBe('Requirements');
      expect(children[0].contextValue).toBe('spec-document');
    });
  });

  describe('getTreeItem', () => {
    it('should return the tree item as-is', () => {
      const item = new SpecTreeItem(
        'test',
        vscode.TreeItemCollapsibleState.None,
        'spec'
      );

      const result = provider.getTreeItem(item);
      
      expect(result).toBe(item);
    });
  });

  describe('refresh', () => {
    it('should fire tree data change event', () => {
      const mockFire = vi.fn();
      (provider as any)._onDidChangeTreeData = { fire: mockFire };

      provider.refresh();
      
      expect(mockFire).toHaveBeenCalled();
    });
  });

  describe('document status analysis', () => {
    it('should detect approved status from content', async () => {
      const content = '<!-- APPROVED -->\n# Test Document\nContent here.';
      (fs.readFile as Mock).mockResolvedValue(content);

      const status = await (provider as any).analyzeDocumentStatus(
        '/test/requirements.md',
        'requirements'
      );

      expect(status).toBe('approved');
    });

    it('should detect needs_review status for substantial content', async () => {
      const content = '# Test Document\n' + 'Line '.repeat(10);
      (fs.readFile as Mock).mockResolvedValue(content);

      const status = await (provider as any).analyzeDocumentStatus(
        '/test/requirements.md',
        'requirements'
      );

      expect(status).toBe('needs_review');
    });

    it('should detect draft status for minimal content', async () => {
      const content = '# Test\nShort content.';
      (fs.readFile as Mock).mockResolvedValue(content);

      const status = await (provider as any).analyzeDocumentStatus(
        '/test/requirements.md',
        'requirements'
      );

      expect(status).toBe('draft');
    });

    it('should analyze task completion for tasks document', async () => {
      const content = `
# Tasks
- [x] Completed task
- [ ] Incomplete task
- [x] Another completed task
      `;
      (fs.readFile as Mock).mockResolvedValue(content);

      const status = await (provider as any).analyzeDocumentStatus(
        '/test/tasks.md',
        'tasks'
      );

      expect(status).toBe('needs_review');
    });
  });

  describe('spec status determination', () => {
    it('should return completed when all documents are approved', () => {
      const documents = [
        { status: 'approved', type: 'requirements' },
        { status: 'approved', type: 'design' },
        { status: 'approved', type: 'tasks' }
      ];

      const status = (provider as any).determineSpecStatus(documents);
      
      expect(status).toBe('completed');
    });

    it('should return in_progress when some documents are approved', () => {
      const documents = [
        { status: 'approved', type: 'requirements' },
        { status: 'needs_review', type: 'design' },
        { status: 'draft', type: 'tasks' }
      ];

      const status = (provider as any).determineSpecStatus(documents);
      
      expect(status).toBe('in_progress');
    });

    it('should return draft when no documents are approved', () => {
      const documents = [
        { status: 'draft', type: 'requirements' },
        { status: 'draft', type: 'design' }
      ];

      const status = (provider as any).determineSpecStatus(documents);
      
      expect(status).toBe('draft');
    });
  });

  describe('file watching', () => {
    it('should set up file watcher on construction', () => {
      expect(vscode.workspace.createFileSystemWatcher).toHaveBeenCalledWith(
        '**/.kiro/specs/**/*.md'
      );
    });

    it('should refresh on file changes', () => {
      const mockWatcher = {
        onDidCreate: vi.fn(),
        onDidChange: vi.fn(),
        onDidDelete: vi.fn(),
        dispose: vi.fn()
      };
      
      (vscode.workspace.createFileSystemWatcher as Mock).mockReturnValue(mockWatcher);
      
      const refreshSpy = vi.spyOn(provider, 'refresh');
      
      // Simulate file change
      const changeCallback = mockWatcher.onDidChange.mock.calls[0][0];
      changeCallback();
      
      expect(refreshSpy).toHaveBeenCalled();
    });
  });

  describe('dispose', () => {
    it('should dispose file watcher', () => {
      const mockDispose = vi.fn();
      (provider as any).fileWatcher = { dispose: mockDispose };

      provider.dispose();
      
      expect(mockDispose).toHaveBeenCalled();
    });
  });
});

describe('SpecTreeItem', () => {
  it('should create item with basic properties', () => {
    const item = new SpecTreeItem(
      'test-label',
      vscode.TreeItemCollapsibleState.None,
      'test-context'
    );

    expect(item.label).toBe('test-label');
    expect(item.collapsibleState).toBe(vscode.TreeItemCollapsibleState.None);
    expect(item.contextValue).toBe('test-context');
  });

  it('should set resource URI for spec info', () => {
    const specInfo = {
      name: 'test-spec',
      path: '/test/path',
      status: 'draft' as const,
      documents: [],
      createdAt: new Date(),
      lastModified: new Date()
    };

    const item = new SpecTreeItem(
      'test-label',
      vscode.TreeItemCollapsibleState.None,
      'spec',
      specInfo
    );

    expect(item.resourceUri).toBeDefined();
    expect(vscode.Uri.file).toHaveBeenCalledWith('/test/path');
  });

  it('should set resource URI for document', () => {
    const document = {
      name: 'Requirements',
      path: '/test/requirements.md',
      type: 'requirements' as const,
      status: 'draft' as const,
      lastModified: new Date()
    };

    const item = new SpecTreeItem(
      'test-label',
      vscode.TreeItemCollapsibleState.None,
      'spec-document',
      undefined,
      document
    );

    expect(item.resourceUri).toBeDefined();
    expect(vscode.Uri.file).toHaveBeenCalledWith('/test/requirements.md');
  });
});