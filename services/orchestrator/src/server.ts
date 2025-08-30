import Fastify, { FastifyInstance } from 'fastify';
import { createLogger } from './utils/logger';
import { SessionManager } from './session/session-manager';
import { RouteManager } from './routes/route-manager';
import { MiddlewareManager } from './middleware/middleware-manager';
import { GrpcServer } from './grpc/grpc-server';
import { HealthChecker } from './health/health-checker';
import { ConfigManager } from './config/config-manager';
import { ServiceCoordinator } from './services/service-coordinator';
// Plugins will be required lazily in registerPlugins()
import { SpecService } from './services/spec-service';
import { spawn } from 'child_process';
import { SqliteDb } from './db/sqlite-db';

export class OrchestratorServer {
  private fastify: FastifyInstance;
  private grpcServer: GrpcServer;
  private sessionManager: SessionManager;
  private routeManager: RouteManager;
  private middlewareManager: MiddlewareManager;
  private healthChecker: HealthChecker;
  private configManager: ConfigManager;
  private serviceCoordinator: ServiceCoordinator;
  private logger = createLogger('orchestrator-server');
  private specService?: SpecService;
  private sqlite?: SqliteDb;

  constructor() {
    this.configManager = new ConfigManager();
    this.fastify = Fastify({
      logger: this.configManager.get('logging.enabled', true),
      trustProxy: true,
    });

    // Initialize local SQLite (can be overridden with ORCHESTRATOR_DB)
    const dbPath = process.env['ORCHESTRATOR_DB'] || 'forge-orchestrator.db';
    this.sqlite = new SqliteDb(dbPath);
    this.sqlite.initialize();

    this.sessionManager = new SessionManager({}, this.sqlite);
    this.grpcServer = new GrpcServer();
    this.serviceCoordinator = new ServiceCoordinator();
    // Initialize services (model router optional; SpecService will stub if models unavailable)
    this.specService = new SpecService({} as any, this.sqlite);
    this.routeManager = new RouteManager(this.sessionManager, this.serviceCoordinator, undefined, this.specService);
    this.middlewareManager = new MiddlewareManager();
    this.healthChecker = new HealthChecker();
  }

  async initialize(): Promise<void> {
    try {
      // Register plugins
      await this.registerPlugins();
      
      // Setup middleware
      await this.middlewareManager.setup(this.fastify);
      
      // Register routes
      await this.routeManager.registerRoutes(this.fastify);
      
      // Initialize gRPC server
      await this.grpcServer.initialize();
      
      // Setup health checks
      await this.healthChecker.setup(this.fastify);
      
      // Initialize service coordinator
      await this.serviceCoordinator.initialize();
      
      this.logger.info('Orchestrator server initialized successfully');
    } catch (error) {
      this.logger.error('Failed to initialize orchestrator server:', error);
      throw error;
    }
  }

  private async registerPlugins(): Promise<void> {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const helmet: any = require('@fastify/helmet');
      await this.fastify.register(helmet, { contentSecurityPolicy: false });
    } catch (e) {
      this.logger.warn('helmet not available, skipping');
    }
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const cors: any = require('@fastify/cors');
      await this.fastify.register(cors, { origin: true });
    } catch (e) {
      this.logger.warn('cors not available, skipping');
    }
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const rateLimit: any = require('@fastify/rate-limit');
      await this.fastify.register(rateLimit, { max: 1000, timeWindow: '1 minute' });
    } catch (e) {
      this.logger.warn('rate-limit not available, skipping');
    }
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const websocket: any = require('@fastify/websocket');
      await this.fastify.register(websocket);
    } catch (e) {
      this.logger.warn('websocket not available, skipping');
    }
    this.logger.info('Plugins registration complete');
  }

  async start(): Promise<void> {
    try {
      const port = this.configManager.get('server.port', 3000);
      const host = this.configManager.get('server.host', '0.0.0.0');

      await this.fastify.listen({ port, host });
      await this.grpcServer.start();

      this.logger.info(`HTTP server listening on ${host}:${port}`);
      this.logger.info(`gRPC server listening on port ${this.grpcServer.getPort()}`);

      // Auto-open API docs for local/dev if enabled (default true)
      const openDocs = process.env['OPEN_DOCS'] !== 'false';
      if (openDocs) {
        const url = `http://localhost:${port}/api/docs`;
        this.openInBrowser(url);
      }
    } catch (error) {
      this.logger.error('Failed to start orchestrator server:', error);
      throw error;
    }
  }

  private openInBrowser(url: string): void {
    try {
      const platform = process.platform;
      if (platform === 'darwin') {
        spawn('open', [url], { stdio: 'ignore', detached: true }).unref();
      } else if (platform === 'win32') {
        spawn('cmd', ['/c', 'start', url], { stdio: 'ignore', detached: true }).unref();
      } else {
        spawn('xdg-open', [url], { stdio: 'ignore', detached: true }).unref();
      }
      this.logger.info(`Opened browser at ${url}`);
    } catch (e) {
      this.logger.warn('Failed to open browser for docs:', e);
    }
  }

  async stop(): Promise<void> {
    try {
      await this.serviceCoordinator.gracefulShutdown();
      await this.fastify.close();
      await this.grpcServer.stop();
      await this.sessionManager.cleanup();
      
      this.logger.info('Orchestrator server stopped gracefully');
    } catch (error) {
      this.logger.error('Error stopping orchestrator server:', error);
      throw error;
    }
  }

  getFastifyInstance(): FastifyInstance {
    return this.fastify;
  }

  getGrpcServer(): GrpcServer {
    return this.grpcServer;
  }

  getServiceCoordinator(): ServiceCoordinator {
    return this.serviceCoordinator;
  }
}
