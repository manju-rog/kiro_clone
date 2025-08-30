import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { createLogger } from '../utils/logger';

export class MiddlewareManager {
  private logger = createLogger('middleware-manager');

  async setup(fastify: FastifyInstance): Promise<void> {
    // Request logging middleware
    fastify.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
      this.logger.info(`${request.method} ${request.url}`, {
        ip: request.ip,
        userAgent: request.headers['user-agent'],
        requestId: request.id,
      });
    });

    // Authentication middleware (disabled for public routes)
    fastify.addHook('preHandler', async (request: FastifyRequest, reply: FastifyReply) => {
      // Allow disabling auth entirely for local/dev by default
      const authDisabled = process.env['AUTH_DISABLED'] !== 'false';
      if (authDisabled) {
        return;
      }
      // Skip auth for health, API, and websocket routes to ease local dev/testing
      const publicPrefixes = ['/health', '/api', '/api/v1', '/ws', '/public/', '/docs', '/openapi.yaml'];
      if (publicPrefixes.some(p => request.url.startsWith(p))) {
        return;
      }

      const authHeader = request.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        reply.code(401).send({ error: 'Missing or invalid authorization header' });
        return;
      }

      // TODO: Implement proper JWT validation
      const token = authHeader.substring(7);
      if (!token) {
        reply.code(401).send({ error: 'Invalid token' });
        return;
      }

      // Add user info to request context
      (request as any).user = { id: 'user-1', email: 'user@example.com' };
    });

    // Error handling middleware
    fastify.setErrorHandler(async (error, request, reply) => {
      this.logger.error('Request error:', {
        error: error.message,
        stack: error.stack,
        url: request.url,
        method: request.method,
        requestId: request.id,
      });

      if (error.validation) {
        reply.code(400).send({
          error: 'Validation Error',
          details: error.validation,
        });
        return;
      }

      if (error.statusCode) {
        reply.code(error.statusCode).send({
          error: error.message,
        });
        return;
      }

      reply.code(500).send({
        error: 'Internal Server Error',
        requestId: request.id,
      });
    });

    // Response time tracking
    fastify.addHook('onResponse', async (request: FastifyRequest, reply: FastifyReply) => {
      const responseTime = reply.getResponseTime();
      this.logger.info(`Response sent`, {
        method: request.method,
        url: request.url,
        statusCode: reply.statusCode,
        responseTime: `${responseTime}ms`,
        requestId: request.id,
      });
    });

    this.logger.info('Middleware setup completed');
  }
}
