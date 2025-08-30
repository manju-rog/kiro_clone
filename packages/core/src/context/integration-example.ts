/**
 * Integration example demonstrating the complete context retrieval and citation system
 * This shows how all the components work together to provide intelligent context management
 */

import { 
  ContextRetrievalEngine, 
  SimpleTokenCounter,
  ContextRetrievalOptions 
} from './context-retrieval.js';
import { CitationManager } from './citation-manager.js';
import { ContextWindowManager } from './context-window.js';
import { createHybridSearchEngine } from './hybrid-search.js';
import { SQLiteVectorStore } from './vector-store.js';
import { EmbeddingService } from './embedding-service.js';
import { SearchQuery, SymbolIndex } from './types.js';

export class ContextSystem {
  private retrievalEngine: ContextRetrievalEngine;
  private citationManager: CitationManager;
  private windowManager: ContextWindowManager;

  constructor(
    rootPath: string,
    vectorStore: SQLiteVectorStore,
    embeddingService: EmbeddingService,
    symbolIndex: SymbolIndex
  ) {
    const tokenCounter = new SimpleTokenCounter();
    const searchEngine = createHybridSearchEngine(vectorStore, embeddingService, symbolIndex);
    
    this.retrievalEngine = new ContextRetrievalEngine(searchEngine, symbolIndex, tokenCounter);
    this.citationManager = new CitationManager(rootPath);
    this.windowManager = new ContextWindowManager(tokenCounter);
  }

  /**
   * Complete workflow: retrieve context, optimize window, and generate citations
   */
  async getOptimizedContext(query: SearchQuery, maxTokens: number = 4000) {
    console.log(`🔍 Searching for: "${query.text}"`);
    
    // Step 1: Retrieve initial context
    const retrievalOptions: ContextRetrievalOptions = {
      maxTokens: maxTokens * 1.5, // Get more initially for better selection
      maxChunks: 50,
      prioritizeRelevance: true,
      prioritizeRecency: true,
      includeSymbols: true,
      includeDependencies: true,
    };

    const contextWindow = await this.retrievalEngine.retrieveContext(query, retrievalOptions);
    console.log(`📄 Retrieved ${contextWindow.chunks.length} chunks (${contextWindow.currentTokens} tokens)`);

    // Step 2: Optimize the context window
    const optimizedWindow = await this.windowManager.optimizeWindow(
      contextWindow.chunks,
      {
        maxTokens,
        reserveTokens: Math.floor(maxTokens * 0.2), // Reserve 20% for response
        allowPartialChunks: true,
        minChunkTokens: 20,
      }
    );

    console.log(`⚡ Optimized to ${optimizedWindow.chunks.length} chunks (${optimizedWindow.currentTokens} tokens)`);

    // Step 3: Generate citation actions
    const citationActions = this.citationManager.generateCitationActions(optimizedWindow.chunks);
    console.log(`🔗 Generated ${citationActions.length} citation actions`);

    return {
      contextWindow: optimizedWindow,
      citationActions,
      summary: {
        totalChunks: optimizedWindow.chunks.length,
        totalTokens: optimizedWindow.currentTokens,
        tokenBudget: maxTokens,
        utilization: (optimizedWindow.currentTokens / maxTokens * 100).toFixed(1) + '%',
        files: [...new Set(optimizedWindow.chunks.map(c => c.filePath))],
        languages: [...new Set(optimizedWindow.chunks.map(c => c.language))],
        symbols: [...new Set(optimizedWindow.chunks.flatMap(c => c.symbols))],
      }
    };
  }

  /**
   * Execute a citation action (open file, preview diff, etc.)
   */
  async executeCitation(actionIndex: number, citationActions: any[]) {
    if (actionIndex < 0 || actionIndex >= citationActions.length) {
      throw new Error(`Invalid citation index: ${actionIndex}`);
    }

    const action = citationActions[actionIndex];
    console.log(`🎯 Executing citation action: ${action.type} for ${action.filePath}`);

    return await this.citationManager.executeAction(action);
  }

  /**
   * Format citations for display in chat or documentation
   */
  formatCitationsForDisplay(citations: any[]): string[] {
    return citations.map(citation => 
      this.citationManager.formatCitationForDisplay(citation)
    );
  }

  /**
   * Generate markdown citations for documentation
   */
  generateMarkdownCitations(citations: any[]): string[] {
    return citations.map(citation => 
      this.citationManager.generateMarkdownCitation(citation)
    );
  }
}

/**
 * Example usage demonstrating the complete workflow
 */
export async function demonstrateContextSystem() {
  console.log('🚀 Context Retrieval and Citation System Demo\n');

  // This would be initialized with real components in practice
  const mockSymbolIndex: SymbolIndex = {
    symbols: {},
    symbolsByFile: {},
    symbolsByType: {
      'function': [], 'method': [], 'class': [], 'interface': [], 'type': [],
      'variable': [], 'constant': [], 'import': [], 'export': [], 'module': [],
      'namespace': [], 'enum': [], 'struct': [], 'trait': [], 'impl': []
    },
    dependencies: {},
    references: {},
    lastUpdated: new Date(),
  };

  // Mock setup - in practice these would be real instances
  const vectorStore = new SQLiteVectorStore(':memory:');
  const embeddingService = new EmbeddingService();
  const contextSystem = new ContextSystem(
    '/project/root',
    vectorStore,
    embeddingService,
    mockSymbolIndex
  );

  // Example query
  const query: SearchQuery = {
    text: 'authentication middleware',
    semantic: true,
    maxResults: 20,
    language: 'typescript',
  };

  try {
    // Get optimized context
    const result = await contextSystem.getOptimizedContext(query, 2000);

    console.log('\n📊 Context Summary:');
    console.log(`  • Files: ${result.summary.files.length}`);
    console.log(`  • Languages: ${result.summary.languages.join(', ')}`);
    console.log(`  • Symbols: ${result.summary.symbols.length}`);
    console.log(`  • Token utilization: ${result.summary.utilization}`);

    console.log('\n🔗 Available Citations:');
    const displayCitations = contextSystem.formatCitationsForDisplay(
      result.contextWindow.citations
    );
    displayCitations.slice(0, 5).forEach((citation, i) => {
      console.log(`  ${i + 1}. ${citation}`);
    });

    console.log('\n📝 Markdown Citations:');
    const markdownCitations = contextSystem.generateMarkdownCitations(
      result.contextWindow.citations.slice(0, 3)
    );
    markdownCitations.forEach(citation => {
      console.log(`  - ${citation}`);
    });

    console.log('\n✅ Demo completed successfully!');

  } catch (error) {
    console.error('❌ Demo failed:', error);
  }
}

// Export for use in other modules
export { ContextSystem };