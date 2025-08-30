import * as vscode from 'vscode';

export interface ForgeConfiguration {
  orchestrator: {
    host: string;
    port: number;
    protocol: 'http' | 'https';
  };
  models: {
    defaultProvider: string;
    defaultModel: string;
  };
  chat: {
    autoScroll: boolean;
    showContext: boolean;
  };
  specs: {
    autoRefresh: boolean;
  };
  tasks: {
    showProgress: boolean;
  };
  telemetry: {
    enabled: boolean;
  };
  security: {
    redZonePaths: string[];
  };
}

export class ConfigurationManager implements vscode.Disposable {
  private config: ForgeConfiguration;
  private disposables: vscode.Disposable[] = [];

  constructor() {
    this.config = this.loadConfiguration();
  }

  async initialize(): Promise<void> {
    // Set up configuration change monitoring
    const configWatcher = vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('forge')) {
        this.reload();
      }
    });
    this.disposables.push(configWatcher);
  }

  getConfiguration(): ForgeConfiguration {
    return { ...this.config };
  }

  getOrchestratorUrl(): string {
    const { protocol, host, port } = this.config.orchestrator;
    return `${protocol}://${host}:${port}`;
  }

  reload(): void {
    const oldConfig = this.config;
    this.config = this.loadConfiguration();
    
    // Emit change event if needed
    this.onConfigurationChanged(oldConfig, this.config);
  }

  private loadConfiguration(): ForgeConfiguration {
    const config = vscode.workspace.getConfiguration('forge');
    
    return {
      orchestrator: {
        host: config.get('orchestrator.host', 'localhost'),
        port: config.get('orchestrator.port', 3000),
        protocol: config.get('orchestrator.protocol', 'http')
      },
      models: {
        defaultProvider: config.get('models.defaultProvider', 'anthropic'),
        defaultModel: config.get('models.defaultModel', 'claude-3-5-sonnet-20241022')
      },
      chat: {
        autoScroll: config.get('chat.autoScroll', true),
        showContext: config.get('chat.showContext', true)
      },
      specs: {
        autoRefresh: config.get('specs.autoRefresh', true)
      },
      tasks: {
        showProgress: config.get('tasks.showProgress', true)
      },
      telemetry: {
        enabled: config.get('telemetry.enabled', true)
      },
      security: {
        redZonePaths: config.get('security.redZonePaths', ['.env*', '*.key', '*.pem', 'secrets/**'])
      }
    };
  }

  private onConfigurationChanged(oldConfig: ForgeConfiguration, newConfig: ForgeConfiguration): void {
    // Check for significant changes that require service restarts
    const orchestratorChanged = 
      oldConfig.orchestrator.host !== newConfig.orchestrator.host ||
      oldConfig.orchestrator.port !== newConfig.orchestrator.port ||
      oldConfig.orchestrator.protocol !== newConfig.orchestrator.protocol;

    if (orchestratorChanged) {
      vscode.window.showInformationMessage(
        'Orchestrator configuration changed. Please reload the window for changes to take effect.',
        'Reload Window'
      ).then((selection) => {
        if (selection === 'Reload Window') {
          vscode.commands.executeCommand('workbench.action.reloadWindow');
        }
      });
    }
  }

  dispose(): void {
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
    this.disposables = [];
  }
}