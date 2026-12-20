// Developer-only TARS v1 endpoint for an on-device text model.
// This process has no desktop IPC bridge, shell tools, or workspace access.
import { randomUUID } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { startFixture } from "./tars-fixture.mjs";

const script = fileURLToPath(new URL("preview.swift", import.meta.url));

export async function* generate(messages, signal) {
  const child = spawn("xcrun", ["swift", script], { signal, stdio: ["pipe", "pipe", "ignore"] });
  const result = new Promise(resolve => {
    child.once("error", () => resolve(false));
    child.once("close", code => resolve(code === 0));
  });
  child.stdin.on("error", () => child.kill());
  child.stdin.end(JSON.stringify(messages.map(({ role, content }) => ({ role, content }))));
  let received = false;
  try {
    for await (const part of child.stdout.setEncoding("utf8")) {
      received = true;
      yield part;
    }
    if (!await result || !received) throw Error("On-device generation failed.");
  } finally {
    if (child.exitCode === null) child.kill();
  }
}

export function checkModel() {
  execFileSync("xcrun", ["swift", script, "--check"], { stdio: "inherit" });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  checkModel();
  const token = randomUUID();
  const server = await startFixture({ port: 1431, token, generate });
  console.log("Endurance development server · On-device model\nAddress", server.url, "\nToken", token);
  for (const event of ["SIGINT", "SIGTERM"]) process.once(event, () => server.close());
}
