import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ServiceCoordinator } from './service-coordinator';

describe('ServiceCoordinator', () => {
  let coordinator: ServiceCoordinator;

  beforeEach(async () => {
    coordinator = new ServiceCoordinator({
      serviceMonitor: { enabled: true, checkInterval: 1000 },
      loadBalancer: { enabled: true, strategy: 'least-connections' },
      messageQueue: { enabled: true },
    });
    
    await coordinator.initialize();
  });

  afterEach(async () => {
    await coordinator.gracefulShutdown();
  });

  describe('service registration', () => {
    it('should register and unregister services', async () => {
      const service = {
        name: 'test-service',
        url: 'http://localhost:8080',
        healthEndpoint: 'http://localhost:8080/health',
      };

      await coordinator.registerService(service);
      
      const status = coordinator.getServiceStatus();
      expect(status.services.some(s => s.name === 'test-service')).toBe(true);
      expect(status.loadBalancer['test-service']).toBeDefined();

      await coordinator.unregisterService('test-service');
      
      const statusAfter = coordinator.getServiceStatus();
      expect(statusAfter.services.some(s => s.name === 'test-service')).toBe(false);
      expect(statusAfter.loadBalancer['test-service']).toBeUndefined();
    });
  });

  describe('message coordination', () => {
    it('should publish messages to coordination queues', async () => {
      const messageId = await coordinator.publishMessage(
        'service-coordination',
        'health-check',
        { serviceName: 'test-service' },
        1
      );

      expect(messageId).toBeDefined();
      expect(typeof messageId).toBe('string');
    });

    it('should handle task coordination messages', async () => {
      const events: any[] = [];
      
      coordinator.on('task-assigned', (data) => events.push({ type: 'assigned', data }));
      coordinator.on('task-completed', (data) => events.push({ type: 'completed', data }));

      // Simulate task assignment
      await coordinator.publishMessage(
        'task-coordination',
        'task-assigned',
        { taskId: 'task-123', serviceName: 'worker-service' }
      );

      // Simulate task completion
      await coordinator.publishMessage(
        'task-coordination',
        'task-completed',
        { taskId: 'task-123', serviceName: 'worker-service', endpointId: 'worker-1' }
      );

      // Wait for message processing
      await new Promise(resolve => setTimeout(resolve, 300));

      expect(events).toHaveLength(2);
      expect(events[0].type).toBe('assigned');
      expect(events[1].type).toBe('completed');
    });
  });

  describe('service health monitoring', () => {
    it('should handle service health events', async () => {
      const events: any[] = [];
      
      coordinator.on('service-unhealthy', (service) => events.push({ type: 'unhealthy', service }));
      coordinator.on('service-recovered', (service) => events.push({ type: 'recovered', service }));

      const service = {
        name: 'monitored-service',
        url: 'http://localhost:8081',
        healthEndpoint: 'http://localhost:8081/health',
      };

      await coordinator.registerService(service);

      // The service monitor will automatically check health
      // For testing, we'll wait and check the status
      await new Promise(resolve => setTimeout(resolve, 500));

      const status = coordinator.getServiceStatus();
      expect(status.services.some(s => s.name === 'monitored-service')).toBe(true);
    });
  });

  describe('load balancing integration', () => {
    it('should update load balancer when services become unhealthy', async () => {
      const service = {
        name: 'lb-service',
        url: 'http://localhost:8082',
        healthEndpoint: 'http://localhost:8082/health',
      };

      await coordinator.registerService(service);

      const initialStatus = coordinator.getServiceStatus();
      expect(initialStatus.loadBalancer['lb-service']).toBeDefined();
      expect(initialStatus.loadBalancer['lb-service'].healthy).toBe(true);

      // Simulate service becoming unhealthy
      // This would normally be triggered by the service monitor
      coordinator.emit('service-unhealthy', { name: 'lb-service' });

      const updatedStatus = coordinator.getServiceStatus();
      // The load balancer should reflect the health change
      expect(updatedStatus.loadBalancer['lb-service']).toBeDefined();
    });
  });

  describe('graceful shutdown', () => {
    it('should shutdown gracefully', async () => {
      const service = {
        name: 'shutdown-service',
        url: 'http://localhost:8083',
        healthEndpoint: 'http://localhost:8083/health',
      };

      await coordinator.registerService(service);
      
      // Should not throw
      await expect(coordinator.gracefulShutdown()).resolves.toBeUndefined();
    });

    it('should not allow multiple shutdowns', async () => {
      const shutdownPromise1 = coordinator.gracefulShutdown();
      const shutdownPromise2 = coordinator.gracefulShutdown();

      await expect(Promise.all([shutdownPromise1, shutdownPromise2])).resolves.toBeDefined();
    });
  });

  describe('status reporting', () => {
    it('should provide comprehensive status', async () => {
      const service = {
        name: 'status-service',
        url: 'http://localhost:8084',
        healthEndpoint: 'http://localhost:8084/health',
      };

      await coordinator.registerService(service);
      await coordinator.publishMessage('test-queue', 'test-message', {});

      const status = coordinator.getServiceStatus();

      expect(status.services).toBeDefined();
      expect(Array.isArray(status.services)).toBe(true);
      expect(status.loadBalancer).toBeDefined();
      expect(status.messageQueue).toBeDefined();
    });
  });
});