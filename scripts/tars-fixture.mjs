// Local, in-memory TARS v1 examples. No filesystem, provider or shell access.
import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

const now = () => new Date().toISOString();
const lifecycle = { runTimeoutSeconds: 300, idleTtlSeconds: 600, maxLifetimeSeconds: 3600, onIdle: "close" };
const profile = {
  name: "default", description: "Deterministic local fixture", runnable: true,
  capabilities: { transport: { streaming: true }, humanInTheLoop: { supported: true, approvals: true, interrupts: true } },
  limits: { defaultRunTimeoutSeconds: 300, maxRunTimeoutSeconds: 600, defaultIdleTtlSeconds: 600,
    maxIdleTtlSeconds: 1800, maxLifetimeSeconds: 3600 },
  orchestration: { allowSpawn: false, allowedChildProfiles: [], maxChildren: 0 },
};
const workspace = { workspaceId: "sample", name: "Sample app", kind: "git_remote", location: "https://example.invalid/sample.git" };
const capabilities = {
  apiVersion: "1", eventProtocol: "ag-ui/1.0", backend: "fixture", version: "local",
  capabilities: { sessions: true, sessionTrees: true, hibernation: false, interrupts: true,
    workspaces: true, artifacts: true, historyEditing: false, liveViews: [] },
};

function fail(status, code, message) {
  throw Object.assign(new Error(message), { status, code });
}

function json(res, body, status = 200) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function stream(fleet = false) {
  const events = [];
  const listeners = new Set();
  return {
    get seq() { return events.length; },
    emit(type, payload) {
      const seq = events.length + 1;
      const event = fleet ? { type, seq, timestamp: now(), ...payload } : { type, timestamp: Date.now(), ...payload };
      const frame = `id: ${seq}\nevent: ${fleet ? type : "message"}\ndata: ${JSON.stringify(event)}\n\n`;
      const terminal = type === "RUN_FINISHED" || type === "RUN_ERROR";
      events.push({ frame, terminal });
      for (const send of listeners) send(events.at(-1));
    },
    attach(res, after = fleet ? events.length : 0, once = false) {
      if (!Number.isSafeInteger(after) || after < 0) fail(422, "INVALID_INPUT", "Invalid event cursor.");
      res.writeHead(200, { "Content-Type": "text/event-stream", "X-Accel-Buffering": "no" });
      res.write(": connected\n\n");
      function send({ frame, terminal }) {
        res.write(frame);
        if (terminal && once) {
          listeners.delete(send);
          res.end();
        }
      }
      for (const event of events.slice(after)) {
        send(event);
        if (res.writableEnded) return;
      }
      listeners.add(send);
      res.once("close", () => listeners.delete(send));
    },
  };
}

function createThread(sessionId, options) {
  return {
    session: { sessionId, profile: profile.name, workspace: options.workspace ?? undefined, depth: 0,
      lifecycle, createdAt: now(), pendingInterruptCount: 0 },
    snapshot: { sessionId, latestRunId: null, seq: 0, messages: [] },
    events: stream(), inputs: new Map(), runs: new Map(), files: new Map(), messageIds: new Set(),
  };
}

async function* sampleReply(text, reply, delay, signal) {
  let content = text;
  if (reply) content = reply.status === "resolved" && reply.payload.approved
    ? "Approved. Fixture report created." : "Declined. No fixture report created.";
  for (const delta of ["Fixture ", "reply: ", content]) {
    await sleep(delay, null, { signal });
    yield delta;
  }
  await sleep(/\bslow\b/i.test(text) ? 15000 : delay, null, { signal });
}

function runFixture(thread, input, fleet, delay, generate) {
  const { session, snapshot, events, runs, files } = thread;
  const { sessionId } = session;
  const { runId } = input;
  const ids = { sessionId, runId };
  const run = { ...ids, status: "running", startSeq: events.seq + 1, createdAt: now(), startedAt: now() };
  runs.set(runId, run);
  const added = input.messages.slice(snapshot.messages.length);
  const text = added.at(-1)?.content ?? "";
  const reply = input.resume?.[0];
  // User IDs share a namespace with streamed messages, including activity and cancelled replies.
  for (const item of added) thread.messageIds.add(item.id);
  function messageId(base) {
    let id = base;
    for (let i = 1; thread.messageIds.has(id); i++) id = base + "-" + i;
    thread.messageIds.add(id);
    return id;
  }
  const message = { id: messageId("reply-" + runId), role: "assistant", content: "" };
  const toolCallId = "read-" + runId;
  const tool = !generate && { id: messageId("tool-" + runId), role: "tool", toolCallId, content: "Synthetic fixture README" };
  const call = !generate && { id: messageId("call-" + runId), role: "assistant", toolCalls: [
    { id: toolCallId, type: "function", function: { name: "read_file", arguments: '{"path":"README.md"}' } },
  ] };

  function update(status) {
    session.activeRunId = status === "running" ? runId : null;
    session.latestRunId = runId;
    session.status = status;
    session.pendingInterruptCount = thread.pending ? 1 : 0;
    session.lastActivityAt = now();
    fleet.emit("session.updated", { sessionId, status, activeRunId: session.activeRunId, pendingInterruptCount: session.pendingInterruptCount });
    fleet.emit("run.updated", { ...ids, status: run.status });
  }

  function finish(status) {
    if (run.status !== "running") return;
    thread.cancel = null;
    run.status = status;
    run.finishedAt = now();
    events.emit("TEXT_MESSAGE_END", { messageId: message.id });
    if (status === "interrupted") {
      const interrupt = {
        id: "confirm-" + runId, reason: "tool_approval", message: "Approve creating the fixture report?",
        responseSchema: { type: "object", required: ["approved"], properties: { approved: { type: "boolean" } } },
      };
      thread.pending = { ...ids, interrupt };
      run.outcome = { type: "interrupt", interrupts: [interrupt] };
      fleet.emit("interrupt.created", { ...ids, interruptId: interrupt.id, reason: interrupt.reason });
    } else if (status === "succeeded") {
      run.outcome = { type: "success" };
      run.result = { summary: message.content };
      if (!generate && (!reply || (reply.status === "resolved" && reply.payload.approved))) {
        const artifactId = "report-" + run.startSeq;
        const data = Buffer.from(message.content + "\n");
        const artifact = { ...ids, artifactId, name: "report.txt", mimeType: "text/plain", sizeBytes: data.length,
          createdAt: now(), downloadUrl: `/v1/sessions/${sessionId}/artifacts/${artifactId}` };
        files.set(artifactId, { artifact, data });
        events.emit("ACTIVITY_SNAPSHOT", { messageId: messageId(artifactId), activityType: "artifact", content: artifact });
        fleet.emit("artifact.created", { ...ids, artifactId, name: artifact.name, mimeType: artifact.mimeType });
      }
    } else if (status === "cancelled") run.outcome = { type: "cancelled" };
    if (status === "failed") {
      run.error = generate ? { code: "GENERATION_FAILED", message: "The development model could not finish this reply." }
        : { code: "FIXTURE_FAILURE", message: "Fixture run failed as requested." };
      events.emit("RUN_ERROR", run.error);
    } else {
      events.emit("RUN_FINISHED", { threadId: sessionId, runId, outcome: run.outcome, result: run.result });
    }
    snapshot.messages.push(...added);
    if (!generate) snapshot.messages.push(call, tool);
    if (message.content) snapshot.messages.push(message);
    snapshot.seq = events.seq;
    snapshot.latestRunId = runId;
    update(thread.pending ? "awaiting_interrupt" : "idle");
  }

  if (reply) {
    thread.pending = null;
    fleet.emit("interrupt.resolved", { ...ids, interruptId: reply.interruptId, status: reply.status });
  }
  update("running");
  events.emit("RUN_STARTED", { threadId: sessionId, runId, input: { ...input, messages: added } });
  if (!generate) {
    events.emit("TOOL_CALL_START", { toolCallId, toolCallName: "read_file", parentMessageId: call.id });
    events.emit("TOOL_CALL_ARGS", { toolCallId, delta: call.toolCalls[0].function.arguments });
    events.emit("TOOL_CALL_END", { toolCallId });
    events.emit("TOOL_CALL_RESULT", { messageId: tool.id, toolCallId, content: tool.content });
  }
  events.emit("TEXT_MESSAGE_START", { messageId: message.id, role: message.role });

  const controller = new AbortController();
  const { signal } = controller;
  thread.cancel = () => {
    controller.abort();
    finish("cancelled");
  };
  async function produce() {
    // Use server-side history. The caller only supplies the appended message.
    const source = generate ? generate([...snapshot.messages, ...added], signal)
      : sampleReply(text, reply, delay, signal);
    for await (const delta of source) {
      if (signal.aborted) return;
      if (typeof delta !== "string") throw Error("Expected text deltas.");
      if (!delta) continue;
      message.content += delta;
      events.emit("TEXT_MESSAGE_CONTENT", { messageId: message.id, delta });
    }
    if (generate) return finish(message.content ? "succeeded" : "failed");
    if (reply) return finish(reply.status === "cancelled" ? "cancelled" : "succeeded");
    if (/\bapproval\b/i.test(text)) return finish("interrupted");
    finish(/\bfail\b/i.test(text) ? "failed" : "succeeded");
  }
  produce().catch(() => finish("failed"));
  return run;
}

export async function startFixture({ port = 0, origins = [], token = "demo", delay = 120, generate, onSubscribe } = {}) {
  const allowed = new Set(["http://127.0.0.1:1430", "http://localhost:1430", "tauri://localhost", "http://tauri.localhost", "https://tauri.localhost", ...origins]);
  const info = generate ? {
    ...capabilities, backend: "development",
    capabilities: { ...capabilities.capabilities, interrupts: false, workspaces: false, artifacts: false, sessionTrees: false },
  } : capabilities;
  const agent = generate ? {
    ...profile, description: "Development model", capabilities: {
      transport: { streaming: true }, tools: { supported: false, clientProvided: false },
      humanInTheLoop: { supported: false }, execution: { codeExecution: false },
    },
  } : profile;
  const fleet = stream(true);
  const threads = new Map();
  const keys = new Map();

  function submit(req, res, input) {
    const { threadId, runId, messages, resume } = input;
    if (typeof threadId !== "string" || !/^[\w.-]{1,128}$/.test(threadId) || [".", ".."].includes(threadId) ||
        typeof runId !== "string" || !runId || !runId.isWellFormed() || [".", ".."].includes(runId) || !Array.isArray(messages)) {
      fail(422, "INVALID_INPUT", "Expected threadId, runId and messages.");
    }
    const options = input.forwardedProps?.session ?? {};
    if (generate && (options.workspace != null || input.tools?.length || resume?.length)) {
      fail(501, "CAPABILITY_UNSUPPORTED", "The development model supports text only.");
    }
    const thread = threads.get(threadId) ?? createThread(threadId, options);
    const { session, runs, snapshot, pending } = thread;
    const key = req.headers["idempotency-key"];
    const previous = keys.get(key);
    if (previous && !isDeepStrictEqual(previous, input)) fail(409, "IDEMPOTENCY_CONFLICT", "Request key already in use.");
    let run = runs.get(runId);
    if (run) {
      const original = thread.inputs.get(runId);
      if (!isDeepStrictEqual(original, input)) fail(409, "RUN_ID_CONFLICT", "Run ID already in use.");
    } else {
      if (session.status === "closed") fail(409, "SESSION_CLOSED", "Session closed.");
      if (session.activeRunId) fail(409, "RUN_ALREADY_ACTIVE", "Run in progress.");
      if (options.profile != null && options.profile !== profile.name) fail(422, "PROFILE_NOT_RUNNABLE", "Unknown fixture profile.");
      if (options.lifecycle != null) fail(422, "INVALID_INPUT", "This fixture only supports the default lifecycle.");
      if (options.workspace && (options.workspace.workspaceId !== workspace.workspaceId || !isDeepStrictEqual(options.workspace, session.workspace))) {
        fail(422, "INVALID_INPUT", "Invalid workspace.");
      }
      if (snapshot.messages.some((m, i) => m.id !== messages[i]?.id)) fail(409, "HISTORY_MISMATCH", "Refresh the conversation.");
      if (pending) {
        const answer = resume?.[0];
        if (messages.length !== snapshot.messages.length || !Array.isArray(resume) || resume.length !== 1 || answer?.interruptId !== pending.interrupt.id ||
            !(answer.status === "cancelled" || (answer.status === "resolved" && typeof answer.payload?.approved === "boolean"))) {
          fail(422, "INVALID_INPUT", "Answer the pending approval.");
        }
      } else if (resume?.length || messages.length !== snapshot.messages.length + 1 ||
          thread.messageIds.has(messages.at(-1)?.id) ||
          messages.at(-1)?.role !== "user" || typeof messages.at(-1).id !== "string" || typeof messages.at(-1).content !== "string") {
        fail(422, "INVALID_INPUT", "Expected a new user text message.");
      }
      threads.set(threadId, thread);
      thread.inputs.set(runId, input);
      run = runFixture(thread, input, fleet, delay, generate);
    }
    if (key) keys.set(key, input);
    if (req.headers.accept === "text/event-stream") return thread.events.attach(res, run.startSeq - 1, true);
    json(res, { session, run }, 202);
  }

  async function handle(req, res) {
    const { origin } = req.headers;
    if (origin && !allowed.has(origin)) fail(403, "FORBIDDEN", "Unknown client origin.");
    if (origin) res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Cache-Control", "no-store");
    if (req.method === "OPTIONS") {
      res.writeHead(204, { "Access-Control-Allow-Headers": "authorization, content-type, idempotency-key, last-event-id, cache-control, pragma",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS" });
      return res.end();
    }
    if (req.headers.authorization !== "Bearer " + token) fail(401, "UNAUTHENTICATED", "Invalid fixture token.");
    const { pathname, searchParams } = new URL(req.url, "http://127.0.0.1");
    const cursor = req.headers["last-event-id"] ?? searchParams.get("afterSeq");
    const after = cursor == null ? undefined : Number(cursor);
    const list = [...threads.values()].reverse();
    if (req.method === "GET") {
      if (pathname === "/v1/capabilities") return json(res, info);
      if (pathname === "/v1/profiles") return json(res, { items: [agent] });
      if (generate && ["/v1/workspaces", "/v1/interrupts"].includes(pathname)) fail(501, "CAPABILITY_UNSUPPORTED", "Text only.");
      if (pathname === "/v1/workspaces") return json(res, { items: [workspace] });
      if (pathname === "/v1/events") {
        fleet.attach(res, after);
        onSubscribe?.();
        return;
      }
      if (pathname === "/v1/sessions") return json(res, { items: list.map(t => t.session), fleetSeq: fleet.seq });
      if (pathname === "/v1/interrupts") {
        const id = searchParams.get("sessionId");
        const items = list.map(t => t.pending).filter(p => p && (!id || id === p.sessionId));
        return json(res, { items, fleetSeq: fleet.seq });
      }
    }
    let body = {};
    if (req.method === "POST") {
      let raw = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 1024 * 1024) fail(413, "INVALID_INPUT", "Request too large.");
      }
      if (raw) body = JSON.parse(raw);
      if (!body || typeof body !== "object") fail(422, "INVALID_INPUT", "Expected an object.");
      if (pathname === "/v1/sessions") return submit(req, res, body);
    }
    // Split before decoding so escaped slashes stay inside one opaque run ID.
    const parts = pathname.match(/^\/v1\/sessions\/([^/]+)(?:\/([^/]+)(?:\/([^/]+))?)?$/);
    if (!parts) fail(404, "NOT_FOUND", "Unknown fixture path.");
    const [id, action, resource] = parts.slice(1).map(part => part && decodeURIComponent(part));
    if (resource && !["runs", "artifacts"].includes(action)) fail(404, "NOT_FOUND", "Unknown fixture path.");
    const thread = threads.get(id);
    if (!thread) fail(404, "NOT_FOUND", "Missing session.");
    const { session, events, runs, snapshot, files } = thread;
    if (req.method === "GET") {
      if (!action) return json(res, session);
      if (generate && ["artifacts", "tree"].includes(action)) fail(501, "CAPABILITY_UNSUPPORTED", "Text only.");
      if (action === "tree") return json(res, { session, children: [] });
      if (action === "events") return events.attach(res, after);
      if (action === "messages") return json(res, snapshot);
      if (action === "runs" && !resource) return json(res, { items: [...runs.values()] });
      if (action === "runs" && runs.has(resource)) return json(res, runs.get(resource));
      if (action === "artifacts" && !resource) return json(res, { items: [...files.values()].reverse().map(f => f.artifact) });
      if (action === "artifacts" && files.has(resource)) {
        const { artifact, data } = files.get(resource);
        res.writeHead(200, { "Content-Type": artifact.mimeType });
        return res.end(data);
      }
      if (action === "logs") {
        res.writeHead(200, { "Content-Type": "text/plain" });
        return res.end([...runs.values()].map(run => run.runId + " " + run.status).join("\n"));
      }
      if (action === "views") fail(501, "CAPABILITY_UNSUPPORTED", "No live views in this fixture.");
    }
    if (req.method === "POST") {
      if (action === "cancel") {
        if (session.status === "closed") fail(409, "SESSION_CLOSED", "Session closed.");
        const run = runs.get(session.activeRunId);
        if (!run || (body.runId != null && body.runId !== run.runId)) fail(409, "RUN_NOT_ACTIVE", "Run is no longer active.");
        thread.cancel();
        return json(res, { session, run }, 202);
      }
      if (action === "close") {
        thread.cancel?.();
        if (thread.pending) fleet.emit("interrupt.resolved", { sessionId: id, interruptId: thread.pending.interrupt.id, status: "cancelled" });
        thread.pending = null;
        Object.assign(session, { status: "closed", closedAt: now(), pendingInterruptCount: 0 });
        fleet.emit("session.updated", { sessionId: id, status: "closed", activeRunId: null, pendingInterruptCount: 0 });
        return json(res, session);
      }
    }
    fail(404, "NOT_FOUND", "Unknown fixture path.");
  }

  const server = createServer((req, res) => {
    handle(req, res).catch(error => {
      if (error instanceof URIError) return json(res, { error: { code: "INVALID_INPUT", message: "Invalid URL encoding." } }, 422);
      if (error instanceof SyntaxError) return json(res, { error: { code: "INVALID_INPUT", message: "Invalid JSON." } }, 400);
      json(res, { error: { code: error.code ?? "INTERNAL_ERROR", message: error.message } }, error.status ?? 500);
    });
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  return {
    url: "http://127.0.0.1:" + server.address().port,
    async close() {
      for (const thread of threads.values()) thread.cancel?.();
      const closed = once(server, "close");
      server.close();
      server.closeAllConnections();
      await closed;
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await startFixture({ port: 1431 });
  console.log("TARS fixture listening on " + server.url + " (token demo). Use synthetic data only.");
}
