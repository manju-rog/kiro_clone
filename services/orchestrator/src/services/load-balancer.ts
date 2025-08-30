import { createLogger } from '../utils/logger';

export interface ServiceEndpoint {
  id: string;
  url: string;
  weight: number;
  currentLoad: number;
  maxLoad: number;
  healthy: boolean;
}

export interface LoadBalancerConfig {
  strategy: 'round-robin' | 'least-connections' | 'weighted-round-robin';
  healthCheckInterval: number;
}

export class LoadBalancer {
  private endpoints = new Map<string, ServiceEndpoint>();
  private roundRobinIndex = 0;
  private config: LoadBalancerConfig;
  private logger = createLogger('load-balancer');

  constructor(config?: Partial<LoadBalancerConfig>) {
    this.config = {
      strategy: 'least-connections',
      healthCheckInterval: 30000,
      ...config,
    };
  }

  addEndpoint(endpoint: ServiceEndpoint): void {
    this.endpoints.set(endpoint.id, { ...endpoint });
    this.logger.info(`Added endpoint ${endpoint.id} (${endpoint.url})`);
  }

  removeEndpoint(endpointId: string): void {
    this.endpoints.delete(endpointId);
    this.logger.info(`Removed endpoint ${endpointId}`);
  }

  updateEndpointHealth(endpointId: string, healthy: boolean): void {
    const endpoint = this.endpoints.get(endpointId);
    if (endpoint) {
      endpoint.healthy = healthy;
      this.logger.debug(`Updated endpoint ${endpointId} health: ${healthy}`);
    }
  }

  selectEndpoint(): ServiceEndpoint | null {
    const healthyEndpoints = Array.from(this.endpoints.values()).filter(e => e.healthy);
    
    if (healthyEndpoints.length === 0) {
      this.logger.warn('No healthy endpoints available');
      return null;
    }

    switch (this.config.strategy) {
      case 'round-robin':
        return this.selectRoundRobin(healthyEndpoints);
      case 'least-connections':
        return this.selectLeastConnections(healthyEndpoints);
      case 'weighted-round-robin':
        return this.selectWeightedRoundRobin(healthyEndpoints);
      default:
        return healthyEndpoints[0] ?? null;
    }
  }

  private selectRoundRobin(endpoints: ServiceEndpoint[]): ServiceEndpoint {
    const endpoint = endpoints[this.roundRobinIndex % endpoints.length]!;
    this.roundRobinIndex++;
    return endpoint;
  }

  private selectLeastConnections(endpoints: ServiceEndpoint[]): ServiceEndpoint {
    return endpoints.reduce<ServiceEndpoint>((least, current) => {
      const leastLoad = least.currentLoad / least.maxLoad;
      const currentLoad = current.currentLoad / current.maxLoad;
      return currentLoad < leastLoad ? current : least;
    }, endpoints[0]!);
  }

  private selectWeightedRoundRobin(endpoints: ServiceEndpoint[]): ServiceEndpoint {
    const totalWeight = endpoints.reduce((sum, e) => sum + e.weight, 0);
    let random = Math.random() * totalWeight;
    
    for (const endpoint of endpoints) {
      random -= endpoint.weight;
      if (random <= 0) {
        return endpoint;
      }
    }
    
    return endpoints[0]!;
  }

  incrementLoad(endpointId: string): void {
    const endpoint = this.endpoints.get(endpointId);
    if (endpoint) {
      endpoint.currentLoad++;
      this.logger.debug(`Incremented load for ${endpointId}: ${endpoint.currentLoad}/${endpoint.maxLoad}`);
    }
  }

  decrementLoad(endpointId: string): void {
    const endpoint = this.endpoints.get(endpointId);
    if (endpoint && endpoint.currentLoad > 0) {
      endpoint.currentLoad--;
      this.logger.debug(`Decremented load for ${endpointId}: ${endpoint.currentLoad}/${endpoint.maxLoad}`);
    }
  }

  getEndpointStats(): Record<string, { load: number; maxLoad: number; healthy: boolean; utilization: number }> {
    const stats: Record<string, any> = {};
    
    for (const [id, endpoint] of this.endpoints) {
      stats[id] = {
        load: endpoint.currentLoad,
        maxLoad: endpoint.maxLoad,
        healthy: endpoint.healthy,
        utilization: endpoint.maxLoad > 0 ? endpoint.currentLoad / endpoint.maxLoad : 0,
      };
    }
    
    return stats;
  }

  getHealthyEndpointCount(): number {
    return Array.from(this.endpoints.values()).filter(e => e.healthy).length;
  }

  getTotalEndpointCount(): number {
    return this.endpoints.size;
  }
}
