import * as vscode from 'vscode';
import { OrchestratorClient } from '../services/orchestrator-client';
import { TelemetryService } from '../services/telemetry-service';

export class CommandManager implements vscode.Disposable {
  private disposables: vscode.Disposable[] = [];
  private chatProvider?: any; // Will be set by ViewManager
  private diffViewerProvider?: any; // Will be set by ViewManager

  constructor(
    private context: vscode.ExtensionContext,
    private orchestratorClient: OrchestratorClient,
    private telemetryService: TelemetryService
  ) {}

  setChatProvider(chatProvider: any): void {
    this.chatProvider = chatProvider;
  }

  setDiffViewerProvider(diffViewerProvider: any): void {
    this.diffViewerProvider = diffViewerProvider;
  }

  async registerCommands(): Promise<void> {
    // Chat commands
    this.registerCommand('forge.openChat', this.openChat.bind(this));
    
    // Spec commands
    this.registerCommand('forge.createSpec', this.createSpec.bind(this));
    this.registerCommand('forge.refreshSpecs', this.refreshSpecs.bind(this));
    this.registerCommand('forge.openSpec', this.openSpec.bind(this));
    
    // Task commands
    this.registerCommand('forge.executeTask', this.executeTask.bind(this));
    
    // Diff and review commands
    this.registerCommand('forge.openDiffViewer', this.openDiffViewer.bind(this));
    this.registerCommand('forge.diff.showPatch', this.showPatch.bind(this));
    this.registerCommand('forge.diff.approvePatch', this.approvePatch.bind(this));
    this.registerCommand('forge.diff.rejectPatch', this.rejectPatch.bind(this));
    this.registerCommand('forge.diff.openFileComparison', this.openFileComparison.bind(this));
    
    // Hook commands
    this.registerCommand('forge.openHookManager', this.openHookManager.bind(this));
    
    // Telemetry commands
    this.registerCommand('forge.openTelemetry', this.openTelemetry.bind(this));
    
    // Model commands
    this.registerCommand('forge.switchModel', this.switchModel.bind(this));

    // Demo walkthrough
    this.registerCommand('forge.demo.todo', this.runTodoDemo.bind(this));
  }

  private registerCommand(command: string, callback: (...args: any[]) => any): void {
    const disposable = vscode.commands.registerCommand(command, async (...args) => {
      try {
        this.telemetryService.trackEvent('command.executed', { command });
        await callback(...args);
      } catch (error) {
        console.error(`Error executing command ${command}:`, error);
        vscode.window.showErrorMessage(`Failed to execute ${command}: ${error instanceof Error ? error.message : 'Unknown error'}`);
        this.telemetryService.trackEvent('command.error', { command, error: error instanceof Error ? error.message : 'Unknown error' });
      }
    });
    
    this.disposables.push(disposable);
    this.context.subscriptions.push(disposable);
  }

  private async openChat(): Promise<void> {
    // Focus on the chat view in the sidebar
    await vscode.commands.executeCommand('forge.chat.focus');
    
    // If there's a selected text, add it as context
    const editor = vscode.window.activeTextEditor;
    if (editor && editor.selection && !editor.selection.isEmpty) {
      const selectedText = editor.document.getText(editor.selection);
      if (this.chatProvider && selectedText.trim()) {
        // Add the current file to context
        const file = {
          path: editor.document.uri.fsPath,
          name: editor.document.fileName.split('/').pop() || 'unknown',
          language: editor.document.languageId,
          size: editor.document.getText().length,
          lastModified: new Date(),
          isActive: true
        };
        this.chatProvider.addContextFile(file);
        
        // Send the selected text as a message
        this.chatProvider.sendMessage(`Explain this code:\n\`\`\`${editor.document.languageId}\n${selectedText}\n\`\`\``);
      }
    }
  }

  private async createSpec(): Promise<void> {
    const prompt = await vscode.window.showInputBox({
      prompt: 'Describe the feature you want to build',
      placeHolder: 'e.g., A user authentication system with JWT tokens'
    });

    if (!prompt) {
      return;
    }

    try {
      // Call orchestrator to create spec
      const result = await this.orchestratorClient.createSpec(prompt);
      
      if (result.success) {
        vscode.window.showInformationMessage(`Spec created: ${result.specName}`);
        await this.createLocalSpecFiles(result.specName!, prompt);
        await vscode.commands.executeCommand('forge.refreshSpecs');
      } else {
        vscode.window.showErrorMessage(`Failed to create spec: ${result.error}`);
      }
    } catch (error) {
      vscode.window.showErrorMessage(`Error creating spec: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  private async createLocalSpecFiles(specName: string, prompt: string): Promise<void> {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) {
      vscode.window.showWarningMessage('Open a workspace folder to create spec files.');
      return;
    }
    const specDir = vscode.Uri.joinPath(folder.uri, '.kiro', 'specs', specName);
    const requirements = vscode.Uri.joinPath(specDir, 'requirements.md');
    const design = vscode.Uri.joinPath(specDir, 'design.md');
    const tasks = vscode.Uri.joinPath(specDir, 'tasks.md');

    await vscode.workspace.fs.createDirectory(specDir);

    const reqContent = `# Requirements\n\nPrompt:\n\n> ${prompt}\n\n## User Stories\n- As a user, I can create tasks.\n- As a user, I can mark tasks as complete.\n\n## Acceptance Criteria\n- Tasks persist between sessions.\n- Completed tasks are visually distinct.\n`;
    const desContent = `# Design\n\n## Architecture\n- Simple client app with state per file or minimal storage.\n\n## Components\n- TaskList\n- TaskItem\n`;
    const taskContent = `# Tasks\n- [ ] Implement TaskList component\n- [ ] Implement TaskItem component\n- [ ] Add persistence\n`;

    const enc = new TextEncoder();
    await vscode.workspace.fs.writeFile(requirements, enc.encode(reqContent));
    await vscode.workspace.fs.writeFile(design, enc.encode(desContent));
    await vscode.workspace.fs.writeFile(tasks, enc.encode(taskContent));

    // Open requirements
    await vscode.window.showTextDocument(requirements);
  }

  private async runTodoDemo(): Promise<void> {
    try {
      const res = await this.orchestratorClient.createDemoTodo();
      if (!res.success) {
        vscode.window.showErrorMessage(`Demo failed: ${res.error}`);
        return;
      }
      vscode.window.showInformationMessage('Demo created. Opening Diff Viewer...');
      await this.openDiffViewer();
      // Give the view a moment to load then refresh patches
      setTimeout(async () => {
        await this.diffViewerProvider?.loadPendingPatches?.();
      }, 500);
    } catch (error) {
      vscode.window.showErrorMessage(`Demo error: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  private async refreshSpecs(): Promise<void> {
    await vscode.commands.executeCommand('forge.specs.refresh');
  }

  private async openSpec(specItem?: any): Promise<void> {
    if (!specItem) {
      // Show spec picker
      const specs = await this.orchestratorClient.listSpecs();
      const items = specs.map(spec => ({
        label: spec.name,
        description: spec.description,
        spec
      }));

      const selected = await vscode.window.showQuickPick(items, {
        placeHolder: 'Select a spec to open'
      });

      if (selected) {
        specItem = selected.spec;
      }
    }

    if (specItem) {
      // Open spec documents
      const specPath = specItem.path || specItem.fsPath;
      const requirementsUri = vscode.Uri.file(`${specPath}/requirements.md`);
      await vscode.window.showTextDocument(requirementsUri);
    }
  }

  private async executeTask(taskItem?: any): Promise<void> {
    if (!taskItem) {
      vscode.window.showWarningMessage('No task selected');
      return;
    }

    const confirmation = await vscode.window.showWarningMessage(
      `Execute task: ${taskItem.label}?`,
      { modal: true },
      'Execute'
    );

    if (confirmation === 'Execute') {
      try {
        const result = await this.orchestratorClient.executeTask(taskItem.taskId);
        
        if (result.success) {
          vscode.window.showInformationMessage('Task executed successfully');
        } else {
          vscode.window.showErrorMessage(`Task execution failed: ${result.error}`);
        }
      } catch (error) {
        vscode.window.showErrorMessage(`Error executing task: ${error instanceof Error ? error.message : 'Unknown error'}`);
      }
    }
  }

  private async openDiffViewer(): Promise<void> {
    // Focus on the diff viewer in the sidebar
    await vscode.commands.executeCommand('forge.diffViewer.focus');
  }

  private async showPatch(patch: any): Promise<void> {
    // This will be called by other parts of the extension to show a specific patch
    // The diff viewer provider will handle the actual display
    if (this.diffViewerProvider) {
      await this.diffViewerProvider.showPatch(patch);
    }
  }

  private async approvePatch(patchId: string): Promise<void> {
    const confirmation = await vscode.window.showWarningMessage(
      'Are you sure you want to approve and apply this patch?',
      { modal: true },
      'Approve & Apply'
    );

    if (confirmation === 'Approve & Apply') {
      try {
        const result = await this.orchestratorClient.approvePatch(patchId);
        
        if (result.success) {
          vscode.window.showInformationMessage('Patch approved and applied successfully');
          if (result.pullRequestUrl) {
            const openPR = await vscode.window.showInformationMessage(
              'Pull request created',
              'Open PR'
            );
            if (openPR === 'Open PR') {
              vscode.env.openExternal(vscode.Uri.parse(result.pullRequestUrl));
            }
          }
        } else {
          vscode.window.showErrorMessage(`Failed to approve patch: ${result.error}`);
        }
      } catch (error) {
        vscode.window.showErrorMessage(`Error approving patch: ${error instanceof Error ? error.message : 'Unknown error'}`);
      }
    }
  }

  private async rejectPatch(patchId: string): Promise<void> {
    const reason = await vscode.window.showInputBox({
      prompt: 'Reason for rejection (optional)',
      placeHolder: 'Enter reason for rejecting this patch...'
    });

    // User can proceed even without a reason (reason will be undefined)
    try {
      const result = await this.orchestratorClient.rejectPatch(patchId, reason);
      
      if (result.success) {
        vscode.window.showInformationMessage('Patch rejected');
      } else {
        vscode.window.showErrorMessage(`Failed to reject patch: ${result.error}`);
      }
    } catch (error) {
      vscode.window.showErrorMessage(`Error rejecting patch: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  private async openFileComparison(filePath: string, oldContent?: string, newContent?: string): Promise<void> {
    try {
      if (!oldContent || !newContent) {
        // If content not provided, just open the file
        const uri = vscode.Uri.file(filePath);
        await vscode.window.showTextDocument(uri);
        return;
      }

      // Create temporary files for comparison
      const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
      if (!workspaceFolder) {
        vscode.window.showErrorMessage('No workspace folder found');
        return;
      }

      const tempDir = vscode.Uri.joinPath(workspaceFolder.uri, '.forge', 'temp');
      await vscode.workspace.fs.createDirectory(tempDir);

      const fileName = filePath.split('/').pop() || 'file';
      const oldFileUri = vscode.Uri.joinPath(tempDir, `${fileName}.old`);
      const newFileUri = vscode.Uri.joinPath(tempDir, `${fileName}.new`);

      // Write temporary files
      await vscode.workspace.fs.writeFile(oldFileUri, Buffer.from(oldContent));
      await vscode.workspace.fs.writeFile(newFileUri, Buffer.from(newContent));

      // Open diff view
      await vscode.commands.executeCommand(
        'vscode.diff',
        oldFileUri,
        newFileUri,
        `${fileName} (Changes)`
      );
    } catch (error) {
      console.error('Error opening file comparison:', error);
      vscode.window.showErrorMessage('Failed to open file comparison');
    }
  }

  private async openHookManager(): Promise<void> {
    // Create hook manager webview
    const panel = vscode.window.createWebviewPanel(
      'forgeHookManager',
      'Forge Hook Manager',
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [this.context.extensionUri]
      }
    );

    panel.webview.html = this.getHookManagerWebviewContent();

    panel.webview.onDidReceiveMessage(async (msg) => {
      switch (msg.type) {
        case 'listHooks': {
          const hooks = await this.orchestratorClient.getHooks();
          panel.webview.postMessage({ type: 'hooks', hooks });
          break;
        }
        case 'createHook': {
          const res = await this.orchestratorClient.createHook({ name: msg.name, trigger: msg.trigger, action: msg.action });
          panel.webview.postMessage({ type: 'hookCreated', success: res.success, hook: res.hook, error: res.error });
          break;
        }
        case 'testHook': {
          const res = await this.orchestratorClient.testHook(msg.hookId);
          panel.webview.postMessage({ type: 'hookTestResult', success: res.success, result: res.result, error: res.error });
          break;
        }
        case 'viewHistory': {
          const hist = await this.orchestratorClient.getHookHistory(msg.hookId);
          panel.webview.postMessage({ type: 'hookHistory', history: hist });
          break;
        }
      }
    });
  }

  private async openTelemetry(): Promise<void> {
    // Create telemetry dashboard webview
    const panel = vscode.window.createWebviewPanel(
      'forgeTelemetry',
      'Forge Telemetry Dashboard',
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [this.context.extensionUri]
      }
    );

    panel.webview.html = this.getTelemetryWebviewContent();

    panel.webview.onDidReceiveMessage(async (msg) => {
      switch (msg.type) {
        case 'loadTelemetry': {
          const local = await this.telemetryService.getLocalTelemetryData();
          const remote = await this.orchestratorClient.getTelemetryData();
          panel.webview.postMessage({ type: 'telemetryData', local, remote });
          break;
        }
        case 'clearLocalTelemetry': {
          await this.telemetryService.clearLocalTelemetryData();
          panel.webview.postMessage({ type: 'localCleared' });
          break;
        }
      }
    });
  }

  private async switchModel(): Promise<void> {
    const providers = ['anthropic', 'openai', 'google', 'ollama'];
    const selected = await vscode.window.showQuickPick(providers, {
      placeHolder: 'Select model provider'
    });

    if (selected) {
      // Update configuration
      await vscode.workspace.getConfiguration('forge').update('models.defaultProvider', selected, vscode.ConfigurationTarget.Workspace);
      vscode.window.showInformationMessage(`Switched to ${selected} provider`);
    }
  }

  private async handleChatMessage(message: string, webview: vscode.Webview): Promise<void> {
    try {
      const response = await this.orchestratorClient.sendChatMessage(message);
      
      webview.postMessage({
        type: 'chatResponse',
        message: response.message,
        context: response.context
      });
    } catch (error) {
      webview.postMessage({
        type: 'chatError',
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  }

  private getChatWebviewContent(): string {
    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Forge Chat</title>
        <style>
          body { font-family: var(--vscode-font-family); margin: 0; padding: 20px; }
          .chat-container { height: 100vh; display: flex; flex-direction: column; }
          .messages { flex: 1; overflow-y: auto; margin-bottom: 20px; }
          .input-container { display: flex; gap: 10px; }
          input { flex: 1; padding: 10px; }
          button { padding: 10px 20px; }
        </style>
      </head>
      <body>
        <div class="chat-container">
          <div class="messages" id="messages">
            <p>Welcome to Forge Chat! Ask me anything about your codebase or request new features.</p>
          </div>
          <div class="input-container">
            <input type="text" id="messageInput" placeholder="Type your message..." />
            <button onclick="sendMessage()">Send</button>
          </div>
        </div>
        <script>
          const vscode = acquireVsCodeApi();
          
          function sendMessage() {
            const input = document.getElementById('messageInput');
            const message = input.value.trim();
            if (message) {
              addMessage('user', message);
              vscode.postMessage({ type: 'sendMessage', text: message });
              input.value = '';
            }
          }
          
          function addMessage(sender, text) {
            const messages = document.getElementById('messages');
            const div = document.createElement('div');
            div.innerHTML = '<strong>' + sender + ':</strong> ' + text;
            messages.appendChild(div);
            messages.scrollTop = messages.scrollHeight;
          }
          
          window.addEventListener('message', event => {
            const message = event.data;
            switch (message.type) {
              case 'chatResponse':
                addMessage('assistant', message.message);
                break;
              case 'chatError':
                addMessage('error', message.error);
                break;
            }
          });
          
          document.getElementById('messageInput').addEventListener('keypress', function(e) {
            if (e.key === 'Enter') {
              sendMessage();
            }
          });
        </script>
      </body>
      </html>
    `;
  }

  private getDiffViewerWebviewContent(): string {
    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <title>Forge Diff Viewer</title>
        <style>
          body { font-family: var(--vscode-font-family); margin: 0; padding: 20px; }
          .diff-container { height: 100vh; }
          .placeholder { text-align: center; margin-top: 50px; color: var(--vscode-descriptionForeground); }
        </style>
      </head>
      <body>
        <div class="diff-container">
          <div class="placeholder">
            <h2>Diff Viewer</h2>
            <p>Diff viewer implementation coming soon...</p>
          </div>
        </div>
      </body>
      </html>
    `;
  }

  private getHookManagerWebviewContent(): string {
    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <title>Forge Hook Manager</title>
        <style>
          body { font-family: var(--vscode-font-family); margin: 0; padding: 16px; }
          h2 { margin-top: 0; }
          .row { display: flex; gap: 16px; }
          .col { flex: 1; }
          input, textarea, select { width: 100%; margin: 6px 0; padding: 8px; }
          button { padding: 6px 10px; margin-right: 8px; }
          ul { list-style: none; padding-left: 0; }
          li { padding: 6px 0; border-bottom: 1px solid var(--vscode-editorWidget-border); }
          code { font-family: var(--vscode-editor-font-family); }
        </style>
      </head>
      <body>
        <h2>Hook Manager</h2>
        <div class="row">
          <div class="col">
            <h3>Create Hook</h3>
            <label>Name</label>
            <input id="name" placeholder="e.g., Update tests on commit"/>
            <label>Trigger</label>
            <select id="triggerType">
              <option value="commit">Commit</option>
              <option value="test_fail">Test Failure</option>
              <option value="file_change">File Change</option>
            </select>
            <label>Action</label>
            <select id="actionType">
              <option value="generate_tests">Generate Tests</option>
              <option value="update_docs">Update Docs</option>
              <option value="fix_types">Fix Types</option>
            </select>
            <button id="createBtn">Create</button>
          </div>
          <div class="col">
            <h3>Hooks</h3>
            <ul id="hooks"></ul>
          </div>
        </div>
        <script>
          const vscode = acquireVsCodeApi();
          function load() { vscode.postMessage({ type: 'listHooks' }); }
          function create() {
            const name = document.getElementById('name').value || 'New Hook';
            const trigger = { type: document.getElementById('triggerType').value };
            const action = { type: document.getElementById('actionType').value };
            vscode.postMessage({ type: 'createHook', name, trigger, action });
          }
          function testHook(id) { vscode.postMessage({ type: 'testHook', hookId: id }); }
          function history(id) { vscode.postMessage({ type: 'viewHistory', hookId: id }); }
          
          document.getElementById('createBtn').addEventListener('click', create);
          window.addEventListener('message', event => {
            const msg = event.data;
            if (msg.type === 'hooks') {
              const list = document.getElementById('hooks');
              list.innerHTML = '';
              msg.hooks.forEach(h => {
                const li = document.createElement('li');
                li.innerHTML = '<strong>' + h.name + '</strong> <code>(' + h.id + ')</code> '
                  + '<button onclick="('+testHook.toString()+')(\''+h.id+'\')">Dry Run</button>'
                  + '<button onclick="('+history.toString()+')(\''+h.id+'\')">History</button>';
                list.appendChild(li);
              });
            } else if (msg.type === 'hookCreated') {
              if (!msg.success) alert('Create failed: ' + msg.error); else load();
            } else if (msg.type === 'hookTestResult') {
              alert('Dry-run: ' + (msg.success ? 'OK' : ('Failed: ' + msg.error)));
            } else if (msg.type === 'hookHistory') {
              alert('History items: ' + msg.history.length);
            }
          });
          load();
        </script>
      </body>
      </html>
    `;
  }

  private getTelemetryWebviewContent(): string {
    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <title>Forge Telemetry Dashboard</title>
        <style>
          body { font-family: var(--vscode-font-family); margin: 0; padding: 16px; }
          h2 { margin-top: 0; }
          table { width: 100%; border-collapse: collapse; }
          th, td { border-bottom: 1px solid var(--vscode-editorWidget-border); padding: 6px; text-align: left; }
          .row { display: flex; gap: 16px; }
          .col { flex: 1; }
          .muted { color: var(--vscode-descriptionForeground); }
          button { padding: 6px 10px; margin: 4px 0; }
        </style>
      </head>
      <body>
        <h2>Telemetry Dashboard</h2>
        <div class="row">
          <div class="col">
            <h3>Local Events</h3>
            <button id="clearBtn">Clear Local</button>
            <table>
              <thead><tr><th>Time</th><th>Event</th><th>Props</th></tr></thead>
              <tbody id="localBody"></tbody>
            </table>
          </div>
          <div class="col">
            <h3>Remote Metrics</h3>
            <pre class="muted" id="remote">Loading...</pre>
          </div>
        </div>
        <script>
          const vscode = acquireVsCodeApi();
          function load() { vscode.postMessage({ type: 'loadTelemetry' }); }
          document.getElementById('clearBtn').addEventListener('click', () => vscode.postMessage({ type: 'clearLocalTelemetry' }));
          window.addEventListener('message', event => {
            const msg = event.data;
            if (msg.type === 'telemetryData') {
              const body = document.getElementById('localBody');
              body.innerHTML = '';
              (msg.local || []).slice(-200).reverse().forEach(ev => {
                const tr = document.createElement('tr');
                const when = ev.properties && ev.properties.timestamp ? ev.properties.timestamp : '';
                tr.innerHTML = '<td>' + when + '</td><td>' + ev.event + '</td><td><code>' + JSON.stringify(ev.properties || {}) + '</code></td>';
                body.appendChild(tr);
              });
              document.getElementById('remote').textContent = JSON.stringify(msg.remote || {}, null, 2);
            } else if (msg.type === 'localCleared') { load(); }
          });
          load();
        </script>
      </body>
      </html>
    `;
  }

  dispose(): void {
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
    this.disposables = [];
  }
}
