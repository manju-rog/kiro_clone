// Unified diff format generation and parsing
import { DiffHunk, DiffLine, FilePatch } from '../types';
import { DiffContext } from './types';

export class DiffParser {
    /**
     * Generate unified diff format from before/after content
     */
    static generateUnifiedDiff(
        filePath: string,
        beforeContent: string,
        afterContent: string,
        contextLines: number = 3
    ): string {
        const beforeLines = beforeContent.split('\n');
        const afterLines = afterContent.split('\n');

        const hunks = this.computeHunks(beforeLines, afterLines, contextLines);

        if (hunks.length === 0) {
            return ''; // No changes
        }

        let diff = `--- a/${filePath}\n+++ b/${filePath}\n`;

        for (const hunk of hunks) {
            diff += this.formatHunk(hunk);
        }

        return diff;
    }

    /**
     * Parse unified diff format into structured hunks
     */
    static parseUnifiedDiff(diffContent: string): FilePatch[] {
        if (!diffContent.trim()) {
            return [];
        }

        const lines = diffContent.split('\n');
        const patches: FilePatch[] = [];
        let currentPatch: Partial<FilePatch> | null = null;
        let currentHunk: Partial<DiffHunk> | null = null;
        let hunkLines: DiffLine[] = [];
        let oldPath = '';
        let newPath = '';

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];

            // File header (---)
            if (line.startsWith('--- ')) {
                // Finalize previous patch
                if (currentPatch && currentHunk) {
                    this.finalizeHunk(currentPatch, currentHunk, hunkLines);
                }
                if (currentPatch) {
                    patches.push(currentPatch as FilePatch);
                }

                oldPath = this.extractFilePath(line);
                currentPatch = null;
                currentHunk = null;
                hunkLines = [];
            }

            // File header (+++)
            else if (line.startsWith('+++ ')) {
                newPath = this.extractFilePath(line);

                // Determine the actual file path and change type
                let filePath = newPath;
                let changeType: 'create' | 'modify' | 'delete' = 'modify';

                if (oldPath.includes('/dev/null')) {
                    changeType = 'create';
                    filePath = newPath;
                } else if (newPath.includes('/dev/null')) {
                    changeType = 'delete';
                    filePath = oldPath;
                } else {
                    filePath = newPath;
                }

                currentPatch = {
                    path: filePath,
                    hunks: [],
                    changeType,
                    language: this.detectLanguage(filePath),
                    size: { additions: 0, deletions: 0, changes: 0 }
                };
            }

            // Hunk header
            else if (line.startsWith('@@') && currentPatch) {
                if (currentHunk) {
                    this.finalizeHunk(currentPatch, currentHunk, hunkLines);
                }

                currentHunk = this.parseHunkHeader(line);
                hunkLines = [];
            }

            // Hunk content
            else if (currentHunk && currentPatch && (line.startsWith(' ') || line.startsWith('+') || line.startsWith('-'))) {
                const diffLine: DiffLine = {
                    type: line[0] === '+' ? 'addition' : line[0] === '-' ? 'deletion' : 'context',
                    content: line.substring(1)
                };

                hunkLines.push(diffLine);

                if (diffLine.type === 'addition') {
                    currentPatch.size!.additions++;
                } else if (diffLine.type === 'deletion') {
                    currentPatch.size!.deletions++;
                }
            }
        }

        // Finalize last hunk and patch
        if (currentPatch && currentHunk) {
            this.finalizeHunk(currentPatch, currentHunk, hunkLines);
            patches.push(currentPatch as FilePatch);
        }

        return patches;
    }

    /**
     * Compute diff hunks using Myers algorithm (simplified)
     */
    private static computeHunks(
        beforeLines: string[],
        afterLines: string[],
        contextLines: number
    ): DiffHunk[] {
        const hunks: DiffHunk[] = [];
        const changes = this.computeChanges(beforeLines, afterLines);

        if (changes.length === 0) {
            return hunks;
        }

        let currentHunk: Partial<DiffHunk> | null = null;
        let hunkLines: DiffLine[] = [];
        let oldLineNum = 1;
        let newLineNum = 1;

        for (const change of changes) {
            // Start new hunk if needed
            if (!currentHunk || this.shouldStartNewHunk(currentHunk, change, contextLines)) {
                if (currentHunk) {
                    // Add trailing context to current hunk
                    const trailingStart = oldLineNum - 1;
                    const trailingCount = Math.min(contextLines, beforeLines.length - trailingStart);
                    this.addContext(hunkLines, beforeLines, trailingStart, trailingCount);
                    hunks.push(this.finalizeHunkObject(currentHunk, hunkLines));
                }

                const hunkOldStart = Math.max(1, change.oldLine - contextLines);
                const hunkNewStart = Math.max(1, change.newLine - contextLines);

                currentHunk = {
                    oldStart: hunkOldStart,
                    newStart: hunkNewStart,
                    oldLines: 0,
                    newLines: 0
                };
                hunkLines = [];
                oldLineNum = hunkOldStart;
                newLineNum = hunkNewStart;

                // Add leading context
                const leadingStart = hunkOldStart - 1;
                const leadingCount = Math.min(contextLines, change.oldLine - hunkOldStart);
                this.addContextWithLineNumbers(hunkLines, beforeLines, leadingStart, leadingCount, oldLineNum, newLineNum);
                oldLineNum += leadingCount;
                newLineNum += leadingCount;
            }

            // Add context lines between last change and current change
            while (oldLineNum < change.oldLine) {
                if (oldLineNum - 1 < beforeLines.length) {
                    hunkLines.push({
                        type: 'context',
                        content: beforeLines[oldLineNum - 1],
                        oldLineNumber: oldLineNum,
                        newLineNumber: newLineNum
                    });
                }
                oldLineNum++;
                newLineNum++;
            }

            // Add the change
            if (change.type === 'delete') {
                hunkLines.push({
                    type: 'deletion',
                    content: beforeLines[change.oldLine - 1],
                    oldLineNumber: change.oldLine
                });
                oldLineNum++;
            } else if (change.type === 'insert') {
                hunkLines.push({
                    type: 'addition',
                    content: afterLines[change.newLine - 1],
                    newLineNumber: change.newLine
                });
                newLineNum++;
            }
        }

        if (currentHunk) {
            // Add trailing context
            const trailingCount = Math.min(contextLines, beforeLines.length - oldLineNum + 1);
            this.addContextWithLineNumbers(hunkLines, beforeLines, oldLineNum - 1, trailingCount, oldLineNum, newLineNum);
            hunks.push(this.finalizeHunkObject(currentHunk, hunkLines));
        }

        return hunks;
    }

    private static computeChanges(beforeLines: string[], afterLines: string[]): Array<{
        type: 'insert' | 'delete';
        oldLine: number;
        newLine: number;
    }> {
        // Simplified LCS-based diff algorithm
        const changes: Array<{ type: 'insert' | 'delete'; oldLine: number; newLine: number }> = [];

        let oldIndex = 0;
        let newIndex = 0;

        while (oldIndex < beforeLines.length || newIndex < afterLines.length) {
            if (oldIndex >= beforeLines.length) {
                // Only insertions left
                changes.push({ type: 'insert', oldLine: oldIndex + 1, newLine: newIndex + 1 });
                newIndex++;
            } else if (newIndex >= afterLines.length) {
                // Only deletions left
                changes.push({ type: 'delete', oldLine: oldIndex + 1, newLine: newIndex + 1 });
                oldIndex++;
            } else if (beforeLines[oldIndex] === afterLines[newIndex]) {
                // Lines match, advance both
                oldIndex++;
                newIndex++;
            } else {
                // Lines differ, determine if insert or delete
                const nextOldMatch = this.findNextMatch(beforeLines, afterLines[newIndex], oldIndex);
                const nextNewMatch = this.findNextMatch(afterLines, beforeLines[oldIndex], newIndex);

                if (nextOldMatch !== -1 && (nextNewMatch === -1 || nextOldMatch - oldIndex <= nextNewMatch - newIndex)) {
                    // Delete from old
                    changes.push({ type: 'delete', oldLine: oldIndex + 1, newLine: newIndex + 1 });
                    oldIndex++;
                } else {
                    // Insert to new
                    changes.push({ type: 'insert', oldLine: oldIndex + 1, newLine: newIndex + 1 });
                    newIndex++;
                }
            }
        }

        return changes;
    }

    private static findNextMatch(lines: string[], target: string, startIndex: number): number {
        for (let i = startIndex; i < lines.length; i++) {
            if (lines[i] === target) {
                return i;
            }
        }
        return -1;
    }

    private static shouldStartNewHunk(
        currentHunk: Partial<DiffHunk>,
        change: { oldLine: number; newLine: number },
        contextLines: number
    ): boolean {
        const hunkEnd = (currentHunk.oldStart || 0) + (currentHunk.oldLines || 0);
        return change.oldLine > hunkEnd + contextLines * 2;
    }

    private static addContext(
        hunkLines: DiffLine[],
        lines: string[],
        startIndex: number,
        count: number
    ): void {
        for (let i = 0; i < count && startIndex + i < lines.length; i++) {
            hunkLines.push({
                type: 'context',
                content: lines[startIndex + i],
                oldLineNumber: startIndex + i + 1,
                newLineNumber: startIndex + i + 1
            });
        }
    }

    private static addContextWithLineNumbers(
        hunkLines: DiffLine[],
        lines: string[],
        startIndex: number,
        count: number,
        oldLineStart: number,
        newLineStart: number
    ): void {
        for (let i = 0; i < count && startIndex + i < lines.length; i++) {
            hunkLines.push({
                type: 'context',
                content: lines[startIndex + i],
                oldLineNumber: oldLineStart + i,
                newLineNumber: newLineStart + i
            });
        }
    }

    private static finalizeHunkObject(hunk: Partial<DiffHunk>, lines: DiffLine[]): DiffHunk {
        const oldLines = lines.filter(l => l.type === 'context' || l.type === 'deletion').length;
        const newLines = lines.filter(l => l.type === 'context' || l.type === 'addition').length;

        return {
            oldStart: hunk.oldStart || 1,
            oldLines,
            newStart: hunk.newStart || 1,
            newLines,
            lines
        };
    }

    private static formatHunk(hunk: DiffHunk): string {
        let result = `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@\n`;

        for (const line of hunk.lines) {
            const prefix = line.type === 'addition' ? '+' :
                line.type === 'deletion' ? '-' : ' ';
            result += `${prefix}${line.content}\n`;
        }

        return result;
    }

    private static extractFilePath(line: string): string {
        // Extract file path from "--- a/path" or "+++ b/path" or "--- /dev/null"
        if (line.includes('/dev/null')) {
            return '';
        }
        const match = line.match(/^[+-]{3}\s+[ab]\/(.+)$/) || line.match(/^[+-]{3}\s+(.+)$/);
        return match ? match[1] : line.substring(4).trim();
    }

    private static detectLanguage(filePath: string): string {
        const ext = filePath.split('.').pop()?.toLowerCase();
        const languageMap: Record<string, string> = {
            'ts': 'typescript',
            'js': 'javascript',
            'py': 'python',
            'java': 'java',
            'go': 'go',
            'rs': 'rust',
            'cpp': 'cpp',
            'c': 'c',
            'cs': 'csharp',
            'php': 'php',
            'rb': 'ruby',
            'swift': 'swift',
            'kt': 'kotlin'
        };
        return languageMap[ext || ''] || 'text';
    }

    private static parseHunkHeader(line: string): Partial<DiffHunk> {
        const match = line.match(/^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@/);
        if (!match) {
            throw new Error(`Invalid hunk header: ${line}`);
        }

        return {
            oldStart: parseInt(match[1]),
            oldLines: parseInt(match[2] || '1'),
            newStart: parseInt(match[3]),
            newLines: parseInt(match[4] || '1')
        };
    }

    private static parseDiffLine(line: string, hunk: Partial<DiffHunk>): DiffLine {
        const type = line[0] === '+' ? 'addition' :
            line[0] === '-' ? 'deletion' : 'context';

        return {
            type,
            content: line.substring(1),
            oldLineNumber: type !== 'addition' ? undefined : undefined,
            newLineNumber: type !== 'deletion' ? undefined : undefined
        };
    }

    private static finalizeHunk(
        patch: Partial<FilePatch>,
        hunk: Partial<DiffHunk>,
        lines: DiffLine[]
    ): void {
        const finalHunk = this.finalizeHunkObject(hunk, lines);
        patch.hunks = patch.hunks || [];
        patch.hunks.push(finalHunk);

        // Update patch size
        if (!patch.size) {
            patch.size = { additions: 0, deletions: 0, changes: 0 };
        }
        patch.size.changes = patch.hunks.length;
    }
}