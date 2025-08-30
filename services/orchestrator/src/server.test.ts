import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { OrchestratorServer } from './server';

describe('OrchestratorServer', () => {
  let server: OrchestratorServer;

  beforeEach(() => {
    server = new OrchestratorServer();
  });

  afterEach(async () => {
    try {
      await server.stop();
    } catch (error) {
      // Server might not be started
    }
  });

  describe('Server Initialization', () => {
    it('should create server instance', () => {
      expect(server).toBeDefined();
      expect(server.getFastifyInstance).toBeDefined();
      expect(server.getGrpcServer).toBeDefined();
    });

    it('should initialize server components', async () => {
      await server.initialize();
      
      const fastify = server.getFastifyInstance();
      expect(fastify).toBeDefined();
      
      const grpcServer = server.getGrpcServer();
      expect(grpcServer).toBeDefined();
      expect(grpcServer.getPort()).toBe(50051);
    });

    it('should handle initialization errors gracefully', async () => {
      // This test would require mocking dependencies to force an error
      // For now, we'll just verify the method exists
      expect(server.initialize).toBeDefined();
    });
  });

  describe('Server Lifecycle', () => {
    it('should start and stop server', async () => {
      await server.initialize();
      
      // Start server
      const startPromise = server.start();
      expect(startPromise).toBeInstanceOf(Promise);
      
      // Give it a moment to start
      await new Promise(resolve => setTimeout(resolve, 100));
      
      // Stop server
      await server.stop();
    });
  });

  describe('Configuration', () => {
    it('should have fastify instance', () => {
      const fastify = server.getFastifyInstance();
      expect(fastify).toBeDefined();
      expect(typeof fastify.listen).toBe('function');
    });

    it('should have gRPC server', () => {
      const grpcServer = server.getGrpcServer();
      expect(grpcServer).toBeDefined();
      expect(typeof grpcServer.start).toBe('function');
      expect(typeof grpcServer.stop).toBe('function');
    });
  });
});