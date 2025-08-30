import { FastifyInstance } from 'fastify';
import { createLogger } from '../utils/logger';

export interface HealthStatus {
  status: 'healthy' | 'unhealthy' | 'degraded';
  timestamp: string;
  services: Record<string, ServiceHealth>;
  uptime: number;
}

export interface ServiceHealth {
  status: 'healthy' | 'unhealthy';
  latency?: number;
  error?: string;
}

export class HealthChecker {
  private logger = createLogger('health-checker');
  private startTime = Date.now();

  async setup(fastify: FastifyInstance): Promise<void> {
    // Detailed health check endpoint
    fastify.get('/health/detailed', async () => {
      return this.getDetailedHealth();
    });

    // Readiness probe
    fastify.get('/health/ready', async () => {
      const health = await this.getDetailedHealth();
      if (health.status === 'unhealthy') {
        throw new Error('Service not ready');
      }
      return { status: 'ready' };
    });

    // Liveness probe
    fastify.get('/health/live', async () => {
      return { status: 'alive', timestamp: new Date().toISOString() };
    });

    this.logger.info('Health check endpoints registered');
  }

  private async getDetailedHealth(): Promise<HealthStatus> {
    const services: Record<string, ServiceHealth> = {};

    // Check database connectivity
    services['database'] = await this.checkDatabase();

    // Check external services
    services['redis'] = await this.checkRedis();

    // Check file system
    services['filesystem'] = await this.checkFileSystem();

    // Determine overall status
    const serviceStatuses = Object.values(services).map(s => s.status);
    const unhealthyCount = serviceStatuses.filter(s => s === 'unhealthy').length;
    
    let overallStatus: 'healthy' | 'unhealthy' | 'degraded';
    if (unhealthyCount === 0) {
      overallStatus = 'healthy';
    } else if (unhealthyCount === serviceStatuses.length) {
      overallStatus = 'unhealthy';
    } else {
      overallStatus = 'degraded';
    }

    return {
      status: overallStatus,
      timestamp: new Date().toISOString(),
      services,
      uptime: Date.now() - this.startTime,
    };
  }

  private async checkDatabase(): Promise<ServiceHealth> {
    try {
      const start = Date.now();
      // TODO: Implement actual database health check
      await new Promise(resolve => setTimeout(resolve, 10));
      const latency = Date.now() - start;

      return {
        status: 'healthy',
        latency,
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  private async checkRedis(): Promise<ServiceHealth> {
    try {
      const start = Date.now();
      // TODO: Implement actual Redis health check
      await new Promise(resolve => setTimeout(resolve, 5));
      const latency = Date.now() - start;

      return {
        status: 'healthy',
        latency,
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  private async checkFileSystem(): Promise<ServiceHealth> {
    try {
      const start = Date.now();
      // TODO: Implement actual file system health check
      await new Promise(resolve => setTimeout(resolve, 2));
      const latency = Date.now() - start;

      return {
        status: 'healthy',
        latency,
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }
}
