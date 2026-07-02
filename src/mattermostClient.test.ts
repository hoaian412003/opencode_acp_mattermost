import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";

process.env.MATTERMOST_URL ??= "https://mm.example.com";
process.env.MATTERMOST_BOT_TOKEN ??= "test-token";

const { MattermostClient } = await import("./mattermostClient.js");

let calls: Array<{ url: string; init: RequestInit }> = [];
const originalFetch = globalThis.fetch;

before(() => {
  globalThis.fetch = (async (url: string | URL | Request, init: RequestInit = {}) => {
    calls.push({ url: url.toString(), init });
    return new Response(JSON.stringify({ id: "post-123" }), { status: 200 });
  }) as typeof fetch;
});

afterEach(() => {
  calls = [];
});

after(() => {
  globalThis.fetch = originalFetch;
});

test("send() posts a new top-level message", async () => {
  const client = new MattermostClient();
  await client.send("chan-1", "hello");

  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/api\/v4\/posts$/);
  assert.equal(calls[0].init.method, "POST");
  const body = JSON.parse(calls[0].init.body as string);
  assert.equal(body.channel_id, "chan-1");
  assert.equal(body.message, "hello");
  assert.equal(body.root_id, undefined);
});

test("reply() includes root_id", async () => {
  const client = new MattermostClient();
  await client.reply("chan-1", "hello", "root-1");

  const body = JSON.parse(calls[0].init.body as string);
  assert.equal(body.root_id, "root-1");
});

test("edit() PUTs to the patch endpoint", async () => {
  const client = new MattermostClient();
  await client.edit("post-123", "updated text");

  assert.match(calls[0].url, /\/api\/v4\/posts\/post-123\/patch$/);
  assert.equal(calls[0].init.method, "PUT");
  const body = JSON.parse(calls[0].init.body as string);
  assert.equal(body.message, "updated text");
});

test("request() sends the bot token as a bearer header", async () => {
  const client = new MattermostClient();
  await client.send("chan-1", "hello");

  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(headers.Authorization, "Bearer test-token");
});
