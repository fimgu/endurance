import { createSignal, For, onCleanup, onMount, Show } from "solid-js";
import type { Artifact } from "../contracts/tars";
import type { Client } from "./tars/client";
import { artifactText } from "./tars/inspection";
import { parseDiff, type Change } from "./diff";

export function Changes(props: { client: Client; file: Artifact }) {
  const [files, setFiles] = createSignal<Change[]>([]);
  const [selected, select] = createSignal(0);
  const [error, setError] = createSignal("");
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  onMount(async () => {
    const { signal } = controller;
    try {
      const text = await artifactText(props.client, props.file, signal, 512 * 1024);
      if (signal.aborted) return;
      setFiles(parseDiff(text));
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof RangeError) setError("Patch too large to preview. Download the original to review it.");
      else if (error instanceof SyntaxError) setError("Unsupported or incomplete unified diff. Download the original to review it.");
      else setError("Couldn’t load the patch. Reopen changes to retry.");
    }
  });

  return (
    <Show when={files().length} fallback={
      <Show when={error()} fallback={<p role="status">Loading changes…</p>}>
        <p role="alert">{error()}</p>
      </Show>
    }>
      <div class="changes">
        <label>
          {files().length} {files().length === 1 ? "file" : "files"}
          <select aria-label="Changed file" onChange={event => select(event.currentTarget.selectedIndex)}>
            <For each={files()}>{file =>
              <option>{file.path} (+{file.added} −{file.removed})</option>
            }</For>
          </select>
        </label>
        <Show keyed when={files()[selected()]}>{file =>
          <div class="diff" role="region" aria-label={"Changes in " + file.path} tabIndex={0}>
            <For each={file.rows}>{row =>
              <div classList={{ addition: row.text[0] === "+", deletion: row.text[0] === "-", hunk: !row.before && !row.after }}>
                <span aria-hidden="true">{row.before}</span>
                <span aria-hidden="true">{row.after}</span>
                <code>{row.text}</code>
              </div>
            }</For>
          </div>
        }</Show>
      </div>
    </Show>
  );
}
