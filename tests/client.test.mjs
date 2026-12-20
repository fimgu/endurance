import test from "node:test";
import assert from "node:assert/strict";
import { createClient, endpoint } from "../src/tars/client.ts";
import { transcript } from "../src/tars/transcript.ts";

const base = "https://example.test/tars/v1";
const signal = new AbortController().signal;

test("limit bearer transport to HTTPS or local development", () => {
  assert.equal(endpoint(base + "/"), base);
  assert.equal(endpoint("http://127.0.0.1:1431"), "http://127.0.0.1:1431/v1");
  for (const input of ["http://example.test", "https://user@example.test", base + "?token=bad", "file:///tmp"]) {
    assert.throws(() => endpoint(input));
  }
});

test("paginate with the original fleet watermark and preserve canonical history", async t => {
  const replies = [
    { items: [{ sessionId: "a" }], fleetSeq: 4, nextCursor: "a+b" },
    { items: [{ sessionId: "b" }], fleetSeq: 9 },
    { sessionId: "a", seq: 4, messages: [{ id: "1", role: "activity" }, { id: "2", role: "tool", content: "ok" }] },
  ];
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json(replies.shift()));
  const client = createClient(base, "private");
  const sessions = await client.sessions(signal);
  assert.equal(fetch.mock.calls[1].arguments[0], base + "/sessions?cursor=a%2Bb");
  assert.equal(sessions.fleetSeq, 4);
  assert.equal(sessions.items.length, 2);
  assert.deepEqual((await client.messages("a", signal)).messages.map(m => m.id), ["2"]);
});

test("split UTF-8 SSE, skip duplicates and never interpret EOF as completion", async t => {
  const bytes = new TextEncoder().encode(': ping\n\nid: 4\ndata: {"type":"X"}\n\nid: 5\ndata: {"type":"X","value":"ö"}\n\nid: 5\ndata: {"type":"X"}\n\n');
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, base + "/sessions/a/events?afterSeq=4");
    assert.equal(options.headers.Authorization, "Bearer private");
    assert.equal(options.redirect, "error");
    return new Response(new ReadableStream({
      start(controller) {
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    }), { headers: { "content-type": "text/event-stream; charset=utf-8" } });
  });
  const result = [];
  await assert.rejects(createClient(base, "private").events("a", 4, signal, event => result.push(event)), /disconnected/);
  assert.deepEqual(result, [{ type: "X", value: "ö" }]);
});

test("merge echoed inputs by ID and handle full or compacted text", () => {
  const user = { id: "u", role: "user", content: "Hello" };
  const chat = transcript([user]);
  chat.apply({ type: "RUN_STARTED", input: { messages: [user] } });
  chat.apply({ type: "TEXT_MESSAGE_START", messageId: "a" });
  chat.apply({ type: "TEXT_MESSAGE_CONTENT", messageId: "a", delta: "Hi" });
  chat.apply({ type: "TEXT_MESSAGE_END", messageId: "a" });
  chat.apply({ type: "TEXT_MESSAGE_CHUNK", messageId: "b", delta: "All" });
  chat.apply({ type: "TEXT_MESSAGE_CHUNK", delta: " done" });
  assert.deepEqual(chat.read().map(m => m.content), ["Hello", "Hi", "All done"]);
});

test("reject events from another session before applying their content", async t => {
  const frames = [
    { type: "RUN_STARTED", threadId: "b", runId: "r" },
    { type: "RUN_STARTED", threadId: "a", runId: "r", input: { threadId: "b", runId: "r" } },
    { type: "RUN_FINISHED", threadId: "b", runId: "r" },
    { type: "session.updated", sessionId: "a", seq: 9 },
  ];
  t.mock.method(globalThis, "fetch", async () =>
    new Response("id: 1\ndata: " + JSON.stringify(frames.shift()) + "\n\n",
      { headers: { "content-type": "text/event-stream" } }));
  const client = createClient(base, "private");
  const applied = [];
  while (frames.length > 1) {
    await assert.rejects(client.events("a", 0, signal, e => applied.push(e)), /Unexpected/);
  }
  await assert.rejects(client.fleet(0, signal, e => applied.push(e)), /Unexpected/);
  assert.deepEqual(applied, []);
});

test("validate session and run identity on metadata and write acknowledgements", async t => {
  const session = { sessionId: "a" };
  const run = { sessionId: "b", runId: "r" };
  const results = [run, { session, run }, { session, run }, { sessionId: "b" }];
  t.mock.method(globalThis, "fetch", async () => Response.json(results.shift()));
  const client = createClient(base, "private");
  await assert.rejects(client.run("a", "r", signal), /Unexpected TARS run/);
  await assert.rejects(client.submit({ threadId: "a", runId: "r" }, signal), /Unexpected TARS run/);
  await assert.rejects(client.cancel("a", "r", signal), /Unexpected TARS run/);
  await assert.rejects(client.close("a", signal), /Unexpected TARS session/);
});
