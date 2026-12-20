import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { preview } from "vite";
import { startFixture } from "../scripts/tars-fixture.mjs";

test("a background child can request approval while collapsed without taking focus or losing drafts", async t => {
  const ui = await preview({
    configFile: false, root: fileURLToPath(new URL("../", import.meta.url)),
    preview: { host: "127.0.0.1", port: 0 },
  });
  t.after(() => ui.close());
  const origin = "http://127.0.0.1:" + ui.httpServer.address().port;
  const server = await startFixture({ origins: [origin], delay: 0 });
  t.after(() => server.close());
  const sessions = server.url + "/v1/sessions";
  const headers = { authorization: "Bearer demo" };

  async function submit(threadId, content) {
    const saved = await fetch(sessions + "/" + threadId + "/messages", { headers });
    const messages = saved.ok ? (await saved.json()).messages : [];
    messages.push({ role: "user", id: content, content });
    const response = await fetch(sessions, { method: "POST",
      headers: { ...headers, accept: "text/event-stream", "content-type": "application/json" },
      body: JSON.stringify({ threadId, runId: content, messages }),
    });
    assert.match(await response.text(), /RUN_FINISHED/);
  }
  await submit("child", "Review changes");
  await submit("worker", "Check build");
  await submit("root", "Main task");

  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));

  // The local fixture runs independent sessions. Supply synthetic parent links on reads only.
  await page.setRequestInterception(true);
  page.on("request", async request => {
    const url = request.url();
    if (request.method() !== "GET" || ![sessions, sessions + "/child", sessions + "/worker"].includes(url)) {
      return request.continue();
    }
    const data = await (await fetch(url, { headers })).json();
    for (const session of data.items ?? [data]) {
      if (session.sessionId === "child") session.parentSessionId = "worker";
      if (session.sessionId === "worker") session.parentSessionId = "root";
    }
    return request.respond({ contentType: "application/json", headers: { "Access-Control-Allow-Origin": origin },
      body: JSON.stringify(data) });
  });
  const button = name => '::-p-aria([name="' + name + '"][role="button"])';
  const click = name => page.locator(button(name)).click();
  await page.goto(origin);
  await click("Connect to TARS");
  await page.locator("dialog.connection input[type=url]").fill(server.url);
  await page.locator("dialog.connection input[type=password]").fill("demo");
  await click("Connect");
  await page.waitForSelector(button("Collapse agents for Main task"));
  await click("Collapse agents for Main task");
  const rows = () => page.$$eval("nav button span", els => els.map(el => el.textContent));
  assert.deepEqual(await rows(), ["Main task"]);
  await page.locator(".search").fill("child");
  assert.deepEqual(await rows(), ["Main task", "default · worker", "default · child"]);
  assert.equal(await page.$$eval('nav [data-match=false]', els => els.length), 2);
  await page.keyboard.press("Escape");
  assert.deepEqual(await rows(), ["Main task"]);
  await page.locator(".composer textarea").fill("Draft for parent");
  await submit("child", "request approval");
  await page.waitForSelector(button("default · child"));
  assert.deepEqual(await rows(), ["Main task", "default · child"]);
  assert.equal(await page.$eval("nav h2", el => el.textContent), "Needs attention");
  assert.equal(await page.$eval("nav [aria-current]", el => el.textContent), "Main task");
  assert.ok(await page.$(button("Expand agents for Main task")));
  assert.ok(await page.evaluate(() => document.activeElement.matches(".composer textarea")));
  await click("default · child");
  await click("Approve");
  await click("Submit decision");
  await page.waitForFunction(() => document.querySelector("main").textContent.includes("Approved. Fixture report created."));
  await page.waitForFunction(() => document.querySelector("nav h2").textContent === "Recent");
  assert.deepEqual(await rows(), ["Main task", "default · worker", "Review changes"]);
  await click("Main task");
  assert.equal(await page.$eval(".composer textarea", el => el.value), "Draft for parent");
  assert.deepEqual(errors, []);
});
