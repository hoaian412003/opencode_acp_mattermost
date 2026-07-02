import assert from "node:assert/strict";
import { test } from "node:test";
import { EventNormalizer } from "./eventNormalizer.js";

test("normalizes an agent_message_chunk into a token event", () => {
  const normalizer = new EventNormalizer();
  const event = normalizer.normalizeUpdate("s1", {
    update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "hi" } },
  });
  assert.deepEqual(event, { type: "token", sessionId: "s1", text: "hi" });
});

test("ignores non-text content in agent_message_chunk", () => {
  const normalizer = new EventNormalizer();
  const event = normalizer.normalizeUpdate("s1", {
    update: { sessionUpdate: "agent_message_chunk", content: { type: "image" } },
  });
  assert.equal(event, null);
});

test("normalizes a tool_call into a tool_call event", () => {
  const normalizer = new EventNormalizer();
  const event = normalizer.normalizeUpdate("s1", {
    update: { sessionUpdate: "tool_call", title: "grep", rawInput: { q: "x" } },
  });
  assert.deepEqual(event, { type: "tool_call", sessionId: "s1", toolName: "grep", input: { q: "x" } });
});

test("normalizes a completed tool_call_update into a tool_result event", () => {
  const normalizer = new EventNormalizer();
  const event = normalizer.normalizeUpdate("s1", {
    update: { sessionUpdate: "tool_call_update", title: "grep", status: "completed", rawOutput: "matches" },
  });
  assert.deepEqual(event, { type: "tool_result", sessionId: "s1", toolName: "grep", output: "matches" });
});

test("ignores in-progress tool_call_update", () => {
  const normalizer = new EventNormalizer();
  const event = normalizer.normalizeUpdate("s1", {
    update: { sessionUpdate: "tool_call_update", status: "in_progress" },
  });
  assert.equal(event, null);
});

test("ignores unrecognized update kinds", () => {
  const normalizer = new EventNormalizer();
  const event = normalizer.normalizeUpdate("s1", { update: { sessionUpdate: "plan" } });
  assert.equal(event, null);
});

test("ignores payloads with no update", () => {
  const normalizer = new EventNormalizer();
  const event = normalizer.normalizeUpdate("s1", {});
  assert.equal(event, null);
});
