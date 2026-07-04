import { logger } from "./logger.js";
import { metrics } from "./metrics.js";
import type { ClaudeAgentSessionManager } from "./claudeAgentSessionManager.js";
import type { MattermostPost } from "./mattermostClient.js";

const SEEN_POST_LIMIT = 500;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_MESSAGES = 20;

/** Resolves incoming Mattermost posts to a Claude Agent SDK session and forwards them as prompts. */
export class MessageRouter {
  private readonly seenPostIds: string[] = [];
  private readonly seenPostIdSet = new Set<string>();
  private readonly channelMessageTimestamps = new Map<string, number[]>();

  constructor(private readonly agent: ClaudeAgentSessionManager) {}

  async route(post: MattermostPost): Promise<void> {
    if (this.isDuplicate(post.id)) {
      logger.debug({ postId: post.id }, "duplicate post, ignoring");
      return;
    }
    if (this.isRateLimited(post.channel_id)) {
      logger.warn({ channelId: post.channel_id }, "channel rate limit exceeded, dropping message");
      return;
    }

    const session = await this.agent.getOrCreate(post.channel_id);
    session.rootId = post.root_id || post.id;
    session.buffer = "";
    session.lastMessageId = undefined;

    metrics.messagesProcessed++;
    await this.agent.prompt(post.channel_id, post.message);
  }

  private isDuplicate(postId: string): boolean {
    if (this.seenPostIdSet.has(postId)) {
      return true;
    }
    this.seenPostIdSet.add(postId);
    this.seenPostIds.push(postId);
    if (this.seenPostIds.length > SEEN_POST_LIMIT) {
      const evicted = this.seenPostIds.shift();
      if (evicted) {
        this.seenPostIdSet.delete(evicted);
      }
    }
    return false;
  }

  private isRateLimited(channelId: string): boolean {
    const now = Date.now();
    const windowStart = now - RATE_LIMIT_WINDOW_MS;
    const timestamps = (this.channelMessageTimestamps.get(channelId) ?? []).filter((ts) => ts > windowStart);

    if (timestamps.length >= RATE_LIMIT_MAX_MESSAGES) {
      this.channelMessageTimestamps.set(channelId, timestamps);
      return true;
    }

    timestamps.push(now);
    this.channelMessageTimestamps.set(channelId, timestamps);
    return false;
  }
}
