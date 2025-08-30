import * as vscode from 'vscode';
import { ConfigurationManager } from '../core/configuration-manager';

export interface CreateSpecResult {
  success: boolean;
  specName?: string;
  error?: string;
}

export interface ExecuteTaskResult {
  success: boolean;
  result?: any;
  error?: string;
}

export interface ChatResponse {
  message: string;
  context?: any;
  metadata?: {
    tokens?: number;
    cost?: number;
    model?: string;
    duration?: number;
  };
}

export interface SpecInfo {
  name: string;
  description: string;
  path: string;
  status: string;
}

export class OrchestratorClient implements vscode.Disposable {
  private baseUrl: string;
  private disposables: vscode.Disposable[] = [];

  constructor(private configManager: ConfigurationManager) {
    this.baseUrl = this.configManager.getOrchestratorUrl();
  }

  async initialize(): Promise<void> {
    // Test connection to orchestrator
    try {
      await this.healthCheck();
      console.log('Connected to Forge orchestrator');
    } catch (error) {
      console.warn('Could not connect to Forge orchestrator:', error);
      vscode.window.showWarningMessage(
        'Could not connect to Forge orchestrator. Some features may not be available.',
        'Check Configuration'
      ).then((selection) => {
        if (selection === 'Check Configuration') {
          vscode.commands.executeCommand('workbench.action.openSettings', 'forge.orchestrator');
        }
      });
    }
  }

  updateConfiguration(): void {
    this.baseUrl = this.configManager.getOrchestratorUrl();
  }

  getWebSocketUrl(): string {
    return this.baseUrl.replace('http', 'ws') + '/ws';
  }

  async healthCheck(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/health`);
      return response.ok;
    } catch (error) {
      throw new Error(`Health check failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  async createSpec(prompt: string): Promise<CreateSpecResult> {
    try {
      const response = await fetch(`${this.baseUrl}/api/specs`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ prompt })
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const result = await response.json();
      return {
        success: true,
        specName: result.specName
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }

  async listSpecs(): Promise<SpecInfo[]> {
    try {
      const response = await fetch(`${this.baseUrl}/api/specs`);
      
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error listing specs:', error);
      return [];
    }
  }

  async executeTask(taskId: string): Promise<ExecuteTaskResult> {
    try {
      const response = await fetch(`${this.baseUrl}/api/tasks/${taskId}/execute`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        }
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const result = await response.json();
      return {
        success: true,
        result
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }

  async sendChatMessage(message: string, context?: any): Promise<ChatResponse> {
    try {
      const response = await fetch(`${this.baseUrl}/api/v1/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ message, context })
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      throw new Error(`Chat request failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  async getTelemetryData(): Promise<any> {
    try {
      const response = await fetch(`${this.baseUrl}/api/telemetry`);
      
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error getting telemetry data:', error);
      return null;
    }
  }

  async getHooks(): Promise<any[]> {
    try {
      const response = await fetch(`${this.baseUrl}/api/hooks`);
      
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error getting hooks:', error);
      return [];
    }
  }

  async createDemoTodo(): Promise<{ success: boolean; patchId?: string; error?: string }> {
    try {
      const response = await fetch(`${this.baseUrl}/api/demo/todo`, { method: 'POST' });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      const result = await response.json();
      return { success: true, patchId: result.patchId };
    } catch (error) {
      console.error('Error creating demo todo:', error);
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  async createHook(hook: { name: string; trigger: any; action: any }): Promise<{ success: boolean; hook?: any; error?: string }> {
    try {
      const response = await fetch(`${this.baseUrl}/api/hooks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(hook)
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      const created = await response.json();
      return { success: true, hook: created };
    } catch (error) {
      console.error('Error creating hook:', error);
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  async testHook(hookId: string): Promise<{ success: boolean; result?: any; error?: string }> {
    try {
      const response = await fetch(`${this.baseUrl}/api/hooks/${hookId}/test`, { method: 'POST' });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      const result = await response.json();
      return { success: true, result };
    } catch (error) {
      console.error('Error testing hook:', error);
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  async getHookHistory(hookId: string): Promise<any[]> {
    try {
      const response = await fetch(`${this.baseUrl}/api/hooks/${hookId}/history`);
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      return await response.json();
    } catch (error) {
      console.error('Error getting hook history:', error);
      return [];
    }
  }

  // Diff viewer methods
  async getPendingPatches(): Promise<any[]> {
    try {
      const response = await fetch(`${this.baseUrl}/api/patches/pending`);
      
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const result = await response.json();
      return result.patches || [];
    } catch (error) {
      console.error('Failed to get pending patches:', error);
      return [];
    }
  }

  async approvePatch(patchId: string): Promise<{ success: boolean; error?: string; pullRequestUrl?: string }> {
    try {
      const response = await fetch(`${this.baseUrl}/api/patches/${patchId}/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        }
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const json = await response.json();
      // Normalize to expected shape, prefer server-provided PR URL, else commit.url
      const pullUrl = json.pullRequestUrl || (json.commit && json.commit.url) || undefined;
      return { success: !!json.success, pullRequestUrl: pullUrl };
    } catch (error) {
      console.error('Failed to approve patch:', error);
      return { 
        success: false, 
        error: error instanceof Error ? error.message : 'Unknown error' 
      };
    }
  }

  async rejectPatch(patchId: string, reason?: string): Promise<{ success: boolean; error?: string }> {
    try {
      const response = await fetch(`${this.baseUrl}/api/patches/${patchId}/reject`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ reason })
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Failed to reject patch:', error);
      return { 
        success: false, 
        error: error instanceof Error ? error.message : 'Unknown error' 
      };
    }
  }

  async runPatchTests(patchId: string): Promise<{ success: boolean; testResults?: any[]; error?: string }> {
    try {
      const response = await fetch(`${this.baseUrl}/api/patches/${patchId}/test`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        }
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Failed to run patch tests:', error);
      return { 
        success: false, 
        error: error instanceof Error ? error.message : 'Unknown error' 
      };
    }
  }

  async requestPatchChanges(patchId: string, feedback: string): Promise<{ success: boolean; error?: string }> {
    try {
      const response = await fetch(`${this.baseUrl}/api/patches/${patchId}/request-changes`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ feedback })
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Failed to request patch changes:', error);
      return { 
        success: false, 
        error: error instanceof Error ? error.message : 'Unknown error' 
      };
    }
  }

  dispose(): void {
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
    this.disposables = [];
  }
}
