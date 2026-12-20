import assert from "node:assert/strict";
import test from "node:test";
import { artifactBlob, canWatch, listAll, openStream, segment } from "../src/tars/inspection.ts";

const signal = new AbortController().signal;
const file = { artifactId: "a", sessionId: "s" };

test("artifact storage receives no TARS credentials and only valid links", async t => {
  const link = { artifactId: "a", presignedUrl: "https://storage.example/file" };
  const client = {
    base: "https://tars.example/v1",
    download(path) {
      assert.equal(path, "/sessions/s/artifacts/a?redirect=false");
      return Response.json(link);
    },
  };
  const request = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url.href, link.presignedUrl);
    assert.equal(init.credentials, "omit");
    assert.equal(init.headers, undefined);
    assert.equal(init.redirect, "error");
    return new Response("report");
  });
  const result = await artifactBlob(client, file, signal);
  assert.equal(await result.text(), "report");
  assert.equal(result.type, "application/octet-stream");
  for (const bad of ["javascript:alert(1)", "http://storage.example/", "https://token@storage.example/"]) {
    link.presignedUrl = bad;
    await assert.rejects(artifactBlob(client, file, signal));
  }
  assert.equal(request.mock.callCount(), 1);
  assert.throws(() => segment(".."));
  assert.equal(segment("a/b"), "a%2Fb");
});

test("inspector loads every result page and rejects repeated cursors", async () => {
  const client = { json: path => path === "/runs" ? { items: [1], nextCursor: "a+b" } : { items: [2] } };
  assert.deepEqual(await listAll(client, "/runs", signal), [1, 2]);
  await assert.rejects(listAll({ json: () => ({ items: [], nextCursor: "a" }) }, "/runs", signal), /Repeated/);
});

test("only open active read-only media over WSS, negotiate without credentials in the URL", t => {
  const view = { viewId: "view", status: "active", kind: "vnc", interactive: false };
  const ticket = { viewId: "view", streamUrl: "wss://media.example/view", token: "secret",
    expiresAt: new Date(Date.now() + 10000).toISOString() };
  const real = globalThis.WebSocket;
  t.after(() => { globalThis.WebSocket = real; });
  globalThis.WebSocket = class extends EventTarget {
    constructor(url, protocols) {
      super();
      assert.equal(url.href, "wss://media.example/view");
      assert.deepEqual(protocols, ["live-view-v1", "bearer.secret"]);
    }
    close() { this.closed = true; }
  };
  assert.ok(canWatch({ ...view, kind: "terminal_pty" }));
  for (const invalid of [{ interactive: true }, { status: "closed" }, { kind: "unknown" }]) {
    assert.throws(() => openStream({ ...view, ...invalid }, ticket));
  }
  for (const invalid of [{ viewId: "other" }, { expiresAt: "" }, { streamUrl: "ws://localhost/" },
    { streamUrl: "wss://media.example/?token=secret" }]) {
    assert.throws(() => openStream(view, { ...ticket, ...invalid }));
  }
  const socket = openStream(view, ticket);
  socket.protocol = "bearer.secret";
  socket.dispatchEvent(new Event("open"));
  assert.equal(socket.closed, true);
});
