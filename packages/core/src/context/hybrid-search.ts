import { SearchQuery, SearchResult, CodeChunk, SymbolIndex } from './types.js';
import { VectorStore } from './vector-store.js';
import { EmbeddingService } from './embedding-service.js';

export interface HybridSearchEngine {
  search(query: SearchQuery): Promise<SearchResult[]>;
  addSearchProvider(provider: SearchProvider): void;
  removeSearchProvider(providerId: string): void;
}

export interface SearchProvider {
  id: string;
  name: string;
  weight: number;
  search(query: SearchQuery): Promise<SearchResult[]>;
}

export class DefaultHybridSearchEngine implements HybridSearchEngine {
  private providers: Map<string, SearchProvider> = new Map();
  private vectorStore: VectorStore;
  private embeddingService: EmbeddingService;
  private symbolIndex: SymbolIndex;

  constructor(vectorStore: VectorStore, embeddingService: EmbeddingService, symbolIndex: SymbolIndex) {
    this.vectorStore = vectorStore;
    this.embeddingService = embeddingService;
    this.symbolIndex = symbolIndex;

    // Register default search providers
    this.addSearchProvider(new KeywordSearchProvider());
    this.addSearchProvider(new RegexSearchProvider());
    this.addSearchProvider(new ASTSearchProvider(symbolIndex));
    this.addSearchProvider(new SemanticSearchProvider(vectorStore, embeddingService));
  }

  addSearchProvider(provider: SearchProvider): void {
    this.providers.set(provider.id, provider);
  }

  removeSearchProvider(providerId: string): void {
    this.providers.delete(providerId);
  }

  async search(query: SearchQuery): Promise<SearchResult[]> {
    const allResults: SearchResult[] = [];
    const resultMap = new Map<string, SearchResult>();

    // Execute searches in parallel
    const searchPromises = Array.from(this.providers.values()).map(async (provider) => {
      try {
        const results = await provider.search(query);
        return { provider, results };
      } catch (error) {
        console.warn(`Search provider ${provider.id} failed:`, error);
        return { provider, results: [] };
      }
    });

    const providerResults = await Promise.all(searchPromises);

    // Combine and weight results
    for (const { provider, results } of providerResults) {
      for (const result of results) {
        const chunkId = result.chunk.id;
        const weightedScore = result.score * provider.weight;

        if (resultMap.has(chunkId)) {
          // Combine scores using weighted average
          const existing = resultMap.get(chunkId)!;
          const combinedScore = this.combineScores(existing.score, weightedScore);
          
          resultMap.set(chunkId, {
            ...existing,
            score: combinedScore,
            matchType: 'hybrid',
            highlights: [...existing.highlights, ...result.highlights],
          });
        } else {
          resultMap.set(chunkId, {
            ...result,
            score: weightedScore,
          });
        }
      }
    }

    // Convert to array and apply post-processing
    allResults.push(...resultMap.values());

    // Apply recency and locality boosting
    const boostedResults = this.applyRecencyAndLocalityBoosting(allResults, query);

    // Sort by final score and limit results
    boostedResults.sort((a, b) => b.score - a.score);

    return boostedResults.slice(0, query.maxResults);
  }

  private combineScores(score1: number, score2: number): number {
    // Use harmonic mean for combining scores to avoid over-boosting
    return (2 * score1 * score2) / (score1 + score2);
  }

  private applyRecencyAndLocalityBoosting(results: SearchResult[], query: SearchQuery): SearchResult[] {
    const now = new Date();
    const maxAge = 30 * 24 * 60 * 60 * 1000; // 30 days in milliseconds

    return results.map(result => {
      let boostedScore = result.score;

      // Recency boost - newer files get higher scores
      const age = now.getTime() - result.chunk.updatedAt.getTime();
      const recencyFactor = Math.max(0.1, 1 - (age / maxAge));
      boostedScore *= (0.8 + 0.2 * recencyFactor); // 20% recency boost

      // Locality boost - files in similar directories get higher scores
      if (query.filePattern) {
        const patternParts = query.filePattern.split('/');
        const fileParts = result.chunk.filePath.split('/');
        
        let commonParts = 0;
        for (let i = 0; i < Math.min(patternParts.length, fileParts.length); i++) {
          if (patternParts[i] === fileParts[i]) {
            commonParts++;
          } else {
            break;
          }
        }
        
        const localityFactor = commonParts / Math.max(patternParts.length, fileParts.length);
        boostedScore *= (0.9 + 0.1 * localityFactor); // 10% locality boost
      }

      return {
        ...result,
        score: boostedScore,
      };
    });
  }
}

// Keyword search provider
class KeywordSearchProvider implements SearchProvider {
  id = 'keyword';
  name = 'Keyword Search';
  weight = 0.3;

  async search(query: SearchQuery): Promise<SearchResult[]> {
    if (!query.text) {
      return [];
    }

    // This is a simplified implementation - in practice, you'd use a proper text search engine
    // For now, we'll return empty results as this would typically integrate with ripgrep or similar
    return [];
  }
}

// Regex search provider
class RegexSearchProvider implements SearchProvider {
  id = 'regex';
  name = 'Regex Search';
  weight = 0.4;

  async search(query: SearchQuery): Promise<SearchResult[]> {
    if (!query.regex) {
      return [];
    }

    // This is a simplified implementation - in practice, you'd use ripgrep or similar
    // For now, we'll return empty results
    return [];
  }
}

// AST-based search provider
class ASTSearchProvider implements SearchProvider {
  id = 'ast';
  name = 'AST Search';
  weight = 0.5;

  constructor(private symbolIndex: SymbolIndex) {}

  async search(query: SearchQuery): Promise<SearchResult[]> {
    const results: SearchResult[] = [];

    // Search by symbol type
    if (query.symbolType) {
      const symbolIds = this.symbolIndex.symbolsByType[query.symbolType] || [];
      
      for (const symbolId of symbolIds) {
        const symbol = this.symbolIndex.symbols[symbolId];
        if (!symbol) continue;

        // Check if symbol name matches query text
        if (query.text && !symbol.name.toLowerCase().includes(query.text.toLowerCase())) {
          continue;
        }

        // Create a mock chunk for the symbol (in practice, you'd retrieve from vector store)
        const chunk: CodeChunk = {
          id: `symbol-${symbolId}`,
          filePath: '', // Would need to be resolved from symbol
          content: symbol.name,
          startLine: symbol.range.start.line,
          endLine: symbol.range.end.line,
          language: '', // Would need to be resolved
          chunkType: 'function', // Would map from symbol type
          symbols: [symbol.name],
          metadata: { symbolType: symbol.type },
          createdAt: new Date(),
          updatedAt: new Date(),
        };

        results.push({
          chunk,
          score: this.calculateSymbolScore(symbol, query),
          matchType: 'ast',
          highlights: [],
          citations: [],
        });
      }
    }

    return results;
  }

  private calculateSymbolScore(symbol: any, query: SearchQuery): number {
    let score = 0.5; // Base score

    // Exact name match gets higher score
    if (query.text && symbol.name.toLowerCase() === query.text.toLowerCase()) {
      score += 0.4;
    } else if (query.text && symbol.name.toLowerCase().includes(query.text.toLowerCase())) {
      score += 0.2;
    }

    // Symbol type match
    if (query.symbolType && symbol.type === query.symbolType) {
      score += 0.3;
    }

    return Math.min(1.0, score);
  }
}

// Semantic search provider
class SemanticSearchProvider implements SearchProvider {
  id = 'semantic';
  name = 'Semantic Search';
  weight = 0.8;

  constructor(
    private vectorStore: VectorStore,
    private embeddingService: EmbeddingService
  ) {}

  async search(query: SearchQuery): Promise<SearchResult[]> {
    if (!query.semantic || !query.text) {
      return [];
    }

    try {
      // Generate embedding for the query
      const queryEmbedding = await this.embeddingService.generateEmbedding(query.text);

      // Search for similar chunks
      const results = await this.vectorStore.searchSimilar(
        queryEmbedding,
        query.maxResults,
        query.threshold
      );

      // Filter by language if specified
      if (query.language) {
        return results.filter(result => result.chunk.language === query.language);
      }

      return results;
    } catch (error) {
      console.warn('Semantic search failed:', error);
      return [];
    }
  }
}

// Utility function to create a default hybrid search engine
export function createHybridSearchEngine(
  vectorStore: VectorStore,
  embeddingService: EmbeddingService,
  symbolIndex: SymbolIndex
): HybridSearchEngine {
  return new DefaultHybridSearchEngine(vectorStore, embeddingService, symbolIndex);
}