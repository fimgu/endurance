import type { Artifact } from "../contracts/tars";

export function isPatch(file: Artifact) {
  return /\.(patch|diff)$/i.test(file.name) || /^text\/(?:x-)?(?:patch|diff)(?:;|$)/i.test(file.mimeType);
}

interface Row {
  text: string;
  before?: number;
  after?: number;
}

export interface Change {
  path: string;
  added: number;
  removed: number;
  rows: Row[];
}

function filename(header: string) {
  return header.slice(4).split("\t", 1)[0];
}

// Only offer a file list when every section is a unified text diff. In
// particular, don't silently drop binary or mode-only sections of a Git patch.
export function parseDiff(text: string): Change[] {
  const lines = text.split(/\r?\n/, 5002);
  if (lines.at(-1) === "") lines.pop();
  if (lines.length > 5000) throw new RangeError();
  const invalid = new SyntaxError("Unsupported unified diff.");
  if (!lines.length || text.includes("\0")) throw invalid;
  const files: Change[] = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i].startsWith("diff --git ")) {
      i++;
      while (/^(index|(new file|deleted file|old|new) mode|similarity index|(rename|copy) (from|to)) /.test(lines[i])) i++;
    }
    if (!lines[i]?.startsWith("--- ") || !lines[i + 1]?.startsWith("+++ ")) throw invalid;
    let from = filename(lines[i++]);
    let to = filename(lines[i++]);
    if ((from.startsWith("a/") || from === "/dev/null") && (to.startsWith("b/") || to === "/dev/null")) {
      from = from.replace(/^a\//, "");
      to = to.replace(/^b\//, "");
    }
    if (!from || !to || (from === "/dev/null" && to === "/dev/null")) throw invalid;
    const path = from === "/dev/null" ? to + " (new)" : to === "/dev/null" ? from + " (deleted)" :
      from === to ? to : from + " → " + to;
    const change: Change = { path, added: 0, removed: 0, rows: [] };
    while (lines[i]?.startsWith("@@ ")) {
      const header = lines[i++];
      const match = /^@@ -(\d{1,9})(?:,(\d{1,9}))? \+(\d{1,9})(?:,(\d{1,9}))? @@/.exec(header);
      if (!match) throw invalid;
      change.rows.push({ text: header });
      let before = Number(match[1]), after = Number(match[3]);
      let left = Number(match[2] ?? 1), right = Number(match[4] ?? 1);
      if ((left && !before) || (right && !after) || (!left && !right)) throw invalid;
      // Counts disambiguate file headers from content like "--- title".
      while (left || right) {
        const line = lines[i++];
        const row: Row = { text: line };
        if (line?.startsWith("+")) change.added++;
        else if (line?.startsWith("-")) change.removed++;
        else if (!line?.startsWith(" ")) throw invalid;
        if (line[0] !== "+") { row.before = before++; left--; }
        if (line[0] !== "-") { row.after = after++; right--; }
        if (left < 0 || right < 0) throw invalid;
        change.rows.push(row);
        if (lines[i] === "\\ No newline at end of file") change.rows.push({ text: lines[i++] });
      }
    }
    if (!change.added && !change.removed) throw invalid;
    files.push(change);
  }
  return files;
}
