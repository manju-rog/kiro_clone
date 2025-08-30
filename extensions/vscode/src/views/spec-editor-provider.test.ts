import { describe, it, expect, beforeEach, vi, Mock } from 'vitest';
import * as vscode from 'vscode';
import * as fs from 'fs/promises';
import { SpecEditorProvider } from './spec-editor-provider';
import { OrchestratorClient } from '../services/orchestrator-client';
import { TelemetryService } from '../services/telemetry-service';

// Mock VS Code API
vi.mock('vscode', () => ({
  Uri: {
    file: vi.fn().mockImplementation((path) => ({ fsPath: path }))
  },
  workspace: {
    createFileSystemWatcher: vi.fn().mockReturnValue({
      onDidCreate: vi.fn(),
      onDidChange: vi.fn(),
      dispose: vi.fn()
    }),
    openTextDocument: vi.fn(),
    fs: {
      stat: vi.fn()
    }
  },
  window: {
    showWarningMessage: vi.fn(),
    showInformationMessage: vi.fn(),
    showErrorMessage: vi.fn(),
    showInputBox: vi.fn(),
    showTextDocument: vi.fn(),
    withProgress: vi.fn(),
    createOutputChannel: vi.fn().mockReturnValue({
      appendLine: vi.fn(),
      show: vi.fn(),
      dispose: vi.fn()
    })
  },
  commands: {
    registerCommand: vi.fn(),
    executeCommand: vi.fn()
  },
  ProgressLocation: {
    Notification: 15
  }
}));

// Mock fs/promises
vi.mock('fs/promises', () => ({
  readFile: vi.fn(),
  writeFile: vi.fn()
}));

describe('SpecEditorProvider', () => {
  let provider: SpecEditorProvider;
  let mockContext: vscode.ExtensionContext;
  let mockOrchestratorClient: OrchestratorClient;
  let mockTelemetryService: TelemetryService;

  beforeEach(() => {
    vi.clearAllMocks();
    
    mockContext = {} as vscode.ExtensionContext;
    mockOrchestratorClient = {
      generateSpecDocument: vi.fn()
    } as any;
    mockTelemetryService = {
      trackEvent: vi.fn()
    } as any;

    provider = new SpecEditorProvider(mockContext, mockOrchestratorClient, mockTelemetryService);
  });

  describe('approveDocument', () => {
    it('should approve document with valid content', async () => {
      const documentUri = vscode.Uri.file('/test/requirements.md');
      const content = '# Requirements\n\n## Introduction\nTest content\n\n## Requirements\nMore content';
      
      (fs.readFile as Mock).mockResolvedValue(content);
      (vscode.window.showInputBox as Mock).mockResolvedValue('Looks good');
      (vscode.window.showInformationMessage as Mock).mockResolvedValue(undefined);

      await provider.approveDocument(documentUri);

      expect(fs.writeFile).toHaveBeenCalledWith(
        '/test/requirements.md',
        expect.stringContaining('<!-- APPROVED'),
        'utf-8'
      );
      expect(vscode.window.showInformationMessage).toHaveBeenCalledWith(
        'Document requirements.md has been approved.'
      );
      expect(mockTelemetryService.trackEvent).toHaveBeenCalledWith(
        'spec.document.approved',
        expect.objectContaining({
          documentType: 'requirements'
        })
      );
    });

    it('should show warning for invalid document and allow approval anyway', async () => {
      const documentUri = vscode.Uri.file('/test/requirements.md');
      const content = 'Short content'; // Too short
      
      (fs.readFile as Mock).mockResolvedValue(content);
      (vscode.window.showWarningMessage as Mock).mockResolvedValue('Approve');
      (vscode.window.showInputBox as Mock).mockResolvedValue('Approved despite issues');

      await provider.approveDocument(documentUri);

      expect(vscode.window.showWarningMessage).toHaveBeenCalledWith(
        expect.stringContaining('Document has validation issues'),
        'Approve',
        'Cancel'
      );
      expect(fs.writeFile).toHaveBeenCalled();
    });

    it('should cancel approval if user chooses not to proceed', async () => {
      vi.clearAllMocks(); // Clear previous calls
      
      const documentUri = vscode.Uri.file('/test/requirements.md');
      const content = 'Short content';
      
      (fs.readFile as Mock).mockResolvedValue(content);
      (vscode.window.showWarningMessage as Mock).mockResolvedValue('Cancel');

      await provider.approveDocument(documentUri);

      expect(fs.writeFile).not.toHaveBeenCalled();
    });
  });

  describe('rejectDocument', () => {
    it('should reject document with reason', async () => {
      const documentUri = vscode.Uri.file('/test/design.md');
      const reason = 'Missing architecture diagrams';
      
      (vscode.window.showInputBox as Mock).mockResolvedValue(reason);
      (fs.readFile as Mock).mockResolvedValue('# Design\nContent');

      await provider.rejectDocument(documentUri);

      expect(fs.writeFile).toHaveBeenCalledWith(
        '/test/design.md',
        expect.stringContaining('<!-- REJECTED'),
        'utf-8'
      );
      expect(vscode.window.showWarningMessage).toHaveBeenCalledWith(
        'Document design.md has been rejected.'
      );
      expect(mockTelemetryService.trackEvent).toHaveBeenCalledWith(
        'spec.document.rejected',
        expect.objectContaining({
          reason: reason
        })
      );
    });

    it('should cancel rejection if no reason provided', async () => {
      const documentUri = vscode.Uri.file('/test/design.md');
      
      (vscode.window.showInputBox as Mock).mockResolvedValue('');

      await provider.rejectDocument(documentUri);

      // Should not write file for this specific call
      const writeFileCalls = (fs.writeFile as Mock).mock.calls;
      const designCalls = writeFileCalls.filter(call => call[0] === '/test/design.md');
      expect(designCalls).toHaveLength(0);
    });
  });

  describe('requestApproval', () => {
    it('should request approval and show approval dialog', async () => {
      const documentUri = vscode.Uri.file('/test/tasks.md');
      const content = '# Tasks\n\n- [ ] Task 1\n- [x] Task 2\n_Requirements: 1.1_';
      
      (fs.readFile as Mock).mockResolvedValue(content);
      (vscode.window.showInformationMessage as Mock).mockResolvedValue('Approve');
      (vscode.window.showInputBox as Mock).mockResolvedValue('Approved');

      const approveSpy = vi.spyOn(provider, 'approveDocument').mockResolvedValue();

      await provider.requestApproval(documentUri);

      expect(fs.writeFile).toHaveBeenCalledWith(
        '/test/tasks.md',
        expect.stringContaining('<!-- PENDING_APPROVAL'),
        'utf-8'
      );
      expect(vscode.window.showInformationMessage).toHaveBeenCalledWith(
        expect.stringContaining('ready for approval'),
        'Approve',
        'Reject',
        'Review Later'
      );
      expect(approveSpy).toHaveBeenCalledWith(documentUri);
    });

    it('should reject document if user chooses reject', async () => {
      const documentUri = vscode.Uri.file('/test/tasks.md');
      const content = '# Tasks\nContent';
      
      (fs.readFile as Mock).mockResolvedValue(content);
      (vscode.window.showInformationMessage as Mock).mockResolvedValue('Reject');
      (vscode.window.showInputBox as Mock).mockResolvedValue('Not ready');

      const rejectSpy = vi.spyOn(provider, 'rejectDocument').mockResolvedValue();

      await provider.requestApproval(documentUri);

      expect(rejectSpy).toHaveBeenCalledWith(documentUri);
    });
  });

  describe('generateDocument', () => {
    it('should generate document successfully', async () => {
      const specPath = '/test/spec';
      const docType = 'design';
      
      (mockOrchestratorClient.generateSpecDocument as Mock).mockResolvedValue({
        success: true
      });
      (vscode.window.withProgress as Mock).mockImplementation(async (options, callback) => {
        const progress = { report: vi.fn() };
        return callback(progress);
      });
      (vscode.workspace.openTextDocument as Mock).mockResolvedValue({});

      await provider.generateDocument(specPath, docType);

      expect(mockOrchestratorClient.generateSpecDocument).toHaveBeenCalledWith(
        specPath,
        docType
      );
      expect(vscode.window.showInformationMessage).toHaveBeenCalledWith(
        'design document generated successfully.'
      );
      expect(mockTelemetryService.trackEvent).toHaveBeenCalledWith(
        'spec.document.generated',
        expect.objectContaining({
          documentType: docType
        })
      );
    });

    it('should handle generation failure', async () => {
      const specPath = '/test/spec';
      const docType = 'requirements';
      
      (mockOrchestratorClient.generateSpecDocument as Mock).mockResolvedValue({
        success: false,
        error: 'Generation failed'
      });
      (vscode.window.withProgress as Mock).mockImplementation(async (options, callback) => {
        const progress = { report: vi.fn() };
        return callback(progress);
      });

      await provider.generateDocument(specPath, docType);

      expect(vscode.window.showErrorMessage).toHaveBeenCalledWith(
        expect.stringContaining('Failed to generate requirements document')
      );
    });
  });

  describe('validateDocument', () => {
    it('should validate requirements document', async () => {
      const documentUri = vscode.Uri.file('/test/requirements.md');
      const content = `
# Requirements Document

## Introduction
This is a test requirements document.

## Requirements

### Requirement 1
**User Story:** As a user, I want to test, so that I can verify.

#### Acceptance Criteria
1. WHEN user tests THEN system SHALL respond
      `;
      
      (fs.readFile as Mock).mockResolvedValue(content);

      await provider.validateDocument(documentUri);

      expect(vscode.window.showInformationMessage).toHaveBeenCalledWith(
        'Document requirements.md is valid.'
      );
    });

    it('should show validation issues', async () => {
      const documentUri = vscode.Uri.file('/test/requirements.md');
      const content = '# Short document'; // Missing required sections
      
      (fs.readFile as Mock).mockResolvedValue(content);

      await provider.validateDocument(documentUri);

      expect(vscode.window.showWarningMessage).toHaveBeenCalledWith(
        expect.stringContaining('Document has')
      );
    });

    it('should validate design document for required sections', async () => {
      const content = '# Design\nShort content without required sections';
      (fs.readFile as Mock).mockResolvedValue(content);

      const validation = await (provider as any).validateDocumentContent(
        vscode.Uri.file('/test/design.md')
      );

      expect(validation.isValid).toBe(false);
      expect(validation.issues).toContain('Missing Overview section');
      expect(validation.issues).toContain('Missing Architecture section');
      expect(validation.issues).toContain('No Mermaid diagrams found');
    });

    it('should validate tasks document for task items', async () => {
      const content = '# Tasks\nNo task items here';
      (fs.readFile as Mock).mockResolvedValue(content);

      const validation = await (provider as any).validateDocumentContent(
        vscode.Uri.file('/test/tasks.md')
      );

      expect(validation.isValid).toBe(false);
      expect(validation.issues).toContain('No task items found');
      expect(validation.issues).toContain('No requirements references found');
    });
  });

  describe('document change handling', () => {
    it('should reset approval status when approved document is modified', async () => {
      const documentUri = vscode.Uri.file('/test/requirements.md');
      
      // Set up approved workflow
      (provider as any).approvalWorkflows.set(documentUri.fsPath, {
        documentPath: documentUri.fsPath,
        documentType: 'requirements',
        status: 'approved',
        version: 1
      });

      (vscode.window.showWarningMessage as Mock).mockResolvedValue('Request Re-approval');
      const requestApprovalSpy = vi.spyOn(provider, 'requestApproval').mockResolvedValue();

      await (provider as any).handleDocumentChange(documentUri);

      const workflow = (provider as any).approvalWorkflows.get(documentUri.fsPath);
      expect(workflow.status).toBe('draft');
      expect(workflow.version).toBe(2);
      expect(requestApprovalSpy).toHaveBeenCalledWith(documentUri);
    });
  });

  describe('approval markers', () => {
    it('should add approval marker to document', async () => {
      const documentUri = vscode.Uri.file('/test/requirements.md');
      const content = '# Requirements\nExisting content';
      const workflow = {
        approver: 'test-user',
        approvalDate: new Date('2024-01-01T12:00:00Z')
      };

      (fs.readFile as Mock).mockResolvedValue(content);

      await (provider as any).addApprovalMarker(documentUri, workflow);

      expect(fs.writeFile).toHaveBeenCalledWith(
        '/test/requirements.md',
        expect.stringContaining('<!-- APPROVED by test-user on 2024-01-01T12:00:00.000Z -->'),
        'utf-8'
      );
    });

    it('should replace existing markers', async () => {
      const documentUri = vscode.Uri.file('/test/requirements.md');
      const content = '<!-- PENDING_APPROVAL -->\n# Requirements\nContent';
      const workflow = {
        approver: 'test-user',
        approvalDate: new Date('2024-01-01T12:00:00Z')
      };

      (fs.readFile as Mock).mockResolvedValue(content);

      await (provider as any).addApprovalMarker(documentUri, workflow);

      const writeCall = (fs.writeFile as Mock).mock.calls[0];
      expect(writeCall[1]).not.toContain('PENDING_APPROVAL');
      expect(writeCall[1]).toContain('APPROVED');
    });
  });

  describe('dispose', () => {
    it('should dispose all resources', () => {
      const mockDispose = vi.fn();
      (provider as any).disposables = [{ dispose: mockDispose }];
      (provider as any).documentWatchers = new Map([
        ['test', { dispose: mockDispose }]
      ]);

      provider.dispose();

      expect(mockDispose).toHaveBeenCalledTimes(2);
    });
  });
});