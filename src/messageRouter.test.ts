import assert from "node:assert/strict";
import { test } from "node:test";
import { MessageRouter } from "./messageRouter.js";
import type { ClaudeAgentSessionManager } from "./claudeAgentSessionManager.js";
import type { MattermostPost } from "./mattermostClient.js";
import type { SessionState } from "./types.js";

function fakePost(overrides: Partial<MattermostPost> = {}): MattermostPost {
  return {
    id: "post-1",
    root_id: "",
    channel_id: "chan-1",
    user_id: "user-1",
    message: "hello",
    ...overrides,
  };
}

function fakeSession(): SessionState {
  return {
    sessionId: "sess-1",
    channelId: "chan-1",
    buffer: "stale",
    lastMessageId: "old-msg",
    createdAt: Date.now(),
    lastActivityAt: Date.now(),
  };
}

function fakeAgent(session: SessionState) {
  const prompts: Array<{ channelId: string; message: string }> = [];
  const agent = {
    getOrCreate: async (_channelId: string) => session,
    prompt: async (channelId: string, message: string) => {
      prompts.push({ channelId, message });
    },
  };
  return { agent: agent as unknown as ClaudeAgentSessionManager, prompts };
}

test("routes a new post to the agent session and resets exchange state", async () => {
  const session = fakeSession();
  const { agent, prompts } = fakeAgent(session);
  const router = new MessageRouter(agent);

  await router.route(fakePost({ id: "p1", message: "hi there" }));

  assert.deepEqual(prompts, [{ channelId: "chan-1", message: "hi there" }]);
  assert.equal(session.rootId, "p1");
  assert.equal(session.buffer, "");
  assert.equal(session.lastMessageId, undefined);
});

test("threads the reply under root_id when the post is already in a thread", async () => {
  const session = fakeSession();
  const { agent } = fakeAgent(session);
  const router = new MessageRouter(agent);

  await router.route(fakePost({ id: "p2", root_id: "root-1" }));

  assert.equal(session.rootId, "root-1");
});

test("ignores duplicate post ids", async () => {
  const session = fakeSession();
  const { agent, prompts } = fakeAgent(session);
  const router = new MessageRouter(agent);

  const post = fakePost({ id: "dup-1" });
  await Promise.all([router.route(post), router.route(post)]);

  assert.equal(prompts.length, 1);
});
