import { logger } from "./logger.js";
import { metrics } from "./metrics.js";
import type { MattermostClient } from "./mattermostClient.js";
import type { AgentEvent, SessionState } from "./types.js";

const FLUSH_INTERVAL_MS = 300;
// Conservative cutoff under Mattermost's ~16k post limit; also caps how much
// unflushed text a stalled Mattermost API call can leave sitting in memory.
const MAX_BUFFER_CHARS = 3900;

/** Buffers ACP token/tool events per session and debounces writes to Mattermost. */
export class StreamProcessor {
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(private readonly mattermost: MattermostClient) {}

  handleEvent(session: SessionState, event: AgentEvent): void {
    switch (event.type) {
      case "token":
        session.buffer += event.text;
        if (session.buffer.length >= MAX_BUFFER_CHARS) {
          void this.flush(session, { rotate: true });
        } else {
          this.scheduleFlush(session);
        }
        break;
      case "tool_call":
        session.buffer += `\n\n_Running tool: ${event.toolName}…_\n`;
        this.scheduleFlush(session);
        break;
      case "tool_result":
        break;
      case "done":
        void this.flush(session, { reset: true });
        break;
      case "error":
        metrics.errors++;
        session.buffer += `\n\n:warning: ${event.message}`;
        void this.flush(session, { reset: true });
        break;
    }
  }

  private scheduleFlush(session: SessionState): void {
    if (this.timers.has(session.sessionId)) {
      return;
    }
    const timer = setTimeout(() => {
      this.timers.delete(session.sessionId);
      void this.flush(session);
    }, FLUSH_INTERVAL_MS);
    this.timers.set(session.sessionId, timer);
  }

  private async flush(session: SessionState, opts: { rotate?: boolean; reset?: boolean } = {}): Promise<void> {
    const timer = this.timers.get(session.sessionId);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(session.sessionId);
    }
    if (!session.buffer) {
      return;
    }
    if (!session.rootId) {
      logger.error({ sessionId: session.sessionId }, "cannot flush stream: no rootId set for session");
      return;
    }

    try {
      if (!session.lastMessageId) {
        const post = await this.mattermost.reply(session.channelId, session.buffer, session.rootId);
        session.lastMessageId = post.id;
      } else {
        await this.mattermost.edit(session.lastMessageId, session.buffer);
      }
    } catch (err) {
      logger.error({ err, sessionId: session.sessionId }, "failed to flush stream to Mattermost");
    }

    if (opts.rotate || opts.reset) {
      session.buffer = "";
      session.lastMessageId = undefined;
    }
  }
}
