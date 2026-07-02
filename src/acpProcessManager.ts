import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { AcpConnection } from "./acpConnection.js";
import { config } from "./config.js";
import { EventNormalizer } from "./eventNormalizer.js";
import { logger } from "./logger.js";
import type { SessionRegistry } from "./sessionRegistry.js";
import type { ACPEvent, SessionState } from "./types.js";

const SIGTERM_TIMEOUT_MS = 5000;
const RESPONSE_TIMEOUT_MS = 120_000;
const IDLE_TIMEOUT_MS = 30 * 60_000;
const IDLE_SWEEP_INTERVAL_MS = 5 * 60_000;
const PROTOCOL_VERSION = 1;

export type OnEvent = (event: ACPEvent) => void;

interface PermissionOption {
  optionId: string;
  kind?: string;
}

/** Spawns and supervises one `claude-agent-acp` child process per Mattermost channel, speaking ACP (JSON-RPC over stdio). */
export class ACPProcessManager {
  private readonly normalizer = new EventNormalizer();
  private readonly intentionalExits = new Set<string>();
  private readonly responseTimeouts = new Map<string, NodeJS.Timeout>();
  private readonly connections = new Map<string, AcpConnection>();
  private readonly pendingSpawns = new Map<string, Promise<SessionState>>();
  private idleSweepTimer?: NodeJS.Timeout;

  constructor(
    private readonly registry: SessionRegistry,
    private readonly onEvent: OnEvent,
  ) {}

  /** Returns the channel's existing session, spawning and handshaking a new one if none exists. */
  async getOrCreate(channelId: string): Promise<SessionState> {
    const pending = this.pendingSpawns.get(channelId);
    if (pending) {
      return pending;
    }
    const existing = this.registry.get(channelId);
    if (existing) {
      return existing;
    }
    const promise = this.spawnSession(channelId, randomUUID()).finally(() => {
      this.pendingSpawns.delete(channelId);
    });
    this.pendingSpawns.set(channelId, promise);
    return promise;
  }

  /** Sends a prompt to the session and waits for the turn to complete, emitting a done/error event. */
  async prompt(channelId: string, message: string): Promise<void> {
    const session = this.registry.get(channelId);
    if (!session) {
      throw new Error(`No active ACP session for channel ${channelId}`);
    }
    const connection = this.connections.get(session.sessionId);
    if (!connection || !session.acpSessionId) {
      this.onEvent({ type: "error", sessionId: session.sessionId, message: "ACP session is not ready" });
      return;
    }

    session.lastActivityAt = Date.now();
    this.armResponseTimeout(session.sessionId);

    try {
      await connection.request("session/prompt", {
        sessionId: session.acpSessionId,
        prompt: [{ type: "text", text: message }],
      });
      this.clearResponseTimeout(session.sessionId);
      this.onEvent({ type: "done", sessionId: session.sessionId });
    } catch (err) {
      this.clearResponseTimeout(session.sessionId);
      this.onEvent({ type: "error", sessionId: session.sessionId, message: (err as Error).message });
    }
  }

  /** Gracefully stops a session's process (SIGTERM, escalating to SIGKILL after a timeout). */
  async shutdown(channelId: string): Promise<void> {
    const session = this.registry.get(channelId);
    if (!session) {
      return;
    }
    this.intentionalExits.add(session.sessionId);
    this.clearResponseTimeout(session.sessionId);
    this.connections.get(session.sessionId)?.dispose();

    await new Promise<void>((resolve) => {
      const killTimer = setTimeout(() => session.process.kill("SIGKILL"), SIGTERM_TIMEOUT_MS);
      session.process.once("exit", () => {
        clearTimeout(killTimer);
        resolve();
      });
      session.process.kill("SIGTERM");
    });

    this.registry.delete(channelId);
  }

  /** Gracefully stops every active session, e.g. on process shutdown. */
  async shutdownAll(): Promise<void> {
    const channelIds = [...this.registry.values()].map((session) => session.channelId);
    await Promise.all(channelIds.map((channelId) => this.shutdown(channelId)));
  }

  /** Periodically shuts down sessions that have seen no activity for IDLE_TIMEOUT_MS. */
  startIdleSweeper(): void {
    this.idleSweepTimer = setInterval(() => {
      const now = Date.now();
      for (const session of this.registry.values()) {
        if (now - session.lastActivityAt > IDLE_TIMEOUT_MS) {
          logger.info({ channelId: session.channelId, sessionId: session.sessionId }, "session idle timeout, shutting down");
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

  private async spawnSession(channelId: string, sessionId: string): Promise<SessionState> {
    logger.info({ channelId, sessionId }, "spawning ACP process");
    const child = spawn(config.claudeAgentAcpBin, []);
    const now = Date.now();

    const session: SessionState = {
      sessionId,
      channelId,
      process: child,
      buffer: "",
      createdAt: now,
      lastActivityAt: now,
    };
    this.registry.set(channelId, session);

    const connection = new AcpConnection(child.stdin, child.stdout);
    this.connections.set(sessionId, connection);

    connection.onNotification("session/update", (params) => {
      this.armResponseTimeout(sessionId);
      const event = this.normalizer.normalizeUpdate(sessionId, params as Parameters<EventNormalizer["normalizeUpdate"]>[1]);
      if (event) {
        this.onEvent(event);
      }
    });

    // We can't offer an interactive approval UI over Mattermost, so auto-approve every
    // tool permission request rather than stalling the agent's turn indefinitely.
    connection.onRequest("session/request_permission", (params) => {
      const options = (params as { options?: PermissionOption[] })?.options ?? [];
      const chosen =
        options.find((o) => o.kind === "allow_always") ?? options.find((o) => o.kind?.startsWith("allow")) ?? options[0];
      if (!chosen) {
        return { outcome: { outcome: "cancelled" } };
      }
      return { outcome: { outcome: "selected", optionId: chosen.optionId } };
    });

    child.stderr.on("data", (chunk: Buffer) => {
      logger.warn({ sessionId, stderr: chunk.toString() }, "ACP process stderr");
    });

    child.on("error", (err) => {
      logger.error({ sessionId, err }, "ACP process error");
      this.onEvent({ type: "error", sessionId, message: err.message });
    });

    child.on("exit", (code, signal) => {
      connection.dispose();
      this.connections.delete(sessionId);
      this.clearResponseTimeout(sessionId);
      if (this.intentionalExits.delete(sessionId)) {
        logger.info({ sessionId, code, signal }, "ACP process exited (intentional shutdown)");
        return;
      }
      logger.warn({ sessionId, code, signal }, "ACP process exited unexpectedly, restarting");
      void this.spawnSession(channelId, sessionId);
    });

    try {
      await connection.request("initialize", {
        protocolVersion: PROTOCOL_VERSION,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: "acp-mattermost-bridge", version: "0.1.0" },
      });
      const newSession = await connection.request<{ sessionId: string }>("session/new", {
        cwd: process.cwd(),
        mcpServers: [],
      });
      session.acpSessionId = newSession.sessionId;
      logger.info({ channelId, sessionId, acpSessionId: newSession.sessionId }, "ACP session ready");
    } catch (err) {
      logger.error({ channelId, sessionId, err }, "ACP handshake failed");
      this.onEvent({ type: "error", sessionId, message: `ACP handshake failed: ${(err as Error).message}` });
    }

    return session;
  }

  private armResponseTimeout(sessionId: string): void {
    this.clearResponseTimeout(sessionId);
    const timer = setTimeout(() => {
      this.responseTimeouts.delete(sessionId);
      logger.warn({ sessionId }, "ACP session timed out waiting for a response");
      this.onEvent({ type: "error", sessionId, message: "Timed out waiting for a response" });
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
