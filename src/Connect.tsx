import { createSignal, onCleanup, onMount, Show } from "solid-js";
import { connect, errorText, type Connection } from "./tars/live";

export function Connect(props: { onCancel: () => void; onConnect: (connection: Connection) => void }) {
  let dialog!: HTMLDialogElement;
  let address!: HTMLInputElement;
  let token!: HTMLInputElement;
  let request: AbortController | undefined;
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  onMount(() => dialog.showModal());
  onCleanup(() => { request?.abort(); dialog.close(); });

  async function submit() {
    if (busy()) return;
    setError("");
    setBusy(true);
    const controller = new AbortController();
    request = controller;
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const session = await connect(address.value.trim(), token.value.trim(), controller.signal);
      if (controller.signal.aborted) return;
      token.value = "";
      props.onConnect(session);
    } catch (e) {
      setError(controller.signal.aborted ? "Connection timed out." : errorText(e));
    } finally {
      clearTimeout(timeout);
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} class="connection" aria-label="Connect to TARS" onCancel={props.onCancel}>
      <form onSubmit={e => { e.preventDefault(); void submit(); }}>
        <h2>Connect to TARS</h2>
        <p>Use a trusted server. Your token stays in memory until you disconnect or reload.</p>
        <label>Server address
          <input ref={address} type="url" required disabled={busy()} autocomplete="off"
            placeholder="https://tars.example.org" value="http://127.0.0.1:1431" />
        </label>
        <label>Bearer token
          <input ref={token} type="password" required disabled={busy()} autocomplete="off" spellcheck={false} />
        </label>
        <Show when={error()}><p role="alert">{error()}</p></Show>
        <div class="actions">
          <button type="button" onClick={props.onCancel}>Cancel</button>
          <button class="primary" disabled={busy()}>{busy() ? "Connecting…" : "Connect"}</button>
        </div>
      </form>
    </dialog>
  );
}
