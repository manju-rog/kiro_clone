import * as vscode from 'vscode';
import { ExtensionManager } from './core/extension-manager';
import { ConfigurationManager } from './core/configuration-manager';
import { CommandManager } from './core/command-manager';
import { ViewManager } from './core/view-manager';
import { OrchestratorClient } from './services/orchestrator-client';
import { TelemetryService } from './services/telemetry-service';

let extensionManager: ExtensionManager;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  try {
    console.log('Forge IDE extension is activating...');

    // Initialize core services
    const configManager = new ConfigurationManager();
    const telemetryService = new TelemetryService(context, configManager);
    const orchestratorClient = new OrchestratorClient(configManager);
    
    // Initialize managers
    const commandManager = new CommandManager(context, orchestratorClient, telemetryService);
    const viewManager = new ViewManager(context, orchestratorClient, telemetryService);
    
    // Initialize extension manager
    extensionManager = new ExtensionManager(
      context,
      configManager,
      commandManager,
      viewManager,
      orchestratorClient,
      telemetryService
    );

    // Activate the extension
    await extensionManager.activate();

    // Set context variables
    await vscode.commands.executeCommand('setContext', 'forge:isActive', true);
    await vscode.commands.executeCommand('setContext', 'forge:hasWorkspace', !!vscode.workspace.workspaceFolders);

    console.log('Forge IDE extension activated successfully');
    
    // Track activation
    telemetryService.trackEvent('extension.activated', {
      version: context.extension.packageJSON.version,
      workspaceFolders: vscode.workspace.workspaceFolders?.length || 0
    });

  } catch (error) {
    console.error('Failed to activate Forge IDE extension:', error);
    vscode.window.showErrorMessage(`Failed to activate Forge IDE: ${error instanceof Error ? error.message : 'Unknown error'}`);
    throw error;
  }
}

export async function deactivate(): Promise<void> {
  try {
    console.log('Forge IDE extension is deactivating...');
    
    if (extensionManager) {
      await extensionManager.deactivate();
    }

    // Clear context variables
    await vscode.commands.executeCommand('setContext', 'forge:isActive', false);
    await vscode.commands.executeCommand('setContext', 'forge:hasWorkspace', false);
    await vscode.commands.executeCommand('setContext', 'forge:hasActiveSpec', false);
    await vscode.commands.executeCommand('setContext', 'forge:hasActiveTask', false);
    await vscode.commands.executeCommand('setContext', 'forge:hasPendingChanges', false);

    console.log('Forge IDE extension deactivated successfully');
  } catch (error) {
    console.error('Error during extension deactivation:', error);
  }
}
