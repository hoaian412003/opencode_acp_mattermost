/** Metadata identifying a single Claude Agent SDK session bound to a Mattermost channel. */
export interface Session {
  sessionId: string;
  channelId: string;
  createdAt: number;
}

/** Runtime record held by SessionRegistry: a Session plus its live stream state. */
export interface SessionState extends Session {
  buffer: string;
  lastMessageId?: string;
  /** Post id (or root id) the current exchange's streamed reply is threaded under. */
  rootId?: string;
  lastActivityAt: number;
  /** The Claude Agent SDK session id, set once the first turn completes; passed as `resume` on later turns. */
  claudeSessionId?: string;
  /** Aborts the in-flight `query()` call for this channel, if any. */
  abortController?: AbortController;
}

/** 1:1 mapping of a Mattermost channel to its Claude Agent SDK session. */
export interface ChannelMapping {
  channelId: string;
  sessionId: string;
}

export interface TokenEvent {
  type: "token";
  sessionId: string;
  text: string;
}

export interface ToolCallEvent {
  type: "tool_call";
  sessionId: string;
  toolName: string;
  input: unknown;
}

export interface ToolResultEvent {
  type: "tool_result";
  sessionId: string;
  toolName: string;
  output: unknown;
}

export interface DoneEvent {
  type: "done";
  sessionId: string;
}

export interface ErrorEvent {
  type: "error";
  sessionId: string;
  message: string;
}

/** Typed union of internal events, as parsed by EventNormalizer from Claude Agent SDK messages. */
export type AgentEvent = TokenEvent | ToolCallEvent | ToolResultEvent | DoneEvent | ErrorEvent;
