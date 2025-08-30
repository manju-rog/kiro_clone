import { v4 as uuidv4 } from 'uuid';
import { createLogger } from '../utils/logger';
import { SqliteDb } from '../db/sqlite-db';
// TODO: Import from @forge/core when available
interface Session {
  id: string;
  userId: string;
  workspaceId: string;
  createdAt: Date;
  lastActiveAt: Date;
  state: SessionState;
}

interface SessionState {
  currentSpec?: string;
  activeTask?: string;
  modelPreferences: {
    primaryProvider: string;
    fallbackProviders: string[];
    taskPolicies: Map<string, any>;
  };
  contextWindow: {
    maxTokens: number;
    currentTokens: number;
    chunks: any[];
  };
}

// Mock SessionRepository for now
class SessionRepository {
  private memory = new Map<string, Session>();
  constructor(private db?: SqliteDb) {}
  async create(session: Session): Promise<void> {
    if (this.db?.isEnabled) {
      this.db.run(
        'INSERT INTO sessions (id,user_id,workspace_id,created_at,last_active_at,state_json) VALUES (?,?,?,?,?,?)',
        [
          session.id,
          session.userId,
          session.workspaceId,
          session.createdAt.getTime(),
          session.lastActiveAt.getTime(),
          JSON.stringify(session.state)
        ]
      );
      return;
    }
    this.memory.set(session.id, session);
  }
  async findById(id: string): Promise<Session | null> {
    if (this.db?.isEnabled) {
      const row = this.db.get<any>('SELECT * FROM sessions WHERE id=?', [id]);
      if (!row) return null;
      return {
        id: row.id,
        userId: row.user_id,
        workspaceId: row.workspace_id,
        createdAt: new Date(row.created_at),
        lastActiveAt: new Date(row.last_active_at),
        state: JSON.parse(row.state_json)
      } as Session;
    }
    return this.memory.get(id) || null;
  }
  async update(session: Session): Promise<void> {
    if (this.db?.isEnabled) {
      this.db.run(
        'UPDATE sessions SET last_active_at=?, state_json=? WHERE id=?',
        [session.lastActiveAt.getTime(), JSON.stringify(session.state), session.id]
      );
      return;
    }
    this.memory.set(session.id, session);
  }
  async delete(id: string): Promise<void> {
    if (this.db?.isEnabled) {
      this.db.run('DELETE FROM sessions WHERE id=?', [id]);
      return;
    }
    this.memory.delete(id);
  }
}

export interface SessionConfig {
  maxSessions: number;
  sessionTimeout: number;
  cleanupInterval: number;
}

export class SessionManager {
  private sessions = new Map<string, Session>();
  private sessionRepository: SessionRepository;
  private cleanupTimer?: NodeJS.Timeout;
  private logger = createLogger('session-manager');
  private config: SessionConfig;

  constructor(config?: Partial<SessionConfig>, db?: SqliteDb) {
    this.config = {
      maxSessions: 1000,
      sessionTimeout: 30 * 60 * 1000, // 30 minutes
      cleanupInterval: 5 * 60 * 1000, // 5 minutes
      ...config,
    };

    this.sessionRepository = new SessionRepository(db);
    this.startCleanupTimer();
  }

  async createSession(userId: string = 'anonymous', workspaceId: string = 'default'): Promise<Session> {
    if (this.sessions.size >= this.config.maxSessions) {
      await this.cleanupExpiredSessions();
      
      if (this.sessions.size >= this.config.maxSessions) {
        throw new Error('Maximum number of sessions reached');
      }
    }

    const session: Session = {
      id: uuidv4(),
      userId,
      workspaceId,
      createdAt: new Date(),
      lastActiveAt: new Date(),
      state: {
        modelPreferences: {
          primaryProvider: 'anthropic',
          fallbackProviders: ['openai', 'google'],
          taskPolicies: new Map(),
        },
        contextWindow: {
          maxTokens: 100000,
          currentTokens: 0,
          chunks: [],
        },
      },
    };

    this.sessions.set(session.id, session);
    await this.sessionRepository.create(session);

    this.logger.info(`Created session ${session.id} for user ${userId}`);
    return session;
  }

  async getSession(sessionId: string): Promise<Session | null> {
    const session = this.sessions.get(sessionId);
    if (!session) {
      // Try to load from database
      const dbSession = await this.sessionRepository.findById(sessionId);
      if (dbSession) {
        this.sessions.set(sessionId, dbSession);
        return dbSession;
      }
      return null;
    }

    // Update last active time
    session.lastActiveAt = new Date();
    await this.sessionRepository.update(session);
    
    return session;
  }

  async updateSessionActivity(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (session) {
      session.lastActiveAt = new Date();
      this.sessions.set(sessionId, session);
      await this.sessionRepository.update(session);
    }
  }

  async updateSessionState(sessionId: string, state: Partial<SessionState>): Promise<void> {
    const session = await this.getSession(sessionId);
    if (!session) {
      throw new Error(`Session ${sessionId} not found`);
    }

    session.state = { ...session.state, ...state };
    session.lastActiveAt = new Date();
    
    this.sessions.set(sessionId, session);
    await this.sessionRepository.update(session);
  }

  async deleteSession(sessionId: string): Promise<void> {
    this.sessions.delete(sessionId);
    await this.sessionRepository.delete(sessionId);
    this.logger.info(`Deleted session ${sessionId}`);
  }

  async listSessions(userId?: string): Promise<Session[]> {
    const sessions = Array.from(this.sessions.values());
    return userId ? sessions.filter(s => s.userId === userId) : sessions;
  }

  private async cleanupExpiredSessions(): Promise<void> {
    const now = Date.now();
    const expiredSessions: string[] = [];

    for (const [sessionId, session] of this.sessions) {
      const timeSinceLastActive = now - session.lastActiveAt.getTime();
      if (timeSinceLastActive > this.config.sessionTimeout) {
        expiredSessions.push(sessionId);
      }
    }

    for (const sessionId of expiredSessions) {
      await this.deleteSession(sessionId);
    }

    if (expiredSessions.length > 0) {
      this.logger.info(`Cleaned up ${expiredSessions.length} expired sessions`);
    }
  }

  private startCleanupTimer(): void {
    this.cleanupTimer = setInterval(() => {
      this.cleanupExpiredSessions().catch(error => {
        this.logger.error('Error during session cleanup:', error);
      });
    }, this.config.cleanupInterval);
  }

  async cleanup(): Promise<void> {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
    }
    
    // Save all active sessions to database
    const savePromises = Array.from(this.sessions.values()).map(session =>
      this.sessionRepository.update(session)
    );
    
    await Promise.all(savePromises);
    this.sessions.clear();
    
    this.logger.info('Session manager cleanup completed');
  }
}
