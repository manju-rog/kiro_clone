import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { SessionManager } from '../session/session-manager';
import { createLogger } from '../utils/logger';

const createSessionSchema = z.object({
  userId: z.string(),
  workspaceId: z.string(),
});

const updateSessionStateSchema = z.object({
  currentSpec: z.string().optional(),
  activeTask: z.string().optional(),
  modelPreferences: z.object({
    primaryProvider: z.string(),
    fallbackProviders: z.array(z.string()),
  }).optional(),
});

export class SessionRoutes {
  private sessionManager: SessionManager;
  private logger = createLogger('session-routes');

  constructor(sessionManager: SessionManager) {
    this.sessionManager = sessionManager;
  }

  async register(fastify: FastifyInstance): Promise<void> {
    // Create new session
    fastify.post('/sessions', async (request, reply) => {
      const { userId, workspaceId } = request.body as z.infer<typeof createSessionSchema>;
      
      try {
        const session = await this.sessionManager.createSession(userId, workspaceId);
        reply.code(201).send(session);
      } catch (error) {
        this.logger.error('Failed to create session:', error);
        reply.code(500).send({ error: 'Failed to create session' });
      }
    });

    // Get session by ID
    fastify.get('/sessions/:sessionId', async (request, reply) => {
      const { sessionId } = request.params as { sessionId: string };
      
      try {
        const session = await this.sessionManager.getSession(sessionId);
        if (!session) {
          reply.code(404).send({ error: 'Session not found' });
          return;
        }
        
        reply.send(session);
      } catch (error) {
        this.logger.error('Failed to get session:', error);
        reply.code(500).send({ error: 'Failed to get session' });
      }
    });

    // Update session state
    fastify.patch('/sessions/:sessionId/state', async (request, reply) => {
      const { sessionId } = request.params as { sessionId: string };
      const state = request.body as z.infer<typeof updateSessionStateSchema>;
      
      try {
        await this.sessionManager.updateSessionState(sessionId, state as any);
        reply.code(204).send();
      } catch (error) {
        this.logger.error('Failed to update session state:', error);
        reply.code(500).send({ error: 'Failed to update session state' });
      }
    });

    // Delete session
    fastify.delete('/sessions/:sessionId', async (request, reply) => {
      const { sessionId } = request.params as { sessionId: string };
      
      try {
        await this.sessionManager.deleteSession(sessionId);
        reply.code(204).send();
      } catch (error) {
        this.logger.error('Failed to delete session:', error);
        reply.code(500).send({ error: 'Failed to delete session' });
      }
    });

    // List sessions
    fastify.get('/sessions', async (request, reply) => {
      const { userId } = request.query as { userId?: string };
      
      try {
        const sessions = await this.sessionManager.listSessions(userId);
        reply.send({ sessions });
      } catch (error) {
        this.logger.error('Failed to list sessions:', error);
        reply.code(500).send({ error: 'Failed to list sessions' });
      }
    });

    this.logger.info('Session routes registered');
  }
}
