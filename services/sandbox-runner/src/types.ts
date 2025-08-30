/**
 * Types for sandbox runner container management
 */

export interface ContainerConfig {
  /** Container image to use */
  image: string;
  /** Working directory inside container */
  workingDir?: string;
  /** Environment variables */
  env?: Record<string, string>;
  /** Resource limits */
  resources?: ResourceLimits;
  /** Network configuration */
  network?: NetworkConfig;
  /** Volume mounts */
  volumes?: VolumeMount[];
  /** Timeout in milliseconds */
  timeoutMs?: number;
}

export interface ResourceLimits {
  /** Memory limit in bytes */
  memory?: number;
  /** CPU limit (1.0 = 1 CPU core) */
  cpuLimit?: number;
  /** Disk space limit in bytes */
  diskLimit?: number;
}

export interface NetworkConfig {
  /** Whether to enable network access */
  enabled: boolean;
  /** Allowed outbound hosts (if network enabled) */
  allowedHosts?: string[];
}

export interface VolumeMount {
  /** Host path */
  hostPath: string;
  /** Container path */
  containerPath: string;
  /** Mount mode */
  mode: 'ro' | 'rw';
}

export interface ContainerResult {
  /** Exit code */
  exitCode: number;
  /** Standard output */
  stdout: string;
  /** Standard error */
  stderr: string;
  /** Execution time in milliseconds */
  executionTimeMs: number;
  /** Resource usage */
  resourceUsage?: ResourceUsage;
}

export interface ResourceUsage {
  /** Peak memory usage in bytes */
  peakMemoryBytes: number;
  /** CPU time used in milliseconds */
  cpuTimeMs: number;
  /** Disk I/O bytes */
  diskIOBytes: number;
}

export interface ContainerInfo {
  /** Container ID */
  id: string;
  /** Container status */
  status: ContainerStatus;
  /** Creation time */
  createdAt: Date;
  /** Image used */
  image: string;
  /** Resource limits */
  resources: ResourceLimits;
}

export type ContainerStatus = 'created' | 'running' | 'exited' | 'error';

export interface LanguageConfig {
  /** Programming language */
  language: string;
  /** Default container image */
  defaultImage: string;
  /** Common frameworks and their images */
  frameworks: Record<string, string>;
  /** Default resource limits */
  defaultResources: ResourceLimits;
}

export interface ExecutionRequest {
  /** Command to execute */
  command: string[];
  /** Container configuration */
  config: ContainerConfig;
  /** Input data to pass to container */
  input?: string;
  /** Files to copy into container */
  files?: FileInput[];
}

export interface FileInput {
  /** Path inside container */
  path: string;
  /** File content */
  content: string;
  /** File permissions */
  mode?: number;
}

export interface ContainerManager {
  /** Create and start a container */
  createContainer(config: ContainerConfig): Promise<string>;
  
  /** Execute command in container */
  executeCommand(containerId: string, command: string[], input?: string): Promise<ContainerResult>;
  
  /** Stop and remove container */
  destroyContainer(containerId: string): Promise<void>;
  
  /** List active containers */
  listContainers(): Promise<ContainerInfo[]>;
  
  /** Get container logs */
  getContainerLogs(containerId: string): Promise<{ stdout: string; stderr: string }>;
  
  /** Copy files into container */
  copyFilesToContainer(containerId: string, files: FileInput[]): Promise<void>;
  
  /** Copy files from container */
  copyFilesFromContainer(containerId: string, paths: string[]): Promise<Record<string, string>>;
  
  /** Cleanup old containers */
  cleanup(): Promise<void>;
}