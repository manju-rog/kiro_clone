import { Citation, ContextChunk } from './context-retrieval.js';
import { readFile } from 'fs/promises';
import { join, dirname, relative } from 'path';

export interface CitationAction {
  type: 'open_file' | 'preview_diff' | 'view_context' | 'show_symbol';
  filePath: string;
  lineRange?: {
    start: number;
    end: number;
  };
  content?: string;
  metadata?: Record<string, any>;
}

export interface FilePreview {
  filePath: string;
  content: string;
  language: string;
  lineCount: number;
  highlightedLines?: number[];
  contextLines?: {
    before: number;
    after: number;
  };
}

export interface DiffPreview {
  filePath: string;
  originalContent: string;
  modifiedContent: string;
  language: string;
  hunks: DiffHunk[];
}

export interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export interface DiffLine {
  type: 'context' | 'addition' | 'deletion';
  content: string;
  oldLineNumber?: number;
  newLineNumber?: number;
}

export class CitationManager {
  private rootPath: string;

  constructor(rootPath: string) {
    this.rootPath = rootPath;
  }

  async executeAction(action: CitationAction): Promise<FilePreview | DiffPreview | string> {
    switch (action.type) {
      case 'open_file':
        return this.openFile(action);
      case 'preview_diff':
        return this.previewDiff(action);
      case 'view_context':
        return this.viewContext(action);
      case 'show_symbol':
        return this.showSymbol(action);
      default:
        throw new Error(`Unknown citation action type: ${(action as any).type}`);
    }
  }

  private async openFile(action: CitationAction): Promise<FilePreview> {
    const fullPath = join(this.rootPath, action.filePath);
    
    try {
      const content = await readFile(fullPath, 'utf-8');
      const lines = content.split('\n');
      
      const preview: FilePreview = {
        filePath: action.filePath,
        content,
        language: this.detectLanguage(action.filePath),
        lineCount: lines.length,
      };

      // Add line highlighting if line range is specified
      if (action.lineRange) {
        preview.highlightedLines = [];
        for (let i = action.lineRange.start; i <= action.lineRange.end; i++) {
          if (i > 0 && i <= lines.length) {
            preview.highlightedLines.push(i);
          }
        }
      }

      return preview;
    } catch (error) {
      throw new Error(`Failed to open file ${action.filePath}: ${error}`);
    }
  }

  private async previewDiff(action: CitationAction): Promise<DiffPreview> {
    if (!action.metadata?.originalContent || !action.metadata?.modifiedContent) {
      throw new Error('Diff preview requires originalContent and modifiedContent in metadata');
    }

    const originalContent = action.metadata.originalContent as string;
    const modifiedContent = action.metadata.modifiedContent as string;
    
    const hunks = this.generateDiffHunks(originalContent, modifiedContent);

    return {
      filePath: action.filePath,
      originalContent,
      modifiedContent,
      language: this.detectLanguage(action.filePath),
      hunks,
    };
  }

  private async viewContext(action: CitationAction): Promise<FilePreview> {
    const fullPath = join(this.rootPath, action.filePath);
    
    try {
      const content = await readFile(fullPath, 'utf-8');
      const lines = content.split('\n');
      
      let contextContent = content;
      let highlightedLines: number[] = [];
      
      // If line range is specified, extract context around it
      if (action.lineRange) {
        const contextBefore = 5;
        const contextAfter = 5;
        
        const startLine = Math.max(1, action.lineRange.start - contextBefore);
        const endLine = Math.min(lines.length, action.lineRange.end + contextAfter);
        
        const contextLines = lines.slice(startLine - 1, endLine);
        contextContent = contextLines.join('\n');
        
        // Adjust highlighted lines for the context window
        for (let i = action.lineRange.start; i <= action.lineRange.end; i++) {
          if (i >= startLine && i <= endLine) {
            highlightedLines.push(i - startLine + 1);
          }
        }
      }

      return {
        filePath: action.filePath,
        content: contextContent,
        language: this.detectLanguage(action.filePath),
        lineCount: contextContent.split('\n').length,
        highlightedLines,
        contextLines: action.lineRange ? {
          before: 5,
          after: 5,
        } : undefined,
      };
    } catch (error) {
      throw new Error(`Failed to view context for ${action.filePath}: ${error}`);
    }
  }

  private async showSymbol(action: CitationAction): Promise<string> {
    const symbolName = action.metadata?.symbolName;
    if (!symbolName) {
      throw new Error('Symbol action requires symbolName in metadata');
    }

    // This would integrate with the symbol index to show symbol definition
    return `Symbol: ${symbolName} in ${action.filePath}`;
  }

  private detectLanguage(filePath: string): string {
    const ext = filePath.split('.').pop()?.toLowerCase();
    
    const languageMap: Record<string, string> = {
      'ts': 'typescript',
      'js': 'javascript',
      'tsx': 'typescript',
      'jsx': 'javascript',
      'py': 'python',
      'java': 'java',
      'go': 'go',
      'rs': 'rust',
      'cpp': 'cpp',
      'c': 'c',
      'h': 'c',
      'hpp': 'cpp',
      'cs': 'csharp',
      'php': 'php',
      'rb': 'ruby',
      'swift': 'swift',
      'kt': 'kotlin',
      'scala': 'scala',
      'md': 'markdown',
      'json': 'json',
      'yaml': 'yaml',
      'yml': 'yaml',
      'xml': 'xml',
      'html': 'html',
      'css': 'css',
      'scss': 'scss',
      'sass': 'sass',
      'sql': 'sql',
    };

    return languageMap[ext || ''] || 'text';
  }

  private generateDiffHunks(original: string, modified: string): DiffHunk[] {
    const originalLines = original.split('\n');
    const modifiedLines = modified.split('\n');
    
    // Simple diff algorithm - in practice you'd use a proper diff library
    const hunks: DiffHunk[] = [];
    let oldLineNum = 1;
    let newLineNum = 1;
    
    // This is a simplified implementation
    // A real implementation would use Myers' algorithm or similar
    const maxLines = Math.max(originalLines.length, modifiedLines.length);
    const lines: DiffLine[] = [];
    
    for (let i = 0; i < maxLines; i++) {
      const oldLine = originalLines[i];
      const newLine = modifiedLines[i];
      
      if (oldLine === newLine) {
        lines.push({
          type: 'context',
          content: oldLine || '',
          oldLineNumber: oldLineNum++,
          newLineNumber: newLineNum++,
        });
      } else if (oldLine && !newLine) {
        lines.push({
          type: 'deletion',
          content: oldLine,
          oldLineNumber: oldLineNum++,
        });
      } else if (!oldLine && newLine) {
        lines.push({
          type: 'addition',
          content: newLine,
          newLineNumber: newLineNum++,
        });
      } else if (oldLine && newLine) {
        lines.push({
          type: 'deletion',
          content: oldLine,
          oldLineNumber: oldLineNum++,
        });
        lines.push({
          type: 'addition',
          content: newLine,
          newLineNumber: newLineNum++,
        });
      }
    }
    
    // Group lines into hunks (simplified - real implementation would be more sophisticated)
    if (lines.length > 0) {
      hunks.push({
        oldStart: 1,
        oldLines: originalLines.length,
        newStart: 1,
        newLines: modifiedLines.length,
        lines,
      });
    }
    
    return hunks;
  }

  // Utility methods for citation generation
  generateCitationActions(chunks: ContextChunk[]): CitationAction[] {
    const actions: CitationAction[] = [];
    
    for (const chunk of chunks) {
      // Open file action
      actions.push({
        type: 'open_file',
        filePath: chunk.filePath,
        lineRange: {
          start: chunk.startLine,
          end: chunk.endLine,
        },
        metadata: {
          chunkId: chunk.id,
          chunkType: chunk.chunkType,
          symbols: chunk.symbols,
        },
      });

      // View context action
      actions.push({
        type: 'view_context',
        filePath: chunk.filePath,
        lineRange: {
          start: chunk.startLine,
          end: chunk.endLine,
        },
        content: chunk.content,
        metadata: {
          chunkId: chunk.id,
          relevanceScore: chunk.relevanceScore,
        },
      });

      // Symbol actions for each symbol in the chunk
      for (const symbol of chunk.symbols) {
        actions.push({
          type: 'show_symbol',
          filePath: chunk.filePath,
          metadata: {
            symbolName: symbol,
            chunkId: chunk.id,
          },
        });
      }
    }
    
    return actions;
  }

  formatCitationForDisplay(citation: Citation): string {
    const relativePath = relative(this.rootPath, citation.filePath);
    
    if (citation.lineRange.end === -1) {
      return `📄 ${relativePath}`;
    } else if (citation.lineRange.start === citation.lineRange.end) {
      return `📄 ${relativePath}:${citation.lineRange.start}`;
    } else {
      return `📄 ${relativePath}:${citation.lineRange.start}-${citation.lineRange.end}`;
    }
  }

  generateMarkdownCitation(citation: Citation): string {
    const relativePath = relative(this.rootPath, citation.filePath);
    const lineRef = citation.lineRange.end === -1 
      ? '' 
      : `#L${citation.lineRange.start}${citation.lineRange.start !== citation.lineRange.end ? `-L${citation.lineRange.end}` : ''}`;
    
    return `[${relativePath}${lineRef}](${relativePath}${lineRef})`;
  }
}