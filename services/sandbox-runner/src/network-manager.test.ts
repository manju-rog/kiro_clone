/**
 * Tests for Network Manager
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { NetworkManager, NETWORK_POLICIES } from './network-manager.js';

describe('NetworkManager', () => {
  let networkManager: NetworkManager;
  const containerId = 'test-container-123';

  beforeEach(() => {
    networkManager = new NetworkManager();
  });

  describe('policy management', () => {
    it('should set and get network policy', () => {
      const policy = NETWORK_POLICIES.WEB_ACCESS;
      
      networkManager.setPolicy(containerId, policy);
      const retrievedPolicy = networkManager.getPolicy(containerId);

      expect(retrievedPolicy).toEqual(policy);
    });

    it('should return default policy for unknown container', () => {
      const policy = networkManager.getPolicy('unknown-container');

      expect(policy.enabled).toBe(false);
      expect(policy.allowedPorts).toEqual([80, 443]);
    });

    it('should initialize stats when setting policy', () => {
      networkManager.setPolicy(containerId, NETWORK_POLICIES.WEB_ACCESS);
      const stats = networkManager.getStats(containerId);

      expect(stats).toBeDefined();
      expect(stats!.totalRequests).toBe(0);
      expect(stats!.allowedRequests).toBe(0);
      expect(stats!.blockedRequests).toBe(0);
    });
  });

  describe('request validation', () => {
    it('should block requests when network is disabled', () => {
      networkManager.setPolicy(containerId, NETWORK_POLICIES.ISOLATED);
      
      const allowed = networkManager.isRequestAllowed(containerId, 'google.com', 80);

      expect(allowed).toBe(false);
    });

    it('should allow requests to allowed hosts', () => {
      networkManager.setPolicy(containerId, NETWORK_POLICIES.PACKAGE_MANAGER);
      
      const allowed = networkManager.isRequestAllowed(containerId, 'registry.npmjs.org', 443);

      expect(allowed).toBe(true);
    });

    it('should block requests to non-allowed hosts', () => {
      networkManager.setPolicy(containerId, NETWORK_POLICIES.PACKAGE_MANAGER);
      
      const allowed = networkManager.isRequestAllowed(containerId, 'malicious.com', 443);

      expect(allowed).toBe(false);
    });

    it('should block requests to non-allowed ports', () => {
      networkManager.setPolicy(containerId, NETWORK_POLICIES.PACKAGE_MANAGER);
      
      const allowed = networkManager.isRequestAllowed(containerId, 'registry.npmjs.org', 22);

      expect(allowed).toBe(false);
    });

    it('should support wildcard hosts', () => {
      const policy = {
        ...NETWORK_POLICIES.WEB_ACCESS,
        allowedHosts: ['*.github.com']
      };
      networkManager.setPolicy(containerId, policy);
      
      const allowed1 = networkManager.isRequestAllowed(containerId, 'api.github.com', 443);
      const allowed2 = networkManager.isRequestAllowed(containerId, 'raw.githubusercontent.com', 443);
      const allowed3 = networkManager.isRequestAllowed(containerId, 'github.com', 443);

      expect(allowed1).toBe(true);
      expect(allowed2).toBe(false); // Different domain
      expect(allowed3).toBe(true); // Exact match allowed for wildcard
    });

    it('should allow all hosts when allowedHosts is empty and network is enabled', () => {
      networkManager.setPolicy(containerId, NETWORK_POLICIES.WEB_ACCESS);
      
      const allowed = networkManager.isRequestAllowed(containerId, 'any-host.com', 443);

      expect(allowed).toBe(true);
    });
  });

  describe('request logging', () => {
    beforeEach(() => {
      networkManager.setPolicy(containerId, NETWORK_POLICIES.WEB_ACCESS);
    });

    it('should log allowed requests', () => {
      const request = {
        timestamp: new Date(),
        containerId,
        host: 'google.com',
        port: 443,
        protocol: 'tcp',
        requestSize: 1024,
        responseSize: 2048,
        allowed: true
      };

      networkManager.logRequest(request);
      const stats = networkManager.getStats(containerId)!;

      expect(stats.totalRequests).toBe(1);
      expect(stats.allowedRequests).toBe(1);
      expect(stats.blockedRequests).toBe(0);
      expect(stats.bytesSent).toBe(1024);
      expect(stats.bytesReceived).toBe(2048);
      expect(stats.uniqueHosts.has('google.com')).toBe(true);
    });

    it('should log blocked requests', () => {
      const request = {
        timestamp: new Date(),
        containerId,
        host: 'blocked.com',
        port: 80,
        protocol: 'tcp',
        requestSize: 512,
        allowed: false,
        denialReason: 'Host not in allowed list'
      };

      networkManager.logRequest(request);
      const stats = networkManager.getStats(containerId)!;

      expect(stats.totalRequests).toBe(1);
      expect(stats.allowedRequests).toBe(0);
      expect(stats.blockedRequests).toBe(1);
      expect(stats.bytesSent).toBe(0);
      expect(stats.bytesReceived).toBe(0);
      expect(stats.uniqueHosts.has('blocked.com')).toBe(false);
    });

    it('should limit request history to prevent memory issues', () => {
      // Log more than 1000 requests
      for (let i = 0; i < 1200; i++) {
        const request = {
          timestamp: new Date(),
          containerId,
          host: `host${i}.com`,
          port: 443,
          protocol: 'tcp',
          requestSize: 100,
          allowed: true
        };
        networkManager.logRequest(request);
      }

      const stats = networkManager.getStats(containerId)!;
      expect(stats.requests.length).toBe(1000);
      expect(stats.totalRequests).toBe(1200);
    });
  });

  describe('Docker network configuration', () => {
    it('should generate isolated network config', () => {
      networkManager.setPolicy(containerId, NETWORK_POLICIES.ISOLATED);
      
      const config = networkManager.generateDockerNetworkConfig(containerId);

      expect(config.NetworkMode).toBe('none');
    });

    it('should generate bridge network config for enabled network', () => {
      networkManager.setPolicy(containerId, NETWORK_POLICIES.WEB_ACCESS);
      
      const config = networkManager.generateDockerNetworkConfig(containerId);

      expect(config.NetworkMode).toBe('bridge');
    });

    it('should include DNS configuration when specified', () => {
      const policy = {
        ...NETWORK_POLICIES.WEB_ACCESS,
        dnsServers: ['8.8.8.8', '8.8.4.4']
      };
      networkManager.setPolicy(containerId, policy);
      
      const config = networkManager.generateDockerNetworkConfig(containerId);

      expect(config.Dns).toEqual(['8.8.8.8', '8.8.4.4']);
    });
  });

  describe('iptables rules generation', () => {
    it('should generate rules to block all traffic for isolated policy', () => {
      networkManager.setPolicy(containerId, NETWORK_POLICIES.ISOLATED);
      
      const rules = networkManager.generateIptablesRules(containerId);

      expect(rules).toContain('iptables -A OUTPUT -j DROP');
    });

    it('should generate rules for allowed hosts and ports', () => {
      networkManager.setPolicy(containerId, NETWORK_POLICIES.PACKAGE_MANAGER);
      
      const rules = networkManager.generateIptablesRules(containerId);

      expect(rules.some(rule => rule.includes('registry.npmjs.org'))).toBe(true);
      expect(rules.some(rule => rule.includes('--dport 443'))).toBe(true);
      expect(rules).toContain('iptables -A OUTPUT -j DROP'); // Default drop
    });

    it('should allow loopback and established connections', () => {
      networkManager.setPolicy(containerId, NETWORK_POLICIES.WEB_ACCESS);
      
      const rules = networkManager.generateIptablesRules(containerId);

      expect(rules).toContain('iptables -A OUTPUT -o lo -j ACCEPT');
      expect(rules).toContain('iptables -A INPUT -i lo -j ACCEPT');
      expect(rules).toContain('iptables -A OUTPUT -m state --state ESTABLISHED,RELATED -j ACCEPT');
    });

    it('should include DNS rules', () => {
      networkManager.setPolicy(containerId, NETWORK_POLICIES.WEB_ACCESS);
      
      const rules = networkManager.generateIptablesRules(containerId);

      expect(rules.some(rule => rule.includes('--dport 53'))).toBe(true);
    });

    it('should use custom DNS servers when specified', () => {
      const policy = {
        ...NETWORK_POLICIES.WEB_ACCESS,
        dnsServers: ['1.1.1.1']
      };
      networkManager.setPolicy(containerId, policy);
      
      const rules = networkManager.generateIptablesRules(containerId);

      expect(rules.some(rule => rule.includes('1.1.1.1') && rule.includes('--dport 53'))).toBe(true);
    });
  });

  describe('host validation', () => {
    it('should block private IP addresses', () => {
      const privateHosts = [
        '10.0.0.1',
        '172.16.0.1',
        '192.168.1.1',
        '169.254.1.1'
      ];

      for (const host of privateHosts) {
        const result = networkManager.validateHost(host);
        expect(result.valid).toBe(false);
        expect(result.reason).toContain('private');
      }

      // 127.0.0.1 should be caught by localhost check
      const localhostResult = networkManager.validateHost('127.0.0.1');
      expect(localhostResult.valid).toBe(false);
      expect(localhostResult.reason).toContain('localhost');
    });

    it('should block localhost addresses', () => {
      const localhostHosts = [
        'localhost',
        '127.0.0.1',
        '::1',
        '0.0.0.0'
      ];

      for (const host of localhostHosts) {
        const result = networkManager.validateHost(host);
        expect(result.valid).toBe(false);
        expect(result.reason).toContain('localhost');
      }
    });

    it('should block cloud metadata services', () => {
      const metadataHosts = [
        '169.254.169.254',
        '169.254.169.253',
        'metadata.google.internal',
        'metadata.azure.com'
      ];

      for (const host of metadataHosts) {
        const result = networkManager.validateHost(host);
        expect(result.valid).toBe(false);
        expect(result.reason).toContain('metadata');
      }
    });

    it('should allow public addresses', () => {
      const publicHosts = [
        'google.com',
        '8.8.8.8',
        'github.com',
        'npmjs.org'
      ];

      for (const host of publicHosts) {
        const result = networkManager.validateHost(host);
        expect(result.valid).toBe(true);
        expect(result.reason).toBeUndefined();
      }
    });
  });

  describe('cleanup and statistics', () => {
    it('should cleanup container resources', () => {
      networkManager.setPolicy(containerId, NETWORK_POLICIES.WEB_ACCESS);
      
      expect(networkManager.getStats(containerId)).toBeDefined();
      
      networkManager.cleanup(containerId);
      
      expect(networkManager.getStats(containerId)).toBeUndefined();
    });

    it('should provide global statistics', () => {
      const container1 = 'container1';
      const container2 = 'container2';

      networkManager.setPolicy(container1, NETWORK_POLICIES.WEB_ACCESS);
      networkManager.setPolicy(container2, NETWORK_POLICIES.WEB_ACCESS);

      // Log some requests
      networkManager.logRequest({
        timestamp: new Date(),
        containerId: container1,
        host: 'google.com',
        port: 443,
        protocol: 'tcp',
        requestSize: 1000,
        responseSize: 2000,
        allowed: true
      });

      networkManager.logRequest({
        timestamp: new Date(),
        containerId: container2,
        host: 'blocked.com',
        port: 80,
        protocol: 'tcp',
        requestSize: 500,
        allowed: false
      });

      const globalStats = networkManager.getGlobalStats();

      expect(globalStats.totalContainers).toBe(2);
      expect(globalStats.totalRequests).toBe(2);
      expect(globalStats.totalAllowed).toBe(1);
      expect(globalStats.totalBlocked).toBe(1);
      expect(globalStats.totalBandwidth).toBe(3000); // 1000 + 2000
    });
  });

  describe('predefined policies', () => {
    it('should have isolated policy with no network access', () => {
      const policy = NETWORK_POLICIES.ISOLATED;

      expect(policy.enabled).toBe(false);
      expect(policy.allowedHosts).toEqual([]);
      expect(policy.allowedPorts).toEqual([]);
    });

    it('should have package manager policy with registry access', () => {
      const policy = NETWORK_POLICIES.PACKAGE_MANAGER;

      expect(policy.enabled).toBe(true);
      expect(policy.allowedHosts).toContain('registry.npmjs.org');
      expect(policy.allowedHosts).toContain('pypi.org');
      expect(policy.allowedPorts).toEqual([80, 443]);
    });

    it('should have web access policy', () => {
      const policy = NETWORK_POLICIES.WEB_ACCESS;

      expect(policy.enabled).toBe(true);
      expect(policy.allowedHosts).toEqual([]);
      expect(policy.allowedPorts).toEqual([80, 443]);
    });

    it('should have development policy with common services', () => {
      const policy = NETWORK_POLICIES.DEVELOPMENT;

      expect(policy.enabled).toBe(true);
      expect(policy.allowedHosts.some(host => host.includes('github.com'))).toBe(true);
      expect(policy.allowedPorts).toContain(22); // SSH
    });
  });
});