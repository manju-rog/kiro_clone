import { createLogger } from '../utils/logger';

export interface OrchestratorConfig {
  server: {
    port: number;
    host: string;
  };
  grpc: {
    port: number;
  };
  cors: {
    origins: string[];
  };
  rateLimit: {
    max: number;
    timeWindow: string;
  };
  logging: {
    enabled: boolean;
    level: string;
  };
  session: {
    maxSessions: number;
    sessionTimeout: number;
    cleanupInterval: number;
  };
  redis: {
    host: string;
    port: number;
    password?: string;
  };
}

export class ConfigManager {
  private config: OrchestratorConfig;
  private logger = createLogger('config-manager');

  constructor() {
    this.config = this.loadConfig();
    this.logger.info('Configuration loaded');
  }

  private loadConfig(): OrchestratorConfig {
    const defaultConfig: OrchestratorConfig = {
      server: {
        port: parseInt(process.env['PORT'] || '3030', 10),
        host: process.env['HOST'] || '0.0.0.0',
      },
      grpc: {
        port: parseInt(process.env['GRPC_PORT'] || '50051', 10),
      },
      cors: {
        origins: process.env['CORS_ORIGINS']?.split(',') || ['http://localhost:3000'],
      },
      rateLimit: {
        max: parseInt(process.env['RATE_LIMIT_MAX'] || '100', 10),
        timeWindow: process.env['RATE_LIMIT_WINDOW'] || '1 minute',
      },
      logging: {
        enabled: process.env['LOGGING_ENABLED'] !== 'false',
        level: process.env['LOG_LEVEL'] || 'info',
      },
      session: {
        maxSessions: parseInt(process.env['MAX_SESSIONS'] || '1000', 10),
        sessionTimeout: parseInt(process.env['SESSION_TIMEOUT'] || '1800000', 10), // 30 minutes
        cleanupInterval: parseInt(process.env['CLEANUP_INTERVAL'] || '300000', 10), // 5 minutes
      },
      redis: {
        host: process.env['REDIS_HOST'] || 'localhost',
        port: parseInt(process.env['REDIS_PORT'] || '6379', 10),
        ...(process.env['REDIS_PASSWORD'] ? { password: process.env['REDIS_PASSWORD'] as string } : {}),
      },
    };

    return defaultConfig;
  }

  get<T>(path: string, defaultValue?: T): T {
    const keys = path.split('.');
    let current: any = this.config;

    for (const key of keys) {
      if (current && typeof current === 'object' && key in current) {
        current = current[key];
      } else {
        return defaultValue as T;
      }
    }

    return current as T;
  }

  set(path: string, value: any): void {
    const keys = path.split('.');
    let current: Record<string, any> = this.config as unknown as Record<string, any>;

    for (let i = 0; i < keys.length - 1; i++) {
      const key = keys[i]!;
      if (!(key in current) || typeof current[key] !== 'object') {
        (current as any)[key] = {};
      }
      current = current[key] as Record<string, any>;
    }

    const lastKey = keys[keys.length - 1]!;
    current[lastKey] = value;
  }

  getAll(): OrchestratorConfig {
    return { ...this.config };
  }
}
