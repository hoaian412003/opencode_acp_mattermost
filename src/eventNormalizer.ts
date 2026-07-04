import type { SDKAssistantMessage, SDKMessage, SDKPartialAssistantMessage } from "@anthropic-ai/claude-agent-sdk";
import type { AgentEvent } from "./types.js";

/** Translates Claude Agent SDK stream messages into internal AgentEvent values. */
export class EventNormalizer {
  /** Text token deltas, from `stream_event` messages (requires `includePartialMessages`). */
  normalizePartial(sessionId: string, message: SDKPartialAssistantMessage): AgentEvent | null {
    const event = message.event;
    if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
      return { type: "token", sessionId, text: event.delta.text };
    }
    return null;
  }

  /** Tool calls, from full `assistant` messages (input is only complete once the block finishes streaming). */
  normalizeAssistant(sessionId: string, message: SDKAssistantMessage): AgentEvent[] {
    const events: AgentEvent[] = [];
    for (const block of message.message.content) {
      if (block.type === "tool_use") {
        events.push({ type: "tool_call", sessionId, toolName: block.name, input: block.input });
      }
    }
    return events;
  }

  /** The turn's outcome, from the final `result` message. */
  normalizeResult(sessionId: string, message: Extract<SDKMessage, { type: "result" }>): AgentEvent {
    if (message.subtype !== "success" || message.is_error) {
      const detail = message.subtype === "success" ? message.result : message.errors.join("; ");
      return { type: "error", sessionId, message: detail || `Claude Agent SDK reported an error (${message.subtype})` };
    }
    return { type: "done", sessionId };
  }
}
