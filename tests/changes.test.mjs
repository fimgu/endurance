import test from "node:test";
import assert from "node:assert/strict";
import { isPatch, parseDiff } from "../src/diff.ts";
import { artifactText } from "../src/tars/inspection.ts";

test("patch previews require a diff filename or media type", () => {
  assert.ok(isPatch({ name: "work.PATCH", mimeType: "text/plain" }));
  assert.ok(isPatch({ name: "work", mimeType: "text/x-diff; charset=utf-8" }));
  assert.ok(!isPatch({ name: "work.diff.html", mimeType: "text/html" }));
});

test("unified diffs preserve context, markers, old and new line numbers across hunks", () => {
  const files = parseDiff([
    "diff --git a/old file b/new file",
    "similarity index 50%", "rename from old file", "rename to new file",
    "--- a/old file\t", "+++ b/new file\t",
    "@@ -7,2 +7,3 @@ function", " context", "--- heading", "+++ heading", "+one more",
    "@@ -12 +13 @@", "-old", "\\ No newline at end of file", "+new",
    "--- a/gone", "+++ /dev/null", "@@ -1 +0,0 @@", "-deleted",
    "--- /dev/null", "+++ b/added", "@@ -0,0 +1 @@", "+created", "",
  ].join("\r\n"));
  assert.deepEqual(files.map(f => [f.path, f.added, f.removed]), [
    ["old file → new file", 3, 2], ["gone (deleted)", 0, 1], ["added (new)", 1, 0],
  ]);
  assert.deepEqual(files[0].rows.slice(1, 5), [
    { before: 7, after: 7, text: " context" }, { before: 8, text: "--- heading" },
    { after: 8, text: "+++ heading" }, { after: 9, text: "+one more" },
  ]);
  assert.deepEqual(files[0].rows.at(-1), { after: 13, text: "+new" });
});

test("reject truncated, binary and excessive diffs without showing partial results", () => {
  const diff = "--- a/f\n+++ b/f\n@@ -1 +1 @@\n-a\n+b\n";
  for (const bad of ["", "not a patch", diff.replace("+b", "+\0"), diff.slice(0, -3), diff + "+extra",
    diff + "diff --git a/g b/g\nBinary files a/g and b/g differ\n"]) {
    assert.throws(() => parseDiff(bad));
  }
  assert.throws(() => parseDiff(diff.repeat(1100)), RangeError);
});

test("bound both direct and presigned previews even when sizes are misleading", async t => {
  const signal = new AbortController().signal;
  const file = { artifactId: "a", sessionId: "s", sizeBytes: 1 };
  let cancelled = 0;
  const body = () => new Response(new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(100)); },
    cancel() { cancelled++; },
  }));
  const client = { base: "https://tars.example/v1", download: body };
  await assert.rejects(artifactText(client, file, signal, 128), RangeError);
  client.download = () => Response.json({ artifactId: "a", presignedUrl: "https://storage.example/file" });
  t.mock.method(globalThis, "fetch", body);
  await assert.rejects(artifactText(client, file, signal, 128), RangeError);
  assert.equal(cancelled, 2);
  client.download = () => new Response(new Uint8Array([0xff]));
  await assert.rejects(artifactText(client, file, signal, 128), TypeError);
});
