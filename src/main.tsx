import { createEffect, createMemo, createResource, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { render } from "solid-js/web";
import type { ResumeEntry, SessionStatus } from "../contracts/tars";
import { snapshot, type Attempt, type Delivery, type DraftStore } from "./drafts";
import { samples } from "./fixtures";
import { ApiError } from "./tars/client";
import { connect, createLive, errorText, working, type Connection } from "./tars/live";
import { Connect } from "./Connect";
import { Settings, applyTheme, sendShortcut } from "./Settings";
import { Decisions } from "./Decisions";
import { Inspector } from "./Inspector";
import { Transcript, type Message } from "./Transcript";
import mark from "../mark.svg";
import "./style.css";

type Row = { id: string; title: string; profile: string; status: SessionStatus };
type WorkspaceProps = { connection?: Connection; local?: boolean; change: () => void };

function Workspace(props: WorkspaceProps) {
  const connection = props.connection;
  if (!connection || props.local) return <Conversation {...props} />;
  const [restored] = createResource(async () => ({
    store: await connection.client.openDrafts(new Set(connection.first.items.map(s => s.sessionId))),
  }));
  return <Show keyed when={restored()}>{result =>
    <Conversation {...props} store={result.store} change={() => { result.store?.clear(); props.change(); }} />
  }</Show>;
}

function Conversation(props: WorkspaceProps & { store?: DraftStore }) {
  const connection = props.connection;
  const saved = props.store?.saved;
  const [offline, setOffline] = createSignal(samples);
  const [selected, select] = createSignal<string | undefined>(
    saved?.selected === null ? undefined : saved?.selected ?? (connection ? connection.first.items[0]?.sessionId : samples[0].id),
  );
  const live = connection && createLive(connection, selected);
  const [filter, setFilter] = createSignal("");
  const [settings, showSettings] = createSignal(false);
  const [inspecting, inspect] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [attempts, setAttempts] = createSignal(new Map<string | undefined, Attempt>());
  const uncertain = () => attempts().get(selected());
  const [checks, setChecks] = createSignal(saved?.checks ?? new Map<string | undefined, Delivery>());
  const check = () => checks().get(selected());
  function forgetAttempt(id?: string) {
    setAttempts(old => { const next = new Map(old); next.delete(id); return next; });
  }
  const runnable = connection?.profiles.filter(p => p.runnable);
  const [profile, setProfile] = createSignal((runnable?.find(p => p.name === saved?.profile) ??
    runnable?.find(p => p.name === "default") ?? runnable?.[0])?.name ?? "");
  const profileInfo = () => connection?.profiles.find(p => p.name === profile());
  const [workspace, setWorkspace] = createSignal(connection?.workspaces.find(w => w.workspaceId === saved?.workspace)?.workspaceId ?? "");
  const [drafts, setDrafts] = createSignal(saved?.drafts ?? new Map<string | undefined, string>());
  const [temporary, setTemporary] = createSignal(!!connection && !props.local && !props.store);
  let writing: Promise<boolean> | undefined;
  createEffect(() => {
    writing = props.store?.save(snapshot(selected(), profile(), workspace(), drafts(), attempts(), checks()));
    void writing?.then(ok => { if (!ok) setTemporary(true); });
  });
  const draft = () => drafts().get(selected()) ?? "";
  const pending = createMemo(() => live?.pending().filter(p => p.sessionId === selected()) ?? []);
  const rows = createMemo<Row[]>(() => live ? live.sessions().map(session => ({
    id: session.sessionId, profile: session.profile, status: session.status,
    title: live.titles().get(session.sessionId) ?? [session.profile, session.sessionId.slice(0, 8)].join(" · "),
  })) : offline());
  const current = () => rows().find(row => row.id === selected());
  const workspaceName = () => {
    const id = live?.current()?.workspace?.workspaceId;
    return connection?.workspaces.find(w => w.workspaceId === id)?.name ?? id;
  };
  const messages = (): Message[] => live ? live.messages() : offline().find(s => s.id === selected())?.messages ?? [];
  const status = () => current()?.status ?? "idle";
  const waiting = () => status() === "awaiting_interrupt" || !!pending().length;
  const readOnly = () => ["closed", "error"].includes(status()) || !!(live && selected() && !current());
  const canSend = () => draft().trim() && !busy() && !uncertain() && !check() && !working(status()) &&
    !waiting() && !readOnly() && !live?.loading() && !live?.problem() && (!connection || !!selected() || !!profile());

  function groupOf(row: Row) {
    if (row.status === "awaiting_interrupt" || live?.pending().some(p => p.sessionId === row.id)) return "Needs attention";
    return working(row.status) ? "Working" : "Recent";
  }

  let closeDialog!: HTMLDialogElement;
  let input!: HTMLTextAreaElement;
  let scroll!: HTMLDivElement;
  let search!: HTMLInputElement;
  const [following, setFollowing] = createSignal(true);
  const positions = new Map<string, number>();
  let restore: number | undefined;
  function latest() {
    setFollowing(true);
    scroll.scrollTop = scroll.scrollHeight;
  }
  createEffect(() => {
    messages();
    const id = selected();
    if (live?.loading()) return;
    queueMicrotask(() => {
      if (id !== selected() || live?.loading()) return;
      if (restore !== undefined) {
        scroll.scrollTop = restore;
        restore = undefined;
      } else if (following()) latest();
    });
  });

  function openSession(id?: string) {
    if (busy()) return;
    if (id === selected()) { setFilter(""); input.focus(); return; }
    const before = selected();
    if (before && !live?.loading()) {
      if (following()) positions.delete(before);
      else positions.set(before, scroll.scrollTop);
    }
    inspect(false);
    setFilter("");
    setError("");
    restore = id ? positions.get(id) : undefined;
    setFollowing(restore === undefined);
    select(id);
    input.focus();
  }

  function shortcuts(event: KeyboardEvent) {
    if (!(event.metaKey || event.ctrlKey) || document.querySelector("dialog[open]")) return;
    if (event.key === "k") { event.preventDefault(); search.focus(); search.select(); }
    if (event.key === "n") { event.preventDefault(); openSession(); }
  }
  onMount(() => {
    if (!selected()) input.focus();
    document.addEventListener("keydown", shortcuts);
    onCleanup(() => document.removeEventListener("keydown", shortcuts));
  });

  function edit(text: string, id = selected()) {
    setDrafts(previous => new Map(previous).set(id, text));
  }

  function preview(text: string) {
    const message = { role: "user" as const, content: text };
    edit("");
    if (selected()) {
      setOffline(list => list.map(s => s.id === selected() ? { ...s, messages: [...s.messages, message] } : s));
    } else {
      const id = crypto.randomUUID();
      setOffline(list => [{ id, title: text.slice(0, 60), profile: "General", status: "idle", messages: [message] }, ...list]);
      select(id);
    }
    input.focus();
  }

  async function send(resume?: ResumeEntry[], retry?: Attempt) {
    if (busy() || check() || retry !== uncertain() || (!resume && !retry && !canSend())) return;
    const source = retry ? retry.source : selected();
    const text = retry ? retry.text : draft().trim();
    setFollowing(true);
    if (!live) return preview(text);
    setError("");
    setBusy(true);
    let attempt = retry;
    try {
      attempt ??= { source, text, turn: await live.prepare(source, text, profile(), workspace(), resume) };
      // Persist the delivery check before the server can accept the request.
      setAttempts(new Map(attempts()).set(source, attempt));
      await writing;
      const id = await live.submit(attempt.turn);
      if (!attempt.turn.resume && drafts().get(source)?.trim() === text) {
        setDrafts(previous => { const next = new Map(previous); next.delete(source); return next; });
      }
      forgetAttempt(source);
      select(id);
      setFilter("");
      input.focus();
    } catch (e) {
      if (!attempt || (e instanceof ApiError && e.status < 500)) {
        forgetAttempt(source);
        setError(errorText(e));
        if (e instanceof ApiError && [409, 410, 422].includes(e.status)) live.retry();
      }
    } finally { setBusy(false); }
  }

  async function closeSession() {
    closeDialog.close();
    if (!live || busy() || !selected()) return;
    setBusy(true);
    setError("");
    try {
      await live.close();
      forgetAttempt(selected());
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }

  return (
    <>
      <aside>
        <div class="brand"><img src={mark} alt="" width="26" />Endurance</div>
        <button class="new" disabled={busy()} onClick={() => openSession()}><span aria-hidden="true">+</span>New session</button>
        <input ref={search} type="search" class="search" aria-label="Search sessions" placeholder="Search sessions"
          value={filter()} onInput={e => setFilter(e.currentTarget.value)} />
        <nav aria-label="Sessions">
          <For each={["Needs attention", "Working", "Recent"]}>{group => {
            const visible = createMemo(() => rows().filter(row => groupOf(row) === group &&
              [row.title, row.profile, row.id].join(" ").toLowerCase().includes(filter().trim().toLowerCase())));
            return <Show when={visible().length}>
              <section>
                <h2>{group}</h2>
                <For each={visible()}>{s =>
                  <button disabled={busy()} aria-current={s.id === selected() ? "page" : undefined} onClick={() => openSession(s.id)}>
                    <Show when={group !== "Recent"}><i aria-hidden="true" /></Show>
                    <span>{s.title}</span>
                  </button>
                }</For>
              </section>
            </Show>;
          }}</For>
        </nav>
        <small class="endpoint">{props.local ? "On-device model · Text only" : connection ? connection.client.base : "Offline preview"}</small>
        <div class="rail-actions">
          <button class="account" onClick={props.change}>{connection ? "Disconnect" : "Connect to TARS"}</button>
          <button aria-label="Settings" title="Settings" onClick={() => showSettings(true)}>
            <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
              <path d="M1 6h4m5 0h9M1 14h9m5 0h4" /><circle cx="7.5" cy="6" r="2.5"/><circle cx="12.5" cy="14" r="2.5"/>
            </svg>
          </button>
        </div>
      </aside>
      <main>
        <Show when={settings()}><Settings close={() => showSettings(false)} /></Show>
        <header>
          <h1>{current()?.title ?? "New session"}</h1>
          <span>{[current()?.profile ?? (profile() || "General"), workspaceName()].filter(Boolean).join(" · ")}</span>
          <Show when={connection && selected()}>
            <button onClick={() => inspect(true)}>Details</button>
            <Show when={!readOnly()}>
              <button class="close" disabled={busy()} onClick={() => closeDialog.showModal()}>Close session</button>
              <dialog class="connection" aria-label="Close session permanently" ref={closeDialog}>
                <h2>Close this session?</h2>
                <p>This permanently closes the session and its child sessions. Active work will stop.</p>
                <div class="actions">
                  <button onClick={() => closeDialog.close()}>Keep open</button>
                  <button class="primary" onClick={closeSession}>Close permanently</button>
                </div>
              </dialog>
            </Show>
          </Show>
        </header>
        <div class="scroll" ref={scroll} onScroll={() => {
          if (restore === undefined && !live?.loading()) {
            setFollowing(scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop < 48);
          }
        }}>
          <div class="thread">
            <Show when={selected()} fallback={<h2>What would you like to work on?</h2>}>
              <Show when={!live?.loading()} fallback={<small>Loading conversation…</small>}>
                <Transcript messages={messages()} />
              </Show>
            </Show>
          </div>
        </div>
        <Show when={!following() && !live?.loading()}><button class="latest" onClick={latest}>Jump to latest ↓</button></Show>
        <footer>
          <Show when={live?.problem()}>{text => <p role="alert">{text()}</p>}</Show>
          <Show when={live && selected() && !current()}><p role="alert">This session is no longer available.</p></Show>
          <Show when={error()}><p role="alert">{error()}</p></Show>
          <Show when={temporary()}><small>Drafts are only available in this window.</small></Show>
          <Show when={check()}>{request =>
            <>
              <p role="alert">Delivery was uncertain. Check session {request().threadId} before sending again.</p>
              <button onClick={() => setChecks(old => { const next = new Map(old); next.delete(selected()); return next; })}>
                I’ve checked
              </button>
            </>
          }</Show>
          <Show when={!busy() && uncertain()}>{attempt =>
            <>
              <p role="alert">Delivery is uncertain. Retry the original request to check without duplicating work.</p>
              <details><summary>Original {attempt().turn.resume ? "decision" : "message"}</summary>
                <p>{attempt().turn.resume ? JSON.stringify(attempt().turn.resume, null, 2) : attempt().text}</p>
              </details>
              <div class="actions">
                <button disabled={busy()} onClick={() => forgetAttempt(selected())}>Dismiss</button>
                <button disabled={busy()} class="primary" onClick={() => send(undefined, attempt())}>Retry request</button>
              </div>
            </>
          }</Show>
          <Show when={!readOnly() && pending().length && JSON.stringify([selected(), pending()])} keyed>
            {(_key) => {
              // Keep the displayed controls and their answers together across identical fleet refreshes.
              const snapshot = pending();
              return <Decisions items={snapshot} busy={busy() || !!uncertain() || !!check() || !!live?.problem()} onAnswer={entries => send(entries)} />;
            }}
          </Show>
          <Show when={connection && !selected()}>
            <div class="choices">
              <select disabled={busy() || !!uncertain()} aria-label="Profile" value={profile()} onChange={e => setProfile(e.currentTarget.value)}>
                <For each={connection!.profiles}>{p =>
                  <option value={p.name} title={p.description} disabled={!p.runnable}>{p.name}{p.runnable ? "" : " · unavailable"}</option>
                }</For>
              </select>
              <Show when={connection!.capabilities.workspaces}>
                <select disabled={busy() || !!uncertain()} aria-label="Workspace" value={workspace()} onChange={e => setWorkspace(e.currentTarget.value)}>
                  <option value="">Default workspace</option>
                  <For each={connection!.workspaces}>{w => <option value={w.workspaceId}>{w.name}</option>}</For>
                </select>
              </Show>
            </div>
            <Show when={!profile()}><p role="alert">No runnable profiles available.</p></Show>
            <For each={connection!.profiles.filter(p => !p.runnable && p.problems?.length)}>{p =>
              <details><summary>{p.name} is unavailable</summary>{p.problems?.join(" · ")}</details>
            }</For>
            <For each={profileInfo()?.warnings}>{text => <p role="alert">{text}</p>}</For>
          </Show>
          <form class="composer" onSubmit={event => { event.preventDefault(); void send(); }}>
            <textarea ref={input} rows="2" placeholder={readOnly() ? "Read-only session" : "Write a message…"} aria-label="Message"
              readOnly={readOnly()} value={draft()} onInput={event => edit(event.currentTarget.value)}
              onKeyDown={event => {
                if (sendShortcut(event)) {
                  event.preventDefault();
                  void send();
                }
              }} />
            <Show when={working(status()) && live?.current()?.activeRunId} fallback={
              <button type="submit" disabled={!canSend()} aria-label={live ? "Send message" : "Add message to preview"}>↑</button>
            }>{runId =>
              <button class="stop" type="button" disabled={live?.stopping() === runId()} onClick={() => live?.stop()}>
                {live?.stopping() === runId() ? "Stopping…" : "Stop"}
              </button>
            }</Show>
          </form>
          <small role="status">{live ? live.notice() || live.current()?.errorMessage ||
            (busy() ? "Sending…" : waiting() ? "Waiting for input" : status()) :
            working(status()) ? "Working · You can draft a follow-up" : "Sample data · Messages stay in this window until reload"}</small>
        </footer>
        <Show when={inspecting() && connection && selected()}>{id =>
          <Inspector sessionId={id()} client={connection!.client} capabilities={connection!.capabilities}
            refresh={live!.refresh()} onSelect={openSession} onClose={() => inspect(false)} />
        }</Show>
      </main>
    </>
  );
}

function App() {
  applyTheme();
  const [connection, setConnection] = createSignal<Connection>();
  const [connecting, setConnecting] = createSignal(false);
  const [examples, setExamples] = createSignal(!isTauri());
  const [pairing, setPairing] = createSignal("__ENDURANCE_PREVIEW__" in window);
  const [local, setLocal] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  onMount(async () => {
    if (!pairing()) return;
    try {
      const pair = await invoke<[number, string] | null>("take_preview");
      if (!pair) throw Error();
      const session = await connect("http://127.0.0.1:" + pair[0], pair[1], AbortSignal.timeout(15000));
      setLocal(true);
      setConnection(session);
    } catch { setFailed(true); }
    finally { setPairing(false); }
  });
  return (
    <>
      <Show when={pairing() || failed()}>
        <div class="pairing" role="status">
          {failed() ? "Local pairing failed. Relaunch the development server and app together." : "Connecting to the on-device model…"}
          <Show when={failed()}><button onClick={() => setFailed(false)}>Continue</button></Show>
        </div>
      </Show>
      <Show when={!pairing() && !failed()}>
        <Show keyed when={connection()} fallback={
          <Show when={examples()} fallback={
            <div class="welcome">
              <img src={mark} width="58" alt="" />
              <h1>Endurance</h1>
              <p>Connect to your TARS server to start a session or pick up where you left off.</p>
              <button class="connect" onClick={() => setConnecting(true)}>Connect to TARS</button>
              <button onClick={() => setExamples(true)}>Explore offline</button>
            </div>
          }>
            <Workspace change={() => setConnecting(true)} />
          </Show>
        }>
          {session => <Workspace connection={session} local={local()} change={() => {
            setLocal(false);
            setExamples(!isTauri());
            setConnection(undefined);
          }} />}
        </Show>
      </Show>
      <Show when={connecting()}>
        <Connect onCancel={() => setConnecting(false)} onConnect={session => {
          setConnecting(false);
          setConnection(session);
        }} />
      </Show>
    </>
  );
}

render(App, document.getElementById("root")!);
