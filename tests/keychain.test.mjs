import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import puppeteer from "puppeteer-core";
import { preview } from "vite";
import { startFixture } from "../scripts/tars-fixture.mjs";

test("Keychain is opt-in, scoped to a verified server and never fills the password field", async t => {
  const ui = await preview({ configFile: false, preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => ui.close());
  const origin = "http://127.0.0.1:" + ui.httpServer.address().port;
  const secret = randomUUID();
  const server = await startFixture({ origins: [origin], token: secret });
  t.after(() => server.close());
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const click = name => page.locator(`::-p-aria([name="${name}"][role="button"])`).click();
  const address = "dialog.connection input[type=url]";
  const password = "dialog.connection input[type=password]";
  const checkbox = "dialog.connection input[type=checkbox]";
  await page.goto(origin);
  await click("Connect to TARS");
  assert.equal(await page.$(checkbox), null);
  await click("Cancel");

  const records = new Map();
  await page.exposeFunction("mockInvoke", (command, { server, token }) => {
    if (command === "save_token") return void records.set(server, token);
    if (command === "load_token") return records.get(server) ?? null;
    if (command === "delete_token") return void records.delete(server);
    throw Error("Unexpected native command");
  });
  await page.evaluateOnNewDocument(() => {
    window.isTauri = true;
    window.__ENDURANCE_KEYCHAIN__ = true;
    window.__TAURI_INTERNALS__ = { invoke: window.mockInvoke };
  });
  await page.reload();
  await click("Connect to TARS");
  await page.locator(address).fill(server.url + "/");
  await page.locator(password).fill("wrong");
  assert.equal(await page.$eval(checkbox, input => input.checked), false);
  await page.click(checkbox);
  await click("Connect");
  await page.waitForSelector("dialog [role=alert]");
  assert.equal(records.size, 0);
  await page.locator(password).fill(secret);
  await click("Connect");
  await click("Disconnect");
  assert.equal(records.get(server.url + "/v1"), secret);
  assert.ok(!await page.evaluate(token => JSON.stringify([localStorage, sessionStorage]).includes(token), secret));

  await page.reload();
  await click("Connect to TARS");
  assert.equal(await page.$eval(address, input => input.value), server.url + "/v1");
  await page.locator(address).fill("https://other.invalid");
  await click("Use saved token");
  await page.waitForSelector("dialog [role=alert]");
  assert.match(await page.$eval("dialog [role=alert]", p => p.textContent), /No saved token/);
  await page.locator(address).fill(server.url);
  await page.evaluate(selector => { window.password = document.querySelector(selector); }, password);
  await click("Use saved token");
  await click("Disconnect");
  assert.equal(await page.evaluate(() => window.password.value), "");
  await click("Connect to TARS");
  await click("Forget token");
  await page.waitForSelector("dialog [role=status]");
  assert.equal(records.size, 0);
  assert.ok(!await page.evaluate(url => JSON.stringify(localStorage).includes(url), server.url));
});
