import { createEffect, createSignal, on, onCleanup } from "solid-js";
import type { Accessor } from "solid-js";
import type { ResumeEntry, RunAgentRequest, Session } from "../../contracts/tars";
import { createNotifications } from "../notifications.ts";
import { ApiError, createClient, type Client } from "./client.ts";
import { transcript, type Line } from "./transcript.ts";

export async function connect(address: string, token: string, signal: AbortSignal) {
  const client = createClient(address, token);
  const info = await client.discover(signal);
  const first = await snapshot(client, info.capabilities.interrupts, signal);
  return { client, ...info, first };
}

export type Connection = Awaited<ReturnType<typeof connect>>;

async function snapshot(client: Client, interrupts: boolean, signal: AbortSignal) {
  const [sessions, pending] = await Promise.all([
    client.sessions(signal), interrupts ? client.interrupts(signal) : undefined,
  ]);
  if (!Array.isArray(sessions.items) || sessions.items.some(s => typeof s?.sessionId !== "string" ||
      typeof s.profile !== "string" || typeof s.status !== "string")) throw Error("Invalid session list.");
  return {
    items: sessions.items, pending: pending?.items ?? [],
    sessionSeq: sessions.fleetSeq,
    cursor: Math.min(sessions.fleetSeq, pending?.fleetSeq ?? Infinity),
  };
}

export const errorText = (error: unknown) => error instanceof Error ? error.message : "TARS request failed.";
export const working = (status: string) => ["queued", "starting", "running"].includes(status);

// A subscription owns its cursor and its accumulated state. Only replace both together.
function follow(signal: AbortSignal, listen: (reset: boolean, ready: () => void) => Promise<void>, report: (text: string) => void) {
  let timer: ReturnType<typeof setTimeout>;
  let attempts = 0;
  let reset = false;
  async function start() {
    try {
      await listen(reset, () => {
        if (signal.aborted) return;
        reset = false;
        report("");
      });
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
        report(errorText(error));
        return;
      }
      report("Reconnecting… " + errorText(error));
      reset ||= error instanceof ApiError && error.code === "CURSOR_EXPIRED";
      timer = setTimeout(start, Math.min(8000, 500 * 2 ** attempts++));
    }
  }
  signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
  void start();
}

export function createLive(connection: Connection, selected: Accessor<string | undefined>) {
  const { client, first, capabilities, protocolVersion } = connection;
  const lifetime = new AbortController();
  const { signal } = lifetime;
  onCleanup(() => lifetime.abort());
  const notifications = createNotifications(first, selected, signal);
  const [sessions, setSessions] = createSignal(first.items);
  const [pending, setPending] = createSignal(first.pending);
  const [titles, setTitles] = createSignal(new Map<string, string>());
  const [messages, setMessages] = createSignal<Line[]>([]);
  const [fleetError, setFleetError] = createSignal("");
  const [streamError, setStreamError] = createSignal("");
  const [runNotice, setNotice] = createSignal("");
  const [loading, setLoading] = createSignal(false);
  const [refresh, setRefresh] = createSignal(0);
  const [reload, setReload] = createSignal(0);
  const [cancellations, setCancellations] = createSignal(new Map<string, string>());
  const current = () => sessions().find(s => s.sessionId === selected());

  const stopping = () => cancellations().get(selected() ?? "");
  function clearStopping(id: string, runId: string) {
    if (cancellations().get(id) !== runId) return;
    setCancellations(old => { const next = new Map(old); next.delete(id); return next; });
  }

  function update(session: Session) {
    const stoppingRun = cancellations().get(session.sessionId);
    if (stoppingRun && (!working(session.status) || session.activeRunId !== stoppingRun)) {
      clearStopping(session.sessionId, stoppingRun);
    }
    setSessions(items => items.some(s => s.sessionId === session.sessionId)
      ? items.map(s => s.sessionId === session.sessionId ? session : s) : [session, ...items]);
  }

  // Fleet cursors advance independently of these reads. Retry a failed read until
  // a newer update for the same resource or a full snapshot supersedes it.
  const reads = new Map<string, AbortController>();
  const [failures, setFailures] = createSignal(new Set<string>());
  const inbox = "/interrupts";
  const notice = () => runNotice() || (failures().has(selected() ?? "") ? "Could not refresh this session." :
    failures().has(inbox) ? "Could not refresh pending decisions." : "");

  function invalidate(key: string) {
    reads.get(key)?.abort();
    reads.delete(key);
    if (failures().has(key)) setFailures(old => { const next = new Set(old); next.delete(key); return next; });
  }
  onCleanup(() => { for (const controller of reads.values()) controller.abort(); });

  function background<T>(key: string, read: (signal: AbortSignal) => Promise<T>, apply: (data: T) => void) {
    if (signal.aborted) return;
    invalidate(key);
    const controller = new AbortController();
    reads.set(key, controller);
    const local = controller.signal;
    follow(local, async () => {
      const result = await read(local);
      if (local.aborted) return;
      invalidate(key);
      apply(result);
    }, () => setFailures(old => new Set(old).add(key)));
  }

  function decisions() {
    if (capabilities.interrupts) background(inbox, client.interrupts, result => {
      notifications?.decisions(result.items);
      setPending(result.items);
    });
  }

  function reconcile(id: string) {
    background(id, local => client.session(id, local), update);
  }

  let fleetSeq = first.cursor;
  follow(signal, async (reset, ready) => {
    if (reset) {
      const fresh = await snapshot(client, capabilities.interrupts, signal);
      if (signal.aborted) return;
      for (const key of reads.keys()) invalidate(key);
      for (const [id, runId] of cancellations()) {
        if (!fresh.items.some(s => s.sessionId === id && s.activeRunId === runId)) clearStopping(id, runId);
      }
      notifications?.reset(fresh);
      setSessions(fresh.items);
      setPending(fresh.pending);
      fleetSeq = fresh.cursor;
    }
    await client.fleet(fleetSeq, signal, (event, seq) => {
      notifications?.event(event);
      const id = event.sessionId;
      if (event.type === "session.updated") {
        const previous = sessions().find(s => s.sessionId === id);
        invalidate(id);
        const active = working(event.status);
        if (previous) update({ ...previous, status: event.status,
          activeRunId: active ? event.activeRunId ?? previous.activeRunId : null,
          pendingInterruptCount: event.pendingInterruptCount ?? previous.pendingInterruptCount });
        if (!previous || (active && !event.activeRunId)) reconcile(id);
      }
      if (event.type === "interrupt.created" || event.type === "interrupt.resolved") decisions();
      if (id === selected()) setRefresh(n => n + 1);
      fleetSeq = seq;
    }, ready);
  }, setFleetError);

  createEffect(on([selected, reload], ([id]) => {
    setMessages([]);
    setNotice("");
    setStreamError("");
    setLoading(!!id);
    if (!id) return;
    const controller = new AbortController();
    const local = controller.signal;
    onCleanup(() => controller.abort());
    let seq = 0;
    let chat: ReturnType<typeof transcript> | undefined;
    function render() {
      const lines = chat!.read();
      setMessages(lines);
      const title = lines.find(line => line.role === "user")?.content.slice(0, 64);
      if (title && titles().get(id!) !== title) setTitles(old => new Map(old).set(id!, title));
    }
    follow(local, async (reset, ready) => {
      if (!chat || reset) {
        const saved = await client.messages(id, local);
        if (local.aborted) return;
        chat = transcript(saved.messages);
        seq = saved.seq;
        render();
        setLoading(false);
        if (saved.latestRunId && !working(current()?.status ?? "")) {
          // Run metadata is optional. Do not delay live events or overwrite a newer notice.
          const original = chat;
          void client.run(id, saved.latestRunId, local).then(run => {
            if (local.aborted || original !== chat || seq !== saved.seq) return;
            if (run.error?.message) setNotice(run.error.message);
            else if (run.status === "cancelled") setNotice("Run cancelled.");
          }).catch(() => {});
        }
      }
      await client.events(id, seq, local, (event, cursor) => {
        if (local.aborted) return;
        chat!.apply(event);
        render();
        if (event.type === "RUN_STARTED") setNotice("");
        if (event.type === "RUN_FINISHED" || event.type === "RUN_ERROR") {
          setNotice(event.type === "RUN_ERROR" ? event.message :
            event.outcome?.type === "cancelled" ? "Run cancelled." : "");
          if (event.type === "RUN_FINISHED") clearStopping(id, event.runId);
          reconcile(id);
          if (event.type === "RUN_FINISHED" && event.outcome?.type === "interrupt") decisions();
          setRefresh(n => n + 1);
        }
        seq = cursor;
      }, ready);
    }, setStreamError);
  }));

  async function prepare(id: string | undefined, text: string, profile: string, workspaceId: string, resume?: ResumeEntry[]) {
    const saved = id ? (await client.messages(id, signal)).messages : [];
    const turn: RunAgentRequest = {
      threadId: id ?? crypto.randomUUID(), runId: crypto.randomUUID(), protocolVersion,
      messages: resume ? saved : [...saved, { id: crypto.randomUUID(), role: "user", content: text }],
      ...(resume && { resume }),
      ...(!id && { forwardedProps: { session: {
        ...(profile && { profile }), ...(workspaceId && { workspace: { workspaceId } }),
      } } }),
    };
    return turn;
  }

  async function submit(turn: RunAgentRequest) {
    const result = await client.submit(turn, signal);
    if (!sessions().some(s => s.sessionId === turn.threadId)) update(result.session);
    reconcile(turn.threadId);
    if (turn.resume) decisions();
    return turn.threadId;
  }

  async function stop() {
    const item = current();
    if (!item?.activeRunId) return;
    const runId = item.activeRunId;
    if (stopping() === runId) return;
    setCancellations(old => new Map(old).set(item.sessionId, runId));
    try {
      await client.cancel(item.sessionId, runId, signal);
    } catch (error) {
      if (cancellations().get(item.sessionId) !== runId) return;
      clearStopping(item.sessionId, runId);
      reconcile(item.sessionId);
      if (item.sessionId === selected()) setNotice(errorText(error));
    }
  }

  async function close() {
    const id = selected();
    if (!id) return;
    const closed = await client.close(id, signal);
    invalidate(id);
    update(closed);
    decisions();
  }

  return {
    sessions, messages, current, pending, titles, notice, refresh, loading, stopping, prepare, submit, stop, close,
    problem: () => fleetError() || streamError(),
    retry: () => { setReload(n => n + 1); decisions(); },
  };
}
