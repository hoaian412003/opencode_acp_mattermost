import { randomUUID } from "node:crypto";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { EventNormalizer } from "./eventNormalizer.js";
import { logger } from "./logger.js";
import type { SessionRegistry } from "./sessionRegistry.js";
import type { AgentEvent, SessionState } from "./types.js";

const RESPONSE_TIMEOUT_MS = 120_000;
const IDLE_TIMEOUT_MS = 30 * 60_000;
const IDLE_SWEEP_INTERVAL_MS = 5 * 60_000;

export type OnEvent = (event: AgentEvent) => void;

/**
 * Runs one Claude Agent SDK `query()` turn per Mattermost message, in-process (no
 * child process/ACP handshake). Continuity across a channel's messages comes from
 * passing the prior turn's `session_id` back in via `resume`.
 */
export class ClaudeAgentSessionManager {
  private readonly normalizer = new EventNormalizer();
  private readonly responseTimeouts = new Map<string, NodeJS.Timeout>();
  private idleSweepTimer?: NodeJS.Timeout;

  constructor(
    private readonly registry: SessionRegistry,
    private readonly onEvent: OnEvent,
  ) {}

  /** Returns the channel's existing session, creating an empty one if none exists. */
  async getOrCreate(channelId: string): Promise<SessionState> {
    const existing = this.registry.get(channelId);
    if (existing) {
      return existing;
    }
    const now = Date.now();
    const session: SessionState = {
      sessionId: randomUUID(),
      channelId,
      buffer: "",
      createdAt: now,
      lastActivityAt: now,
    };
    this.registry.set(channelId, session);
    return session;
  }

  /** Sends a prompt to the session and streams the turn's events, emitting a final done/error event. */
  async prompt(channelId: string, message: string): Promise<void> {
    const session = this.registry.get(channelId);
    if (!session) {
      throw new Error(`No active session for channel ${channelId}`);
    }

    session.lastActivityAt = Date.now();
    const abortController = new AbortController();
    session.abortController = abortController;
    this.armResponseTimeout(session.sessionId, abortController);

    try {
      const stream = query({
        prompt: message,
        options: {
          resume: session.claudeSessionId,
          cwd: process.cwd(),
          permissionMode: "bypassPermissions",
          allowDangerouslySkipPermissions: true,
          includePartialMessages: true,
          abortController,
        },
      });

      for await (const sdkMessage of stream) {
        session.lastActivityAt = Date.now();
        this.armResponseTimeout(session.sessionId, abortController);

        switch (sdkMessage.type) {
          case "system":
            if (sdkMessage.subtype === "init") {
              session.claudeSessionId = sdkMessage.session_id;
            }
            break;
          case "stream_event": {
            const event = this.normalizer.normalizePartial(session.sessionId, sdkMessage);
            if (event) {
              this.onEvent(event);
            }
            break;
          }
          case "assistant":
            for (const event of this.normalizer.normalizeAssistant(session.sessionId, sdkMessage)) {
              this.onEvent(event);
            }
            break;
          case "result":
            this.onEvent(this.normalizer.normalizeResult(session.sessionId, sdkMessage));
            break;
          default:
            break;
        }
      }
    } catch (err) {
      this.onEvent({ type: "error", sessionId: session.sessionId, message: (err as Error).message });
    } finally {
      this.clearResponseTimeout(session.sessionId);
      session.abortController = undefined;
    }
  }

  /** Aborts any in-flight turn for a channel and forgets its session. */
  async shutdown(channelId: string): Promise<void> {
    const session = this.registry.get(channelId);
    if (!session) {
      return;
    }
    this.clearResponseTimeout(session.sessionId);
    session.abortController?.abort();
    this.registry.delete(channelId);
  }

  /** Shuts down every active session, e.g. on process shutdown. */
  async shutdownAll(): Promise<void> {
    const channelIds = [...this.registry.values()].map((session) => session.channelId);
    await Promise.all(channelIds.map((channelId) => this.shutdown(channelId)));
  }

  /** Periodically forgets sessions that have seen no activity for IDLE_TIMEOUT_MS. */
  startIdleSweeper(): void {
    this.idleSweepTimer = setInterval(() => {
      const now = Date.now();
      for (const session of this.registry.values()) {
        if (now - session.lastActivityAt > IDLE_TIMEOUT_MS) {
          logger.info({ channelId: session.channelId, sessionId: session.sessionId }, "session idle timeout, forgetting");
          void this.shutdown(session.channelId);
        }
      }
    }, IDLE_SWEEP_INTERVAL_MS);
    this.idleSweepTimer.unref();
  }

  stopIdleSweeper(): void {
    if (this.idleSweepTimer) {
      clearInterval(this.idleSweepTimer);
      this.idleSweepTimer = undefined;
    }
  }

  private armResponseTimeout(sessionId: string, abortController: AbortController): void {
    this.clearResponseTimeout(sessionId);
    const timer = setTimeout(() => {
      this.responseTimeouts.delete(sessionId);
      logger.warn({ sessionId }, "session timed out waiting for a response");
      abortController.abort();
    }, RESPONSE_TIMEOUT_MS);
    timer.unref();
    this.responseTimeouts.set(sessionId, timer);
  }

  private clearResponseTimeout(sessionId: string): void {
    const timer = this.responseTimeouts.get(sessionId);
    if (timer) {
      clearTimeout(timer);
      this.responseTimeouts.delete(sessionId);
    }
  }
}
