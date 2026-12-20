// Inputs are supplied by the release environment. No private material enters the config.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repository = "https://github.com/fimgu/endurance";
const feed = repository + "/releases/latest/download/latest.json";

export function tagFor(version) {
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
    throw Error("Use a stable major.minor.patch version.");
  }
  return "v" + version;
}

export function config(version, pubkey, identity) {
  tagFor(version);
  if (!pubkey?.trim() || !identity?.startsWith("Developer ID Application: ")) {
    throw Error("Missing updater public key or Developer ID Application identity.");
  }
  return {
    version,
    bundle: { createUpdaterArtifacts: true, macOS: { signingIdentity: identity } },
    plugins: { updater: { pubkey: pubkey.trim(), endpoints: [feed] } },
  };
}

export function manifest(version, signature) {
  const tag = tagFor(version);
  if (!signature?.trim()) throw Error("Missing updater signature.");
  const asset = {
    signature: signature.trim(),
    url: repository + "/releases/download/" + tag + "/Endurance.app.tar.gz",
  };
  return { version, platforms: { "darwin-aarch64": asset, "darwin-x86_64": asset } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { RELEASE_VERSION: version, UPDATER_PUBLIC_KEY, APPLE_SIGNING_IDENTITY } = process.env;
  const [mode, dir] = process.argv.slice(2);
  if (mode === "config") {
    const data = config(version, UPDATER_PUBLIC_KEY, APPLE_SIGNING_IDENTITY);
    writeFileSync(join(dir, "release.json"), JSON.stringify(data));
  } else if (mode === "manifest") {
    const signature = readFileSync(join(dir, "Endurance.app.tar.gz.sig"), "utf8");
    writeFileSync(join(dir, "latest.json"), JSON.stringify(manifest(version, signature), null, 2));
  } else throw Error("Choose config or manifest.");
}
