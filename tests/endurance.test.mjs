import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { preview } from "vite";

test("Endurance works offline and keeps messages in their own session", async t => {
  const server = await preview({
    configFile: false,
    root: fileURLToPath(new URL("../", import.meta.url)),
    preview: { host: "127.0.0.1", port: 0 },
  });
  t.after(() => server.close());
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const origin = "http://127.0.0.1:" + server.httpServer.address().port;
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("request", r => {
    if (new URL(r.url()).origin !== origin || ["xhr", "fetch"].includes(r.resourceType())) errors.push(r.url());
  });
  await page.goto(origin);
  await page.waitForSelector("summary");
  await page.click("summary");
  assert.equal(await page.$$eval("details[open] li", items => items.length), 2);

  const draft = () => page.$eval("textarea", el => el.value);
  const title = () => page.$eval("h1", el => el.textContent);
  await page.type("textarea", "First draft");
  await page.click("::-p-aria(Check the desktop build)");
  await page.type("textarea", "Still running");
  await page.keyboard.press("Enter");
  assert.equal(await draft(), "Still running");
  assert.ok(await page.$("button[type=submit]:disabled"));

  await page.click(".new");
  assert.equal(await draft(), "");
  const message = "<strong>Keep this literal</strong>";
  await page.type("textarea", message);
  await page.keyboard.press("Enter");
  assert.equal(await title(), message);
  assert.equal(await page.$("main strong"), null);
  assert.equal(await draft(), "");
  await page.click("::-p-aria(Retry interrupted uploads)");
  assert.equal(await title(), "Retry interrupted uploads");
  assert.equal(await draft(), "First draft");
  await page.click("button[type=submit]");
  assert.equal(await page.$eval("article:last-child p", el => el.textContent), "First draft");

  for (const [width, height] of [[640, 480], [1180, 780]]) {
    await page.setViewport({ width, height });
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth &&
      document.querySelector("textarea").getBoundingClientRect().bottom <= innerHeight));
  }
  await page.reload();
  await page.waitForSelector("textarea");
  assert.equal(await draft(), "");
  assert.equal(await page.$$eval("nav button", items => items.length), 3);
  await page.click('[aria-label="Settings"]');
  await page.select('dialog[open] select', 'dark');
  await page.select('dialog[open] label:nth-of-type(2) select', 'modified');
  await page.click('dialog[open] button');
  await page.reload();
  await page.waitForSelector('textarea');
  assert.equal(await page.$eval("html", el => el.dataset.theme), "dark");
  await page.type("textarea", "two lines");
  await page.keyboard.press("Enter");
  assert.equal(await draft(), "two lines\n");
  await page.keyboard.down("Control");
  await page.keyboard.press("Enter");
  await page.keyboard.up("Control");
  assert.equal(await draft(), "");
  assert.deepEqual(errors, []);
});
