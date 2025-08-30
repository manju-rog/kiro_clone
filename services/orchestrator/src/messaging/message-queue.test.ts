import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { MessageQueue } from './message-queue';

describe('MessageQueue', () => {
  let messageQueue: MessageQueue;

  beforeEach(() => {
    messageQueue = new MessageQueue();
  });

  afterEach(async () => {
    await messageQueue.shutdown();
  });

  describe('publish and subscribe', () => {
    it('should publish and process messages', async () => {
      const messages: any[] = [];
      
      messageQueue.subscribe('test-queue', async (message) => {
        messages.push(message);
      });

      const messageId = await messageQueue.publish('test-queue', 'test-type', { data: 'test' });

      // Wait for processing
      await new Promise(resolve => setTimeout(resolve, 200));

      expect(messageId).toBeDefined();
      expect(messages).toHaveLength(1);
      expect(messages[0].type).toBe('test-type');
      expect(messages[0].payload.data).toBe('test');
    });

    it('should process messages in priority order', async () => {
      const processedMessages: any[] = [];
      
      messageQueue.subscribe('priority-queue', async (message) => {
        processedMessages.push(message.payload.order);
      });

      // Publish messages with different priorities
      await messageQueue.publish('priority-queue', 'test', { order: 1 }, 1);
      await messageQueue.publish('priority-queue', 'test', { order: 2 }, 3);
      await messageQueue.publish('priority-queue', 'test', { order: 3 }, 2);

      // Wait for processing
      await new Promise(resolve => setTimeout(resolve, 500));

      // Should process in priority order (highest first)
      expect(processedMessages.length).toBe(3);
      expect(processedMessages[0]).toBe(2); // Priority 3 (highest)
      expect(processedMessages[1]).toBe(3); // Priority 2 (middle)
      expect(processedMessages[2]).toBe(1); // Priority 1 (lowest)
    });

    it('should retry failed messages', async () => {
      let attempts = 0;
      
      messageQueue.subscribe('retry-queue', async (message) => {
        attempts++;
        if (attempts < 3) {
          throw new Error('Simulated failure');
        }
      });

      await messageQueue.publish('retry-queue', 'test', { data: 'retry-test' });

      // Wait for retries
      await new Promise(resolve => setTimeout(resolve, 500));

      expect(attempts).toBe(3);
    });

    it('should emit events for message lifecycle', async () => {
      const events: string[] = [];
      
      messageQueue.on('message-published', () => events.push('published'));
      messageQueue.on('message-processed', () => events.push('processed'));
      
      messageQueue.subscribe('event-queue', async () => {
        // Process successfully
      });

      await messageQueue.publish('event-queue', 'test', {});

      // Wait for processing
      await new Promise(resolve => setTimeout(resolve, 200));

      expect(events).toContain('published');
      expect(events).toContain('processed');
    });
  });

  describe('queue management', () => {
    it('should provide queue statistics', async () => {
      messageQueue.subscribe('stats-queue', async () => {
        // Slow processing to keep messages in queue
        await new Promise(resolve => setTimeout(resolve, 1000));
      });

      await messageQueue.publish('stats-queue', 'test', {});
      await messageQueue.publish('stats-queue', 'test', {});

      const stats = messageQueue.getQueueStats();
      expect(stats['stats-queue']).toBeDefined();
      expect(stats['stats-queue'].pending).toBeGreaterThan(0);
    });

    it('should handle unsubscribe', async () => {
      const messages: any[] = [];
      
      messageQueue.subscribe('unsub-queue', async (message) => {
        messages.push(message);
      });

      await messageQueue.publish('unsub-queue', 'test', { before: true });
      
      // Wait for processing
      await new Promise(resolve => setTimeout(resolve, 200));
      
      messageQueue.unsubscribe('unsub-queue');
      
      await messageQueue.publish('unsub-queue', 'test', { after: true });
      
      // Wait to ensure no processing
      await new Promise(resolve => setTimeout(resolve, 200));

      expect(messages).toHaveLength(1);
      expect(messages[0].payload.before).toBe(true);
    });
  });

  describe('error handling', () => {
    it('should handle messages that exceed max retries', async () => {
      const failedMessages: any[] = [];
      
      messageQueue.on('message-failed', ({ message }) => {
        failedMessages.push(message);
      });

      messageQueue.subscribe('fail-queue', async () => {
        throw new Error('Always fails');
      });

      await messageQueue.publish('fail-queue', 'test', { data: 'will-fail' });

      // Wait for all retries to complete
      await new Promise(resolve => setTimeout(resolve, 1000));

      expect(failedMessages).toHaveLength(1);
      expect(failedMessages[0].retryCount).toBe(3);
    });
  });
});