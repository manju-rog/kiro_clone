import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EventEmitter } from 'events';
import { ChokidarFileSystemWatcher, createFileSystemWatcher } from './watcher.js';
import { WatchEvent } from './types.js';

// Mock chokidar
const mockWatcher = new EventEmitter();
(mockWatcher as any).close = vi.fn().mockResolvedValue(undefined);

const mockChokidar = {
  watch: vi.fn(() => mockWatcher),
};

vi.mock('chokidar', () => mockChokidar);

// Mock ignore
const mockIgnoreInstance = {
  add: vi.fn(),
  ignores: vi.fn(() => false),
};

vi.mock('ignore', () => ({
  default: vi.fn(() => mockIgnoreInstance),
}));

// Mock fs/promises
vi.mock('fs/promises', () => ({
  readFile: vi.fn().mockRejectedValue(new Error('File not found')),
}));

describe('ChokidarFileSystemWatcher', () => {
  let watcher: ChokidarFileSystemWatcher;
  let tempDir: string;
  
  beforeEach(() => {
    tempDir = '/tmp/test-repo';
    watcher = new ChokidarFileSystemWatcher({
      rootPath: tempDir,
      debounceMs: 50,
    });
    vi.clearAllMocks();
  });
  
  afterEach(async () => {
    if (watcher.isWatching()) {
      await watcher.stop();
    }
    vi.resetAllMocks();
  });
  
  describe('constructor', () => {
    it('should create watcher with default options', () => {
      const defaultWatcher = new ChokidarFileSystemWatcher({ rootPath: tempDir });
      expect(defaultWatcher).toBeInstanceOf(ChokidarFileSystemWatcher);
    });
    
    it('should validate options with zod schema', () => {
      expect(() => {
        new ChokidarFileSystemWatcher({ rootPath: '' });
      }).toThrow();
    });
  });
  
  describe('start', () => {
    it('should start watching successfully', async () => {
      const startPromise = watcher.start();
      
      // Simulate chokidar ready event
      setTimeout(() => {
        mockWatcher.emit('ready');
      }, 10);
      
      await startPromise;
      
      expect(watcher.isWatching()).toBe(true);
    });
    
    it('should reject if already started', async () => {
      const startPromise = watcher.start();
      
      setTimeout(() => {
        mockWatcher.emit('ready');
      }, 10);
      
      await startPromise;
      
      await expect(watcher.start()).rejects.toThrow('Watcher is already started');
    });
    
    it('should reject on chokidar error during startup', async () => {
      const startPromise = watcher.start();
      
      setTimeout(() => {
        mockWatcher.emit('error', new Error('Chokidar error'));
      }, 10);
      
      await expect(startPromise).rejects.toThrow('Chokidar error');
    });
    
    it('should timeout if ready event is not emitted', async () => {
      const startPromise = watcher.start();
      
      // Don't emit ready event, should timeout
      await expect(startPromise).rejects.toThrow('Watcher failed to initialize within timeout');
    }, 15000);
  });
  
  describe('stop', () => {
    it('should stop watching successfully', async () => {
      const startPromise = watcher.start();
      
      setTimeout(() => {
        mockWatcher.emit('ready');
      }, 10);
      
      await startPromise;
      expect(watcher.isWatching()).toBe(true);
      
      await watcher.stop();
      expect(watcher.isWatching()).toBe(false);
      expect(mockWatcher.close).toHaveBeenCalled();
    });
    
    it('should handle stop when not started', async () => {
      await expect(watcher.stop()).resolves.not.toThrow();
    });
  });
  
  describe('file events', () => {
    beforeEach(async () => {
      const startPromise = watcher.start();
      
      setTimeout(() => {
        mockWatcher.emit('ready');
      }, 10);
      
      await startPromise;
    });
    
    it('should emit change events for file additions', (done) => {
      const expectedEvent: WatchEvent = {
        type: 'add',
        path: '/tmp/test-repo/src/new-file.ts',
        relativePath: 'src/new-file.ts',
        stats: {
          size: 1000,
          mtime: new Date('2023-01-01'),
        },
      };
      
      watcher.on('change', (event) => {
        expect(event).toMatchObject(expectedEvent);
        done();
      });
      
      // Simulate chokidar add event
      mockWatcher.emit('add', '/tmp/test-repo/src/new-file.ts', {
        size: 1000,
        mtime: new Date('2023-01-01'),
      });
    });
    
    it('should emit change events for file modifications', (done) => {
      watcher.on('change', (event) => {
        expect(event.type).toBe('change');
        expect(event.path).toBe('/tmp/test-repo/src/index.ts');
        expect(event.relativePath).toBe('src/index.ts');
        done();
      });
      
      mockWatcher.emit('change', '/tmp/test-repo/src/index.ts', {
        size: 1500,
        mtime: new Date('2023-01-02'),
      });
    });
    
    it('should emit change events for file deletions', (done) => {
      watcher.on('change', (event) => {
        expect(event.type).toBe('unlink');
        expect(event.path).toBe('/tmp/test-repo/src/deleted.ts');
        expect(event.stats).toBeUndefined();
        done();
      });
      
      mockWatcher.emit('unlink', '/tmp/test-repo/src/deleted.ts');
    });
    
    it('should emit change events for directory operations', (done) => {
      let eventCount = 0;
      
      watcher.on('change', (event) => {
        eventCount++;
        
        if (eventCount === 1) {
          expect(event.type).toBe('addDir');
          expect(event.path).toBe('/tmp/test-repo/src/components');
        } else if (eventCount === 2) {
          expect(event.type).toBe('unlinkDir');
          expect(event.path).toBe('/tmp/test-repo/src/old-components');
          done();
        }
      });
      
      mockWatcher.emit('addDir', '/tmp/test-repo/src/components', {
        size: 0,
        mtime: new Date('2023-01-01'),
      });
      
      mockWatcher.emit('unlinkDir', '/tmp/test-repo/src/old-components');
    });
    
    it('should debounce rapid file changes', (done) => {
      let eventCount = 0;
      
      watcher.on('change', (event) => {
        eventCount++;
        expect(event.type).toBe('change');
        expect(event.path).toBe('/tmp/test-repo/src/rapid-change.ts');
      });
      
      // Emit multiple rapid changes
      mockWatcher.emit('change', '/tmp/test-repo/src/rapid-change.ts', {
        size: 1000,
        mtime: new Date('2023-01-01'),
      });
      
      mockWatcher.emit('change', '/tmp/test-repo/src/rapid-change.ts', {
        size: 1100,
        mtime: new Date('2023-01-01'),
      });
      
      mockWatcher.emit('change', '/tmp/test-repo/src/rapid-change.ts', {
        size: 1200,
        mtime: new Date('2023-01-01'),
      });
      
      // Check that only one event was emitted after debounce
      setTimeout(() => {
        expect(eventCount).toBe(1);
        done();
      }, 100);
    });
    
    it('should forward chokidar errors', (done) => {
      watcher.on('error', (error) => {
        expect(error.message).toBe('Chokidar runtime error');
        done();
      });
      
      mockWatcher.emit('error', new Error('Chokidar runtime error'));
    });
    
    it('should filter out binary files', (done) => {
      let eventReceived = false;
      
      watcher.on('change', () => {
        eventReceived = true;
      });
      
      // Emit event for binary file
      mockWatcher.emit('add', '/tmp/test-repo/image.png', {
        size: 1000,
        mtime: new Date('2023-01-01'),
      });
      
      // Wait and check that no event was received
      setTimeout(() => {
        expect(eventReceived).toBe(false);
        done();
      }, 100);
    });
  });
  
  describe('ignore patterns', () => {
    it('should respect ignore patterns', async () => {
      const ignoreMock = await import('ignore');
      const mockIgnoreInstance = {
        add: vi.fn(),
        ignores: vi.fn((path: string) => path.includes('node_modules')),
      };
      
      vi.mocked(ignoreMock.default).mockReturnValue(mockIgnoreInstance);
      
      const watcherWithIgnore = new ChokidarFileSystemWatcher({
        rootPath: tempDir,
        ignorePatterns: ['node_modules/**'],
      });
      
      const startPromise = watcherWithIgnore.start();
      
      setTimeout(() => {
        mockWatcher.emit('ready');
      }, 10);
      
      await startPromise;
      
      let eventReceived = false;
      
      watcherWithIgnore.on('change', () => {
        eventReceived = true;
      });
      
      // Emit event for ignored file
      mockWatcher.emit('add', '/tmp/test-repo/node_modules/package/index.js', {
        size: 1000,
        mtime: new Date('2023-01-01'),
      });
      
      // Wait and check that no event was received
      setTimeout(() => {
        expect(eventReceived).toBe(false);
      }, 100);
      
      await watcherWithIgnore.stop();
    });
  });
});

describe('createFileSystemWatcher', () => {
  it('should create a ChokidarFileSystemWatcher instance', () => {
    const watcher = createFileSystemWatcher({ rootPath: '/tmp/test' });
    expect(watcher).toBeInstanceOf(ChokidarFileSystemWatcher);
  });
});