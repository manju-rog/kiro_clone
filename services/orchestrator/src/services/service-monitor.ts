import { EventEmitter } from 'events';
import { createLogger } from '../utils/logger';

export interface ServiceInfo {
  name: string;
  url: string;
  healthEndpoint: string;
  status: 'healthy' | 'unhealthy' | 'unknown';
  lastCheck: Date;
  responseTime?: number;
  error?: string;
  restartCount: number;
}

export interface ServiceMonitorConfig {
  checkInterval: number;
  timeout: number;
  maxRestarts: number;
  restartDelay: number;
}

export class ServiceMonitor extends EventEmitter {
  private services = new Map<string, ServiceInfo>();
  private checkInterval: NodeJS.Timeout | undefined;
  private config: ServiceMonitorConfig;
  private logger = createLogger('service-monitor');

  constructor(config?: Partial<ServiceMonitorConfig>) {
    super();
    this.config = {
      checkInterval: 30000, // 30 seconds
      timeout: 5000, // 5 seconds
      maxRestarts: 3,
      restartDelay: 5000, // 5 seconds
      ...config,
    };
  }

  registerService(service: Omit<ServiceInfo, 'status' | 'lastCheck' | 'restartCount'>): void {
    const serviceInfo: ServiceInfo = {
      ...service,
      status: 'unknown',
      lastCheck: new Date(),
      restartCount: 0,
    };

    this.services.set(service.name, serviceInfo);
    this.logger.info(`Registered service: ${service.name} at ${service.url}`);
  }

  unregisterService(serviceName: string): void {
    this.services.delete(serviceName);
    this.logger.info(`Unregistered service: ${serviceName}`);
  }

  startMonitoring(): void {
    if (this.checkInterval) {
      return;
    }

    this.checkInterval = setInterval(() => {
      this.checkAllServices().catch(error => {
        this.logger.error('Error during service health checks:', error);
      });
    }, this.config.checkInterval);

    this.logger.info('Service monitoring started');
  }

  stopMonitoring(): void {
    if (this.checkInterval) {
      clearInterval(this.checkInterval);
      this.checkInterval = undefined;
    }

    this.logger.info('Service monitoring stopped');
  }

  private async checkAllServices(): Promise<void> {
    const checkPromises = Array.from(this.services.values()).map(service =>
      this.checkService(service)
    );

    await Promise.allSettled(checkPromises);
  }

  private async checkService(service: ServiceInfo): Promise<void> {
    const startTime = Date.now();
    
    try {
      // TODO: Replace with actual HTTP health check when fetch is available
      // const response = await fetch(service.healthEndpoint, {
      //   method: 'GET',
      //   signal: AbortSignal.timeout(this.config.timeout),
      // });

      // Simulate health check for now
      await new Promise(resolve => setTimeout(resolve, Math.random() * 100));
      const isHealthy = Math.random() > 0.1; // 90% success rate for simulation

      if (!isHealthy) {
        throw new Error('Simulated health check failure');
      }

      const responseTime = Date.now() - startTime;
      const previousStatus = service.status;

      service.status = 'healthy';
      service.lastCheck = new Date();
      service.responseTime = responseTime;
      delete service.error;

      if (previousStatus !== 'healthy') {
        this.logger.info(`Service ${service.name} is now healthy`);
        this.emit('service-recovered', service);
      }

    } catch (error) {
      const previousStatus = service.status;
      
      service.status = 'unhealthy';
      service.lastCheck = new Date();
      service.error = error instanceof Error ? error.message : 'Unknown error';
      delete service.responseTime;

      this.logger.warn(`Service ${service.name} health check failed:`, service.error);

      if (previousStatus !== 'unhealthy') {
        this.emit('service-unhealthy', service);
        
        // Attempt restart if configured
        if (service.restartCount < this.config.maxRestarts) {
          this.scheduleRestart(service);
        } else {
          this.logger.error(`Service ${service.name} has exceeded maximum restart attempts`);
          this.emit('service-failed', service);
        }
      }
    }
  }

  private scheduleRestart(service: ServiceInfo): void {
    setTimeout(() => {
      this.restartService(service).catch(error => {
        this.logger.error(`Failed to restart service ${service.name}:`, error);
      });
    }, this.config.restartDelay);
  }

  private async restartService(service: ServiceInfo): Promise<void> {
    this.logger.info(`Attempting to restart service ${service.name}`);
    
    try {
      // TODO: Implement actual service restart logic
      // This would typically involve:
      // 1. Stopping the service process
      // 2. Starting a new instance
      // 3. Waiting for it to become healthy
      
      service.restartCount++;
      this.logger.info(`Service ${service.name} restart initiated (attempt ${service.restartCount})`);
      
      this.emit('service-restarting', service);
      
      // Simulate restart delay
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      this.logger.info(`Service ${service.name} restart completed`);
      
    } catch (error) {
      this.logger.error(`Failed to restart service ${service.name}:`, error);
      this.emit('service-restart-failed', { service, error });
    }
  }

  getServiceStatus(serviceName: string): ServiceInfo | undefined {
    return this.services.get(serviceName);
  }

  getAllServices(): ServiceInfo[] {
    return Array.from(this.services.values());
  }

  getHealthyServices(): ServiceInfo[] {
    return this.getAllServices().filter(s => s.status === 'healthy');
  }

  getUnhealthyServices(): ServiceInfo[] {
    return this.getAllServices().filter(s => s.status === 'unhealthy');
  }

  async forceHealthCheck(serviceName?: string): Promise<void> {
    if (serviceName) {
      const service = this.services.get(serviceName);
      if (service) {
        await this.checkService(service);
      }
    } else {
      await this.checkAllServices();
    }
  }
}
