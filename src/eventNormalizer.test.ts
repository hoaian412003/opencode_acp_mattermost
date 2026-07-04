import assert from "node:assert/strict";
import { test } from "node:test";
import { EventNormalizer } from "./eventNormalizer.js";
import type { SDKAssistantMessage, SDKPartialAssistantMessage } from "@anthropic-ai/claude-agent-sdk";

function partialMessage(event: SDKPartialAssistantMessage["event"]): SDKPartialAssistantMessage {
  return {
    type: "stream_event",
    event,
    parent_tool_use_id: null,
    uuid: "u1" as SDKPartialAssistantMessage["uuid"],
    session_id: "s1",
  };
}

function assistantMessage(content: SDKAssistantMessage["message"]["content"]): SDKAssistantMessage {
  return {
    type: "assistant",
    message: { content } as SDKAssistantMessage["message"],
    parent_tool_use_id: null,
    uuid: "u1" as SDKAssistantMessage["uuid"],
    session_id: "s1",
  };
}

test("normalizes a content_block_delta text_delta into a token event", () => {
  const normalizer = new EventNormalizer();
  const event = normalizer.normalizePartial(
    "s1",
    partialMessage({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "hi" } }),
  );
  assert.deepEqual(event, { type: "token", sessionId: "s1", text: "hi" });
});

test("ignores non-text deltas", () => {
  const normalizer = new EventNormalizer();
  const event = normalizer.normalizePartial(
    "s1",
    partialMessage({ type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: "{}" } }),
  );
  assert.equal(event, null);
});

test("ignores non-delta stream events", () => {
  const normalizer = new EventNormalizer();
  const event = normalizer.normalizePartial("s1", partialMessage({ type: "content_block_stop", index: 0 }));
  assert.equal(event, null);
});

test("extracts tool_call events from an assistant message's tool_use blocks", () => {
  const normalizer = new EventNormalizer();
  const events = normalizer.normalizeAssistant(
    "s1",
    assistantMessage([{ type: "tool_use", id: "t1", name: "grep", input: { q: "x" } }]),
  );
  assert.deepEqual(events, [{ type: "tool_call", sessionId: "s1", toolName: "grep", input: { q: "x" } }]);
});

test("ignores non-tool_use content blocks", () => {
  const normalizer = new EventNormalizer();
  const events = normalizer.normalizeAssistant("s1", assistantMessage([{ type: "text", text: "hi", citations: null }]));
  assert.deepEqual(events, []);
});

test("normalizes a successful result message into a done event", () => {
  const normalizer = new EventNormalizer();
  const event = normalizer.normalizeResult("s1", {
    type: "result",
    subtype: "success",
    is_error: false,
    result: "all good",
  } as Parameters<EventNormalizer["normalizeResult"]>[1]);
  assert.deepEqual(event, { type: "done", sessionId: "s1" });
});

test("normalizes a failed result message into an error event", () => {
  const normalizer = new EventNormalizer();
  const event = normalizer.normalizeResult("s1", {
    type: "result",
    subtype: "error_during_execution",
    is_error: true,
    errors: ["boom"],
  } as Parameters<EventNormalizer["normalizeResult"]>[1]);
  assert.deepEqual(event, { type: "error", sessionId: "s1", message: "boom" });
});
