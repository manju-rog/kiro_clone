import * as vscode from 'vscode';
import * as path from 'path';
import { OrchestratorClient } from '../services/orchestrator-client';
import { TelemetryService } from '../services/telemetry-service';
import { TaskInfo } from './task-tree-provider';

export interface TaskExecution {
  taskId: string;
  specName: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  startTime?: Date;
  endTime?: Date;
  progress: number; // 0-100
  logs: TaskExecutionLog[];
  result?: any;
  error?: string;
  estimatedDuration?: number;
  actualDuration?: number;
}

export interface TaskExecutionLog {
  timestamp: Date;
  level: 'info' | 'warn' | 'error' | 'debug';
  message: string;
  data?: any;
}

export class TaskExecutionProvider implements vscode.Disposable {
  private disposables: vscode.Disposable[] = [];
  private activeExecutions: Map<string, TaskExecution> = new Map();
  private executionHistory: TaskExecution[] = [];
  private outputChannel: vscode.OutputChannel;
  private statusBarItem: vscode.StatusBarItem;

  constructor(
    private context: vscode.ExtensionContext,
    private orchestratorClient: OrchestratorClient,
    private telemetryService: TelemetryService
  ) {
    this.outputChannel = vscode.window.createOutputChannel('Forge Task Execution');
    this.statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    
    this.registerCommands();
    this.setupStatusBar();
  }

  private registerCommands(): void {
    // Register task execution commands
    this.disposables.push(
      vscode.commands.registerCommand('forge.task.execute', (taskInfo: TaskInfo, specName: string) => 
        this.executeTask(taskInfo, specName)
      )
    );

    this.disposables.push(
      vscode.commands.registerCommand('forge.task.cancel', (taskId: string) => 
        this.cancelTask(taskId)
      )
    );

    this.disposables.push(
      vscode.commands.registerCommand('forge.task.retry', (taskId: string) => 
        this.retryTask(taskId)
      )
    );

    this.disposables.push(
      vscode.commands.registerCommand('forge.task.showLogs', (taskId: string) => 
        this.showTaskLogs(taskId)
      )
    );

    this.disposables.push(
      vscode.commands.registerCommand('forge.task.showProgress', () => 
        this.showExecutionProgress()
      )
    );

    this.disposables.push(
      vscode.commands.registerCommand('forge.task.clearHistory', () => 
        this.clearExecutionHistory()
      )
    );

    this.disposables.push(
      vscode.commands.registerCommand('forge.task.executeNext', (specName: string) => 
        this.executeNextTask(specName)
      )
    );

    this.disposables.push(
      vscode.commands.registerCommand('forge.task.executeBatch', (taskIds: string[], specName: string) => 
        this.executeBatch(taskIds, specName)
      )
    );
  }

  private setupStatusBar(): void {
    this.statusBarItem.command = 'forge.task.showProgress';
    this.updateStatusBar();
    this.statusBarItem.show();
    this.disposables.push(this.statusBarItem);
  }

  async executeTask(taskInfo: TaskInfo, specName: string): Promise<void> {
    try {
      // Check if task is already running
      if (this.activeExecutions.has(taskInfo.id)) {
        vscode.window.showWarningMessage(`Task ${taskInfo.title} is already running.`);
        return;
      }

      // Validate task prerequisites
      const validation = await this.validateTaskPrerequisites(taskInfo, specName);
      if (!validation.canExecute) {
        vscode.window.showErrorMessage(`Cannot execute task: ${validation.reason}`);
        return;
      }

      // Create execution record
      const execution: TaskExecution = {
        taskId: taskInfo.id,
        specName,
        status: 'queued',
        progress: 0,
        logs: [],
        startTime: new Date()
      };

      this.activeExecutions.set(taskInfo.id, execution);
      this.updateStatusBar();

      // Show execution progress
      await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        title: `Executing task: ${taskInfo.title}`,
        cancellable: true
      }, async (progress, token) => {
        // Set up cancellation
        token.onCancellationRequested(() => {
          this.cancelTask(taskInfo.id);
        });

        // Start execution
        execution.status = 'running';
        this.logTaskEvent(execution, 'info', `Starting task execution: ${taskInfo.title}`);
        
        progress.report({ increment: 10, message: 'Initializing...' });

        try {
          // Call orchestrator to execute task
          const result = await this.orchestratorClient.executeTask(taskInfo.id, {
            specName,
            onProgress: (progressData: any) => {
              execution.progress = progressData.percentage || 0;
              progress.report({ 
                increment: progressData.increment || 0, 
                message: progressData.message || 'Processing...' 
              });
              
              this.logTaskEvent(execution, 'info', progressData.message || 'Progress update', progressData);
            },
            onLog: (logData: any) => {
              this.logTaskEvent(execution, logData.level || 'info', logData.message, logData.data);
            }
          });

          if (result.success) {
            execution.status = 'completed';
            execution.endTime = new Date();
            execution.result = result.result;
            execution.progress = 100;
            
            progress.report({ increment: 100, message: 'Completed' });
            
            this.logTaskEvent(execution, 'info', `Task completed successfully: ${taskInfo.title}`);
            
            vscode.window.showInformationMessage(
              `Task "${taskInfo.title}" completed successfully.`,
              'Show Result',
              'Show Logs'
            ).then(action => {
              if (action === 'Show Result') {
                this.showTaskResult(execution);
              } else if (action === 'Show Logs') {
                this.showTaskLogs(taskInfo.id);
              }
            });

          } else {
            throw new Error(result.error || 'Task execution failed');
          }

        } catch (error) {
          execution.status = 'failed';
          execution.endTime = new Date();
          execution.error = error instanceof Error ? error.message : String(error);
          
          this.logTaskEvent(execution, 'error', `Task failed: ${execution.error}`);
          
          vscode.window.showErrorMessage(
            `Task "${taskInfo.title}" failed: ${execution.error}`,
            'Retry',
            'Show Logs'
          ).then(action => {
            if (action === 'Retry') {
              this.retryTask(taskInfo.id);
            } else if (action === 'Show Logs') {
              this.showTaskLogs(taskInfo.id);
            }
          });
        }
      });

      // Move to history and clean up
      this.executionHistory.unshift(execution);
      this.activeExecutions.delete(taskInfo.id);
      this.updateStatusBar();

      // Track telemetry
      this.telemetryService.trackEvent('task.executed', {
        taskId: taskInfo.id,
        specName,
        status: execution.status,
        duration: execution.actualDuration,
        error: execution.error
      });

    } catch (error) {
      vscode.window.showErrorMessage(`Failed to execute task: ${error}`);
    }
  }

  async cancelTask(taskId: string): Promise<void> {
    const execution = this.activeExecutions.get(taskId);
    if (!execution) {
      vscode.window.showWarningMessage('Task not found or not running.');
      return;
    }

    try {
      // Call orchestrator to cancel task
      await this.orchestratorClient.cancelTask(taskId);
      
      execution.status = 'cancelled';
      execution.endTime = new Date();
      
      this.logTaskEvent(execution, 'warn', 'Task cancelled by user');
      
      // Move to history
      this.executionHistory.unshift(execution);
      this.activeExecutions.delete(taskId);
      this.updateStatusBar();

      vscode.window.showInformationMessage(`Task cancelled.`);

    } catch (error) {
      vscode.window.showErrorMessage(`Failed to cancel task: ${error}`);
    }
  }

  async retryTask(taskId: string): Promise<void> {
    // Find task in history
    const previousExecution = this.executionHistory.find(e => e.taskId === taskId);
    if (!previousExecution) {
      vscode.window.showErrorMessage('Task not found in execution history.');
      return;
    }

    // Get task info and retry
    try {
      const taskInfo = await this.getTaskInfo(taskId, previousExecution.specName);
      if (taskInfo) {
        await this.executeTask(taskInfo, previousExecution.specName);
      }
    } catch (error) {
      vscode.window.showErrorMessage(`Failed to retry task: ${error}`);
    }
  }

  async showTaskLogs(taskId: string): Promise<void> {
    const execution = this.activeExecutions.get(taskId) || 
                     this.executionHistory.find(e => e.taskId === taskId);
    
    if (!execution) {
      vscode.window.showErrorMessage('Task execution not found.');
      return;
    }

    // Show logs in output channel
    this.outputChannel.clear();
    this.outputChannel.appendLine(`=== Task Execution Logs: ${taskId} ===`);
    this.outputChannel.appendLine(`Spec: ${execution.specName}`);
    this.outputChannel.appendLine(`Status: ${execution.status}`);
    this.outputChannel.appendLine(`Progress: ${execution.progress}%`);
    
    if (execution.startTime) {
      this.outputChannel.appendLine(`Started: ${execution.startTime.toLocaleString()}`);
    }
    
    if (execution.endTime) {
      this.outputChannel.appendLine(`Ended: ${execution.endTime.toLocaleString()}`);
    }
    
    this.outputChannel.appendLine('');
    this.outputChannel.appendLine('=== Logs ===');
    
    for (const log of execution.logs) {
      const timestamp = log.timestamp.toLocaleTimeString();
      const level = log.level.toUpperCase().padEnd(5);
      this.outputChannel.appendLine(`[${timestamp}] ${level} ${log.message}`);
      
      if (log.data) {
        this.outputChannel.appendLine(`    Data: ${JSON.stringify(log.data, null, 2)}`);
      }
    }

    this.outputChannel.show();
  }

  async showExecutionProgress(): Promise<void> {
    const activeCount = this.activeExecutions.size;
    const historyCount = this.executionHistory.length;
    
    if (activeCount === 0 && historyCount === 0) {
      vscode.window.showInformationMessage('No task executions found.');
      return;
    }

    const items: vscode.QuickPickItem[] = [];
    
    // Add active executions
    if (activeCount > 0) {
      items.push({ label: '$(sync~spin) Active Executions', kind: vscode.QuickPickItemKind.Separator });
      
      for (const execution of Array.from(this.activeExecutions.values())) {
        items.push({
          label: `$(sync~spin) ${execution.taskId}`,
          description: `${execution.progress}% - ${execution.specName}`,
          detail: `Status: ${execution.status}`,
          buttons: [
            { iconPath: new vscode.ThemeIcon('stop'), tooltip: 'Cancel Task' },
            { iconPath: new vscode.ThemeIcon('output'), tooltip: 'Show Logs' }
          ]
        });
      }
    }

    // Add recent history
    if (historyCount > 0) {
      items.push({ label: '$(history) Recent Executions', kind: vscode.QuickPickItemKind.Separator });
      
      for (const execution of this.executionHistory.slice(0, 10)) {
        const icon = execution.status === 'completed' ? '$(check)' : 
                    execution.status === 'failed' ? '$(error)' : '$(warning)';
        
        items.push({
          label: `${icon} ${execution.taskId}`,
          description: `${execution.specName}`,
          detail: `${execution.status} - ${execution.endTime?.toLocaleString()}`,
          buttons: [
            { iconPath: new vscode.ThemeIcon('output'), tooltip: 'Show Logs' },
            { iconPath: new vscode.ThemeIcon('refresh'), tooltip: 'Retry Task' }
          ]
        });
      }
    }

    const quickPick = vscode.window.createQuickPick();
    quickPick.items = items;
    quickPick.title = 'Task Execution Status';
    
    quickPick.onDidTriggerItemButton(async (e) => {
      const taskId = e.item.label.replace(/^\$\([^)]+\)\s*/, '');
      
      if (e.button.tooltip === 'Cancel Task') {
        await this.cancelTask(taskId);
      } else if (e.button.tooltip === 'Show Logs') {
        await this.showTaskLogs(taskId);
      } else if (e.button.tooltip === 'Retry Task') {
        await this.retryTask(taskId);
      }
      
      quickPick.hide();
    });

    quickPick.show();
  }

  async clearExecutionHistory(): Promise<void> {
    const action = await vscode.window.showWarningMessage(
      'Clear all task execution history?',
      'Clear',
      'Cancel'
    );

    if (action === 'Clear') {
      this.executionHistory = [];
      vscode.window.showInformationMessage('Task execution history cleared.');
    }
  }

  async executeNextTask(specName: string): Promise<void> {
    try {
      // Get next available task
      const nextTask = await this.getNextAvailableTask(specName);
      if (!nextTask) {
        vscode.window.showInformationMessage('No available tasks to execute.');
        return;
      }

      await this.executeTask(nextTask, specName);

    } catch (error) {
      vscode.window.showErrorMessage(`Failed to execute next task: ${error}`);
    }
  }

  async executeBatch(taskIds: string[], specName: string): Promise<void> {
    if (taskIds.length === 0) {
      vscode.window.showWarningMessage('No tasks selected for batch execution.');
      return;
    }

    const action = await vscode.window.showInformationMessage(
      `Execute ${taskIds.length} tasks in batch?`,
      'Execute Sequential',
      'Execute Parallel',
      'Cancel'
    );

    if (action === 'Cancel') return;

    const sequential = action === 'Execute Sequential';

    try {
      if (sequential) {
        // Execute tasks one by one
        for (const taskId of taskIds) {
          const taskInfo = await this.getTaskInfo(taskId, specName);
          if (taskInfo) {
            await this.executeTask(taskInfo, specName);
          }
        }
      } else {
        // Execute tasks in parallel
        const promises = taskIds.map(async (taskId) => {
          const taskInfo = await this.getTaskInfo(taskId, specName);
          if (taskInfo) {
            return this.executeTask(taskInfo, specName);
          }
        });

        await Promise.all(promises);
      }

      vscode.window.showInformationMessage(`Batch execution completed.`);

    } catch (error) {
      vscode.window.showErrorMessage(`Batch execution failed: ${error}`);
    }
  }

  private async validateTaskPrerequisites(taskInfo: TaskInfo, specName: string): Promise<{
    canExecute: boolean;
    reason?: string;
  }> {
    // Check if parent tasks are completed
    if (taskInfo.parentId) {
      const parentCompleted = await this.isTaskCompleted(taskInfo.parentId, specName);
      if (!parentCompleted) {
        return { canExecute: false, reason: 'Parent task not completed' };
      }
    }

    // Check if dependencies are met
    // TODO: Implement dependency checking based on task graph

    return { canExecute: true };
  }

  private async isTaskCompleted(taskId: string, specName: string): Promise<boolean> {
    // Check execution history
    const execution = this.executionHistory.find(e => 
      e.taskId === taskId && e.specName === specName && e.status === 'completed'
    );
    
    return !!execution;
  }

  private async getTaskInfo(taskId: string, specName: string): Promise<TaskInfo | null> {
    // TODO: Implement task info retrieval from orchestrator or local parsing
    return null;
  }

  private async getNextAvailableTask(specName: string): Promise<TaskInfo | null> {
    // TODO: Implement next task selection logic
    return null;
  }

  private logTaskEvent(execution: TaskExecution, level: TaskExecutionLog['level'], message: string, data?: any): void {
    const log: TaskExecutionLog = {
      timestamp: new Date(),
      level,
      message,
      data
    };

    execution.logs.push(log);

    // Also log to output channel if it's open
    if (this.outputChannel) {
      const timestamp = log.timestamp.toLocaleTimeString();
      const levelStr = level.toUpperCase().padEnd(5);
      this.outputChannel.appendLine(`[${timestamp}] ${levelStr} ${message}`);
    }
  }

  private showTaskResult(execution: TaskExecution): void {
    if (!execution.result) {
      vscode.window.showInformationMessage('No result data available.');
      return;
    }

    // Create a new document to show the result
    vscode.workspace.openTextDocument({
      content: JSON.stringify(execution.result, null, 2),
      language: 'json'
    }).then(doc => {
      vscode.window.showTextDocument(doc);
    });
  }

  private updateStatusBar(): void {
    const activeCount = this.activeExecutions.size;
    
    if (activeCount === 0) {
      this.statusBarItem.text = '$(check) Forge: Ready';
      this.statusBarItem.backgroundColor = undefined;
    } else {
      this.statusBarItem.text = `$(sync~spin) Forge: ${activeCount} running`;
      this.statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
    }
  }

  dispose(): void {
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
    this.disposables = [];

    this.outputChannel.dispose();
  }
}

// Extend OrchestratorClient interface
declare module '../services/orchestrator-client' {
  interface OrchestratorClient {
    executeTask(taskId: string, options?: any): Promise<{ success: boolean; result?: any; error?: string }>;
    cancelTask(taskId: string): Promise<void>;
  }
}