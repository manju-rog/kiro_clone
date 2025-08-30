import { FastifyInstance } from 'fastify';
import { SessionManager } from '../session/session-manager';
import { createLogger } from '../utils/logger';
import { GoogleProvider } from '@forge/models';
// Avoid cross-package types to keep build simple

interface ChatRequest {
  message: string;
  sessionId?: string;
  context?: {
    files?: string[];
    symbols?: string[];
  };
}

interface ChatResponse {
  message: string;
  context?: {
    files: Array<{
      path: string;
      name: string;
      language: string;
      size: number;
      lastModified: Date;
      isActive?: boolean;
      lineCount?: number;
    }>;
    symbols: Array<{
      name: string;
      type: 'function' | 'class' | 'interface' | 'variable' | 'constant' | 'type';
      file: string;
      line: number;
      scope?: string;
      signature?: string;
    }>;
  };
  metadata?: {
    tokens?: number;
    cost?: number;
    model?: string;
    duration?: number;
  };
}

export class ChatRoutes {
  private sessionManager: SessionManager;
  private logger = createLogger('chat-routes');
  private modelRouter?: any;
  private googleProvider?: any;

  constructor(sessionManager: SessionManager, modelRouter?: any) {
    this.sessionManager = sessionManager;
    this.modelRouter = modelRouter;
    const apiKey = process.env['GOOGLE_API_KEY'];
    if (apiKey) {
      try {
        this.googleProvider = new GoogleProvider(apiKey);
        this.logger.info('GoogleProvider initialized for chat');
      } catch (e) {
        this.logger.warn('Failed to initialize GoogleProvider:', e);
      }
    }
  }

  async register(fastify: FastifyInstance): Promise<void> {
    // Send chat message
    fastify.post<{ Body: ChatRequest }>('/chat', async (request, reply) => {
      try {
        const { message, sessionId, context } = request.body;
        
        if (!message || typeof message !== 'string' || message.trim().length === 0) {
          return reply.code(400).send({ error: 'Message is required and must be a non-empty string' });
        }

        // Get or create session
        const session = sessionId 
          ? await this.sessionManager.getSession(sessionId)
          : await this.sessionManager.createSession();

        if (!session) {
          return reply.code(404).send({ error: 'Session not found' });
        }

        // Process the chat message
        const startTime = Date.now();
        const response = await this.processChatMessage(message, session.id, context);
        const duration = Date.now() - startTime;

        // Add metadata
        response.metadata = {
          ...response.metadata,
          duration
        };

        // Update session activity
        await this.sessionManager.updateSessionActivity(session.id);

        this.logger.info(`Chat message processed for session ${session.id}`, {
          messageLength: message.length,
          duration,
          hasContext: !!context
        });

        return reply.send(response);
      } catch (error) {
        this.logger.error('Error processing chat message:', error);
        return reply.code(500).send({ 
          error: 'Internal server error',
          message: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    });

    // Get chat history
    fastify.get<{ Params: { sessionId: string } }>('/chat/:sessionId/history', async (request, reply) => {
      try {
        const { sessionId } = request.params;
        
        const session = await this.sessionManager.getSession(sessionId);
        if (!session) {
          return reply.code(404).send({ error: 'Session not found' });
        }

        // TODO: Implement chat history retrieval from database
        const history = await this.getChatHistory(sessionId);
        
        return reply.send({ history });
      } catch (error) {
        this.logger.error('Error getting chat history:', error);
        return reply.code(500).send({ 
          error: 'Internal server error',
          message: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    });

    // Clear chat history
    fastify.delete<{ Params: { sessionId: string } }>('/chat/:sessionId/history', async (request, reply) => {
      try {
        const { sessionId } = request.params;
        
        const session = await this.sessionManager.getSession(sessionId);
        if (!session) {
          return reply.code(404).send({ error: 'Session not found' });
        }

        // TODO: Implement chat history clearing
        await this.clearChatHistory(sessionId);
        
        return reply.send({ success: true });
      } catch (error) {
        this.logger.error('Error clearing chat history:', error);
        return reply.code(500).send({ 
          error: 'Internal server error',
          message: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    });

    this.logger.info('Chat routes registered');
  }

  private async processChatMessage(
    message: string, 
    sessionId: string, 
    context?: ChatRequest['context']
  ): Promise<ChatResponse> {
    // If a model router is available, use it for responses
    if (this.modelRouter) {
      const messages = [
        { role: 'system', content: 'You are Forge, an AI assistant in an IDE. Be concise and helpful.' },
        { role: 'user', content: message }
      ];
      try {
        const result = await this.modelRouter.route({
          messages,
          options: { model: 'claude-3-5-sonnet-20241022', maxTokens: 600, temperature: 0.2 },
          taskType: 'chat',
          priority: 'normal'
        } as any);
        if (result.success) {
          return {
            message: result.data.response.content,
            metadata: {
              tokens: result.data.response.usage.totalTokens,
              cost: result.data.costUSD,
              model: `${result.data.provider}:${result.data.model}`
            }
          };
        }
      } catch (e) {
        this.logger.warn('Model router failed, falling back:', e);
      }
    }

    // Try Google provider (Gemini) if configured
    if (this.googleProvider) {
      try {
        const result = await this.googleProvider.chat(
          [
            { role: 'system', content: 'You are Forge, an AI assistant in an IDE. Be concise and helpful.' },
            { role: 'user', content: message }
          ],
          { model: 'gemini-1.5-pro', maxTokens: 512, temperature: 0.2 }
        );
        return {
          message: result.content,
          metadata: {
            tokens: result.usage?.totalTokens,
            cost: 0,
            model: `google:${result.model}`
          }
        };
      } catch (e) {
        this.logger.warn('Google provider failed, falling back:', e);
      }
    }

    // Fallback: emulate helpful guidance with metadata and optional context
    let responseMessage = '';
    let responseContext: ChatResponse['context'] | undefined;

    if (message.toLowerCase().includes('code') || message.toLowerCase().includes('file')) {
      responseMessage = `I can help you understand and work with your code! I have access to your repository through intelligent indexing and search.\n\nHere are some things I can help with:\n- Explain how specific functions or classes work\n- Find related code and dependencies\n- Suggest improvements or refactoring\n- Help debug issues\n- Generate new code that fits your existing patterns\n\nWhat specific code would you like to explore or work on?`;
      responseContext = {
        files: [
          {
            path: '/src/components/Button.tsx',
            name: 'Button.tsx',
            language: 'typescript',
            size: 1024,
            lastModified: new Date(),
            isActive: true,
            lineCount: 45
          }
        ],
        symbols: [
          {
            name: 'Button',
            type: 'function',
            file: '/src/components/Button.tsx',
            line: 12,
            signature: 'function Button(props: ButtonProps): JSX.Element'
          }
        ]
      };
    } else if (message.toLowerCase().includes('spec') || message.toLowerCase().includes('requirement')) {
      responseMessage = `I can help you create a spec! To get started, describe the feature you want to build. I’ll guide you through requirements, design, and tasks.`;
    } else {
      responseMessage = `Hello! I can help with spec generation, code understanding, and safe patches. Tell me what you want to build or which file to inspect.`;
    }

    return {
      message: responseMessage,
      context: responseContext,
      metadata: {
        tokens: Math.floor((responseMessage.length) / 4),
        cost: 0.0,
        model: 'fallback:local'
      }
    } as ChatResponse;
  }

  private async getChatHistory(sessionId: string): Promise<any[]> {
    // TODO: Implement actual chat history retrieval from database
    return [];
  }

  private async clearChatHistory(sessionId: string): Promise<void> {
    // TODO: Implement actual chat history clearing
  }
}
