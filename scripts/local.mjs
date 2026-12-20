// Launch a disposable, text-only server and pair it with the bundled macOS client.
// Credentials live only in these processes and the pipe connecting them.
import { randomBytes } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checkModel, generate } from "./model-preview.mjs";
import { startFixture } from "./tars-fixture.mjs";

const app = fileURLToPath(new URL("../src-tauri/target/release/bundle/macos/Endurance.app/Contents/MacOS/endurance", import.meta.url));
const check = process.argv.includes("--check");
checkModel();
if (!existsSync(app)) execFileSync("npm", ["run", "tauri", "--", "build", "--bundles", "app"], { stdio: "inherit" });

const token = randomBytes(16).toString("hex");
let connected = false;
const server = await startFixture({ token, generate, onSubscribe() {
  if (connected) return;
  connected = true;
  console.log("Endurance connected to the on-device model server. Quit the app to stop it.");
  if (check) child.kill();
} });
const child = spawn(app, ["--local-preview"], { stdio: ["pipe", "inherit", "inherit"] });
child.stdin.on("error", () => child.kill());
child.stdin.end(new URL(server.url).port + " " + token);
for (const event of ["SIGINT", "SIGTERM"]) process.once(event, () => child.kill());
const timeout = setTimeout(() => {
  if (connected) return;
  console.error("Endurance did not subscribe to the local server.");
  if (check) child.kill();
}, 20000);
try {
  const [code] = await once(child, "exit");
  if (check && !connected) process.exitCode = 1;
  else if (code) process.exitCode = code;
} finally {
  clearTimeout(timeout);
  await server.close();
}
