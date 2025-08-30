import * as vscode from 'vscode';
import * as path from 'path';
import { OrchestratorClient } from '../services/orchestrator-client';
import { TelemetryService } from '../services/telemetry-service';

export interface CodePatch {
  id: string;
  title: string;
  description: string;
  files: FilePatch[];
  summary: string;
  risks: string[];
  testResults?: TestResult[];
  createdAt: Date;
  status: 'pending' | 'approved' | 'rejected';
  branch?: string;
  pullRequestUrl?: string;
}

export interface FilePatch {
  path: string;
  changeType: 'create' | 'modify' | 'delete' | 'rename';
  diff: string;
  hunks: DiffHunk[];
  oldPath?: string; // For renames
  language?: string;
  linesAdded: number;
  linesRemoved: number;
}

export interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
  context?: string;
}

export interface DiffLine {
  type: 'context' | 'add' | 'remove';
  content: string;
  oldLineNumber?: number;
  newLineNumber?: number;
}

export interface TestResult {
  name: string;
  status: 'passed' | 'failed' | 'skipped';
  duration?: number;
  error?: string;
  output?: string;
}

export class DiffViewerProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'forge.diffViewer';

  private _view?: vscode.WebviewView;
  private _currentPatch?: CodePatch;
  private _disposables: vscode.Disposable[] = [];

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

    // Handle messages from the webview
    webviewView.webview.onDidReceiveMessage(
      async (data) => {
        switch (data.type) {
          case 'approvePatch':
            await this.approvePatch(data.patchId);
            break;
          case 'rejectPatch':
            await this.rejectPatch(data.patchId, data.reason);
            break;
          case 'openFile':
            await this.openFile(data.filePath, data.lineNumber);
            break;
          case 'showDiff':
            await this.showDiff(data.filePath, data.oldContent, data.newContent);
            break;
          case 'runTests':
            await this.runTests(data.patchId);
            break;
          case 'requestChanges':
            await this.requestChanges(data.patchId, data.feedback);
            break;
          case 'ready':
            await this.loadPendingPatches();
            break;
        }
      },
      null,
      this._disposables
    );
  }

  public async showPatch(patch: CodePatch): Promise<void> {
    this._currentPatch = patch;
    
    if (this._view) {
      this._view.webview.postMessage({
        type: 'showPatch',
        patch: patch
      });
      
      // Focus the diff viewer
      this._view.show?.(true);
    }

    this.telemetryService.trackEvent('diff.patch.viewed', {
      patchId: patch.id,
      filesCount: patch.files.length,
      linesAdded: patch.files.reduce((sum, f) => sum + f.linesAdded, 0),
      linesRemoved: patch.files.reduce((sum, f) => sum + f.linesRemoved, 0)
    });
  }

  public async loadPendingPatches(): Promise<void> {
    try {
      const patches = await this.orchestratorClient.getPendingPatches();
      
      if (this._view) {
        this._view.webview.postMessage({
          type: 'patchesList',
          patches: patches
        });
      }
    } catch (error) {
      console.error('Failed to load pending patches:', error);
      vscode.window.showErrorMessage('Failed to load pending patches');
    }
  }

  private async approvePatch(patchId: string): Promise<void> {
    try {
      const result = await this.orchestratorClient.approvePatch(patchId);
      
      if (result.success) {
        vscode.window.showInformationMessage('Patch approved and applied successfully');
        
        // Refresh the patches list
        await this.loadPendingPatches();
        
        // Show success in webview
        if (this._view) {
          this._view.webview.postMessage({
            type: 'patchApproved',
            patchId: patchId,
            pullRequestUrl: result.pullRequestUrl
          });
        }

        // Offer to open PR if URL is present
        if (result.pullRequestUrl) {
          const openPR = await vscode.window.showInformationMessage('Open pull request in browser?', 'Open PR');
          if (openPR === 'Open PR') {
            vscode.env.openExternal(vscode.Uri.parse(result.pullRequestUrl));
          }
        }
      } else {
        vscode.window.showErrorMessage(`Failed to approve patch: ${result.error}`);
      }

      this.telemetryService.trackEvent('diff.patch.approved', {
        patchId: patchId,
        success: result.success
      });
    } catch (error) {
      console.error('Error approving patch:', error);
      vscode.window.showErrorMessage('Error approving patch');
    }
  }

  private async rejectPatch(patchId: string, reason?: string): Promise<void> {
    try {
      const result = await this.orchestratorClient.rejectPatch(patchId, reason);
      
      if (result.success) {
        vscode.window.showInformationMessage('Patch rejected');
        
        // Refresh the patches list
        await this.loadPendingPatches();
        
        // Show rejection in webview
        if (this._view) {
          this._view.webview.postMessage({
            type: 'patchRejected',
            patchId: patchId
          });
        }
      } else {
        vscode.window.showErrorMessage(`Failed to reject patch: ${result.error}`);
      }

      this.telemetryService.trackEvent('diff.patch.rejected', {
        patchId: patchId,
        hasReason: !!reason,
        success: result.success
      });
    } catch (error) {
      console.error('Error rejecting patch:', error);
      vscode.window.showErrorMessage('Error rejecting patch');
    }
  }

  private async openFile(filePath: string, lineNumber?: number): Promise<void> {
    try {
      const uri = vscode.Uri.file(filePath);
      const document = await vscode.workspace.openTextDocument(uri);
      const editor = await vscode.window.showTextDocument(document);
      
      if (lineNumber && lineNumber > 0) {
        const position = new vscode.Position(lineNumber - 1, 0);
        editor.selection = new vscode.Selection(position, position);
        editor.revealRange(new vscode.Range(position, position));
      }

      this.telemetryService.trackEvent('diff.file.opened', {
        filePath: path.basename(filePath),
        hasLineNumber: !!lineNumber
      });
    } catch (error) {
      console.error('Error opening file:', error);
      vscode.window.showErrorMessage(`Failed to open file: ${filePath}`);
    }
  }

  private async showDiff(filePath: string, oldContent: string, newContent: string): Promise<void> {
    try {
      // Create temporary files for diff comparison
      const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
      if (!workspaceFolder) {
        vscode.window.showErrorMessage('No workspace folder found');
        return;
      }

      const tempDir = path.join(workspaceFolder.uri.fsPath, '.forge', 'temp');
      const oldFile = path.join(tempDir, `${path.basename(filePath)}.old`);
      const newFile = path.join(tempDir, `${path.basename(filePath)}.new`);

      // Write temporary files
      await vscode.workspace.fs.writeFile(vscode.Uri.file(oldFile), Buffer.from(oldContent));
      await vscode.workspace.fs.writeFile(vscode.Uri.file(newFile), Buffer.from(newContent));

      // Open diff view
      await vscode.commands.executeCommand(
        'vscode.diff',
        vscode.Uri.file(oldFile),
        vscode.Uri.file(newFile),
        `${path.basename(filePath)} (Changes)`
      );

      this.telemetryService.trackEvent('diff.comparison.opened', {
        filePath: path.basename(filePath)
      });
    } catch (error) {
      console.error('Error showing diff:', error);
      vscode.window.showErrorMessage('Failed to show diff comparison');
    }
  }

  private async runTests(patchId: string): Promise<void> {
    try {
      if (this._view) {
        this._view.webview.postMessage({
          type: 'testsRunning',
          patchId: patchId
        });
      }

      const result = await this.orchestratorClient.runPatchTests(patchId);
      
      if (this._view) {
        this._view.webview.postMessage({
          type: 'testsCompleted',
          patchId: patchId,
          results: result.testResults,
          success: result.success
        });
      }

      if (result.success) {
        vscode.window.showInformationMessage('Tests completed successfully');
      } else {
        vscode.window.showWarningMessage('Some tests failed');
      }

      this.telemetryService.trackEvent('diff.tests.run', {
        patchId: patchId,
        success: result.success,
        testsCount: result.testResults?.length || 0
      });
    } catch (error) {
      console.error('Error running tests:', error);
      vscode.window.showErrorMessage('Failed to run tests');
      
      if (this._view) {
        this._view.webview.postMessage({
          type: 'testsError',
          patchId: patchId,
          error: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    }
  }

  private async requestChanges(patchId: string, feedback: string): Promise<void> {
    try {
      const result = await this.orchestratorClient.requestPatchChanges(patchId, feedback);
      
      if (result.success) {
        vscode.window.showInformationMessage('Change request sent');
        
        if (this._view) {
          this._view.webview.postMessage({
            type: 'changesRequested',
            patchId: patchId
          });
        }
      } else {
        vscode.window.showErrorMessage(`Failed to request changes: ${result.error}`);
      }

      this.telemetryService.trackEvent('diff.changes.requested', {
        patchId: patchId,
        feedbackLength: feedback.length,
        success: result.success
      });
    } catch (error) {
      console.error('Error requesting changes:', error);
      vscode.window.showErrorMessage('Failed to request changes');
    }
  }

  private _getHtmlForWebview(webview: vscode.Webview): string {
    // Get the local path to main script run in the webview, then convert it to a uri we can use in the webview.
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'media', 'diff-viewer.js'));
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'media', 'diff-viewer.css'));

    // Use a nonce to only allow a specific script to be run.
    const nonce = getNonce();

    return `<!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <link href="${styleUri}" rel="stylesheet">
        <title>Diff Viewer</title>
      </head>
      <body>
        <div id="app">
          <div class="diff-viewer-container">
            <div class="header">
              <h2>Code Review</h2>
              <div class="actions">
                <button id="refreshBtn" class="btn btn-secondary">
                  <span class="codicon codicon-refresh"></span>
                  Refresh
                </button>
              </div>
            </div>
            
            <div class="content">
              <div id="patchesList" class="patches-list">
                <div class="loading">Loading patches...</div>
              </div>
              
              <div id="patchDetails" class="patch-details" style="display: none;">
                <div class="patch-header">
                  <h3 id="patchTitle"></h3>
                  <div class="patch-meta">
                    <span id="patchDate"></span>
                    <span id="patchStatus" class="status-badge"></span>
                  </div>
                </div>
                
                <div class="patch-description">
                  <p id="patchDescription"></p>
                </div>
                
                <div class="patch-summary">
                  <h4>Summary</h4>
                  <div id="patchSummary"></div>
                </div>
                
                <div class="patch-risks" id="patchRisks" style="display: none;">
                  <h4>Risks</h4>
                  <ul id="risksList"></ul>
                </div>
                
                <div class="patch-files">
                  <h4>Files Changed</h4>
                  <div id="filesList"></div>
                </div>
                
                <div class="patch-tests" id="patchTests" style="display: none;">
                  <h4>Test Results</h4>
                  <div id="testResults"></div>
                  <button id="runTestsBtn" class="btn btn-secondary">
                    <span class="codicon codicon-play"></span>
                    Run Tests
                  </button>
                </div>
                
                <div class="patch-actions">
                  <button id="approveBtn" class="btn btn-success">
                    <span class="codicon codicon-check"></span>
                    Approve & Apply
                  </button>
                  <button id="rejectBtn" class="btn btn-danger">
                    <span class="codicon codicon-close"></span>
                    Reject
                  </button>
                  <button id="requestChangesBtn" class="btn btn-warning">
                    <span class="codicon codicon-request-changes"></span>
                    Request Changes
                  </button>
                </div>
                
                <div id="feedbackModal" class="modal" style="display: none;">
                  <div class="modal-content">
                    <h4>Request Changes</h4>
                    <textarea id="feedbackText" placeholder="Describe what changes are needed..."></textarea>
                    <div class="modal-actions">
                      <button id="submitFeedbackBtn" class="btn btn-primary">Submit</button>
                      <button id="cancelFeedbackBtn" class="btn btn-secondary">Cancel</button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
        
        <script nonce="${nonce}" src="${scriptUri}"></script>
      </body>
      </html>`;
  }

  dispose(): void {
    for (const disposable of this._disposables) {
      disposable.dispose();
    }
    this._disposables = [];
  }
}

function getNonce(): string {
  let text = '';
  const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < 32; i++) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
}
