import WebSocket from "ws";
import { config } from "./config.js";
import { logger } from "./logger.js";
import type { MattermostPost } from "./mattermostClient.js";

interface PostedEventData {
  mentions?: string;
  post: string;
}

interface MattermostWsEvent {
  event: string;
  data: PostedEventData;
}

export type OnMention = (post: MattermostPost) => void;

const RECONNECT_DELAY_MS = 3000;

export class MattermostWsListener {
  private readonly wsUrl: string;
  private readonly botUserId: string;
  private readonly onMention: OnMention;
  private ws: WebSocket | undefined;

  constructor(botUserId: string, onMention: OnMention) {
    this.wsUrl = `${config.mattermostUrl.replace(/^http/, "ws")}/api/v4/websocket`;
    this.botUserId = botUserId;
    this.onMention = onMention;
  }

  connect(): void {
    logger.info({ url: this.wsUrl }, "connecting to Mattermost websocket");
    const ws = new WebSocket(this.wsUrl);
    this.ws = ws;

    ws.on("open", () => {
      logger.info("websocket connected, authenticating");
      ws.send(
        JSON.stringify({
          seq: 1,
          action: "authentication_challenge",
          data: { token: config.botToken },
        }),
      );
    });

    ws.on("message", (raw) => this.handleMessage(raw.toString()));

    ws.on("close", () => {
      logger.warn({ delayMs: RECONNECT_DELAY_MS }, "websocket closed, reconnecting");
      setTimeout(() => this.connect(), RECONNECT_DELAY_MS);
    });

    ws.on("error", (err) => {
      logger.error({ err }, "websocket error");
    });
  }

  private handleMessage(raw: string): void {
    let event: MattermostWsEvent;
    try {
      event = JSON.parse(raw);
    } catch {
      return;
    }

    if (event.event !== "posted") {
      return;
    }

    const post: MattermostPost = JSON.parse(event.data.post);
    const mentions: string[] = event.data.mentions ? JSON.parse(event.data.mentions) : [];

    if (post.user_id === this.botUserId) {
      return;
    }
    if (!mentions.includes(this.botUserId)) {
      return;
    }

    this.onMention(post);
  }
}
