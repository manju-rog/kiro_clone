import { CodeChunk, ChunkingOptions, ASTParseResult, Symbol, Range } from './types.js';
import { createHash } from 'crypto';

export interface CodeChunker {
  chunkFile(filePath: string, content: string, language: string, astResult?: ASTParseResult, options?: ChunkingOptions): CodeChunk[];
  chunkContent(content: string, language: string, astResult?: ASTParseResult, options?: ChunkingOptions): CodeChunk[];
}

export class LanguageAwareChunker implements CodeChunker {
  private readonly defaultOptions: ChunkingOptions = {
    maxChunkSize: 1000,
    overlapSize: 100,
    respectLanguageBoundaries: true,
    includeContext: true,
    minChunkSize: 50,
  };

  chunkFile(filePath: string, content: string, language: string, astResult?: ASTParseResult, options?: ChunkingOptions): CodeChunk[] {
    const opts = { ...this.defaultOptions, ...options };
    const chunks = this.chunkContent(content, language, astResult, opts);
    
    return chunks.map(chunk => ({
      ...chunk,
      filePath,
      id: this.generateChunkId(filePath, chunk.startLine, chunk.endLine),
    }));
  }

  chunkContent(content: string, language: string, astResult?: ASTParseResult, options?: ChunkingOptions): CodeChunk[] {
    const opts = { ...this.defaultOptions, ...options };
    const lines = content.split('\n');
    
    if (opts.respectLanguageBoundaries && astResult && astResult.symbols.length > 0) {
      return this.chunkBySymbols(content, lines, language, astResult, opts);
    } else {
      return this.chunkByLines(content, lines, language, opts);
    }
  }

  private chunkBySymbols(content: string, lines: string[], language: string, astResult: ASTParseResult, options: ChunkingOptions): CodeChunk[] {
    const chunks: CodeChunk[] = [];
    const processedRanges = new Set<string>();

    // Sort symbols by start line to process them in order
    const sortedSymbols = [...astResult.symbols].sort((a, b) => a.range.start.line - b.range.start.line);

    for (const symbol of sortedSymbols) {
      const rangeKey = `${symbol.range.start.line}-${symbol.range.end.line}`;
      
      // Skip if we've already processed this range
      if (processedRanges.has(rangeKey)) {
        continue;
      }

      const symbolChunk = this.createSymbolChunk(symbol, lines, language, options);
      if (symbolChunk && symbolChunk.content.length >= options.minChunkSize) {
        chunks.push(symbolChunk);
        processedRanges.add(rangeKey);
      }
    }

    // Handle remaining content that wasn't covered by symbols
    const uncoveredChunks = this.chunkUncoveredContent(lines, language, processedRanges, options);
    chunks.push(...uncoveredChunks);

    return this.deduplicateAndMerge(chunks, options);
  }

  private createSymbolChunk(symbol: Symbol, lines: string[], language: string, options: ChunkingOptions): CodeChunk | null {
    const startLine = Math.max(0, symbol.range.start.line);
    const endLine = Math.min(lines.length - 1, symbol.range.end.line);
    
    // Add context if requested
    let contextStartLine = startLine;
    let contextEndLine = endLine;
    
    if (options.includeContext) {
      const contextLines = Math.floor(options.overlapSize / 2);
      contextStartLine = Math.max(0, startLine - contextLines);
      contextEndLine = Math.min(lines.length - 1, endLine + contextLines);
    }

    const chunkLines = lines.slice(contextStartLine, contextEndLine + 1);
    const content = chunkLines.join('\n');

    if (content.trim().length < options.minChunkSize) {
      return null;
    }

    const chunkType = this.getChunkTypeFromSymbol(symbol);
    const now = new Date();

    return {
      id: '', // Will be set by caller
      filePath: '', // Will be set by caller
      content,
      startLine: contextStartLine + 1, // Convert to 1-based
      endLine: contextEndLine + 1, // Convert to 1-based
      language,
      chunkType,
      symbols: [symbol.name],
      metadata: {
        symbolType: symbol.type,
        symbolName: symbol.name,
        hasContext: options.includeContext,
        originalRange: {
          start: startLine + 1,
          end: endLine + 1,
        },
      },
      createdAt: now,
      updatedAt: now,
    };
  }

  private chunkByLines(content: string, lines: string[], language: string, options: ChunkingOptions): CodeChunk[] {
    const chunks: CodeChunk[] = [];
    const now = new Date();
    
    let currentLine = 0;
    
    while (currentLine < lines.length) {
      const chunkLines: string[] = [];
      let chunkSize = 0;
      let startLine = currentLine;
      
      // Build chunk up to maxChunkSize
      while (currentLine < lines.length && chunkSize < options.maxChunkSize) {
        const line = lines[currentLine];
        if (line !== undefined) {
          chunkLines.push(line);
          chunkSize += line.length + 1; // +1 for newline
        }
        currentLine++;
      }
      
      const chunkContent = chunkLines.join('\n');
      
      if (chunkContent.trim().length >= options.minChunkSize) {
        chunks.push({
          id: '', // Will be set by caller
          filePath: '', // Will be set by caller
          content: chunkContent,
          startLine: startLine + 1, // Convert to 1-based
          endLine: currentLine, // Already 1-based after increment
          language,
          chunkType: 'block',
          symbols: [],
          metadata: {
            chunkMethod: 'line-based',
            originalSize: chunkSize,
          },
          createdAt: now,
          updatedAt: now,
        });
      }
      
      // Add overlap for next chunk
      if (currentLine < lines.length && options.overlapSize > 0) {
        const overlapLines = Math.min(Math.floor(options.overlapSize / 20), chunkLines.length); // Convert character overlap to line overlap
        currentLine -= overlapLines;
      }
      
      // Prevent infinite loop
      if (chunkLines.length === 0) {
        currentLine++;
      }
    }
    
    return chunks;
  }

  private chunkUncoveredContent(lines: string[], language: string, processedRanges: Set<string>, options: ChunkingOptions): CodeChunk[] {
    const chunks: CodeChunk[] = [];
    const now = new Date();
    
    // Find gaps between processed ranges
    const ranges = Array.from(processedRanges).map(range => {
      const [start, end] = range.split('-').map(Number);
      return { start: start || 0, end: end || 0 };
    }).sort((a, b) => a.start - b.start);
    
    let currentLine = 0;
    
    for (const range of ranges) {
      // Process content before this range
      if (currentLine < range.start) {
        const gapLines = lines.slice(currentLine, range.start);
        const gapContent = gapLines.join('\n').trim();
        
        if (gapContent.length >= options.minChunkSize) {
          chunks.push({
            id: '', // Will be set by caller
            filePath: '', // Will be set by caller
            content: gapContent,
            startLine: currentLine + 1,
            endLine: range.start,
            language,
            chunkType: 'block',
            symbols: [],
            metadata: {
              chunkMethod: 'gap-fill',
              isUncoveredContent: true,
            },
            createdAt: now,
            updatedAt: now,
          });
        }
      }
      
      currentLine = Math.max(currentLine, range.end + 1);
    }
    
    // Process remaining content after last range
    if (currentLine < lines.length) {
      const remainingLines = lines.slice(currentLine);
      const remainingContent = remainingLines.join('\n').trim();
      
      if (remainingContent.length >= options.minChunkSize) {
        chunks.push({
          id: '', // Will be set by caller
          filePath: '', // Will be set by caller
          content: remainingContent,
          startLine: currentLine + 1,
          endLine: lines.length,
          language,
          chunkType: 'block',
          symbols: [],
          metadata: {
            chunkMethod: 'gap-fill',
            isUncoveredContent: true,
          },
          createdAt: now,
          updatedAt: now,
        });
      }
    }
    
    return chunks;
  }

  private deduplicateAndMerge(chunks: CodeChunk[], options: ChunkingOptions): CodeChunk[] {
    // Sort chunks by start line
    chunks.sort((a, b) => a.startLine - b.startLine);
    
    const merged: CodeChunk[] = [];
    
    for (const chunk of chunks) {
      const lastMerged = merged[merged.length - 1];
      
      // Check if this chunk overlaps significantly with the last one
      if (lastMerged && this.hasSignificantOverlap(lastMerged, chunk, options)) {
        // Merge the chunks
        const mergedChunk = this.mergeChunks(lastMerged, chunk);
        merged[merged.length - 1] = mergedChunk;
      } else {
        merged.push(chunk);
      }
    }
    
    return merged;
  }

  private hasSignificantOverlap(chunk1: CodeChunk, chunk2: CodeChunk, options: ChunkingOptions): boolean {
    const overlap = Math.min(chunk1.endLine, chunk2.endLine) - Math.max(chunk1.startLine, chunk2.startLine);
    const minLength = Math.min(chunk1.endLine - chunk1.startLine, chunk2.endLine - chunk2.startLine);
    
    return overlap > 0 && overlap / minLength > 0.5; // 50% overlap threshold
  }

  private mergeChunks(chunk1: CodeChunk, chunk2: CodeChunk): CodeChunk {
    const startLine = Math.min(chunk1.startLine, chunk2.startLine);
    const endLine = Math.max(chunk1.endLine, chunk2.endLine);
    
    // Combine content (this is a simplification - in practice we'd need to reconstruct from lines)
    const content = chunk1.content + '\n' + chunk2.content;
    
    return {
      ...chunk1,
      content,
      startLine,
      endLine,
      symbols: [...new Set([...chunk1.symbols, ...chunk2.symbols])],
      metadata: {
        ...chunk1.metadata,
        ...chunk2.metadata,
        mergedFrom: [chunk1.id, chunk2.id],
      },
      updatedAt: new Date(),
    };
  }

  private getChunkTypeFromSymbol(symbol: Symbol): CodeChunk['chunkType'] {
    switch (symbol.type) {
      case 'function':
        return 'function';
      case 'method':
        return 'method';
      case 'class':
      case 'interface':
      case 'type':
        return 'class';
      default:
        return 'block';
    }
  }

  private generateChunkId(filePath: string, startLine: number, endLine: number): string {
    const input = `${filePath}:${startLine}-${endLine}`;
    return createHash('sha256').update(input).digest('hex').substring(0, 16);
  }
}