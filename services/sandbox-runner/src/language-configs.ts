/**
 * Language-specific container configurations
 */

import { LanguageConfig, ResourceLimits } from './types.js';

export const LANGUAGE_CONFIGS: Record<string, LanguageConfig> = {
  typescript: {
    language: 'typescript',
    defaultImage: 'node:20-alpine',
    frameworks: {
      'react': 'node:20-alpine',
      'next': 'node:20-alpine',
      'express': 'node:20-alpine',
      'nestjs': 'node:20-alpine',
      'vue': 'node:20-alpine',
      'angular': 'node:20-alpine'
    },
    defaultResources: {
      memory: 512 * 1024 * 1024, // 512MB
      cpuLimit: 1.0,
      diskLimit: 1024 * 1024 * 1024 // 1GB
    }
  },

  javascript: {
    language: 'javascript',
    defaultImage: 'node:20-alpine',
    frameworks: {
      'react': 'node:20-alpine',
      'next': 'node:20-alpine',
      'express': 'node:20-alpine',
      'vue': 'node:20-alpine'
    },
    defaultResources: {
      memory: 512 * 1024 * 1024,
      cpuLimit: 1.0,
      diskLimit: 1024 * 1024 * 1024
    }
  },

  python: {
    language: 'python',
    defaultImage: 'python:3.11-alpine',
    frameworks: {
      'django': 'python:3.11-alpine',
      'flask': 'python:3.11-alpine',
      'fastapi': 'python:3.11-alpine',
      'pytest': 'python:3.11-alpine',
      'jupyter': 'jupyter/base-notebook:latest'
    },
    defaultResources: {
      memory: 512 * 1024 * 1024,
      cpuLimit: 1.0,
      diskLimit: 1024 * 1024 * 1024
    }
  },

  java: {
    language: 'java',
    defaultImage: 'openjdk:17-alpine',
    frameworks: {
      'spring': 'openjdk:17-alpine',
      'maven': 'maven:3.9-openjdk-17-alpine',
      'gradle': 'gradle:8-jdk17-alpine',
      'junit': 'openjdk:17-alpine'
    },
    defaultResources: {
      memory: 1024 * 1024 * 1024, // 1GB for Java
      cpuLimit: 1.0,
      diskLimit: 2048 * 1024 * 1024 // 2GB
    }
  },

  go: {
    language: 'go',
    defaultImage: 'golang:1.21-alpine',
    frameworks: {
      'gin': 'golang:1.21-alpine',
      'echo': 'golang:1.21-alpine',
      'fiber': 'golang:1.21-alpine',
      'testify': 'golang:1.21-alpine'
    },
    defaultResources: {
      memory: 256 * 1024 * 1024, // 256MB
      cpuLimit: 1.0,
      diskLimit: 512 * 1024 * 1024 // 512MB
    }
  },

  rust: {
    language: 'rust',
    defaultImage: 'rust:1.75-alpine',
    frameworks: {
      'actix': 'rust:1.75-alpine',
      'axum': 'rust:1.75-alpine',
      'tokio': 'rust:1.75-alpine',
      'cargo': 'rust:1.75-alpine'
    },
    defaultResources: {
      memory: 1024 * 1024 * 1024, // 1GB for Rust compilation
      cpuLimit: 2.0,
      diskLimit: 2048 * 1024 * 1024 // 2GB
    }
  },

  php: {
    language: 'php',
    defaultImage: 'php:8.2-alpine',
    frameworks: {
      'laravel': 'php:8.2-alpine',
      'symfony': 'php:8.2-alpine',
      'composer': 'composer:latest',
      'phpunit': 'php:8.2-alpine'
    },
    defaultResources: {
      memory: 256 * 1024 * 1024,
      cpuLimit: 1.0,
      diskLimit: 512 * 1024 * 1024
    }
  },

  ruby: {
    language: 'ruby',
    defaultImage: 'ruby:3.2-alpine',
    frameworks: {
      'rails': 'ruby:3.2-alpine',
      'sinatra': 'ruby:3.2-alpine',
      'rspec': 'ruby:3.2-alpine',
      'bundler': 'ruby:3.2-alpine'
    },
    defaultResources: {
      memory: 512 * 1024 * 1024,
      cpuLimit: 1.0,
      diskLimit: 1024 * 1024 * 1024
    }
  },

  csharp: {
    language: 'csharp',
    defaultImage: 'mcr.microsoft.com/dotnet/sdk:8.0-alpine',
    frameworks: {
      'aspnet': 'mcr.microsoft.com/dotnet/aspnet:8.0-alpine',
      'blazor': 'mcr.microsoft.com/dotnet/sdk:8.0-alpine',
      'xunit': 'mcr.microsoft.com/dotnet/sdk:8.0-alpine',
      'nunit': 'mcr.microsoft.com/dotnet/sdk:8.0-alpine'
    },
    defaultResources: {
      memory: 1024 * 1024 * 1024,
      cpuLimit: 1.0,
      diskLimit: 2048 * 1024 * 1024
    }
  }
};

/**
 * Get language configuration by language name
 */
export function getLanguageConfig(language: string): LanguageConfig | undefined {
  return LANGUAGE_CONFIGS[language.toLowerCase()];
}

/**
 * Get container image for language and framework
 */
export function getContainerImage(language: string, framework?: string): string {
  const config = getLanguageConfig(language);
  if (!config) {
    throw new Error(`Unsupported language: ${language}`);
  }

  if (framework && config.frameworks[framework]) {
    return config.frameworks[framework];
  }

  return config.defaultImage;
}

/**
 * Get default resource limits for language
 */
export function getDefaultResources(language: string): ResourceLimits {
  const config = getLanguageConfig(language);
  if (!config) {
    // Default fallback resources
    return {
      memory: 512 * 1024 * 1024, // 512MB
      cpuLimit: 1.0,
      diskLimit: 1024 * 1024 * 1024 // 1GB
    };
  }

  return config.defaultResources;
}

/**
 * List all supported languages
 */
export function getSupportedLanguages(): string[] {
  return Object.keys(LANGUAGE_CONFIGS);
}
