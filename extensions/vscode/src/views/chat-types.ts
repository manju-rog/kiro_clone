export interface ChatMessage {
  id: string;
  type: 'user' | 'assistant' | 'system' | 'error';
  content: string;
  timestamp: Date;
  context?: ChatContext;
  citations?: Array<{file: string, line?: number}>;
  metadata?: {
    tokens?: number;
    cost?: number;
    model?: string;
    duration?: number;
  };
}

export interface ChatContext {
  files: ContextFile[];
  symbols: ContextSymbol[];
}

export interface ContextFile {
  path: string;
  name: string;
  language: string;
  size: number;
  lastModified: Date;
  isActive?: boolean;
  lineCount?: number;
}

export interface ContextSymbol {
  name: string;
  type: 'function' | 'class' | 'interface' | 'variable' | 'constant' | 'type';
  file: string;
  line: number;
  scope?: string;
  signature?: string;
}

export interface ChatState {
  messages: ChatMessage[];
  context: ChatContext;
  isLoading: boolean;
  currentModel?: string;
  sessionId?: string;
}

export interface WebviewMessage {
  type: 'sendMessage' | 'clearChat' | 'openFile' | 'previewDiff' | 'update' | 'contextUpdate' | 'modelSwitch';
  text?: string;
  path?: string;
  line?: number;
  messages?: ChatMessage[];
  context?: ChatContext;
  isLoading?: boolean;
  currentModel?: string;
  sessionId?: string;
}