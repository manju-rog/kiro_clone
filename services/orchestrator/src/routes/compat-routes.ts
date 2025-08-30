import { FastifyInstance } from 'fastify';
import { createLogger } from '../utils/logger';
import * as fs from 'fs/promises';
import * as path from 'path';
import type { SpecService } from '../services/spec-service';

export class CompatRoutes {
  private logger = createLogger('compat-routes');
  private hooks: Array<{ id: string; name: string; trigger: any; action: any; createdAt: string } > = [];
  private patches: any[] = [];

  constructor(private specService: SpecService) {}

  async register(fastify: FastifyInstance): Promise<void> {
    // POST /api/specs - create a new spec from a prompt
    fastify.post('/specs', async (request, reply) => {
      try {
        const body = request.body as { prompt?: string };
        const prompt = (body?.prompt || '').toString();
        if (!prompt.trim()) {
          return reply.code(400).send({ success: false, error: 'prompt is required' });
        }
        // Minimal repoContext; in a real setup gather from workspace
        const repoContext = {
          rootPath: process.cwd(),
          gitBranch: 'main',
          language: 'typescript'
        } as any;
        const { specName } = await this.specService.createSpec(prompt, repoContext);
        return reply.send({ success: true, specName });
      } catch (error) {
        this.logger.error('Failed to create spec:', error);
        return reply.code(500).send({ success: false, error: 'Internal error' });
      }
    });

    // GET /api/specs - list specs
    fastify.get('/specs', async (_request, reply) => {
      try {
        const specs = this.specService.listSpecs();
        return reply.send(specs);
      } catch (error) {
        this.logger.error('Failed to list specs:', error);
        return reply.code(500).send([]);
      }
    });

    // POST /api/tasks/:taskId/execute - stub execution
    fastify.post('/tasks/:taskId/execute', async (request, reply) => {
      const { taskId } = request.params as { taskId: string };
      return reply.send({ success: true, result: { taskId, status: 'queued' } });
    });

    // Diff/Patch endpoints expected by extension
    fastify.get('/patches/pending', async (_req, reply) => {
      const pending = this.patches.filter(p => p.status === 'pending');
      return reply.send({ patches: pending });
    });

    fastify.post('/patches/:patchId/approve', async (request, reply) => {
      const { patchId } = request.params as { patchId: string };
      try {
        const patch = this.patches.find(p => p.id === patchId);
        if (!patch) return reply.code(404).send({ success: false, error: 'Patch not found' });

        // Apply files to workspace
        const workspaceRoot = await this.resolveWorkspaceRoot();
        const appliedFiles: string[] = [];

        for (const file of patch.files || []) {
          const fullPath = path.join(workspaceRoot, file.path);
          await fs.mkdir(path.dirname(fullPath), { recursive: true });
          if (file.changeType === 'create') {
            // Reconstruct content from hunks
            const content = (file.hunks || [])
              .flatMap((h: any) => h.lines || [])
              .filter((l: any) => l && (l.type === 'add' || l.type === 'addition' || l.type === 'context'))
              .map((l: any) => (typeof l.content === 'string' ? l.content : ''))
              .join('\n');
            await fs.writeFile(fullPath, content, 'utf8');
            appliedFiles.push(file.path);
          } else if (file.changeType === 'modify') {
            const original = await fs.readFile(fullPath, 'utf8').catch(() => '');
            const modified = this.applyHunksToContent(original, file.hunks || []);
            await fs.writeFile(fullPath, modified, 'utf8');
            appliedFiles.push(file.path);
          } else {
            // For demo, only support 'create'
            this.logger.warn(`Unsupported changeType ${file.changeType} for ${file.path} (demo applies creates only)`);
          }
        }

        // Attempt git commit on applied files
        const commitInfo = await this.gitCommit(workspaceRoot, patch.branch || 'demo/todo-app', appliedFiles, `${patch.title || 'Apply patch'} (#${patch.id})`);

        patch.status = 'approved';
        return reply.send({ success: true, files: appliedFiles, commit: commitInfo });
      } catch (e) {
        this.logger.error('Approve (apply) failed:', e);
        return reply.code(500).send({ success: false, error: 'Failed to apply patch' });
      }
    });

    fastify.post('/patches/:patchId/reject', async (request, reply) => {
      const { patchId } = request.params as { patchId: string };
      const found = this.patches.find(p => p.id === patchId);
      if (found) found.status = 'rejected';
      return reply.send({ success: true });
    });

    fastify.post('/patches/:patchId/test', async (_request, reply) => {
      return reply.send({ success: true, testResults: [{ name: 'Demo test', status: 'passed', duration: 120 }] });
    });

    fastify.post('/patches/:patchId/request-changes', async (_request, reply) => {
      return reply.send({ success: true });
    });

    // Telemetry/hooks minimal stubs to satisfy extension calls
    fastify.get('/telemetry', async (_req, reply) => {
      return reply.send({ costs: [], performance: {}, events: [] });
    });

    fastify.get('/hooks', async (_req, reply) => {
      return reply.send(this.hooks);
    });

    fastify.post('/hooks', async (request, reply) => {
      const body = request.body as { name?: string; trigger?: any; action?: any };
      const id = `hook_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
      const hook = {
        id,
        name: body?.name || 'New Hook',
        trigger: body?.trigger || { type: 'commit' },
        action: body?.action || { type: 'none' },
        createdAt: new Date().toISOString()
      };
      this.hooks.push(hook);
      return reply.code(201).send(hook);
    });

    fastify.post('/hooks/:hookId/test', async (request, reply) => {
      const { hookId } = request.params as { hookId: string };
      const hook = this.hooks.find(h => h.id === hookId);
      if (!hook) return reply.code(404).send({ error: 'Hook not found' });
      return reply.send({ success: true, output: `Dry-run for ${hook.name} ok`, artifacts: [] });
    });

    fastify.get('/hooks/:hookId/history', async (request, reply) => {
      const { hookId } = request.params as { hookId: string };
      const hook = this.hooks.find(h => h.id === hookId);
      if (!hook) return reply.code(404).send({ error: 'Hook not found' });
      return reply.send([]);
    });

    // Demo route: creates a spec and a pending patch
    fastify.post('/demo/todo', async (_req, reply) => {
      try {
        // Create a demo spec and scaffold files into workspace
        const workspaceRoot = await this.resolveWorkspaceRoot();
        const specDir = path.join(workspaceRoot, '.kiro', 'specs', 'todo-demo');
        await fs.mkdir(specDir, { recursive: true });
        const reqPath = path.join(specDir, 'requirements.md');
        const desPath = path.join(specDir, 'design.md');
        const tasksPath = path.join(specDir, 'tasks.md');
        const reqContent = `# Requirements\n\nAs a user, I can create, complete, and filter todos.\n\n## Acceptance Criteria\n- Todos persist between sessions\n- Completed todos are visually distinct\n- Users can filter by status\n`;
        const desContent = `# Design\n\n## Components\n- TodoList\n- TodoItem\n- Filters\n\n## Data\n- Local file or simple storage\n`;
        const tasksContent = `# Tasks\n- [ ] Implement TodoList component\n- [ ] Implement TodoItem component\n- [ ] Add persistence to local storage\n- [ ] Add filter controls\n\n> Tip: Use the Forge command 'Open Diff Viewer' to review the demo patch.\n`;
        await fs.writeFile(reqPath, reqContent, 'utf8');
        await fs.writeFile(desPath, desContent, 'utf8');
        await fs.writeFile(tasksPath, tasksContent, 'utf8');

        // Create a trivial pending patch for the Diff Viewer
        const patchId = `patch_${Date.now().toString(36)}`;
        const contentLines = [
          '# Todo App',
          '',
          'This is a demo file created by Forge to showcase the review flow.',
          '',
          '- [ ] Add tasks',
          '- [ ] Complete tasks',
          '- [ ] Filter tasks',
          ''
        ];
        const filePath = 'demo/TodoApp.md';
        const filePatch = {
          path: filePath,
          changeType: 'create',
          diff: `--- /dev/null\n+++ b/${filePath}\n+${contentLines.map(l => '+' + l).join('\n')}\n`,
          hunks: [
            {
              oldStart: 0,
              oldLines: 0,
              newStart: 1,
              newLines: contentLines.length,
              lines: contentLines.map((line, idx) => ({ type: 'add', content: line, newLineNumber: idx + 1 }))
            }
          ],
          language: 'markdown',
          linesAdded: contentLines.length,
          linesRemoved: 0
        };
        const codePatch = {
          id: patchId,
          title: 'Add demo TodoApp.md',
          description: 'Demo patch that adds a README-style Todo file.',
          files: [filePatch],
          summary: 'Adds demo TodoApp.md for walkthrough',
          risks: ['low'],
          createdAt: new Date().toISOString(),
          status: 'pending',
          branch: 'demo/todo-app'
        };
        this.patches.push(codePatch);
        return reply.send({ success: true, patchId, spec: 'todo-demo' });
      } catch (e) {
        this.logger.error('Failed to create demo:', e);
        return reply.code(500).send({ success: false, error: 'Failed to create demo' });
      }
    });

    this.logger.info('Compat routes (extension-facing) registered');
  }

  private async resolveWorkspaceRoot(): Promise<string> {
    // Priority: explicit env, then repo root (../../ from services/orchestrator), else cwd
    const envRoot = process.env['WORKSPACE_ROOT'];
    if (envRoot) return envRoot;
    try {
      const candidate = path.resolve(process.cwd(), '../../');
      const pkgPath = path.join(candidate, 'package.json');
      const stat = await fs.stat(pkgPath).catch(() => null as any);
      if (stat && stat.isFile()) return candidate;
    } catch {}
    return process.cwd();
  }

  private async gitCommit(cwd: string, branch: string, files: string[], message: string): Promise<{ branch?: string; hash?: string; url?: string; error?: string }> {
    const run = async (cmd: string, args: string[]) => {
      const { spawn } = await import('child_process');
      return new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
        const p = spawn(cmd, args, { cwd });
        let out = '', err = '';
        p.stdout.on('data', d => out += d.toString());
        p.stderr.on('data', d => err += d.toString());
        p.on('close', code => resolve({ code: code ?? 0, stdout: out.trim(), stderr: err.trim() }));
      });
    };

    try {
      // ensure inside git repo
      let res = await run('git', ['rev-parse', '--is-inside-work-tree']);
      if (res.code !== 0) return { error: 'Not a git repository' };

      // checkout or create branch
      res = await run('git', ['checkout', '-B', branch]);
      if (res.code !== 0) this.logger.warn('git checkout failed:', res.stderr);

      // add files
      if (files.length) {
        res = await run('git', ['add', ...files]);
        if (res.code !== 0) this.logger.warn('git add failed:', res.stderr);
      }

      // commit
      res = await run('git', ['commit', '-m', message]);
      if (res.code !== 0) {
        // possibly no changes
        this.logger.warn('git commit failed:', res.stderr);
      }

      // get hash
      const hashRes = await run('git', ['rev-parse', '--short', 'HEAD']);
      const hash = hashRes.code === 0 ? hashRes.stdout : undefined;

      // push branch and build PR/compare URL if remote is detected
      const remoteRes = await run('git', ['remote', 'get-url', 'origin']);
      let prUrl: string | undefined;
      if (remoteRes.code === 0) {
        // Try to push. Ignore errors (e.g., auth)
        await run('git', ['push', '-u', 'origin', branch]);
        const origin = remoteRes.stdout;
        // Normalize origin to https
        // git@github.com:owner/repo.git -> https://github.com/owner/repo
        // https://github.com/owner/repo.git -> https://github.com/owner/repo
        const ghMatchSsh = origin.match(/^git@github\.com:(.*)\/(.*)\.git$/);
        const ghMatchHttps = origin.match(/^https:\/\/github\.com\/(.*)\/(.*)(?:\.git)?$/);
        if (ghMatchSsh || ghMatchHttps) {
          const owner = (ghMatchSsh ? ghMatchSsh[1] : ghMatchHttps![1]).replace(/\s+/g, '');
          const repo = (ghMatchSsh ? ghMatchSsh[2] : ghMatchHttps![2]).replace(/\.git$/, '').replace(/\s+/g, '');
          prUrl = `https://github.com/${owner}/${repo}/compare/${encodeURIComponent(branch)}?expand=1`;
        }
        // TODO: add GitLab/Bitbucket patterns as needed
      }

      return { branch, hash, url: prUrl };
    } catch (e) {
      this.logger.warn('git commit encountered error:', e as any);
      return { error: 'git error' };
    }
  }

  /**
   * Improved hunk applier with anchor-based fuzzy matching
   */
  private applyHunksToContent(original: string, hunks: any[]): string {
    let lines = original.split('\n');

    // Process hunks in order. For each hunk, try to locate anchor near expected oldStart.
    for (const h of hunks || []) {
      const ctxLines = (h.lines || []).filter((l: any) => (l.type === 'context' || l.type === 'ctx')).map((l: any) => l.content);
      const additions = (h.lines || []).filter((l: any) => l.type === 'addition' || l.type === 'add');
      const deletions = (h.lines || []).filter((l: any) => l.type === 'deletion' || l.type === 'remove');

      // Guess starting index: oldStart - 1 (0-based)
      let startIdx = Math.max(0, (h.oldStart || 1) - 1);
      // Search window around expected index
      const window = 120; // lines to scan around oldStart
      const from = Math.max(0, startIdx - window);
      const to = Math.min(lines.length, startIdx + window);

      // Try to find anchor (first 2-3 context lines)
      let anchorIdx = -1;
      const anchorSeq = ctxLines.slice(0, Math.min(3, ctxLines.length));
      if (anchorSeq.length > 0) {
        for (let i = from; i <= to - anchorSeq.length; i++) {
          let matches = true;
          for (let j = 0; j < anchorSeq.length; j++) {
            if ((lines[i + j] || '') !== (anchorSeq[j] || '')) { matches = false; break; }
          }
          if (matches) { anchorIdx = i; break; }
        }
      }
      if (anchorIdx < 0) {
        // Fallback: fuzzy single-line match for any context line
        outer: for (let j = 0; j < ctxLines.length; j++) {
          const ctx = ctxLines[j];
          if (!ctx) continue;
          for (let i = from; i < to; i++) {
            if ((lines[i] || '') === ctx) { anchorIdx = i - j; break outer; }
          }
        }
      }

      if (anchorIdx < 0) {
        // No anchor found: apply a naive insertion at expected location
        anchorIdx = startIdx;
      }

      // Build new block replacing the old region according to hunk lines
      const result: string[] = [];
      let readIdx = anchorIdx;
      for (const ln of (h.lines || [])) {
        const t = ln.type;
        if (t === 'context' || t === 'ctx') {
          // pass through existing line if aligned; else use provided
          if (lines[readIdx] === ln.content) {
            result.push(lines[readIdx]);
            readIdx++;
          } else {
            result.push(ln.content || '');
          }
        } else if (t === 'deletion' || t === 'remove') {
          // skip existing line if aligned
          if (lines[readIdx] === ln.content) {
            readIdx++;
          } else {
            // attempt to find next matching context to realign
            const idx = lines.indexOf(ln.content || '', readIdx);
            if (idx >= 0) readIdx = idx + 1; // move past this
          }
        } else if (t === 'addition' || t === 'add') {
          result.push(ln.content || '');
        } else {
          // treat unknown as context
          result.push(ln.content || '');
          readIdx++;
        }
      }

      // Splice: replace region [anchorIdx, readIdx) with result
      const before = lines.slice(0, anchorIdx);
      const after = lines.slice(readIdx);
      lines = before.concat(result, after);
    }

    return lines.join('\n');
  }

  private applyHunksToContent(original: string, hunks: any[]): string {
    const origLines = original.split('\n');
    const out: string[] = [];
    let idx = 0; // 0-based index into origLines
    for (const h of hunks || []) {
      const oldStart = Math.max(1, (h.oldStart || 1));
      // copy lines before this hunk
      while (idx < oldStart - 1 && idx < origLines.length) {
        out.push(origLines[idx]);
        idx++;
      }
      for (const line of (h.lines || [])) {
        const type = line.type || line.kind || '';
        if (type === 'context') {
          // pass-through one original line
          if (idx < origLines.length) out.push(origLines[idx]);
          idx++;
        } else if (type === 'deletion' || type === 'remove') {
          // skip one original line
          idx++;
        } else if (type === 'addition' || type === 'add') {
          out.push(line.content || '');
        } else {
          // unknown -> treat as context
          if (idx < origLines.length) out.push(origLines[idx]);
          idx++;
        }
      }
    }
    // append remaining original lines
    while (idx < origLines.length) {
      out.push(origLines[idx]);
      idx++;
    }
    return out.join('\n');
  }
}
