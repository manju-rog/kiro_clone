import { EventEmitter } from 'events';
import { MessageQueue } from '../messaging/message-queue';
import { ServiceMonitor, ServiceInfo } from './service-monitor';
import { LoadBalancer, ServiceEndpoint } from './load-balancer';
import { createLogger } from '../utils/logger';

export interface ServiceCoordinatorConfig {
  messageQueue: {
    enabled: boolean;
  };
  serviceMonitor: {
    enabled: boolean;
    checkInterval: number;
  };
  loadBalancer: {
    enabled: boolean;
    strategy: 'round-robin' | 'least-connections' | 'weighted-round-robin';
  };
}

export class ServiceCoordinator extends EventEmitter {
  private messageQueue: MessageQueue;
  private serviceMonitor: ServiceMonitor;
  private loadBalancer: LoadBalancer;
  private config: ServiceCoordinatorConfig;
  private logger = createLogger('service-coordinator');
  private isShuttingDown = false;

  constructor(config?: Partial<ServiceCoordinatorConfig>) {
    super();
    
    this.config = {
      messageQueue: { enabled: true },
      serviceMonitor: { enabled: true, checkInterval: 30000 },
      loadBalancer: { enabled: true, strategy: 'least-connections' },
      ...config,
    };

    this.messageQueue = new MessageQueue();
    this.serviceMonitor = new ServiceMonitor({
      checkInterval: this.config.serviceMonitor.checkInterval,
    });
    this.loadBalancer = new LoadBalancer({
      strategy: this.config.loadBalancer.strategy,
    });

    this.setupEventHandlers();
  }

  async initialize(): Promise<void> {
    try {
      if (this.config.messageQueue.enabled) {
        this.setupMessageHandlers();
      }

      if (this.config.serviceMonitor.enabled) {
        this.serviceMonitor.startMonitoring();
      }

      this.logger.info('Service coordinator initialized successfully');
    } catch (error) {
      this.logger.error('Failed to initialize service coordinator:', error);
      throw error;
    }
  }

  private setupEventHandlers(): void {
    // Service monitor events
    this.serviceMonitor.on('service-unhealthy', (service: ServiceInfo) => {
      this.loadBalancer.updateEndpointHealth(service.name, false);
      this.emit('service-unhealthy', service);
    });

    this.serviceMonitor.on('service-recovered', (service: ServiceInfo) => {
      this.loadBalancer.updateEndpointHealth(service.name, true);
      this.emit('service-recovered', service);
    });

    this.serviceMonitor.on('service-failed', (service: ServiceInfo) => {
      this.loadBalancer.updateEndpointHealth(service.name, false);
      this.emit('service-failed', service);
    });

    // Message queue events
    this.messageQueue.on('message-failed', ({ queueName, message, error }) => {
      this.logger.error(`Message failed in queue ${queueName}:`, { message: message.id, error });
      this.emit('message-failed', { queueName, message, error });
    });
  }

  private setupMessageHandlers(): void {
    // Service coordination messages
    this.messageQueue.subscribe('service-coordination', async (message) => {
      switch (message.type) {
        case 'health-check':
          await this.handleHealthCheckMessage(message);
          break;
        case 'load-balance':
          await this.handleLoadBalanceMessage(message);
          break;
        case 'service-restart':
          await this.handleServiceRestartMessage(message);
          break;
        default:
          this.logger.warn(`Unknown message type: ${message.type}`);
      }
    });

    // Task coordination messages
    this.messageQueue.subscribe('task-coordination', async (message) => {
      switch (message.type) {
        case 'task-assigned':
          await this.handleTaskAssignedMessage(message);
          break;
        case 'task-completed':
          await this.handleTaskCompletedMessage(message);
          break;
        case 'task-failed':
          await this.handleTaskFailedMessage(message);
          break;
        default:
          this.logger.warn(`Unknown task message type: ${message.type}`);
      }
    });
  }

  private async handleHealthCheckMessage(message: any): Promise<void> {
    const { serviceName } = message.payload;
    if (serviceName) {
      await this.serviceMonitor.forceHealthCheck(serviceName);
    } else {
      await this.serviceMonitor.forceHealthCheck();
    }
  }

  private async handleLoadBalanceMessage(message: any): Promise<void> {
    const { requestId } = message.payload;
    const endpoint = this.loadBalancer.selectEndpoint();
    
    if (endpoint) {
      this.loadBalancer.incrementLoad(endpoint.id);
      this.emit('request-routed', { requestId, endpoint });
    } else {
      this.emit('request-failed', { requestId, reason: 'No healthy endpoints' });
    }
  }

  private async handleServiceRestartMessage(message: any): Promise<void> {
    const { serviceName } = message.payload;
    this.logger.info(`Received restart request for service: ${serviceName}`);
    // Service restart logic would be implemented here
    this.emit('service-restart-requested', { serviceName });
  }

  private async handleTaskAssignedMessage(message: any): Promise<void> {
    const { taskId, serviceName } = message.payload;
    this.logger.info(`Task ${taskId} assigned to service ${serviceName}`);
    this.emit('task-assigned', { taskId, serviceName });
  }

  private async handleTaskCompletedMessage(message: any): Promise<void> {
    const { taskId, serviceName, endpointId } = message.payload;
    
    if (endpointId) {
      this.loadBalancer.decrementLoad(endpointId);
    }
    
    this.logger.info(`Task ${taskId} completed by service ${serviceName}`);
    this.emit('task-completed', { taskId, serviceName });
  }

  private async handleTaskFailedMessage(message: any): Promise<void> {
    const { taskId, serviceName, endpointId, error } = message.payload;
    
    if (endpointId) {
      this.loadBalancer.decrementLoad(endpointId);
    }
    
    this.logger.error(`Task ${taskId} failed on service ${serviceName}:`, error);
    this.emit('task-failed', { taskId, serviceName, error });
  }

  // Public API methods
  async registerService(service: Omit<ServiceInfo, 'status' | 'lastCheck' | 'restartCount'>): Promise<void> {
    this.serviceMonitor.registerService(service);
    
    const endpoint: ServiceEndpoint = {
      id: service.name,
      url: service.url,
      weight: 1,
      currentLoad: 0,
      maxLoad: 10, // Default max load
      healthy: true,
    };
    
    this.loadBalancer.addEndpoint(endpoint);
    this.logger.info(`Registered service: ${service.name}`);
  }

  async unregisterService(serviceName: string): Promise<void> {
    this.serviceMonitor.unregisterService(serviceName);
    this.loadBalancer.removeEndpoint(serviceName);
    this.logger.info(`Unregistered service: ${serviceName}`);
  }

  async publishMessage(queueName: string, type: string, payload: any, priority = 0): Promise<string> {
    return this.messageQueue.publish(queueName, type, payload, priority);
  }

  getServiceStatus(): {
    services: ServiceInfo[];
    loadBalancer: Record<string, any>;
    messageQueue: Record<string, any>;
  } {
    return {
      services: this.serviceMonitor.getAllServices(),
      loadBalancer: this.loadBalancer.getEndpointStats(),
      messageQueue: this.messageQueue.getQueueStats(),
    };
  }

  async gracefulShutdown(): Promise<void> {
    if (this.isShuttingDown) {
      return;
    }

    this.isShuttingDown = true;
    this.logger.info('Starting graceful shutdown...');

    try {
      // Stop accepting new requests
      this.serviceMonitor.stopMonitoring();
      
      // Wait for current operations to complete
      await this.messageQueue.shutdown();
      
      this.logger.info('Graceful shutdown completed');
    } catch (error) {
      this.logger.error('Error during graceful shutdown:', error);
      throw error;
    }
  }
}