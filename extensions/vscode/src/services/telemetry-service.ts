import * as vscode from 'vscode';
import { ConfigurationManager } from '../core/configuration-manager';

export interface TelemetryEvent {
  event: string;
  properties?: Record<string, any>;
  measurements?: Record<string, number>;
}

export class TelemetryService implements vscode.Disposable {
  private disposables: vscode.Disposable[] = [];
  private sessionId: string;
  private isEnabled: boolean;

  constructor(
    private context: vscode.ExtensionContext,
    private configManager: ConfigurationManager
  ) {
    this.sessionId = this.generateSessionId();
    this.isEnabled = this.configManager.getConfiguration().telemetry.enabled;
  }

  async initialize(): Promise<void> {
    // Track session start
    this.trackEvent('session.started', {
      sessionId: this.sessionId,
      extensionVersion: this.context.extension.packageJSON.version,
      vscodeVersion: vscode.version
    });

    // Monitor configuration changes
    const configWatcher = vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('forge.telemetry.enabled')) {
        this.isEnabled = this.configManager.getConfiguration().telemetry.enabled;
        this.trackEvent('telemetry.toggled', { enabled: this.isEnabled });
      }
    });
    this.disposables.push(configWatcher);
  }

  trackEvent(event: string, properties?: Record<string, any>, measurements?: Record<string, number>): void {
    if (!this.isEnabled) {
      return;
    }

    const telemetryEvent: TelemetryEvent = {
      event,
      properties: {
        sessionId: this.sessionId,
        timestamp: new Date().toISOString(),
        ...properties
      },
      ...(measurements && { measurements })
    };

    // Log to console in development
    if (this.context.extensionMode === vscode.ExtensionMode.Development) {
      console.log('Telemetry:', telemetryEvent);
    }

    // Store locally for now (could be sent to orchestrator later)
    this.storeEventLocally(telemetryEvent);
  }

  trackError(error: Error, context?: string): void {
    this.trackEvent('error.occurred', {
      error: error.message,
      stack: error.stack,
      context
    });
  }

  trackPerformance(operation: string, duration: number, success: boolean): void {
    this.trackEvent('performance.measured', {
      operation,
      success
    }, {
      duration
    });
  }

  trackUsage(feature: string, action: string, properties?: Record<string, any>): void {
    this.trackEvent('usage.tracked', {
      feature,
      action,
      ...properties
    });
  }

  async getLocalTelemetryData(): Promise<TelemetryEvent[]> {
    try {
      const data = this.context.globalState.get<TelemetryEvent[]>('telemetryEvents', []);
      return data;
    } catch (error) {
      console.error('Error reading telemetry data:', error);
      return [];
    }
  }

  async clearLocalTelemetryData(): Promise<void> {
    try {
      await this.context.globalState.update('telemetryEvents', []);
    } catch (error) {
      console.error('Error clearing telemetry data:', error);
    }
  }

  private generateSessionId(): string {
    return `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  private storeEventLocally(event: TelemetryEvent): void {
    try {
      const events = this.context.globalState.get<TelemetryEvent[]>('telemetryEvents', []);
      events.push(event);

      // Keep only last 1000 events
      if (events.length > 1000) {
        events.splice(0, events.length - 1000);
      }

      this.context.globalState.update('telemetryEvents', events);
    } catch (error) {
      console.error('Error storing telemetry event:', error);
    }
  }

  dispose(): void {
    // Track session end
    const sessionStartTime = this.sessionId.split('_')[1];
    if (sessionStartTime) {
      this.trackEvent('session.ended', {
        sessionId: this.sessionId,
        duration: Date.now() - parseInt(sessionStartTime)
      });
    }

    for (const disposable of this.disposables) {
      disposable.dispose();
    }
    this.disposables = [];
  }
}