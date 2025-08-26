// Orchestrator service entry point
import Fastify from 'fastify';

const server = Fastify({ logger: true });

const start = async (): Promise<void> => {
  try {
    await server.listen({ port: 3000, host: '0.0.0.0' });
    server.log.info('Orchestrator service started on port 3000');
  } catch (err) {
    server.log.error(err);
    process.exit(1);
  }
};

if (require.main === module) {
  void start();
}

export { server };
