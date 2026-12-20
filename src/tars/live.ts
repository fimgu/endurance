import { createEffect, createSignal, on, onCleanup } from "solid-js";
import type { Accessor } from "solid-js";
import type { ResumeEntry, Run, RunAgentRequest, Session } from "../../contracts/tars";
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
    cursor: Math.min(sessions.fleetSeq, pending?.fleetSeq ?? Infinity),
  };
}

export const errorText = (error: unknown) => error instanceof Error ? error.message : "TARS request failed.";
export const working = (status: string) => ["queued", "starting", "running"].includes(status);

// A subscription owns its cursor and its accumulated state. Only replace both together.
function follow(signal: AbortSignal, listen: (reset: boolean) => Promise<void>, report: (text: string) => void) {
  let timer: ReturnType<typeof setTimeout>;
  let attempts = 0;
  async function start(reset = false) {
    try {
      await listen(reset);
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
        report(errorText(error));
        return;
      }
      report("Reconnecting… " + errorText(error));
      const expired = error instanceof ApiError && error.code === "CURSOR_EXPIRED";
      timer = setTimeout(() => start(expired), Math.min(8000, 500 * 2 ** attempts++));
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
  const [sessions, setSessions] = createSignal(first.items);
  const [pending, setPending] = createSignal(first.pending);
  const [titles, setTitles] = createSignal(new Map<string, string>());
  const [messages, setMessages] = createSignal<Line[]>([]);
  const [fleetError, setFleetError] = createSignal("");
  const [streamError, setStreamError] = createSignal("");
  const [notice, setNotice] = createSignal("");
  const [loading, setLoading] = createSignal(false);
  const [refresh, setRefresh] = createSignal(0);
  const [reload, setReload] = createSignal(0);
  const [stopping, setStopping] = createSignal<string>();
  const current = () => sessions().find(s => s.sessionId === selected());

  function update(session: Session) {
    setSessions(items => items.some(s => s.sessionId === session.sessionId)
      ? items.map(s => s.sessionId === session.sessionId ? session : s) : [session, ...items]);
  }

  let pendingRequest = 0;
  async function decisions() {
    if (!capabilities.interrupts) return;
    const generation = ++pendingRequest;
    const { items } = await client.interrupts(signal);
    if (!signal.aborted && generation === pendingRequest) setPending(items);
  }

  const versions = new Map<string, number>();
  async function reconcile(id: string) {
    const version = (versions.get(id) ?? 0) + 1;
    versions.set(id, version);
    const item = await client.session(id, signal);
    if (!signal.aborted && versions.get(id) === version && item.sessionId === id) update(item);
  }

  function background(job: Promise<void>) {
    job.catch(error => { if (!signal.aborted) setNotice(errorText(error)); });
  }

  let fleetSeq = first.cursor;
  follow(signal, async reset => {
    if (reset) {
      const fresh = await snapshot(client, capabilities.interrupts, signal);
      if (signal.aborted) return;
      setSessions(fresh.items);
      setPending(fresh.pending);
      fleetSeq = fresh.cursor;
    }
    await client.fleet(fleetSeq, signal, (event, seq) => {
      const id = event.sessionId;
      if (event.type === "session.updated") {
        const previous = sessions().find(s => s.sessionId === id);
        versions.set(id, (versions.get(id) ?? 0) + 1);
        if (!previous) background(reconcile(id));
        else update({ ...previous, status: event.status, activeRunId: event.activeRunId,
          pendingInterruptCount: event.pendingInterruptCount ?? previous.pendingInterruptCount });
      }
      if (event.type === "interrupt.created" || event.type === "interrupt.resolved") background(decisions());
      if (id === selected()) setRefresh(n => n + 1);
      fleetSeq = seq;
    }, () => setFleetError(""));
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
    follow(local, async reset => {
      if (!chat || reset) {
        const saved = await client.messages(id, local);
        if (local.aborted) return;
        chat = transcript(saved.messages);
        seq = saved.seq;
        render();
        setLoading(false);
        if (saved.latestRunId && !working(current()?.status ?? "")) {
          const run = await client.json<Run>("/sessions/" + id + "/runs/" + encodeURIComponent(saved.latestRunId), local);
          if (local.aborted) return;
          setNotice(run.error?.message ?? (run.status === "cancelled" ? "Run cancelled." : ""));
        }
      }
      await client.events(id, seq, local, (event, cursor) => {
        chat!.apply(event);
        render();
        if (event.type === "RUN_STARTED") setNotice("");
        if (event.type === "RUN_FINISHED" || event.type === "RUN_ERROR") {
          setNotice(event.type === "RUN_ERROR" ? event.message :
            event.outcome?.type === "cancelled" ? "Run cancelled." : "");
          setStopping(undefined);
          background(reconcile(id));
          if (event.type === "RUN_FINISHED" && event.outcome?.type === "interrupt") background(decisions());
          setRefresh(n => n + 1);
        }
        seq = cursor;
      }, () => setStreamError(""));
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
    if (result.session.sessionId !== turn.threadId || result.run.runId !== turn.runId) {
      throw Error("Unexpected TARS acknowledgement.");
    }
    if (!sessions().some(s => s.sessionId === turn.threadId)) update(result.session);
    background(reconcile(turn.threadId));
    if (turn.resume) background(decisions());
    setNotice("");
    return turn.threadId;
  }

  async function stop() {
    const item = current();
    if (!item?.activeRunId) return;
    setStopping(item.activeRunId);
    try {
      await client.cancel(item.sessionId, item.activeRunId, signal);
    } catch (error) {
      setStopping(undefined);
      background(reconcile(item.sessionId));
      if (item.sessionId === selected()) setNotice(errorText(error));
    }
  }

  async function close() {
    const id = selected();
    if (!id) return;
    update(await client.close(id, signal));
    background(decisions());
  }

  return {
    sessions, messages, current, pending, titles, notice, refresh, loading, stopping, prepare, submit, stop, close,
    problem: () => fleetError() || streamError(),
    retry: () => { setReload(n => n + 1); background(decisions()); },
  };
}
