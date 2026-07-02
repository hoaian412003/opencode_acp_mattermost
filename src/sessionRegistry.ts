import type { SessionState } from "./types.js";

/** In-memory map of channelId → SessionState. One session per channel. */
export class SessionRegistry {
  private readonly sessions = new Map<string, SessionState>();

  get(channelId: string): SessionState | undefined {
    return this.sessions.get(channelId);
  }

  has(channelId: string): boolean {
    return this.sessions.has(channelId);
  }

  set(channelId: string, session: SessionState): void {
    this.sessions.set(channelId, session);
  }

  delete(channelId: string): boolean {
    return this.sessions.delete(channelId);
  }

  values(): IterableIterator<SessionState> {
    return this.sessions.values();
  }

  findBySessionId(sessionId: string): SessionState | undefined {
    for (const session of this.sessions.values()) {
      if (session.sessionId === sessionId) {
        return session;
      }
    }
    return undefined;
  }

  get size(): number {
    return this.sessions.size;
  }
}
