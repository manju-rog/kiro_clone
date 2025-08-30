import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs/promises';
import { OrchestratorClient } from '../services/orchestrator-client';
import { TelemetryService } from '../services/telemetry-service';

export interface TaskInfo {
  id: string;
  title: string;
  description?: string;
  status: 'not_started' | 'in_progress' | 'completed' | 'failed';
  parentId?: string;
  children: TaskInfo[];
  requirements: string[];
  estimatedEffort?: string;
  actualEffort?: string;
  assignedModel?: string;
  startTime?: Date;
  endTime?: Date;
  errorMessage?: string;
  progress?: number; // 0-100
}

export interface SpecTasksInfo {
  specName: string;
  specPath: string;
  tasksFilePath: string;
  tasks: TaskInfo[];
  overallProgress: number;
  lastUpdated: Date;
}

export class TaskTreeProvider implements vscode.TreeDataProvider<TaskTreeItem> {
  private _onDidChangeTreeData: vscode.EventEmitter<TaskTreeItem | undefined | null | void> = 
    new vscode.EventEmitter<TaskTreeItem | undefined | null | void>();
  readonly onDidChangeTreeData: vscode.Event<TaskTreeItem | undefined | null | void> = 
    this._onDidChangeTreeData.event;

  private specTasks: Map<string, SpecTasksInfo> = new Map();
  private fileWatcher?: vscode.FileSystemWatcher;
  private activeSpec?: string;

  constructor(
    private orchestratorClient: OrchestratorClient,
    private telemetryService: TelemetryService
  ) {
    this.setupFileWatcher();
    this.setupActiveSpecTracking();
  }

  private setupFileWatcher(): void {
    // Watch for changes in task files
    this.fileWatcher = vscode.workspace.createFileSystemWatcher('**/.kiro/specs/*/tasks.md');
    
    this.fileWatcher.onDidCreate(() => this.refresh());
    this.fileWatcher.onDidChange(() => this.refresh());
    this.fileWatcher.onDidDelete(() => this.refresh());
  }

  private setupActiveSpecTracking(): void {
    // Track active editor to determine current spec context
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (editor?.document.uri.fsPath.includes('/.kiro/specs/')) {
        const specMatch = editor.document.uri.fsPath.match(/\.kiro\/specs\/([^\/]+)/);
        if (specMatch?.[1]) {
          this.setActiveSpec(specMatch[1]);
        }
      }
    });
  }

  setActiveSpec(specName: string): void {
    if (this.activeSpec !== specName) {
      this.activeSpec = specName;
      this.refresh();
    }
  }

  refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(element: TaskTreeItem): vscode.TreeItem {
    return element;
  }

  async getChildren(element?: TaskTreeItem): Promise<TaskTreeItem[]> {
    if (!vscode.workspace.workspaceFolders) {
      return [];
    }

    if (!element) {
      // Root level - return specs with tasks or active spec tasks
      return this.getRootItems();
    } else if (element.contextValue === 'spec-tasks') {
      // Spec level - return top-level tasks
      return this.getSpecTasks(element);
    } else if (element.contextValue === 'task' && element.taskInfo?.children.length) {
      // Task level - return subtasks
      return this.getSubtasks(element);
    }

    return [];
  }

  private async getRootItems(): Promise<TaskTreeItem[]> {
    await this.loadAllSpecTasks();
    
    if (this.activeSpec && this.specTasks.has(this.activeSpec)) {
      // Show tasks for active spec
      const specTasksInfo = this.specTasks.get(this.activeSpec)!;
      return this.createTaskItems(specTasksInfo.tasks, specTasksInfo);
    } else {
      // Show all specs with tasks
      const specItems: TaskTreeItem[] = [];
      
      for (const [specName, specTasksInfo] of Array.from(this.specTasks.entries())) {
        const item = new TaskTreeItem(
          specName,
          vscode.TreeItemCollapsibleState.Collapsed,
          'spec-tasks',
          undefined,
          specTasksInfo
        );
        
        item.description = this.getSpecProgressDescription(specTasksInfo);
        item.iconPath = this.getSpecProgressIcon(specTasksInfo);
        item.tooltip = this.createSpecTasksTooltip(specTasksInfo);
        
        specItems.push(item);
      }
      
      return specItems.sort((a, b) => a.label!.toString().localeCompare(b.label!.toString()));
    }
  }

  private async getSpecTasks(specItem: TaskTreeItem): Promise<TaskTreeItem[]> {
    const specTasksInfo = specItem.specTasksInfo;
    if (!specTasksInfo) return [];
    
    return this.createTaskItems(specTasksInfo.tasks, specTasksInfo);
  }

  private getSubtasks(taskItem: TaskTreeItem): TaskTreeItem[] {
    const taskInfo = taskItem.taskInfo;
    if (!taskInfo || !taskInfo.children.length) return [];
    
    return this.createTaskItems(taskInfo.children, taskItem.specTasksInfo!);
  }

  private createTaskItems(tasks: TaskInfo[], specTasksInfo: SpecTasksInfo): TaskTreeItem[] {
    return tasks.map(task => {
      const hasChildren = task.children.length > 0;
      // Set context value based on status
      let contextValue = 'task';
      if (task.status === 'not_started') {
        contextValue = 'task-ready';
      } else if (task.status === 'in_progress') {
        contextValue = 'task-running';
      } else if (task.status === 'completed') {
        contextValue = 'task-completed';
      } else if (task.status === 'failed') {
        contextValue = 'task-failed';
      }

      const item = new TaskTreeItem(
        task.title,
        hasChildren ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None,
        contextValue,
        task,
        specTasksInfo
      );
      
      item.description = this.getTaskDescription(task);
      item.iconPath = this.getTaskIcon(task);
      item.tooltip = this.createTaskTooltip(task);
      

      
      return item;
    });
  }

  private async loadAllSpecTasks(): Promise<void> {
    const taskFiles = await vscode.workspace.findFiles('**/.kiro/specs/*/tasks.md');
    this.specTasks.clear();
    
    for (const taskFile of taskFiles) {
      const specDir = path.dirname(taskFile.fsPath);
      const specName = path.basename(specDir);
      
      try {
        const specTasksInfo = await this.loadSpecTasks(specName, specDir, taskFile.fsPath);
        this.specTasks.set(specName, specTasksInfo);
      } catch (error) {
        console.error(`Error loading tasks for spec ${specName}:`, error);
      }
    }
  }

  private async loadSpecTasks(specName: string, specDir: string, tasksFilePath: string): Promise<SpecTasksInfo> {
    const content = await fs.readFile(tasksFilePath, 'utf-8');
    const tasks = this.parseTasksFromMarkdown(content);
    const overallProgress = this.calculateOverallProgress(tasks);
    const stats = await fs.stat(tasksFilePath);
    
    return {
      specName,
      specPath: specDir,
      tasksFilePath,
      tasks,
      overallProgress,
      lastUpdated: stats.mtime
    };
  }

  private parseTasksFromMarkdown(content: string): TaskInfo[] {
    const lines = content.split('\n');
    const tasks: TaskInfo[] = [];
    const taskStack: { task: TaskInfo; level: number }[] = [];
    
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]?.trim();
      
      // Match task lines: - [ ] or - [x] or - [-]
      if (!line) continue;
      
      const taskMatch = line.match(/^- \[([ x-])\] (.+)/);
      if (!taskMatch) continue;
      
      const [, statusChar, title] = taskMatch;
      const level = this.getIndentationLevel(lines[i] || '');
      
      // Determine status from checkbox
      let status: TaskInfo['status'];
      switch (statusChar) {
        case 'x': status = 'completed'; break;
        case '-': status = 'in_progress'; break;
        default: status = 'not_started';
      }
      
      // Extract task ID from title (e.g., "1.2 Task title")
      const idMatch = title?.match(/^(\d+(?:\.\d+)*)\s+(.+)/);
      const taskId = idMatch?.[1] || `task-${i}`;
      const taskTitle = idMatch?.[2] || title || 'Untitled Task';
      
      // Parse additional details from subsequent lines
      const details = this.parseTaskDetails(lines, i + 1);
      
      const task: TaskInfo = {
        id: taskId,
        title: taskTitle,
        status,
        children: [],
        requirements: details.requirements,
        ...(details.description && { description: details.description }),
        ...(details.estimatedEffort && { estimatedEffort: details.estimatedEffort }),
        ...(details.assignedModel && { assignedModel: details.assignedModel })
      };
      
      // Handle nesting
      while (taskStack.length > 0 && taskStack[taskStack.length - 1]!.level >= level) {
        taskStack.pop();
      }
      
      if (taskStack.length > 0) {
        // This is a subtask
        const parent = taskStack[taskStack.length - 1]!.task;
        task.parentId = parent.id;
        parent.children.push(task);
      } else {
        // This is a top-level task
        tasks.push(task);
      }
      
      taskStack.push({ task, level });
    }
    
    return tasks;
  }

  private getIndentationLevel(line: string): number {
    const match = line.match(/^(\s*)/);
    return match?.[1]?.length || 0;
  }

  private parseTaskDetails(lines: string[], startIndex: number): {
    description?: string;
    requirements: string[];
    estimatedEffort?: string;
    assignedModel?: string;
  } {
    const requirements: string[] = [];
    let description: string | undefined;
    let estimatedEffort: string | undefined;
    let assignedModel: string | undefined;
    
    for (let i = startIndex; i < lines.length; i++) {
      const line = lines[i]?.trim();
      
      if (!line) continue;
      
      // Stop at next task or empty line
      if (line.startsWith('- [') || line === '') break;
      
      // Parse requirements reference
      const reqMatch = line?.match(/_Requirements?:\s*(.+)_/);
      if (reqMatch?.[1]) {
        requirements.push(...reqMatch[1].split(',').map(r => r.trim()));
        continue;
      }
      
      // Parse effort estimate
      const effortMatch = line?.match(/_Effort:\s*(.+)_/);
      if (effortMatch?.[1]) {
        estimatedEffort = effortMatch[1];
        continue;
      }
      
      // Parse assigned model
      const modelMatch = line?.match(/_Model:\s*(.+)_/);
      if (modelMatch?.[1]) {
        assignedModel = modelMatch[1];
        continue;
      }
      
      // Collect description lines
      if (line?.startsWith('-') && !line.startsWith('- [')) {
        if (!description) description = '';
        description += line.substring(1).trim() + ' ';
      }
    }
    
    const result: {
      description?: string;
      requirements: string[];
      estimatedEffort?: string;
      assignedModel?: string;
    } = {
      requirements
    };
    
    if (description?.trim()) {
      result.description = description.trim();
    }
    if (estimatedEffort) {
      result.estimatedEffort = estimatedEffort;
    }
    if (assignedModel) {
      result.assignedModel = assignedModel;
    }
    
    return result;
  }

  private calculateOverallProgress(tasks: TaskInfo[]): number {
    const allTasks = this.flattenTasks(tasks);
    if (allTasks.length === 0) return 0;
    
    const completedTasks = allTasks.filter(task => task.status === 'completed').length;
    return Math.round((completedTasks / allTasks.length) * 100);
  }

  private flattenTasks(tasks: TaskInfo[]): TaskInfo[] {
    const flattened: TaskInfo[] = [];
    
    for (const task of tasks) {
      flattened.push(task);
      flattened.push(...this.flattenTasks(task.children));
    }
    
    return flattened;
  }

  private getSpecProgressDescription(specTasksInfo: SpecTasksInfo): string {
    const allTasks = this.flattenTasks(specTasksInfo.tasks);
    const completedTasks = allTasks.filter(task => task.status === 'completed').length;
    const inProgressTasks = allTasks.filter(task => task.status === 'in_progress').length;
    
    return `${completedTasks}/${allTasks.length} completed${inProgressTasks > 0 ? `, ${inProgressTasks} in progress` : ''}`;
  }

  private getSpecProgressIcon(specTasksInfo: SpecTasksInfo): vscode.ThemeIcon {
    if (specTasksInfo.overallProgress === 100) {
      return new vscode.ThemeIcon('check', new vscode.ThemeColor('charts.green'));
    } else if (specTasksInfo.overallProgress > 0) {
      return new vscode.ThemeIcon('sync', new vscode.ThemeColor('charts.yellow'));
    } else {
      return new vscode.ThemeIcon('circle-outline', new vscode.ThemeColor('charts.blue'));
    }
  }

  private getTaskDescription(task: TaskInfo): string {
    const parts: string[] = [];
    
    if (task.progress !== undefined) {
      parts.push(`${task.progress}%`);
    }
    
    if (task.estimatedEffort) {
      parts.push(task.estimatedEffort);
    }
    
    if (task.assignedModel) {
      parts.push(task.assignedModel);
    }
    
    return parts.join(' • ');
  }

  private getTaskIcon(task: TaskInfo): vscode.ThemeIcon {
    switch (task.status) {
      case 'completed':
        return new vscode.ThemeIcon('check', new vscode.ThemeColor('charts.green'));
      case 'in_progress':
        return new vscode.ThemeIcon('sync~spin', new vscode.ThemeColor('charts.yellow'));
      case 'failed':
        return new vscode.ThemeIcon('error', new vscode.ThemeColor('charts.red'));
      default:
        return new vscode.ThemeIcon('circle-outline', new vscode.ThemeColor('charts.blue'));
    }
  }

  private createSpecTasksTooltip(specTasksInfo: SpecTasksInfo): string {
    const allTasks = this.flattenTasks(specTasksInfo.tasks);
    const statusCounts = {
      not_started: allTasks.filter(t => t.status === 'not_started').length,
      in_progress: allTasks.filter(t => t.status === 'in_progress').length,
      completed: allTasks.filter(t => t.status === 'completed').length,
      failed: allTasks.filter(t => t.status === 'failed').length
    };
    
    return [
      `Spec: ${specTasksInfo.specName}`,
      `Progress: ${specTasksInfo.overallProgress}%`,
      `Total tasks: ${allTasks.length}`,
      `Completed: ${statusCounts.completed}`,
      `In progress: ${statusCounts.in_progress}`,
      `Not started: ${statusCounts.not_started}`,
      `Failed: ${statusCounts.failed}`,
      `Last updated: ${specTasksInfo.lastUpdated.toLocaleString()}`
    ].join('\n');
  }

  private createTaskTooltip(task: TaskInfo): string {
    const lines = [
      `Task: ${task.title}`,
      `Status: ${task.status}`,
      `ID: ${task.id}`
    ];
    
    if (task.description) {
      lines.push(`Description: ${task.description}`);
    }
    
    if (task.requirements.length > 0) {
      lines.push(`Requirements: ${task.requirements.join(', ')}`);
    }
    
    if (task.estimatedEffort) {
      lines.push(`Estimated effort: ${task.estimatedEffort}`);
    }
    
    if (task.assignedModel) {
      lines.push(`Assigned model: ${task.assignedModel}`);
    }
    
    if (task.startTime) {
      lines.push(`Started: ${task.startTime.toLocaleString()}`);
    }
    
    if (task.endTime) {
      lines.push(`Completed: ${task.endTime.toLocaleString()}`);
    }
    
    if (task.errorMessage) {
      lines.push(`Error: ${task.errorMessage}`);
    }
    
    return lines.join('\n');
  }

  dispose(): void {
    this.fileWatcher?.dispose();
  }
}

export class TaskTreeItem extends vscode.TreeItem {
  constructor(
    public override readonly label: string,
    public override readonly collapsibleState: vscode.TreeItemCollapsibleState,
    public override readonly contextValue: string,
    public readonly taskInfo?: TaskInfo,
    public readonly specTasksInfo?: SpecTasksInfo
  ) {
    super(label, collapsibleState);
    
    if (specTasksInfo && !taskInfo) {
      this.resourceUri = vscode.Uri.file(specTasksInfo.tasksFilePath);
    }
  }
}