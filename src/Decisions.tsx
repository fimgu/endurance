import { createSignal, For, onCleanup, Show } from "solid-js";
import type { Interrupt, PendingInterrupt, ResumeEntry } from "../contracts/tars";

function fields(interrupt: Interrupt) {
  const schema = interrupt.responseSchema;
  if (schema?.type !== "object" || !schema.properties || typeof schema.properties !== "object") return [];
  return Object.entries(schema.properties);
}

// Every pending question must be accounted for in the same resume request.
export function Decisions(props: { items: PendingInterrupt[]; busy: boolean; onAnswer: (entries: ResumeEntry[]) => void }) {
  const [answers, setAnswers] = createSignal(new Map<string, ResumeEntry>());
  const [now, setNow] = createSignal(Date.now());
  const timer = setInterval(() => setNow(Date.now()), 1000);
  onCleanup(() => clearInterval(timer));
  const expired = (i: Interrupt) => !!i.expiresAt && !(Date.parse(i.expiresAt) > now());
  function answer(id: string, payload?: Record<string, unknown>) {
    const entry: ResumeEntry = payload ? { interruptId: id, status: "resolved", payload }
      : { interruptId: id, status: "cancelled" };
    setAnswers(old => new Map(old).set(id, entry));
  }
  const complete = () => props.items.every(({ interrupt: i }) => {
    const value = answers().get(i.id);
    return value && (!expired(i) || value.status === "cancelled");
  });
  return (
    <section class="decisions" aria-label="Pending decisions">
      <For each={props.items}>{({ interrupt: i }) => {
        const inputs = fields(i);
        const approval = inputs.some(([key, spec]) => key === "approved" && spec?.type === "boolean");
        const required = i.responseSchema?.required ?? [];
        const simple = approval && inputs.every(([key]) => key === "approved" || key === "reason") &&
          Array.isArray(required) && required.every(key => key === "approved");
        const [invalid, setInvalid] = createSignal("");
        return (
          <fieldset disabled={props.busy}>
            <legend>{i.message || i.reason}</legend>
            <Show when={i.toolCallId || i.metadata}>
              <details>
                <summary>Request details</summary>
                <pre>{JSON.stringify({ toolCallId: i.toolCallId, metadata: i.metadata }, null, 2)}</pre>
              </details>
            </Show>
            <Show when={expired(i)} fallback={
              <Show when={simple} fallback={
                <>
                  <details><summary>Expected response</summary><pre>{JSON.stringify(i.responseSchema ?? {}, null, 2)}</pre></details>
                  <textarea rows="3" aria-label="JSON answer" placeholder="JSON object" onInput={e => {
                    setAnswers(old => { const next = new Map(old); next.delete(i.id); return next; });
                    try {
                      const data = JSON.parse(e.currentTarget.value);
                      if (!data || Array.isArray(data) || typeof data !== "object") throw Error();
                      answer(i.id, data);
                      setInvalid("");
                    } catch { setInvalid("Enter a JSON object."); }
                  }} />
                  <Show when={invalid()}><small>{invalid()}</small></Show>
                </>
              }>
                <For each={[true, false]}>{approved =>
                  <button type="button" aria-pressed={answers().get(i.id)?.payload?.approved === approved}
                    onClick={() => answer(i.id, { approved })}>{approved ? "Approve" : "Decline"}</button>
                }</For>
              </Show>
            }>
              <small>Expired · Abandon this request to continue.</small>
            </Show>
            <button type="button" aria-pressed={answers().get(i.id)?.status === "cancelled"}
              onClick={() => answer(i.id)}>Abandon</button>
          </fieldset>
        );
      }}</For>
      <button class="primary" disabled={!complete() || props.busy}
        onClick={() => {
          setNow(Date.now());
          if (!props.busy && complete()) props.onAnswer(props.items.map(({ interrupt }) => answers().get(interrupt.id)!));
        }}>
        Submit {props.items.length === 1 ? "decision" : "decisions"}
      </button>
    </section>
  );
}
