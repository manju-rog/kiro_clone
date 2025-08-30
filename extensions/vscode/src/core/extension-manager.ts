import * as vscode from 'vscode';
import { ConfigurationManager } from './configuration-manager';
import { CommandManager } from './command-manager';
import { ViewManager } from './view-manager';
import { OrchestratorClient } from '../services/orchestrator-client';
import { TelemetryService } from '../services/telemetry-service';

export class ExtensionManager {
  private disposables: vscode.Disposable[] = [];
  private isActivated = false;

  constructor(
    private context: vscode.ExtensionContext,
    private configManager: ConfigurationManager,
    private commandManager: CommandManager,
    private viewManager: ViewManager,
    private orchestratorClient: OrchestratorClient,
    private telemetryService: TelemetryService
  ) {}

  async activate(): Promise<void> {
    if (this.isActivated) {
      return;
    }

    try {
      // Initialize configuration
      await this.configManager.initialize();
      this.disposables.push(this.configManager);

      // Initialize orchestrator connection
      await this.orchestratorClient.initialize();
      this.disposables.push(this.orchestratorClient);

      // Initialize telemetry
      await this.telemetryService.initialize();
      this.disposables.push(this.telemetryService);

      // Register commands
      await this.commandManager.registerCommands();
      this.disposables.push(this.commandManager);

      // Initialize views
      await this.viewManager.initialize();
      this.disposables.push(this.viewManager);

      // Connect providers to command manager
      this.commandManager.setChatProvider(this.viewManager.getChatProvider());
      this.commandManager.setDiffViewerProvider(this.viewManager.getDiffViewerProvider());

      // Set up workspace monitoring
      this.setupWorkspaceMonitoring();

      // Set up configuration change monitoring
      this.setupConfigurationMonitoring();

      // Check workspace state
      await this.updateWorkspaceState();

      this.isActivated = true;
    } catch (error) {
      console.error('Failed to activate extension manager:', error);
      throw error;
    }
  }

  async deactivate(): Promise<void> {
    if (!this.isActivated) {
      return;
    }

    try {
      // Dispose all resources
      for (const disposable of this.disposables) {
        try {
          disposable.dispose();
        } catch (error) {
          console.error('Error disposing resource:', error);
        }
      }
      this.disposables = [];

      this.isActivated = false;
    } catch (error) {
      console.error('Error during extension manager deactivation:', error);
      throw error;
    }
  }

  private setupWorkspaceMonitoring(): void {
    // Monitor workspace folder changes
    const workspaceWatcher = vscode.workspace.onDidChangeWorkspaceFolders(async (event) => {
      await this.updateWorkspaceState();
      
      this.telemetryService.trackEvent('workspace.changed', {
        added: event.added.length,
        removed: event.removed.length
      });
    });
    this.disposables.push(workspaceWatcher);

    // Monitor file system changes for spec files
    const specWatcher = vscode.workspace.createFileSystemWatcher('**/.kiro/specs/**/*');
    
    specWatcher.onDidCreate(async (uri) => {
      await this.viewManager.refreshSpecs();
      this.telemetryService.trackEvent('spec.file.created', { path: uri.fsPath });
    });

    specWatcher.onDidChange(async (uri) => {
      await this.viewManager.refreshSpecs();
      this.telemetryService.trackEvent('spec.file.changed', { path: uri.fsPath });
    });

    specWatcher.onDidDelete(async (uri) => {
      await this.viewManager.refreshSpecs();
      this.telemetryService.trackEvent('spec.file.deleted', { path: uri.fsPath });
    });

    this.disposables.push(specWatcher);
  }

  private setupConfigurationMonitoring(): void {
    const configWatcher = vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('forge')) {
        this.configManager.reload();
        this.orchestratorClient.updateConfiguration();
        
        this.telemetryService.trackEvent('configuration.changed', {
          sections: ['forge']
        });
      }
    });
    this.disposables.push(configWatcher);
  }

  private async updateWorkspaceState(): Promise<void> {
    const hasWorkspace = !!vscode.workspace.workspaceFolders;
    await vscode.commands.executeCommand('setContext', 'forge:hasWorkspace', hasWorkspace);

    if (hasWorkspace) {
      // Check for existing specs
      const specFiles = await vscode.workspace.findFiles('**/.kiro/specs/**/requirements.md');
      const hasSpecs = specFiles.length > 0;
      await vscode.commands.executeCommand('setContext', 'forge:hasSpecs', hasSpecs);

      // Refresh views
      await this.viewManager.refreshAll();
    }
  }

  dispose(): void {
    this.deactivate().catch(console.error);
  }
}