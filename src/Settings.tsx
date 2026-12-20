import { createEffect, createSignal, onCleanup, onMount, Show } from "solid-js";
import { notificationsEnabled, setNotifications, supportsNotifications } from "./notifications";
import { preference } from "./preference";

const [theme, setTheme] = preference("theme", ["system", "light", "dark"]);
const [sendKey, setSendKey] = preference("send", ["enter", "modified"]);
export function sendShortcut(event: KeyboardEvent) {
  return event.key === "Enter" && !event.isComposing && !event.shiftKey && !event.altKey &&
    (sendKey() === "enter" || event.ctrlKey || event.metaKey);
}

export function applyTheme() {
  const system = matchMedia("(prefers-color-scheme: dark)");
  const apply = () => {
    document.documentElement.dataset.theme = theme() === "system" ? (system.matches ? "dark" : "light") : theme();
  };
  createEffect(apply);
  system.addEventListener("change", apply);
  onCleanup(() => system.removeEventListener("change", apply));
}

function NotificationSetting() {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal(false);
  async function change(input: HTMLSelectElement) {
    setBusy(true);
    setError(false);
    try {
      await setNotifications(input.value === "on");
    } catch {
      input.value = "off";
      setError(true);
    } finally { setBusy(false); }
  }
  return (
    <>
      <label>Desktop notifications
        <select value={notificationsEnabled() ? "on" : "off"} disabled={busy()} onChange={event => change(event.currentTarget)}>
          <option value="off">Off</option>
          <option value="on">Requests and finished tasks</option>
        </select>
      </label>
      <Show when={error()}><p role="alert">Check notification permissions in System Settings.</p></Show>
    </>
  );
}

export function Settings(props: { close: () => void }) {
  let dialog!: HTMLDialogElement;
  onMount(() => dialog.showModal());
  onCleanup(() => dialog.close());
  return (
    <dialog ref={dialog} class="connection" aria-label="Settings" onCancel={props.close}>
      <h2>Settings</h2>
      <label>Appearance
        <select value={theme()} onChange={event => setTheme(event.currentTarget.value)}>
          <option value="system">Match system</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </label>
      <label>Send message
        <select value={sendKey()} onChange={event => setSendKey(event.currentTarget.value)}>
          <option value="enter">Enter</option>
          <option value="modified">⌘ or Ctrl + Enter</option>
        </select>
      </label>
      <Show when={supportsNotifications()}><NotificationSetting /></Show>
      <p>Shift + Enter adds a line. Use ⌘ or Ctrl with N for a new session and K to search.</p>
      <div class="actions"><button class="primary" onClick={props.close}>Done</button></div>
    </dialog>
  );
}
