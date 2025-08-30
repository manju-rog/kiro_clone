import { FastifyInstance } from 'fastify';
import { ServiceCoordinator } from '../services/service-coordinator';
import { createLogger } from '../utils/logger';

export class CoordinationRoutes {
  private serviceCoordinator: ServiceCoordinator;
  private logger = createLogger('coordination-routes');

  constructor(serviceCoordinator: ServiceCoordinator) {
    this.serviceCoordinator = serviceCoordinator;
  }

  async register(fastify: FastifyInstance): Promise<void> {
    // Get service status
    fastify.get('/coordination/status', async (request, reply) => {
      try {
        const status = this.serviceCoordinator.getServiceStatus();
        reply.send(status);
      } catch (error) {
        this.logger.error('Failed to get service status:', error);
        reply.code(500).send({ error: 'Failed to get service status' });
      }
    });

    // Register a new service
    fastify.post('/coordination/services', async (request, reply) => {
      try {
        const { name, url, healthEndpoint } = request.body as any;
        
        if (!name || !url || !healthEndpoint) {
          reply.code(400).send({ error: 'Missing required fields: name, url, healthEndpoint' });
          return;
        }

        await this.serviceCoordinator.registerService({ name, url, healthEndpoint });
        reply.code(201).send({ message: 'Service registered successfully' });
      } catch (error) {
        this.logger.error('Failed to register service:', error);
        reply.code(500).send({ error: 'Failed to register service' });
      }
    });

    // Unregister a service
    fastify.delete('/coordination/services/:serviceName', async (request, reply) => {
      try {
        const { serviceName } = request.params as { serviceName: string };
        
        await this.serviceCoordinator.unregisterService(serviceName);
        reply.code(204).send();
      } catch (error) {
        this.logger.error('Failed to unregister service:', error);
        reply.code(500).send({ error: 'Failed to unregister service' });
      }
    });

    // Publish a coordination message
    fastify.post('/coordination/messages', async (request, reply) => {
      try {
        const { queueName, type, payload, priority = 0 } = request.body as any;
        
        if (!queueName || !type || !payload) {
          reply.code(400).send({ error: 'Missing required fields: queueName, type, payload' });
          return;
        }

        const messageId = await this.serviceCoordinator.publishMessage(queueName, type, payload, priority);
        reply.code(201).send({ messageId });
      } catch (error) {
        this.logger.error('Failed to publish message:', error);
        reply.code(500).send({ error: 'Failed to publish message' });
      }
    });

    // Trigger health check
    fastify.post('/coordination/health-check', async (request, reply) => {
      try {
        const { serviceName } = request.body as any;
        
        await this.serviceCoordinator.publishMessage(
          'service-coordination',
          'health-check',
          { serviceName },
          1
        );
        
        reply.send({ message: 'Health check triggered' });
      } catch (error) {
        this.logger.error('Failed to trigger health check:', error);
        reply.code(500).send({ error: 'Failed to trigger health check' });
      }
    });

    this.logger.info('Coordination routes registered');
  }
}