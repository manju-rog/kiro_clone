/**
 * Network isolation and management for containers
 */

export interface NetworkPolicy {
  /** Whether network access is enabled */
  enabled: boolean;
  /** Allowed outbound hosts */
  allowedHosts: string[];
  /** Allowed ports */
  allowedPorts: number[];
  /** DNS servers to use */
  dnsServers?: string[];
  /** Whether to log network requests */
  logRequests: boolean;
  /** Maximum bandwidth in bytes per second */
  maxBandwidth?: number;
}

export interface NetworkRequest {
  /** Request timestamp */
  timestamp: Date;
  /** Source container ID */
  containerId: string;
  /** Destination host */
  host: string;
  /** Destination port */
  port: number;
  /** Protocol (tcp, udp, etc.) */
  protocol: string;
  /** Request size in bytes */
  requestSize: number;
  /** Response size in bytes */
  responseSize?: number;
  /** Whether request was allowed */
  allowed: boolean;
  /** Reason for denial (if not allowed) */
  denialReason?: string;
}

export interface NetworkStats {
  /** Total requests made */
  totalRequests: number;
  /** Allowed requests */
  allowedRequests: number;
  /** Blocked requests */
  blockedRequests: number;
  /** Total bytes sent */
  bytesSent: number;
  /** Total bytes received */
  bytesReceived: number;
  /** Unique hosts contacted */
  uniqueHosts: Set<string>;
  /** Request history */
  requests: NetworkRequest[];
}

export class NetworkManager {
  private policies = new Map<string, NetworkPolicy>();
  private stats = new Map<string, NetworkStats>();
  private defaultPolicy: NetworkPolicy;

  constructor(defaultPolicy?: Partial<NetworkPolicy>) {
    this.defaultPolicy = {
      enabled: false,
      allowedHosts: [],
      allowedPorts: [80, 443], // HTTP and HTTPS only by default
      logRequests: true,
      ...defaultPolicy
    };
  }

  /**
   * Set network policy for a container
   */
  setPolicy(containerId: string, policy: NetworkPolicy): void {
    this.policies.set(containerId, policy);
    
    if (!this.stats.has(containerId)) {
      this.stats.set(containerId, {
        totalRequests: 0,
        allowedRequests: 0,
        blockedRequests: 0,
        bytesSent: 0,
        bytesReceived: 0,
        uniqueHosts: new Set(),
        requests: []
      });
    }
  }

  /**
   * Get network policy for a container
   */
  getPolicy(containerId: string): NetworkPolicy {
    return this.policies.get(containerId) || this.defaultPolicy;
  }

  /**
   * Check if a network request should be allowed
   */
  isRequestAllowed(containerId: string, host: string, port: number, protocol: string = 'tcp'): boolean {
    const policy = this.getPolicy(containerId);
    
    if (!policy.enabled) {
      return false;
    }

    // Check allowed hosts
    if (policy.allowedHosts.length > 0) {
      const isHostAllowed = policy.allowedHosts.some(allowedHost => {
        // Support wildcards
        if (allowedHost.startsWith('*.')) {
          const domain = allowedHost.substring(2);
          return host.endsWith('.' + domain) || host === domain;
        }
        return host === allowedHost;
      });

      if (!isHostAllowed) {
        return false;
      }
    }

    // Check allowed ports
    if (policy.allowedPorts.length > 0 && !policy.allowedPorts.includes(port)) {
      return false;
    }

    return true;
  }

  /**
   * Log a network request
   */
  logRequest(request: NetworkRequest): void {
    const stats = this.stats.get(request.containerId);
    if (!stats) return;

    stats.totalRequests++;
    stats.requests.push(request);

    if (request.allowed) {
      stats.allowedRequests++;
      stats.bytesSent += request.requestSize;
      if (request.responseSize) {
        stats.bytesReceived += request.responseSize;
      }
      stats.uniqueHosts.add(request.host);
    } else {
      stats.blockedRequests++;
    }

    // Keep only last 1000 requests to prevent memory issues
    if (stats.requests.length > 1000) {
      stats.requests = stats.requests.slice(-1000);
    }
  }

  /**
   * Get network statistics for a container
   */
  getStats(containerId: string): NetworkStats | undefined {
    return this.stats.get(containerId);
  }

  /**
   * Generate Docker network configuration
   */
  generateDockerNetworkConfig(containerId: string): any {
    const policy = this.getPolicy(containerId);

    if (!policy.enabled) {
      return {
        NetworkMode: 'none'
      };
    }

    // Create custom network configuration
    const networkConfig: any = {
      NetworkMode: 'bridge'
    };

    // Add DNS configuration if specified
    if (policy.dnsServers && policy.dnsServers.length > 0) {
      networkConfig.Dns = policy.dnsServers;
    }

    return networkConfig;
  }

  /**
   * Generate iptables rules for network isolation
   */
  generateIptablesRules(containerId: string): string[] {
    const policy = this.getPolicy(containerId);
    const rules: string[] = [];

    if (!policy.enabled) {
      // Block all network access
      rules.push('iptables -A OUTPUT -j DROP');
      return rules;
    }

    // Allow loopback
    rules.push('iptables -A OUTPUT -o lo -j ACCEPT');
    rules.push('iptables -A INPUT -i lo -j ACCEPT');

    // Allow established connections
    rules.push('iptables -A OUTPUT -m state --state ESTABLISHED,RELATED -j ACCEPT');

    // Allow specific hosts and ports
    for (const host of policy.allowedHosts) {
      for (const port of policy.allowedPorts) {
        rules.push(`iptables -A OUTPUT -d ${host} -p tcp --dport ${port} -j ACCEPT`);
      }
    }

    // Allow DNS if not restricted
    if (!policy.dnsServers || policy.dnsServers.length === 0) {
      rules.push('iptables -A OUTPUT -p udp --dport 53 -j ACCEPT');
    } else {
      for (const dnsServer of policy.dnsServers) {
        rules.push(`iptables -A OUTPUT -d ${dnsServer} -p udp --dport 53 -j ACCEPT`);
      }
    }

    // Drop everything else
    rules.push('iptables -A OUTPUT -j DROP');

    return rules;
  }

  /**
   * Validate host against security policies
   */
  validateHost(host: string): { valid: boolean; reason?: string } {
    // Check for localhost variations first (more specific)
    if (this.isLocalhostAddress(host)) {
      return {
        valid: false,
        reason: 'Access to localhost is not allowed'
      };
    }

    // Check for metadata services (cloud providers)
    if (this.isMetadataService(host)) {
      return {
        valid: false,
        reason: 'Access to cloud metadata services is not allowed'
      };
    }

    // Check for private/internal addresses
    if (this.isPrivateAddress(host)) {
      return {
        valid: false,
        reason: 'Access to private/internal addresses is not allowed'
      };
    }

    return { valid: true };
  }

  /**
   * Clean up resources for a container
   */
  cleanup(containerId: string): void {
    this.policies.delete(containerId);
    this.stats.delete(containerId);
  }

  /**
   * Get summary of all network activity
   */
  getGlobalStats(): {
    totalContainers: number;
    totalRequests: number;
    totalAllowed: number;
    totalBlocked: number;
    totalBandwidth: number;
  } {
    let totalRequests = 0;
    let totalAllowed = 0;
    let totalBlocked = 0;
    let totalBandwidth = 0;

    for (const stats of this.stats.values()) {
      totalRequests += stats.totalRequests;
      totalAllowed += stats.allowedRequests;
      totalBlocked += stats.blockedRequests;
      totalBandwidth += stats.bytesSent + stats.bytesReceived;
    }

    return {
      totalContainers: this.stats.size,
      totalRequests,
      totalAllowed,
      totalBlocked,
      totalBandwidth
    };
  }

  private isPrivateAddress(host: string): boolean {
    // IPv4 private ranges
    const privateRanges = [
      /^10\./,
      /^172\.(1[6-9]|2[0-9]|3[0-1])\./,
      /^192\.168\./,
      /^169\.254\./, // Link-local
      /^127\./, // Loopback
    ];

    return privateRanges.some(range => range.test(host));
  }

  private isLocalhostAddress(host: string): boolean {
    const localhostPatterns = [
      'localhost',
      '127.0.0.1',
      '::1',
      '0.0.0.0'
    ];

    return localhostPatterns.includes(host.toLowerCase());
  }

  private isMetadataService(host: string): boolean {
    const metadataServices = [
      '169.254.169.254', // AWS, Azure, GCP
      '169.254.169.253', // AWS
      'metadata.google.internal',
      'metadata.azure.com'
    ];

    return metadataServices.includes(host.toLowerCase());
  }
}

/**
 * Default network policies for different security levels
 */
export const NETWORK_POLICIES = {
  /** No network access */
  ISOLATED: {
    enabled: false,
    allowedHosts: [],
    allowedPorts: [],
    logRequests: true
  } as NetworkPolicy,

  /** Limited network access for package managers */
  PACKAGE_MANAGER: {
    enabled: true,
    allowedHosts: [
      'registry.npmjs.org',
      'pypi.org',
      'files.pythonhosted.org',
      'repo1.maven.org',
      'central.maven.org',
      'crates.io',
      'github.com',
      'api.github.com'
    ],
    allowedPorts: [80, 443],
    logRequests: true
  } as NetworkPolicy,

  /** Web access for testing */
  WEB_ACCESS: {
    enabled: true,
    allowedHosts: [], // Allow all hosts
    allowedPorts: [80, 443],
    logRequests: true
  } as NetworkPolicy,

  /** Development access with common services */
  DEVELOPMENT: {
    enabled: true,
    allowedHosts: [
      '*.github.com',
      '*.githubusercontent.com',
      '*.npmjs.org',
      '*.pypi.org',
      '*.maven.org',
      '*.docker.io',
      '*.docker.com'
    ],
    allowedPorts: [80, 443, 22], // HTTP, HTTPS, SSH
    logRequests: true
  } as NetworkPolicy
};