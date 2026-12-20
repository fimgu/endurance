# Endurance · Milestone 1

An offline desktop shell for the [Endurance plan](../docs/ENDURANCE.md). It lives alongside Philium during the rebuild. The two apps have separate entry points, build outputs and Tauri identifiers.

## Run

From the repository root, install dependencies with `npm ci`. Use `npm run dev -w endurance` for a browser preview or `npm run tauri -w endurance -- dev` for the desktop shell with Rust and the Tauri prerequisites installed. Both use the same in-memory examples. Choose one at a time because they share a development port.

## Exit check

Open the upload conversation and expand the checks. Type a draft, switch to the running build and verify that a follow-up stays unsent. Return to the upload conversation and confirm its draft is intact. Start a new session and add a local message. Reload to restore the examples.

This milestone needs no HAL, credentials or cluster. There is no agent reply, local history database or TARS connection. The next milestone connects the same surface to the contract through a client adapter.

## Verification

- `npm run build -w endurance` type-checks and builds the frontend.
- `npm ci --prefix scripts/render` installs the browser harness. Run `npm test -w endurance` for the build and headless browser check. Set `CHROME` to the browser executable outside the default macOS installation.
- `npm run tauri -w endurance -- build --debug --no-bundle` builds an unbundled desktop executable.
