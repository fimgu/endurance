import type { Artifact, ArtifactDownload, LiveView, LiveViewToken } from "../../contracts/tars";
import type { Client } from "./client";

export function segment(id: string) {
  if (!id || id === "." || id === "..") throw Error("Invalid resource ID.");
  return encodeURIComponent(id);
}

export async function listAll<T>(client: Client, path: string, signal: AbortSignal) {
  let page = path;
  const items: T[] = [];
  const seen = new Set<string>();
  while (!signal.aborted) {
    const result = await client.json<{ items: T[]; nextCursor?: string }>(page, signal);
    items.push(...result.items);
    if (!result.nextCursor) break;
    if (seen.has(result.nextCursor)) throw Error("Repeated page cursor.");
    seen.add(result.nextCursor);
    page = path + "?cursor=" + encodeURIComponent(result.nextCursor);
  }
  return items;
}

// Limit the actual decoded response, including chunked and compressed bodies.
// Artifact metadata and Content-Length alone cannot bound the preview.
async function boundedText(response: Response, limit: number) {
  const reader = response.body?.getReader();
  if (!reader) throw Error("Missing artifact body.");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  try {
    if (Number(response.headers.get("content-length")) > limit) throw new RangeError();
    while (true) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > limit) throw new RangeError();
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function artifactResponse(client: Client, file: Artifact, signal: AbortSignal, limit?: number) {
  const path = "/sessions/" + segment(file.sessionId) + "/artifacts/" + segment(file.artifactId);
  let response = await client.download(path + "?redirect=false", signal);
  if (response.headers.get("content-type")?.split(";")[0] === "application/json") {
    const link: ArtifactDownload = limit ? JSON.parse(await boundedText(response, limit)) : await response.json();
    const url = new URL(link.presignedUrl, client.base + "/");
    const local = url.origin === new URL(client.base).origin && url.protocol === "http:";
    if (link.artifactId !== file.artifactId || url.username || url.password ||
        (url.protocol !== "https:" && !local)) throw Error("Invalid artifact link.");

    // Storage hosts get only their presigned URL, never the TARS bearer.
    response = await fetch(url, {
      signal, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", cache: "no-store",
    });
    if (!response.ok) throw Error("Storage unavailable.");
  }
  return response;
}

export async function artifactText(client: Client, file: Artifact, signal: AbortSignal, limit: number) {
  if (file.sizeBytes > limit) throw new RangeError();
  const response = await artifactResponse(client, file, signal, limit);
  return boundedText(response, limit);
}

export async function artifactBlob(client: Client, file: Artifact, signal: AbortSignal) {
  const response = await artifactResponse(client, file, signal);
  const bytes = await response.blob();
  return bytes.slice(0, bytes.size, "application/octet-stream");
}

export function canWatch(view: LiveView) {
  return view.interactive === false && view.status === "active" &&
    (view.kind === "terminal_pty" || view.kind === "vnc");
}

const protocol = "live-view-v1";

export function openStream(view: LiveView, ticket: LiveViewToken) {
  const url = new URL(ticket.streamUrl);
  if (!canWatch(view) || ticket.viewId !== view.viewId || !ticket.token ||
      !(Date.parse(ticket.expiresAt) > Date.now()) ||
      url.protocol !== "wss:" || url.username || url.password || url.search || url.hash) {
    throw Error("Invalid stream credentials.");
  }
  const socket = new WebSocket(url, [protocol, "bearer." + ticket.token]);
  socket.binaryType = "arraybuffer";
  socket.addEventListener("open", event => {
    if (socket.protocol !== protocol) {
      event.stopImmediatePropagation();
      socket.close();
    }
  });
  return socket;
}

// Load only the chosen renderer. Opening a session never mints a media token.
export async function observe(client: Client, view: LiveView, host: HTMLElement,
                              signal: AbortSignal, report: (message: string) => void) {
  if (!canWatch(view)) throw Error("Unsupported view.");
  const viewer = view.kind === "vnc" ? await import("@novnc/novnc") : await import("@xterm/xterm");
  if (signal.aborted) return;
  const path = "/sessions/" + segment(view.sessionId) + "/views/" + segment(view.viewId) + "/token";
  const ticket = await client.json<LiveViewToken>(path, signal, {});
  if (signal.aborted) return;
  const socket = openStream(view, ticket);
  let dispose = () => {};
  signal.addEventListener("abort", () => { dispose(); socket.close(); }, { once: true });
  let end = "Disconnected";
  socket.addEventListener("close", () => { if (!signal.aborted) report(end); });

  try {
    if ("Terminal" in viewer) {
      const term = new viewer.Terminal({
        disableStdin: true, fontSize: 13, scrollback: 1000,
        linkHandler: { activate() {} },
      });
      dispose = () => term.dispose();
      term.open(host);
      socket.onopen = () => report("Live");
      socket.onmessage = ({ data }) => {
        if (signal.aborted) return;
        if (data instanceof ArrayBuffer) return term.write(new Uint8Array(data));
        try {
          const { type, cols, rows, code } = JSON.parse(data);
          if (type === "resize" && Number.isInteger(cols) && Number.isInteger(rows) &&
              cols > 0 && rows > 0 && cols <= 1000 && rows <= 500) term.resize(cols, rows);
          if (type === "exit" && Number.isInteger(code)) {
            end = "Exited with code " + code;
            socket.close();
          }
        } catch {
          end = "Invalid terminal frame";
          socket.close();
        }
      };
    } else {
      const rfb = new viewer.default(host, socket);
      dispose = () => rfb.disconnect();
      rfb.viewOnly = true;
      rfb.resizeSession = false;
      rfb.scaleViewport = true;
      rfb.addEventListener("connect", () => report("Live"));
      rfb.addEventListener("credentialsrequired", () => rfb.disconnect());
    }
  } catch {
    socket.close();
    throw Error("Unable to display this stream.");
  }
}
