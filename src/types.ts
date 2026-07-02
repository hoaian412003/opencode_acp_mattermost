import type { ChildProcessWithoutNullStreams } from "node:child_process";

/** Metadata identifying a single ACP session bound to a Mattermost channel. */
export interface Session {
  sessionId: string;
  channelId: string;
  createdAt: number;
}

/** Runtime record held by SessionRegistry: a Session plus its live process and stream state. */
export interface SessionState extends Session {
  process: ChildProcessWithoutNullStreams;
  buffer: string;
  lastMessageId?: string;
}

/** 1:1 mapping of a Mattermost channel to its ACP session. */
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

/** Typed union of ACP NDJSON events, as parsed by EventNormalizer. */
export type ACPEvent = TokenEvent | ToolCallEvent | ToolResultEvent | DoneEvent | ErrorEvent;
