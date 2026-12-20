# Contributing to Endurance

Use the [milestone plan](docs/ENDURANCE.md) to identify the outcome your change supports. Open an issue first for larger changes. Work on a focused branch, separate unrelated changes and describe the exit check in the pull request.

## Local checks

Run `npm ci` once from the repository root. See the [README](README.md) for platform requirements.

| Command | Coverage |
| --- | --- |
| `npm run build` | Type-check the frontend and build the Vite assets |
| `npm test` | Build and run the offline conversation checks in a separate headless Chrome process |
| `npm run tauri -- build --debug --no-bundle` | Compile the desktop executable without an installer |
| `cargo test --locked --manifest-path src-tauri/Cargo.toml` | Run Rust tests, including the stale-pin guard |

The browser check uses an installed Chrome executable. Set `CHROME` to its path if it is outside the default macOS location. On Linux, for example, run `CHROME="$(command -v google-chrome)" npm test`.

Use synthetic data in tests, screenshots and logs. Describe which checks used fixtures and which ran against a real deployment. Never include access tokens, private messages or credentials in a report. Report security issues privately to the maintainer.

Follow the runtime discovery and UI verification rules in [AGENTS.md](AGENTS.md) and the [code of conduct](CODE_OF_CONDUCT.md).
