import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { preview } from "vite";
import { startFixture } from "../scripts/tars-fixture.mjs";

const button = name => `::-p-aria([name="${name}"][role="button"])`;
const click = (page, name) => page.locator(button(name)).click();

async function setup(t, generate) {
  const ui = await preview({
    configFile: false, root: fileURLToPath(new URL("../", import.meta.url)),
    preview: { host: "127.0.0.1", port: 0 },
  });
  t.after(() => ui.close());
  const origin = "http://127.0.0.1:" + ui.httpServer.address().port;
  const token = randomUUID();
  const server = await startFixture({ origins: [origin], token, delay: 75, generate });
  t.after(() => server.close());
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
  });
  const errors = [];
  t.after(async () => {
    await browser.close();
    assert.deepEqual(errors, []);
  });
  async function connect(rejectFirst = false) {
    // Every viewer starts with separate cookies and local storage.
    const context = await browser.createBrowserContext({ downloadBehavior: { policy: "deny" } });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    await page.setViewport({ width: 1180, height: 780 });
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", req => {
      if (req.url().includes(token) || req.postData()?.includes(token)) errors.push("Token outside headers");
    });
    await page.goto(origin);
    await click(page, "Connect to TARS");
    await page.locator("dialog.connection input[type=url]").fill(server.url);
    const password = page.locator("dialog.connection input[type=password]");
    if (rejectFirst) {
      await password.fill("wrong");
      await click(page, "Connect");
      await page.waitForSelector("dialog.connection [role=alert]");
      assert.match(await page.$eval("dialog.connection [role=alert]", e => e.textContent), /invalid fixture token/i);
    }
    await password.fill(token);
    await click(page, "Connect");
    await page.waitForSelector(button("Disconnect"));
    assert.ok(!await page.evaluate(secret => JSON.stringify([localStorage, sessionStorage]).includes(secret), token));
    return page;
  }
  return connect;
}

async function send(page, text) {
  await page.locator('textarea[aria-label="Message"]').fill(text);
  await page.keyboard.press("Enter");
}

async function reply(page, text, timeout = 10000) {
  await page.waitForFunction(target => [...document.querySelectorAll("article.assistant")]
    .some(el => el.textContent.includes(target)), { timeout }, text);
  await page.waitForSelector(button("Stop"), { hidden: true, timeout });
}

test("connected sessions stream, resume and cancel across independent clients", async t => {
  const connect = await setup(t);
  const first = await connect(true);
  await first.click(".new");
  assert.equal(await first.$eval('[aria-label="Profile"]', select => select.value), "default");
  await first.select('[aria-label="Workspace"]', "sample");
  const [submitted] = await Promise.all([
    first.waitForResponse(r => r.url().endsWith("/sessions") && r.request().method() === "POST"),
    send(first, "hello"),
  ]);
  assert.equal(submitted.status(), 202);
  const { session } = await submitted.json();
  assert.equal(session.profile, "default");
  assert.equal(session.workspace.workspaceId, "sample");
  await reply(first, "Fixture reply: hello");
  assert.match(await first.$eval("article.tool", node => node.textContent), /read_file/);
  await click(first, "Details");
  await first.waitForSelector("dialog.inspector[open]");
  const [download] = await Promise.all([
    first.waitForResponse(r => r.url().includes("/artifacts/report-") && r.request().method() === "GET"),
    click(first, "Download report.txt"),
  ]);
  assert.equal(download.status(), 200);
  assert.match(await download.text(), /Fixture reply: hello/);
  await click(first, "Close inspector");
  await send(first, "continue");
  await reply(first, "Fixture reply: continue");
  assert.equal(await first.$$eval("article.user", rows => rows.length), 2);

  const second = await connect();
  await second.locator("nav button").click();
  await reply(second, "Fixture reply: continue");
  await send(second, "request approval");
  await second.waitForSelector(".decisions");
  await first.bringToFront();
  await click(first, "Approve");
  await click(first, "Submit decision");
  await reply(first, "Approved. Fixture report created.");
  await second.bringToFront();
  await second.waitForSelector(".decisions", { hidden: true });
  await reply(second, "Approved. Fixture report created.");
  await send(second, "slow");
  await click(second, "Stop");
  await second.waitForFunction(() => document.body.innerText.includes("Run cancelled."));
  second.once("dialog", dialog => dialog.accept());
  const [closed] = await Promise.all([
    second.waitForResponse(r => r.url().endsWith("/close") && r.request().method() === "POST"),
    click(second, "Close session"),
  ]);
  assert.equal((await closed.json()).status, "closed");
  await click(second, "Disconnect");
  await second.waitForSelector(button("Connect to TARS"));
  assert.doesNotMatch(await second.$eval("body", b => b.innerText), /Fixture reply/);
});

test("on-device model streams an answer without fixture messages or tools", {
  skip: process.env.ENDURANCE_MODEL_TEST !== "1",
}, async t => {
  const { generate } = await import("../scripts/model-preview.mjs");
  const connect = await setup(t, generate);
  const page = await connect();
  await page.click(".new");
  await send(page, "What is the capital of Sweden? Answer in one word.");
  await reply(page, "Stockholm", 90000);
  assert.equal(await page.$("article.tool"), null);
  assert.doesNotMatch(await page.$eval("article.assistant", el => el.textContent), /Fixture reply/);
});
