// Edit Engine specific types
import { 
  CodePatch, 
  FilePatch, 
  DiffHunk, 
  DiffLine, 
  ValidationResult, 
  RiskAssessment,
  Task,
  ContextChunk
} from '../types';

export interface PatchGenerationOptions {
  preserveFormatting: boolean;
  minimalDiffs: boolean;
  contextLines: number;
  validateSyntax: boolean;
  analyzeRisks: boolean;
}

export interface ASTNode {
  type: string;
  start: number;
  end: number;
  children: ASTNode[];
  text: string;
}

export interface CodeModification {
  type: 'insert' | 'delete' | 'replace';
  startLine: number;
  endLine: number;
  newContent?: string;
  reason: string;
}

export interface ChangeImpact {
  affectedFiles: string[];
  affectedSymbols: string[];
  breakingChanges: string[];
  testFiles: string[];
  dependentFiles: string[];
}

export interface SyntaxValidation {
  isValid: boolean;
  errors: SyntaxError[];
  warnings: SyntaxWarning[];
}

export interface SyntaxError {
  line: number;
  column: number;
  message: string;
  severity: 'error' | 'warning';
}

export interface SyntaxWarning {
  line: number;
  column: number;
  message: string;
  suggestion?: string;
}

export interface DiffContext {
  beforeLines: string[];
  afterLines: string[];
  contextSize: number;
}