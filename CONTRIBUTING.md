# Contributing to Endurance

Use the [milestone plan](docs/ENDURANCE.md) to identify the outcome your change supports. Open an issue first for larger changes. Work on a focused branch, separate unrelated changes and describe the exit check in the pull request.

## Local checks

Run `npm ci` once from the repository root. See the [README](README.md) for platform requirements.

| Command | Coverage |
| --- | --- |
| `npm run build` | Type-check the frontend and build the Vite assets |
| `npm test` | Build, run transport and projection tests, then exercise offline and connected workflows in separate headless Chrome processes |
| `ENDURANCE_MODEL_TEST=1 npm test` | Include a real on-device text response on a compatible Mac |
| `npm run tauri -- build --bundles app` | Package the locally signed Mac app under `src-tauri/target/release/bundle/macos/` |
| `npm run local -- --check` | Launch the Mac bundle, verify an authenticated fleet subscription, then exit |
| `npm run tauri -- build --debug --no-bundle` | Compile the desktop executable without an installer |
| `cargo test --locked --manifest-path src-tauri/Cargo.toml` | Run Rust tests, including the stale-pin guard |

The browser check uses an installed Chrome executable. Set `CHROME` to its path if it is outside the default macOS location. On Linux, for example, run `CHROME="$(command -v google-chrome)" npm test`.

The browser check uses a Keychain mock. The default Rust tests check endpoint scoping and error handling without modifying Keychain. On macOS, run this optional integration test with your login Keychain unlocked.

```sh
cargo test --locked --manifest-path src-tauri/Cargo.toml keychain_round_trip -- --ignored
```

Expect one passing test on macOS. It saves, replaces and deletes two synthetic records under a unique test service, checks isolation between servers and verifies cleanup. It never uses the production service. macOS may prompt for access.

Local macOS builds use an ad hoc signature and are intended for local testing. Distribution requires developer signing and notarization.

## TARS contract

Use the [contract revision](docs/ENDURANCE.md#tars-integration-baseline) as the baseline. With a TARS checkout containing the matching OpenAPI and AG-UI schema, run

```sh
npm run contract -- /path/to/TARS/docs
git diff -- contracts/tars.d.ts
npm test
```

The generator resolves local schema references. Commit the generated types with intentional contract changes. The test server implements a subset of v1 and the on-device model exercises text only. Verify deployment behavior separately using the [acceptance checks](docs/ENDURANCE.md#acceptance-checks).

Use synthetic data in tests, screenshots and logs. Describe which checks used fixtures and which ran against a real deployment. Never include access tokens, private messages or credentials in a report. Report security issues privately to the maintainer.

Follow the runtime discovery and UI verification rules in [AGENTS.md](AGENTS.md) and the [code of conduct](CODE_OF_CONDUCT.md).
