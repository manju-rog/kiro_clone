import { PrivacySettings, DataExportRequest, DataDeletionRequest } from './types';
import * as fs from 'fs/promises';
import * as path from 'path';

export class PrivacyManager {
  private settings: PrivacySettings;
  private dataDirectory: string;
  private settingsFile: string;

  constructor(dataDirectory: string = '.forge-data', settings?: Partial<PrivacySettings>) {
    this.dataDirectory = dataDirectory;
    this.settingsFile = path.join(dataDirectory, 'privacy-settings.json');
    this.settings = {
      localOnly: true,
      cloudSyncEnabled: false,
      telemetryEnabled: false,
      dataRetentionDays: 90,
      consentGiven: false,
      ...settings,
    };
  }

  public async initialize(): Promise<void> {
    await this.ensureDataDirectory();
    await this.loadSettings();
  }

  public async getSettings(): Promise<PrivacySettings> {
    return { ...this.settings };
  }

  public async updateSettings(newSettings: Partial<PrivacySettings>): Promise<void> {
    // Validate consent requirements
    if (newSettings.cloudSyncEnabled && !this.settings.consentGiven) {
      throw new Error('Cloud sync requires explicit user consent');
    }

    if (newSettings.telemetryEnabled && !this.settings.consentGiven) {
      throw new Error('Telemetry requires explicit user consent');
    }

    this.settings = { ...this.settings, ...newSettings };
    await this.saveSettings();
  }

  public async giveConsent(): Promise<void> {
    this.settings.consentGiven = true;
    this.settings.consentDate = new Date();
    await this.saveSettings();
  }

  public async revokeConsent(): Promise<void> {
    // When consent is revoked, disable cloud features
    this.settings.consentGiven = false;
    this.settings.cloudSyncEnabled = false;
    this.settings.telemetryEnabled = false;
    delete this.settings.consentDate;
    await this.saveSettings();
  }

  public async isDataSharingAllowed(): Promise<boolean> {
    return this.settings.consentGiven && 
           (this.settings.cloudSyncEnabled || this.settings.telemetryEnabled);
  }

  public async exportUserData(request: DataExportRequest): Promise<string> {
    const exportData: any = {
      exportDate: new Date().toISOString(),
      userId: request.userId,
      settings: this.settings,
    };

    if (request.includeMetadata) {
      exportData.metadata = await this.collectMetadata();
    }

    if (request.includeTelemetry) {
      exportData.telemetry = await this.collectTelemetryData();
    }

    if (request.includeCache) {
      exportData.cache = await this.collectCacheData();
    }

    const exportPath = path.join(this.dataDirectory, `export-${Date.now()}.${request.format}`);
    
    if (request.format === 'json') {
      await fs.writeFile(exportPath, JSON.stringify(exportData, null, 2));
    } else if (request.format === 'csv') {
      const csvData = this.convertToCSV(exportData);
      await fs.writeFile(exportPath, csvData);
    }

    return exportPath;
  }

  public async deleteUserData(request: DataDeletionRequest): Promise<void> {
    if (request.deleteAll) {
      await this.deleteAllUserData(request.userId);
      return;
    }

    for (const category of request.categories) {
      await this.deleteCategoryData(category, request.userId, request.olderThan);
    }
  }

  public async getDataUsageSummary(): Promise<{
    totalSize: number;
    categories: Record<string, { size: number; count: number; lastModified: Date }>;
    retentionStatus: { expired: number; active: number };
  }> {
    const categories: Record<string, { size: number; count: number; lastModified: Date }> = {};
    let totalSize = 0;
    let expired = 0;
    let active = 0;

    const dataCategories = ['sessions', 'telemetry', 'cache', 'logs', 'metadata'];
    const retentionCutoff = new Date(Date.now() - this.settings.dataRetentionDays * 24 * 60 * 60 * 1000);

    for (const category of dataCategories) {
      const categoryPath = path.join(this.dataDirectory, category);
      try {
        const stats = await this.getCategoryStats(categoryPath);
        categories[category] = stats;
        totalSize += stats.size;

        // Check if category has any expired files
        const hasExpiredFiles = await this.categoryHasExpiredFiles(categoryPath, retentionCutoff);
        if (hasExpiredFiles) {
          expired++;
        } else {
          active++;
        }
      } catch {
        // Category doesn't exist or is inaccessible
        categories[category] = { size: 0, count: 0, lastModified: new Date(0) };
      }
    }

    return {
      totalSize,
      categories,
      retentionStatus: { expired, active },
    };
  }

  public async cleanupExpiredData(): Promise<{ deletedFiles: number; freedSpace: number }> {
    const retentionCutoff = new Date(Date.now() - this.settings.dataRetentionDays * 24 * 60 * 60 * 1000);
    let deletedFiles = 0;
    let freedSpace = 0;

    const dataCategories = ['sessions', 'telemetry', 'cache', 'logs'];
    
    for (const category of dataCategories) {
      const categoryPath = path.join(this.dataDirectory, category);
      try {
        const result = await this.cleanupCategoryData(categoryPath, retentionCutoff);
        deletedFiles += result.deletedFiles;
        freedSpace += result.freedSpace;
      } catch {
        // Category doesn't exist, skip
      }
    }

    return { deletedFiles, freedSpace };
  }

  public async getPrivacyDashboard(): Promise<{
    settings: PrivacySettings;
    dataUsage: any;
    consentStatus: {
      given: boolean;
      date?: Date;
      daysRemaining?: number;
    };
    recommendations: string[];
  }> {
    const dataUsage = await this.getDataUsageSummary();
    const recommendations: string[] = [];

    // Generate privacy recommendations
    if (!this.settings.consentGiven && this.settings.cloudSyncEnabled) {
      recommendations.push('Cloud sync is enabled without explicit consent');
    }

    if (dataUsage.retentionStatus.expired > 0) {
      recommendations.push(`${dataUsage.retentionStatus.expired} data categories have expired and can be cleaned up`);
    }

    if (dataUsage.totalSize > 100 * 1024 * 1024) { // 100MB
      recommendations.push('Local data usage is high, consider cleaning up old data');
    }

    if (this.settings.telemetryEnabled && !this.settings.consentGiven) {
      recommendations.push('Telemetry is enabled without explicit consent');
    }

    const consentStatus: {
      given: boolean;
      date?: Date;
      daysRemaining?: number;
    } = {
      given: this.settings.consentGiven,
    };

    if (this.settings.consentDate) {
      consentStatus.date = this.settings.consentDate;
      consentStatus.daysRemaining = Math.max(0, 365 - Math.floor((Date.now() - this.settings.consentDate.getTime()) / (24 * 60 * 60 * 1000)));
    }

    return {
      settings: this.settings,
      dataUsage,
      consentStatus,
      recommendations,
    };
  }

  private async ensureDataDirectory(): Promise<void> {
    try {
      await fs.access(this.dataDirectory);
    } catch {
      await fs.mkdir(this.dataDirectory, { recursive: true });
    }
  }

  private async loadSettings(): Promise<void> {
    try {
      const data = await fs.readFile(this.settingsFile, 'utf-8');
      const loaded = JSON.parse(data);
      
      // Convert date strings back to Date objects
      if (loaded.consentDate) {
        loaded.consentDate = new Date(loaded.consentDate);
      }
      
      this.settings = { ...this.settings, ...loaded };
    } catch {
      // Settings file doesn't exist, use defaults
      await this.saveSettings();
    }
  }

  private async saveSettings(): Promise<void> {
    await fs.writeFile(this.settingsFile, JSON.stringify(this.settings, null, 2));
  }

  private async collectMetadata(): Promise<any> {
    const metadataPath = path.join(this.dataDirectory, 'metadata');
    try {
      const files = await fs.readdir(metadataPath);
      const metadata: any = {};
      
      for (const file of files) {
        if (file.endsWith('.json')) {
          const filePath = path.join(metadataPath, file);
          const content = await fs.readFile(filePath, 'utf-8');
          metadata[file] = JSON.parse(content);
        }
      }
      
      return metadata;
    } catch {
      return {};
    }
  }

  private async collectTelemetryData(): Promise<any> {
    const telemetryPath = path.join(this.dataDirectory, 'telemetry');
    try {
      const files = await fs.readdir(telemetryPath);
      const telemetry: any[] = [];
      
      for (const file of files) {
        if (file.endsWith('.json')) {
          const filePath = path.join(telemetryPath, file);
          const content = await fs.readFile(filePath, 'utf-8');
          telemetry.push(JSON.parse(content));
        }
      }
      
      return telemetry;
    } catch {
      return [];
    }
  }

  private async collectCacheData(): Promise<any> {
    const cachePath = path.join(this.dataDirectory, 'cache');
    try {
      const files = await fs.readdir(cachePath);
      return {
        fileCount: files.length,
        files: files.slice(0, 100), // Limit to first 100 files for export
      };
    } catch {
      return { fileCount: 0, files: [] };
    }
  }

  private convertToCSV(data: any): string {
    // Simple CSV conversion for flat data structures
    const rows: string[] = [];
    
    const flattenObject = (obj: any, prefix = ''): Record<string, any> => {
      const flattened: Record<string, any> = {};
      
      for (const [key, value] of Object.entries(obj)) {
        const newKey = prefix ? `${prefix}.${key}` : key;
        
        if (value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)) {
          Object.assign(flattened, flattenObject(value, newKey));
        } else {
          flattened[newKey] = value;
        }
      }
      
      return flattened;
    };

    const flattened = flattenObject(data);
    const headers = Object.keys(flattened);
    
    rows.push(headers.join(','));
    rows.push(headers.map(header => String(flattened[header] || '')).join(','));
    
    return rows.join('\n');
  }

  private async deleteAllUserData(userId: string): Promise<void> {
    const userDataPath = path.join(this.dataDirectory, 'users', userId);
    try {
      await fs.rm(userDataPath, { recursive: true, force: true });
    } catch {
      // Directory doesn't exist or already deleted
    }
  }

  private async deleteCategoryData(category: string, userId: string, olderThan?: Date): Promise<void> {
    const categoryPath = path.join(this.dataDirectory, category);
    
    try {
      const files = await fs.readdir(categoryPath);
      
      for (const file of files) {
        const filePath = path.join(categoryPath, file);
        const stats = await fs.stat(filePath);
        
        // Check if file belongs to user and meets age criteria
        if (file.includes(userId) && (!olderThan || stats.mtime < olderThan)) {
          await fs.unlink(filePath);
        }
      }
    } catch {
      // Category doesn't exist
    }
  }

  private async getCategoryStats(categoryPath: string): Promise<{ size: number; count: number; lastModified: Date }> {
    const files = await fs.readdir(categoryPath);
    let totalSize = 0;
    let lastModified = new Date(0);
    
    for (const file of files) {
      const filePath = path.join(categoryPath, file);
      const stats = await fs.stat(filePath);
      totalSize += stats.size;
      
      if (stats.mtime > lastModified) {
        lastModified = stats.mtime;
      }
    }
    
    return {
      size: totalSize,
      count: files.length,
      lastModified,
    };
  }

  private async cleanupCategoryData(categoryPath: string, cutoffDate: Date): Promise<{ deletedFiles: number; freedSpace: number }> {
    const files = await fs.readdir(categoryPath);
    let deletedFiles = 0;
    let freedSpace = 0;
    
    for (const file of files) {
      const filePath = path.join(categoryPath, file);
      const stats = await fs.stat(filePath);
      
      if (stats.mtime < cutoffDate) {
        freedSpace += stats.size;
        await fs.unlink(filePath);
        deletedFiles++;
      }
    }
    
    return { deletedFiles, freedSpace };
  }

  private async categoryHasExpiredFiles(categoryPath: string, cutoffDate: Date): Promise<boolean> {
    try {
      const files = await fs.readdir(categoryPath);
      
      for (const file of files) {
        const filePath = path.join(categoryPath, file);
        const stats = await fs.stat(filePath);
        
        if (stats.mtime < cutoffDate) {
          return true;
        }
      }
      
      return false;
    } catch {
      return false;
    }
  }
}