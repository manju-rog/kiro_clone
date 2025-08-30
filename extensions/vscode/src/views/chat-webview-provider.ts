import * as vscode from 'vscode';
import * as path from 'path';
import { OrchestratorClient } from '../services/orchestrator-client';
import { TelemetryService } from '../services/telemetry-service';
import { ChatMessage, ChatContext, ContextFile, ContextSymbol } from './chat-types';

export class ChatWebviewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'forge.chat';
  
  private _view?: vscode.WebviewView;
  private _messages: ChatMessage[] = [];
  private _context: ChatContext = { files: [], symbols: [] };
  private _isLoading = false;
  private _sessionId?: string;
  private _currentModel = 'Gemini 1.5 Pro';
  private _websocket: WebSocket | undefined;
  private _reconnectAttempts = 0;
  private _maxReconnectAttempts = 5;

  constructor(
    private readonly _extensionUri: vscode.Uri,
    private readonly orchestratorClient: OrchestratorClient,
    private readonly telemetryService: TelemetryService
  ) {}

  public resolveWebviewView(
    webviewView: vscode.WebviewView,
    context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken,
  ) {
    this._view = webviewView;

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        this._extensionUri
      ]
    };

    webviewView.webview.html = this._getHtmlForWebview(webviewView.webview);

    webviewView.webview.onDidReceiveMessage(
      message => this._handleMessage(message),
      undefined,
      []
    );

    // Initialize WebSocket connection for real-time updates
    this._initializeWebSocket();

    // Initialize with welcome message
    this._addSystemMessage('Welcome to Forge! Ask me anything about your code or start a new spec.');
  }

  private async _handleMessage(message: any): Promise<void> {
    switch (message.type) {
      case 'sendMessage':
        await this._handleUserMessage(message.text);
        break;
      case 'clearChat':
        this._clearChat();
        break;
      case 'openFile':
        await this._openFile(message.path, message.line);
        break;
      case 'previewDiff':
        await this._previewDiff(message.path);
        break;
    }
  }

  private async _handleUserMessage(text: string): Promise<void> {
    if (!text.trim()) return;

    // Add user message
    const userMessage: ChatMessage = {
      id: this._generateId(),
      type: 'user',
      content: text,
      timestamp: new Date(),
      context: this._context
    };
    
    this._addMessage(userMessage);
    this._setLoading(true);

    try {
      // Send to orchestrator with current context
      const contextData = this._context.files.length > 0 || this._context.symbols.length > 0 
        ? {
            files: this._context.files.map(f => f.path),
            symbols: this._context.symbols.map(s => `${s.file}:${s.line}:${s.name}`)
          }
        : undefined;

      const response = await this.orchestratorClient.sendChatMessage(text, contextData);
      
      // Add assistant response
      const assistantMessage: ChatMessage = {
        id: this._generateId(),
        type: 'assistant',
        content: response.message,
        timestamp: new Date(),
        context: response.context || this._context,
        citations: this._extractCitations(response.message),
        ...(response.metadata ? { metadata: response.metadata } : {})
      };
      
      this._addMessage(assistantMessage);
      
      // Update context if provided
      if (response.context) {
        this._updateContext(response.context);
      }

      // Update current model if provided
      if (response.metadata?.model) {
        this._currentModel = this._formatModelName(response.metadata.model);
        this._updateWebview();
      }

      // Track telemetry
      this.telemetryService.trackEvent('chat.message_sent', {
        messageLength: text.length,
        hasContext: this._context.files.length > 0,
        model: response.metadata?.model,
        tokens: response.metadata?.tokens,
        cost: response.metadata?.cost,
        duration: response.metadata?.duration
      });

    } catch (error) {
      const errorMessage: ChatMessage = {
        id: this._generateId(),
        type: 'error',
        content: `Error: ${error instanceof Error ? error.message : 'Unknown error'}`,
        timestamp: new Date()
      };
      
      this._addMessage(errorMessage);
      
      this.telemetryService.trackEvent('chat.error', {
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    } finally {
      this._setLoading(false);
    }
  }

  private _addMessage(message: ChatMessage): void {
    this._messages.push(message);
    this._updateWebview();
  }

  private _addSystemMessage(content: string): void {
    const message: ChatMessage = {
      id: this._generateId(),
      type: 'system',
      content,
      timestamp: new Date()
    };
    this._addMessage(message);
  }

  private _clearChat(): void {
    this._messages = [];
    this._context = { files: [], symbols: [] };
    this._updateWebview();
    
    this.telemetryService.trackEvent('chat.cleared');
  }

  private _setLoading(loading: boolean): void {
    this._isLoading = loading;
    this._updateWebview();
  }

  private _updateContext(context: any): void {
    if (context.files) {
      this._context.files = context.files;
    }
    if (context.symbols) {
      this._context.symbols = context.symbols;
    }
    this._updateWebview();
  }

  private _extractCitations(content: string): Array<{file: string, line?: number}> {
    const citations: Array<{file: string, line?: number}> = [];
    const citationRegex = /\[([^\]]+):(\d+)\]/g;
    let match;
    
    while ((match = citationRegex.exec(content)) !== null) {
      if (match[1] && match[2]) {
        citations.push({
          file: match[1],
          line: parseInt(match[2])
        });
      }
    }
    
    return citations;
  }

  private async _openFile(filePath: string, line?: number): Promise<void> {
    try {
      const uri = vscode.Uri.file(filePath);
      const document = await vscode.workspace.openTextDocument(uri);
      const editor = await vscode.window.showTextDocument(document);
      
      if (line !== undefined) {
        const position = new vscode.Position(Math.max(0, line - 1), 0);
        editor.selection = new vscode.Selection(position, position);
        editor.revealRange(new vscode.Range(position, position));
      }
      
      this.telemetryService.trackEvent('chat.file_opened', {
        file: path.basename(filePath),
        hasLine: line !== undefined
      });
    } catch (error) {
      vscode.window.showErrorMessage(`Failed to open file: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  private async _previewDiff(filePath: string): Promise<void> {
    try {
      // This would integrate with the diff viewer from task 14.4
      vscode.commands.executeCommand('forge.openDiffViewer', filePath);
      
      this.telemetryService.trackEvent('chat.diff_previewed', {
        file: path.basename(filePath)
      });
    } catch (error) {
      vscode.window.showErrorMessage(`Failed to preview diff: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  private _updateWebview(): void {
    if (this._view) {
      this._view.webview.postMessage({
        type: 'update',
        messages: this._messages,
        context: this._context,
        isLoading: this._isLoading,
        currentModel: this._currentModel,
        sessionId: this._sessionId
      });
    }
  }

  private _formatModelName(model: string): string {
    // Format model names for display
    const modelMap: Record<string, string> = {
      'claude-3-5-sonnet-20241022': 'Claude 3.5 Sonnet',
      'claude-3-haiku-20240307': 'Claude 3 Haiku',
      'gpt-4o': 'GPT-4o',
      'gpt-4o-mini': 'GPT-4o Mini',
      'gemini-1.5-pro': 'Gemini 1.5 Pro',
      'gemini-1.5-flash': 'Gemini 1.5 Flash'
    };
    
    return modelMap[model] || model;
  }

  private _generateId(): string {
    return Math.random().toString(36).substring(2, 11);
  }

  private _getHtmlForWebview(webview: vscode.Webview): string {
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'media', 'chat.js'));
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'media', 'chat.css'));
    const codiconsUri = webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'node_modules', '@vscode/codicons', 'dist', 'codicon.css'));

    const nonce = this._getNonce();

    return `<!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; font-src ${webview.cspSource};">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <link href="${codiconsUri}" rel="stylesheet">
        <link href="${styleUri}" rel="stylesheet">
        <title>Forge Chat</title>
      </head>
      <body>
        <div class="chat-container">
          <div class="chat-header">
            <div class="header-title">
              <span class="codicon codicon-comment-discussion"></span>
              Forge Chat
            </div>
            <div class="header-actions">
              <button id="clear-chat" class="icon-button" title="Clear Chat">
                <span class="codicon codicon-clear-all"></span>
              </button>
              <button id="toggle-context" class="icon-button" title="Toggle Context">
                <span class="codicon codicon-list-tree"></span>
              </button>
            </div>
          </div>
          
          <div class="context-panel" id="context-panel">
            <div class="context-header">
              <span class="codicon codicon-file-code"></span>
              Active Context
            </div>
            <div class="context-content">
              <div class="context-files" id="context-files">
                <div class="context-section-title">Files</div>
                <div class="context-items" id="context-files-list"></div>
              </div>
              <div class="context-symbols" id="context-symbols">
                <div class="context-section-title">Symbols</div>
                <div class="context-items" id="context-symbols-list"></div>
              </div>
            </div>
          </div>

          <div class="messages-container" id="messages-container">
            <div class="messages" id="messages"></div>
            <div class="loading-indicator" id="loading-indicator" style="display: none;">
              <div class="loading-dots">
                <span></span>
                <span></span>
                <span></span>
              </div>
              <span>Thinking...</span>
            </div>
          </div>

          <div class="input-container">
            <div class="input-wrapper">
              <textarea 
                id="message-input" 
                placeholder="Ask about your code, create a spec, or request changes..."
                rows="1"
              ></textarea>
              <button id="send-button" class="send-button" disabled>
                <span class="codicon codicon-send"></span>
              </button>
            </div>
            <div class="input-footer">
              <div class="model-info" id="model-info">
                <span class="codicon codicon-robot"></span>
                <span id="current-model">Claude 3.5 Sonnet</span>
              </div>
              <div class="shortcuts">
                <kbd>⌘</kbd><kbd>Enter</kbd> to send
              </div>
            </div>
          </div>
        </div>

        <script nonce="${nonce}" src="${scriptUri}"></script>
      </body>
      </html>`;
  }

  private _getNonce(): string {
    let text = '';
    const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    for (let i = 0; i < 32; i++) {
      text += possible.charAt(Math.floor(Math.random() * possible.length));
    }
    return text;
  }

  // Public methods for external access
  public addContextFile(file: ContextFile): void {
    const existingIndex = this._context.files.findIndex(f => f.path === file.path);
    if (existingIndex >= 0) {
      this._context.files[existingIndex] = file;
    } else {
      this._context.files.push(file);
    }
    this._updateWebview();
  }

  public removeContextFile(filePath: string): void {
    this._context.files = this._context.files.filter(f => f.path !== filePath);
    this._updateWebview();
  }

  public addContextSymbol(symbol: ContextSymbol): void {
    const existingIndex = this._context.symbols.findIndex(s => 
      s.name === symbol.name && s.file === symbol.file && s.line === symbol.line
    );
    if (existingIndex >= 0) {
      this._context.symbols[existingIndex] = symbol;
    } else {
      this._context.symbols.push(symbol);
    }
    this._updateWebview();
  }

  public clearContext(): void {
    this._context = { files: [], symbols: [] };
    this._updateWebview();
  }

  public sendMessage(message: string): void {
    this._handleUserMessage(message);
  }

  private _initializeWebSocket(): void {
    try {
      const wsUrl = this.orchestratorClient.getWebSocketUrl();
      this._websocket = new WebSocket(wsUrl);

      this._websocket.onopen = () => {
        console.log('WebSocket connected');
        this._reconnectAttempts = 0;
        
        // Send session info if available
        if (this._sessionId) {
          this._websocket?.send(JSON.stringify({
            type: 'join_session',
            sessionId: this._sessionId
          }));
        }
      };

      this._websocket.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          this._handleWebSocketMessage(data);
        } catch (error) {
          console.error('Error parsing WebSocket message:', error);
        }
      };

      this._websocket.onclose = () => {
        console.log('WebSocket disconnected');
        this._scheduleReconnect();
      };

      this._websocket.onerror = (error) => {
        console.error('WebSocket error:', error);
      };

    } catch (error) {
      console.error('Failed to initialize WebSocket:', error);
    }
  }

  private _handleWebSocketMessage(data: any): void {
    switch (data.type) {
      case 'context_update':
        if (data.context) {
          this._updateContext(data.context);
        }
        break;
      case 'model_switch':
        if (data.model) {
          this._currentModel = this._formatModelName(data.model);
          this._updateWebview();
        }
        break;
      case 'session_update':
        if (data.sessionId) {
          this._sessionId = data.sessionId;
        }
        break;
    }
  }

  private _scheduleReconnect(): void {
    if (this._reconnectAttempts < this._maxReconnectAttempts) {
      this._reconnectAttempts++;
      const delay = Math.min(1000 * Math.pow(2, this._reconnectAttempts), 30000);
      
      setTimeout(() => {
        console.log(`Attempting WebSocket reconnection (${this._reconnectAttempts}/${this._maxReconnectAttempts})`);
        this._initializeWebSocket();
      }, delay);
    }
  }

  public dispose(): void {
    if (this._websocket) {
      this._websocket.close();
      this._websocket = undefined;
    }
  }
}
