import { EventEmitter } from 'events';
import { createLogger } from '../utils/logger';

export interface Message {
  id: string;
  type: string;
  payload: any;
  timestamp: Date;
  priority: number;
  retryCount: number;
  maxRetries: number;
}

export interface MessageHandler {
  (message: Message): Promise<void>;
}

export class MessageQueue extends EventEmitter {
  private queues = new Map<string, Message[]>();
  private handlers = new Map<string, MessageHandler>();
  private processing = new Map<string, boolean>();
  private logger = createLogger('message-queue');
  private processingInterval?: NodeJS.Timeout;

  constructor() {
    super();
    this.startProcessing();
  }

  async publish(queueName: string, type: string, payload: any, priority = 0): Promise<string> {
    const message: Message = {
      id: `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      type,
      payload,
      timestamp: new Date(),
      priority,
      retryCount: 0,
      maxRetries: 3,
    };

    if (!this.queues.has(queueName)) {
      this.queues.set(queueName, []);
    }

    const queue = this.queues.get(queueName)!;
    queue.push(message);
    
    // Sort by priority (higher priority first)
    queue.sort((a, b) => b.priority - a.priority);

    this.logger.info(`Published message ${message.id} to queue ${queueName}`, {
      type: message.type,
      priority: message.priority,
    });

    this.emit('message-published', { queueName, message });
    return message.id;
  }

  subscribe(queueName: string, handler: MessageHandler): void {
    this.handlers.set(queueName, handler);
    this.logger.info(`Subscribed to queue ${queueName}`);
  }

  unsubscribe(queueName: string): void {
    this.handlers.delete(queueName);
    this.processing.delete(queueName);
    this.logger.info(`Unsubscribed from queue ${queueName}`);
  }

  private startProcessing(): void {
    this.processingInterval = setInterval(() => {
      this.processQueues().catch(error => {
        this.logger.error('Error processing queues:', error);
      });
    }, 100); // Process every 100ms
  }

  private async processQueues(): Promise<void> {
    for (const [queueName, queue] of this.queues) {
      if (this.processing.get(queueName) || queue.length === 0) {
        continue;
      }

      const handler = this.handlers.get(queueName);
      if (!handler) {
        continue;
      }

      this.processing.set(queueName, true);

      try {
        const message = queue.shift()!;
        await this.processMessage(queueName, message, handler);
      } catch (error) {
        this.logger.error(`Error processing queue ${queueName}:`, error);
      } finally {
        this.processing.set(queueName, false);
      }
    }
  }

  private async processMessage(queueName: string, message: Message, handler: MessageHandler): Promise<void> {
    try {
      this.logger.debug(`Processing message ${message.id} from queue ${queueName}`);
      await handler(message);
      
      this.emit('message-processed', { queueName, message });
      this.logger.debug(`Successfully processed message ${message.id}`);
    } catch (error) {
      this.logger.error(`Failed to process message ${message.id}:`, error);
      
      message.retryCount++;
      
      if (message.retryCount < message.maxRetries) {
        // Re-queue for retry
        const queue = this.queues.get(queueName)!;
        queue.push(message);
        queue.sort((a, b) => b.priority - a.priority);
        
        this.logger.info(`Retrying message ${message.id} (attempt ${message.retryCount}/${message.maxRetries})`);
      } else {
        this.logger.error(`Message ${message.id} failed after ${message.maxRetries} attempts`);
        this.emit('message-failed', { queueName, message, error });
      }
    }
  }

  getQueueStats(): Record<string, { pending: number; processing: boolean }> {
    const stats: Record<string, { pending: number; processing: boolean }> = {};
    
    for (const [queueName, queue] of this.queues) {
      stats[queueName] = {
        pending: queue.length,
        processing: this.processing.get(queueName) || false,
      };
    }
    
    return stats;
  }

  async shutdown(): Promise<void> {
    if (this.processingInterval) {
      clearInterval(this.processingInterval);
    }

    // Wait for all processing to complete
    const maxWait = 5000; // 5 seconds
    const startTime = Date.now();
    
    while (Date.now() - startTime < maxWait) {
      const isProcessing = Array.from(this.processing.values()).some(p => p);
      if (!isProcessing) {
        break;
      }
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    this.logger.info('Message queue shutdown completed');
  }
}