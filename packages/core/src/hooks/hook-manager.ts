/**
 * Hook Manager - Registration and configuration management for hooks
 */

import { EventEmitter } from 'events';
import { readFile, writeFile, mkdir } from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import { Hook, HookAction, HookGuardrails, HookTrigger } from './types.js';

export interface HookManagerConfig {
  configPath: string;
  autoSave?: boolean;
  validateHooks?: boolean;
}

export interface HookTemplate {
  name: string;
  description: string;
  trigger: Partial<HookTrigger>;
  actions: Partial<HookAction>[];
  guardrails: Partial<HookGuardrails>;
}

export class HookManager extends EventEmitter {
  private config: HookManagerConfig;
  private hooks: Map<string, Hook> = new Map();
  private templates: Map<string, HookTemplate> = new Map();

  constructor(config: HookManagerConfig) {
    super();
    this.config = {
      autoSave: true,
      validateHooks: true,
      ...config
    };

    this.initializeTemplates();
  }

  /**
   * Initialize built-in hook templates
   */
  private initializeTemplates(): void {
    const templates: HookTemplate[] = [
      {
        name: 'test-generator',
        description: 'Generate tests when new code is added',
        trigger: {
          event: 'file_change',
          conditions: [
            {
              type: 'file_pattern',
              pattern: '**/*.{ts,js,py}',
              operator: 'matches'
            }
          ]
        },
        actions: [
          {
            type: 'generate_tests',
            config: {
              testFramework: 'auto-detect',
              coverage: 'basic'
            }
          }
        ],
        guardrails: {
          maxDiffSize: 1000,
          requireApproval: true,
          maxExecutionTime: 300000 // 5 minutes
        }
      },
      {
        name: 'doc-updater',
        description: 'Update documentation when API changes',
        trigger: {
          event: 'file_change',
          conditions: [
            {
              type: 'file_pattern',
              pattern: '**/api/**/*.{ts,js}',
              operator: 'matches'
            }
          ]
        },
        actions: [
          {
            type: 'update_docs',
            config: {
              docFormat: 'markdown',
              includeExamples: true
            }
          }
        ],
        guardrails: {
          maxDiffSize: 2000,
          requireApproval: false,
          maxExecutionTime: 180000 // 3 minutes
        }
      },
      {
        name: 'type-fixer',
        description: 'Fix TypeScript type errors automatically',
        trigger: {
          event: 'build_failure',
          conditions: [
            {
              type: 'custom',
              pattern: 'typescript-error',
              operator: 'contains'
            }
          ]
        },
        actions: [
          {
            type: 'fix_types',
            config: {
              strictMode: false,
              preserveExisting: true
            }
          }
        ],
        guardrails: {
          maxDiffSize: 500,
          requireApproval: true,
          maxExecutionTime: 120000 // 2 minutes
        }
      }
    ];

    templates.forEach(template => {
      this.templates.set(template.name, template);
    });
  }

  /**
   * Load hooks from configuration file
   */
  async loadHooks(): Promise<void> {
    try {
      if (!existsSync(this.config.configPath)) {
        await this.saveHooks(); // Create empty config file
        return;
      }

      const configData = await readFile(this.config.configPath, 'utf8');
      const config = JSON.parse(configData);

      if (config.hooks && Array.isArray(config.hooks)) {
        for (const hookData of config.hooks) {
          const hook = this.deserializeHook(hookData);
          if (this.config.validateHooks && !this.validateHook(hook)) {
            this.emit('hook-validation-failed', hook);
            continue;
          }
          this.hooks.set(hook.id, hook);
        }
      }

      this.emit('hooks-loaded', this.hooks.size);
    } catch (error) {
      this.emit('error', new Error(`Failed to load hooks: ${error}`));
    }
  }

  /**
   * Save hooks to configuration file
   */
  async saveHooks(): Promise<void> {
    try {
      const configDir = path.dirname(this.config.configPath);
      if (!existsSync(configDir)) {
        await mkdir(configDir, { recursive: true });
      }

      const config = {
        version: '1.0.0',
        hooks: Array.from(this.hooks.values()).map(hook => this.serializeHook(hook))
      };

      await writeFile(this.config.configPath, JSON.stringify(config, null, 2));
      this.emit('hooks-saved', this.hooks.size);
    } catch (error) {
      this.emit('error', new Error(`Failed to save hooks: ${error}`));
    }
  }

  /**
   * Create a new hook
   */
  async createHook(hookData: Omit<Hook, 'id' | 'createdAt' | 'updatedAt'>): Promise<Hook> {
    const hook: Hook = {
      ...hookData,
      id: this.generateHookId(),
      createdAt: new Date(),
      updatedAt: new Date()
    };

    if (this.config.validateHooks && !this.validateHook(hook)) {
      throw new Error('Hook validation failed');
    }

    this.hooks.set(hook.id, hook);

    if (this.config.autoSave) {
      await this.saveHooks();
    }

    this.emit('hook-created', hook);
    return hook;
  }

  /**
   * Create hook from template
   */
  async createHookFromTemplate(
    templateName: string,
    customizations: Partial<Hook> = {}
  ): Promise<Hook> {
    const template = this.templates.get(templateName);
    if (!template) {
      throw new Error(`Template '${templateName}' not found`);
    }

    const hookData: Omit<Hook, 'id' | 'createdAt' | 'updatedAt'> = {
      name: customizations.name || template.name,
      description: customizations.description || template.description,
      trigger: {
        event: template.trigger.event!,
        conditions: template.trigger.conditions || [],
        debounceMs: template.trigger.debounceMs || 1000
      },
      actions: template.actions.map((action, index) => ({
        id: `action-${index}`,
        type: action.type!,
        config: action.config || {},
        timeout: action.timeout || 300000,
        retries: action.retries || 1
      })),
      guardrails: {
        maxDiffSize: template.guardrails.maxDiffSize || 1000,
        requireApproval: template.guardrails.requireApproval ?? true,
        allowedPaths: template.guardrails.allowedPaths || ['**/*'],
        blockedPaths: template.guardrails.blockedPaths || [],
        maxExecutionTime: template.guardrails.maxExecutionTime || 300000
      },
      enabled: customizations.enabled ?? true,
      ...customizations
    };

    return this.createHook(hookData);
  }

  /**
   * Update an existing hook
   */
  async updateHook(hookId: string, updates: Partial<Hook>): Promise<Hook> {
    const existingHook = this.hooks.get(hookId);
    if (!existingHook) {
      throw new Error(`Hook '${hookId}' not found`);
    }

    const updatedHook: Hook = {
      ...existingHook,
      ...updates,
      id: hookId, // Ensure ID doesn't change
      updatedAt: new Date()
    };

    if (this.config.validateHooks && !this.validateHook(updatedHook)) {
      throw new Error('Hook validation failed');
    }

    this.hooks.set(hookId, updatedHook);

    if (this.config.autoSave) {
      await this.saveHooks();
    }

    this.emit('hook-updated', updatedHook);
    return updatedHook;
  }

  /**
   * Delete a hook
   */
  async deleteHook(hookId: string): Promise<boolean> {
    const hook = this.hooks.get(hookId);
    if (!hook) {
      return false;
    }

    this.hooks.delete(hookId);

    if (this.config.autoSave) {
      await this.saveHooks();
    }

    this.emit('hook-deleted', hookId);
    return true;
  }

  /**
   * Get all hooks
   */
  getHooks(): Hook[] {
    return Array.from(this.hooks.values());
  }

  /**
   * Get a specific hook
   */
  getHook(hookId: string): Hook | undefined {
    return this.hooks.get(hookId);
  }

  /**
   * Get enabled hooks
   */
  getEnabledHooks(): Hook[] {
    return Array.from(this.hooks.values()).filter(hook => hook.enabled);
  }

  /**
   * Get available templates
   */
  getTemplates(): HookTemplate[] {
    return Array.from(this.templates.values());
  }

  /**
   * Enable/disable a hook
   */
  async toggleHook(hookId: string, enabled: boolean): Promise<boolean> {
    const hook = this.hooks.get(hookId);
    if (!hook) {
      return false;
    }

    await this.updateHook(hookId, { enabled });
    return true;
  }

  /**
   * Validate a hook configuration
   */
  private validateHook(hook: Hook): boolean {
    try {
      // Basic validation
      if (!hook.id || !hook.name || !hook.trigger || !hook.actions || !hook.guardrails) {
        return false;
      }

      // Validate trigger
      if (!hook.trigger.event || !Array.isArray(hook.trigger.conditions)) {
        return false;
      }

      // Validate actions
      if (!Array.isArray(hook.actions) || hook.actions.length === 0) {
        return false;
      }

      for (const action of hook.actions) {
        if (!action.id || !action.type) {
          return false;
        }
      }

      // Validate guardrails
      const guardrails = hook.guardrails;
      if (typeof guardrails.maxDiffSize !== 'number' || guardrails.maxDiffSize <= 0) {
        return false;
      }

      if (typeof guardrails.requireApproval !== 'boolean') {
        return false;
      }

      return true;
    } catch {
      return false;
    }
  }

  /**
   * Generate a unique hook ID
   */
  private generateHookId(): string {
    return `hook-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Serialize hook for storage
   */
  private serializeHook(hook: Hook): any {
    return {
      ...hook,
      createdAt: hook.createdAt.toISOString(),
      updatedAt: hook.updatedAt.toISOString()
    };
  }

  /**
   * Deserialize hook from storage
   */
  private deserializeHook(data: any): Hook {
    return {
      ...data,
      createdAt: new Date(data.createdAt),
      updatedAt: new Date(data.updatedAt)
    };
  }

  /**
   * Clean up resources
   */
  async destroy(): Promise<void> {
    if (this.config.autoSave && this.hooks.size > 0) {
      await this.saveHooks();
    }
    
    this.hooks.clear();
    this.templates.clear();
    this.removeAllListeners();
  }
}