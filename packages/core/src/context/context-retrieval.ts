import { SearchQuery, SearchResult, CodeChunk, SymbolIndex } from './types.js';
import { HybridSearchEngine } from './hybrid-search.js';

export interface ContextWindow {
  maxTokens: number;
  currentTokens: number;
  chunks: ContextChunk[];
  citations: Citation[];
}

export interface ContextChunk {
  id: string;
  filePath: string;
  content: string;
  startLine: number;
  endLine: number;
  language: string;
  chunkType: 'function' | 'class' | 'method' | 'block' | 'file';
  symbols: string[];
  tokenCount: number;
  relevanceScore: number;
  recencyScore: number;
  finalScore: number;
  metadata: Record<string, any>;
  citations: Citation[];
}

export interface Citation {
  filePath: string;
  lineRange: {
    start: number;
    end: number;
  };
  chunkId: string;
  content: string;
  language: string;
  symbols: string[];
  actionType?: 'open_file' | 'preview_diff' | 'view_context';
  metadata?: Record<string, any>;
}

export interface ContextRetrievalOptions {
  maxTokens: number;
  maxChunks?: number;
  prioritizeRecency?: boolean;
  prioritizeRelevance?: boolean;
  includeSymbols?: boolean;
  includeDependencies?: boolean;
  respectLanguageBoundaries?: boolean;
  minChunkSize?: number;
  overlapSize?: number;
}

export interface ContextPrioritization {
  relevanceWeight: number;
  recencyWeight: number;
  localityWeight: number;
  symbolWeight: number;
  dependencyWeight: number;
}

export class ContextRetrievalEngine {
  private searchEngine: HybridSearchEngine;
  private symbolIndex: SymbolIndex;
  private tokenCounter: TokenCounter;

  constructor(
    searchEngine: HybridSearchEngine,
    symbolIndex: SymbolIndex,
    tokenCounter: TokenCounter
  ) {
    this.searchEngine = searchEngine;
    this.symbolIndex = symbolIndex;
    this.tokenCounter = tokenCounter;
  }

  async retrieveContext(
    query: SearchQuery,
    options: ContextRetrievalOptions
  ): Promise<ContextWindow> {
    // Step 1: Get initial search results
    const searchResults = await this.searchEngine.search({
      ...query,
      maxResults: Math.max(options.maxChunks || 100, 200), // Get more results for better selection
    });

    // Step 2: Convert search results to context chunks with token counting
    const contextChunks = await this.convertToContextChunks(searchResults, options);

    // Step 3: Apply prioritization and scoring
    const prioritizedChunks = this.prioritizeChunks(contextChunks, query, options);

    // Step 4: Select chunks within token budget
    const selectedChunks = this.selectChunksWithinBudget(prioritizedChunks, options);

    // Step 5: Enhance chunks with dependencies and symbols if requested
    const enhancedChunks = await this.enhanceChunksWithContext(selectedChunks, options);

    // Step 6: Generate citations
    const citations = this.generateCitations(enhancedChunks);

    // Step 7: Calculate final token count
    const totalTokens = enhancedChunks.reduce((sum, chunk) => sum + chunk.tokenCount, 0);

    return {
      maxTokens: options.maxTokens,
      currentTokens: totalTokens,
      chunks: enhancedChunks,
      citations,
    };
  }

  private async convertToContextChunks(
    searchResults: SearchResult[],
    options: ContextRetrievalOptions
  ): Promise<ContextChunk[]> {
    const contextChunks: ContextChunk[] = [];

    for (const result of searchResults) {
      const chunk = result.chunk;
      
      // Count tokens in the chunk content
      const tokenCount = await this.tokenCounter.countTokens(chunk.content);
      
      // Skip chunks that are too small or too large
      if (options.minChunkSize && tokenCount < options.minChunkSize) {
        continue;
      }

      const contextChunk: ContextChunk = {
        id: chunk.id,
        filePath: chunk.filePath,
        content: chunk.content,
        startLine: chunk.startLine,
        endLine: chunk.endLine,
        language: chunk.language,
        chunkType: chunk.chunkType,
        symbols: chunk.symbols,
        tokenCount,
        relevanceScore: result.score,
        recencyScore: this.calculateRecencyScore(chunk.updatedAt),
        finalScore: 0, // Will be calculated in prioritization
        metadata: chunk.metadata,
        citations: result.citations.map(citation => ({
          ...citation,
          chunkId: chunk.id,
          content: chunk.content,
          language: chunk.language,
          symbols: chunk.symbols,
          actionType: 'view_context' as const,
        })),
      };

      contextChunks.push(contextChunk);
    }

    return contextChunks;
  }

  private prioritizeChunks(
    chunks: ContextChunk[],
    query: SearchQuery,
    options: ContextRetrievalOptions
  ): ContextChunk[] {
    const prioritization: ContextPrioritization = {
      relevanceWeight: options.prioritizeRelevance ? 0.4 : 0.3,
      recencyWeight: options.prioritizeRecency ? 0.3 : 0.2,
      localityWeight: 0.2,
      symbolWeight: options.includeSymbols ? 0.2 : 0.1,
      dependencyWeight: options.includeDependencies ? 0.2 : 0.1,
    };

    return chunks.map(chunk => {
      const localityScore = this.calculateLocalityScore(chunk, query);
      const symbolScore = this.calculateSymbolScore(chunk, query);
      const dependencyScore = this.calculateDependencyScore(chunk, query);

      const finalScore = 
        chunk.relevanceScore * prioritization.relevanceWeight +
        chunk.recencyScore * prioritization.recencyWeight +
        localityScore * prioritization.localityWeight +
        symbolScore * prioritization.symbolWeight +
        dependencyScore * prioritization.dependencyWeight;

      return {
        ...chunk,
        finalScore,
      };
    }).sort((a, b) => b.finalScore - a.finalScore);
  }

  private selectChunksWithinBudget(
    chunks: ContextChunk[],
    options: ContextRetrievalOptions
  ): ContextChunk[] {
    const selected: ContextChunk[] = [];
    let currentTokens = 0;
    const maxChunks = options.maxChunks || 50;

    for (const chunk of chunks) {
      if (selected.length >= maxChunks) {
        break;
      }

      if (currentTokens + chunk.tokenCount <= options.maxTokens) {
        selected.push(chunk);
        currentTokens += chunk.tokenCount;
      }
    }

    return selected;
  }

  private async enhanceChunksWithContext(
    chunks: ContextChunk[],
    options: ContextRetrievalOptions
  ): Promise<ContextChunk[]> {
    if (!options.includeSymbols && !options.includeDependencies) {
      return chunks;
    }

    const enhanced: ContextChunk[] = [];

    for (const chunk of chunks) {
      let enhancedChunk = { ...chunk };

      // Add symbol context
      if (options.includeSymbols) {
        enhancedChunk = await this.addSymbolContext(enhancedChunk);
      }

      // Add dependency context
      if (options.includeDependencies) {
        enhancedChunk = await this.addDependencyContext(enhancedChunk);
      }

      enhanced.push(enhancedChunk);
    }

    return enhanced;
  }

  private generateCitations(chunks: ContextChunk[]): Citation[] {
    const citations: Citation[] = [];
    const seenFiles = new Set<string>();

    for (const chunk of chunks) {
      // Add primary citation for the chunk
      citations.push({
        filePath: chunk.filePath,
        lineRange: {
          start: chunk.startLine,
          end: chunk.endLine,
        },
        chunkId: chunk.id,
        content: chunk.content,
        language: chunk.language,
        symbols: chunk.symbols,
        actionType: 'open_file',
        metadata: {
          chunkType: chunk.chunkType,
          relevanceScore: chunk.relevanceScore,
          finalScore: chunk.finalScore,
        },
      });

      // Add file-level citation if not already added
      if (!seenFiles.has(chunk.filePath)) {
        seenFiles.add(chunk.filePath);
        citations.push({
          filePath: chunk.filePath,
          lineRange: {
            start: 1,
            end: -1, // Indicates entire file
          },
          chunkId: chunk.id,
          content: `File: ${chunk.filePath}`,
          language: chunk.language,
          symbols: [],
          actionType: 'open_file',
          metadata: {
            fileLevel: true,
          },
        });
      }
    }

    return citations;
  }

  private calculateRecencyScore(updatedAt: Date): number {
    const now = new Date();
    const ageMs = now.getTime() - updatedAt.getTime();
    const maxAgeMs = 30 * 24 * 60 * 60 * 1000; // 30 days

    // Exponential decay for recency
    return Math.exp(-ageMs / maxAgeMs);
  }

  private calculateLocalityScore(chunk: ContextChunk, query: SearchQuery): number {
    if (!query.filePattern) {
      return 0.5; // Neutral score if no file pattern
    }

    const patternParts = query.filePattern.split('/');
    const fileParts = chunk.filePath.split('/');
    
    let commonParts = 0;
    for (let i = 0; i < Math.min(patternParts.length, fileParts.length); i++) {
      if (patternParts[i] === fileParts[i]) {
        commonParts++;
      } else {
        break;
      }
    }
    
    return commonParts / Math.max(patternParts.length, fileParts.length);
  }

  private calculateSymbolScore(chunk: ContextChunk, query: SearchQuery): number {
    if (!query.text || chunk.symbols.length === 0) {
      return 0.5;
    }

    const queryLower = query.text.toLowerCase();
    let score = 0;

    for (const symbol of chunk.symbols) {
      const symbolLower = symbol.toLowerCase();
      if (symbolLower === queryLower) {
        score += 1.0; // Exact match
      } else if (symbolLower.includes(queryLower)) {
        score += 0.5; // Partial match
      }
    }

    return Math.min(1.0, score / chunk.symbols.length);
  }

  private calculateDependencyScore(chunk: ContextChunk, query: SearchQuery): number {
    // This would analyze dependencies between chunks
    // For now, return a neutral score
    return 0.5;
  }

  private async addSymbolContext(chunk: ContextChunk): Promise<ContextChunk> {
    // Add related symbols from the symbol index
    const relatedSymbols: string[] = [];

    for (const symbol of chunk.symbols) {
      const symbolData = this.symbolIndex.symbols[symbol];
      if (symbolData) {
        relatedSymbols.push(...symbolData.dependencies);
        relatedSymbols.push(...symbolData.references);
      }
    }

    return {
      ...chunk,
      symbols: [...new Set([...chunk.symbols, ...relatedSymbols])],
      metadata: {
        ...chunk.metadata,
        relatedSymbols: relatedSymbols.length,
      },
    };
  }

  private async addDependencyContext(chunk: ContextChunk): Promise<ContextChunk> {
    // Add dependency information
    const dependencies: string[] = [];

    for (const symbol of chunk.symbols) {
      const deps = this.symbolIndex.dependencies[symbol] || [];
      dependencies.push(...deps);
    }

    return {
      ...chunk,
      metadata: {
        ...chunk.metadata,
        dependencies: [...new Set(dependencies)],
      },
    };
  }
}

// Token counting interface
export interface TokenCounter {
  countTokens(text: string): Promise<number>;
  estimateTokens(text: string): number;
}

// Simple token counter implementation
export class SimpleTokenCounter implements TokenCounter {
  async countTokens(text: string): Promise<number> {
    return this.estimateTokens(text);
  }

  estimateTokens(text: string): number {
    // Simple estimation: ~4 characters per token for English text
    // This is a rough approximation - in practice you'd use a proper tokenizer
    return Math.ceil(text.length / 4);
  }
}

// Factory function to create context retrieval engine
export function createContextRetrievalEngine(
  searchEngine: HybridSearchEngine,
  symbolIndex: SymbolIndex,
  tokenCounter?: TokenCounter
): ContextRetrievalEngine {
  return new ContextRetrievalEngine(
    searchEngine,
    symbolIndex,
    tokenCounter || new SimpleTokenCounter()
  );
}