import type { SessionStatus } from "../contracts/tars";
import { working } from "./tars/live.ts";

export type SessionRow = {
  id: string;
  parentId?: string | null;
  title: string;
  profile: string;
  status: SessionStatus;
  pending?: boolean;
};

export const groups = ["Needs attention", "Working", "Recent"] as const;
type Branch = {
  row: SessionRow;
  parent?: Branch;
  children: Branch[];
  attention: boolean;
  priority: number;
  matches: boolean;
  included: boolean;
  depth: number;
  hidden: boolean;
};

export function sessionTree(rows: SessionRow[], filter: string, collapsed: Set<string>) {
  const query = filter.trim().toLowerCase();
  const branches = new Map<string, Branch>();
  for (const row of rows) {
    const attention = row.status === "awaiting_interrupt" || !!row.pending;
    const matches = !query || [row.title, row.profile, row.id].join(" ").toLowerCase().includes(query);
    branches.set(row.id, {
      row, attention, children: [], depth: 0, hidden: false,
      priority: attention ? 0 : working(row.status) ? 1 : 2,
      matches, included: matches,
    });
  }

  // Resolve parent chains once, cutting a loop at its closing edge. A missing parent
  // leaves a visible root until the next fleet update fills in the gap.
  const parentFirst = new Set<Branch>();
  for (const start of branches.values()) {
    if (parentFirst.has(start)) continue;
    const path = new Set<Branch>();
    let node: Branch | undefined = start;
    while (node && !parentFirst.has(node)) {
      path.add(node);
      const parent: Branch | undefined = node.row.parentId ? branches.get(node.row.parentId) : undefined;
      if (parent && !path.has(parent)) node.parent = parent;
      node = node.parent;
    }
    for (const branch of [...path].reverse()) parentFirst.add(branch);
  }

  // Preserve fleet order among siblings and promote the entire conversation.
  const roots: Branch[] = [];
  for (const branch of branches.values()) (branch.parent?.children ?? roots).push(branch);
  for (const branch of [...parentFirst].reverse()) {
    if (!branch.parent || !branch.included) continue;
    branch.parent.priority = Math.min(branch.parent.priority, branch.priority);
    branch.parent.included = true;
  }

  // Search reveals ancestor paths. Otherwise only decisions bypass collapsed branches.
  const sections: string[][] = groups.map(() => []);
  for (const root of roots) {
    const stack = [{ branch: root, hidden: false, depth: 0 }];
    while (stack.length) {
      const { branch, hidden, depth } = stack.pop()!;
      if (!branch.included) continue;
      const visible = !hidden || branch.attention;
      branch.depth = depth;
      branch.hidden = hidden;
      if (visible) sections[root.priority].push(branch.row.id);
      const hideChildren = hidden || (!query && collapsed.has(branch.row.id));
      for (let i = branch.children.length - 1; i >= 0; i--) {
        stack.push({ branch: branch.children[i], hidden: hideChildren, depth: visible ? depth + 1 : depth });
      }
    }
  }
  return { sections, branches };
}
