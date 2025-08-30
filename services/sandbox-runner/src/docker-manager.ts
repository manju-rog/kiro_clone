/**
 * Docker container management implementation
 */

import Docker from 'dockerode';
import * as tar from 'tar-stream';
import { Readable } from 'stream';
import {
  ContainerManager,
  ContainerConfig,
  ContainerResult,
  ContainerInfo,
  ContainerStatus,
  FileInput,
  ResourceUsage
} from './types.js';
import { SecurityManager, createSecurityManager } from './security-manager.js';
import { NetworkManager, NETWORK_POLICIES } from './network-manager.js';

export class DockerManager implements ContainerManager {
  private docker: Docker;
  private activeContainers = new Map<string, Docker.Container>();
  private cleanupInterval?: NodeJS.Timeout;
  private securityManager: SecurityManager;
  private networkManager: NetworkManager;

  constructor(dockerOptions?: Docker.DockerOptions) {
    this.docker = new Docker(dockerOptions);
    this.securityManager = createSecurityManager();
    this.networkManager = new NetworkManager();
    
    // Start cleanup interval (every 5 minutes)
    this.cleanupInterval = setInterval(() => {
      void this.cleanup();
    }, 5 * 60 * 1000);
  }

  async createContainer(config: ContainerConfig): Promise<string> {
    try {
      // Security validation
      const securityViolations = this.securityManager.validateSecurityConfig({
        enableNetwork: config.network?.enabled,
        maxMemoryBytes: config.resources?.memory,
        maxExecutionTimeMs: config.timeoutMs
      });

      if (securityViolations.length > 0) {
        const criticalViolations = securityViolations.filter(v => v.severity === 'critical' || v.severity === 'high');
        if (criticalViolations.length > 0) {
          throw new Error(`Security violations detected: ${criticalViolations.map(v => v.message).join(', ')}`);
        }
      }

      // Ensure image is available
      await this.ensureImage(config.image);

      // Generate secure temporary directory
      const tempDir = this.securityManager.generateSecureTempDir();

      // Sanitize environment variables
      const sanitizedEnv = this.securityManager.sanitizeEnvironmentVariables(config.env || {});

      // Set up network policy
      const networkPolicy = config.network?.enabled 
        ? NETWORK_POLICIES.PACKAGE_MANAGER 
        : NETWORK_POLICIES.ISOLATED;
      
      // Generate network configuration
      const networkConfig = this.networkManager.generateDockerNetworkConfig(tempDir);

      // Build Docker container configuration
      const containerConfig: Docker.ContainerCreateOptions = {
        Image: config.image,
        WorkingDir: config.workingDir || '/workspace',
        Env: this.buildEnvironmentArray(sanitizedEnv),
        HostConfig: {
          Memory: config.resources?.memory || 512 * 1024 * 1024, // 512MB default
          CpuQuota: config.resources?.cpuLimit ? Math.floor(config.resources.cpuLimit * 100000) : 100000,
          CpuPeriod: 100000,
          ...networkConfig,
          ReadonlyRootfs: false,
          Tmpfs: {
            '/tmp': 'rw,noexec,nosuid,size=100m',
            [`/var/tmp/${tempDir}`]: 'rw,noexec,nosuid,size=100m'
          },
          Ulimits: [
            { Name: 'nofile', Soft: 1024, Hard: 1024 },
            { Name: 'nproc', Soft: 512, Hard: 512 },
            { Name: 'fsize', Soft: config.resources?.diskLimit || 1024 * 1024 * 1024, Hard: config.resources?.diskLimit || 1024 * 1024 * 1024 }
          ],
          Binds: config.volumes?.map(v => `${v.hostPath}:${v.containerPath}:${v.mode}`) || [],
          // Security options
          SecurityOpt: [
            'no-new-privileges:true',
            'seccomp:unconfined' // Allow for now, could be restricted further
          ],
          CapDrop: ['ALL'], // Drop all capabilities
          CapAdd: ['CHOWN', 'DAC_OVERRIDE', 'FOWNER', 'SETGID', 'SETUID'], // Add only necessary capabilities
          User: '1000:1000' // Run as non-root user
        },
        AttachStdout: true,
        AttachStderr: true,
        AttachStdin: true,
        OpenStdin: true,
        StdinOnce: false,
        Tty: false,
        Labels: {
          'forge.service': 'sandbox-runner',
          'forge.created': new Date().toISOString(),
          'forge.temp-dir': tempDir,
          'forge.network-policy': config.network?.enabled ? 'enabled' : 'disabled'
        }
      };

      // Add disk limit if specified
      if (config.resources?.diskLimit) {
        containerConfig.HostConfig!.StorageOpt = {
          size: `${Math.floor(config.resources.diskLimit / (1024 * 1024))}m`
        };
      }

      const container = await this.docker.createContainer(containerConfig);
      const containerId = container.id;

      // Store container reference
      this.activeContainers.set(containerId, container);

      // Set network policy for the container
      this.networkManager.setPolicy(containerId, networkPolicy);

      // Start the container
      await container.start();

      return containerId;
    } catch (error) {
      throw new Error(`Failed to create container: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async executeCommand(containerId: string, command: string[], input?: string): Promise<ContainerResult> {
    const container = this.activeContainers.get(containerId);
    if (!container) {
      throw new Error(`Container ${containerId} not found`);
    }

    // Validate command for security issues
    const commandViolations = this.securityManager.validateCommand(command);
    const criticalViolations = commandViolations.filter(v => v.severity === 'critical' || v.severity === 'high');
    
    if (criticalViolations.length > 0) {
      throw new Error(`Command security violations: ${criticalViolations.map(v => v.message).join(', ')}`);
    }

    // Sanitize input if provided
    let sanitizedInput = input;
    if (input) {
      const sanitizedResult = this.securityManager.sanitizeContent(input);
      sanitizedInput = sanitizedResult.content;
      
      if (sanitizedResult.hasSecrets) {
        console.warn(`Secrets detected in command input for container ${containerId}`);
      }
    }

    const startTime = Date.now();

    try {
      // Create exec instance
      const exec = await container.exec({
        Cmd: command,
        AttachStdout: true,
        AttachStderr: true,
        AttachStdin: !!sanitizedInput,
        User: '1000:1000' // Ensure non-root execution
      });

      // Start execution
      const stream = await exec.start({
        hijack: true,
        stdin: !!sanitizedInput
      });

      // Handle input if provided
      if (sanitizedInput) {
        stream.write(sanitizedInput);
        stream.end();
      }

      // Collect output
      const { stdout, stderr } = await this.collectOutput(stream);

      // Get execution info
      const inspectResult = await exec.inspect();
      const exitCode = inspectResult.ExitCode || 0;

      const executionTimeMs = Date.now() - startTime;

      // Get resource usage (basic implementation)
      const resourceUsage = await this.getResourceUsage(container);

      // Sanitize output to remove any secrets
      const sanitizedStdout = this.securityManager.sanitizeContent(stdout);
      const sanitizedStderr = this.securityManager.sanitizeContent(stderr);

      return {
        exitCode,
        stdout: sanitizedStdout.content,
        stderr: sanitizedStderr.content,
        executionTimeMs,
        resourceUsage
      };
    } catch (error) {
      throw new Error(`Failed to execute command: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async destroyContainer(containerId: string): Promise<void> {
    const container = this.activeContainers.get(containerId);
    if (!container) {
      return; // Already destroyed or never existed
    }

    try {
      // Stop container if running
      try {
        await container.stop({ t: 5 }); // 5 second timeout
      } catch (error) {
        // Container might already be stopped
      }

      // Remove container
      await container.remove({ force: true });

      // Clean up network manager resources
      this.networkManager.cleanup(containerId);

      // Remove from active containers
      this.activeContainers.delete(containerId);
    } catch (error) {
      throw new Error(`Failed to destroy container: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async listContainers(): Promise<ContainerInfo[]> {
    const containers: ContainerInfo[] = [];

    for (const [id, container] of this.activeContainers) {
      try {
        const info = await container.inspect();
        
        containers.push({
          id,
          status: this.mapDockerStatus(info.State.Status),
          createdAt: new Date(info.Created),
          image: info.Config.Image,
          resources: {
            memory: info.HostConfig.Memory || undefined,
            cpuLimit: info.HostConfig.CpuQuota ? info.HostConfig.CpuQuota / 100000 : undefined,
            diskLimit: undefined // Docker doesn't expose this easily
          }
        });
      } catch (error) {
        // Container might have been removed externally
        this.activeContainers.delete(id);
      }
    }

    return containers;
  }

  async getContainerLogs(containerId: string): Promise<{ stdout: string; stderr: string }> {
    const container = this.activeContainers.get(containerId);
    if (!container) {
      throw new Error(`Container ${containerId} not found`);
    }

    try {
      const stream = await container.logs({
        stdout: true,
        stderr: true,
        timestamps: false,
        follow: true
      });

      return this.collectOutput(stream);
    } catch (error) {
      throw new Error(`Failed to get container logs: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async copyFilesToContainer(containerId: string, files: FileInput[]): Promise<void> {
    const container = this.activeContainers.get(containerId);
    if (!container) {
      throw new Error(`Container ${containerId} not found`);
    }

    try {
      // Validate file paths for security
      const filePaths = files.map(f => f.path);
      const pathViolations = this.securityManager.validateFilePaths(filePaths);
      const criticalPathViolations = pathViolations.filter(v => v.severity === 'critical' || v.severity === 'high');
      
      if (criticalPathViolations.length > 0) {
        throw new Error(`File path security violations: ${criticalPathViolations.map(v => v.message).join(', ')}`);
      }

      // Create tar stream with sanitized files
      const pack = tar.pack();
      
      for (const file of files) {
        // Sanitize file content
        const sanitizedResult = this.securityManager.sanitizeContent(file.content, file.path);
        
        if (sanitizedResult.hasSecrets) {
          console.warn(`Secrets detected in file ${file.path} for container ${containerId}`);
        }

        pack.entry({ 
          name: file.path, 
          mode: file.mode || 0o644 
        }, sanitizedResult.content);
      }
      
      pack.finalize();

      // Copy to container
      await container.putArchive(pack, { path: '/' });
    } catch (error) {
      throw new Error(`Failed to copy files to container: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async copyFilesFromContainer(containerId: string, paths: string[]): Promise<Record<string, string>> {
    const container = this.activeContainers.get(containerId);
    if (!container) {
      throw new Error(`Container ${containerId} not found`);
    }

    const result: Record<string, string> = {};

    try {
      for (const path of paths) {
        try {
          const stream = await container.getArchive({ path });
          const extract = tar.extract();
          
          await new Promise<void>((resolve, reject) => {
            extract.on('entry', (header, stream, next) => {
              if (header.type === 'file') {
                const chunks: Buffer[] = [];
                stream.on('data', chunk => chunks.push(chunk));
                stream.on('end', () => {
                  result[path] = Buffer.concat(chunks).toString('utf8');
                  next();
                });
              } else {
                stream.resume();
                next();
              }
            });

            extract.on('finish', resolve);
            extract.on('error', reject);
            
            stream.pipe(extract);
          });
        } catch (error) {
          // File might not exist, skip it
          console.warn(`Failed to copy file ${path}: ${error}`);
        }
      }

      return result;
    } catch (error) {
      throw new Error(`Failed to copy files from container: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async cleanup(): Promise<void> {
    const now = Date.now();
    const maxAge = 30 * 60 * 1000; // 30 minutes

    for (const [id, container] of this.activeContainers) {
      try {
        const info = await container.inspect();
        const createdAt = new Date(info.Created).getTime();
        
        // Remove containers older than maxAge or in exited state
        if (now - createdAt > maxAge || info.State.Status === 'exited') {
          await this.destroyContainer(id);
        }
      } catch (error) {
        // Container might have been removed externally
        this.activeContainers.delete(id);
      }
    }
  }

  /**
   * Cleanup resources when shutting down
   */
  async shutdown(): Promise<void> {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
    }

    // Destroy all active containers
    const containerIds = Array.from(this.activeContainers.keys());
    await Promise.all(containerIds.map(id => this.destroyContainer(id)));
  }

  private async ensureImage(image: string): Promise<void> {
    try {
      await this.docker.getImage(image).inspect();
    } catch (error) {
      // Image doesn't exist, try to pull it
      console.log(`Pulling image: ${image}`);
      
      const stream = await this.docker.pull(image);
      
      await new Promise<void>((resolve, reject) => {
        this.docker.modem.followProgress(stream, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });
    }
  }

  private buildEnvironmentArray(env?: Record<string, string>): string[] {
    if (!env) return [];
    
    return Object.entries(env).map(([key, value]) => `${key}=${value}`);
  }

  private async collectOutput(stream: NodeJS.ReadableStream): Promise<{ stdout: string; stderr: string }> {
    return new Promise((resolve, reject) => {
      const stdout: Buffer[] = [];
      const stderr: Buffer[] = [];

      stream.on('data', (chunk: Buffer) => {
        // Docker multiplexes stdout/stderr in a single stream
        // First 8 bytes are header: [STREAM_TYPE, 0, 0, 0, SIZE1, SIZE2, SIZE3, SIZE4]
        if (chunk.length >= 8) {
          const streamType = chunk[0];
          const size = chunk.readUInt32BE(4);
          const data = chunk.slice(8, 8 + size);

          if (streamType === 1) {
            stdout.push(data);
          } else if (streamType === 2) {
            stderr.push(data);
          }
        }
      });

      stream.on('end', () => {
        resolve({
          stdout: Buffer.concat(stdout).toString('utf8'),
          stderr: Buffer.concat(stderr).toString('utf8')
        });
      });

      stream.on('error', reject);
    });
  }

  private async getResourceUsage(container: Docker.Container): Promise<ResourceUsage> {
    try {
      const stats = await container.stats({ stream: false });
      
      return {
        peakMemoryBytes: stats.memory_stats?.max_usage || 0,
        cpuTimeMs: this.calculateCpuTime(stats.cpu_stats, stats.precpu_stats),
        diskIOBytes: this.calculateDiskIO(stats.blkio_stats)
      };
    } catch (error) {
      // Return empty stats if we can't get them
      return {
        peakMemoryBytes: 0,
        cpuTimeMs: 0,
        diskIOBytes: 0
      };
    }
  }

  private calculateCpuTime(cpuStats: any, preCpuStats: any): number {
    if (!cpuStats?.cpu_usage || !preCpuStats?.cpu_usage) return 0;
    
    const cpuDelta = cpuStats.cpu_usage.total_usage - preCpuStats.cpu_usage.total_usage;
    return cpuDelta / 1000000; // Convert nanoseconds to milliseconds
  }

  private calculateDiskIO(blkioStats: any): number {
    if (!blkioStats?.io_service_bytes_recursive) return 0;
    
    return blkioStats.io_service_bytes_recursive.reduce((total: number, stat: any) => {
      return total + (stat.value || 0);
    }, 0);
  }

  private mapDockerStatus(status: string): ContainerStatus {
    switch (status) {
      case 'created': return 'created';
      case 'running': return 'running';
      case 'exited': return 'exited';
      default: return 'error';
    }
  }
}
