import { createSignal, For, Show } from "solid-js";
import { render } from "solid-js/web";
import { samples, type Conversation, type Message } from "./fixtures";
import mark from "../mark.svg";
import "./style.css";

function Transcript(props: { messages: Message[] }) {
  return (
    <For each={props.messages}>{message =>
      <article class={message.role} aria-label={message.role === "user" ? "You" : "Agent"}>
        <Show when={message.checks}>{checks =>
          <details>
            <summary>{checks().length} checks passed</summary>
            <ul><For each={checks()}>{check => <li>{check}</li>}</For></ul>
          </details>
        }</Show>
        <p>{message.content}</p>
      </article>
    }</For>
  );
}

function App() {
  const [sessions, setSessions] = createSignal(samples);
  const [selected, select] = createSignal<string | undefined>(samples[0].id);
  const [drafts, setDrafts] = createSignal<Record<string, string>>({});
  const current = () => sessions().find(s => s.id === selected());
  const draft = () => drafts()[selected() ?? "new"] ?? "";
  const canSend = () => draft().trim() && current()?.status !== "running";
  let input!: HTMLTextAreaElement;
  let transcript!: HTMLDivElement;

  function openSession(id?: string) {
    select(id);
    transcript.scrollTop = 0;
    input.focus();
  }

  function edit(text: string) {
    setDrafts(previous => ({ ...previous, [selected() ?? "new"]: text }));
  }

  // M1 is entirely in memory. Never contact an agent or fabricate a reply.
  function send() {
    if (!canSend()) return;
    const message: Message = { role: "user", content: draft().trim() };
    const session = current();
    edit("");
    if (session) {
      setSessions(list => list.map(s => s === session ? { ...s, messages: [...s.messages, message] } : s));
    } else {
      const id = crypto.randomUUID();
      setSessions(list => [{ id, title: message.content.slice(0, 60), profile: "General", status: "idle", messages: [message] }, ...list]);
      select(id);
    }
    input.focus();
    transcript.scrollTop = transcript.scrollHeight;
  }

  return (
    <>
      <aside>
        <div class="brand"><img src={mark} alt="" width="26" />Endurance</div>
        <button class="new" onClick={() => openSession()}><span aria-hidden="true">+</span>New session</button>
        <nav aria-label="Sessions">
          <For each={["Working", "Recent"]}>{group =>
            <section>
              <h2>{group}</h2>
              <For each={sessions().filter(s => (s.status === "running") === (group === "Working"))}>{s =>
                <button aria-current={s.id === selected() ? "page" : undefined} onClick={() => openSession(s.id)}>
                  <Show when={s.status === "running"}><i aria-hidden="true" /></Show>
                  <span>{s.title}</span>
                </button>
              }</For>
            </section>
          }</For>
        </nav>
        <small>Offline preview</small>
      </aside>
      <main>
        <header>
          <h1>{current()?.title ?? "New session"}</h1>
          <span>{current()?.profile ?? "General"}</span>
        </header>
        <div class="scroll" ref={transcript}>
          <div class="thread">
            <Show when={current()} fallback={<h2>What would you like to work on?</h2>}>
              {session => <Transcript messages={session().messages} />}
            </Show>
          </div>
        </div>
        <footer>
          <form onSubmit={event => { event.preventDefault(); send(); }}>
            <textarea ref={input} rows="2" placeholder="Write a message…" aria-label="Message"
              value={draft()} onInput={event => edit(event.currentTarget.value)}
              onKeyDown={event => {
                if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
                  event.preventDefault();
                  send();
                }
              }} />
            <button type="submit" disabled={!canSend()} aria-label="Add message to preview">↑</button>
          </form>
          <small>{current()?.status === "running" ? "Working · You can draft a follow-up" : "Sample data · Messages stay in this window until reload"}</small>
        </footer>
      </main>
    </>
  );
}

render(App, document.getElementById("root")!);
