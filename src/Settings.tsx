import { createEffect, createSignal, onCleanup, onMount } from "solid-js";

function preference(name: string, values: string[]) {
  const key = "endurance." + name;
  let initial: string | null = null;
  try { initial = localStorage.getItem(key); } catch { /* Storage is optional. */ }
  const [get, set] = createSignal(initial && values.includes(initial) ? initial : values[0]);
  return [get, (value: string) => {
    set(value);
    try { localStorage.setItem(key, value); } catch { /* Apply only in this window. */ }
  }] as const;
}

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
      <p>Shift + Enter adds a line. Use ⌘ or Ctrl with N for a new session and K to search.</p>
      <div class="actions"><button class="primary" onClick={props.close}>Done</button></div>
    </dialog>
  );
}
