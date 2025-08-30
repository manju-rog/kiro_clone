// AST-aware code analysis for intelligent patch generation
import { ASTNode, CodeModification, ChangeImpact, SyntaxValidation } from './types';

export class ASTAnalyzer {
  /**
   * Analyze code structure to generate minimal, AST-aware modifications
   */
  static analyzeModifications(
    filePath: string,
    originalContent: string,
    targetContent: string,
    language: string
  ): CodeModification[] {
    const modifications: CodeModification[] = [];
    
    try {
      const originalAST = this.parseAST(originalContent, language);
      const targetAST = this.parseAST(targetContent, language);
      
      const changes = this.compareASTs(originalAST, targetAST);
      
      for (const change of changes) {
        modifications.push({
          type: change.type,
          startLine: this.getLineNumber(originalContent, change.start),
          endLine: this.getLineNumber(originalContent, change.end),
          newContent: change.newContent,
          reason: change.reason
        });
      }
    } catch (error) {
      // Fallback to line-based analysis if AST parsing fails
      return this.fallbackLineAnalysis(originalContent, targetContent);
    }
    
    return modifications;
  }

  /**
   * Validate syntax correctness of modified code
   */
  static validateSyntax(content: string, language: string): SyntaxValidation {
    try {
      const ast = this.parseAST(content, language);
      return {
        isValid: true,
        errors: [],
        warnings: this.analyzeWarnings(ast, content)
      };
    } catch (error) {
      return {
        isValid: false,
        errors: [{
          line: this.extractErrorLine(error as Error),
          column: this.extractErrorColumn(error as Error),
          message: (error as Error).message,
          severity: 'error' as const
        }],
        warnings: []
      };
    }
  }

  /**
   * Analyze the impact of changes on the codebase
   */
  static analyzeChangeImpact(
    modifications: CodeModification[],
    filePath: string,
    originalContent: string,
    language: string
  ): ChangeImpact {
    const impact: ChangeImpact = {
      affectedFiles: [filePath],
      affectedSymbols: [],
      breakingChanges: [],
      testFiles: [],
      dependentFiles: []
    };

    try {
      const ast = this.parseAST(originalContent, language);
      
      for (const mod of modifications) {
        const affectedNodes = this.findAffectedNodes(ast, mod.startLine, mod.endLine);
        
        for (const node of affectedNodes) {
          // Analyze symbol changes
          if (this.isSymbolDefinition(node)) {
            impact.affectedSymbols.push(this.extractSymbolName(node));
            
            // Check if it's a breaking change
            if (this.isBreakingChange(node, mod)) {
              impact.breakingChanges.push(
                `Modified ${node.type} '${this.extractSymbolName(node)}' may break existing usage`
              );
            }
          }
          
          // Check for test-related changes
          if (this.isTestRelated(node, filePath)) {
            const testFile = this.findCorrespondingTestFile(filePath);
            if (testFile && !impact.testFiles.includes(testFile)) {
              impact.testFiles.push(testFile);
            }
          }
        }
      }
    } catch (error) {
      // Fallback analysis based on file patterns
      impact.testFiles = this.findTestFilesByPattern(filePath);
    }

    return impact;
  }

  /**
   * Parse code into AST (simplified implementation)
   */
  private static parseAST(content: string, language: string): ASTNode {
    // This is a simplified AST parser
    // In a real implementation, you'd use tree-sitter or language-specific parsers
    
    const lines = content.split('\n');
    const root: ASTNode = {
      type: 'program',
      start: 0,
      end: content.length,
      children: [],
      text: content
    };

    // Simple pattern-based parsing for demonstration
    switch (language) {
      case 'typescript':
      case 'javascript':
        return this.parseJavaScriptAST(content, lines);
      case 'python':
        return this.parsePythonAST(content, lines);
      default:
        return root;
    }
  }

  private static parseJavaScriptAST(content: string, lines: string[]): ASTNode {
    const root: ASTNode = {
      type: 'program',
      start: 0,
      end: content.length,
      children: [],
      text: content
    };

    let currentPos = 0;
    
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      const lineStart = currentPos;
      const lineEnd = currentPos + lines[i].length;
      
      // Function declarations
      if (line.match(/^(export\s+)?(async\s+)?function\s+\w+/)) {
        root.children.push({
          type: 'function_declaration',
          start: lineStart,
          end: lineEnd,
          children: [],
          text: lines[i]
        });
      }
      
      // Class declarations
      else if (line.match(/^(export\s+)?class\s+\w+/)) {
        root.children.push({
          type: 'class_declaration',
          start: lineStart,
          end: lineEnd,
          children: [],
          text: lines[i]
        });
      }
      
      // Interface declarations
      else if (line.match(/^(export\s+)?interface\s+\w+/)) {
        root.children.push({
          type: 'interface_declaration',
          start: lineStart,
          end: lineEnd,
          children: [],
          text: lines[i]
        });
      }
      
      currentPos = lineEnd + 1; // +1 for newline
    }

    return root;
  }

  private static parsePythonAST(content: string, lines: string[]): ASTNode {
    const root: ASTNode = {
      type: 'module',
      start: 0,
      end: content.length,
      children: [],
      text: content
    };

    let currentPos = 0;
    
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();
      const lineStart = currentPos;
      const lineEnd = currentPos + line.length;
      
      // Function definitions
      if (trimmed.match(/^def\s+\w+/)) {
        root.children.push({
          type: 'function_def',
          start: lineStart,
          end: lineEnd,
          children: [],
          text: line
        });
      }
      
      // Class definitions
      else if (trimmed.match(/^class\s+\w+/)) {
        root.children.push({
          type: 'class_def',
          start: lineStart,
          end: lineEnd,
          children: [],
          text: line
        });
      }
      
      currentPos = lineEnd + 1;
    }

    return root;
  }

  private static compareASTs(original: ASTNode, target: ASTNode): Array<{
    type: 'insert' | 'delete' | 'replace';
    start: number;
    end: number;
    newContent?: string;
    reason: string;
  }> {
    const changes: Array<{
      type: 'insert' | 'delete' | 'replace';
      start: number;
      end: number;
      newContent?: string;
      reason: string;
    }> = [];

    // Simple comparison - in practice, you'd use a more sophisticated algorithm
    if (original.text !== target.text) {
      changes.push({
        type: 'replace',
        start: original.start,
        end: original.end,
        newContent: target.text,
        reason: 'Content modified'
      });
    }

    return changes;
  }

  private static getLineNumber(content: string, position: number): number {
    const beforePosition = content.substring(0, position);
    return beforePosition.split('\n').length;
  }

  private static fallbackLineAnalysis(original: string, target: string): CodeModification[] {
    const originalLines = original.split('\n');
    const targetLines = target.split('\n');
    const modifications: CodeModification[] = [];

    const maxLines = Math.max(originalLines.length, targetLines.length);
    
    for (let i = 0; i < maxLines; i++) {
      const originalLine = originalLines[i] || '';
      const targetLine = targetLines[i] || '';
      
      if (originalLine !== targetLine) {
        if (i >= originalLines.length) {
          // Line added
          modifications.push({
            type: 'insert',
            startLine: i + 1,
            endLine: i + 1,
            newContent: targetLine,
            reason: 'Line added'
          });
        } else if (i >= targetLines.length) {
          // Line deleted
          modifications.push({
            type: 'delete',
            startLine: i + 1,
            endLine: i + 1,
            reason: 'Line deleted'
          });
        } else {
          // Line modified
          modifications.push({
            type: 'replace',
            startLine: i + 1,
            endLine: i + 1,
            newContent: targetLine,
            reason: 'Line modified'
          });
        }
      }
    }

    return modifications;
  }

  private static findAffectedNodes(ast: ASTNode, startLine: number, endLine: number): ASTNode[] {
    const affected: ASTNode[] = [];
    
    const traverse = (node: ASTNode) => {
      const nodeStartLine = this.getLineNumber(ast.text, node.start);
      const nodeEndLine = this.getLineNumber(ast.text, node.end);
      
      // Check if node overlaps with modification range
      if (nodeStartLine <= endLine && nodeEndLine >= startLine) {
        affected.push(node);
      }
      
      for (const child of node.children) {
        traverse(child);
      }
    };
    
    traverse(ast);
    return affected;
  }

  private static isSymbolDefinition(node: ASTNode): boolean {
    return ['function_declaration', 'class_declaration', 'interface_declaration', 
            'function_def', 'class_def'].includes(node.type);
  }

  private static extractSymbolName(node: ASTNode): string {
    // Extract symbol name from AST node
    const match = node.text.match(/(?:function|class|interface|def)\s+(\w+)/);
    return match ? match[1] : 'unknown';
  }

  private static isBreakingChange(node: ASTNode, modification: CodeModification): boolean {
    // Determine if modification represents a breaking change
    return modification.type === 'delete' || 
           (modification.type === 'replace' && this.isPublicSymbol(node));
  }

  private static isPublicSymbol(node: ASTNode): boolean {
    // Check if symbol is public (exported, not private)
    return node.text.includes('export') || !node.text.includes('private');
  }

  private static isTestRelated(node: ASTNode, filePath: string): boolean {
    return filePath.includes('.test.') || 
           filePath.includes('.spec.') ||
           node.text.includes('test') ||
           node.text.includes('describe') ||
           node.text.includes('it(');
  }

  private static findCorrespondingTestFile(filePath: string): string | null {
    const baseName = filePath.replace(/\.(ts|js|py)$/, '');
    const possibleTestFiles = [
      `${baseName}.test.ts`,
      `${baseName}.test.js`,
      `${baseName}.spec.ts`,
      `${baseName}.spec.js`,
      `${baseName}_test.py`,
      `test_${baseName}.py`
    ];
    
    // In a real implementation, you'd check if these files exist
    return possibleTestFiles[0];
  }

  private static findTestFilesByPattern(filePath: string): string[] {
    // Simple pattern-based test file discovery
    const testFiles: string[] = [];
    const baseName = filePath.split('/').pop()?.replace(/\.(ts|js|py)$/, '');
    
    if (baseName) {
      testFiles.push(`${baseName}.test.ts`);
    }
    
    return testFiles;
  }

  private static analyzeWarnings(ast: ASTNode, content: string): Array<{
    line: number;
    column: number;
    message: string;
    suggestion?: string;
  }> {
    const warnings: Array<{
      line: number;
      column: number;
      message: string;
      suggestion?: string;
    }> = [];
    
    // Simple warning detection
    const lines = content.split('\n');
    
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      
      // Detect potential issues
      if (line.includes('console.log')) {
        warnings.push({
          line: i + 1,
          column: line.indexOf('console.log') + 1,
          message: 'Console.log statement found',
          suggestion: 'Consider using a proper logging library'
        });
      }
      
      if (line.includes('any')) {
        warnings.push({
          line: i + 1,
          column: line.indexOf('any') + 1,
          message: 'Usage of "any" type',
          suggestion: 'Consider using more specific types'
        });
      }
    }
    
    return warnings;
  }

  private static extractErrorLine(error: Error): number {
    // Extract line number from error message
    const match = error.message.match(/line (\d+)/i);
    return match ? parseInt(match[1]) : 1;
  }

  private static extractErrorColumn(error: Error): number {
    // Extract column number from error message
    const match = error.message.match(/column (\d+)/i);
    return match ? parseInt(match[1]) : 1;
  }
}