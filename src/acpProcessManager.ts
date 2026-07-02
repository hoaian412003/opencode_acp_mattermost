import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import { config } from "./config.js";
import { EventNormalizer } from "./eventNormalizer.js";
import { logger } from "./logger.js";
import type { SessionRegistry } from "./sessionRegistry.js";
import type { ACPEvent, SessionState } from "./types.js";

const SIGTERM_TIMEOUT_MS = 5000;

export type OnEvent = (event: ACPEvent) => void;

/** Spawns and supervises one `claude-agent-acp` child process per Mattermost channel. */
export class ACPProcessManager {
  private readonly normalizer = new EventNormalizer();
  private readonly intentionalExits = new Set<string>();

  constructor(
    private readonly registry: SessionRegistry,
    private readonly onEvent: OnEvent,
  ) {}

  /** Returns the channel's existing session, spawning a new one if none exists. */
  getOrCreate(channelId: string): SessionState {
    return this.registry.get(channelId) ?? this.spawnSession(channelId, randomUUID());
  }

  /** Writes a message to the session's ACP process stdin. */
  write(channelId: string, message: string): void {
    const session = this.registry.get(channelId);
    if (!session) {
      throw new Error(`No active ACP session for channel ${channelId}`);
    }
    session.process.stdin.write(message.endsWith("\n") ? message : `${message}\n`);
  }

  /** Gracefully stops a session's process (SIGTERM, escalating to SIGKILL after a timeout). */
  async shutdown(channelId: string): Promise<void> {
    const session = this.registry.get(channelId);
    if (!session) {
      return;
    }
    this.intentionalExits.add(session.sessionId);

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

  private spawnSession(channelId: string, sessionId: string): SessionState {
    logger.info({ channelId, sessionId }, "spawning ACP process");
    const child = spawn(config.claudeAgentAcpBin, []);

    const session: SessionState = {
      sessionId,
      channelId,
      process: child,
      buffer: "",
      createdAt: Date.now(),
    };
    this.registry.set(channelId, session);

    const rl = createInterface({ input: child.stdout });
    rl.on("line", (line) => this.onEvent(this.normalizer.parseLine(sessionId, line)));

    child.stderr.on("data", (chunk: Buffer) => {
      logger.warn({ sessionId, stderr: chunk.toString() }, "ACP process stderr");
    });

    child.on("error", (err) => {
      logger.error({ sessionId, err }, "ACP process error");
      this.onEvent({ type: "error", sessionId, message: err.message });
    });

    child.on("exit", (code, signal) => {
      rl.close();
      if (this.intentionalExits.delete(sessionId)) {
        logger.info({ sessionId, code, signal }, "ACP process exited (intentional shutdown)");
        return;
      }
      logger.warn({ sessionId, code, signal }, "ACP process exited unexpectedly, restarting");
      this.spawnSession(channelId, sessionId);
    });

    return session;
  }
}
