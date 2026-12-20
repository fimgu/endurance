import { test } from "node:test";
import assert from "node:assert/strict";
import { config, manifest, tagFor } from "../scripts/release.mjs";

test("release configuration requires an Apple identity, updater key and stable version", () => {
  const identity = "Developer ID Application: Example";
  for (const invalid of ["../path", "1.0", "1.02.3", "v2.0.0", "2.0.0-dev"]) {
    assert.throws(() => tagFor(invalid));
  }
  assert.throws(() => config("1.2.3", "test", "-"));
  assert.throws(() => config("1.2.3", " ", identity));
  const result = config("1.2.3", "public\n", identity);
  assert.equal(result.plugins.updater.pubkey, "public");
  assert.equal(result.plugins.updater.endpoints[0], "https://github.com/fimgu/endurance/releases/latest/download/latest.json");
  assert.equal(result.bundle.createUpdaterArtifacts, true);
  assert.equal(result.bundle.macOS.signingIdentity, identity);
});

test("both Mac architectures use the same signed universal archive", () => {
  assert.throws(() => manifest("1.2.3", " "));
  const data = manifest("1.2.3", "test-signature\n");
  assert.equal(data.version, "1.2.3");
  for (const platform of ["darwin-aarch64", "darwin-x86_64"]) {
    assert.deepEqual(data.platforms[platform], {
      signature: "test-signature",
      url: "https://github.com/fimgu/endurance/releases/download/v1.2.3/Endurance.app.tar.gz",
    });
  }
});
