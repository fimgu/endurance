import { createSignal, onCleanup, onMount, Show } from "solid-js";
import { deleteToken, loadToken, saveToken, supportsKeychain } from "./credentials";
import { ApiError, endpoint } from "./tars/client";
import { connect, errorText, type Connection } from "./tars/live";
import "./connect.css";

const lastServer = "endurance.keychain.server";

function rememberedServer() {
  try {
    const server = localStorage.getItem(lastServer);
    if (server) return endpoint(server);
  } catch { /* Storage may be disabled or the saved URL invalid. */ }
}

export function Connect(props: {
  expiredServer?: string;
  onCancel: () => void;
  onConnect: (connection: Connection) => void;
}) {
  const keychain = supportsKeychain();
  let dialog!: HTMLDialogElement;
  let address!: HTMLInputElement;
  let token!: HTMLInputElement;
  let request: AbortController | undefined;
  const [action, setAction] = createSignal<"load" | "connect" | "save" | "forget">();
  const busy = () => !!action();
  const saving = () => action() === "save" || action() === "forget";
  const [remember, setRemember] = createSignal(false);
  const [error, setError] = createSignal("");
  const [notice, setNotice] = createSignal("");
  onMount(() => {
    dialog.showModal();
    if (props.expiredServer) token.focus();
  });
  onCleanup(() => { request?.abort(); token.value = ""; dialog.close(); });

  function reset() {
    token.value = "";
    setRemember(false);
    setError("");
    setNotice("");
  }

  async function submit(mode: "manual" | "saved" | "forget") {
    if (busy() || !address.reportValidity()) return;
    setError("");
    setNotice("");
    const controller = new AbortController();
    request = controller;
    const { signal } = controller;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let secret = "";
    try {
      const server = endpoint(address.value.trim());
      if (mode === "forget") {
        setAction("forget");
        await deleteToken(server);
        reset();
        if (rememberedServer() === server) localStorage.removeItem(lastServer);
        setNotice("No saved token remains for this server.");
        return;
      }

      if (mode === "saved") {
        setAction("load");
        secret = await loadToken(server) ?? "";
        if (signal.aborted) return;
        if (!secret) return setError("No saved token for this server.");
      } else {
        secret = token.value.trim();
      }

      setAction("connect");
      timeout = setTimeout(() => controller.abort(), 20000);
      const session = await connect(server, secret, signal);
      clearTimeout(timeout);
      if (signal.aborted) return;
      if (mode === "manual" && remember()) {
        setAction("save");
        await saveToken(server, secret);
        try {
          localStorage.setItem(lastServer, server);
        } catch { /* The token remains available by entering the address manually. */ }
      }
      if (!signal.aborted) props.onConnect(session);
    } catch (e) {
      if (action() === "save") {
        setRemember(false);
        setError("Couldn’t save the token in Keychain. Select Connect to try again without saving.");
      } else if (action() === "forget") {
        setError("Couldn’t forget this server’s credentials. Please try again.");
      } else if (action() === "load") {
        setError("Couldn’t read Keychain. Try again or enter a token.");
      } else {
        const message = signal.aborted ? "Connection timed out." : errorText(e);
        const safe = secret ? message.replaceAll(secret, "[redacted]") : message;
        if (e instanceof ApiError && e.status === 401) {
          if (mode === "manual") token.value = "";
          setError("Enter a valid token and try again. " + safe);
        } else setError(safe);
      }
    } finally {
      clearTimeout(timeout);
      setAction(undefined);
    }
  }

  return (
    <dialog ref={dialog} class="connection" aria-label="Connect to TARS"
      onCancel={e => saving() ? e.preventDefault() : props.onCancel()}>
      <form onSubmit={e => { e.preventDefault(); void submit("manual"); }}>
        <h2>Connect to TARS</h2>
        <Show when={props.expiredServer}>
          <p role="status">TARS rejected your token. Sign in again and check session history before resending any work.</p>
        </Show>
        <p>Use a trusted server. {keychain
          ? "Saving a token also remembers the server address on this Mac."
          : "Your token stays in memory until you disconnect or reload."}</p>
        <label>Server address
          <input ref={address} type="url" required disabled={busy()} autocomplete="off" onInput={reset}
            placeholder="https://tars.example.org"
            value={props.expiredServer || (keychain && rememberedServer()) || "http://127.0.0.1:1431"} />
        </label>
        <Show when={keychain}>
          <div class="keychain-actions">
            <button type="button" disabled={busy()} onClick={() => submit("saved")}>
              {action() === "load" ? "Reading…" : "Use saved token"}
            </button>
            <button type="button" disabled={busy()} onClick={() => submit("forget")}>
              {action() === "forget" ? "Forgetting…" : "Forget token"}
            </button>
          </div>
        </Show>
        <label>Bearer token
          <input ref={token} type="password" required disabled={busy()} autocomplete="off" spellcheck={false} />
        </label>
        <Show when={keychain}>
          <label class="save-token">
            <input type="checkbox" checked={remember()} disabled={busy()}
              onChange={e => setRemember(e.currentTarget.checked)} />
            Save token in macOS Keychain
          </label>
        </Show>
        <Show when={error()}><p role="alert">{error()}</p></Show>
        <Show when={notice()}><p role="status">{notice()}</p></Show>
        <div class="actions">
          <button type="button" disabled={saving()} onClick={props.onCancel}>Cancel</button>
          <button class="primary" disabled={busy()}>
            {action() === "save" ? "Saving…" : action() === "connect" ? "Connecting…" : "Connect"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
