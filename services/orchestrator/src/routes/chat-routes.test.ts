import { describe, it, beforeEach, afterEach } from 'vitest';
import { expect } from 'vitest';
import Fastify from 'fastify';
import { ChatRoutes } from './chat-routes';
import { SessionManager } from '../session/session-manager';

// Mock SessionManager
class MockSessionManager extends SessionManager {
  private sessions = new Map();
  private nextId = 1;

  async createSession(): Promise<any> {
    const session = {
      id: `session-${this.nextId++}`,
      userId: 'test-user',
      workspaceId: 'test-workspace',
      createdAt: new Date(),
      lastActiveAt: new Date(),
      state: {}
    };
    this.sessions.set(session.id, session);
    return session;
  }

  async getSession(sessionId: string): Promise<any> {
    return this.sessions.get(sessionId) || null;
  }

  async updateSessionActivity(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (session) {
      session.lastActiveAt = new Date();
    }
  }
}

describe('ChatRoutes', () => {
  let fastify: any;
  let sessionManager: MockSessionManager;
  let chatRoutes: ChatRoutes;

  beforeEach(async () => {
    fastify = Fastify();
    sessionManager = new MockSessionManager({} as any);
    chatRoutes = new ChatRoutes(sessionManager);
    
    await chatRoutes.register(fastify);
    await fastify.ready();
  });

  afterEach(async () => {
    await fastify.close();
  });

  it('POST /chat - should process chat message', async () => {
    const response = await fastify.inject({
      method: 'POST',
      url: '/chat',
      payload: {
        message: 'Hello, can you help me create a spec?'
      }
    });

    expect(response.statusCode).toBe(200);
    
    const body = JSON.parse(response.body);
    expect(body.message).toBeDefined();
    expect(body.metadata).toBeDefined();
    expect(body.metadata.tokens).toBeDefined();
    expect(body.metadata.cost).toBeDefined();
    expect(body.metadata.model).toBeDefined();
    expect(body.metadata.duration).toBeDefined();
  });

  it('POST /chat - should handle empty message', async () => {
    const response = await fastify.inject({
      method: 'POST',
      url: '/chat',
      payload: {
        message: ''
      }
    });

    expect(response.statusCode).toBe(400);
    
    const body = JSON.parse(response.body);
    expect(body.error).toBeDefined();
    expect(body.error).toContain('Message is required');
  });

  it('POST /chat - should handle missing message', async () => {
    const response = await fastify.inject({
      method: 'POST',
      url: '/chat',
      payload: {}
    });

    expect(response.statusCode).toBe(400);
    
    const body = JSON.parse(response.body);
    expect(body.error).toBeDefined();
  });

  it('POST /chat - should include context in response for code-related queries', async () => {
    const response = await fastify.inject({
      method: 'POST',
      url: '/chat',
      payload: {
        message: 'Can you explain this code file?'
      }
    });

    expect(response.statusCode).toBe(200);
    
    const body = JSON.parse(response.body);
    expect(body.message).toBeDefined();
    expect(body.context).toBeDefined();
    expect(Array.isArray(body.context.files)).toBe(true);
    expect(Array.isArray(body.context.symbols)).toBe(true);
  });

  it('POST /chat - should handle context in request', async () => {
    const response = await fastify.inject({
      method: 'POST',
      url: '/chat',
      payload: {
        message: 'Analyze this code',
        context: {
          files: ['/src/test.ts'],
          symbols: ['/src/test.ts:10:TestFunction']
        }
      }
    });

    expect(response.statusCode).toBe(200);
    
    const body = JSON.parse(response.body);
    expect(body.message).toBeDefined();
  });

  it('POST /chat - should create session if not provided', async () => {
    const response = await fastify.inject({
      method: 'POST',
      url: '/chat',
      payload: {
        message: 'Hello'
      }
    });

    expect(response.statusCode).toBe(200);
    
    const body = JSON.parse(response.body);
    expect(body.message).toBeDefined();
  });

  it('POST /chat - should use existing session if provided', async () => {
    // Create a session first
    const session = await sessionManager.createSession();
    
    const response = await fastify.inject({
      method: 'POST',
      url: '/chat',
      payload: {
        message: 'Hello',
        sessionId: session.id
      }
    });

    expect(response.statusCode).toBe(200);
    
    const body = JSON.parse(response.body);
    expect(body.message).toBeDefined();
  });

  it('POST /chat - should handle invalid session ID', async () => {
    const response = await fastify.inject({
      method: 'POST',
      url: '/chat',
      payload: {
        message: 'Hello',
        sessionId: 'invalid-session-id'
      }
    });

    expect(response.statusCode).toBe(404);
    
    const body = JSON.parse(response.body);
    expect(body.error).toBeDefined();
    expect(body.error).toContain('Session not found');
  });

  it('GET /chat/:sessionId/history - should get chat history', async () => {
    const session = await sessionManager.createSession();
    
    const response = await fastify.inject({
      method: 'GET',
      url: `/chat/${session.id}/history`
    });

    expect(response.statusCode).toBe(200);
    
    const body = JSON.parse(response.body);
    expect(Array.isArray(body.history)).toBe(true);
  });

  it('GET /chat/:sessionId/history - should handle invalid session', async () => {
    const response = await fastify.inject({
      method: 'GET',
      url: '/chat/invalid-session/history'
    });

    expect(response.statusCode).toBe(404);
    
    const body = JSON.parse(response.body);
    expect(body.error).toBeDefined();
  });

  it('DELETE /chat/:sessionId/history - should clear chat history', async () => {
    const session = await sessionManager.createSession();
    
    const response = await fastify.inject({
      method: 'DELETE',
      url: `/chat/${session.id}/history`
    });

    expect(response.statusCode).toBe(200);
    
    const body = JSON.parse(response.body);
    expect(body.success).toBe(true);
  });

  it('DELETE /chat/:sessionId/history - should handle invalid session', async () => {
    const response = await fastify.inject({
      method: 'DELETE',
      url: '/chat/invalid-session/history'
    });

    expect(response.statusCode).toBe(404);
    
    const body = JSON.parse(response.body);
    expect(body.error).toBeDefined();
  });
});