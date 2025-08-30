import * as vscode from 'vscode';
import * as path from 'path';
import { OrchestratorClient } from '../services/orchestrator-client';
import { TelemetryService } from '../services/telemetry-service';
import { ChatWebviewProvider } from '../views/chat-webview-provider';
import { SpecTreeProvider } from '../views/spec-tree-provider';
import { TaskTreeProvider } from '../views/task-tree-provider';
import { SpecEditorProvider } from '../views/spec-editor-provider';
import { TaskExecutionProvider } from '../views/task-execution-provider';
import { DiffViewerProvider } from '../views/diff-viewer-provider';

export class ViewManager implements vscode.Disposable {
  private disposables: vscode.Disposable[] = [];
  private specsProvider: SpecTreeProvider;
  private tasksProvider: TaskTreeProvider;
  private hooksProvider: HooksTreeDataProvider;
  private chatProvider: ChatWebviewProvider;
  private specEditorProvider: SpecEditorProvider;
  private taskExecutionProvider: TaskExecutionProvider;
  private diffViewerProvider: DiffViewerProvider;

  constructor(
    private context: vscode.ExtensionContext,
    private orchestratorClient: OrchestratorClient,
    private telemetryService: TelemetryService
  ) {
    this.specsProvider = new SpecTreeProvider(orchestratorClient, telemetryService);
    this.tasksProvider = new TaskTreeProvider(orchestratorClient, telemetryService);
    this.hooksProvider = new HooksTreeDataProvider(orchestratorClient, telemetryService);
    this.chatProvider = new ChatWebviewProvider(context.extensionUri, orchestratorClient, telemetryService);
    this.specEditorProvider = new SpecEditorProvider(context, orchestratorClient, telemetryService);
    this.taskExecutionProvider = new TaskExecutionProvider(context, orchestratorClient, telemetryService);
    this.diffViewerProvider = new DiffViewerProvider(context.extensionUri, orchestratorClient, telemetryService);
  }

  async initialize(): Promise<void> {
    // Register webview providers
    this.disposables.push(
      vscode.window.registerWebviewViewProvider(ChatWebviewProvider.viewType, this.chatProvider)
    );
    this.disposables.push(
      vscode.window.registerWebviewViewProvider(DiffViewerProvider.viewType, this.diffViewerProvider)
    );

    // Register tree data providers
    const specsTree = vscode.window.createTreeView('forge.specs', {
      treeDataProvider: this.specsProvider,
      showCollapseAll: true,
      canSelectMany: false
    });
    this.disposables.push(specsTree);

    const tasksTree = vscode.window.createTreeView('forge.tasks', {
      treeDataProvider: this.tasksProvider,
      showCollapseAll: true,
      canSelectMany: true
    });
    this.disposables.push(tasksTree);

    const hooksTree = vscode.window.createTreeView('forge.hooks', {
      treeDataProvider: this.hooksProvider,
      showCollapseAll: true
    });
    this.disposables.push(hooksTree);

    // Register refresh commands
    this.disposables.push(
      vscode.commands.registerCommand('forge.specs.refresh', () => this.specsProvider.refresh())
    );
    this.disposables.push(
      vscode.commands.registerCommand('forge.tasks.refresh', () => this.tasksProvider.refresh())
    );
    this.disposables.push(
      vscode.commands.registerCommand('forge.hooks.refresh', () => this.hooksProvider.refresh())
    );

    // Register spec and task management commands
    this.registerSpecCommands(specsTree);
    this.registerTaskCommands(tasksTree);

    // Set up tree selection handlers
    specsTree.onDidChangeSelection((e) => {
      if (e.selection.length > 0) {
        const selectedItem = e.selection[0];
        if (selectedItem?.contextValue === 'spec' && selectedItem.label) {
          // Update tasks view to show tasks for selected spec
          this.tasksProvider.setActiveSpec(selectedItem.label as string);
        }
      }
    });

    // Initial refresh
    await this.refreshAll();
  }

  private registerSpecCommands(specsTree: vscode.TreeView<any>): void {
    // Spec document commands
    this.disposables.push(
      vscode.commands.registerCommand('forge.spec.approve', (item) => {
        if (item?.document?.path) {
          vscode.commands.executeCommand('forge.spec.approveDocument', vscode.Uri.file(item.document.path));
        }
      })
    );

    this.disposables.push(
      vscode.commands.registerCommand('forge.spec.reject', (item) => {
        if (item?.document?.path) {
          vscode.commands.executeCommand('forge.spec.rejectDocument', vscode.Uri.file(item.document.path));
        }
      })
    );

    this.disposables.push(
      vscode.commands.registerCommand('forge.spec.requestApproval', (item) => {
        if (item?.document?.path) {
          vscode.commands.executeCommand('forge.spec.requestApproval', vscode.Uri.file(item.document.path));
        }
      })
    );

    this.disposables.push(
      vscode.commands.registerCommand('forge.spec.generate', async (item) => {
        if (item?.specInfo?.path) {
          const docType = await vscode.window.showQuickPick(
            ['requirements', 'design', 'tasks'],
            { placeHolder: 'Select document type to generate' }
          );
          
          if (docType && (docType === 'requirements' || docType === 'design' || docType === 'tasks')) {
            vscode.commands.executeCommand('forge.spec.generateDocument', item.specInfo.path, docType);
          }
        }
      })
    );
  }

  private registerTaskCommands(tasksTree: vscode.TreeView<any>): void {
    // Task execution commands
    this.disposables.push(
      vscode.commands.registerCommand('forge.task.start', (item) => {
        if (item?.taskInfo && item?.specTasksInfo) {
          vscode.commands.executeCommand('forge.task.execute', item.taskInfo, item.specTasksInfo.specName);
        }
      })
    );

    this.disposables.push(
      vscode.commands.registerCommand('forge.task.executeBatch', async () => {
        const selection = tasksTree.selection;
        if (selection.length > 0) {
          const taskIds = selection
            .filter(item => item.taskInfo)
            .map(item => item.taskInfo.id);
          
          const specName = selection[0]?.specTasksInfo?.specName;
          if (taskIds.length > 0 && specName) {
            vscode.commands.executeCommand('forge.task.executeBatch', taskIds, specName);
          }
        }
      })
    );

    this.disposables.push(
      vscode.commands.registerCommand('forge.task.executeNext', (item) => {
        if (item?.specTasksInfo) {
          vscode.commands.executeCommand('forge.task.executeNext', item.specTasksInfo.specName);
        }
      })
    );
  }

  async refreshAll(): Promise<void> {
    this.specsProvider.refresh();
    this.tasksProvider.refresh();
    this.hooksProvider.refresh();
  }

  async refreshSpecs(): Promise<void> {
    this.specsProvider.refresh();
  }

  getChatProvider(): ChatWebviewProvider {
    return this.chatProvider;
  }

  getSpecEditorProvider(): SpecEditorProvider {
    return this.specEditorProvider;
  }

  getTaskExecutionProvider(): TaskExecutionProvider {
    return this.taskExecutionProvider;
  }

  getDiffViewerProvider(): DiffViewerProvider {
    return this.diffViewerProvider;
  }

  dispose(): void {
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
    this.disposables = [];

    this.specsProvider.dispose();
    this.tasksProvider.dispose();
    this.specEditorProvider.dispose();
    this.taskExecutionProvider.dispose();
    this.diffViewerProvider.dispose();
  }
}



class HooksTreeDataProvider implements vscode.TreeDataProvider<HookItem> {
  private _onDidChangeTreeData: vscode.EventEmitter<HookItem | undefined | null | void> = new vscode.EventEmitter<HookItem | undefined | null | void>();
  readonly onDidChangeTreeData: vscode.Event<HookItem | undefined | null | void> = this._onDidChangeTreeData.event;

  constructor(
    private orchestratorClient: OrchestratorClient,
    private telemetryService: TelemetryService
  ) {}

  refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(element: HookItem): vscode.TreeItem {
    return element;
  }

  async getChildren(element?: HookItem): Promise<HookItem[]> {
    if (!element) {
      try {
        const hooks = await this.orchestratorClient.getHooks();
        if (!hooks || hooks.length === 0) {
          return [new HookItem('No hooks configured', vscode.TreeItemCollapsibleState.None, 'placeholder')];
        }
        return hooks.map((h: any) => {
          const item = new HookItem(h.name || h.id, vscode.TreeItemCollapsibleState.None, 'hook', h.id);
          item.description = h.id;
          item.tooltip = `${h.name} (${h.id})`;
          item.iconPath = new vscode.ThemeIcon('gear');
          return item;
        });
      } catch {
        return [new HookItem('Failed to load hooks', vscode.TreeItemCollapsibleState.None, 'placeholder')];
      }
    }
    return [];
  }
}



class HookItem extends vscode.TreeItem {
  constructor(
    public override readonly label: string,
    public override readonly collapsibleState: vscode.TreeItemCollapsibleState,
    public override readonly contextValue: string,
    public readonly hookId?: string
  ) {
    super(label, collapsibleState);
    this.tooltip = label;
  }
}
