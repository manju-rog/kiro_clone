import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as vscode from 'vscode';
import { DiffViewerProvider, CodePatch, FilePatch } from './diff-viewer-provider';
import { OrchestratorClient } from '../services/orchestrator-client';
import { TelemetryService } from '../services/telemetry-service';

// Mock VS Code API
vi.mock('vscode', () => ({
  Uri: {
    joinPath: vi.fn(),
    file: vi.fn()
  },
  window: {
    showErrorMessage: vi.fn(),
    showInformationMessage: vi.fn(),
    showTextDocument: vi.fn(),
    showWarningMessage: vi.fn()
  },
  workspace: {
    workspaceFolders: [{ uri: { fsPath: '/test/workspace' } }],
    openTextDocument: vi.fn(),
    fs: {
      writeFile: vi.fn(),
      createDirectory: vi.fn()
    }
  },
  commands: {
    executeCommand: vi.fn()
  },
  Position: vi.fn(),
  Selection: vi.fn(),
  Range: vi.fn(),
  ViewColumn: {
    Active: 1
  }
}));

describe('DiffViewerProvider', () => {
  let provider: DiffViewerProvider;
  let mockOrchestratorClient: OrchestratorClient;
  let mockTelemetryService: TelemetryService;
  let mockExtensionUri: vscode.Uri;

  const mockPatch: CodePatch = {
    id: 'patch-1',
    title: 'Add user authentication',
    description: 'Implement JWT-based authentication system',
    summary: 'Added login/logout functionality with JWT tokens',
    risks: ['Breaking change to auth flow'],
    files: [
      {
        path: 'src/auth.ts',
        changeType: 'create',
        diff: '@@ -0,0 +1,10 @@\n+export class AuthService {\n+  login() {}\n+}',
        hunks: [],
        linesAdded: 10,
        linesRemoved: 0,
        language: 'typescript'
      }
    ],
    createdAt: new Date(),
    status: 'pending'
  };

  beforeEach(() => {
    mockOrchestratorClient = {
      getPendingPatches: vi.fn(),
      approvePatch: vi.fn(),
      rejectPatch: vi.fn(),
      runPatchTests: vi.fn(),
      requestPatchChanges: vi.fn()
    } as any;

    mockTelemetryService = {
      trackEvent: vi.fn()
    } as any;

    mockExtensionUri = { fsPath: '/extension/path' } as any;

    provider = new DiffViewerProvider(
      mockExtensionUri,
      mockOrchestratorClient,
      mockTelemetryService
    );
  });

  describe('showPatch', () => {
    it('should display patch details', async () => {
      const mockWebview = {
        postMessage: vi.fn()
      };

      const mockWebviewView = {
        webview: mockWebview,
        show: vi.fn()
      };

      // Simulate webview being resolved
      provider.resolveWebviewView(mockWebviewView as any, {} as any, {} as any);

      await provider.showPatch(mockPatch);

      expect(mockWebview.postMessage).toHaveBeenCalledWith({
        type: 'showPatch',
        patch: mockPatch
      });
      expect(mockWebviewView.show).toHaveBeenCalledWith(true);
      expect(mockTelemetryService.trackEvent).toHaveBeenCalledWith('diff.patch.viewed', {
        patchId: 'patch-1',
        filesCount: 1,
        linesAdded: 10,
        linesRemoved: 0
      });
    });
  });

  describe('loadPendingPatches', () => {
    it('should load and display pending patches', async () => {
      const mockPatches = [mockPatch];
      vi.mocked(mockOrchestratorClient.getPendingPatches).mockResolvedValue(mockPatches);

      const mockWebview = {
        postMessage: vi.fn()
      };

      const mockWebviewView = {
        webview: mockWebview
      };

      // Simulate webview being resolved
      provider.resolveWebviewView(mockWebviewView as any, {} as any, {} as any);

      await provider.loadPendingPatches();

      expect(mockOrchestratorClient.getPendingPatches).toHaveBeenCalled();
      expect(mockWebview.postMessage).toHaveBeenCalledWith({
        type: 'patchesList',
        patches: mockPatches
      });
    });

    it('should handle errors when loading patches', async () => {
      vi.mocked(mockOrchestratorClient.getPendingPatches).mockRejectedValue(new Error('Network error'));
      
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const showErrorSpy = vi.spyOn(vscode.window, 'showErrorMessage');

      await provider.loadPendingPatches();

      expect(consoleSpy).toHaveBeenCalledWith('Failed to load pending patches:', expect.any(Error));
      expect(showErrorSpy).toHaveBeenCalledWith('Failed to load pending patches');
    });
  });

  describe('patch approval', () => {
    it('should approve patch successfully', async () => {
      const mockResult = { success: true, pullRequestUrl: 'https://github.com/repo/pull/1' };
      vi.mocked(mockOrchestratorClient.approvePatch).mockResolvedValue(mockResult);

      const mockWebview = {
        postMessage: vi.fn()
      };

      const mockWebviewView = {
        webview: mockWebview
      };

      // Simulate webview being resolved
      provider.resolveWebviewView(mockWebviewView as any, {} as any, {} as any);

      // Simulate message from webview
      const messageHandler = vi.mocked(mockWebview.onDidReceiveMessage || (() => {}));
      await provider['approvePatch']('patch-1');

      expect(mockOrchestratorClient.approvePatch).toHaveBeenCalledWith('patch-1');
      expect(mockTelemetryService.trackEvent).toHaveBeenCalledWith('diff.patch.approved', {
        patchId: 'patch-1',
        success: true
      });
    });

    it('should handle patch approval failure', async () => {
      const mockResult = { success: false, error: 'Validation failed' };
      vi.mocked(mockOrchestratorClient.approvePatch).mockResolvedValue(mockResult);

      const showErrorSpy = vi.spyOn(vscode.window, 'showErrorMessage');

      await provider['approvePatch']('patch-1');

      expect(showErrorSpy).toHaveBeenCalledWith('Failed to approve patch: Validation failed');
    });
  });

  describe('patch rejection', () => {
    it('should reject patch with reason', async () => {
      const mockResult = { success: true };
      vi.mocked(mockOrchestratorClient.rejectPatch).mockResolvedValue(mockResult);

      await provider['rejectPatch']('patch-1', 'Code quality issues');

      expect(mockOrchestratorClient.rejectPatch).toHaveBeenCalledWith('patch-1', 'Code quality issues');
      expect(mockTelemetryService.trackEvent).toHaveBeenCalledWith('diff.patch.rejected', {
        patchId: 'patch-1',
        hasReason: true,
        success: true
      });
    });

    it('should reject patch without reason', async () => {
      const mockResult = { success: true };
      vi.mocked(mockOrchestratorClient.rejectPatch).mockResolvedValue(mockResult);

      await provider['rejectPatch']('patch-1');

      expect(mockOrchestratorClient.rejectPatch).toHaveBeenCalledWith('patch-1', undefined);
      expect(mockTelemetryService.trackEvent).toHaveBeenCalledWith('diff.patch.rejected', {
        patchId: 'patch-1',
        hasReason: false,
        success: true
      });
    });
  });

  describe('file operations', () => {
    it('should open file at specific line', async () => {
      const mockDocument = { uri: { fsPath: '/test/file.ts' } };
      const mockEditor = { selection: null, revealRange: vi.fn() };
      
      vi.mocked(vscode.workspace.openTextDocument).mockResolvedValue(mockDocument as any);
      vi.mocked(vscode.window.showTextDocument).mockResolvedValue(mockEditor as any);

      await provider['openFile']('/test/file.ts', 10);

      expect(vscode.workspace.openTextDocument).toHaveBeenCalledWith(expect.any(Object));
      expect(vscode.window.showTextDocument).toHaveBeenCalledWith(mockDocument);
      expect(mockTelemetryService.trackEvent).toHaveBeenCalledWith('diff.file.opened', {
        filePath: 'file.ts',
        hasLineNumber: true
      });
    });

    it('should handle file opening errors', async () => {
      vi.mocked(vscode.workspace.openTextDocument).mockRejectedValue(new Error('File not found'));
      
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const showErrorSpy = vi.spyOn(vscode.window, 'showErrorMessage');

      await provider['openFile']('/test/nonexistent.ts');

      expect(consoleSpy).toHaveBeenCalledWith('Error opening file:', expect.any(Error));
      expect(showErrorSpy).toHaveBeenCalledWith('Failed to open file: /test/nonexistent.ts');
    });
  });

  describe('test execution', () => {
    it('should run tests successfully', async () => {
      const mockTestResults = [
        { name: 'test1', status: 'passed', duration: 100 },
        { name: 'test2', status: 'failed', error: 'Assertion failed' }
      ];
      const mockResult = { success: true, testResults: mockTestResults };
      vi.mocked(mockOrchestratorClient.runPatchTests).mockResolvedValue(mockResult);

      const mockWebview = {
        postMessage: vi.fn()
      };

      const mockWebviewView = {
        webview: mockWebview
      };

      // Simulate webview being resolved
      provider.resolveWebviewView(mockWebviewView as any, {} as any, {} as any);

      await provider['runTests']('patch-1');

      expect(mockOrchestratorClient.runPatchTests).toHaveBeenCalledWith('patch-1');
      expect(mockWebview.postMessage).toHaveBeenCalledWith({
        type: 'testsRunning',
        patchId: 'patch-1'
      });
      expect(mockWebview.postMessage).toHaveBeenCalledWith({
        type: 'testsCompleted',
        patchId: 'patch-1',
        results: mockTestResults,
        success: true
      });
      expect(mockTelemetryService.trackEvent).toHaveBeenCalledWith('diff.tests.run', {
        patchId: 'patch-1',
        success: true,
        testsCount: 2
      });
    });

    it('should handle test execution errors', async () => {
      vi.mocked(mockOrchestratorClient.runPatchTests).mockRejectedValue(new Error('Test runner failed'));

      const mockWebview = {
        postMessage: vi.fn()
      };

      const mockWebviewView = {
        webview: mockWebview
      };

      // Simulate webview being resolved
      provider.resolveWebviewView(mockWebviewView as any, {} as any, {} as any);

      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const showErrorSpy = vi.spyOn(vscode.window, 'showErrorMessage');

      await provider['runTests']('patch-1');

      expect(consoleSpy).toHaveBeenCalledWith('Error running tests:', expect.any(Error));
      expect(showErrorSpy).toHaveBeenCalledWith('Failed to run tests');
      expect(mockWebview.postMessage).toHaveBeenCalledWith({
        type: 'testsError',
        patchId: 'patch-1',
        error: 'Test runner failed'
      });
    });
  });

  describe('change requests', () => {
    it('should request changes with feedback', async () => {
      const mockResult = { success: true };
      vi.mocked(mockOrchestratorClient.requestPatchChanges).mockResolvedValue(mockResult);

      await provider['requestChanges']('patch-1', 'Please add more tests');

      expect(mockOrchestratorClient.requestPatchChanges).toHaveBeenCalledWith('patch-1', 'Please add more tests');
      expect(mockTelemetryService.trackEvent).toHaveBeenCalledWith('diff.changes.requested', {
        patchId: 'patch-1',
        feedbackLength: 21,
        success: true
      });
    });
  });

  describe('diff comparison', () => {
    it('should show diff comparison', async () => {
      const oldContent = 'old code';
      const newContent = 'new code';

      await provider['showDiff']('/test/file.ts', oldContent, newContent);

      expect(vscode.workspace.fs.writeFile).toHaveBeenCalledTimes(2);
      expect(vscode.commands.executeCommand).toHaveBeenCalledWith(
        'vscode.diff',
        expect.any(Object),
        expect.any(Object),
        'file.ts (Changes)'
      );
      expect(mockTelemetryService.trackEvent).toHaveBeenCalledWith('diff.comparison.opened', {
        filePath: 'file.ts'
      });
    });

    it('should handle missing workspace folder', async () => {
      // Mock no workspace folders
      vi.mocked(vscode.workspace.workspaceFolders as any).mockReturnValue(undefined);

      const showErrorSpy = vi.spyOn(vscode.window, 'showErrorMessage');

      await provider['showDiff']('/test/file.ts', 'old', 'new');

      expect(showErrorSpy).toHaveBeenCalledWith('No workspace folder found');
    });
  });
});