import { createEffect, createMemo, createSignal, For, on, Show } from "solid-js";
import { groups, sessionTree, type SessionRow } from "./sessionTree";
import { working } from "./tars/live";
import "./sessions.css";

export function Sessions(props: {
  rows: SessionRow[];
  selected?: string;
  filter: string;
  busy: boolean;
  open: (id: string) => void;
}) {
  const [collapsed, setCollapsed] = createSignal(new Set<string>());
  const tree = createMemo(() => sessionTree(props.rows, props.filter, collapsed()));

  function toggle(id: string) {
    const next = new Set(collapsed());
    if (!next.delete(id)) next.add(id);
    setCollapsed(next);
  }

  // Selection can also come from the inspector or a search result.
  createEffect(on(() => props.selected, id => {
    if (!id || !collapsed().size) return;
    const next = new Set(collapsed());
    for (let parent = tree().branches.get(id)?.parent; parent; parent = parent.parent) {
      next.delete(parent.row.id);
    }
    if (next.size !== collapsed().size) setCollapsed(next);
  }));

  return (
    <nav aria-label="Sessions">
      <For each={groups}>{(group, index) => {
        const ids = () => tree().sections[index()];
        return <Show when={ids().length}>
          <section>
            <h2>{group}</h2>
            <For each={ids()}>{id => {
              const branch = () => tree().branches.get(id)!;
              const row = () => branch().row;
              const expanded = () => !collapsed().has(id);
              const description = () => [
                branch().attention ? "Needs attention" : row().status,
                branch().parent && "Agent for " + branch().parent!.row.title,
              ].filter(Boolean).join(" · ");
              return <div class="session-row" style={{ "padding-left": Math.min(branch().depth, 4) * 12 + "px" }}>
                <button disabled={props.busy} data-match={branch().matches} aria-current={id === props.selected ? "page" : undefined}
                  title={row().title + " · " + description()} aria-description={description()} onClick={() => props.open(id)}>
                  <Show when={branch().attention} fallback={<Show when={working(row().status)}><i aria-hidden="true" /></Show>}>
                    <b aria-hidden="true">!</b>
                  </Show>
                  <span>{row().title}</span>
                </button>
                <Show when={branch().children.length && !props.filter.trim() && !branch().hidden}>
                  <button class="agents" aria-expanded={expanded()} onClick={() => toggle(id)}
                    aria-label={(expanded() ? "Collapse" : "Expand") + " agents for " + row().title}>
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor"
                      stroke-width="1.5" aria-hidden="true"><path d="M6 3l5 5-5 5" /></svg>
                  </button>
                </Show>
              </div>;
            }}</For>
          </section>
        </Show>;
      }}</For>
      <Show when={props.filter.trim() && !tree().sections.some(ids => ids.length)}>
        <small>No matching sessions</small>
      </Show>
    </nav>
  );
}
