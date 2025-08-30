import { describe, it, beforeAll, afterAll, expect } from 'vitest';
import { OrchestratorServer } from '../server';

describe('Orchestrator E2E', () => {
  let server: OrchestratorServer;

  beforeAll(async () => {
    server = new OrchestratorServer();
    await server.initialize();
  });

  afterAll(async () => {
    try { await server.stop(); } catch {}
  });

  it('health endpoint works', async () => {
    const res = await server.getFastifyInstance().inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('ok');
  });

  it('creates and lists specs (compat routes)', async () => {
    const create = await server.getFastifyInstance().inject({
      method: 'POST', url: '/api/specs',
      payload: { prompt: 'Build a todo app' }
    });
    expect(create.statusCode).toBe(200);
    const created = create.json();
    expect(created.success).toBe(true);
    expect(created.specName).toBeTruthy();

    const list = await server.getFastifyInstance().inject({ method: 'GET', url: '/api/specs' });
    expect(list.statusCode).toBe(200);
    const specs = list.json();
    expect(Array.isArray(specs)).toBe(true);
    expect(specs.some((s: any) => s.name === created.specName)).toBe(true);
  });

  it('chat endpoint responds', async () => {
    const res = await server.getFastifyInstance().inject({
      method: 'POST', url: '/api/v1/chat', payload: { message: 'hello there' }
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(typeof body.message).toBe('string');
    expect(body.message.length).toBeGreaterThan(0);
  });

  it('hooks lifecycle (create/list/test)', async () => {
    const create = await server.getFastifyInstance().inject({
      method: 'POST', url: '/api/hooks', payload: { name: 'Test Hook', trigger: { type: 'commit' }, action: { type: 'generate_tests' } }
    });
    expect(create.statusCode).toBe(201);
    const hook = create.json();
    expect(hook.id).toBeTruthy();

    const list = await server.getFastifyInstance().inject({ method: 'GET', url: '/api/hooks' });
    expect(list.statusCode).toBe(200);
    const hooks = list.json();
    expect(hooks.some((h: any) => h.id === hook.id)).toBe(true);

    const test = await server.getFastifyInstance().inject({ method: 'POST', url: `/api/hooks/${hook.id}/test` });
    expect(test.statusCode).toBe(200);
    const result = test.json();
    expect(result.success).toBe(true);
  });
});

