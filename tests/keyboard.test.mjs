import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { preview } from "vite";

test("keyboard browsing preserves the draft and opens sessions only on activation", async t => {
  const ui = await preview({
    configFile: false, root: fileURLToPath(new URL("../", import.meta.url)),
    preview: { host: "127.0.0.1", port: 0 },
  });
  t.after(() => ui.close());
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const keyboard = page.keyboard;
  const shortcut = async key => {
    await keyboard.down("Control");
    await keyboard.press(key);
    await keyboard.up("Control");
  };
  const focused = selector => page.evaluate(s => document.activeElement.matches(s), selector);
  const title = () => page.$eval("header h1", el => el.textContent);
  const draft = () => page.$eval(".composer textarea", el => el.value);

  await page.setViewport({ width: 640, height: 480 });
  await page.goto("http://127.0.0.1:" + ui.httpServer.address().port);
  await page.waitForSelector(".composer textarea");
  const original = await title();
  await page.type(".composer textarea", "Keep / this");
  await keyboard.press("ArrowLeft");
  await keyboard.press("Escape");
  assert.ok(await focused("nav button[aria-current]:focus-visible"));
  await keyboard.press("End");
  assert.ok(await focused("nav button"));
  assert.equal(await title(), original);
  await keyboard.press("Home");
  await keyboard.press("ArrowUp");
  assert.ok(await focused(".search"));
  await keyboard.type("desktop build");
  await keyboard.press("ArrowDown");
  assert.ok(await focused("nav button:not([aria-expanded])"));
  assert.equal(await title(), original);
  await keyboard.press("Escape");
  assert.ok(await focused(".composer textarea"));
  assert.equal(await page.$eval(".search", el => el.value), "");
  await keyboard.type("!");
  assert.equal(await draft(), "Keep / thi!s");

  await shortcut("k");
  await keyboard.type("no result here");
  await keyboard.press("Enter");
  assert.ok(await focused(".search"));
  await shortcut("k");
  await keyboard.type("desktop build");
  await keyboard.press("Enter");
  assert.equal(await title(), "Check the desktop build");
  assert.ok(await focused(".composer textarea"));
  await shortcut("k");
  await keyboard.type(original);
  await keyboard.down("Enter");
  await keyboard.down("Enter");
  await keyboard.up("Enter");
  assert.equal(await title(), original);
  assert.equal(await draft(), "Keep / thi!s");

  await shortcut("/");
  await page.waitForSelector(".keyboard[open]");
  assert.ok(await page.evaluate(() => document.querySelector(".keyboard button").getBoundingClientRect().bottom <= innerHeight));
  await shortcut("k");
  assert.ok(await focused(".keyboard button"));
  await keyboard.press("Escape");
  await page.waitForSelector(".keyboard[open]", { hidden: true });
  assert.ok(await focused(".composer textarea"));
  await shortcut("n");
  assert.ok(await focused(".composer textarea"));
  assert.equal(await title(), "New session");
  assert.equal(await draft(), "");
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth &&
    document.querySelector(".composer").getBoundingClientRect().bottom <= innerHeight));
});
