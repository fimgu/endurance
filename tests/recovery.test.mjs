import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import puppeteer from "puppeteer-core";
import { preview } from "vite";
import { createClient } from "../src/tars/client.ts";

const address = "https://example.test";
const flush = () => new Promise(resolve => setImmediate(resolve));

test("an abandoned request or a resource-level denial cannot expire a connection", async t => {
  const late = Promise.withResolvers();
  const replies = [late.promise, Response.json({}, { status: 403 }), Response.json({}, { status: 401 })];
  const fetch = t.mock.method(globalThis, "fetch", () => replies.shift());
  const client = createClient(address, "synthetic");
  const old = new AbortController();
  const abandoned = client.messages("old", old.signal);
  old.abort();
  late.resolve(Response.json({}, { status: 401 }));
  await assert.rejects(abandoned, { name: "AbortError" });
  const { signal } = new AbortController();
  await assert.rejects(client.json("/sessions/a/views", signal), { status: 403 });
  assert.equal(client.unauthorized.aborted, false);
  await assert.rejects(client.events("a", 0, signal, () => {}), { status: 401 });
  assert.equal(client.unauthorized.aborted, true);
  await assert.rejects(client.submit({ threadId: "a", runId: "r" }, signal));
  assert.equal(fetch.mock.callCount(), 3);
});

test("stalled handshakes and acknowledgement bodies time out, quiet streams stay attached", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const client = createClient(address, "synthetic");
  const controller = new AbortController();
  const { signal } = controller;
  const fetch = t.mock.method(globalThis, "fetch", (url, options) => {
    const stall = () => new Promise((_, reject) => {
      options.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    });
    if (url.includes("/events?")) return stall();
    return { ok: true, headers: new Headers({ "content-type": "application/json" }), json: stall };
  });
  const fleet = client.fleet(0, signal, () => {});
  const turn = client.submit({ threadId: "a", runId: "r" }, signal);
  await flush();
  t.mock.timers.tick(21000);
  await assert.rejects(fleet, /timed out/);
  await assert.rejects(turn, /timed out/);
  assert.equal(fetch.mock.callCount(), 2);

  fetch.mock.mockImplementation(async (_, options) => {
    const stream = new ReadableStream({
      start(reader) { options.signal.addEventListener("abort", () => reader.error(options.signal.reason)); },
    });
    return new Response(stream, { headers: { "content-type": "text/event-stream" } });
  });
  const ready = Promise.withResolvers();
  const resumed = client.fleet(0, signal, () => {}, ready.resolve);
  await ready.promise;
  t.mock.timers.tick(60000);
  assert.equal(fetch.mock.calls.at(-1).arguments[1].signal.aborted, false);
  controller.abort();
  await assert.rejects(resumed, { name: "AbortError" });
});

test("fleet expiry signs in afresh without leaking a transcript, draft or retry across accounts", { timeout: 30000 }, async t => {
  const first = randomUUID();
  const second = randomUUID();
  const session = { sessionId: "shared", profile: "sample", status: "idle" };
  let fleet;
  let expired = false;
  let submissions = 0;
  const detached = Promise.withResolvers();
  function api(req, res) {
    const user = req.headers.authorization === "Bearer " + first ? "first" :
      req.headers.authorization === "Bearer " + second ? "second" : undefined;
    function json(value, status = 200) {
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
    }
    if (!user || (user === "first" && expired)) return json({}, 401);
    const path = req.url.split("?")[0];
    if (path === "/capabilities") return json({ apiVersion: "1", eventProtocol: "ag-ui/1.0", capabilities: { sessions: true } });
    if (path === "/profiles") return json({ items: [{ name: "sample", runnable: true }] });
    if (req.method === "POST") {
      submissions++;
      if (user === "first") return json({}, 502); // Upstream acknowledgement unavailable.
      return json({}, 401);
    }
    if (path === "/sessions") return json({ items: [session], fleetSeq: 0 });
    if (path === "/sessions/shared/messages") return json({
      sessionId: "shared", seq: 0, messages: [{ id: "m", role: "user", content: user + " history" }],
    });
    if (path.endsWith("/events")) {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(": connected\n\n");
      if (path === "/events") fleet = res;
      else if (user === "first") res.once("close", detached.resolve);
      return;
    }
    json({}, 404);
  }
  const ui = await preview({
    configFile: false, preview: { host: "127.0.0.1", port: 0 },
    plugins: [{ name: "recovery", configurePreviewServer(server) { server.middlewares.use("/v1", api); } }],
  });
  t.after(() => ui.close());
  const origin = "http://127.0.0.1:" + ui.httpServer.address().port;
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  const click = name => page.locator(`::-p-aria([name="${name}"][role="button"])`).click();
  const token = "dialog.connection input[type=password]";
  const server = "dialog.connection input[type=url]";
  await page.goto(origin);
  await click("Connect to TARS");
  await page.locator(server).fill(origin);
  await page.locator(token).fill(first);
  await click("Connect");
  await page.waitForFunction(() => document.querySelector("article.user")?.textContent.includes("first history"));
  await page.locator("textarea").fill("private message");
  await click("Send message");
  await page.waitForSelector("footer details");
  await page.locator("textarea").fill("private draft");

  expired = true;
  fleet.end();
  await page.waitForSelector("dialog.connection [role=status]");
  await detached.promise;
  assert.equal(await page.$eval(server, node => node.value), origin + "/v1");
  assert.equal(await page.$eval(token, node => node.value), "");
  assert.doesNotMatch(await page.$eval("body", node => node.textContent), /first history|private message/);
  await page.locator(token).fill("invalid");
  await click("Connect");
  await page.waitForSelector("dialog.connection [role=alert]");
  assert.equal(await page.$eval(token, node => node.value), "");
  assert.match(await page.$eval("dialog.connection [role=alert]", node => node.textContent), /valid token/);
  await page.locator(token).fill(second);
  await click("Connect");
  await page.waitForFunction(() => document.querySelector("article.user")?.textContent.includes("second history"));
  assert.equal(await page.$eval("textarea", node => node.value), "");
  assert.doesNotMatch(await page.$eval("body", node => node.textContent), /first history|private message|Retry request/);
  assert.equal(submissions, 1);
  await page.locator("textarea").fill("another message");
  await click("Send message");
  await page.waitForSelector("dialog.connection [role=status]");
  await click("Cancel");
  await page.waitForSelector("button.account");
  assert.equal(await page.$eval("button.account", node => node.textContent), "Connect to TARS");
  assert.equal(submissions, 2);
});
