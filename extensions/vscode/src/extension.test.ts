import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as vscode from 'vscode';

// Mock fetch globally
global.fetch = vi.fn();

// Mock VS Code API
vi.mock('vscode', () => ({
  version: '1.85.0',
  ExtensionContext: vi.fn(),
  TreeItem: class MockTreeItem {
    constructor(public label: string, public collapsibleState?: number) {}
  },
  EventEmitter: class MockEventEmitter {
    fire = vi.fn();
    event = vi.fn();
  },
  commands: {
    registerCommand: vi.fn(),
    executeCommand: vi.fn()
  },
  window: {
    showInformationMessage: vi.fn().mockResolvedValue(undefined),
    showErrorMessage: vi.fn().mockResolvedValue(undefined),
    showWarningMessage: vi.fn().mockResolvedValue(undefined),
    showInputBox: vi.fn().mockResolvedValue(undefined),
    showQuickPick: vi.fn().mockResolvedValue(undefined),
    showTextDocument: vi.fn().mockResolvedValue(undefined),
    createWebviewPanel: vi.fn(),
    createTreeView: vi.fn()
  },
  workspace: {
    getConfiguration: vi.fn(),
    onDidChangeConfiguration: vi.fn(),
    onDidChangeWorkspaceFolders: vi.fn(),
    createFileSystemWatcher: vi.fn(),
    findFiles: vi.fn(),
    workspaceFolders: [],
    fs: {
      stat: vi.fn()
    }
  },
  ViewColumn: {
    Active: 1,
    Beside: 2
  },
  TreeItemCollapsibleState: {
    None: 0,
    Collapsed: 1,
    Expanded: 2
  },
  ThemeIcon: vi.fn(),
  Uri: {
    file: vi.fn()
  },
  ConfigurationTarget: {
    Workspace: 1
  },
  ExtensionMode: {
    Development: 1,
    Production: 2,
    Test: 3
  }
}));

describe('Extension Activation', () => {
  let mockContext: any;

  beforeEach(() => {
    mockContext = {
      subscriptions: [],
      extension: {
        packageJSON: {
          version: '0.1.0'
        }
      },
      extensionUri: 'file:///test',
      extensionMode: 3, // Test mode
      globalState: {
        get: vi.fn().mockReturnValue([]),
        update: vi.fn()
      }
    };

    // Reset mocks
    vi.clearAllMocks();
    
    // Setup default mock implementations
    (vscode.workspace.getConfiguration as any).mockReturnValue({
      get: vi.fn((key: string, defaultValue: any) => defaultValue)
    });
    
    (vscode.commands.executeCommand as any).mockResolvedValue(undefined);
    (vscode.workspace.findFiles as any).mockResolvedValue([]);
    (vscode.workspace.createFileSystemWatcher as any).mockReturnValue({
      onDidCreate: vi.fn(),
      onDidChange: vi.fn(),
      onDidDelete: vi.fn(),
      dispose: vi.fn()
    });
    
    (vscode.workspace.onDidChangeConfiguration as any).mockReturnValue({
      dispose: vi.fn()
    });
    
    (vscode.workspace.onDidChangeWorkspaceFolders as any).mockReturnValue({
      dispose: vi.fn()
    });
    
    (vscode.window.createTreeView as any).mockReturnValue({
      dispose: vi.fn()
    });
    
    (vscode.window.createWebviewPanel as any).mockReturnValue({
      webview: {
        html: '',
        onDidReceiveMessage: vi.fn(),
        postMessage: vi.fn()
      },
      dispose: vi.fn()
    });

    // Mock fetch for orchestrator client
    (global.fetch as any).mockRejectedValue(new Error('fetch failed'));
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  it('should activate extension successfully', async () => {
    const { activate } = await import('./extension');
    
    await expect(activate(mockContext)).resolves.toBeUndefined();
    
    // Verify context variables are set (at least forge:isActive should be set)
    expect(vscode.commands.executeCommand).toHaveBeenCalledWith('setContext', 'forge:isActive', true);
  });

  it('should handle activation errors gracefully', async () => {
    // Mock configuration to throw error
    (vscode.workspace.getConfiguration as any).mockImplementation(() => {
      throw new Error('Configuration error');
    });

    const { activate } = await import('./extension');
    
    await expect(activate(mockContext)).rejects.toThrow('Configuration error');
    expect(vscode.window.showErrorMessage).toHaveBeenCalled();
  });

  it('should deactivate extension successfully', async () => {
    // Mock showWarningMessage to return a resolved promise for this test
    (vscode.window.showWarningMessage as any).mockResolvedValueOnce(undefined);
    
    const { activate, deactivate } = await import('./extension');
    
    // First activate
    await activate(mockContext);
    
    // Then deactivate
    await expect(deactivate()).resolves.toBeUndefined();
    
    // Verify context variables are cleared
    expect(vscode.commands.executeCommand).toHaveBeenCalledWith('setContext', 'forge:isActive', false);
  });

  it('should detect workspace with specs', async () => {
    // Mock showWarningMessage to return a resolved promise for this test
    (vscode.window.showWarningMessage as any).mockResolvedValueOnce(undefined);
    
    // Mock finding spec files
    (vscode.workspace.findFiles as any).mockResolvedValue([
      { fsPath: '/test/.kiro/specs/test-spec/requirements.md' }
    ]);
    
    (vscode.workspace as any).workspaceFolders = [{ uri: { fsPath: '/test' } }];

    const { activate } = await import('./extension');
    
    await activate(mockContext);
    
    expect(vscode.commands.executeCommand).toHaveBeenCalledWith('setContext', 'forge:hasWorkspace', true);
  });
});

describe('Configuration Management', () => {
  it('should load default configuration', async () => {
    const mockConfig = {
      get: vi.fn((key: string, defaultValue: any) => {
        const configs: Record<string, any> = {
          'orchestrator.host': 'localhost',
          'orchestrator.port': 3000,
          'orchestrator.protocol': 'http',
          'models.defaultProvider': 'anthropic',
          'models.defaultModel': 'claude-3-5-sonnet-20241022'
        };
        return configs[key] || defaultValue;
      })
    };

    (vscode.workspace.getConfiguration as any).mockReturnValue(mockConfig);

    const { ConfigurationManager } = await import('./core/configuration-manager');
    const configManager = new ConfigurationManager();
    
    const config = configManager.getConfiguration();
    
    expect(config.orchestrator.host).toBe('localhost');
    expect(config.orchestrator.port).toBe(3000);
    expect(config.models.defaultProvider).toBe('anthropic');
  });

  it('should generate correct orchestrator URL', async () => {
    const mockConfig = {
      get: vi.fn((key: string, defaultValue: any) => {
        const configs: Record<string, any> = {
          'orchestrator.host': 'example.com',
          'orchestrator.port': 8080,
          'orchestrator.protocol': 'https'
        };
        return configs[key] || defaultValue;
      })
    };

    (vscode.workspace.getConfiguration as any).mockReturnValue(mockConfig);

    const { ConfigurationManager } = await import('./core/configuration-manager');
    const configManager = new ConfigurationManager();
    
    expect(configManager.getOrchestratorUrl()).toBe('https://example.com:8080');
  });
});

describe('Command Registration', () => {
  let mockContext: any;

  beforeEach(() => {
    mockContext = {
      subscriptions: [],
      extension: { packageJSON: { version: '0.1.0' } },
      extensionUri: 'file:///test'
    };
  });

  it('should register all required commands', async () => {
    const { CommandManager } = await import('./core/command-manager');
    const { OrchestratorClient } = await import('./services/orchestrator-client');
    const { TelemetryService } = await import('./services/telemetry-service');
    const { ConfigurationManager } = await import('./core/configuration-manager');

    const configManager = new ConfigurationManager();
    const orchestratorClient = new OrchestratorClient(configManager);
    const telemetryService = new TelemetryService(mockContext, configManager);
    const commandManager = new CommandManager(mockContext, orchestratorClient, telemetryService);

    await commandManager.registerCommands();

    const expectedCommands = [
      'forge.openChat',
      'forge.createSpec',
      'forge.refreshSpecs',
      'forge.openSpec',
      'forge.executeTask',
      'forge.openDiffViewer',
      'forge.openHookManager',
      'forge.openTelemetry',
      'forge.switchModel'
    ];

    expect(vscode.commands.registerCommand).toHaveBeenCalledTimes(expectedCommands.length);
    
    for (const command of expectedCommands) {
      expect(vscode.commands.registerCommand).toHaveBeenCalledWith(
        command,
        expect.any(Function)
      );
    }
  });
});