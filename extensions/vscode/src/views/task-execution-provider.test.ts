import { describe, it, expect, beforeEach, vi, Mock } from 'vitest';
import * as vscode from 'vscode';
import { TaskExecutionProvider } from './task-execution-provider';
import { OrchestratorClient } from '../services/orchestrator-client';
import { TelemetryService } from '../services/telemetry-service';
import { TaskInfo } from './task-tree-provider';

// Mock VS Code API
vi.mock('vscode', () => ({
  StatusBarAlignment: {
    Left: 1
  },
  ProgressLocation: {
    Notification: 15
  },
  QuickPickItemKind: {
    Separator: -1
  },
  ThemeIcon: vi.fn().mockImplementation((id, color) => ({ id, color })),
  ThemeColor: vi.fn().mockImplementation((id) => ({ id })),
  window: {
    createOutputChannel: vi.fn().mockReturnValue({
      appendLine: vi.fn(),
      clear: vi.fn(),
      show: vi.fn(),
      dispose: vi.fn()
    }),
    createStatusBarItem: vi.fn().mockReturnValue({
      text: '',
      backgroundColor: undefined,
      command: '',
      show: vi.fn(),
      dispose: vi.fn()
    }),
    showWarningMessage: vi.fn(),
    showInformationMessage: vi.fn(),
    showErrorMessage: vi.fn(),
    withProgress: vi.fn(),
    createQuickPick: vi.fn().mockReturnValue({
      items: [],
      title: '',
      onDidTriggerItemButton: vi.fn(),
      show: vi.fn(),
      hide: vi.fn()
    })
  },
  workspace: {
    openTextDocument: vi.fn().mockResolvedValue({})
  },
  commands: {
    registerCommand: vi.fn()
  }
}));

describe('TaskExecutionProvider', () => {
  let provider: TaskExecutionProvider;
  let mockContext: vscode.ExtensionContext;
  let mockOrchestratorClient: OrchestratorClient;
  let mockTelemetryService: TelemetryService;

  beforeEach(() => {
    mockContext = {} as vscode.ExtensionContext;
    mockOrchestratorClient = {
      executeTask: vi.fn(),
      cancelTask: vi.fn()
    } as any;
    mockTelemetryService = {
      trackEvent: vi.fn()
    } as any;

    provider = new TaskExecutionProvider(mockContext, mockOrchestratorClient, mockTelemetryService);
  });

  describe('executeTask', () => {
    const mockTaskInfo: TaskInfo = {
      id: 'task-1',
      title: 'Test Task',
      status: 'not_started',
      children: [],
      requirements: ['1.1', '1.2']
    };

    it('should execute task successfully', async () => {
      (mockOrchestratorClient.executeTask as Mock).mockResolvedValue({
        success: true,
        result: { message: 'Task completed' }
      });

      (vscode.window.withProgress as Mock).mockImplementation(async (options, callback) => {
        const progress = { report: vi.fn() };
        const token = { onCancellationRequested: vi.fn() };
        return callback(progress, token);
      });

      (vscode.window.showInformationMessage as Mock).mockResolvedValue('Show Result');

      await provider.executeTask(mockTaskInfo, 'test-spec');

      expect(mockOrchestratorClient.executeTask).toHaveBeenCalledWith(
        'task-1',
        expect.objectContaining({
          specName: 'test-spec'
        })
      );

      expect(mockTelemetryService.trackEvent).toHaveBeenCalledWith(
        'task.executed',
        expect.objectContaining({
          taskId: 'task-1',
          specName: 'test-spec',
          status: 'completed'
        })
      );
    });

    it('should handle task execution failure', async () => {
      (mockOrchestratorClient.executeTask as Mock).mockResolvedValue({
        success: false,
        error: 'Task failed'
      });

      (vscode.window.withProgress as Mock).mockImplementation(async (options, callback) => {
        const progress = { report: vi.fn() };
        const token = { onCancellationRequested: vi.fn() };
        return callback(progress, token);
      });

      (vscode.window.showErrorMessage as Mock).mockResolvedValue('Retry');
      const retrySpy = vi.spyOn(provider, 'retryTask').mockResolvedValue();

      await provider.executeTask(mockTaskInfo, 'test-spec');

      expect(vscode.window.showErrorMessage).toHaveBeenCalledWith(
        expect.stringContaining('Task failed'),
        'Retry',
        'Show Logs'
      );

      expect(retrySpy).toHaveBeenCalledWith('task-1');
    });

    it('should prevent duplicate execution', async () => {
      // Set up active execution
      (provider as any).activeExecutions.set('task-1', {
        taskId: 'task-1',
        status: 'running'
      });

      await provider.executeTask(mockTaskInfo, 'test-spec');

      expect(vscode.window.showWarningMessage).toHaveBeenCalledWith(
        'Task Test Task is already running.'
      );
      expect(mockOrchestratorClient.executeTask).not.toHaveBeenCalled();
    });

    it('should validate prerequisites before execution', async () => {
      const taskWithParent: TaskInfo = {
        ...mockTaskInfo,
        parentId: 'parent-task'
      };

      // Mock prerequisite validation to fail
      vi.spyOn(provider as any, 'validateTaskPrerequisites').mockResolvedValue({
        canExecute: false,
        reason: 'Parent task not completed'
      });

      await provider.executeTask(taskWithParent, 'test-spec');

      expect(vscode.window.showErrorMessage).toHaveBeenCalledWith(
        'Cannot execute task: Parent task not completed'
      );
      expect(mockOrchestratorClient.executeTask).not.toHaveBeenCalled();
    });
  });

  describe('cancelTask', () => {
    it('should cancel running task', async () => {
      const execution = {
        taskId: 'task-1',
        status: 'running' as const,
        logs: []
      };

      (provider as any).activeExecutions.set('task-1', execution);
      (mockOrchestratorClient.cancelTask as Mock).mockResolvedValue();

      await provider.cancelTask('task-1');

      expect(mockOrchestratorClient.cancelTask).toHaveBeenCalledWith('task-1');
      expect(execution.status).toBe('cancelled');
      expect((provider as any).activeExecutions.has('task-1')).toBe(false);
      expect((provider as any).executionHistory[0]).toBe(execution);
    });

    it('should handle cancel of non-existent task', async () => {
      await provider.cancelTask('non-existent');

      expect(vscode.window.showWarningMessage).toHaveBeenCalledWith(
        'Task not found or not running.'
      );
    });
  });

  describe('showTaskLogs', () => {
    it('should show logs for active execution', async () => {
      const execution = {
        taskId: 'task-1',
        specName: 'test-spec',
        status: 'running' as const,
        progress: 50,
        startTime: new Date('2024-01-01T10:00:00Z'),
        logs: [
          {
            timestamp: new Date('2024-01-01T10:01:00Z'),
            level: 'info' as const,
            message: 'Task started'
          },
          {
            timestamp: new Date('2024-01-01T10:02:00Z'),
            level: 'error' as const,
            message: 'Error occurred',
            data: { error: 'details' }
          }
        ]
      };

      (provider as any).activeExecutions.set('task-1', execution);

      const mockOutputChannel = {
        clear: vi.fn(),
        appendLine: vi.fn(),
        show: vi.fn()
      };
      (provider as any).outputChannel = mockOutputChannel;

      await provider.showTaskLogs('task-1');

      expect(mockOutputChannel.clear).toHaveBeenCalled();
      expect(mockOutputChannel.appendLine).toHaveBeenCalledWith(
        '=== Task Execution Logs: task-1 ==='
      );
      expect(mockOutputChannel.appendLine).toHaveBeenCalledWith(
        expect.stringContaining('INFO  Task started')
      );
      expect(mockOutputChannel.appendLine).toHaveBeenCalledWith(
        expect.stringContaining('ERROR Error occurred')
      );
      expect(mockOutputChannel.show).toHaveBeenCalled();
    });

    it('should show error for non-existent task', async () => {
      await provider.showTaskLogs('non-existent');

      expect(vscode.window.showErrorMessage).toHaveBeenCalledWith(
        'Task execution not found.'
      );
    });
  });

  describe('showExecutionProgress', () => {
    it('should show no executions message when empty', async () => {
      await provider.showExecutionProgress();

      expect(vscode.window.showInformationMessage).toHaveBeenCalledWith(
        'No task executions found.'
      );
    });

    it('should show active and historical executions', async () => {
      // Set up active execution
      (provider as any).activeExecutions.set('active-1', {
        taskId: 'active-1',
        progress: 75,
        specName: 'test-spec',
        status: 'running'
      });

      // Set up history
      (provider as any).executionHistory = [
        {
          taskId: 'completed-1',
          specName: 'test-spec',
          status: 'completed',
          endTime: new Date()
        }
      ];

      const mockQuickPick = {
        items: [],
        title: '',
        onDidTriggerItemButton: vi.fn(),
        show: vi.fn(),
        hide: vi.fn()
      };
      (vscode.window.createQuickPick as Mock).mockReturnValue(mockQuickPick);

      await provider.showExecutionProgress();

      expect(mockQuickPick.items).toHaveLength(4); // 2 separators + 2 items
      expect(mockQuickPick.show).toHaveBeenCalled();
    });
  });

  describe('executeBatch', () => {
    it('should execute tasks sequentially', async () => {
      const taskIds = ['task-1', 'task-2'];
      
      (vscode.window.showInformationMessage as Mock).mockResolvedValue('Execute Sequential');
      
      const getTaskInfoSpy = vi.spyOn(provider as any, 'getTaskInfo')
        .mockResolvedValueOnce(mockTaskInfo)
        .mockResolvedValueOnce({ ...mockTaskInfo, id: 'task-2' });
      
      const executeTaskSpy = vi.spyOn(provider, 'executeTask').mockResolvedValue();

      await provider.executeBatch(taskIds, 'test-spec');

      expect(executeTaskSpy).toHaveBeenCalledTimes(2);
      expect(vscode.window.showInformationMessage).toHaveBeenCalledWith(
        'Batch execution completed.'
      );
    });

    it('should execute tasks in parallel', async () => {
      const taskIds = ['task-1', 'task-2'];
      
      (vscode.window.showInformationMessage as Mock).mockResolvedValue('Execute Parallel');
      
      vi.spyOn(provider as any, 'getTaskInfo')
        .mockResolvedValue(mockTaskInfo);
      
      const executeTaskSpy = vi.spyOn(provider, 'executeTask').mockResolvedValue();

      await provider.executeBatch(taskIds, 'test-spec');

      expect(executeTaskSpy).toHaveBeenCalledTimes(2);
    });

    it('should handle empty task list', async () => {
      await provider.executeBatch([], 'test-spec');

      expect(vscode.window.showWarningMessage).toHaveBeenCalledWith(
        'No tasks selected for batch execution.'
      );
    });

    it('should handle cancellation', async () => {
      (vscode.window.showInformationMessage as Mock).mockResolvedValue('Cancel');

      await provider.executeBatch(['task-1'], 'test-spec');

      expect(mockOrchestratorClient.executeTask).not.toHaveBeenCalled();
    });
  });

  describe('status bar updates', () => {
    it('should show ready status when no active executions', () => {
      const mockStatusBar = {
        text: '',
        backgroundColor: undefined
      };
      (provider as any).statusBarItem = mockStatusBar;

      (provider as any).updateStatusBar();

      expect(mockStatusBar.text).toBe('$(check) Forge: Ready');
      expect(mockStatusBar.backgroundColor).toBeUndefined();
    });

    it('should show running status with count', () => {
      const mockStatusBar = {
        text: '',
        backgroundColor: undefined
      };
      (provider as any).statusBarItem = mockStatusBar;
      (provider as any).activeExecutions.set('task-1', {});
      (provider as any).activeExecutions.set('task-2', {});

      (provider as any).updateStatusBar();

      expect(mockStatusBar.text).toBe('$(sync~spin) Forge: 2 running');
      expect(mockStatusBar.backgroundColor).toBeDefined();
    });
  });

  describe('task validation', () => {
    it('should validate parent task completion', async () => {
      const taskWithParent: TaskInfo = {
        ...mockTaskInfo,
        parentId: 'parent-task'
      };

      vi.spyOn(provider as any, 'isTaskCompleted').mockResolvedValue(false);

      const result = await (provider as any).validateTaskPrerequisites(taskWithParent, 'test-spec');

      expect(result).toEqual({
        canExecute: false,
        reason: 'Parent task not completed'
      });
    });

    it('should allow execution when prerequisites are met', async () => {
      const result = await (provider as any).validateTaskPrerequisites(mockTaskInfo, 'test-spec');

      expect(result).toEqual({
        canExecute: true
      });
    });
  });

  describe('dispose', () => {
    it('should dispose all resources', () => {
      const mockDispose = vi.fn();
      (provider as any).disposables = [{ dispose: mockDispose }];
      (provider as any).outputChannel = { dispose: mockDispose };

      provider.dispose();

      expect(mockDispose).toHaveBeenCalledTimes(2);
    });
  });
});

const mockTaskInfo: TaskInfo = {
  id: 'task-1',
  title: 'Test Task',
  status: 'not_started',
  children: [],
  requirements: ['1.1']
};