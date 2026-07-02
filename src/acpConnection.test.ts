import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { AcpConnection } from "./acpConnection.js";

function readLine(stream: PassThrough): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    stream.once("data", (chunk: Buffer) => resolve(JSON.parse(chunk.toString().trim())));
  });
}

test("request() sends a JSON-RPC request and resolves on matching response", async () => {
  const toChild = new PassThrough();
  const fromChild = new PassThrough();
  const conn = new AcpConnection(toChild, fromChild);

  const sentPromise = readLine(toChild);
  const requestPromise = conn.request("initialize", { protocolVersion: 1 });
  const sent = await sentPromise;

  assert.equal(sent.method, "initialize");
  assert.deepEqual(sent.params, { protocolVersion: 1 });
  assert.equal(typeof sent.id, "number");

  fromChild.write(`${JSON.stringify({ jsonrpc: "2.0", id: sent.id, result: { ok: true } })}\n`);

  assert.deepEqual(await requestPromise, { ok: true });
});

test("request() rejects on a JSON-RPC error response", async () => {
  const toChild = new PassThrough();
  const fromChild = new PassThrough();
  const conn = new AcpConnection(toChild, fromChild);

  const sentPromise = readLine(toChild);
  const requestPromise = conn.request("session/new", {});
  const sent = await sentPromise;

  fromChild.write(`${JSON.stringify({ jsonrpc: "2.0", id: sent.id, error: { code: -32000, message: "boom" } })}\n`);

  await assert.rejects(requestPromise, /boom/);
});

test("onNotification() dispatches notifications with no id", async () => {
  const toChild = new PassThrough();
  const fromChild = new PassThrough();
  const conn = new AcpConnection(toChild, fromChild);

  const received: unknown[] = [];
  conn.onNotification("session/update", (params) => received.push(params));

  fromChild.write(`${JSON.stringify({ jsonrpc: "2.0", method: "session/update", params: { hi: true } })}\n`);
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(received, [{ hi: true }]);
});

test("onRequest() handles an incoming request and replies with a result", async () => {
  const toChild = new PassThrough();
  const fromChild = new PassThrough();
  const conn = new AcpConnection(toChild, fromChild);

  conn.onRequest("session/request_permission", () => ({ outcome: { outcome: "selected", optionId: "allow" } }));

  const replyPromise = readLine(toChild);
  fromChild.write(`${JSON.stringify({ jsonrpc: "2.0", id: 7, method: "session/request_permission", params: {} })}\n`);
  const reply = await replyPromise;

  assert.equal(reply.id, 7);
  assert.deepEqual(reply.result, { outcome: { outcome: "selected", optionId: "allow" } });
});

test("unhandled incoming request replies with a method-not-found error", async () => {
  const toChild = new PassThrough();
  const fromChild = new PassThrough();
  new AcpConnection(toChild, fromChild);

  const replyPromise = readLine(toChild);
  fromChild.write(`${JSON.stringify({ jsonrpc: "2.0", id: 9, method: "fs/read_text_file", params: {} })}\n`);
  const reply = await replyPromise;

  assert.equal(reply.id, 9);
  assert.ok((reply.error as { message: string }).message.includes("fs/read_text_file"));
});

test("dispose() rejects pending requests", async () => {
  const toChild = new PassThrough();
  const fromChild = new PassThrough();
  const conn = new AcpConnection(toChild, fromChild);

  const requestPromise = conn.request("initialize", {});
  conn.dispose();

  await assert.rejects(requestPromise, /closed/);
});
