/**
 * Tests for language configurations
 */

import { describe, it, expect } from 'vitest';
import {
  getLanguageConfig,
  getContainerImage,
  getDefaultResources,
  getSupportedLanguages,
  LANGUAGE_CONFIGS
} from './language-configs.js';

describe('Language Configurations', () => {
  describe('getLanguageConfig', () => {
    it('should return config for supported languages', () => {
      const tsConfig = getLanguageConfig('typescript');
      expect(tsConfig).toBeDefined();
      expect(tsConfig?.language).toBe('typescript');
      expect(tsConfig?.defaultImage).toBe('node:20-alpine');
    });

    it('should return config case-insensitively', () => {
      const config1 = getLanguageConfig('TypeScript');
      const config2 = getLanguageConfig('TYPESCRIPT');
      const config3 = getLanguageConfig('typescript');

      expect(config1).toEqual(config2);
      expect(config2).toEqual(config3);
    });

    it('should return undefined for unsupported languages', () => {
      const config = getLanguageConfig('unsupported');
      expect(config).toBeUndefined();
    });
  });

  describe('getContainerImage', () => {
    it('should return default image for language without framework', () => {
      const image = getContainerImage('typescript');
      expect(image).toBe('node:20-alpine');
    });

    it('should return framework-specific image when available', () => {
      const image = getContainerImage('python', 'django');
      expect(image).toBe('python:3.11-alpine');
    });

    it('should return default image for unknown framework', () => {
      const image = getContainerImage('typescript', 'unknown-framework');
      expect(image).toBe('node:20-alpine');
    });

    it('should throw error for unsupported language', () => {
      expect(() => getContainerImage('unsupported')).toThrow('Unsupported language: unsupported');
    });
  });

  describe('getDefaultResources', () => {
    it('should return language-specific resources', () => {
      const resources = getDefaultResources('java');
      expect(resources.memory).toBe(1024 * 1024 * 1024); // 1GB for Java
      expect(resources.cpuLimit).toBe(1.0);
    });

    it('should return fallback resources for unsupported language', () => {
      const resources = getDefaultResources('unsupported');
      expect(resources.memory).toBe(512 * 1024 * 1024); // 512MB fallback
      expect(resources.cpuLimit).toBe(1.0);
      expect(resources.diskLimit).toBe(1024 * 1024 * 1024); // 1GB fallback
    });

    it('should return appropriate resources for memory-intensive languages', () => {
      const rustResources = getDefaultResources('rust');
      const goResources = getDefaultResources('go');

      expect(rustResources.memory).toBeGreaterThan(goResources.memory!);
      expect(rustResources.cpuLimit).toBe(2.0); // Rust needs more CPU for compilation
    });
  });

  describe('getSupportedLanguages', () => {
    it('should return all supported languages', () => {
      const languages = getSupportedLanguages();
      
      expect(languages).toContain('typescript');
      expect(languages).toContain('javascript');
      expect(languages).toContain('python');
      expect(languages).toContain('java');
      expect(languages).toContain('go');
      expect(languages).toContain('rust');
      expect(languages).toContain('php');
      expect(languages).toContain('ruby');
      expect(languages).toContain('csharp');
    });

    it('should return array with expected length', () => {
      const languages = getSupportedLanguages();
      expect(languages.length).toBe(Object.keys(LANGUAGE_CONFIGS).length);
    });
  });

  describe('LANGUAGE_CONFIGS', () => {
    it('should have consistent structure for all languages', () => {
      Object.entries(LANGUAGE_CONFIGS).forEach(([key, config]) => {
        expect(config.language).toBe(key);
        expect(config.defaultImage).toBeDefined();
        expect(typeof config.defaultImage).toBe('string');
        expect(config.frameworks).toBeDefined();
        expect(typeof config.frameworks).toBe('object');
        expect(config.defaultResources).toBeDefined();
        expect(config.defaultResources.memory).toBeGreaterThan(0);
        expect(config.defaultResources.cpuLimit).toBeGreaterThan(0);
        expect(config.defaultResources.diskLimit).toBeGreaterThan(0);
      });
    });

    it('should have valid Docker images', () => {
      Object.values(LANGUAGE_CONFIGS).forEach(config => {
        // Basic validation that image names look reasonable
        expect(config.defaultImage).toMatch(/^[a-z0-9._/-]+:[a-z0-9._-]+$/i);
        
        Object.values(config.frameworks).forEach(image => {
          expect(image).toMatch(/^[a-z0-9._/-]+:[a-z0-9._-]+$/i);
        });
      });
    });

    it('should have reasonable resource limits', () => {
      Object.values(LANGUAGE_CONFIGS).forEach(config => {
        const { memory, cpuLimit, diskLimit } = config.defaultResources;
        
        // Memory should be between 128MB and 4GB
        expect(memory).toBeGreaterThanOrEqual(128 * 1024 * 1024);
        expect(memory).toBeLessThanOrEqual(4 * 1024 * 1024 * 1024);
        
        // CPU limit should be between 0.5 and 4.0
        expect(cpuLimit).toBeGreaterThanOrEqual(0.5);
        expect(cpuLimit).toBeLessThanOrEqual(4.0);
        
        // Disk limit should be between 256MB and 8GB
        expect(diskLimit).toBeGreaterThanOrEqual(256 * 1024 * 1024);
        expect(diskLimit).toBeLessThanOrEqual(8 * 1024 * 1024 * 1024);
      });
    });

    it('should have appropriate frameworks for each language', () => {
      // TypeScript/JavaScript should have web frameworks
      expect(LANGUAGE_CONFIGS.typescript.frameworks).toHaveProperty('react');
      expect(LANGUAGE_CONFIGS.typescript.frameworks).toHaveProperty('express');
      expect(LANGUAGE_CONFIGS.javascript.frameworks).toHaveProperty('vue');

      // Python should have web and testing frameworks
      expect(LANGUAGE_CONFIGS.python.frameworks).toHaveProperty('django');
      expect(LANGUAGE_CONFIGS.python.frameworks).toHaveProperty('flask');
      expect(LANGUAGE_CONFIGS.python.frameworks).toHaveProperty('pytest');

      // Java should have build tools and frameworks
      expect(LANGUAGE_CONFIGS.java.frameworks).toHaveProperty('spring');
      expect(LANGUAGE_CONFIGS.java.frameworks).toHaveProperty('maven');
      expect(LANGUAGE_CONFIGS.java.frameworks).toHaveProperty('gradle');

      // Go should have web frameworks
      expect(LANGUAGE_CONFIGS.go.frameworks).toHaveProperty('gin');
      expect(LANGUAGE_CONFIGS.go.frameworks).toHaveProperty('echo');
    });
  });
});