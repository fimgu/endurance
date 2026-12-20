import test from "node:test";
import assert from "node:assert/strict";
import { transcript } from "../src/tars/transcript.ts";

test("interleaved tools use their own IDs through prompts, results, errors and replay", () => {
  const view = transcript([{ role: "user", id: "shared", content: "Try it" }]);
  view.apply({ type: "TOOL_CALL_START", toolCallId: "shared", toolCallName: "lint" });
  view.apply({ type: "TOOL_CALL_ARGS", toolCallId: "shared", delta: "{" });
  view.apply({ type: "TOOL_CALL_CHUNK", toolCallId: "build", toolCallName: "build", delta: "{" });
  view.apply({ type: "TOOL_CALL_CHUNK", delta: "}" });
  view.apply({ type: "TOOL_CALL_ARGS", toolCallId: "shared", delta: "}" });
  view.apply({ type: "TOOL_CALL_END", toolCallId: "shared" });
  assert.equal(view.read()[1].tool.state, "Requested");
  view.apply({ type: "TOOL_CALL_RESULT", toolCallId: "build", content: [{ type: "text", text: "ok" }] });
  view.apply({ type: "RUN_ERROR", message: "terminated" });
  const [user, lint, build] = view.read();
  assert.equal(user.content, "Try it");
  assert.deepEqual(lint.tool, { name: "lint", args: "{}", state: "No result" });
  assert.equal(build.content, "ok");
  assert.equal(build.tool.state, "Result");
  assert.equal(build.tool.args, "{}");

  const messages = [
    { role: "assistant", id: "a", toolCalls: [{ id: "lint", function: { name: "lint", arguments: "{}" } }] },
    { role: "tool", id: "b", toolCallId: "lint", content: "file", error: "missing" },
    { role: "reasoning", id: "c", content: "hidden" },
  ];
  view.apply({ type: "MESSAGES_SNAPSHOT", messages });
  view.apply({ type: "RUN_STARTED", input: { messages } });
  assert.equal(view.read().length, 1);
  assert.equal(view.read()[0].tool.error, "missing");
});

test("compacted continuations retain the role of hidden messages", () => {
  const view = transcript([]);
  view.apply({ type: "TEXT_MESSAGE_CHUNK", role: "system", messageId: "hidden", delta: "one " });
  view.apply({ type: "TEXT_MESSAGE_CHUNK", delta: "two" });
  view.apply({ type: "TEXT_MESSAGE_CHUNK", messageId: "public", delta: "three" });
  assert.deepEqual(view.read().map(line => line.content), ["three"]);
});
