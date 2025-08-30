// Tests for diff parser
import { describe, it, expect } from 'vitest';
import { DiffParser } from './diff-parser';

describe('DiffParser', () => {
  describe('generateUnifiedDiff', () => {
    it('should generate unified diff for simple changes', () => {
      const beforeContent = 'line 1\nline 2\nline 3';
      const afterContent = 'line 1\nmodified line 2\nline 3';
      
      const diff = DiffParser.generateUnifiedDiff('test.txt', beforeContent, afterContent, 1);
      
      expect(diff).toContain('--- a/test.txt');
      expect(diff).toContain('+++ b/test.txt');
      expect(diff).toContain('@@');
      expect(diff).toContain('-line 2');
      expect(diff).toContain('+modified line 2');
    });

    it('should handle file creation', () => {
      const beforeContent = '';
      const afterContent = 'new file content\nsecond line';
      
      const diff = DiffParser.generateUnifiedDiff('new.txt', beforeContent, afterContent, 3);
      
      expect(diff).toContain('--- a/new.txt');
      expect(diff).toContain('+++ b/new.txt');
      expect(diff).toContain('+new file content');
      expect(diff).toContain('+second line');
    });

    it('should handle file deletion', () => {
      const beforeContent = 'file to delete\nsecond line';
      const afterContent = '';
      
      const diff = DiffParser.generateUnifiedDiff('delete.txt', beforeContent, afterContent, 3);
      
      expect(diff).toContain('--- a/delete.txt');
      expect(diff).toContain('+++ b/delete.txt');
      expect(diff).toContain('-file to delete');
      expect(diff).toContain('-second line');
    });

    it('should return empty string for identical content', () => {
      const content = 'same content\nno changes';
      
      const diff = DiffParser.generateUnifiedDiff('same.txt', content, content, 3);
      
      expect(diff).toBe('');
    });

    it('should respect context lines parameter', () => {
      const beforeContent = 'line 1\nline 2\nline 3\nline 4\nline 5\nline 6\nline 7';
      const afterContent = 'line 1\nline 2\nline 3\nmodified line 4\nline 5\nline 6\nline 7';
      
      const diff = DiffParser.generateUnifiedDiff('test.txt', beforeContent, afterContent, 2);
      
      // Should include 2 lines of context before and after the change
      expect(diff).toContain('line 2');
      expect(diff).toContain('line 3');
      expect(diff).toContain('line 5');
      expect(diff).toContain('line 6');
    });
  });

  describe('parseUnifiedDiff', () => {
    it('should parse simple unified diff', () => {
      const diffContent = `--- a/test.txt
+++ b/test.txt
@@ -1,3 +1,3 @@
 line 1
-line 2
+modified line 2
 line 3`;

      const patches = DiffParser.parseUnifiedDiff(diffContent);
      
      expect(patches).toHaveLength(1);
      expect(patches[0].path).toBe('test.txt');
      expect(patches[0].changeType).toBe('modify');
      expect(patches[0].hunks).toHaveLength(1);
      
      const hunk = patches[0].hunks[0];
      expect(hunk.oldStart).toBe(1);
      expect(hunk.oldLines).toBe(3);
      expect(hunk.newStart).toBe(1);
      expect(hunk.newLines).toBe(3);
      
      // The diff has 4 lines: context, deletion, addition, context
      expect(hunk.lines).toHaveLength(4);
      expect(hunk.lines[0].type).toBe('context');
      expect(hunk.lines[0].content).toBe('line 1');
      expect(hunk.lines[1].type).toBe('deletion');
      expect(hunk.lines[1].content).toBe('line 2');
      expect(hunk.lines[2].type).toBe('addition');
      expect(hunk.lines[2].content).toBe('modified line 2');
      expect(hunk.lines[3].type).toBe('context');
      expect(hunk.lines[3].content).toBe('line 3');
    });

    it('should parse multiple hunks', () => {
      const diffContent = `--- a/test.txt
+++ b/test.txt
@@ -1,2 +1,2 @@
-old line 1
+new line 1
 unchanged line
@@ -5,2 +5,2 @@
 another unchanged line
-old line 5
+new line 5`;

      const patches = DiffParser.parseUnifiedDiff(diffContent);
      
      expect(patches).toHaveLength(1);
      expect(patches[0].hunks).toHaveLength(2);
    });

    it('should handle file creation diff', () => {
      const diffContent = `--- /dev/null
+++ b/new.txt
@@ -0,0 +1,2 @@
+new file line 1
+new file line 2`;

      const patches = DiffParser.parseUnifiedDiff(diffContent);
      
      expect(patches).toHaveLength(1);
      expect(patches[0].path).toBe('new.txt');
      expect(patches[0].size.additions).toBe(2);
      expect(patches[0].size.deletions).toBe(0);
    });

    it('should detect language from file extension', () => {
      const diffContent = `--- a/test.ts
+++ b/test.ts
@@ -1,1 +1,1 @@
-const x = 1;
+const x = 2;`;

      const patches = DiffParser.parseUnifiedDiff(diffContent);
      
      expect(patches[0].language).toBe('typescript');
    });

    it('should handle empty diff', () => {
      const patches = DiffParser.parseUnifiedDiff('');
      expect(patches).toHaveLength(0);
    });
  });

  describe('language detection', () => {
    const testCases = [
      { file: 'test.ts', expected: 'typescript' },
      { file: 'test.js', expected: 'javascript' },
      { file: 'test.py', expected: 'python' },
      { file: 'test.java', expected: 'java' },
      { file: 'test.go', expected: 'go' },
      { file: 'test.rs', expected: 'rust' },
      { file: 'test.cpp', expected: 'cpp' },
      { file: 'test.c', expected: 'c' },
      { file: 'test.cs', expected: 'csharp' },
      { file: 'test.php', expected: 'php' },
      { file: 'test.rb', expected: 'ruby' },
      { file: 'test.swift', expected: 'swift' },
      { file: 'test.kt', expected: 'kotlin' },
      { file: 'test.unknown', expected: 'text' }
    ];

    testCases.forEach(({ file, expected }) => {
      it(`should detect ${expected} for ${file}`, () => {
        const diffContent = `--- a/${file}
+++ b/${file}
@@ -1,1 +1,1 @@
-old
+new`;

        const patches = DiffParser.parseUnifiedDiff(diffContent);
        expect(patches[0].language).toBe(expected);
      });
    });
  });

  describe('diff statistics', () => {
    it('should calculate additions and deletions correctly', () => {
      const diffContent = `--- a/test.txt
+++ b/test.txt
@@ -1,4 +1,4 @@
 unchanged line 1
-deleted line
+added line 1
+added line 2
 unchanged line 2`;

      const patches = DiffParser.parseUnifiedDiff(diffContent);
      
      expect(patches[0].size.additions).toBe(2);
      expect(patches[0].size.deletions).toBe(1);
      expect(patches[0].size.changes).toBe(1); // Number of hunks
    });

    it('should handle pure additions', () => {
      const diffContent = `--- a/test.txt
+++ b/test.txt
@@ -1,2 +1,4 @@
 line 1
+new line 1
+new line 2
 line 2`;

      const patches = DiffParser.parseUnifiedDiff(diffContent);
      
      expect(patches[0].size.additions).toBe(2);
      expect(patches[0].size.deletions).toBe(0);
    });

    it('should handle pure deletions', () => {
      const diffContent = `--- a/test.txt
+++ b/test.txt
@@ -1,4 +1,2 @@
 line 1
-deleted line 1
-deleted line 2
 line 2`;

      const patches = DiffParser.parseUnifiedDiff(diffContent);
      
      expect(patches[0].size.additions).toBe(0);
      expect(patches[0].size.deletions).toBe(2);
    });
  });

  describe('edge cases', () => {
    it('should handle malformed diff headers', () => {
      const diffContent = `invalid header
+++ b/test.txt
@@ -1,1 +1,1 @@
-old
+new`;

      // Should handle gracefully or throw appropriate error
      expect(() => DiffParser.parseUnifiedDiff(diffContent)).not.toThrow();
    });

    it('should handle missing hunk headers', () => {
      const diffContent = `--- a/test.txt
+++ b/test.txt
-old line
+new line`;

      // Should handle gracefully
      expect(() => DiffParser.parseUnifiedDiff(diffContent)).not.toThrow();
    });

    it('should handle very large diffs', () => {
      const beforeLines = Array.from({ length: 1000 }, (_, i) => `line ${i}`);
      const afterLines = [...beforeLines];
      afterLines[500] = 'modified line 500';
      
      const beforeContent = beforeLines.join('\n');
      const afterContent = afterLines.join('\n');
      
      const diff = DiffParser.generateUnifiedDiff('large.txt', beforeContent, afterContent, 3);
      
      expect(diff).toContain('@@');
      expect(diff).toContain('-line 500');
      expect(diff).toContain('+modified line 500');
    });
  });
});