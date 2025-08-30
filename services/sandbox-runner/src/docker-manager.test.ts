/**
 * Tests for Docker container management
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DockerManager } from './docker-manager.js';
import { ContainerConfig, FileInput } from './types.js';

// Mock dockerode
vi.mock('dockerode', () => {
  const mockContainer = {
    id: 'test-container-id',
    start: vi.fn().mockResolvedValue(undefined),
    stop: vi.fn().mockResolvedValue(undefined),
    remove: vi.fn().mockResolvedValue(undefined),
    inspect: vi.fn().mockResolvedValue({
      Id: 'test-container-id',
      State: { Status: 'running' },
      Created: new Date().toISOString(),
      Config: { Image: 'node:20-alpine' },
      HostConfig: { Memory: 512 * 1024 * 1024 }
    }),
    exec: vi.fn().mockResolvedValue({
      start: vi.fn().mockResolvedValue({
        write: vi.fn(),
        end: vi.fn(),
        on: vi.fn((event, callback) => {
          if (event === 'data') {
            // Simulate Docker stream format
            const stdout = Buffer.from('Hello World');
            const header = Buffer.alloc(8);
            header[0] = 1; // stdout stream
            header.writeUInt32BE(stdout.length, 4);
            callback(Buffer.concat([header, stdout]));
          } else if (event === 'end') {
            setTimeout(callback, 10);
          }
        })
      }),
      inspect: vi.fn().mockResolvedValue({ ExitCode: 0 })
    }),
    logs: vi.fn().mockResolvedValue({
      on: vi.fn((event, callback) => {
        if (event === 'data') {
          const stdout = Buffer.from('Container logs');
          const header = Buffer.alloc(8);
          header[0] = 1;
          header.writeUInt32BE(stdout.length, 4);
          callback(Buffer.concat([header, stdout]));
        } else if (event === 'end') {
          setTimeout(callback, 10);
        }
      })
    }),
    putArchive: vi.fn().mockResolvedValue(undefined),
    getArchive: vi.fn().mockResolvedValue({
      pipe: vi.fn()
    }),
    stats: vi.fn().mockResolvedValue({
      memory_stats: { max_usage: 1024 * 1024 },
      cpu_stats: { cpu_usage: { total_usage: 1000000 } },
      precpu_stats: { cpu_usage: { total_usage: 500000 } },
      blkio_stats: { io_service_bytes_recursive: [{ value: 1024 }] }
    })
  };

  const mockImage = {
    inspect: vi.fn().mockResolvedValue({ Id: 'image-id' })
  };

  return {
    default: vi.fn().mockImplementation(() => ({
      createContainer: vi.fn().mockResolvedValue(mockContainer),
      getImage: vi.fn().mockReturnValue(mockImage),
      pull: vi.fn().mockResolvedValue({
        on: vi.fn()
      }),
      modem: {
        followProgress: vi.fn((stream, callback) => callback())
      }
    }))
  };
});

describe('DockerManager', () => {
  let dockerManager: DockerManager;

  beforeEach(() => {
    vi.clearAllMocks();
    dockerManager = new DockerManager();
  });

  afterEach(async () => {
    await dockerManager.shutdown();
  });

  describe('createContainer', () => {
    it('should create a container with basic configuration', async () => {
      const config: ContainerConfig = {
        image: 'node:20-alpine',
        workingDir: '/app'
      };

      const containerId = await dockerManager.createContainer(config);

      expect(containerId).toBe('test-container-id');
    });

    it('should create a container with resource limits', async () => {
      const config: ContainerConfig = {
        image: 'node:20-alpine',
        resources: {
          memory: 1024 * 1024 * 1024, // 1GB
          cpuLimit: 2.0,
          diskLimit: 2048 * 1024 * 1024 // 2GB
        }
      };

      const containerId = await dockerManager.createContainer(config);

      expect(containerId).toBe('test-container-id');
    });

    it('should create a container with environment variables', async () => {
      const config: ContainerConfig = {
        image: 'node:20-alpine',
        env: {
          NODE_ENV: 'test',
          DEBUG: 'true'
        }
      };

      const containerId = await dockerManager.createContainer(config);

      expect(containerId).toBe('test-container-id');
    });

    it('should create a container with network disabled', async () => {
      const config: ContainerConfig = {
        image: 'node:20-alpine',
        network: {
          enabled: false
        }
      };

      const containerId = await dockerManager.createContainer(config);

      expect(containerId).toBe('test-container-id');
    });
  });

  describe('executeCommand', () => {
    it('should execute a command and return result', async () => {
      const config: ContainerConfig = {
        image: 'node:20-alpine'
      };

      const containerId = await dockerManager.createContainer(config);
      const result = await dockerManager.executeCommand(containerId, ['echo', 'hello']);

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe('Hello World');
      expect(result.executionTimeMs).toBeGreaterThan(0);
    });

    it('should execute a command with input', async () => {
      const config: ContainerConfig = {
        image: 'node:20-alpine'
      };

      const containerId = await dockerManager.createContainer(config);
      const result = await dockerManager.executeCommand(
        containerId, 
        ['cat'], 
        'test input'
      );

      expect(result.exitCode).toBe(0);
    });

    it('should throw error for non-existent container', async () => {
      await expect(
        dockerManager.executeCommand('non-existent', ['echo', 'hello'])
      ).rejects.toThrow('Container non-existent not found');
    });
  });

  describe('copyFilesToContainer', () => {
    it('should copy files to container', async () => {
      const config: ContainerConfig = {
        image: 'node:20-alpine'
      };

      const containerId = await dockerManager.createContainer(config);
      const files: FileInput[] = [
        {
          path: 'test.txt',
          content: 'Hello World',
          mode: 0o644
        },
        {
          path: 'script.js',
          content: 'console.log("Hello");'
        }
      ];

      await expect(
        dockerManager.copyFilesToContainer(containerId, files)
      ).resolves.not.toThrow();
    });
  });

  describe('listContainers', () => {
    it('should list active containers', async () => {
      const config: ContainerConfig = {
        image: 'node:20-alpine'
      };

      await dockerManager.createContainer(config);
      const containers = await dockerManager.listContainers();

      expect(containers).toHaveLength(1);
      expect(containers[0].id).toBe('test-container-id');
      expect(containers[0].status).toBe('running');
      expect(containers[0].image).toBe('node:20-alpine');
    });
  });

  describe('getContainerLogs', () => {
    it('should get container logs', async () => {
      const config: ContainerConfig = {
        image: 'node:20-alpine'
      };

      const containerId = await dockerManager.createContainer(config);
      const logs = await dockerManager.getContainerLogs(containerId);

      expect(logs.stdout).toBe('Container logs');
    });
  });

  describe('destroyContainer', () => {
    it('should destroy a container', async () => {
      const config: ContainerConfig = {
        image: 'node:20-alpine'
      };

      const containerId = await dockerManager.createContainer(config);
      
      await expect(
        dockerManager.destroyContainer(containerId)
      ).resolves.not.toThrow();

      // Container should no longer be in active list
      const containers = await dockerManager.listContainers();
      expect(containers).toHaveLength(0);
    });

    it('should not throw error for non-existent container', async () => {
      await expect(
        dockerManager.destroyContainer('non-existent')
      ).resolves.not.toThrow();
    });
  });

  describe('cleanup', () => {
    it('should cleanup old containers', async () => {
      // This test would need to mock container creation times
      // For now, just ensure cleanup doesn't throw
      await expect(dockerManager.cleanup()).resolves.not.toThrow();
    });
  });
});