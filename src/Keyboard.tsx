import "./keyboard.css";

const command = navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl";

export function Shortcut(props: { keyName: string }) {
  return <kbd class="shortcut" aria-hidden="true">{command} {props.keyName}</kbd>;
}

export function KeyboardHelp(props: { ref: (dialog: HTMLDialogElement) => void }) {
  return (
    <dialog class="connection keyboard" ref={props.ref} aria-labelledby="keyboard-title">
      <h2 id="keyboard-title">Keyboard shortcuts</h2>
      <dl>
        <dt>New session</dt><dd><kbd>{command} N</kbd></dd>
        <dt>Search sessions</dt><dd><kbd>{command} K</kbd></dd>
        <dt>Browse results</dt><dd><kbd>↑</kbd> <kbd>↓</kbd></dd>
        <dt>First or last row</dt><dd><kbd>Home</kbd> <kbd>End</kbd></dd>
        <dt>Open a result</dt><dd><kbd>Enter</kbd></dd>
        <dt>Session list ↔ composer</dt><dd><kbd>Esc</kbd></dd>
        <dt>New line</dt><dd><kbd>Shift Enter</kbd></dd>
        <dt>Send message</dt><dd><kbd>{command} Enter</kbd></dd>
        <dt>Keyboard shortcuts</dt><dd><kbd>{command} /</kbd></dd>
      </dl>
      <p>In search, Enter opens the first match. Escape clears the search and returns to your draft.</p>
      <form method="dialog" class="actions"><button class="primary">Done</button></form>
    </dialog>
  );
}

// Follow the rendered order, including any expanded groups, without changing sessions on focus.
export function browseSessions(event: KeyboardEvent, search: HTMLInputElement) {
  const { target, key } = event;
  if (target === search) {
    if (!["Enter", "ArrowUp", "ArrowDown"].includes(key)) return;
    event.preventDefault();
    // Disclosures and parent rows included for context aren't search results.
    const matches = document.querySelectorAll<HTMLButtonElement>(
      "nav button:enabled:not([aria-expanded], [data-match=false])",
    );
    if (key === "Enter") matches[0]?.click();
    else matches[key === "ArrowUp" ? matches.length - 1 : 0]?.focus();
    return;
  }
  if (!(target instanceof HTMLButtonElement) || !target.closest("nav")) return;
  if (!["Home", "End", "ArrowUp", "ArrowDown"].includes(key)) return;
  event.preventDefault();
  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>("nav button:enabled"));
  const index = buttons.indexOf(target);
  if (key === "Home") buttons[0]?.focus();
  if (key === "End") buttons.at(-1)?.focus();
  if (key === "ArrowUp") (buttons[index - 1] ?? search).focus();
  if (key === "ArrowDown") buttons[index + 1]?.focus();
}
