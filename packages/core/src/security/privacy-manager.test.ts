import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { PrivacyManager } from './privacy-manager';
import { PrivacySettings, DataExportRequest, DataDeletionRequest } from './types';
import * as fs from 'fs/promises';
import * as path from 'path';

describe('PrivacyManager', () => {
  let privacyManager: PrivacyManager;
  let testDataDir: string;

  beforeEach(async () => {
    testDataDir = path.join(__dirname, '..', '..', '..', 'test-data', `privacy-${Date.now()}`);
    privacyManager = new PrivacyManager(testDataDir);
    await privacyManager.initialize();
  });

  afterEach(async () => {
    try {
      await fs.rm(testDataDir, { recursive: true, force: true });
    } catch {
      // Directory might not exist
    }
  });

  describe('Initialization', () => {
    it('should create data directory and settings file', async () => {
      const settings = await privacyManager.getSettings();
      
      expect(settings.localOnly).toBe(true);
      expect(settings.cloudSyncEnabled).toBe(false);
      expect(settings.telemetryEnabled).toBe(false);
      expect(settings.consentGiven).toBe(false);
      expect(settings.dataRetentionDays).toBe(90);
    });

    it('should load existing settings', async () => {
      const customSettings: Partial<PrivacySettings> = {
        dataRetentionDays: 30,
        localOnly: false,
      };

      await privacyManager.updateSettings(customSettings);
      
      // Create new instance to test loading
      const newManager = new PrivacyManager(testDataDir);
      await newManager.initialize();
      
      const loadedSettings = await newManager.getSettings();
      expect(loadedSettings.dataRetentionDays).toBe(30);
      expect(loadedSettings.localOnly).toBe(false);
    });
  });

  describe('Settings Management', () => {
    it('should update settings', async () => {
      const newSettings: Partial<PrivacySettings> = {
        dataRetentionDays: 60,
        localOnly: false,
      };

      await privacyManager.updateSettings(newSettings);
      const settings = await privacyManager.getSettings();
      
      expect(settings.dataRetentionDays).toBe(60);
      expect(settings.localOnly).toBe(false);
    });

    it('should prevent cloud sync without consent', async () => {
      await expect(
        privacyManager.updateSettings({ cloudSyncEnabled: true })
      ).rejects.toThrow('Cloud sync requires explicit user consent');
    });

    it('should prevent telemetry without consent', async () => {
      await expect(
        privacyManager.updateSettings({ telemetryEnabled: true })
      ).rejects.toThrow('Telemetry requires explicit user consent');
    });

    it('should allow cloud features after consent', async () => {
      await privacyManager.giveConsent();
      
      await privacyManager.updateSettings({
        cloudSyncEnabled: true,
        telemetryEnabled: true,
      });
      
      const settings = await privacyManager.getSettings();
      expect(settings.cloudSyncEnabled).toBe(true);
      expect(settings.telemetryEnabled).toBe(true);
      expect(settings.consentGiven).toBe(true);
      expect(settings.consentDate).toBeInstanceOf(Date);
    });
  });

  describe('Consent Management', () => {
    it('should give consent with timestamp', async () => {
      const beforeConsent = Date.now();
      await privacyManager.giveConsent();
      const afterConsent = Date.now();
      
      const settings = await privacyManager.getSettings();
      expect(settings.consentGiven).toBe(true);
      expect(settings.consentDate).toBeInstanceOf(Date);
      expect(settings.consentDate!.getTime()).toBeGreaterThanOrEqual(beforeConsent);
      expect(settings.consentDate!.getTime()).toBeLessThanOrEqual(afterConsent);
    });

    it('should revoke consent and disable cloud features', async () => {
      // First give consent and enable features
      await privacyManager.giveConsent();
      await privacyManager.updateSettings({
        cloudSyncEnabled: true,
        telemetryEnabled: true,
      });
      
      // Then revoke consent
      await privacyManager.revokeConsent();
      
      const settings = await privacyManager.getSettings();
      expect(settings.consentGiven).toBe(false);
      expect(settings.cloudSyncEnabled).toBe(false);
      expect(settings.telemetryEnabled).toBe(false);
      expect(settings.consentDate).toBeUndefined();
    });

    it('should check data sharing permissions', async () => {
      expect(await privacyManager.isDataSharingAllowed()).toBe(false);
      
      await privacyManager.giveConsent();
      expect(await privacyManager.isDataSharingAllowed()).toBe(false); // Still false, no features enabled
      
      await privacyManager.updateSettings({ cloudSyncEnabled: true });
      expect(await privacyManager.isDataSharingAllowed()).toBe(true);
    });
  });

  describe('Data Export', () => {
    beforeEach(async () => {
      // Create some test data
      await fs.mkdir(path.join(testDataDir, 'metadata'), { recursive: true });
      await fs.mkdir(path.join(testDataDir, 'telemetry'), { recursive: true });
      await fs.mkdir(path.join(testDataDir, 'cache'), { recursive: true });
      
      await fs.writeFile(
        path.join(testDataDir, 'metadata', 'user-data.json'),
        JSON.stringify({ userId: 'test-user', preferences: { theme: 'dark' } })
      );
      
      await fs.writeFile(
        path.join(testDataDir, 'telemetry', 'events.json'),
        JSON.stringify({ event: 'test', timestamp: Date.now() })
      );
    });

    it('should export user data in JSON format', async () => {
      const request: DataExportRequest = {
        userId: 'test-user',
        includeMetadata: true,
        includeTelemetry: true,
        includeCache: false,
        format: 'json',
      };

      const exportPath = await privacyManager.exportUserData(request);
      
      expect(exportPath).toContain('.json');
      
      const exportedData = JSON.parse(await fs.readFile(exportPath, 'utf-8'));
      expect(exportedData.userId).toBe('test-user');
      expect(exportedData.settings).toBeDefined();
      expect(exportedData.metadata).toBeDefined();
      expect(exportedData.telemetry).toBeDefined();
      expect(exportedData.cache).toBeUndefined();
    });

    it('should export user data in CSV format', async () => {
      const request: DataExportRequest = {
        userId: 'test-user',
        includeMetadata: false,
        includeTelemetry: false,
        includeCache: false,
        format: 'csv',
      };

      const exportPath = await privacyManager.exportUserData(request);
      
      expect(exportPath).toContain('.csv');
      
      const csvContent = await fs.readFile(exportPath, 'utf-8');
      expect(csvContent).toContain('userId');
      expect(csvContent).toContain('test-user');
    });
  });

  describe('Data Deletion', () => {
    beforeEach(async () => {
      // Create test user data
      const userDir = path.join(testDataDir, 'users', 'test-user');
      await fs.mkdir(userDir, { recursive: true });
      
      await fs.writeFile(
        path.join(userDir, 'profile.json'),
        JSON.stringify({ name: 'Test User' })
      );
      
      // Create category data
      const sessionsDir = path.join(testDataDir, 'sessions');
      await fs.mkdir(sessionsDir, { recursive: true });
      
      await fs.writeFile(
        path.join(sessionsDir, 'test-user-session1.json'),
        JSON.stringify({ sessionId: 'session1' })
      );
      
      await fs.writeFile(
        path.join(sessionsDir, 'test-user-session2.json'),
        JSON.stringify({ sessionId: 'session2' })
      );
    });

    it('should delete all user data', async () => {
      const request: DataDeletionRequest = {
        userId: 'test-user',
        deleteAll: true,
        categories: [],
      };

      await privacyManager.deleteUserData(request);
      
      const userDir = path.join(testDataDir, 'users', 'test-user');
      await expect(fs.access(userDir)).rejects.toThrow();
    });

    it('should delete specific category data', async () => {
      const request: DataDeletionRequest = {
        userId: 'test-user',
        deleteAll: false,
        categories: ['sessions'],
      };

      await privacyManager.deleteUserData(request);
      
      const sessionsDir = path.join(testDataDir, 'sessions');
      const files = await fs.readdir(sessionsDir);
      const userFiles = files.filter(f => f.includes('test-user'));
      
      expect(userFiles).toHaveLength(0);
    });

    it('should delete data older than specified date', async () => {
      // Create old file
      const oldFile = path.join(testDataDir, 'sessions', 'test-user-old.json');
      await fs.writeFile(oldFile, JSON.stringify({ old: true }));
      
      // Set file modification time to past
      const pastDate = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000); // 7 days ago
      await fs.utimes(oldFile, pastDate, pastDate);
      
      const request: DataDeletionRequest = {
        userId: 'test-user',
        deleteAll: false,
        categories: ['sessions'],
        olderThan: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000), // 3 days ago
      };

      await privacyManager.deleteUserData(request);
      
      // Old file should be deleted, recent files should remain
      await expect(fs.access(oldFile)).rejects.toThrow();
      
      const sessionsDir = path.join(testDataDir, 'sessions');
      const files = await fs.readdir(sessionsDir);
      const recentFiles = files.filter(f => f.includes('test-user') && !f.includes('old'));
      
      expect(recentFiles.length).toBeGreaterThan(0);
    });
  });

  describe('Data Usage Summary', () => {
    beforeEach(async () => {
      // Create test data in different categories
      const categories = ['sessions', 'telemetry', 'cache', 'logs', 'metadata'];
      
      for (const category of categories) {
        const categoryDir = path.join(testDataDir, category);
        await fs.mkdir(categoryDir, { recursive: true });
        
        // Create a few files in each category
        for (let i = 0; i < 3; i++) {
          await fs.writeFile(
            path.join(categoryDir, `file${i}.json`),
            JSON.stringify({ data: 'x'.repeat(100) }) // ~100 bytes per file
          );
        }
      }
    });

    it('should provide data usage summary', async () => {
      const summary = await privacyManager.getDataUsageSummary();
      
      expect(summary.totalSize).toBeGreaterThan(0);
      expect(summary.categories).toHaveProperty('sessions');
      expect(summary.categories).toHaveProperty('telemetry');
      expect(summary.categories).toHaveProperty('cache');
      expect(summary.categories).toHaveProperty('logs');
      expect(summary.categories).toHaveProperty('metadata');
      
      expect(summary.categories.sessions.count).toBe(3);
      expect(summary.categories.sessions.size).toBeGreaterThan(0);
      expect(summary.categories.sessions.lastModified).toBeInstanceOf(Date);
      
      expect(summary.retentionStatus.active).toBeGreaterThan(0);
      expect(summary.retentionStatus.expired).toBe(0); // All files are recent
    });
  });

  describe('Data Cleanup', () => {
    beforeEach(async () => {
      // Create test data with different ages
      const categories = ['sessions', 'telemetry', 'cache', 'logs'];
      
      for (const category of categories) {
        const categoryDir = path.join(testDataDir, category);
        await fs.mkdir(categoryDir, { recursive: true });
        
        // Create old file
        const oldFile = path.join(categoryDir, 'old-file.json');
        await fs.writeFile(oldFile, JSON.stringify({ data: 'old' }));
        
        const oldDate = new Date(Date.now() - 100 * 24 * 60 * 60 * 1000); // 100 days ago
        await fs.utimes(oldFile, oldDate, oldDate);
        
        // Create recent file
        const recentFile = path.join(categoryDir, 'recent-file.json');
        await fs.writeFile(recentFile, JSON.stringify({ data: 'recent' }));
      }
      
      // Set retention to 90 days
      await privacyManager.updateSettings({ dataRetentionDays: 90 });
    });

    it('should cleanup expired data', async () => {
      const result = await privacyManager.cleanupExpiredData();
      
      expect(result.deletedFiles).toBe(4); // One old file per category
      expect(result.freedSpace).toBeGreaterThan(0);
      
      // Verify old files are deleted and recent files remain
      const categories = ['sessions', 'telemetry', 'cache', 'logs'];
      
      for (const category of categories) {
        const categoryDir = path.join(testDataDir, category);
        const files = await fs.readdir(categoryDir);
        
        expect(files).toContain('recent-file.json');
        expect(files).not.toContain('old-file.json');
      }
    });
  });

  describe('Privacy Dashboard', () => {
    beforeEach(async () => {
      // Set up some test data and settings
      await privacyManager.giveConsent();
      await privacyManager.updateSettings({
        cloudSyncEnabled: true,
        dataRetentionDays: 30,
      });
      
      // Create some test data
      const sessionsDir = path.join(testDataDir, 'sessions');
      await fs.mkdir(sessionsDir, { recursive: true });
      
      for (let i = 0; i < 5; i++) {
        await fs.writeFile(
          path.join(sessionsDir, `session${i}.json`),
          JSON.stringify({ data: 'x'.repeat(1000) })
        );
      }
    });

    it('should provide comprehensive privacy dashboard', async () => {
      const dashboard = await privacyManager.getPrivacyDashboard();
      
      expect(dashboard.settings).toBeDefined();
      expect(dashboard.settings.consentGiven).toBe(true);
      expect(dashboard.settings.cloudSyncEnabled).toBe(true);
      
      expect(dashboard.dataUsage).toBeDefined();
      expect(dashboard.dataUsage.totalSize).toBeGreaterThan(0);
      
      expect(dashboard.consentStatus).toBeDefined();
      expect(dashboard.consentStatus.given).toBe(true);
      expect(dashboard.consentStatus.date).toBeInstanceOf(Date);
      expect(dashboard.consentStatus.daysRemaining).toBeGreaterThan(0);
      
      expect(dashboard.recommendations).toBeInstanceOf(Array);
    });

    it('should provide privacy recommendations', async () => {
      // Create a scenario that should generate recommendations
      // First, create some old data that should be cleaned up
      const sessionsDir = path.join(testDataDir, 'sessions');
      await fs.mkdir(sessionsDir, { recursive: true });
      
      const oldFile = path.join(sessionsDir, 'old-session.json');
      await fs.writeFile(oldFile, JSON.stringify({ old: true }));
      
      // Set file to be older than retention period
      const oldDate = new Date(Date.now() - 100 * 24 * 60 * 60 * 1000); // 100 days ago
      await fs.utimes(oldFile, oldDate, oldDate);
      
      // Set retention to 30 days to make the file expired
      await privacyManager.updateSettings({ dataRetentionDays: 30 });
      
      const dashboard = await privacyManager.getPrivacyDashboard();
      
      // Should have recommendations about expired data
      expect(dashboard.recommendations.length).toBeGreaterThan(0);
      expect(dashboard.recommendations.some(r => r.includes('expired'))).toBe(true);
    });
  });

  describe('Edge Cases', () => {
    it('should handle missing data directories gracefully', async () => {
      const summary = await privacyManager.getDataUsageSummary();
      
      expect(summary.totalSize).toBe(0);
      expect(summary.categories.sessions.size).toBe(0);
      expect(summary.categories.sessions.count).toBe(0);
    });

    it('should handle cleanup with no expired data', async () => {
      const result = await privacyManager.cleanupExpiredData();
      
      expect(result.deletedFiles).toBe(0);
      expect(result.freedSpace).toBe(0);
    });

    it('should handle export with no data', async () => {
      const request: DataExportRequest = {
        userId: 'nonexistent-user',
        includeMetadata: true,
        includeTelemetry: true,
        includeCache: true,
        format: 'json',
      };

      const exportPath = await privacyManager.exportUserData(request);
      
      const exportedData = JSON.parse(await fs.readFile(exportPath, 'utf-8'));
      expect(exportedData.metadata).toEqual({});
      expect(exportedData.telemetry).toEqual([]);
    });

    it('should handle deletion of nonexistent user data', async () => {
      const request: DataDeletionRequest = {
        userId: 'nonexistent-user',
        deleteAll: true,
        categories: [],
      };

      // Should not throw error
      await expect(privacyManager.deleteUserData(request)).resolves.toBeUndefined();
    });
  });
});