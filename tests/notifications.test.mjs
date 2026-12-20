import assert from "node:assert/strict";
import test from "node:test";
import puppeteer from "puppeteer-core";
import { preview } from "vite";
import { startFixture } from "../scripts/tars-fixture.mjs";
import { createNotifications, setNotifications } from "../src/notifications.ts";

test("live alerts skip snapshots, focused work, replays and resolved requests", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sent = [];
  t.after(() => {
    delete globalThis.isTauri;
    delete globalThis.window;
    delete globalThis.document;
  });
  globalThis.isTauri = true;
  globalThis.window = {
    __ENDURANCE_NOTIFICATIONS__: true,
    Notification: class {
      static permission = "granted";
      constructor(title, options) { sent.push({ title, ...options }); }
    },
  };
  globalThis.document = { hasFocus: () => true };
  const connection = new AbortController();
  const request = id => ({ sessionId: "other", runId: "private", interrupt: {
    id, reason: "tool_approval", message: "private content",
  } });
  const snapshot = { pending: [request("historical")], sessionSeq: 5 };
  const alerts = createNotifications(snapshot, () => "selected", connection.signal);
  let seq = 3;
  const run = (runId, status = "succeeded", sessionId = "other") =>
    alerts.event({ type: "run.updated", sessionId, seq: ++seq, runId, status });
  async function flush(...bodies) {
    t.mock.timers.tick(2000);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(sent.splice(0), bodies.map(body => ({ title: "Endurance", body })));
  }

  run("default");
  await flush();
  await setNotifications(true);
  run("overlap");
  alerts.decisions(snapshot.pending);
  run("r", "failed", "selected");
  run("r", "interrupted");
  run("r", "running");
  await flush();

  const pending = [request("approval")];
  alerts.decisions(pending);
  alerts.decisions(pending);
  await flush("A task needs approval.");
  alerts.decisions(pending);
  alerts.decisions([request("resolved")]);
  alerts.decisions([]);
  alerts.decisions([{ ...request("expired"), interrupt: { id: "expired", expiresAt: "2000-01-01" } }]);
  await flush();

  document.hasFocus = () => false;
  run("unfocused", "timed_out", "selected");
  await flush("A task timed out.");
  run("r");
  run("r");
  await flush("A task finished successfully.");
  run("r");
  run("r", "failed", "another");
  await flush("A task failed.");
  run("t", "timed_out");
  run("c", "cancelled");
  await flush("Open Endurance to review task updates.");

  run("old");
  alerts.reset({ ...snapshot, sessionSeq: seq + 1 });
  run("reset overlap");
  alerts.decisions(snapshot.pending);
  await flush();
  window.Notification.permission = "denied";
  run("denied");
  await flush();
  window.Notification.permission = "granted";
  run("disabled");
  await setNotifications(false);
  await flush();
  await setNotifications(true);
  run("signed out");
  connection.abort();
  await flush();
});

test("desktop alerts require permission and opt-in before a background approval can notify", async t => {
  const ui = await preview({ configFile: false, preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => ui.close());
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const click = name => page.locator(`::-p-aria([name="${name}"][role="button"])`).click();
  const select = 'dialog select:has(option[value="on"])';
  const origin = "http://127.0.0.1:" + ui.httpServer.address().port;
  await page.goto(origin);
  await click("Settings");
  assert.equal(await page.$(select), null);
  await page.evaluateOnNewDocument(() => {
    window.isTauri = true;
    window.__ENDURANCE_NOTIFICATIONS__ = true;
    window.requests = 0;
    window.sent = [];
    window.Notification = class {
      constructor(title, options) { window.sent.push({ title, ...options }); }
      static permission = "denied";
      static async requestPermission() { window.requests++; return this.permission; }
    };
  });
  async function open() {
    await page.reload();
    await click("Explore offline");
    await click("Settings");
    return page.$eval(select, el => el.value);
  }
  assert.equal(await open(), "off");
  assert.equal(await page.evaluate(() => window.requests), 0);
  await page.select(select, "on");
  await page.waitForSelector('dialog [role="alert"]');
  assert.equal(await page.evaluate(() => window.requests), 1);
  assert.equal(await page.$eval(select, el => el.value), "off");
  await page.evaluate(() => window.Notification.permission = "granted");
  await page.select(select, "on");
  await page.waitForFunction(() => localStorage.getItem("endurance.notifications") === "on");
  assert.equal(await open(), "on");
  await click("Done");
  await page.evaluate(() => window.Notification.permission = "granted");

  // A second client triggers an approval in a background session.
  const server = await startFixture({ origins: [origin], delay: 0 });
  t.after(() => server.close());
  await click("Connect to TARS");
  await page.locator("dialog input[type=url]").fill(server.url);
  await page.locator("dialog input[type=password]").fill("demo");
  await click("Connect");
  await page.waitForSelector('::-p-aria([name="Disconnect"][role="button"])');
  const response = await fetch(server.url + "/v1/sessions", {
    method: "POST",
    headers: { authorization: "Bearer demo", "content-type": "application/json" },
    body: JSON.stringify({ threadId: "other", runId: "r", messages: [
      { id: "m", role: "user", content: "request approval" },
    ] }),
  });
  assert.equal(response.status, 202);
  await page.waitForFunction(() => window.sent.length);
  assert.deepEqual(await page.evaluate(() => window.sent), [{ title: "Endurance", body: "A task needs approval." }]);
  await click("Settings");
  await page.select(select, "off");
  assert.equal(await open(), "off");
});
