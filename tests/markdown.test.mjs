import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import puppeteer from "puppeteer-core";

test("assistant Markdown renders safely and copies original text and code", async t => {
  const cacheDir = await mkdtemp(join(tmpdir(), "endurance-transcript-"));
  const vite = await createServer({
    cacheDir,
    optimizeDeps: { include: ["lowlight", "marked", "solid-js/web"] },
    server: { host: "127.0.0.1", port: 0, strictPort: false, hmr: false },
    plugins: [{
      name: "transcript-test",
      resolveId(id) { if (id === "/transcript-harness.js") return id; },
      load(id) {
        if (id === "/transcript-harness.js") {
          return 'export { createSignal } from "solid-js"; export { Transcript } from "/src/Transcript.tsx"; export { render } from "solid-js/web";';
        }
      },
      configureServer(server) {
        server.middlewares.use("/transcript-test", (_, res) => {
          res.setHeader("Content-Type", "text/html");
          res.end('<div class="thread"></div>');
        });
      },
    }],
  });
  await vite.listen();
  t.after(async () => {
    await vite.close();
    await rm(cacheDir, { recursive: true, force: true });
  });
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const external = [];
  const base = vite.resolvedUrls.local[0];
  await page.setRequestInterception(true);
  page.on("request", r => {
    if (r.url().startsWith(base)) return r.continue();
    external.push(r.url());
    return r.abort();
  });
  await page.goto(base + "transcript-test");
  const code = 'const answer = "<i>hello</i>";';
  const content = [
    "**Result** with [safe](https://example.test/) and [bad](javascript:alert(1))",
    "![remote](https://example.test/private.png)",
    '<img src="https://example.test/tracker" onerror="alert(1)">',
    "```js\n" + code + "\n```",
  ].join("\n\n");
  await page.evaluate(async content => {
    const { createSignal, Transcript, render } = await import("/transcript-harness.js");
    Object.defineProperty(navigator, "clipboard", { value: { writeText: value => window.copied = value } });
    const [messages, setMessages] = createSignal([
      { role: "user", content: "**literal**" }, { role: "assistant", content },
      { role: "tool", id: "tool1", tool: { name: "inspect", state: "Result" }, content: "<b>literal</b>" },
    ]);
    window.updateTool = id => setMessages(items => [...items.slice(0, -1), { ...items.at(-1), id, content: "updated" }]);
    render(() => Transcript({ get messages() { return messages(); } }), document.querySelector(".thread"));
  }, content);
  await page.waitForSelector(".hljs-keyword");
  assert.equal(await page.$eval("strong", el => el.textContent), "Result");
  assert.equal(await page.$("img, .user strong, .tool b"), null);
  assert.deepEqual(await page.$$eval("a", links => links.map(a => a.href)), ["https://example.test/"]);
  assert.deepEqual(external, []);
  await page.click(".tool summary");
  await page.evaluate(() => window.updateTool("tool1"));
  assert.equal(await page.$eval(".tool details[open] pre", el => el.textContent), "updated");
  await page.evaluate(() => window.updateTool("tool2"));
  assert.equal(await page.$(".tool details[open]"), null);
  await page.click(".snippet button");
  assert.equal(await page.evaluate(() => window.copied), code);
  await page.click(".assistant > button");
  assert.equal(await page.evaluate(() => window.copied), content);
});
