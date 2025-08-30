import { z } from 'zod';

// File system crawler types
export const FileInfoSchema = z.object({
  path: z.string(),
  relativePath: z.string(),
  size: z.number(),
  mtime: z.date(),
  language: z.string().optional(),
  mimeType: z.string().optional(),
  isText: z.boolean(),
  encoding: z.string().optional(),
});

export type FileInfo = z.infer<typeof FileInfoSchema>;

export const CrawlOptionsSchema = z.object({
  rootPath: z.string().min(1, 'Root path cannot be empty'),
  ignorePatterns: z.array(z.string()).default([]),
  includePatterns: z.array(z.string()).default(['**/*']),
  respectGitignore: z.boolean().default(true),
  maxFileSize: z.number().default(1024 * 1024), // 1MB default
  batchSize: z.number().default(100),
  followSymlinks: z.boolean().default(false),
});

export type CrawlOptions = z.infer<typeof CrawlOptionsSchema>;

export const CrawlResultSchema = z.object({
  files: z.array(FileInfoSchema),
  totalFiles: z.number(),
  totalSize: z.number(),
  errors: z.array(z.object({
    path: z.string(),
    error: z.string(),
  })),
  duration: z.number(),
});

export type CrawlResult = z.infer<typeof CrawlResultSchema>;

// File watcher types
export const WatchEventSchema = z.object({
  type: z.enum(['add', 'change', 'unlink', 'addDir', 'unlinkDir']),
  path: z.string(),
  relativePath: z.string(),
  stats: z.object({
    size: z.number(),
    mtime: z.date(),
  }).optional(),
});

export type WatchEvent = z.infer<typeof WatchEventSchema>;

export const WatchOptionsSchema = z.object({
  rootPath: z.string().min(1, 'Root path cannot be empty'),
  ignorePatterns: z.array(z.string()).default([]),
  includePatterns: z.array(z.string()).default(['**/*']),
  respectGitignore: z.boolean().default(true),
  debounceMs: z.number().default(100),
  persistent: z.boolean().default(true),
});

export type WatchOptions = z.infer<typeof WatchOptionsSchema>;

// Language detection types
export const LanguageInfoSchema = z.object({
  language: z.string(),
  confidence: z.number().min(0).max(1),
  extension: z.string().optional(),
  mimeType: z.string().optional(),
});

export type LanguageInfo = z.infer<typeof LanguageInfoSchema>;

// AST parsing types
export const SymbolTypeSchema = z.enum([
  'function',
  'method',
  'class',
  'interface',
  'type',
  'variable',
  'constant',
  'import',
  'export',
  'module',
  'namespace',
  'enum',
  'struct',
  'trait',
  'impl',
]);

export type SymbolType = z.infer<typeof SymbolTypeSchema>;

export const PositionSchema = z.object({
  line: z.number(),
  column: z.number(),
});

export type Position = z.infer<typeof PositionSchema>;

export const RangeSchema = z.object({
  start: PositionSchema,
  end: PositionSchema,
});

export type Range = z.infer<typeof RangeSchema>;

export const SymbolSchema = z.object({
  name: z.string(),
  type: SymbolTypeSchema,
  range: RangeSchema,
  selectionRange: RangeSchema.optional(),
  detail: z.string().optional(),
  documentation: z.string().optional(),
  parent: z.string().optional(),
  children: z.array(z.string()).default([]),
  references: z.array(z.string()).default([]),
  dependencies: z.array(z.string()).default([]),
});

export type Symbol = z.infer<typeof SymbolSchema>;

export const ImportSchema = z.object({
  source: z.string(),
  specifiers: z.array(z.object({
    name: z.string(),
    alias: z.string().optional(),
    isDefault: z.boolean().default(false),
  })),
  range: RangeSchema,
  isTypeOnly: z.boolean().default(false),
});

export type Import = z.infer<typeof ImportSchema>;

export const ExportSchema = z.object({
  name: z.string(),
  alias: z.string().optional(),
  source: z.string().optional(),
  range: RangeSchema,
  isDefault: z.boolean().default(false),
  isTypeOnly: z.boolean().default(false),
});

export type Export = z.infer<typeof ExportSchema>;

export const ASTParseResultSchema = z.object({
  filePath: z.string(),
  language: z.string(),
  symbols: z.array(SymbolSchema),
  imports: z.array(ImportSchema),
  exports: z.array(ExportSchema),
  errors: z.array(z.object({
    message: z.string(),
    range: RangeSchema.optional(),
  })),
  parseTime: z.number(),
});

export type ASTParseResult = z.infer<typeof ASTParseResultSchema>;

export const SymbolIndexSchema = z.object({
  symbols: z.record(z.string(), SymbolSchema),
  symbolsByFile: z.record(z.string(), z.array(z.string())),
  symbolsByType: z.record(SymbolTypeSchema, z.array(z.string())),
  dependencies: z.record(z.string(), z.array(z.string())),
  references: z.record(z.string(), z.array(z.string())),
  lastUpdated: z.date(),
});

export type SymbolIndex = z.infer<typeof SymbolIndexSchema>;

export const ParseOptionsSchema = z.object({
  includeDocumentation: z.boolean().default(true),
  includeReferences: z.boolean().default(true),
  maxDepth: z.number().default(10),
  timeout: z.number().default(5000),
});

export type ParseOptions = z.infer<typeof ParseOptionsSchema>;

// Vector embeddings and semantic search types
export const CodeChunkSchema = z.object({
  id: z.string(),
  filePath: z.string(),
  content: z.string(),
  startLine: z.number(),
  endLine: z.number(),
  language: z.string(),
  chunkType: z.enum(['function', 'class', 'method', 'block', 'file']),
  symbols: z.array(z.string()).default([]),
  embedding: z.array(z.number()).optional(),
  metadata: z.record(z.string(), z.any()).default({}),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export type CodeChunk = z.infer<typeof CodeChunkSchema>;

export const SearchQuerySchema = z.object({
  text: z.string().optional(),
  regex: z.string().optional(),
  filePattern: z.string().optional(),
  symbolType: SymbolTypeSchema.optional(),
  semantic: z.boolean().default(false),
  language: z.string().optional(),
  maxResults: z.number().default(50),
  threshold: z.number().default(0.7),
});

export type SearchQuery = z.infer<typeof SearchQuerySchema>;

export const SearchResultSchema = z.object({
  chunk: CodeChunkSchema,
  score: z.number(),
  matchType: z.enum(['keyword', 'regex', 'ast', 'semantic', 'hybrid']),
  highlights: z.array(z.object({
    start: z.number(),
    end: z.number(),
    type: z.string(),
  })).default([]),
  citations: z.array(z.object({
    filePath: z.string(),
    lineRange: z.object({
      start: z.number(),
      end: z.number(),
    }),
  })).default([]),
});

export type SearchResult = z.infer<typeof SearchResultSchema>;

export const VectorIndexSchema = z.object({
  chunks: z.record(z.string(), CodeChunkSchema),
  chunksByFile: z.record(z.string(), z.array(z.string())),
  chunksByLanguage: z.record(z.string(), z.array(z.string())),
  lastUpdated: z.date(),
  totalChunks: z.number(),
  embeddingModel: z.string(),
  embeddingDimensions: z.number(),
});

export type VectorIndex = z.infer<typeof VectorIndexSchema>;

export const ChunkingOptionsSchema = z.object({
  maxChunkSize: z.number().default(1000),
  overlapSize: z.number().default(100),
  respectLanguageBoundaries: z.boolean().default(true),
  includeContext: z.boolean().default(true),
  minChunkSize: z.number().default(50),
});

export type ChunkingOptions = z.infer<typeof ChunkingOptionsSchema>;

export const EmbeddingOptionsSchema = z.object({
  model: z.string().default('text-embedding-3-small'),
  batchSize: z.number().default(100),
  dimensions: z.number().optional(),
  timeout: z.number().default(30000),
});

export type EmbeddingOptions = z.infer<typeof EmbeddingOptionsSchema>;