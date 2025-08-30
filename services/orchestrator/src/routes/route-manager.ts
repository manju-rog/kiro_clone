import { FastifyInstance } from 'fastify';
import { SessionManager } from '../session/session-manager';
import { createLogger } from '../utils/logger';
import { SpecRoutes } from './spec-routes';
import { EditRoutes } from './edit-routes';
import { ContextRoutes } from './context-routes';
import { HooksRoutes } from './hooks-routes';
import { TelemetryRoutes } from './telemetry-routes';
import { SessionRoutes } from './session-routes';
import { CoordinationRoutes } from './coordination-routes';
import { ChatRoutes } from './chat-routes';
import { ServiceCoordinator } from '../services/service-coordinator';
import { DocsRoutes } from './docs-routes';
import { CompatRoutes } from './compat-routes';

export class RouteManager {
  private sessionManager: SessionManager;
  private serviceCoordinator: ServiceCoordinator | undefined;
  private logger = createLogger('route-manager');
  private modelRouter: any | undefined;
  private specService: any | undefined;

  constructor(sessionManager: SessionManager, serviceCoordinator?: ServiceCoordinator, modelRouter?: any, specService?: any) {
    this.sessionManager = sessionManager;
    this.serviceCoordinator = serviceCoordinator;
    this.modelRouter = modelRouter;
    this.specService = specService;
  }

  async registerRoutes(fastify: FastifyInstance): Promise<void> {
    try {
      // Health check route
      fastify.get('/health', async () => {
        return { status: 'ok', timestamp: new Date().toISOString() };
      });

      // API version prefix
      await fastify.register(async (fastify) => {
        // Session management routes
        const sessionRoutes = new SessionRoutes(this.sessionManager);
        await sessionRoutes.register(fastify);

        // Spec engine routes
        const specRoutes = new SpecRoutes(this.sessionManager);
        await specRoutes.register(fastify);

        // Edit engine routes
        const editRoutes = new EditRoutes(this.sessionManager);
        await editRoutes.register(fastify);

        // Context engine routes
        const contextRoutes = new ContextRoutes(this.sessionManager);
        await contextRoutes.register(fastify);

        // Hooks engine routes
        const hooksRoutes = new HooksRoutes(this.sessionManager);
        await hooksRoutes.register(fastify);

        // Telemetry routes
        const telemetryRoutes = new TelemetryRoutes(this.sessionManager);
        await telemetryRoutes.register(fastify);

        // Chat routes
        const chatRoutes = new ChatRoutes(this.sessionManager, this.modelRouter);
        await chatRoutes.register(fastify);

        // Coordination routes (if service coordinator is available)
        if (this.serviceCoordinator) {
          const coordinationRoutes = new CoordinationRoutes(this.serviceCoordinator);
          await coordinationRoutes.register(fastify);
        }
      }, { prefix: '/api/v1' });

      // Register compatibility routes used by the VS Code extension (unversioned)
      if (this.specService) {
        await fastify.register(async (f) => {
          const compatRoutes = new CompatRoutes(this.specService!);
          await compatRoutes.register(f);
        }, { prefix: '/api' });
      }

      // API docs under /api so they are public with current middleware
      await fastify.register(async (f) => {
        const docsRoutes = new DocsRoutes();
        await docsRoutes.register(f);
      }, { prefix: '/api' });

      // WebSocket routes
      await this.registerWebSocketRoutes(fastify);

      this.logger.info('All routes registered successfully');
    } catch (error) {
      this.logger.error('Failed to register routes:', error);
      throw error;
    }
  }

  private async registerWebSocketRoutes(fastify: FastifyInstance): Promise<void> {
    fastify.register(async function (fastify) {
      fastify.get('/ws', { websocket: true } as any, (connection: any) => {
        connection.socket.on('message', (message: any) => {
          // Handle WebSocket messages for real-time communication
          connection.socket.send('Echo: ' + message);
        });
      });
    });
  }
}
