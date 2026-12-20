import type { AgUiEvent, AgUiMessage, ContentPart } from "../../contracts/tars";
import { history } from "./client.ts";

type Tool = {
  name: string;
  args: string;
  state: "Receiving arguments" | "Requested" | "Result" | "Error" | "No result";
  error?: string;
};

export type Line = {
  id: string;
  role: "user" | "assistant" | "tool";
  content: string;
  tool?: Tool;
};

function text(content: string | ContentPart[]) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) throw Error("Invalid message content.");
  return content.map(part => part.type === "text" ? part.text : "[Attachment]").join("");
}

// Display only. The next turn always uses canonical history from the server.
export function transcript(initial: AgUiMessage[]) {
  // Message and tool call IDs are independent namespaces.
  const lines = new Map<string, Line>();
  let chunkId: string | undefined;
  let chunkRole: string | undefined;
  let callId: string | undefined;

  function tool(id: string, changes: Partial<Tool>, content?: string) {
    if (!id || typeof id !== "string") throw Error("Missing tool call ID.");
    const key = "tool:" + id;
    const previous = lines.get(key);
    const info: Tool = { name: "Tool", args: "", state: "Requested", ...previous?.tool, ...changes };
    if (typeof info.name !== "string" || typeof info.args !== "string") throw Error("Invalid tool event.");
    lines.set(key, { id, role: "tool", tool: info, content: content ?? previous?.content ?? "" });
  }

  function merge(messages: AgUiMessage[]) {
    for (const message of history(messages)) {
      if (message.role === "tool") {
        tool(message.toolCallId, { state: message.error ? "Error" : "Result", error: message.error }, text(message.content));
        continue;
      }
      if (message.role !== "user" && message.role !== "assistant") continue;
      if (message.content !== undefined) {
        lines.set("text:" + message.id, { id: message.id, role: message.role, content: text(message.content) });
      }
      if (message.role === "assistant") {
        for (const call of message.toolCalls ?? []) {
          tool(call.id, { name: call.function.name, args: call.function.arguments });
        }
      }
    }
  }

  function append(id: string, delta: string) {
    if (typeof id !== "string" || typeof delta !== "string") throw Error("Invalid text event.");
    const key = "text:" + id;
    const line = lines.get(key);
    if (line) lines.set(key, { ...line, content: line.content + delta });
  }

  merge(initial);
  return {
    read: () => [...lines.values()].filter(line => line.tool || line.content),
    apply(event: AgUiEvent) {
      switch (event.type) {
        case "RUN_STARTED":
          chunkId = chunkRole = callId = undefined;
          if (event.input) merge(event.input.messages);
          break;
        case "MESSAGES_SNAPSHOT":
          chunkId = chunkRole = callId = undefined;
          lines.clear();
          merge(event.messages);
          break;
        case "TEXT_MESSAGE_START":
        case "TEXT_MESSAGE_CHUNK": {
          const id = event.messageId ?? (event.type === "TEXT_MESSAGE_CHUNK" ? chunkId : undefined);
          if (!id || typeof id !== "string") throw Error("Missing message ID.");
          const role = event.role ?? (id === chunkId ? chunkRole : undefined) ?? "assistant";
          const key = "text:" + id;
          if ((role === "assistant" || role === "user") && !lines.has(key)) {
            lines.set(key, { id, role, content: "" });
          }
          chunkId = id;
          chunkRole = role;
          if (event.type === "TEXT_MESSAGE_CHUNK") append(id, event.delta ?? "");
          break;
        }
        case "TEXT_MESSAGE_CONTENT":
          append(event.messageId, event.delta);
          break;
        case "TEXT_MESSAGE_END":
          if (event.messageId === chunkId) chunkId = chunkRole = undefined;
          break;
        case "TOOL_CALL_START":
        case "TOOL_CALL_CHUNK":
        case "TOOL_CALL_ARGS": {
          const id = event.toolCallId ?? callId;
          if (!id) throw Error("Missing tool call ID.");
          const previous = lines.get("tool:" + id)?.tool;
          const name = event.type === "TOOL_CALL_ARGS" ? undefined : event.toolCallName;
          const delta = event.type === "TOOL_CALL_START" ? "" : event.delta ?? "";
          if (typeof delta !== "string") throw Error("Invalid tool arguments.");
          tool(id, {
            name: name ?? previous?.name ?? "Tool",
            args: (previous?.args ?? "") + delta,
            state: event.type === "TOOL_CALL_CHUNK" ? "Requested" : "Receiving arguments",
          });
          callId = id;
          break;
        }
        case "TOOL_CALL_END":
          // END finishes argument streaming. Execution can still fail or be denied.
          tool(event.toolCallId, { state: "Requested" });
          if (event.toolCallId === callId) callId = undefined;
          break;
        case "TOOL_CALL_RESULT":
          tool(event.toolCallId, { state: "Result" }, text(event.content));
          break;
        case "RUN_FINISHED":
        case "RUN_ERROR":
          for (const line of lines.values()) {
            if (line.tool?.state === "Requested" || line.tool?.state === "Receiving arguments") {
              tool(line.id, { state: "No result" });
            }
          }
          break;
      }
    },
  };
}
