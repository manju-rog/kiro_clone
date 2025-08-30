// Main Edit Engine implementation
import { 
  EditEngine as IEditEngine,
  CodePatch, 
  Task, 
  ContextChunk, 
  ValidationResult, 
  PatchResult,
  Result
} from '../types';
import { PatchGenerator } from './patch-generator';
import { GitManager, GitConfig } from './git-manager';
import { ValidationPipeline, ValidationConfig, createDefaultValidationConfig } from './validation-pipeline';
import { PatchGenerationOptions } from './types';
import * as fs from 'fs/promises';
import * as path from 'path';

export class EditEngine implements IEditEngine {
  private patchGenerator: PatchGenerator;
  private gitManager: GitManager;
  private validationPipeline: ValidationPipeline;
  private workspaceRoot: string;

  constructor(
    workspaceRoot: string, 
    options: Partial<PatchGenerationOptions> = {},
    gitConfig?: Partial<GitConfig>,
    validationConfig?: Partial<ValidationConfig>
  ) {
    this.workspaceRoot = workspaceRoot;
    this.patchGenerator = new PatchGenerator(options);
    
    const defaultGitConfig: GitConfig = {
      workspaceRoot,
      defaultBranch: 'main',
      remoteOrigin: 'origin',
      author: {
        name: 'Forge AI',
        email: 'forge@ai.dev'
      },
      ...gitConfig
    };
    
    this.gitManager = new GitManager(defaultGitConfig);
    
    const defaultValidationConfig = createDefaultValidationConfig(workspaceRoot);
    this.validationPipeline = new ValidationPipeline({
      ...defaultValidationConfig,
      ...validationConfig
    });
  }

  /**
   * Generate a code patch from a task and context
   */
  async generatePatch(task: Task, context: ContextChunk[]): Promise<Result<CodePatch>> {
    try {
      return await this.patchGenerator.generatePatch(task, context, this.workspaceRoot);
    } catch (error) {
      return {
        success: false,
        error: error as Error
      };
    }
  }

  /**
   * Validate a patch for correctness and safety
   */
  async validatePatch(patch: CodePatch): Promise<Result<ValidationResult>> {
    try {
      // First run basic file validation
      const basicValidation = await this.validateBasicPatch(patch);
      if (!basicValidation.success) {
        return basicValidation;
      }

      // Then run comprehensive validation using the pipeline
      const pipelineResult = await this.validationPipeline.validatePatches(patch.files);
      if (!pipelineResult.success) {
        return pipelineResult;
      }

      // Merge basic validation with pipeline results
      const validation = pipelineResult.data;
      const basicResult = basicValidation.data;
      
      validation.errors.push(...basicResult.errors);
      validation.warnings.push(...basicResult.warnings);
      validation.isValid = validation.isValid && basicResult.isValid;

      return { success: true, data: validation };
    } catch (error) {
      return {
        success: false,
        error: error as Error
      };
    }
  }

  /**
   * Apply a patch to the workspace
   */
  async applyPatch(patch: CodePatch, branch: string): Promise<Result<PatchResult>> {
    try {
      // Validate patch before applying
      const validationResult = await this.validatePatch(patch);
      if (!validationResult.success) {
        return {
          success: false,
          error: new Error(`Patch validation failed: ${validationResult.error?.message}`)
        };
      }

      if (!validationResult.data.isValid) {
        return {
          success: false,
          error: new Error(`Patch contains validation errors: ${validationResult.data.errors.map(e => e.message).join(', ')}`)
        };
      }

      // Create branch using Git manager
      const branchResult = await this.gitManager.createBranch(branch);
      if (!branchResult.success) {
        // Try to switch to existing branch
        const switchResult = await this.gitManager.switchBranch(branch);
        if (!switchResult.success) {
          return {
            success: false,
            error: new Error(`Failed to create or switch to branch ${branch}: ${branchResult.error?.message}`)
          };
        }
      }

      // Apply each file patch
      const appliedFiles: string[] = [];
      const errors: string[] = [];

      for (const filePatch of patch.files) {
        try {
          await this.applyFilePatch(filePatch);
          appliedFiles.push(filePatch.path);
        } catch (error) {
          errors.push(`Failed to apply patch to ${filePatch.path}: ${(error as Error).message}`);
        }
      }

      if (errors.length > 0) {
        // Rollback applied changes
        await this.rollbackFiles(appliedFiles);
        return {
          success: false,
          error: new Error(`Failed to apply patch: ${errors.join(', ')}`)
        };
      }

      // Commit changes using Git manager
      const commitResult = await this.gitManager.commitChanges(
        patch.metadata.commitMessage,
        appliedFiles
      );

      if (!commitResult.success) {
        return {
          success: false,
          error: new Error(`Failed to commit changes: ${commitResult.error?.message}`)
        };
      }

      // Create pull request
      const prResult = await this.gitManager.createPullRequest(patch);
      
      const result: PatchResult = {
        success: true,
        commitHash: commitResult.data.hash,
        branch,
        pullRequestUrl: prResult.success ? prResult.data.url : undefined,
        errors: []
      };

      return { success: true, data: result };
    } catch (error) {
      return {
        success: false,
        error: error as Error
      };
    }
  }

  /**
   * Preview a patch without applying it
   */
  async previewPatch(patch: CodePatch): Promise<Result<string>> {
    try {
      let preview = `Patch Preview: ${patch.summary}\n`;
      preview += `${'='.repeat(50)}\n\n`;

      for (const filePatch of patch.files) {
        preview += `File: ${filePatch.path} (${filePatch.changeType})\n`;
        preview += `Changes: +${filePatch.size.additions}/-${filePatch.size.deletions}\n`;
        preview += `${'─'.repeat(30)}\n`;
        preview += filePatch.diff;
        preview += '\n\n';
      }

      // Add risk assessment
      if (patch.risks.length > 0) {
        preview += 'Risk Assessment:\n';
        preview += `${'─'.repeat(20)}\n`;
        for (const risk of patch.risks) {
          preview += `[${risk.level.toUpperCase()}] ${risk.category}: ${risk.description}\n`;
          preview += `Mitigation: ${risk.mitigation}\n\n`;
        }
      }

      // Add test plan
      preview += 'Test Plan:\n';
      preview += `${'─'.repeat(15)}\n`;
      preview += patch.testPlan;

      return { success: true, data: preview };
    } catch (error) {
      return {
        success: false,
        error: error as Error
      };
    }
  }

  /**
   * Rollback a previously applied patch
   */
  async rollbackPatch(patchId: string): Promise<Result<void>> {
    try {
      // In a real implementation, you'd track applied patches and their state
      // For now, this is a placeholder
      
      // Find the patch record
      const patchRecord = await this.findPatchRecord(patchId);
      if (!patchRecord) {
        return {
          success: false,
          error: new Error(`Patch ${patchId} not found`)
        };
      }

      // Revert the commit using Git manager
      const revertResult = await this.gitManager.revertCommit(patchRecord.commitHash);
      if (!revertResult.success) {
        return {
          success: false,
          error: new Error(`Failed to revert commit: ${revertResult.error?.message}`)
        };
      }

      return { success: true, data: undefined };
    } catch (error) {
      return {
        success: false,
        error: error as Error
      };
    }
  }

  /**
   * Validate basic patch structure and file existence
   */
  private async validateBasicPatch(patch: CodePatch): Promise<Result<ValidationResult>> {
    const validation: ValidationResult = {
      isValid: true,
      errors: [],
      warnings: [],
      linting: [],
      typeChecking: [],
      tests: []
    };

    try {
      // Validate each file in the patch
      for (const filePatch of patch.files) {
        // Check if file exists (for modify/delete operations)
        if (filePatch.changeType !== 'create') {
          const fullPath = path.join(this.workspaceRoot, filePatch.path);
          try {
            await fs.access(fullPath);
          } catch (error) {
            validation.isValid = false;
            validation.errors.push({
              file: filePatch.path,
              line: 1,
              column: 1,
              message: 'File does not exist',
              rule: 'file-exists',
              severity: 'error' as const
            });
          }
        }

        // Validate diff format
        if (!filePatch.diff || filePatch.hunks.length === 0) {
          validation.warnings.push({
            file: filePatch.path,
            line: 1,
            column: 1,
            message: 'Empty diff detected',
            rule: 'diff-format'
          });
        }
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
   * Apply a single file patch
   */
  private async applyFilePatch(filePatch: any): Promise<void> {
    const fullPath = path.join(this.workspaceRoot, filePatch.path);

    switch (filePatch.changeType) {
      case 'create':
        await this.createFile(fullPath, filePatch);
        break;
      case 'modify':
        await this.modifyFile(fullPath, filePatch);
        break;
      case 'delete':
        await this.deleteFile(fullPath);
        break;
      case 'rename':
        await this.renameFile(fullPath, filePatch.oldPath);
        break;
      default:
        throw new Error(`Unknown change type: ${filePatch.changeType}`);
    }
  }

  /**
   * Create a new file
   */
  private async createFile(fullPath: string, filePatch: any): Promise<void> {
    // Ensure directory exists
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    
    // Reconstruct content from additions
    const lines: string[] = [];
    for (const hunk of filePatch.hunks) {
      for (const line of hunk.lines) {
        if (line.type === 'addition') {
          lines.push(line.content);
        }
      }
    }
    
    await fs.writeFile(fullPath, lines.join('\n'), 'utf-8');
  }

  /**
   * Modify an existing file
   */
  private async modifyFile(fullPath: string, filePatch: any): Promise<void> {
    const originalContent = await fs.readFile(fullPath, 'utf-8');
    const modifiedContent = this.applyDiffToContent(originalContent, filePatch);
    await fs.writeFile(fullPath, modifiedContent, 'utf-8');
  }

  /**
   * Delete a file
   */
  private async deleteFile(fullPath: string): Promise<void> {
    await fs.unlink(fullPath);
  }

  /**
   * Rename a file
   */
  private async renameFile(newPath: string, oldPath: string): Promise<void> {
    const oldFullPath = path.join(this.workspaceRoot, oldPath);
    await fs.rename(oldFullPath, newPath);
  }

  /**
   * Apply diff hunks to content
   */
  private applyDiffToContent(originalContent: string, filePatch: any): string {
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
          originalIndex++; // Skip deleted line
        } else if (line.type === 'addition') {
          result.push(line.content); // Add new line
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
   * Rollback files to their previous state
   */
  private async rollbackFiles(files: string[]): Promise<void> {
    // This is a placeholder - in practice you'd use Git to revert changes
    console.log(`Rolling back files: ${files.join(', ')}`);
  }

  /**
   * Find a patch record by ID
   */
  private async findPatchRecord(patchId: string): Promise<{ commitHash: string } | null> {
    // This is a placeholder - in practice you'd query a database
    return null;
  }
}