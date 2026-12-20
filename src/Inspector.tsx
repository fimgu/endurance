import { createEffect, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import type { Artifact, CapabilitiesResponse, LiveView, LiveViewList, Run, SessionTreeNode } from "../contracts/tars";
import { Changes } from "./Changes";
import { isPatch } from "./diff";
import type { Client } from "./tars/client";
import { artifactBlob, canWatch, listAll, observe, segment } from "./tars/inspection";
import "@xterm/xterm/css/xterm.css";
import "./inspector.css";

interface Props {
  client: Client;
  sessionId: string;
  capabilities: CapabilitiesResponse["capabilities"];
  refresh: number;
  onSelect: (id: string) => void;
  onClose: () => void;
}

export function Inspector(props: Props) {
  let dialog!: HTMLDialogElement;
  onMount(() => dialog.showModal ? dialog.showModal() : dialog.setAttribute("open", ""));
  onCleanup(() => dialog.close?.());
  return (
    <dialog class="inspector" ref={dialog} aria-label="Session details" onCancel={props.onClose}>
      <Show keyed when={props.sessionId}>{id => <Panel {...props} sessionId={id} />}</Show>
    </dialog>
  );
}

function Panel(props: Props) {
  const path = "/sessions/" + segment(props.sessionId);
  const [runs, setRuns] = createStore<Run[]>([]);
  const [tree, setTree] = createSignal<SessionTreeNode>();
  const [files, setFiles] = createStore<Artifact[]>([]);
  const [preview, setPreview] = createSignal<Artifact>();
  const [views, setViews] = createSignal<LiveView[]>([]);
  const [active, setActive] = createSignal<LiveView>();
  const [revision, refresh] = createSignal(0);
  const [loading, setLoading] = createSignal(true);
  const [errors, setErrors] = createSignal<string[]>([]);

  createEffect(() => {
    // Manual refresh and fleet notifications invalidate metadata, not media tickets.
    revision();
    props.refresh;
    const controller = new AbortController();
    const signal = controller.signal;
    onCleanup(() => controller.abort());
    setErrors([]);
    setLoading(true);
    const jobs: Promise<void>[] = [];
    function load<T>(name: string, request: Promise<T>, apply: (data: T) => void) {
      jobs.push(request.then(data => {
        if (!signal.aborted) apply(data);
      }).catch(() => {
        if (!signal.aborted) setErrors(previous => [...previous, "Couldn't refresh " + name + "."]);
      }));
    }

    const { capabilities, client } = props;
    load("runs", listAll<Run>(client, path + "/runs", signal), data => setRuns(reconcile(data.reverse(), { key: "runId" })));
    if (capabilities.sessionTrees) {
      load("agent tree", client.json<SessionTreeNode>(path + "/tree", signal), setTree);
    }
    if (capabilities.artifacts) {
      load("artifacts", listAll<Artifact>(client, path + "/artifacts", signal),
        data => setFiles(reconcile(data.filter(file => file.sessionId === props.sessionId), { key: "artifactId" })));
    }
    if (capabilities.liveViews.length) {
      load("views", client.json<LiveViewList>(path + "/views", signal), data => {
        const available = data.items.filter(view => view.sessionId === props.sessionId &&
          capabilities.liveViews.includes(view.kind) && canWatch(view));
        setViews(available);
        setActive(current => available.some(v => v.viewId === current?.viewId && v.kind === current.kind) ? current : undefined);
      });
    }
    void Promise.all(jobs).then(() => { if (!signal.aborted) setLoading(false); });
  });

  function select(id: string) {
    props.onSelect(id);
    props.onClose();
  }

  return (
    <>
      <div class="inspector-bar">
        <h2>Session details</h2>
        <button onClick={() => refresh(value => value + 1)}>Refresh</button>
        <button onClick={props.onClose} aria-label="Close inspector">Close</button>
      </div>
      <div class="inspector-body" aria-busy={loading()}>
        <Show when={loading()}><small role="status">Refreshing…</small></Show>
        <For each={errors()}>{error => <p role="alert">{error}</p>}</For>
        <Show when={views().length}>
          <section>
            <h3>Live views</h3>
            <For each={views()}>{view =>
              <button onClick={() => setActive(view)} aria-pressed={active()?.viewId === view.viewId}>
                Watch {view.kind === "vnc" ? "desktop" : "terminal"}{views().length > 1 ? " · " + view.viewId : ""}
              </button>
            }</For>
            <Show when={active()} keyed>{view =>
              <Viewer client={props.client} view={view} close={() => setActive(undefined)} />
            }</Show>
          </section>
        </Show>
        <Show when={tree()}>{root =>
          <section>
            <h3>Agent tree</h3>
            <span>{root().session.profile} · {root().session.status}</span>
            <Agents nodes={root().children} select={select} />
          </section>
        }</Show>
        <Show when={files.length}>
          <section>
            <h3>Artifacts</h3>
            <For each={files}>{file =>
              <div>
                <Download file={file} client={props.client} />
                <Show when={isPatch(file)}>
                  <button aria-expanded={preview() === file}
                    aria-label={(preview() === file ? "Hide" : "View") + " changes in " + file.name}
                    onClick={() => setPreview(current => current === file ? undefined : file)}>
                    {preview() === file ? "Hide changes" : "View changes"}
                  </button>
                  <Show when={preview() === file}><Changes client={props.client} file={file} /></Show>
                </Show>
              </div>
            }</For>
          </section>
        </Show>
        <section>
          <h3>Runs</h3>
          <For each={runs} fallback={<Show when={!loading()}><small>No runs to show.</small></Show>}>
            {(run, index) =>
              <details>
                <summary>Run {runs.length - index()} · {run.status}</summary>
                <small>{new Date(run.createdAt).toLocaleString()} · {run.runId}</small>
                <Show when={run.error}>{error => <p role="alert">{error().message}</p>}</Show>
                <For each={run.usage}>{usage =>
                  <p>{usage.model} · {usage.inputTokens ?? "—"} input · {usage.outputTokens ?? "—"} output</p>
                }</For>
                <Show when={run.result != null}><pre>{JSON.stringify(run.result, null, 2)}</pre></Show>
              </details>
            }
          </For>
        </section>
      </div>
    </>
  );
}

function Agents(props: { nodes: SessionTreeNode[]; select: (id: string) => void }) {
  return (
    <For each={props.nodes}>{node =>
      <div class="inspector-agent">
        <button onClick={() => props.select(node.session.sessionId)}>Open {node.session.profile}</button>
        <small>{node.session.status}</small>
        <Agents nodes={node.children} select={props.select} />
      </div>
    }</For>
  );
}

function Download(props: { file: Artifact; client: Client }) {
  const [state, setState] = createSignal("");
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  async function save() {
    setState("Preparing…");
    try {
      const file = await artifactBlob(props.client, props.file, controller.signal);
      if (controller.signal.aborted) return;
      const link = document.createElement("a");
      link.download = props.file.name.replace(/[\\/]/g, "_") || "artifact";
      link.href = URL.createObjectURL(file);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      setState("");
    } catch {
      if (!controller.signal.aborted) setState("Download failed. Try again.");
    }
  }
  return (
    <>
      <button onClick={save} disabled={state() === "Preparing…"}>Download {props.file.name}</button>
      <small role="status">{state() || props.file.sizeBytes.toLocaleString() + " bytes"}</small>
    </>
  );
}

function Viewer(props: { client: Client; view: LiveView; close: () => void }) {
  let host!: HTMLDivElement;
  const controller = new AbortController();
  const [status, report] = createSignal("Connecting…");
  onMount(() => {
    observe(props.client, props.view, host, controller.signal, report).catch(() => {
      if (!controller.signal.aborted) report("Connection failed");
    });
  });
  onCleanup(() => controller.abort());
  return (
    <div>
      <div class="inspector-media" ref={host} />
      <small role="status">{status()} · View only</small>
      <button onClick={props.close}>Close view</button>
    </div>
  );
}
