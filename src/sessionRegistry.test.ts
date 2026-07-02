import assert from "node:assert/strict";
import { test } from "node:test";
import { SessionRegistry } from "./sessionRegistry.js";
import type { SessionState } from "./types.js";

function fakeSession(overrides: Partial<SessionState> = {}): SessionState {
  return {
    sessionId: "sess-1",
    channelId: "chan-1",
    process: {} as SessionState["process"],
    buffer: "",
    createdAt: Date.now(),
    lastActivityAt: Date.now(),
    ...overrides,
  };
}

test("set/get/has/delete round-trip", () => {
  const registry = new SessionRegistry();
  const session = fakeSession();
  registry.set("chan-1", session);

  assert.equal(registry.has("chan-1"), true);
  assert.equal(registry.get("chan-1"), session);
  assert.equal(registry.size, 1);

  registry.delete("chan-1");
  assert.equal(registry.has("chan-1"), false);
});

test("findBySessionId locates a session across channels", () => {
  const registry = new SessionRegistry();
  registry.set("chan-1", fakeSession({ sessionId: "sess-1", channelId: "chan-1" }));
  registry.set("chan-2", fakeSession({ sessionId: "sess-2", channelId: "chan-2" }));

  const found = registry.findBySessionId("sess-2");
  assert.equal(found?.channelId, "chan-2");
  assert.equal(registry.findBySessionId("missing"), undefined);
});
