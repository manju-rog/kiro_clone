// Orchestrator service entry point
import { OrchestratorServer } from './server';
import { createLogger } from './utils/logger';

const logger = createLogger('main');

async function main(): Promise<void> {
  const server = new OrchestratorServer();

  // Graceful shutdown handling
  const shutdown = async (signal: string) => {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    try {
      await server.stop();
      process.exit(0);
    } catch (error) {
      logger.error('Error during shutdown:', error);
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  try {
    await server.initialize();
    await server.start();
    
    logger.info('Orchestrator service started successfully');
  } catch (error) {
    logger.error('Failed to start orchestrator service:', error);
    process.exit(1);
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error('Unhandled error:', error);
    process.exit(1);
  });
}

export { OrchestratorServer };
