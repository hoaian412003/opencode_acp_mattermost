import type { ACPEvent } from "./types.js";

interface ContentBlock {
  type: string;
  text?: string;
}

interface SessionUpdate {
  sessionUpdate: string;
  content?: ContentBlock;
  title?: string;
  kind?: string;
  status?: string;
  rawInput?: unknown;
  rawOutput?: unknown;
}

interface SessionUpdateParams {
  update?: SessionUpdate;
}

/** Translates ACP `session/update` notification payloads into internal ACPEvent values. */
export class EventNormalizer {
  normalizeUpdate(sessionId: string, params: SessionUpdateParams): ACPEvent | null {
    const update = params?.update;
    if (!update) {
      return null;
    }

    switch (update.sessionUpdate) {
      case "agent_message_chunk":
        if (update.content?.type === "text" && typeof update.content.text === "string") {
          return { type: "token", sessionId, text: update.content.text };
        }
        return null;
      case "tool_call":
        return {
          type: "tool_call",
          sessionId,
          toolName: update.title ?? update.kind ?? "tool",
          input: update.rawInput,
        };
      case "tool_call_update":
        if (update.status === "completed" || update.status === "failed") {
          return {
            type: "tool_result",
            sessionId,
            toolName: update.title ?? update.kind ?? "tool",
            output: update.rawOutput,
          };
        }
        return null;
      default:
        // user_message_chunk, agent_thought_chunk, plan(_update/_removed), available_commands_update,
        // current_mode_update, config_option_update, session_info_update, usage_update — not surfaced to chat.
        return null;
    }
  }
}
