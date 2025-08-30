import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs/promises';
import { OrchestratorClient } from '../services/orchestrator-client';
import { TelemetryService } from '../services/telemetry-service';

export interface SpecDocument {
  name: string;
  path: string;
  type: 'requirements' | 'design' | 'tasks';
  status: 'draft' | 'approved' | 'needs_review';
  lastModified: Date;
}

export interface SpecInfo {
  name: string;
  path: string;
  description?: string;
  status: 'draft' | 'in_progress' | 'completed';
  documents: SpecDocument[];
  createdAt: Date;
  lastModified: Date;
}

export class SpecTreeProvider implements vscode.TreeDataProvider<SpecTreeItem> {
  private _onDidChangeTreeData: vscode.EventEmitter<SpecTreeItem | undefined | null | void> = 
    new vscode.EventEmitter<SpecTreeItem | undefined | null | void>();
  readonly onDidChangeTreeData: vscode.Event<SpecTreeItem | undefined | null | void> = 
    this._onDidChangeTreeData.event;

  private specs: Map<string, SpecInfo> = new Map();
  private fileWatcher?: vscode.FileSystemWatcher;

  constructor(
    private orchestratorClient: OrchestratorClient,
    private telemetryService: TelemetryService
  ) {
    this.setupFileWatcher();
  }

  private setupFileWatcher(): void {
    // Watch for changes in spec files
    this.fileWatcher = vscode.workspace.createFileSystemWatcher('**/.kiro/specs/**/*.md');
    
    this.fileWatcher.onDidCreate(() => this.refresh());
    this.fileWatcher.onDidChange(() => this.refresh());
    this.fileWatcher.onDidDelete(() => this.refresh());
  }

  refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(element: SpecTreeItem): vscode.TreeItem {
    return element;
  }

  async getChildren(element?: SpecTreeItem): Promise<SpecTreeItem[]> {
    if (!vscode.workspace.workspaceFolders) {
      return [];
    }

    if (!element) {
      // Root level - return specs
      return this.getSpecs();
    } else if (element.contextValue === 'spec') {
      // Spec level - return spec documents
      return this.getSpecDocuments(element);
    }

    return [];
  }

  private async getSpecs(): Promise<SpecTreeItem[]> {
    try {
      await this.loadSpecs();
      const specItems: SpecTreeItem[] = [];

      for (const [specName, specInfo] of Array.from(this.specs.entries())) {
        const item = new SpecTreeItem(
          specName,
          vscode.TreeItemCollapsibleState.Expanded,
          'spec',
          specInfo
        );
        
        // Set icon based on spec status
        switch (specInfo.status) {
          case 'completed':
            item.iconPath = new vscode.ThemeIcon('check', new vscode.ThemeColor('charts.green'));
            break;
          case 'in_progress':
            item.iconPath = new vscode.ThemeIcon('sync', new vscode.ThemeColor('charts.yellow'));
            break;
          default:
            item.iconPath = new vscode.ThemeIcon('folder', new vscode.ThemeColor('charts.blue'));
        }

        item.description = this.getSpecStatusDescription(specInfo);
        item.tooltip = this.createSpecTooltip(specInfo);
        
        specItems.push(item);
      }

      return specItems.sort((a, b) => a.label!.toString().localeCompare(b.label!.toString()));
    } catch (error) {
      console.error('Error loading specs:', error);
      return [];
    }
  }

  private async getSpecDocuments(specItem: SpecTreeItem): Promise<SpecTreeItem[]> {
    const specInfo = specItem.specInfo;
    if (!specInfo) return [];

    const documents: SpecTreeItem[] = [];

    for (const doc of specInfo.documents) {
      const item = new SpecTreeItem(
        doc.name,
        vscode.TreeItemCollapsibleState.None,
        'spec-document',
        specInfo,
        doc
      );

      // Set icon and color based on document status
      switch (doc.status) {
        case 'approved':
          item.iconPath = new vscode.ThemeIcon('check', new vscode.ThemeColor('charts.green'));
          break;
        case 'needs_review':
          item.iconPath = new vscode.ThemeIcon('warning', new vscode.ThemeColor('charts.orange'));
          break;
        default:
          item.iconPath = new vscode.ThemeIcon('file-text', new vscode.ThemeColor('charts.blue'));
      }

      item.description = doc.status;
      item.tooltip = `${doc.name} - ${doc.status}\nLast modified: ${doc.lastModified.toLocaleString()}`;
      
      // Add command to open document
      item.command = {
        command: 'vscode.open',
        title: 'Open Document',
        arguments: [vscode.Uri.file(doc.path)]
      };

      documents.push(item);
    }

    return documents;
  }

  private async loadSpecs(): Promise<void> {
    const specDirs = await vscode.workspace.findFiles('**/.kiro/specs/*/requirements.md');
    this.specs.clear();

    for (const requirementsFile of specDirs) {
      const specDir = path.dirname(requirementsFile.fsPath);
      const specName = path.basename(specDir);
      
      try {
        const specInfo = await this.loadSpecInfo(specName, specDir);
        this.specs.set(specName, specInfo);
      } catch (error) {
        console.error(`Error loading spec ${specName}:`, error);
      }
    }
  }

  private async loadSpecInfo(specName: string, specDir: string): Promise<SpecInfo> {
    const documents: SpecDocument[] = [];
    
    // Load requirements document
    const requirementsPath = path.join(specDir, 'requirements.md');
    if (await this.fileExists(requirementsPath)) {
      const reqDoc = await this.loadDocumentInfo('Requirements', requirementsPath, 'requirements');
      documents.push(reqDoc);
    }

    // Load design document
    const designPath = path.join(specDir, 'design.md');
    if (await this.fileExists(designPath)) {
      const designDoc = await this.loadDocumentInfo('Design', designPath, 'design');
      documents.push(designDoc);
    }

    // Load tasks document
    const tasksPath = path.join(specDir, 'tasks.md');
    if (await this.fileExists(tasksPath)) {
      const tasksDoc = await this.loadDocumentInfo('Tasks', tasksPath, 'tasks');
      documents.push(tasksDoc);
    }

    // Determine overall spec status
    const status = this.determineSpecStatus(documents);
    
    // Get directory stats for timestamps
    const stats = await fs.stat(specDir);
    
    return {
      name: specName,
      path: specDir,
      status,
      documents,
      createdAt: stats.birthtime,
      lastModified: stats.mtime
    };
  }

  private async loadDocumentInfo(
    name: string, 
    filePath: string, 
    type: 'requirements' | 'design' | 'tasks'
  ): Promise<SpecDocument> {
    const stats = await fs.stat(filePath);
    
    // Determine document status based on content analysis
    const status = await this.analyzeDocumentStatus(filePath, type);
    
    return {
      name,
      path: filePath,
      type,
      status,
      lastModified: stats.mtime
    };
  }

  private async analyzeDocumentStatus(
    filePath: string, 
    type: 'requirements' | 'design' | 'tasks'
  ): Promise<'draft' | 'approved' | 'needs_review'> {
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      
      // Look for approval markers or completion indicators
      if (content.includes('<!-- APPROVED -->') || content.includes('Status: Approved')) {
        return 'approved';
      }
      
      if (type === 'tasks') {
        // For tasks, check completion status
        const taskLines = content.split('\n').filter(line => line.trim().startsWith('- ['));
        const completedTasks = taskLines.filter(line => line.includes('- [x]')).length;
        const totalTasks = taskLines.length;
        
        if (totalTasks > 0 && completedTasks === totalTasks) {
          return 'approved';
        } else if (completedTasks > 0) {
          return 'needs_review';
        }
      }
      
      // Check if document has substantial content
      const meaningfulLines = content.split('\n').filter(line => 
        line.trim().length > 0 && !line.trim().startsWith('#')
      ).length;
      
      return meaningfulLines > 5 ? 'needs_review' : 'draft';
    } catch (error) {
      console.error(`Error analyzing document ${filePath}:`, error);
      return 'draft';
    }
  }

  private determineSpecStatus(documents: SpecDocument[]): 'draft' | 'in_progress' | 'completed' {
    if (documents.length === 0) return 'draft';
    
    const approvedDocs = documents.filter(doc => doc.status === 'approved').length;
    const totalDocs = documents.length;
    
    if (approvedDocs === totalDocs && totalDocs >= 3) {
      return 'completed';
    } else if (approvedDocs > 0 || documents.some(doc => doc.status === 'needs_review')) {
      return 'in_progress';
    }
    
    return 'draft';
  }

  private getSpecStatusDescription(specInfo: SpecInfo): string {
    const approvedDocs = specInfo.documents.filter(doc => doc.status === 'approved').length;
    const totalDocs = specInfo.documents.length;
    
    return `${approvedDocs}/${totalDocs} approved`;
  }

  private createSpecTooltip(specInfo: SpecInfo): string {
    const lines = [
      `Spec: ${specInfo.name}`,
      `Status: ${specInfo.status}`,
      `Documents: ${specInfo.documents.length}`,
      `Created: ${specInfo.createdAt.toLocaleDateString()}`,
      `Modified: ${specInfo.lastModified.toLocaleDateString()}`
    ];
    
    if (specInfo.description) {
      lines.splice(2, 0, `Description: ${specInfo.description}`);
    }
    
    return lines.join('\n');
  }

  private async fileExists(filePath: string): Promise<boolean> {
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }

  dispose(): void {
    this.fileWatcher?.dispose();
  }
}

export class SpecTreeItem extends vscode.TreeItem {
  constructor(
    public override readonly label: string,
    public override readonly collapsibleState: vscode.TreeItemCollapsibleState,
    public override readonly contextValue: string,
    public readonly specInfo?: SpecInfo,
    public readonly document?: SpecDocument
  ) {
    super(label, collapsibleState);
    
    if (specInfo && !document) {
      this.resourceUri = vscode.Uri.file(specInfo.path);
    } else if (document) {
      this.resourceUri = vscode.Uri.file(document.path);
    }
  }
}