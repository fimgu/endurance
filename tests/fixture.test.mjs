import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { startFixture } from "../scripts/tars-fixture.mjs";

async function setup(t, options) {
  const fixture = await startFixture({ delay: 0, ...options });
  t.after(() => fixture.close());
  function request(path, body, headers = {}) {
    return fetch(fixture.url + "/v1" + path, {
      method: body ? "POST" : "GET",
      headers: { authorization: "Bearer demo", "content-type": "application/json", ...headers },
      body: body && JSON.stringify(body),
    });
  }
  async function json(path, body, status = body ? 202 : 200) {
    const response = await request(path, body);
    assert.equal(response.status, status);
    return response.json();
  }
  async function stream(body) {
    const response = await request("/sessions", body, { accept: "text/event-stream" });
    assert.equal(response.status, 200);
    return (await response.text()).split("\n").filter(line => line.startsWith("data: ")).map(line => JSON.parse(line.slice(6)));
  }
  return { request, json, stream };
}

const input = (content, runId = "r1", history = []) => ({
  threadId: "test", runId, messages: [...history, { id: "m-" + runId, role: "user", content }],
});

test("fixture requires authorization and replays one canonical turn across both bindings", async t => {
  const { request, json, stream } = await setup(t);
  assert.equal((await request("/sessions", null, { authorization: "Bearer wrong" })).status, 401);
  assert.equal((await request("/sessions", null, { origin: "https://example.invalid" })).status, 403);
  const initial = input("hello");
  const frames = await stream(initial);
  assert.equal(frames[0].type, "RUN_STARTED");
  assert.ok(frames.some(event => event.type === "TOOL_CALL_RESULT"));
  assert.equal(frames.at(-1).outcome.type, "success");
  const { session, run } = await json("/sessions", initial);
  assert.equal(session.status, "idle");
  assert.equal(run.status, "succeeded");
  assert.equal((await json("/sessions", input("other"), 409)).error.code, "RUN_ID_CONFLICT");
  assert.equal((await json("/sessions", input("other", "r2"), 409)).error.code, "HISTORY_MISMATCH");
  const snapshot = await json("/sessions/test/messages");
  assert.equal(snapshot.seq, frames.length);
  assert.equal(snapshot.messages.at(-1).content, "Fixture reply: hello");
  const { items } = await json("/sessions/test/artifacts");
  assert.equal(items.length, 1);
  assert.equal(await (await request(items[0].downloadUrl.slice(3))).text(), "Fixture reply: hello\n");
  const second = await stream(input("next", "r2", snapshot.messages));
  assert.equal(second[0].input.messages.length, 1);
  assert.deepEqual((await stream(initial)), frames);
});

test("answering a pending approval from a second view produces only one artifact", async t => {
  const { stream, json } = await setup(t);
  await stream(input("approval"));
  const { items: [{ interrupt }] } = await json("/interrupts?sessionId=test");
  const { messages } = await json("/sessions/test/messages");
  const turn = { threadId: "test", runId: "r2", messages };
  await json("/sessions", turn, 422);
  turn.resume = [{ interruptId: interrupt.id, status: "resolved", payload: { approved: true } }];
  await stream(turn);
  await stream(turn);
  assert.deepEqual((await json("/interrupts")).items, []);
  assert.equal((await json("/sessions/test/artifacts")).items.length, 1);
  assert.match((await json("/sessions/test/messages")).messages.at(-1).content, /Approved/);
  await json("/sessions", { ...turn, runId: "r3" }, 409);
});

test("snapshot boundaries, cancel and permanent close honor active run identity", async t => {
  const { json, stream } = await setup(t);
  const turn = input("slow");
  await json("/sessions", turn);
  assert.deepEqual(await json("/sessions/test/messages"), { sessionId: "test", seq: 0, latestRunId: null, messages: [] });
  await json("/sessions/test/cancel", { runId: "wrong" }, 409);
  await json("/sessions/test/cancel", { runId: "r1" });
  assert.equal((await stream(turn)).at(-1).outcome.type, "cancelled");
  assert.equal((await json("/sessions/test/close", {}, 200)).status, "closed");
  assert.equal((await json("/sessions", input("other", "r2"), 409)).error.code, "SESSION_CLOSED");
});

test("text generator is isolated from fixture triggers and aborts on cancel", async t => {
  let signal;
  const { json, stream } = await setup(t, {
    async *generate(messages, abort) {
      signal = abort;
      if (messages.at(-1).content === "wait") await once(signal, "abort");
      if (messages.at(-1).content === "error") throw Error("sensitive upstream message");
      yield "Real ";
      yield "text";
    },
  });
  const events = await stream(input("slow approval fail"));
  assert.deepEqual(events.map(event => event.type), [
    "RUN_STARTED", "TEXT_MESSAGE_START", "TEXT_MESSAGE_CONTENT", "TEXT_MESSAGE_CONTENT", "TEXT_MESSAGE_END", "RUN_FINISHED",
  ]);
  const { messages } = await json("/sessions/test/messages");
  assert.equal(messages.at(-1).content, "Real text");
  await json("/sessions", input("wait", "r2", messages));
  await json("/sessions/test/cancel", { runId: "r2" });
  assert.equal(signal.aborted, true);
  const failed = await stream(input("error", "r3", (await json("/sessions/test/messages")).messages));
  assert.equal(failed.at(-1).type, "RUN_ERROR");
  assert.doesNotMatch(JSON.stringify(failed), /sensitive/);
});

test("SSE replays from a snapshot cursor and fleet changes carry independent watermarks", async t => {
  const { request, stream, json } = await setup(t);
  const { fleetSeq } = await json("/sessions");
  const frames = await stream(input("first"));
  const { messages, seq } = await json("/sessions/test/messages");
  assert.equal(seq, frames.length);
  const next = await stream(input("second", "r2", messages));
  async function firstEvent(path) {
    const response = await request(path);
    let text = "";
    for await (const chunk of response.body) {
      text += Buffer.from(chunk).toString();
      const match = text.match(/id: (\d+)\nevent: (.*)\ndata: (.*)\n\n/);
      if (match) return { id: Number(match[1]), data: JSON.parse(match[3]) };
    }
    assert.fail("Expected at least one frame.");
  }
  const fleet = await firstEvent("/events?afterSeq=" + fleetSeq);
  assert.equal(fleet.id, fleetSeq + 1);
  assert.equal(fleet.data.type, "session.updated");
  const session = await firstEvent("/sessions/test/events?afterSeq=" + seq);
  assert.equal(session.id, seq + 1);
  assert.deepEqual(session.data, next[0]);
});
