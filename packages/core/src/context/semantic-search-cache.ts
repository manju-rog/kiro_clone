import type { SearchQuery, SearchResult } from '../types/index.js';

export interface CacheOptions {
  ttlMs: number;
  maxEntries?: number;
}

export interface SearchEngineLike {
  search(query: SearchQuery): Promise<SearchResult[]>;
}

/**
 * Simple in-memory caching wrapper for a search engine.
 * Defaults to no-op if ttlMs <= 0.
 */
export class CachedSearchEngine implements SearchEngineLike {
  private cache: Map<string, { expires: number; results: SearchResult[] }> = new Map();
  private options: CacheOptions;

  constructor(private readonly inner: SearchEngineLike, options?: Partial<CacheOptions>) {
    this.options = { ttlMs: 0, maxEntries: 500, ...options } as CacheOptions;
  }

  async search(query: SearchQuery): Promise<SearchResult[]> {
    if (this.options.ttlMs <= 0) {
      return this.inner.search(query);
    }

    const key = this.key(query);
    const now = Date.now();
    const cached = this.cache.get(key);
    if (cached && cached.expires > now) {
      return cached.results;
    }

    const results = await this.inner.search(query);
    this.evictIfNeeded();
    this.cache.set(key, { expires: now + this.options.ttlMs, results });
    return results;
  }

  private key(q: SearchQuery): string {
    return JSON.stringify({
      text: q.text || '',
      regex: q.regex || '',
      filePattern: q.filePattern || '',
      symbolType: q.symbolType || '',
      semantic: !!q.semantic,
      maxResults: q.maxResults || 0
    });
  }

  private evictIfNeeded(): void {
    if (!this.options.maxEntries) return;
    if (this.cache.size < this.options.maxEntries) return;
    // naive eviction: remove oldest expired first, then oldest
    const entries = Array.from(this.cache.entries());
    entries.sort((a, b) => a[1].expires - b[1].expires);
    const toDelete = Math.ceil(this.cache.size / 10);
    for (let i = 0; i < toDelete; i++) {
      const k = entries[i]?.[0];
      if (k) this.cache.delete(k);
    }
  }
}

