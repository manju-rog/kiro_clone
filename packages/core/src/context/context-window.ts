import { ContextChunk, ContextWindow, TokenCounter } from './context-retrieval.js';
import { CodeChunk } from './types.js';

export interface WindowManagementOptions {
  maxTokens: number;
  reserveTokens?: number; // Tokens to reserve for response
  chunkOverlapTokens?: number;
  prioritizeComplete?: boolean; // Prefer complete functions/classes
  allowPartialChunks?: boolean;
  minChunkTokens?: number;
}

export interface ChunkCoherence {
  maintainFunctionBoundaries: boolean;
  maintainClassBoundaries: boolean;
  maintainBlockBoundaries: boolean;
  respectIndentation: boolean;
  preserveComments: boolean;
}

export interface WindowOptimization {
  deduplicateContent: boolean;
  mergeAdjacentChunks: boolean;
  prioritizeUniqueContent: boolean;
  removeBoilerplate: boolean;
}

export class ContextWindowManager {
  private tokenCounter: TokenCounter;

  constructor(tokenCounter: TokenCounter) {
    this.tokenCounter = tokenCounter;
  }

  async optimizeWindow(
    chunks: ContextChunk[],
    options: WindowManagementOptions,
    coherence: ChunkCoherence = this.getDefaultCoherence(),
    optimization: WindowOptimization = this.getDefaultOptimization()
  ): Promise<ContextWindow> {
    // Step 1: Apply optimizations
    let optimizedChunks = chunks;
    
    if (optimization.deduplicateContent) {
      optimizedChunks = this.deduplicateChunks(optimizedChunks);
    }
    
    if (optimization.mergeAdjacentChunks) {
      optimizedChunks = await this.mergeAdjacentChunks(optimizedChunks, options);
    }
    
    if (optimization.removeBoilerplate) {
      optimizedChunks = this.removeBoilerplate(optimizedChunks);
    }

    // Step 2: Ensure coherence
    const coherentChunks = await this.ensureCoherence(optimizedChunks, coherence, options);

    // Step 3: Fit within token budget
    const budgetedChunks = await this.fitWithinBudget(coherentChunks, options);

    // Step 4: Generate final citations
    const citations = budgetedChunks.flatMap(chunk => chunk.citations);

    // Step 5: Calculate final token count
    const totalTokens = budgetedChunks.reduce((sum, chunk) => sum + chunk.tokenCount, 0);

    return {
      maxTokens: options.maxTokens,
      currentTokens: totalTokens,
      chunks: budgetedChunks,
      citations,
    };
  }

  async rechunkForCoherence(
    chunk: ContextChunk,
    coherence: ChunkCoherence,
    options: WindowManagementOptions
  ): Promise<ContextChunk[]> {
    const lines = chunk.content.split('\n');
    const newChunks: ContextChunk[] = [];
    
    if (coherence.maintainFunctionBoundaries) {
      return this.rechunkByFunctions(chunk, options);
    }
    
    if (coherence.maintainClassBoundaries) {
      return this.rechunkByClasses(chunk, options);
    }
    
    if (coherence.maintainBlockBoundaries) {
      return this.rechunkByBlocks(chunk, options);
    }

    // Default: split by token count while respecting line boundaries
    return this.rechunkByTokens(chunk, options);
  }

  private async rechunkByFunctions(
    chunk: ContextChunk,
    options: WindowManagementOptions
  ): Promise<ContextChunk[]> {
    // This would use AST parsing to identify function boundaries
    // For now, implement a simple line-based approach
    const lines = chunk.content.split('\n');
    const chunks: ContextChunk[] = [];
    let currentChunk: string[] = [];
    let currentStartLine = chunk.startLine;
    let inFunction = false;
    let braceCount = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      currentChunk.push(line);

      // Simple function detection (language-agnostic)
      if (this.isFunctionStart(line)) {
        inFunction = true;
        braceCount = 0;
      }

      if (inFunction) {
        braceCount += (line.match(/\{/g) || []).length;
        braceCount -= (line.match(/\}/g) || []).length;

        if (braceCount === 0 && line.includes('}')) {
          // End of function
          const chunkContent = currentChunk.join('\n');
          const tokenCount = await this.tokenCounter.countTokens(chunkContent);

          if (tokenCount >= (options.minChunkTokens || 10)) {
            chunks.push({
              ...chunk,
              id: `${chunk.id}-func-${chunks.length}`,
              content: chunkContent,
              startLine: currentStartLine,
              endLine: currentStartLine + currentChunk.length - 1,
              tokenCount,
              chunkType: 'function',
            });
          }

          currentChunk = [];
          currentStartLine = chunk.startLine + i + 1;
          inFunction = false;
        }
      }
    }

    // Handle remaining content
    if (currentChunk.length > 0) {
      const chunkContent = currentChunk.join('\n');
      const tokenCount = await this.tokenCounter.countTokens(chunkContent);

      if (tokenCount >= (options.minChunkTokens || 10)) {
        chunks.push({
          ...chunk,
          id: `${chunk.id}-remainder`,
          content: chunkContent,
          startLine: currentStartLine,
          endLine: currentStartLine + currentChunk.length - 1,
          tokenCount,
        });
      }
    }

    return chunks.length > 0 ? chunks : [chunk];
  }

  private async rechunkByClasses(
    chunk: ContextChunk,
    options: WindowManagementOptions
  ): Promise<ContextChunk[]> {
    // Similar to function rechunking but for classes
    const lines = chunk.content.split('\n');
    const chunks: ContextChunk[] = [];
    let currentChunk: string[] = [];
    let currentStartLine = chunk.startLine;
    let inClass = false;
    let braceCount = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      currentChunk.push(line);

      if (this.isClassStart(line)) {
        inClass = true;
        braceCount = 0;
      }

      if (inClass) {
        braceCount += (line.match(/\{/g) || []).length;
        braceCount -= (line.match(/\}/g) || []).length;

        if (braceCount === 0 && line.includes('}')) {
          const chunkContent = currentChunk.join('\n');
          const tokenCount = await this.tokenCounter.countTokens(chunkContent);

          if (tokenCount >= (options.minChunkTokens || 10)) {
            chunks.push({
              ...chunk,
              id: `${chunk.id}-class-${chunks.length}`,
              content: chunkContent,
              startLine: currentStartLine,
              endLine: currentStartLine + currentChunk.length - 1,
              tokenCount,
              chunkType: 'class',
            });
          }

          currentChunk = [];
          currentStartLine = chunk.startLine + i + 1;
          inClass = false;
        }
      }
    }

    return chunks.length > 0 ? chunks : [chunk];
  }

  private async rechunkByBlocks(
    chunk: ContextChunk,
    options: WindowManagementOptions
  ): Promise<ContextChunk[]> {
    // Split by logical blocks (functions, classes, etc.)
    const lines = chunk.content.split('\n');
    const chunks: ContextChunk[] = [];
    let currentChunk: string[] = [];
    let currentStartLine = chunk.startLine;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      currentChunk.push(line);

      // Check if this is a natural break point
      if (this.isBlockBoundary(line, lines[i + 1])) {
        const chunkContent = currentChunk.join('\n');
        const tokenCount = await this.tokenCounter.countTokens(chunkContent);

        if (tokenCount >= (options.minChunkTokens || 10)) {
          chunks.push({
            ...chunk,
            id: `${chunk.id}-block-${chunks.length}`,
            content: chunkContent,
            startLine: currentStartLine,
            endLine: currentStartLine + currentChunk.length - 1,
            tokenCount,
            chunkType: 'block',
          });

          currentChunk = [];
          currentStartLine = chunk.startLine + i + 1;
        }
      }
    }

    return chunks.length > 0 ? chunks : [chunk];
  }

  private async rechunkByTokens(
    chunk: ContextChunk,
    options: WindowManagementOptions
  ): Promise<ContextChunk[]> {
    const maxTokensPerChunk = Math.floor(options.maxTokens / 4); // Conservative chunking
    const lines = chunk.content.split('\n');
    const chunks: ContextChunk[] = [];
    let currentChunk: string[] = [];
    let currentTokens = 0;
    let currentStartLine = chunk.startLine;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const lineTokens = await this.tokenCounter.countTokens(line);

      if (currentTokens + lineTokens > maxTokensPerChunk && currentChunk.length > 0) {
        // Create chunk from current content
        const chunkContent = currentChunk.join('\n');
        chunks.push({
          ...chunk,
          id: `${chunk.id}-token-${chunks.length}`,
          content: chunkContent,
          startLine: currentStartLine,
          endLine: currentStartLine + currentChunk.length - 1,
          tokenCount: currentTokens,
        });

        // Start new chunk with overlap if specified
        const overlapLines = options.chunkOverlapTokens 
          ? Math.min(3, currentChunk.length) 
          : 0;
        
        currentChunk = overlapLines > 0 
          ? currentChunk.slice(-overlapLines)
          : [];
        currentTokens = overlapLines > 0 
          ? await this.tokenCounter.countTokens(currentChunk.join('\n'))
          : 0;
        currentStartLine = chunk.startLine + i - overlapLines;
      }

      currentChunk.push(line);
      currentTokens += lineTokens;
    }

    // Handle remaining content
    if (currentChunk.length > 0) {
      const chunkContent = currentChunk.join('\n');
      chunks.push({
        ...chunk,
        id: `${chunk.id}-token-final`,
        content: chunkContent,
        startLine: currentStartLine,
        endLine: currentStartLine + currentChunk.length - 1,
        tokenCount: currentTokens,
      });
    }

    return chunks;
  }

  private deduplicateChunks(chunks: ContextChunk[]): ContextChunk[] {
    const seen = new Set<string>();
    const deduplicated: ContextChunk[] = [];

    for (const chunk of chunks) {
      const contentHash = this.hashContent(chunk.content);
      if (!seen.has(contentHash)) {
        seen.add(contentHash);
        deduplicated.push(chunk);
      }
    }

    return deduplicated;
  }

  private async mergeAdjacentChunks(
    chunks: ContextChunk[],
    options: WindowManagementOptions
  ): Promise<ContextChunk[]> {
    const merged: ContextChunk[] = [];
    let currentChunk: ContextChunk | null = null;

    for (const chunk of chunks) {
      if (!currentChunk) {
        currentChunk = chunk;
        continue;
      }

      // Check if chunks are adjacent and from the same file
      if (
        currentChunk.filePath === chunk.filePath &&
        currentChunk.endLine + 1 >= chunk.startLine - 1
      ) {
        // Merge chunks
        const mergedContent = currentChunk.content + '\n' + chunk.content;
        const mergedTokens = await this.tokenCounter.countTokens(mergedContent);

        if (mergedTokens <= options.maxTokens * 0.3) { // Don't create overly large chunks
          currentChunk = {
            ...currentChunk,
            id: `${currentChunk.id}-merged-${chunk.id}`,
            content: mergedContent,
            endLine: chunk.endLine,
            tokenCount: mergedTokens,
            symbols: [...new Set([...currentChunk.symbols, ...chunk.symbols])],
            finalScore: Math.max(currentChunk.finalScore, chunk.finalScore),
            citations: [...currentChunk.citations, ...chunk.citations],
          };
          continue;
        }
      }

      // Can't merge, add current chunk and start new one
      merged.push(currentChunk);
      currentChunk = chunk;
    }

    if (currentChunk) {
      merged.push(currentChunk);
    }

    return merged;
  }

  private removeBoilerplate(chunks: ContextChunk[]): ContextChunk[] {
    return chunks.filter(chunk => {
      // Remove chunks that are mostly boilerplate
      const content = chunk.content.toLowerCase();
      
      // Skip import-only chunks
      if (content.split('\n').every(line => 
        line.trim() === '' || 
        line.trim().startsWith('import ') || 
        line.trim().startsWith('from ') ||
        line.trim().startsWith('//')
      )) {
        return false;
      }

      // Skip very short chunks with no meaningful content
      if (chunk.tokenCount < 20 && !chunk.symbols.length) {
        return false;
      }

      return true;
    });
  }

  private async ensureCoherence(
    chunks: ContextChunk[],
    coherence: ChunkCoherence,
    options: WindowManagementOptions
  ): Promise<ContextChunk[]> {
    const coherentChunks: ContextChunk[] = [];

    for (const chunk of chunks) {
      const rechunked = await this.rechunkForCoherence(chunk, coherence, options);
      coherentChunks.push(...rechunked);
    }

    return coherentChunks;
  }

  private async fitWithinBudget(
    chunks: ContextChunk[],
    options: WindowManagementOptions
  ): Promise<ContextChunk[]> {
    const reserveTokens = options.reserveTokens || Math.floor(options.maxTokens * 0.2);
    const availableTokens = options.maxTokens - reserveTokens;
    
    const selected: ContextChunk[] = [];
    let currentTokens = 0;

    // Sort by final score (highest first)
    const sortedChunks = [...chunks].sort((a, b) => b.finalScore - a.finalScore);

    for (const chunk of sortedChunks) {
      if (currentTokens + chunk.tokenCount <= availableTokens) {
        selected.push(chunk);
        currentTokens += chunk.tokenCount;
      } else if (options.allowPartialChunks) {
        // Try to fit a partial chunk
        const remainingTokens = availableTokens - currentTokens;
        if (remainingTokens > (options.minChunkTokens || 50)) {
          const partialChunk = await this.createPartialChunk(chunk, remainingTokens);
          if (partialChunk) {
            selected.push(partialChunk);
            break;
          }
        }
      }
    }

    return selected;
  }

  private async createPartialChunk(
    chunk: ContextChunk,
    maxTokens: number
  ): Promise<ContextChunk | null> {
    const lines = chunk.content.split('\n');
    let partialContent = '';
    let tokenCount = 0;

    for (const line of lines) {
      const lineTokens = await this.tokenCounter.countTokens(line);
      if (tokenCount + lineTokens > maxTokens) {
        break;
      }
      partialContent += (partialContent ? '\n' : '') + line;
      tokenCount += lineTokens;
    }

    if (tokenCount < 20) { // Too small to be useful
      return null;
    }

    return {
      ...chunk,
      id: `${chunk.id}-partial`,
      content: partialContent,
      endLine: chunk.startLine + partialContent.split('\n').length - 1,
      tokenCount,
    };
  }

  // Utility methods
  public isFunctionStart(line: string): boolean {
    const trimmed = line.trim();
    return (
      /^\s*function\s+\w+/.test(line) ||
      /^\s*def\s+\w+/.test(line) ||
      /^\s*func\s+\w+/.test(line) ||
      /^\s*(public|private|protected)?\s*(static)?\s*(async)?\s*\w+\s*\([^)]*\)\s*(:|\{|=>)/.test(line)
    );
  }

  public isClassStart(line: string): boolean {
    const trimmed = line.trim();
    return (
      /^\s*class\s+\w+/.test(line) ||
      /^\s*interface\s+\w+/.test(line) ||
      /^\s*struct\s+\w+/.test(line) ||
      /^\s*enum\s+\w+/.test(line)
    );
  }

  public isBlockBoundary(currentLine: string, nextLine?: string): boolean {
    const current = currentLine.trim();
    const next = nextLine?.trim() || '';

    // Empty line followed by non-empty line
    if (current === '' && next !== '') {
      return true;
    }

    // End of block (closing brace)
    if (current.endsWith('}') || current.endsWith('};')) {
      return true;
    }

    // Comment blocks
    if (current.startsWith('//') && !next.startsWith('//')) {
      return true;
    }

    return false;
  }

  private hashContent(content: string): string {
    // Simple hash function for content deduplication
    let hash = 0;
    for (let i = 0; i < content.length; i++) {
      const char = content.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32-bit integer
    }
    return hash.toString();
  }

  private getDefaultCoherence(): ChunkCoherence {
    return {
      maintainFunctionBoundaries: true,
      maintainClassBoundaries: true,
      maintainBlockBoundaries: true,
      respectIndentation: true,
      preserveComments: true,
    };
  }

  private getDefaultOptimization(): WindowOptimization {
    return {
      deduplicateContent: true,
      mergeAdjacentChunks: true,
      prioritizeUniqueContent: true,
      removeBoilerplate: true,
    };
  }
}