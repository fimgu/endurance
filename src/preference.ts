import { createSignal } from "solid-js";

export function preference(name: string, values: string[]) {
  const key = "endurance." + name;
  let initial: string | null = null;
  try { initial = window.localStorage.getItem(key); } catch { /* Storage is optional. */ }
  const [get, set] = createSignal(initial && values.includes(initial) ? initial : values[0]);
  return [get, (value: string) => {
    set(value);
    try { window.localStorage.setItem(key, value); } catch { /* Apply only in this window. */ }
  }] as const;
}
