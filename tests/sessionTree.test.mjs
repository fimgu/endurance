import assert from "node:assert/strict";
import test from "node:test";
import { sessionTree } from "../src/sessionTree.ts";

const row = (id, parentId, status = "idle") => ({ id, parentId, status, title: id, profile: "sample" });

test("a conversation appears once under its most urgent activity, including collapsed decisions", () => {
  const rows = [
    row("worker", "parent", "queued"), row("review", "worker", "awaiting_interrupt"),
    row("parent"), row("recent"), row("other", "parent"), row("job", null, "starting"),
  ];
  const collapsed = new Set(["parent"]);
  assert.deepEqual(sessionTree(rows, "", new Set()).sections,
    [["parent", "worker", "review", "other"], ["job"], ["recent"]]);
  assert.deepEqual(sessionTree(rows, "", collapsed).sections,
    [["parent", "review"], ["job"], ["recent"]]);
  rows[1].status = "idle";
  rows[4].pending = true;
  assert.deepEqual(sessionTree(rows, "", collapsed).sections,
    [["parent", "other"], ["job"], ["recent"]]);
  rows[4].pending = false;
  assert.deepEqual(sessionTree(rows, "", collapsed).sections,
    [[], ["parent", "job"], ["recent"]]);
});

test("search reveals the path to matches by title, profile and id without changing collapse state", () => {
  const rows = [row("parent"), row("worker", "parent"), row("sibling", "parent", "running"),
    { ...row("child", "worker"), title: "Test installer", profile: "Desktop" }];
  const collapsed = new Set(["parent", "worker"]);
  for (const filter of [" CHILD ", "install", "desktop"]) {
    const { sections, branches } = sessionTree(rows, filter, collapsed);
    assert.deepEqual(sections, [[], [], ["parent", "worker", "child"]]);
    assert.equal(branches.get("parent").matches, false);
    assert.equal(branches.get("child").depth, 2);
  }
  assert.deepEqual(sessionTree(rows, "", collapsed).sections.flat(), ["parent"]);
});

test("missing parents, self-links, cycles and duplicate ids never strand sessions", () => {
  const rows = [row("orphan", "unknown"), row("self", "self"), row("leaf", "b", "running"),
    row("a", "b"), row("b", "a"), row("self", "self")];
  const tree = sessionTree(rows, "", new Set());
  assert.deepEqual(tree.sections, [[], ["a", "b", "leaf"], ["orphan", "self"]]);
  assert.equal(tree.branches.get("leaf").depth, 2);
});
