import { describe, it, expect, beforeEach, vi, Mock } from 'vitest';
import * as vscode from 'vscode';
import * as fs from 'fs/promises';
import { TaskTreeProvider, TaskTreeItem, TaskInfo } from './task-tree-provider';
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
  window: {
    onDidChangeActiveTextEditor: vi.fn()
  },
  EventEmitter: vi.fn().mockImplementation(() => ({
    event: vi.fn(),
    fire: vi.fn()
  }))
}));

// Mock fs/promises
vi.mock('fs/promises', () => ({
  readFile: vi.fn(),
  stat: vi.fn()
}));

describe('TaskTreeProvider', () => {
  let provider: TaskTreeProvider;
  let mockOrchestratorClient: OrchestratorClient;
  let mockTelemetryService: TelemetryService;

  beforeEach(() => {
    mockOrchestratorClient = {} as OrchestratorClient;
    mockTelemetryService = {} as TelemetryService;
    
    provider = new TaskTreeProvider(mockOrchestratorClient, mockTelemetryService);
  });

  describe('parseTasksFromMarkdown', () => {
    it('should parse simple task list', () => {
      const content = `
# Implementation Plan

- [ ] 1. First task
  - This is the description
  - _Requirements: 1.1, 1.2_

- [x] 2. Second task (completed)
  - Another description
  - _Requirements: 2.1_

- [-] 3. Third task (in progress)
  - Work in progress
  - _Requirements: 3.1_
      `;

      const tasks = (provider as any).parseTasksFromMarkdown(content);

      expect(tasks).toHaveLength(3);
      
      expect(tasks[0]).toMatchObject({
        id: '1',
        title: 'First task',
        status: 'not_started',
        requirements: ['1.1', '1.2']
      });

      expect(tasks[1]).toMatchObject({
        id: '2',
        title: 'Second task (completed)',
        status: 'completed',
        requirements: ['2.1']
      });

      expect(tasks[2]).toMatchObject({
        id: '3',
        title: 'Third task (in progress)',
        status: 'in_progress',
        requirements: ['3.1']
      });
    });

    it('should parse nested tasks', () => {
      const content = `
# Implementation Plan

- [ ] 1. Parent task
  - Description for parent
  - _Requirements: 1.1_

- [ ] 1.1 First subtask
  - Subtask description
  - _Requirements: 1.1.1_

- [ ] 1.2 Second subtask
  - Another subtask
  - _Requirements: 1.1.2_

- [ ] 2. Another parent task
  - Different parent
  - _Requirements: 2.1_
      `;

      const tasks = (provider as any).parseTasksFromMarkdown(content);

      expect(tasks).toHaveLength(2); // Only top-level tasks
      
      const firstTask = tasks[0];
      expect(firstTask.id).toBe('1');
      expect(firstTask.children).toHaveLength(2);
      
      expect(firstTask.children[0]).toMatchObject({
        id: '1.1',
        title: 'First subtask',
        parentId: '1'
      });

      expect(firstTask.children[1]).toMatchObject({
        id: '1.2',
        title: 'Second subtask',
        parentId: '1'
      });
    });

    it('should parse task details', () => {
      const content = `
- [ ] 1.1 Task with details
  - Create the implementation
  - Add proper error handling
  - _Requirements: 1.1, 2.3_
  - _Effort: 2 hours_
  - _Model: claude-3-5-sonnet_
      `;

      const tasks = (provider as any).parseTasksFromMarkdown(content);

      expect(tasks).toHaveLength(1);
      expect(tasks[0]).toMatchObject({
        id: '1.1',
        title: 'Task with details',
        requirements: ['1.1', '2.3'],
        estimatedEffort: '2 hours',
        assignedModel: 'claude-3-5-sonnet',
        description: 'Create the implementation Add proper error handling'
      });
    });
  });

  describe('calculateOverallProgress', () => {
    it('should calculate progress correctly', () => {
      const tasks: TaskInfo[] = [
        {
          id: '1',
          title: 'Task 1',
          status: 'completed',
          children: [],
          requirements: []
        },
        {
          id: '2',
          title: 'Task 2',
          status: 'in_progress',
          children: [
            {
              id: '2.1',
              title: 'Subtask 1',
              status: 'completed',
              children: [],
              requirements: []
            },
            {
              id: '2.2',
              title: 'Subtask 2',
              status: 'not_started',
              children: [],
              requirements: []
            }
          ],
          requirements: []
        }
      ];

      const progress = (provider as any).calculateOverallProgress(tasks);

      // 2 completed out of 4 total tasks = 50%
      expect(progress).toBe(50);
    });

    it('should return 0 for empty task list', () => {
      const progress = (provider as any).calculateOverallProgress([]);
      expect(progress).toBe(0);
    });

    it('should return 100 for all completed tasks', () => {
      const tasks: TaskInfo[] = [
        {
          id: '1',
          title: 'Task 1',
          status: 'completed',
          children: [],
          requirements: []
        },
        {
          id: '2',
          title: 'Task 2',
          status: 'completed',
          children: [],
          requirements: []
        }
      ];

      const progress = (provider as any).calculateOverallProgress(tasks);
      expect(progress).toBe(100);
    });
  });

  describe('getChildren', () => {
    beforeEach(() => {
      (vscode.workspace.findFiles as Mock).mockResolvedValue([
        { fsPath: '/workspace/.kiro/specs/test-spec/tasks.md' }
      ]);
      (fs.stat as Mock).mockResolvedValue({
        mtime: new Date()
      });
      (fs.readFile as Mock).mockResolvedValue(`
# Implementation Plan

- [ ] 1. First task
  - _Requirements: 1.1_

- [x] 2. Second task
  - _Requirements: 2.1_
      `);
    });

    it('should return spec tasks when no active spec', async () => {
      const children = await provider.getChildren();

      expect(children).toHaveLength(1);
      expect(children[0].contextValue).toBe('spec-tasks');
      expect(children[0].label).toBe('test-spec');
    });

    it('should return tasks for active spec', async () => {
      provider.setActiveSpec('test-spec');
      
      const children = await provider.getChildren();

      expect(children).toHaveLength(2);
      expect(children[0].contextValue).toBe('task');
      expect(children[1].contextValue).toBe('task');
    });

    it('should return subtasks for task with children', async () => {
      const taskInfo: TaskInfo = {
        id: '1',
        title: 'Parent Task',
        status: 'not_started',
        children: [
          {
            id: '1.1',
            title: 'Subtask',
            status: 'not_started',
            children: [],
            requirements: []
          }
        ],
        requirements: []
      };

      const taskItem = new TaskTreeItem(
        'Parent Task',
        vscode.TreeItemCollapsibleState.Collapsed,
        'task',
        taskInfo,
        {
          specName: 'test-spec',
          specPath: '/test',
          tasksFilePath: '/test/tasks.md',
          tasks: [],
          overallProgress: 0,
          lastUpdated: new Date()
        }
      );

      const children = await provider.getChildren(taskItem);

      expect(children).toHaveLength(1);
      expect(children[0].label).toBe('Subtask');
    });
  });

  describe('setActiveSpec', () => {
    it('should set active spec and refresh', () => {
      const refreshSpy = vi.spyOn(provider, 'refresh');

      provider.setActiveSpec('new-spec');

      expect(refreshSpy).toHaveBeenCalled();
    });

    it('should not refresh if same spec', () => {
      provider.setActiveSpec('test-spec');
      const refreshSpy = vi.spyOn(provider, 'refresh');

      provider.setActiveSpec('test-spec');

      expect(refreshSpy).not.toHaveBeenCalled();
    });
  });

  describe('task icons and descriptions', () => {
    it('should return correct icon for completed task', () => {
      const task: TaskInfo = {
        id: '1',
        title: 'Test',
        status: 'completed',
        children: [],
        requirements: []
      };

      const icon = (provider as any).getTaskIcon(task);
      expect(icon.id).toBe('check');
    });

    it('should return correct icon for in-progress task', () => {
      const task: TaskInfo = {
        id: '1',
        title: 'Test',
        status: 'in_progress',
        children: [],
        requirements: []
      };

      const icon = (provider as any).getTaskIcon(task);
      expect(icon.id).toBe('sync~spin');
    });

    it('should return correct icon for failed task', () => {
      const task: TaskInfo = {
        id: '1',
        title: 'Test',
        status: 'failed',
        children: [],
        requirements: []
      };

      const icon = (provider as any).getTaskIcon(task);
      expect(icon.id).toBe('error');
    });

    it('should create task description with progress and effort', () => {
      const task: TaskInfo = {
        id: '1',
        title: 'Test',
        status: 'in_progress',
        progress: 75,
        estimatedEffort: '2 hours',
        assignedModel: 'claude-3-5-sonnet',
        children: [],
        requirements: []
      };

      const description = (provider as any).getTaskDescription(task);
      expect(description).toBe('75% • 2 hours • claude-3-5-sonnet');
    });
  });

  describe('file watching', () => {
    it('should set up file watcher for tasks files', () => {
      expect(vscode.workspace.createFileSystemWatcher).toHaveBeenCalledWith(
        '**/.kiro/specs/*/tasks.md'
      );
    });

    it('should set up active editor tracking', () => {
      expect(vscode.window.onDidChangeActiveTextEditor).toHaveBeenCalled();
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

describe('TaskTreeItem', () => {
  it('should create item with task info', () => {
    const taskInfo: TaskInfo = {
      id: '1',
      title: 'Test Task',
      status: 'not_started',
      children: [],
      requirements: []
    };

    const item = new TaskTreeItem(
      'Test Task',
      vscode.TreeItemCollapsibleState.None,
      'task',
      taskInfo
    );

    expect(item.label).toBe('Test Task');
    expect(item.taskInfo).toBe(taskInfo);
  });

  it('should set resource URI for spec tasks info', () => {
    const specTasksInfo = {
      specName: 'test-spec',
      specPath: '/test',
      tasksFilePath: '/test/tasks.md',
      tasks: [],
      overallProgress: 0,
      lastUpdated: new Date()
    };

    const item = new TaskTreeItem(
      'test-spec',
      vscode.TreeItemCollapsibleState.Collapsed,
      'spec-tasks',
      undefined,
      specTasksInfo
    );

    expect(item.resourceUri).toBeDefined();
    expect(vscode.Uri.file).toHaveBeenCalledWith('/test/tasks.md');
  });
});