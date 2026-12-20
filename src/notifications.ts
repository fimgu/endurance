import { isTauri } from "@tauri-apps/api/core";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import type { FleetEvent, PendingInterrupt } from "../contracts/tars";
import { preference } from "./preference.ts";

export const supportsNotifications = () => isTauri() && "__ENDURANCE_NOTIFICATIONS__" in window;
const [mode, saveMode] = preference("notifications", ["off", "on"]);
export const notificationsEnabled = () => supportsNotifications() && mode() === "on";

export async function setNotifications(enabled: boolean) {
  if (enabled) {
    if (!supportsNotifications()) throw Error("Notifications are unavailable.");
    if (!await isPermissionGranted() && await requestPermission() !== "granted") {
      throw Error("Notification permission denied.");
    }
  }
  saveMode(enabled ? "on" : "off");
}

type Snapshot = { pending: PendingInterrupt[]; sessionSeq: number };
const requestKey = (p: PendingInterrupt) => JSON.stringify([p.sessionId, p.runId, p.interrupt.id]);
const outcomes = new Map([
  ["succeeded", "A task finished successfully."], ["failed", "A task failed."],
  ["timed_out", "A task timed out."], ["cancelled", "A task was cancelled."],
]);

// Keep event identities in memory for this connection only. Never copy server text to the lock screen.
export function createNotifications(first: Snapshot, selected: () => string | undefined, signal: AbortSignal) {
  if (!supportsNotifications()) return;
  let floor = first.sessionSeq;
  let pending = new Set(first.pending.map(requestKey));
  const finished = new Set<string>();
  const queue = new Map<string, { session: string; body: string; expires?: string }>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const reading = (session: string) => session === selected() && document.hasFocus();

  function clear() {
    clearTimeout(timer);
    timer = undefined;
    queue.clear();
  }
  signal.addEventListener("abort", clear, { once: true });

  async function deliver() {
    const current = timer;
    try {
      const allowed = await isPermissionGranted();
      if (!allowed || current !== timer || !notificationsEnabled() || signal.aborted) return;
      const batch = [...queue.values()].filter(item => !reading(item.session) &&
        (!item.expires || Date.parse(item.expires) > Date.now()));
      if (!batch.length) return;
      const body = batch.length === 1 ? batch[0].body : "Open Endurance to review task updates.";
      sendNotification({ title: "Endurance", body });
    } catch { /* Notification failures must not interrupt TARS. */ }
    finally { if (current === timer) clear(); }
  }

  function enqueue(key: string, session: string, body: string, expires?: string) {
    if (!notificationsEnabled() || signal.aborted || reading(session)) return;
    queue.set(key, { session, body, expires });
    timer ??= setTimeout(deliver, 1500);
  }

  return {
    reset(snapshot: Snapshot) {
      clear();
      pending = new Set(snapshot.pending.map(requestKey));
      floor = snapshot.sessionSeq;
    },
    decisions(items: PendingInterrupt[]) {
      const current = new Set(items.map(requestKey));
      for (const key of pending) if (!current.has(key)) queue.delete(key);
      for (const item of items) {
        const key = requestKey(item);
        if (pending.has(key)) continue;
        const body = item.interrupt.reason === "tool_approval" ? "A task needs approval." : "A task needs your input.";
        enqueue(key, item.sessionId, body, item.interrupt.expiresAt);
      }
      pending = current;
    },
    event(event: FleetEvent) {
      if (event.type !== "run.updated" || event.seq <= floor || typeof event.runId !== "string" || !event.runId) return;
      const body = outcomes.get(event.status);
      const key = JSON.stringify([event.sessionId, event.runId]);
      if (!body || finished.has(key)) return;
      // The stream cursor handles replay. Bound the extra cache for duplicate terminal updates.
      if (finished.size >= 512) finished.delete(finished.values().next().value!);
      finished.add(key);
      enqueue(key, event.sessionId, body);
    },
  };
}
