import type { RunAgentRequest } from "../contracts/tars";

type Id = string | undefined;
export type Attempt = { source?: string; text: string; turn: RunAgentRequest };
export type Delivery = { threadId: string; runId: string };

// null is the new-session composer. Never serialize the request, its history or answers.
type Snapshot = {
  selected: string | null;
  profile: string;
  workspace: string;
  drafts: [string | null, string][];
  checks: [string | null, Delivery][];
};

export function snapshot(selected: Id, profile: string, workspace: string, drafts: Map<Id, string>,
  attempts: Map<Id, Attempt>, checks: Map<Id, Delivery>): Snapshot {
  const saved: Snapshot = { selected: selected ?? null, profile, workspace, drafts: [], checks: [] };
  for (const [id, text] of drafts) {
    const attempt = attempts.get(id);
    if (text && (!attempt || attempt.turn.resume || attempt.text !== text.trim())) saved.drafts.push([id ?? null, text]);
  }
  for (const [id, { turn }] of attempts) {
    saved.checks.push([id ?? null, { threadId: turn.threadId, runId: turn.runId }]);
  }
  for (const [id, item] of checks) saved.checks.push([id ?? null, item]);
  return saved;
}

function restore(data: Snapshot, sessions: Set<string>) {
  const available = (id: string | null) => id === null || sessions.has(id);
  const drafts = new Map<Id, string>();
  const checks = new Map<Id, Delivery>();
  for (const [id, text] of data.drafts) if (available(id)) drafts.set(id ?? undefined, text);
  for (const [id, check] of data.checks) if (available(id)) checks.set(id ?? undefined, check);
  return { selected: available(data.selected) ? data.selected : undefined,
    profile: data.profile, workspace: data.workspace, drafts, checks };
}

const encoder = new TextEncoder();
function encode(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

// TARS v1 has no stable account identifier. Bind both the storage slot and
// encryption key to the verified endpoint and bearer credential, separately.
export async function openDrafts(base: string, token: string, sessions: Set<string>) {
  try {
    const secret = await crypto.subtle.importKey("raw", encoder.encode(token), "HKDF", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({
      name: "HKDF", hash: "SHA-256", salt: encoder.encode(base), info: encoder.encode("endurance.drafts.v1"),
    }, secret, 512);
    const slot = "endurance.drafts." + encode(new Uint8Array(bits, 0, 32));
    const key = await crypto.subtle.importKey("raw", bits.slice(32), "AES-GCM", false, ["encrypt", "decrypt"]);
    let saved;
    let record = localStorage.getItem(slot);
    if (record) {
      try {
        const bytes = Uint8Array.from(atob(record), c => c.charCodeAt(0));
        const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, key, bytes.slice(12));
        saved = restore(JSON.parse(new TextDecoder().decode(plain)), sessions);
      } catch {
        if (localStorage.getItem(slot) === record) localStorage.removeItem(slot);
        record = null;
      }
    }

    let cleared = false;
    let writing = Promise.resolve(true);
    function clear() {
      cleared = true;
      try { localStorage.removeItem(slot); } catch { /* Storage may be disabled. */ }
    }
    function save(data: Snapshot) {
      // Order writes, including the checkpoint before POST. Disconnect wins over queued writes.
      writing = writing.then(async () => {
        if (cleared) return false;
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(JSON.stringify(data)));
        // Another window may have disconnected or saved newer drafts.
        if (cleared || localStorage.getItem(slot) !== record) return false;
        record = encode(iv) + encode(new Uint8Array(encrypted));
        localStorage.setItem(slot, record);
        return true;
      }).catch(() => {
        clear(); // A stale draft might otherwise appear unsent after a successful POST.
        return false;
      });
      return writing;
    }
    return { saved, save, clear };
  } catch {
    // No secure storage available. The composer remains usable in memory.
    return undefined;
  }
}

export type DraftStore = Awaited<ReturnType<typeof openDrafts>>;
