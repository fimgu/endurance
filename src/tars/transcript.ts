import type { AgUiEvent, AgUiMessage } from "../../contracts/tars";
import { history } from "./client.ts";

export type Line = { id: string; role: "user" | "assistant"; content: string };

// The transcript is a display projection. Never send it back as canonical history.
export function transcript(initial: AgUiMessage[]) {
  const lines = new Map<string, Line>();
  let chunkId: string | undefined;

  function merge(messages: AgUiMessage[]) {
    for (const message of history(messages)) {
      if (message.role !== "user" && message.role !== "assistant") continue;
      const content = Array.isArray(message.content)
        ? message.content.map(part => part.type === "text" ? part.text : "").join("")
        : message.content;
      if (typeof content === "string") lines.set(message.id, { id: message.id, role: message.role, content });
    }
  }

  function append(id: string, delta: string) {
    if (typeof id !== "string" || typeof delta !== "string") throw Error("Invalid text event.");
    const line = lines.get(id);
    if (line) lines.set(id, { ...line, content: line.content + delta });
  }

  merge(initial);
  return {
    read: () => [...lines.values()].filter(line => line.content),
    apply(event: AgUiEvent) {
      switch (event.type) {
        case "RUN_STARTED":
          chunkId = undefined;
          if (event.input) merge(event.input.messages);
          break;
        case "MESSAGES_SNAPSHOT":
          lines.clear();
          merge(event.messages);
          break;
        case "TEXT_MESSAGE_START":
        case "TEXT_MESSAGE_CHUNK": {
          const id = event.messageId ?? (event.type === "TEXT_MESSAGE_CHUNK" ? chunkId : undefined);
          if (!id || typeof id !== "string") throw Error("Missing message ID.");
          const role = event.role ?? "assistant";
          if ((role === "assistant" || role === "user") && !lines.has(id)) {
            lines.set(id, { id, role, content: "" });
          }
          chunkId = id;
          if (event.type === "TEXT_MESSAGE_CHUNK") append(id, event.delta ?? "");
          break;
        }
        case "TEXT_MESSAGE_CONTENT":
          append(event.messageId, event.delta);
          break;
        case "TEXT_MESSAGE_END":
          chunkId = undefined;
          break;
      }
    },
  };
}
