export interface SecretPattern {
  name: string;
  pattern: RegExp;
  description: string;
  severity: 'high' | 'medium' | 'low';
  enabled: boolean;
}

export interface SecretMatch {
  pattern: SecretPattern;
  match: string;
  startIndex: number;
  endIndex: number;
  context: string;
}

export interface SecretDetectionResult {
  hasSecrets: boolean;
  matches: SecretMatch[];
  maskedContent: string;
  originalLength: number;
  maskedLength: number;
}

export interface SecretDetectionConfig {
  patterns: SecretPattern[];
  maskChar: string;
  contextLength: number;
  bypassContexts: string[];
  customPatterns: SecretPattern[];
}

export interface RedZoneConfig {
  excludedPaths: string[];
  excludedPatterns: RegExp[];
  allowOverrides: boolean;
  overrideApprovals: string[];
}

export interface RedZoneViolation {
  path: string;
  reason: string;
  severity: 'error' | 'warning';
  canOverride: boolean;
}

export interface PrivacySettings {
  localOnly: boolean;
  cloudSyncEnabled: boolean;
  telemetryEnabled: boolean;
  dataRetentionDays: number;
  consentGiven: boolean;
  consentDate?: Date;
}

export interface DataExportRequest {
  userId: string;
  includeMetadata: boolean;
  includeTelemetry: boolean;
  includeCache: boolean;
  format: 'json' | 'csv';
}

export interface DataDeletionRequest {
  userId: string;
  deleteAll: boolean;
  categories: string[];
  olderThan?: Date;
}