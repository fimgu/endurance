import { createResource, createSignal, For, Index, Match, onCleanup, Show, Switch, type JSX } from "solid-js";
import { marked, type MarkedToken, type Token } from "marked";
import type { Line } from "./tars/transcript";
import "./transcript.css";

export type Message = Omit<Line, "id"> & { id?: string; checks?: string[] };

function Copy(props: { text: string; label: string }) {
  const [feedback, setFeedback] = createSignal("");
  let timer: ReturnType<typeof setTimeout>;
  onCleanup(() => clearTimeout(timer));
  async function copy() {
    try {
      await navigator.clipboard.writeText(props.text);
      setFeedback("Copied");
    } catch {
      setFeedback("Copy failed");
    }
    clearTimeout(timer);
    timer = setTimeout(() => setFeedback(""), 2000);
  }
  return <button class="copy" type="button" onClick={copy} aria-live="polite">{feedback() || props.label}</button>;
}

// Load grammars only for fenced, named languages. Plain text remains the fallback.
async function grammars() {
  const { createLowlight, common } = await import("lowlight");
  return createLowlight(common);
}
let syntax: ReturnType<typeof grammars> | undefined;
type HighlightNode = ReturnType<Awaited<ReturnType<typeof grammars>>["highlight"]>["children"][number];

function highlight(nodes: HighlightNode[]): JSX.Element {
  return nodes.map(node => {
    if (node.type === "text") return node.value;
    if (node.type !== "element") return null;
    const classes = node.properties.className;
    return <span class={Array.isArray(classes) ? classes.join(" ") : ""}>{highlight(node.children)}</span>;
  });
}

function Code(props: { language: string; text: string }) {
  const [rendered] = createResource(async () => {
    if (!props.language || props.text.length > 32_000) return;
    try {
      const highlighter = await (syntax ??= grammars());
      if (highlighter.registered(props.language)) return highlighter.highlight(props.language, props.text).children;
    } catch {
      // A language or lazy module may be unavailable.
    }
  });
  return (
    <div class="snippet">
      <div><span>{props.language || "Plain text"}</span><Copy label="Copy code" text={props.text} /></div>
      <pre><code><Show when={rendered()} keyed fallback={props.text}>{highlight}</Show></code></pre>
    </div>
  );
}

function safeLink(raw: string) {
  try {
    const url = new URL(raw);
    if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {
    // Relative and malformed destinations remain labels.
  }
}

// Marked only tokenizes. Solid receives text or explicitly constructed nodes,
// never HTML strings, executable attributes, or URLs for automatic media loads.
function tokens(items: Token[]): JSX.Element {
  return items.map(item => {
    const token = item as MarkedToken;
    switch (token.type) {
      case "space":
      case "def": return null;
      case "heading": return <div role="heading" aria-level={token.depth}>{tokens(token.tokens)}</div>;
      case "paragraph": return <p>{tokens(token.tokens)}</p>;
      case "text": return token.tokens ? tokens(token.tokens) : token.text;
      case "escape": return token.text;
      case "codespan": return <code>{token.text}</code>;
      case "code": return <Code language={token.lang?.split(/\s/)[0] ?? ""} text={token.text} />;
      case "blockquote": return <blockquote>{tokens(token.tokens)}</blockquote>;
      case "strong": return <strong>{tokens(token.tokens)}</strong>;
      case "em": return <em>{tokens(token.tokens)}</em>;
      case "del": return <del>{tokens(token.tokens)}</del>;
      case "hr": return <hr />;
      case "br": return <br />;
      case "checkbox": return token.checked ? "☑ " : "☐ ";
      case "list": {
        const entries = token.items.map(li => <li>{tokens(li.tokens)}</li>);
        return token.ordered ? <ol start={Number(token.start)}>{entries}</ol> : <ul>{entries}</ul>;
      }
      case "table": return (
        <div class="data-table"><table>
          <thead><tr>{token.header.map(cell => <th>{tokens(cell.tokens)}</th>)}</tr></thead>
          <tbody>{token.rows.map(row => <tr>{row.map(cell => <td>{tokens(cell.tokens)}</td>)}</tr>)}</tbody>
        </table></div>
      );
      case "link": {
        const href = safeLink(token.href);
        return href ? <a href={href} target="_blank" rel="noopener noreferrer">{tokens(token.tokens)}</a> : tokens(token.tokens);
      }
      case "image": return token.text || "[Image]";
      default: return item.raw;
    }
  });
}

function markdown(content: string): JSX.Element {
  try {
    return tokens(marked.lexer(content));
  } catch {
    return <p>{content}</p>;
  }
}

function ToolActivity(props: { message: Message }) {
  const tool = () => props.message.tool;
  return (
    <details class="tool-activity">
      <summary><code>{tool()?.name}</code> <span>{tool()?.state}</span></summary>
      <Show when={tool()?.args}><small>Arguments</small><pre>{tool()?.args}</pre></Show>
      <Show when={tool()?.error}><small>Error</small><pre>{tool()?.error}</pre></Show>
      <Show when={props.message.content}><small>Output</small><pre>{props.message.content}</pre></Show>
    </details>
  );
}

const labels = { assistant: "Agent", user: "You", tool: "Tool" };

function Entry(props: { message: Message }) {
  return (
    <article class={props.message.role} aria-label={labels[props.message.role]}>
      <Show when={props.message.checks}>{checks =>
        <details>
          <summary>{checks().length} checks passed</summary>
          <ul><For each={checks()}>{check => <li>{check}</li>}</For></ul>
        </details>
      }</Show>
      <Switch>
        <Match when={props.message.role === "user"}><p>{props.message.content}</p></Match>
        <Match when={props.message.role === "tool"}><ToolActivity message={props.message} /></Match>
        <Match when={props.message.role === "assistant"}>
          <div class="reply">{markdown(props.message.content)}</div>
          <Copy label="Copy reply" text={props.message.content} />
        </Match>
      </Switch>
    </article>
  );
}

export function Transcript(props: { messages: Message[] }) {
  // Keep disclosures open for the same streamed call, reset for a different ID.
  return (
    <Index each={props.messages}>{message =>
      <Show keyed when={message().id || message()}>{_identity => <Entry message={message()} />}</Show>
    }</Index>
  );
}
