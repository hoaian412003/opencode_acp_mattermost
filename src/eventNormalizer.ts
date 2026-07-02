import type { ACPEvent } from "./types.js";

/** Parses raw ACP NDJSON lines into typed ACPEvent values. */
export class EventNormalizer {
  parseLine(sessionId: string, line: string): ACPEvent {
    const trimmed = line.trim();
    if (!trimmed) {
      return { type: "error", sessionId, message: "Empty NDJSON line" };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      return { type: "error", sessionId, message: `Malformed NDJSON line: ${(err as Error).message}` };
    }

    if (typeof parsed !== "object" || parsed === null || !("type" in parsed)) {
      return { type: "error", sessionId, message: "NDJSON line missing 'type' field" };
    }

    const obj = parsed as Record<string, unknown>;

    switch (obj.type) {
      case "token":
        return { type: "token", sessionId, text: String(obj.text ?? "") };
      case "tool_call":
        return {
          type: "tool_call",
          sessionId,
          toolName: String(obj.toolName ?? obj.tool_name ?? ""),
          input: obj.input,
        };
      case "tool_result":
        return {
          type: "tool_result",
          sessionId,
          toolName: String(obj.toolName ?? obj.tool_name ?? ""),
          output: obj.output,
        };
      case "done":
        return { type: "done", sessionId };
      case "error":
        return { type: "error", sessionId, message: String(obj.message ?? "Unknown ACP error") };
      default:
        return { type: "error", sessionId, message: `Unknown ACP event type: ${String(obj.type)}` };
    }
  }
}
