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
  await click(second, "Close session");
  await click(second, "Keep open");
  await click(second, "Close session");
  const [closed] = await Promise.all([
    second.waitForResponse(r => r.url().endsWith("/close") && r.request().method() === "POST"),
    click(second, "Close permanently"),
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

test("retry after a lost acknowledgement sends the identical request and creates one turn", async t => {
  const connect = await setup(t);
  const page = await connect();
  // Drop the acknowledgement only after the actual fixture accepted the run.
  const network = await page.createCDPSession();
  await network.send("Fetch.enable", { patterns: [{ urlPattern: "*/v1/sessions", requestStage: "Response" }] });
  const attempts = [];
  network.on("Fetch.requestPaused", ({ requestId, request, responseStatusCode }) => {
    if (request.method === "POST") {
      attempts.push({ status: responseStatusCode, body: request.postData,
        key: new Headers(request.headers).get("idempotency-key") });
      if (attempts.length === 1) return network.send("Fetch.failRequest", { requestId, errorReason: "ConnectionClosed" });
    }
    return network.send("Fetch.continueRequest", { requestId });
  });
  await send(page, "send once");
  await page.waitForSelector(button("Retry request"));
  assert.equal(attempts[0].status, 202);
  assert.equal(attempts[0].key, JSON.parse(attempts[0].body).runId);
  assert.equal(await page.$eval("textarea", el => el.value), "send once");
  await page.locator("nav button").click();
  await reply(page, "Fixture reply: send once");
  assert.equal(await page.$(button("Retry request")), null);
  await page.locator("textarea").fill("another draft");
  assert.equal(await page.$eval('[aria-label="Send message"]', button => button.disabled), false);
  await page.click(".new");
  await page.waitForSelector("footer [role=alert]");
  await click(page, "Retry request");
  await reply(page, "Fixture reply: send once");
  assert.deepEqual(attempts, [attempts[0], attempts[0]]);
  assert.equal(await page.$$eval("nav button", rows => rows.length), 1);
  assert.equal(await page.$$eval("article.user", rows => rows.length), 1);
  assert.equal(await page.$$eval("article.assistant", rows => rows.length), 1);
  assert.equal(await page.$eval("textarea", el => el.value), "another draft");
  await page.click(".new");
  assert.equal(await page.$eval("textarea", el => el.value), "");
});

for (const expired of [false, true]) {
  test(expired ? "expired cursor reloads a canonical snapshot" : "truncated stream resumes after its last complete event", async t => {
    const attached = Promise.withResolvers();
    const connect = await setup(t, async function* () {
      yield "first";
      await attached.promise;
      yield " second";
    });
    const page = await connect();
    const cursors = [];
    let snapshots = 0;
    let lastComplete;
    await page.setRequestInterception(true);
    page.on("request", async request => {
      const url = new URL(request.url());
      if (request.method() === "GET" && url.pathname.endsWith("/messages")) snapshots++;
      if (request.method() !== "GET" || !/^\/v1\/sessions\/[^/]+\/events$/.test(url.pathname)) return request.continue();
      cursors.push(Number(url.searchParams.get("afterSeq")));
      const headers = { "Access-Control-Allow-Origin": new URL(page.url()).origin };
      if (cursors.length === 1) {
        const response = await fetch(url, {
          headers: { authorization: request.headers().authorization }, signal: AbortSignal.timeout(10000),
        });
        attached.resolve();
        // Cut the stream inside the second delta, after its id but before its data is complete.
        let frames = "";
        for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
          frames += chunk;
          if (frames.includes(" second")) break;
        }
        const body = frames.slice(0, frames.indexOf(" second"));
        lastComplete = Number([...body.matchAll(/^id: (\d+)/gm)].at(-2)[1]);
        return request.respond({ contentType: "text/event-stream", headers, body });
      }
      if (expired && cursors.length === 2) {
        return request.respond({ status: 410, headers, contentType: "application/json",
          body: JSON.stringify({ error: { code: "CURSOR_EXPIRED", message: "Events pruned." } }) });
      }
      return request.continue();
    });

    await send(page, "stream test");
    await reply(page, "first second");
    await page.waitForSelector("footer [role=alert]", { hidden: true });
    assert.equal(cursors[0], 0);
    assert.ok(lastComplete > 0);
    assert.equal(cursors[1], lastComplete);
    assert.equal(snapshots, expired ? 2 : 1);
    if (expired) assert.ok(cursors[2] > lastComplete);
    assert.deepEqual(await page.$$eval("article.assistant .reply", rows => rows.map(el => el.textContent.trim())), ["first second"]);
  });
}

test("late failures, transcripts and drafts stay with their own session", async t => {
  const finish = Promise.withResolvers();
  const connect = await setup(t, async function* (messages) {
    if (messages.at(-1).content === "first session") {
      yield "partial answer";
      await finish.promise;
      throw Error("synthetic background failure");
    }
    yield "second answer";
  });
  const page = await connect();
  await send(page, "first session");
  await page.waitForSelector("article.assistant .reply p");
  await page.locator("textarea").fill("first draft");
  await page.click(".new");
  await send(page, "second session");
  await reply(page, "second answer");
  await page.locator("textarea").fill("second draft");
  assert.match(await page.$eval("nav", el => el.textContent), /Working/);
  finish.resolve();
  await page.waitForFunction(() => ![...document.querySelectorAll("nav h2")].some(h => h.textContent === "Working"));
  assert.doesNotMatch(await page.$eval("main", el => el.innerText), /partial answer|could not finish/);
  await click(page, "first session");
  await page.waitForFunction(() => document.querySelector("footer").innerText.includes("could not finish"));
  assert.match(await page.$eval("article.assistant", el => el.textContent), /partial answer/);
  assert.equal(await page.$eval("textarea", el => el.value), "first draft");
  await click(page, "second session");
  await reply(page, "second answer");
  assert.equal(await page.$eval("textarea", el => el.value), "second draft");
  assert.doesNotMatch(await page.$eval("main", el => el.innerText), /partial answer|could not finish/);
});

test("inspect a multi-file patch on demand and keep downloads available", async t => {
  const connect = await setup(t);
  const page = await connect();
  await send(page, "review");
  await reply(page, "Fixture reply: review");
  const patch = [
    "--- a/start", "+++ b/start", "@@ -1 +1 @@", "-old", "+<img src=x>",
    "--- /dev/null", "+++ b/next", "@@ -0,0 +1 @@", "+hello",
  ].join("\n");
  const downloads = [];
  await page.setRequestInterception(true);
  page.on("request", request => {
    const url = new URL(request.url());
    if (request.method() !== "GET" || !url.pathname.includes("/artifacts")) return request.continue();
    const headers = { "Access-Control-Allow-Origin": new URL(page.url()).origin };
    if (url.pathname.endsWith("/artifacts")) {
      const sessionId = url.pathname.split("/")[3];
      const items = ["work.diff", "broken.patch", "big.patch", "notes.txt"].map(name => ({
        sessionId, artifactId: name, name, mimeType: "text/plain", sizeBytes: name === "big.patch" ? 1e7 : patch.length,
        createdAt: new Date().toISOString(), downloadUrl: url.pathname + "/" + name,
      }));
      return request.respond({ contentType: "application/json", headers, body: JSON.stringify({ items }) });
    }
    downloads.push(url.pathname.split("/").at(-1));
    return request.respond({ contentType: "text/plain", headers, body: downloads.at(-1) === "work.diff" ? patch : "invalid" });
  });
  await click(page, "Details");
  await page.waitForSelector(button("Download notes.txt"));
  assert.equal(await page.$(button("View changes in notes.txt")), null);
  assert.deepEqual(downloads, []);
  await click(page, "View changes in work.diff");
  await page.waitForSelector(".diff .addition");
  assert.equal(await page.$(".diff img"), null);
  assert.equal(await page.$eval(".diff .addition code", node => node.textContent), "+<img src=x>");
  const selector = 'select[aria-label="Changed file"]';
  const options = await page.$$eval(selector + " option", nodes => nodes.map(node => node.value));
  assert.deepEqual(options, ["start (+1 −1)", "next (new) (+1 −0)"]);
  await page.select(selector, options[1]);
  assert.equal(await page.$eval(".diff .addition code", node => node.textContent), "+hello");
  await click(page, "View changes in broken.patch");
  await page.waitForSelector(".inspector [role=alert]");
  assert.equal(await page.$(".diff"), null);
  assert.match(await page.$eval(".inspector [role=alert]", node => node.textContent), /incomplete/);
  await click(page, "View changes in big.patch");
  await page.waitForFunction(() => document.querySelector(".inspector [role=alert]")?.textContent.includes("too large"));
  assert.deepEqual(downloads, ["work.diff", "broken.patch"]);
  assert.ok(await page.$(button("Download big.patch")));
});
