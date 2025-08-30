import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs/promises';
import { OrchestratorClient } from '../services/orchestrator-client';
import { TelemetryService } from '../services/telemetry-service';

export interface ApprovalWorkflow {
  documentPath: string;
  documentType: 'requirements' | 'design' | 'tasks';
  status: 'draft' | 'pending_approval' | 'approved' | 'rejected';
  approver?: string;
  approvalDate?: Date;
  comments?: string;
  version: number;
}

export class SpecEditorProvider implements vscode.Disposable {
  private disposables: vscode.Disposable[] = [];
  private approvalWorkflows: Map<string, ApprovalWorkflow> = new Map();
  private documentWatchers: Map<string, vscode.FileSystemWatcher> = new Map();

  constructor(
    private context: vscode.ExtensionContext,
    private orchestratorClient: OrchestratorClient,
    private telemetryService: TelemetryService
  ) {
    this.registerCommands();
    this.setupDocumentWatchers();
  }

  private registerCommands(): void {
    // Register spec document editing commands
    this.disposables.push(
      vscode.commands.registerCommand('forge.spec.approveDocument', (documentUri: vscode.Uri) => 
        this.approveDocument(documentUri)
      )
    );

    this.disposables.push(
      vscode.commands.registerCommand('forge.spec.rejectDocument', (documentUri: vscode.Uri) => 
        this.rejectDocument(documentUri)
      )
    );

    this.disposables.push(
      vscode.commands.registerCommand('forge.spec.requestApproval', (documentUri: vscode.Uri) => 
        this.requestApproval(documentUri)
      )
    );

    this.disposables.push(
      vscode.commands.registerCommand('forge.spec.showApprovalStatus', (documentUri: vscode.Uri) => 
        this.showApprovalStatus(documentUri)
      )
    );

    this.disposables.push(
      vscode.commands.registerCommand('forge.spec.editDocument', (documentUri: vscode.Uri) => 
        this.editDocument(documentUri)
      )
    );

    this.disposables.push(
      vscode.commands.registerCommand('forge.spec.generateDocument', (specPath: string, docType: string) => 
        this.generateDocument(specPath, docType as 'requirements' | 'design' | 'tasks')
      )
    );

    this.disposables.push(
      vscode.commands.registerCommand('forge.spec.validateDocument', (documentUri: vscode.Uri) => 
        this.validateDocument(documentUri)
      )
    );
  }

  private setupDocumentWatchers(): void {
    // Watch for changes in spec documents
    const watcher = vscode.workspace.createFileSystemWatcher('**/.kiro/specs/**/*.md');
    
    watcher.onDidChange(async (uri) => {
      await this.handleDocumentChange(uri);
    });

    watcher.onDidCreate(async (uri) => {
      await this.handleDocumentCreate(uri);
    });

    this.disposables.push(watcher);
  }

  private async handleDocumentChange(uri: vscode.Uri): Promise<void> {
    const workflow = this.approvalWorkflows.get(uri.fsPath);
    if (workflow && workflow.status === 'approved') {
      // Document was modified after approval - reset status
      workflow.status = 'draft';
      workflow.version++;
      
      // Show notification
      const action = await vscode.window.showWarningMessage(
        `Document ${path.basename(uri.fsPath)} was modified after approval. Status reset to draft.`,
        'Request Re-approval',
        'Dismiss'
      );
      
      if (action === 'Request Re-approval') {
        await this.requestApproval(uri);
      }
    }
  }

  private async handleDocumentCreate(uri: vscode.Uri): Promise<void> {
    if (this.isSpecDocument(uri)) {
      // Initialize approval workflow for new spec document
      const docType = this.getDocumentType(uri);
      if (docType) {
        this.approvalWorkflows.set(uri.fsPath, {
          documentPath: uri.fsPath,
          documentType: docType,
          status: 'draft',
          version: 1
        });
      }
    }
  }

  private isSpecDocument(uri: vscode.Uri): boolean {
    return uri.fsPath.includes('/.kiro/specs/') && uri.fsPath.endsWith('.md');
  }

  private getDocumentType(uri: vscode.Uri): 'requirements' | 'design' | 'tasks' | null {
    const filename = path.basename(uri.fsPath);
    switch (filename) {
      case 'requirements.md': return 'requirements';
      case 'design.md': return 'design';
      case 'tasks.md': return 'tasks';
      default: return null;
    }
  }

  async approveDocument(documentUri: vscode.Uri): Promise<void> {
    try {
      const workflow = this.getOrCreateWorkflow(documentUri);
      
      // Validate document before approval
      const validation = await this.validateDocumentContent(documentUri);
      if (!validation.isValid) {
        const proceed = await vscode.window.showWarningMessage(
          `Document has validation issues: ${validation.issues.join(', ')}. Approve anyway?`,
          'Approve',
          'Cancel'
        );
        
        if (proceed !== 'Approve') {
          return;
        }
      }

      // Get approval comments
      const comments = await vscode.window.showInputBox({
        prompt: 'Optional approval comments',
        placeHolder: 'Enter any comments about this approval...'
      });

      // Update workflow
      workflow.status = 'approved';
      workflow.approver = 'current-user'; // TODO: Get actual user
      workflow.approvalDate = new Date();
      if (comments) {
        workflow.comments = comments;
      }

      // Add approval marker to document
      await this.addApprovalMarker(documentUri, workflow);

      // Show success message
      vscode.window.showInformationMessage(
        `Document ${path.basename(documentUri.fsPath)} has been approved.`
      );

      // Track telemetry
      this.telemetryService.trackEvent('spec.document.approved', {
        documentType: workflow.documentType,
        specName: this.getSpecName(documentUri),
        version: workflow.version
      });

    } catch (error) {
      vscode.window.showErrorMessage(`Failed to approve document: ${error}`);
    }
  }

  async rejectDocument(documentUri: vscode.Uri): Promise<void> {
    try {
      const workflow = this.getOrCreateWorkflow(documentUri);
      
      // Get rejection reason
      const reason = await vscode.window.showInputBox({
        prompt: 'Reason for rejection (required)',
        placeHolder: 'Enter the reason why this document is being rejected...',
        validateInput: (value) => value.trim() ? null : 'Rejection reason is required'
      });

      if (!reason) {
        return;
      }

      // Update workflow
      workflow.status = 'rejected';
      workflow.approver = 'current-user'; // TODO: Get actual user
      workflow.approvalDate = new Date();
      workflow.comments = reason;

      // Add rejection marker to document
      await this.addRejectionMarker(documentUri, workflow);

      // Show message
      vscode.window.showWarningMessage(
        `Document ${path.basename(documentUri.fsPath)} has been rejected.`
      );

      // Track telemetry
      this.telemetryService.trackEvent('spec.document.rejected', {
        documentType: workflow.documentType,
        specName: this.getSpecName(documentUri),
        reason: reason
      });

    } catch (error) {
      vscode.window.showErrorMessage(`Failed to reject document: ${error}`);
    }
  }

  async requestApproval(documentUri: vscode.Uri): Promise<void> {
    try {
      const workflow = this.getOrCreateWorkflow(documentUri);
      
      // Validate document before requesting approval
      const validation = await this.validateDocumentContent(documentUri);
      if (!validation.isValid) {
        const proceed = await vscode.window.showWarningMessage(
          `Document has validation issues: ${validation.issues.join(', ')}. Request approval anyway?`,
          'Request Approval',
          'Fix Issues First'
        );
        
        if (proceed !== 'Request Approval') {
          return;
        }
      }

      // Update workflow
      workflow.status = 'pending_approval';

      // Add pending approval marker to document
      await this.addPendingApprovalMarker(documentUri, workflow);

      // Show approval dialog
      const action = await vscode.window.showInformationMessage(
        `Document ${path.basename(documentUri.fsPath)} is ready for approval.`,
        'Approve',
        'Reject',
        'Review Later'
      );

      if (action === 'Approve') {
        await this.approveDocument(documentUri);
      } else if (action === 'Reject') {
        await this.rejectDocument(documentUri);
      }

      // Track telemetry
      this.telemetryService.trackEvent('spec.document.approval_requested', {
        documentType: workflow.documentType,
        specName: this.getSpecName(documentUri)
      });

    } catch (error) {
      vscode.window.showErrorMessage(`Failed to request approval: ${error}`);
    }
  }

  async showApprovalStatus(documentUri: vscode.Uri): Promise<void> {
    const workflow = this.approvalWorkflows.get(documentUri.fsPath);
    if (!workflow) {
      vscode.window.showInformationMessage('No approval workflow found for this document.');
      return;
    }

    const statusInfo = [
      `Document: ${path.basename(documentUri.fsPath)}`,
      `Type: ${workflow.documentType}`,
      `Status: ${workflow.status}`,
      `Version: ${workflow.version}`
    ];

    if (workflow.approver) {
      statusInfo.push(`Approver: ${workflow.approver}`);
    }

    if (workflow.approvalDate) {
      statusInfo.push(`Date: ${workflow.approvalDate.toLocaleString()}`);
    }

    if (workflow.comments) {
      statusInfo.push(`Comments: ${workflow.comments}`);
    }

    vscode.window.showInformationMessage(statusInfo.join('\n'));
  }

  async editDocument(documentUri: vscode.Uri): Promise<void> {
    try {
      // Open document in editor
      const document = await vscode.workspace.openTextDocument(documentUri);
      await vscode.window.showTextDocument(document);

      // Track telemetry
      this.telemetryService.trackEvent('spec.document.opened', {
        documentType: this.getDocumentType(documentUri),
        specName: this.getSpecName(documentUri)
      });

    } catch (error) {
      vscode.window.showErrorMessage(`Failed to open document: ${error}`);
    }
  }

  async generateDocument(specPath: string, docType: 'requirements' | 'design' | 'tasks'): Promise<void> {
    try {
      // Show progress
      await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        title: `Generating ${docType} document...`,
        cancellable: false
      }, async (progress) => {
        progress.report({ increment: 0 });

        // Call orchestrator to generate document
        const result = await this.orchestratorClient.generateSpecDocument(specPath, docType);
        
        progress.report({ increment: 50 });

        if (result.success) {
          // Open generated document
          const documentPath = path.join(specPath, `${docType}.md`);
          const documentUri = vscode.Uri.file(documentPath);
          await this.editDocument(documentUri);
          
          progress.report({ increment: 100 });
          
          vscode.window.showInformationMessage(
            `${docType} document generated successfully.`
          );
        } else {
          throw new Error(result.error || 'Unknown error');
        }
      });

      // Track telemetry
      this.telemetryService.trackEvent('spec.document.generated', {
        documentType: docType,
        specName: path.basename(specPath)
      });

    } catch (error) {
      vscode.window.showErrorMessage(`Failed to generate ${docType} document: ${error}`);
    }
  }

  async validateDocument(documentUri: vscode.Uri): Promise<void> {
    try {
      const validation = await this.validateDocumentContent(documentUri);
      
      if (validation.isValid) {
        vscode.window.showInformationMessage(
          `Document ${path.basename(documentUri.fsPath)} is valid.`
        );
      } else {
        const message = `Document has ${validation.issues.length} issue(s):\n${validation.issues.join('\n')}`;
        vscode.window.showWarningMessage(message);
      }

    } catch (error) {
      vscode.window.showErrorMessage(`Failed to validate document: ${error}`);
    }
  }

  private async validateDocumentContent(documentUri: vscode.Uri): Promise<{
    isValid: boolean;
    issues: string[];
  }> {
    const issues: string[] = [];
    
    try {
      const content = await fs.readFile(documentUri.fsPath, 'utf-8');
      const docType = this.getDocumentType(documentUri);
      
      if (!docType) {
        issues.push('Unknown document type');
        return { isValid: false, issues };
      }

      // Basic content validation
      if (content.trim().length < 100) {
        issues.push('Document is too short (less than 100 characters)');
      }

      // Type-specific validation
      switch (docType) {
        case 'requirements':
          await this.validateRequirementsDocument(content, issues);
          break;
        case 'design':
          await this.validateDesignDocument(content, issues);
          break;
        case 'tasks':
          await this.validateTasksDocument(content, issues);
          break;
      }

      return { isValid: issues.length === 0, issues };

    } catch (error) {
      issues.push(`Failed to read document: ${error}`);
      return { isValid: false, issues };
    }
  }

  private async validateRequirementsDocument(content: string, issues: string[]): Promise<void> {
    // Check for required sections
    if (!content.includes('## Introduction')) {
      issues.push('Missing Introduction section');
    }
    
    if (!content.includes('## Requirements')) {
      issues.push('Missing Requirements section');
    }

    // Check for user stories
    const userStoryPattern = /\*\*User Story:\*\*/g;
    const userStories = content.match(userStoryPattern);
    if (!userStories || userStories.length === 0) {
      issues.push('No user stories found');
    }

    // Check for acceptance criteria
    const acceptanceCriteriaPattern = /#### Acceptance Criteria/g;
    const acceptanceCriteria = content.match(acceptanceCriteriaPattern);
    if (!acceptanceCriteria || acceptanceCriteria.length === 0) {
      issues.push('No acceptance criteria found');
    }
  }

  private async validateDesignDocument(content: string, issues: string[]): Promise<void> {
    // Check for required sections
    const requiredSections = ['## Overview', '## Architecture', '## Components'];
    for (const section of requiredSections) {
      if (!content.includes(section)) {
        issues.push(`Missing ${section.replace('## ', '')} section`);
      }
    }

    // Check for diagrams
    if (!content.includes('```mermaid')) {
      issues.push('No Mermaid diagrams found');
    }
  }

  private async validateTasksDocument(content: string, issues: string[]): Promise<void> {
    // Check for task items
    const taskPattern = /- \[[ x-]\]/g;
    const tasks = content.match(taskPattern);
    if (!tasks || tasks.length === 0) {
      issues.push('No task items found');
    }

    // Check for requirements references
    const requirementsPattern = /_Requirements?:/g;
    const requirements = content.match(requirementsPattern);
    if (!requirements || requirements.length === 0) {
      issues.push('No requirements references found');
    }
  }

  private getOrCreateWorkflow(documentUri: vscode.Uri): ApprovalWorkflow {
    let workflow = this.approvalWorkflows.get(documentUri.fsPath);
    if (!workflow) {
      const docType = this.getDocumentType(documentUri);
      if (!docType) {
        throw new Error('Unknown document type');
      }

      workflow = {
        documentPath: documentUri.fsPath,
        documentType: docType,
        status: 'draft',
        version: 1
      };
      
      this.approvalWorkflows.set(documentUri.fsPath, workflow);
    }
    return workflow;
  }

  private async addApprovalMarker(documentUri: vscode.Uri, workflow: ApprovalWorkflow): Promise<void> {
    const content = await fs.readFile(documentUri.fsPath, 'utf-8');
    const marker = `<!-- APPROVED by ${workflow.approver} on ${workflow.approvalDate?.toISOString()} -->\n`;
    
    // Remove any existing markers
    const cleanContent = content.replace(/<!-- (APPROVED|REJECTED|PENDING_APPROVAL).*? -->\n?/g, '');
    
    // Add new marker at the top
    const newContent = marker + cleanContent;
    await fs.writeFile(documentUri.fsPath, newContent, 'utf-8');
  }

  private async addRejectionMarker(documentUri: vscode.Uri, workflow: ApprovalWorkflow): Promise<void> {
    const content = await fs.readFile(documentUri.fsPath, 'utf-8');
    const marker = `<!-- REJECTED by ${workflow.approver} on ${workflow.approvalDate?.toISOString()}: ${workflow.comments} -->\n`;
    
    // Remove any existing markers
    const cleanContent = content.replace(/<!-- (APPROVED|REJECTED|PENDING_APPROVAL).*? -->\n?/g, '');
    
    // Add new marker at the top
    const newContent = marker + cleanContent;
    await fs.writeFile(documentUri.fsPath, newContent, 'utf-8');
  }

  private async addPendingApprovalMarker(documentUri: vscode.Uri, workflow: ApprovalWorkflow): Promise<void> {
    const content = await fs.readFile(documentUri.fsPath, 'utf-8');
    const marker = `<!-- PENDING_APPROVAL requested on ${new Date().toISOString()} -->\n`;
    
    // Remove any existing markers
    const cleanContent = content.replace(/<!-- (APPROVED|REJECTED|PENDING_APPROVAL).*? -->\n?/g, '');
    
    // Add new marker at the top
    const newContent = marker + cleanContent;
    await fs.writeFile(documentUri.fsPath, newContent, 'utf-8');
  }

  private getSpecName(documentUri: vscode.Uri): string {
    const match = documentUri.fsPath.match(/\.kiro\/specs\/([^\/]+)/);
    return match?.[1] || 'unknown';
  }

  dispose(): void {
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
    this.disposables = [];

    Array.from(this.documentWatchers.values()).forEach(watcher => {
      watcher.dispose();
    });
    this.documentWatchers.clear();
  }
}

// Extend OrchestratorClient interface
declare module '../services/orchestrator-client' {
  interface OrchestratorClient {
    generateSpecDocument(specPath: string, docType: string): Promise<{ success: boolean; error?: string }>;
  }
}