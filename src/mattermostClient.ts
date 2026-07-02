import { config } from "./config.js";

export interface MattermostUser {
  id: string;
  username: string;
}

export interface MattermostPost {
  id: string;
  root_id: string;
  channel_id: string;
  user_id: string;
  message: string;
}

export class MattermostClient {
  private readonly baseUrl: string;
  private readonly token: string;

  constructor() {
    this.baseUrl = `${config.mattermostUrl}/api/v4`;
    this.token = config.botToken;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
        ...init.headers,
      },
    });
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Mattermost API ${init.method ?? "GET"} ${path} failed: ${response.status} ${body}`);
    }
    return (await response.json()) as T;
  }

  /** Fetches the bot's own user record, used to detect mentions of itself. */
  getMe(): Promise<MattermostUser> {
    return this.request<MattermostUser>("/users/me");
  }

  /** Posts a new top-level message to a channel. */
  send(channelId: string, message: string): Promise<MattermostPost> {
    return this.createPost(channelId, message);
  }

  /** Replies within an existing thread. */
  reply(channelId: string, message: string, rootId: string): Promise<MattermostPost> {
    return this.createPost(channelId, message, rootId);
  }

  /** Edits the message of an existing post. */
  edit(postId: string, message: string): Promise<MattermostPost> {
    return this.request<MattermostPost>(`/posts/${postId}/patch`, {
      method: "PUT",
      body: JSON.stringify({ message }),
    });
  }

  private createPost(channelId: string, message: string, rootId?: string): Promise<MattermostPost> {
    return this.request<MattermostPost>("/posts", {
      method: "POST",
      body: JSON.stringify({
        channel_id: channelId,
        message,
        root_id: rootId,
      }),
    });
  }
}
