import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { createRoot, createSignal } from "solid-js/dist/solid.js";
import { ApiError } from "../src/tars/client.ts";

// Use the reactive Solid runtime in Node. The server renderer skips createEffect.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(specifier === "solid-js" ? "solid-js/dist/solid.js" : specifier, context);
  },
});
const { createLive } = await import("../src/tars/live.ts");
hooks.deregister();

const session = (sessionId, activeRunId = null) =>
  ({ sessionId, activeRunId, profile: "sample", status: activeRunId ? "running" : "idle" });
const flush = () => new Promise(resolve => setImmediate(resolve));

async function setup(t, overrides, items = [session("a"), session("b")]) {
  const [selected, select] = createSignal("a");
  const streams = {};
  const client = {
    fleet(cursor, signal, apply, ready) { streams.fleet = apply; ready(); },
    events(id, cursor, signal, apply, ready) { streams.events = apply; ready(); },
    async messages() { return { messages: [], seq: 0 }; },
    async session(id) { return session(id); },
    ...overrides,
  };
  const live = createRoot(dispose => {
    t.after(dispose);
    return createLive({ client, first: { items, pending: [], cursor: 0 }, capabilities: { interrupts: true } }, selected);
  });
  await flush();
  return { live, streams, select };
}

test("retry fleet reads without another event and discard superseded results", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const slow = Promise.withResolvers();
  let attempts = 0;
  let refreshes = 0;
  const { live, streams } = await setup(t, {
    async session(id) {
      if (!attempts++) throw Error("unrelated session details");
      return session(id, "r");
    },
    async interrupts() {
      if (!refreshes++) throw Error("private payload");
      if (refreshes === 2) return { items: [{ sessionId: "c" }] };
      if (refreshes === 3) return slow.promise;
      return { items: [] };
    },
  });
  streams.fleet({ type: "session.updated", sessionId: "c", status: "running" }, 1);
  streams.fleet({ type: "interrupt.created", sessionId: "c" }, 2);
  await flush();
  assert.doesNotMatch(live.notice(), /unrelated|private/);
  t.mock.timers.tick(500);
  await flush();
  assert.equal(live.sessions().find(s => s.sessionId === "c").activeRunId, "r");
  assert.equal(live.pending()[0].sessionId, "c");
  assert.equal(live.notice(), "");
  streams.fleet({ type: "interrupt.created", sessionId: "c" }, 3);
  streams.fleet({ type: "interrupt.resolved", sessionId: "c" }, 4);
  await flush();
  slow.resolve({ items: [{ sessionId: "c" }] });
  await flush();
  assert.deepEqual(live.pending(), []);
});

test("expired cursor still requests a snapshot after a failed refresh", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let attempts = 0;
  const cursors = [];
  const { live } = await setup(t, {
    async fleet(seq, signal, apply, ready) {
      cursors.push(seq);
      if (cursors.length === 1) throw new ApiError(410, "CURSOR_EXPIRED", "old cursor");
      ready();
    },
    async sessions() {
      if (!attempts++) throw Error("offline");
      return { items: [session("a", "new")], fleetSeq: 13 };
    },
    async interrupts() { return { items: [], fleetSeq: 11 }; },
  });
  t.mock.timers.tick(500);
  await flush();
  t.mock.timers.tick(1000);
  await flush();
  assert.deepEqual(cursors, [0, 11]);
  assert.equal(live.current().activeRunId, "new");
  assert.equal(live.problem(), "");
});

test("stop targets stay scoped to the session when run IDs match", async t => {
  const { live, streams, select } = await setup(t, {
    async cancel() {},
    async session(id) { return session(id, "other"); },
  }, [session("a", "r"), session("b", "r")]);
  await live.stop();
  assert.equal(live.stopping(), "r");
  select("b");
  assert.equal(live.stopping(), undefined);
  await live.stop();
  streams.fleet({ type: "session.updated", sessionId: "a", status: "idle" }, 1);
  assert.equal(live.stopping(), "r");
  streams.fleet({ type: "session.updated", sessionId: "b", status: "running" }, 2);
  assert.equal(live.current().activeRunId, "r");
  await flush();
  assert.equal(live.current().activeRunId, "other");
  assert.equal(live.stopping(), undefined);
  select("a");
  assert.equal(live.stopping(), undefined);
});

test("optional metadata cannot block a stream or overwrite an immediate error", async t => {
  const old = Promise.withResolvers();
  const { live, streams, select } = await setup(t, {
    async messages() { return { messages: [], seq: 0, latestRunId: "old" }; },
    async run(id) {
      if (id === "b") throw new ApiError(404, "NOT_FOUND", "Missing run");
      return old.promise;
    },
    async submit() { return { session: session("a") }; },
  });
  streams.events({ type: "RUN_ERROR", message: "Failed to start" }, 1);
  await live.submit({ threadId: "a", runId: "r" });
  old.resolve({ status: "cancelled" });
  await flush();
  assert.equal(live.notice(), "Failed to start");
  const firstStream = streams.events;
  select("b");
  await flush();
  assert.notEqual(streams.events, firstStream);
  firstStream({ type: "RUN_ERROR", message: "Other session" }, 2);
  assert.equal(live.problem(), "");
  assert.equal(live.notice(), "");
});
