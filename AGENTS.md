# Endurance agent guide

Read [the product and architecture plan](docs/ENDURANCE.md) for milestones, TARS ownership and exit checks. Keep changes small enough to review independently. Separate mechanical moves, dependency changes and behavior changes when practical.

## Engineering rules

- Resolve the latest versions, client fingerprints and model IDs at runtime through a registry, live catalog or server response. Keep model selection and agent execution in TARS.
- Any unavoidable literal (fallback floor or security pin) belongs only in `src-tauri/src/pins.rs`. Explain why it is necessary and how it stays current. Reference it as `crate::pins::NAME`.
- `pins::tests::no_stale_pins` scans `src-tauri/src/**/*.rs` and `src/**/*.{js,jsx,ts,tsx}` outside tests for client versions, image tags, dated versions and model IDs. Do not weaken the check to make a change pass.
- Keep sample data synthetic. Separate fixture behavior from the API contract. TARS v1 live views are read-only.
- Keep the native shell small. Do not add a local agent runtime, provider gateway or general-purpose native command bridge.

## UI verification and screenshots

- Use the visible workspace browser tab for walkthroughs and PR screenshots. Prefer a local preview with sample data. Keep credentials and real account details out of screenshots.
- Run `npm run dev`, open the printed URL in the visible browser and use its screenshot tool. Stop the server you started when finished. The current shell uses in-memory examples by default.
- Use `npm test` for automated regression checks. Say when a run uses a separate headless browser. Never use one to bypass a browser permission denial.
- For native changes also run the desktop build and Rust checks in [CONTRIBUTING.md](CONTRIBUTING.md). State what was verified on the desktop and what was checked only in a browser.
