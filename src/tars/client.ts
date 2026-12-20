import { createParser } from "eventsource-parser";
import type {
  AgUiEvent, AgUiMessage, CapabilitiesResponse, FleetEvent, MessagesSnapshot,
  ProfileList, Run, RunAgentRequest, Session, SessionAndRun, SessionList, WorkspaceList, PendingInterruptList,
} from "../../contracts/tars";

export class ApiError extends Error {
  code: string;
  status: number;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function sessionPath(id: string) {
  if (typeof id !== "string" || !/^[\w.-]{1,128}$/.test(id) || id === "." || id === "..") throw Error("Invalid session ID");
  return "/sessions/" + id;
}

function checkRun(run: Run, id: string, runId: string) {
  if (run.sessionId !== id || run.runId !== runId) throw Error("Unexpected TARS run.");
  return run;
}

export function endpoint(value: string) {
  const url = new URL(value);
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw Error("Use HTTPS or a loopback HTTP address.");
  }
  if (url.username || url.password || url.search || url.hash) throw Error("Enter only the TARS server address.");
  return url.href.replace(/\/+$/, "").replace(/\/v1$/, "") + "/v1";
}

export function history(messages: AgUiMessage[]) {
  if (!Array.isArray(messages) || messages.some(m => typeof m?.id !== "string" || typeof m.role !== "string")) {
    throw Error("Invalid TARS message history.");
  }
  return messages.filter(m => m.role !== "activity");
}

// Limit the SSE handshake, never the lifetime of a quiet event stream.
async function withDeadline<T>(signal: AbortSignal, read: (timed: AbortSignal) => Promise<T>) {
  const deadline = new AbortController();
  const timed = AbortSignal.any([signal, deadline.signal]);
  const timer = setTimeout(() => deadline.abort(Error("TARS request timed out.")), 20000);
  try {
    return await read(timed);
  } catch (error) {
    // Body reads may replace the timeout reason with a generic AbortError.
    timed.throwIfAborted();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function createClient(address: string, token: string) {
  const base = endpoint(address);
  if (!token.trim()) throw Error("Enter a bearer token.");
  const authorization = "Bearer " + token.trim();
  const unauthorized = new AbortController();

  async function request(path: string, signal: AbortSignal, body?: object, key?: string, stream = false, binary = false) {
    if (!path.startsWith("/") || new URL(base + path).origin !== new URL(base).origin) throw Error("Invalid API path.");
    unauthorized.signal.throwIfAborted();
    const response = await fetch(base + path, {
      method: body ? "POST" : "GET", signal, redirect: "error", credentials: "omit", cache: "no-store",
      headers: {
        Authorization: authorization,
        Accept: stream ? "text/event-stream" : "application/json",
        ...(body && { "Content-Type": "application/json" }),
        ...(key && { "Idempotency-Key": key }),
      },
      body: body && JSON.stringify(body),
    });
    signal.throwIfAborted();
    if (!response.ok) {
      if (response.status === 401) unauthorized.abort();
      const problem = (await response.json().catch(() => null))?.error;
      const fallback = "TARS returned HTTP " + response.status;
      throw new ApiError(response.status, problem?.code, typeof problem?.message === "string" ? problem.message : fallback);
    }
    const mime = response.headers.get("content-type")?.split(";")[0].trim();
    if (!binary && mime !== (stream ? "text/event-stream" : "application/json")) {
      throw Error("Unexpected response from TARS. Check the server address.");
    }
    return response;
  }

  async function json<T>(path: string, signal: AbortSignal, body?: object, key?: string): Promise<T> {
    return withDeadline(signal, async timed => (await request(path, timed, body, key)).json());
  }

  async function session(id: string, signal: AbortSignal, close = false) {
    const result = await json<Session>(sessionPath(id) + (close ? "/close" : ""), signal, close ? {} : undefined);
    if (result.sessionId !== id) throw Error("Unexpected TARS session.");
    return result;
  }

  async function acknowledge(id: string, runId: string, response: Promise<SessionAndRun>) {
    const result = await response;
    if (result.session.sessionId !== id) throw Error("Unexpected TARS session.");
    checkRun(result.run, id, runId);
    return result;
  }

  async function pages<T extends { items: unknown[]; nextCursor?: string }>(path: string, signal: AbortSignal) {
    const first = await json<T>(path, signal);
    const seen = new Set<string>();
    let cursor = first.nextCursor;
    while (cursor) {
      if (seen.has(cursor)) throw Error("Repeated TARS page cursor.");
      seen.add(cursor);
      const page = await json<T>(path + "?cursor=" + encodeURIComponent(cursor), signal);
      first.items.push(...page.items);
      cursor = page.nextCursor;
    }
    return first;
  }

  async function watch<T extends FleetEvent | AgUiEvent>(
    path: string, after: number, signal: AbortSignal, apply: (event: T, seq: number) => void, ready?: () => void,
  ) {
    if (!Number.isSafeInteger(after) || after < 0) throw Error("Invalid stream cursor.");
    const response = await withDeadline(signal, timed =>
      request(path + "?afterSeq=" + after, timed, undefined, undefined, true));
    if (!response.body) throw Error("Missing event stream.");
    const reader = response.body.getReader();
    ready?.();
    const decoder = new TextDecoder();
    const parser = createParser({
      maxBufferSize: 8 * 1024 * 1024,
      onError(error) { throw error; },
      onEvent({ id, data }) {
        const seq = Number(id);
        if (!Number.isSafeInteger(seq) || seq <= 0) throw Error("Invalid event sequence.");
        if (seq <= after || signal.aborted) return;
        const event = JSON.parse(data);
        if (typeof event?.type !== "string") throw Error("Invalid event payload.");
        apply(event, seq);
        after = seq;
      },
    });
    try {
      while (!signal.aborted) {
        const chunk = await reader.read();
        if (chunk.done) throw Error("TARS stream disconnected. Work may still be running.");
        parser.feed(decoder.decode(chunk.value, { stream: true }));
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
  }

  return {
    base, json, unauthorized: unauthorized.signal,
    download: (path: string, signal: AbortSignal) =>
      withDeadline(signal, timed => request(path, timed, undefined, undefined, false, true)),
    interrupts: (signal: AbortSignal) => pages<PendingInterruptList>("/interrupts", signal),
    close: (id: string, signal: AbortSignal) => session(id, signal, true),
    async discover(signal: AbortSignal) {
      const info = await json<CapabilitiesResponse>("/capabilities", signal);
      if (info.apiVersion !== "1" || !info.capabilities?.sessions || !/^ag-ui\/1\./.test(info.eventProtocol)) {
        throw Error("This server does not support TARS v1 sessions.");
      }
      const { items } = await pages<ProfileList>("/profiles", signal);
      const workspaces = info.capabilities.workspaces ? (await pages<WorkspaceList>("/workspaces", signal)).items : [];
      if (!Array.isArray(items) || !Array.isArray(workspaces)) throw Error("Invalid TARS discovery response.");
      return { profiles: items, workspaces, capabilities: info.capabilities, protocolVersion: info.eventProtocol.split("/")[1] };
    },
    sessions: (signal: AbortSignal) => pages<SessionList>("/sessions", signal),
    session: (id: string, signal: AbortSignal) => session(id, signal),
    async run(id: string, runId: string, signal: AbortSignal) {
      if (!runId || runId === "." || runId === "..") throw Error("Invalid run ID.");
      const path = sessionPath(id) + "/runs/" + encodeURIComponent(runId);
      return checkRun(await json<Run>(path, signal), id, runId);
    },
    async messages(id: string, signal: AbortSignal) {
      const value = await json<MessagesSnapshot>(sessionPath(id) + "/messages", signal);
      if (value.sessionId !== id) throw Error("Unexpected session history.");
      return { ...value, messages: history(value.messages) };
    },
    submit: (turn: RunAgentRequest, signal: AbortSignal) =>
      acknowledge(turn.threadId, turn.runId, json<SessionAndRun>("/sessions", signal, turn, turn.runId)),
    cancel: (id: string, runId: string, signal: AbortSignal) =>
      acknowledge(id, runId, json<SessionAndRun>(sessionPath(id) + "/cancel", signal, { runId })),
    fleet: (seq: number, signal: AbortSignal, apply: (e: FleetEvent, seq: number) => void, ready?: () => void) =>
      watch<FleetEvent>("/events", seq, signal, (event, cursor) => {
        if (event.seq !== cursor) throw Error("Unexpected fleet event sequence.");
        sessionPath(event.sessionId);
        apply(event, cursor);
      }, ready),
    events: (id: string, seq: number, signal: AbortSignal, apply: (e: AgUiEvent, seq: number) => void, ready?: () => void) =>
      watch<AgUiEvent>(sessionPath(id) + "/events", seq, signal, (event, cursor) => {
        if ((event.type === "RUN_STARTED" || event.type === "RUN_FINISHED") && event.threadId !== id) {
          throw Error("Unexpected event session.");
        }
        if (event.type === "RUN_STARTED" && event.input &&
            (event.input.threadId !== id || event.input.runId !== event.runId)) throw Error("Unexpected run input.");
        apply(event, cursor);
      }, ready),
  };
}

export type Client = ReturnType<typeof createClient>;
