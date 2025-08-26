import { describe, it, expect } from 'vitest';
import { ForgeConfigSchema } from './schemas/index.js';

describe('Core package', () => {
  it('should validate ForgeConfig schema', () => {
    const validConfig = {
      version: '0.1.0',
      workspaceRoot: '/path/to/workspace',
    };

    const result = ForgeConfigSchema.safeParse(validConfig);
    expect(result.success).toBe(true);
  });

  it('should reject invalid ForgeConfig', () => {
    const invalidConfig = {
      version: 123, // should be string
      workspaceRoot: '/path/to/workspace',
    };

    const result = ForgeConfigSchema.safeParse(invalidConfig);
    expect(result.success).toBe(false);
  });
});
