import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import puppeteer from "puppeteer-core";
import { preview } from "vite";
import { startFixture } from "../scripts/tars-fixture.mjs";
import { snapshot } from "../src/drafts.ts";
import { createClient } from "../src/tars/client.ts";

test("only newer edits and delivery identities survive a pending send or decision", () => {
  const drafts = new Map([["active", "still typing"], ["pending", "follow-up"]]);
  const attempts = new Map([
    ["active", { text: "submitted", turn: { threadId: "active", runId: "one", messages: ["history"] } }],
    ["pending", { text: "follow-up", turn: { threadId: "pending", runId: "two", resume: ["answer"] } }],
  ]);
  const data = snapshot("active", "default", "", drafts, attempts, new Map());
  assert.deepEqual(data.drafts, [...drafts]);
  assert.equal(data.checks.length, 2);
  assert.doesNotMatch(JSON.stringify(data), /submitted|history|answer/);
});

test("encrypted drafts require the same endpoint, credential and accessible session", async t => {
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true });
  t.after(() => delete globalThis.localStorage);
  const base = "https://example.test/tars";
  const token = randomUUID();
  const sessions = new Set(["available", "removed"]);
  const open = () => createClient(base, token).openDrafts(sessions);
  const store = await open();
  const drafts = new Map([[undefined, "  På gång  "], ["available", "sent"], ["removed", "private"]]);
  const attempts = new Map([["available", { text: "sent", turn: { threadId: "available", runId: "run", messages: ["history"] } }]]);
  const data = snapshot("removed", "custom", "sample", drafts, attempts, new Map());
  assert.deepEqual(data.checks, [["available", { threadId: "available", runId: "run" }]]);
  assert.doesNotMatch(JSON.stringify(data), /history|sent/);
  assert.ok(await store.save(data));
  assert.equal(values.size, 1);
  assert.ok(!JSON.stringify([...values]).includes(token));
  assert.doesNotMatch(JSON.stringify([...values]), /available|private|custom|example\.test/);
  assert.equal((await createClient(base, randomUUID()).openDrafts(sessions)).saved, undefined);
  assert.equal((await createClient(base + "/other", token).openDrafts(sessions)).saved, undefined);
  sessions.delete("removed");
  const restored = await createClient(base + "/v1/", token).openDrafts(sessions);
  assert.equal(restored.saved.selected, undefined);
  assert.deepEqual([...restored.saved.drafts], [[undefined, "  På gång  "]]);
  assert.equal(restored.saved.profile, "custom");
  const pending = restored.save(data);
  restored.clear();
  assert.equal(await pending, false);
  assert.equal(await store.save(data), false);
  assert.equal(values.size, 0);

  const next = await open();
  await next.save(data);
  values.set([...values.keys()][0], "corrupted");
  assert.equal((await open()).saved, undefined);
  storage.setItem = () => { throw Error("Storage full"); };
  assert.equal(await (await open()).save(data), false);
  storage.getItem = () => { throw Error("Storage blocked"); };
  assert.equal(await open(), undefined);
});

test("reconnect restores selection and new-session context without replaying an uncertain send", async t => {
  const ui = await preview({ configFile: false, preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => ui.close());
  const origin = "http://127.0.0.1:" + ui.httpServer.address().port;
  const token = randomUUID();
  const server = await startFixture({ origins: [origin], token, delay: 10 });
  t.after(() => server.close());
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  const click = name => page.locator(`::-p-aria([name="${name}"][role="button"])`).click();
  const draft = () => page.$eval("textarea", e => e.value);
  const type = text => page.locator("textarea").fill(text);
  let posts = 0;
  page.on("request", req => { if (req.method() === "POST") posts++; });
  async function reconnect() {
    await page.goto(origin);
    await click("Connect to TARS");
    await page.locator("dialog.connection input[type=url]").fill(server.url);
    await page.locator("dialog.connection input[type=password]").fill(token);
    await click("Connect");
    await page.waitForSelector('::-p-aria([name="Disconnect"][role="button"])');
  }
  async function editAndWait(edit) {
    const before = await page.evaluate(() => JSON.stringify(localStorage));
    await edit();
    await page.waitForFunction(old => JSON.stringify(localStorage) !== old, {}, before);
  }
  await reconnect();
  const firstResponse = page.waitForResponse(r => r.url().endsWith("/sessions") && r.request().method() === "POST");
  for (const text of ["first session", "second session"]) {
    await click("New session");
    await type(text);
    await page.keyboard.press("Enter");
    await page.waitForFunction(title => document.querySelector("h1").textContent === title, {}, text);
    await page.waitForSelector("article.assistant");
    await page.waitForSelector("button.stop", { hidden: true });
  }
  const { session } = await (await firstResponse).json();
  await click("first session");
  await editAndWait(() => type("first draft"));
  await click("New session");
  await page.select('[aria-label="Workspace"]', "sample");
  await editAndWait(() => type("new draft"));
  await reconnect();
  assert.equal(await draft(), "new draft");
  assert.equal(await page.$eval('[aria-label="Workspace"]', select => select.value), "sample");
  // Session labels are populated from history only after opening a conversation.
  await page.locator(".search").fill(session.sessionId);
  assert.equal(await page.$$eval("nav button", items => items.length), 1);
  await editAndWait(() => page.locator("nav button").click());
  await reconnect();
  await page.waitForSelector("article.assistant");
  assert.equal(await page.$eval("h1", el => el.textContent), "first session");
  assert.equal(await draft(), "first draft");

  await page.evaluate(() => {
    const request = window.fetch;
    window.fetch = async (...args) => {
      const result = await request(...args);
      if (result.status === 202) throw Error("Dropped acknowledgement");
      return result;
    };
  });
  await click("Send message");
  await page.waitForSelector("footer details");
  await reconnect();
  await page.waitForSelector("footer [role=alert]");
  assert.equal(await draft(), "");
  await type("edited after reconnect");
  assert.ok(await page.$eval('[aria-label="Send message"]', el => el.disabled));
  await click("I’ve checked");
  assert.equal(posts, 3);
  await click("Disconnect");
  assert.equal(await page.evaluate(() => Object.keys(localStorage).some(k => k.startsWith("endurance.drafts."))), false);
  await reconnect();
  assert.equal(await draft(), "");
  await click("New session");
  assert.equal(await draft(), "");
});
