// Core patch generation system with AST-aware minimal diffs
import { 
  CodePatch, 
  FilePatch, 
  Task, 
  ContextChunk, 
  ValidationResult,
  PatchMetadata,
  Result
} from '../types';
import { 
  PatchGenerationOptions, 
  CodeModification, 
  ChangeImpact 
} from './types';
import { DiffParser } from './diff-parser';
import { ASTAnalyzer } from './ast-analyzer';
import { RiskAssessor } from './risk-assessor';
import * as fs from 'fs/promises';
import * as path from 'path';

export class PatchGenerator {
  private options: PatchGenerationOptions;

  constructor(options: Partial<PatchGenerationOptions> = {}) {
    this.options = {
      preserveFormatting: true,
      minimalDiffs: true,
      contextLines: 3,
      validateSyntax: true,
      analyzeRisks: true,
      ...options
    };
  }

  /**
   * Generate a code patch from a task and context
   */
  async generatePatch(
    task: Task,
    context: ContextChunk[],
    workspaceRoot: string
  ): Promise<Result<CodePatch>> {
    try {
      // Analyze the task to determine what files need modification
      const targetFiles = await this.analyzeTaskRequirements(task, context, workspaceRoot);
      
      // Generate modifications for each file
      const filePatches: FilePatch[] = [];
      
      for (const fileInfo of targetFiles) {
        const filePatch = await this.generateFilePatch(
          fileInfo.path,
          fileInfo.originalContent,
          fileInfo.targetContent,
          workspaceRoot
        );
        
        if (filePatch) {
          filePatches.push(filePatch);
        }
      }

      // Create patch metadata
      const metadata: PatchMetadata = {
        id: this.generatePatchId(),
        taskId: task.id,
        author: 'forge-ai',
        createdAt: new Date(),
        branch: `forge/task-${task.id}`,
        commitMessage: this.generateCommitMessage(task),
        reviewStatus: 'pending'
      };

      // Create the patch
      const patch: CodePatch = {
        files: filePatches,
        summary: this.generatePatchSummary(task, filePatches),
        risks: [],
        testPlan: this.generateTestPlan(task, filePatches),
        metadata,
        validation: {
          isValid: true,
          errors: [],
          warnings: [],
          linting: [],
          typeChecking: [],
          tests: []
        }
      };

      // Assess risks if enabled
      if (this.options.analyzeRisks) {
        patch.risks = RiskAssessor.assessPatchRisks(patch);
      }

      // Validate patch if enabled
      if (this.options.validateSyntax) {
        const validationResult = await this.validatePatch(patch, workspaceRoot);
        patch.validation = validationResult.success ? validationResult.data : patch.validation;
      }

      return { success: true, data: patch };
    } catch (error) {
      return {
        success: false,
        error: error as Error
      };
    }
  }

  /**
   * Generate a file patch with minimal diffs
   */
  private async generateFilePatch(
    filePath: string,
    originalContent: string,
    targetContent: string,
    workspaceRoot: string
  ): Promise<FilePatch | null> {
    // Skip if no changes
    if (originalContent === targetContent) {
      return null;
    }

    const language = this.detectLanguage(filePath);
    
    // Generate AST-aware modifications if enabled
    let modifications: CodeModification[] = [];
    if (this.options.minimalDiffs) {
      modifications = ASTAnalyzer.analyzeModifications(
        filePath,
        originalContent,
        targetContent,
        language
      );
    }

    // Generate unified diff
    const diff = DiffParser.generateUnifiedDiff(
      filePath,
      originalContent,
      targetContent,
      this.options.contextLines
    );

    // Parse diff into hunks
    const patches = DiffParser.parseUnifiedDiff(diff);
    const filePatch = patches[0]; // Should only be one file

    if (!filePatch) {
      return null;
    }

    // Determine change type
    const changeType = originalContent === '' ? 'create' :
                      targetContent === '' ? 'delete' : 'modify';

    // Calculate size metrics
    const additions = filePatch.hunks.reduce(
      (sum, hunk) => sum + hunk.lines.filter(l => l.type === 'addition').length, 0
    );
    const deletions = filePatch.hunks.reduce(
      (sum, hunk) => sum + hunk.lines.filter(l => l.type === 'deletion').length, 0
    );

    return {
      path: filePath,
      diff,
      changeType,
      hunks: filePatch.hunks,
      language,
      size: {
        additions,
        deletions,
        changes: filePatch.hunks.length
      }
    };
  }

  /**
   * Validate a patch for syntax correctness
   */
  private async validatePatch(
    patch: CodePatch,
    workspaceRoot: string
  ): Promise<Result<ValidationResult>> {
    const validation: ValidationResult = {
      isValid: true,
      errors: [],
      warnings: [],
      linting: [],
      typeChecking: [],
      tests: []
    };

    try {
      for (const filePatch of patch.files) {
        // Skip validation for deleted files
        if (filePatch.changeType === 'delete') {
          continue;
        }

        // Apply patch to get target content
        const targetContent = await this.applyPatchToContent(filePatch, workspaceRoot);
        
        // Validate syntax
        const syntaxValidation = ASTAnalyzer.validateSyntax(targetContent, filePatch.language);
        
        if (!syntaxValidation.isValid) {
          validation.isValid = false;
          validation.errors.push(...syntaxValidation.errors.map(err => ({
            file: filePatch.path,
            line: err.line,
            column: err.column,
            message: err.message,
            rule: 'syntax',
            severity: err.severity
          })));
        }

        validation.warnings.push(...syntaxValidation.warnings.map(warn => ({
          file: filePatch.path,
          line: warn.line,
          column: warn.column,
          message: warn.message,
          rule: 'style'
        })));
      }

      return { success: true, data: validation };
    } catch (error) {
      return {
        success: false,
        error: error as Error
      };
    }
  }

  /**
   * Apply a file patch to get the target content
   */
  private async applyPatchToContent(filePatch: FilePatch, workspaceRoot: string): Promise<string> {
    const fullPath = path.join(workspaceRoot, filePatch.path);
    
    if (filePatch.changeType === 'create') {
      // For new files, reconstruct content from additions
      const lines: string[] = [];
      for (const hunk of filePatch.hunks) {
        for (const line of hunk.lines) {
          if (line.type === 'addition') {
            lines.push(line.content);
          }
        }
      }
      return lines.join('\n');
    }

    // For existing files, read original and apply changes
    let originalContent = '';
    try {
      originalContent = await fs.readFile(fullPath, 'utf-8');
    } catch (error) {
      // File doesn't exist, treat as create
      return this.reconstructContentFromDiff(filePatch);
    }

    return this.applyDiffToContent(originalContent, filePatch);
  }

  /**
   * Apply diff hunks to original content
   */
  private applyDiffToContent(originalContent: string, filePatch: FilePatch): string {
    const originalLines = originalContent.split('\n');
    const result: string[] = [];
    let originalIndex = 0;

    for (const hunk of filePatch.hunks) {
      // Add lines before this hunk
      while (originalIndex < hunk.oldStart - 1) {
        result.push(originalLines[originalIndex]);
        originalIndex++;
      }

      // Apply hunk changes
      for (const line of hunk.lines) {
        if (line.type === 'context') {
          result.push(line.content);
          originalIndex++;
        } else if (line.type === 'deletion') {
          // Skip deleted line
          originalIndex++;
        } else if (line.type === 'addition') {
          // Add new line
          result.push(line.content);
        }
      }
    }

    // Add remaining original lines
    while (originalIndex < originalLines.length) {
      result.push(originalLines[originalIndex]);
      originalIndex++;
    }

    return result.join('\n');
  }

  /**
   * Reconstruct content from diff (for new files)
   */
  private reconstructContentFromDiff(filePatch: FilePatch): string {
    const lines: string[] = [];
    
    for (const hunk of filePatch.hunks) {
      for (const line of hunk.lines) {
        if (line.type === 'addition' || line.type === 'context') {
          lines.push(line.content);
        }
      }
    }
    
    return lines.join('\n');
  }

  /**
   * Analyze task requirements to determine target files and content
   */
  private async analyzeTaskRequirements(
    task: Task,
    context: ContextChunk[],
    workspaceRoot: string
  ): Promise<Array<{
    path: string;
    originalContent: string;
    targetContent: string;
  }>> {
    // This is a simplified implementation
    // In practice, you'd use the LLM to generate the actual code changes
    
    const targetFiles: Array<{
      path: string;
      originalContent: string;
      targetContent: string;
    }> = [];

    // For demonstration, let's assume we're modifying files mentioned in context
    for (const chunk of context) {
      try {
        const fullPath = path.join(workspaceRoot, chunk.filePath);
        const originalContent = await fs.readFile(fullPath, 'utf-8');
        
        // Generate target content based on task
        const targetContent = await this.generateTargetContent(
          task,
          chunk,
          originalContent
        );

        if (targetContent !== originalContent) {
          targetFiles.push({
            path: chunk.filePath,
            originalContent,
            targetContent
          });
        }
      } catch (error) {
        // File doesn't exist or can't be read
        console.warn(`Could not read file ${chunk.filePath}:`, error);
      }
    }

    return targetFiles;
  }

  /**
   * Generate target content for a file based on task requirements
   */
  private async generateTargetContent(
    task: Task,
    chunk: ContextChunk,
    originalContent: string
  ): Promise<string> {
    // This is a placeholder implementation
    // In practice, this would use the LLM to generate the actual code changes
    
    // For demonstration, let's add a simple comment
    const lines = originalContent.split('\n');
    const taskComment = `// Task ${task.id}: ${task.title}`;
    
    // Add comment at the beginning if it's not already there
    if (!lines[0].includes(taskComment)) {
      lines.unshift(taskComment);
    }
    
    return lines.join('\n');
  }

  /**
   * Detect programming language from file path
   */
  private detectLanguage(filePath: string): string {
    const ext = path.extname(filePath).toLowerCase();
    const languageMap: Record<string, string> = {
      '.ts': 'typescript',
      '.js': 'javascript',
      '.jsx': 'javascript',
      '.tsx': 'typescript',
      '.py': 'python',
      '.java': 'java',
      '.go': 'go',
      '.rs': 'rust',
      '.cpp': 'cpp',
      '.c': 'c',
      '.cs': 'csharp',
      '.php': 'php',
      '.rb': 'ruby',
      '.swift': 'swift',
      '.kt': 'kotlin',
      '.scala': 'scala',
      '.clj': 'clojure',
      '.hs': 'haskell'
    };
    
    return languageMap[ext] || 'text';
  }

  /**
   * Generate unique patch ID
   */
  private generatePatchId(): string {
    return `patch_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Generate commit message from task
   */
  private generateCommitMessage(task: Task): string {
    return `feat: ${task.title}\n\n${task.description}\n\nTask-ID: ${task.id}`;
  }

  /**
   * Generate patch summary
   */
  private generatePatchSummary(task: Task, filePatches: FilePatch[]): string {
    const totalAdditions = filePatches.reduce((sum, fp) => sum + fp.size.additions, 0);
    const totalDeletions = filePatches.reduce((sum, fp) => sum + fp.size.deletions, 0);
    const fileCount = filePatches.length;
    
    let summary = `Implements task "${task.title}"\n\n`;
    summary += `Changes: ${fileCount} files, +${totalAdditions}/-${totalDeletions} lines\n\n`;
    
    summary += 'Modified files:\n';
    for (const fp of filePatches) {
      summary += `- ${fp.path} (+${fp.size.additions}/-${fp.size.deletions})\n`;
    }
    
    return summary;
  }

  /**
   * Generate test plan for the patch
   */
  private generateTestPlan(task: Task, filePatches: FilePatch[]): string {
    let testPlan = `Test Plan for Task: ${task.title}\n\n`;
    
    testPlan += '1. Unit Tests:\n';
    for (const fp of filePatches) {
      if (!fp.path.includes('.test.') && !fp.path.includes('.spec.')) {
        testPlan += `   - Test modified functionality in ${fp.path}\n`;
      }
    }
    
    testPlan += '\n2. Integration Tests:\n';
    testPlan += '   - Verify integration between modified components\n';
    testPlan += '   - Test end-to-end workflows\n';
    
    testPlan += '\n3. Regression Tests:\n';
    testPlan += '   - Run existing test suite\n';
    testPlan += '   - Verify no breaking changes\n';
    
    return testPlan;
  }
}