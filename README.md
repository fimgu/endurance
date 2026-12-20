# Endurance

Endurance is a desktop client for [TARS](https://github.com/B0bby31/TARS). Choose a profile and workspace, send a task, follow the reply and answer requests for approval. Open **Details** for run history, agent trees, results, artifacts and available read-only desktop or terminal views.

The client targets the [merged TARS v1 contract](https://github.com/B0bby31/TARS/blob/30f8e62719879b4ea0e33c7576530eb1ff4dcfd6/docs/api-spec.md). A TARS deployment must provide the workers, workspace access, isolation and authorization for real development tasks. The local tools below exercise the client without a cluster. Cluster execution and live media still need deployment verification.

## Get started

Use current Node.js LTS and npm. For a desktop build, install stable Rust and the [Tauri platform prerequisites](https://v2.tauri.app/start/prerequisites/). From the repository root, run `npm ci` once.

| Goal | Start here |
| --- | --- |
| Chat with an on-device model on a Mac | Run `npm run local` or double-click [Endurance.command](scripts/Endurance.command) in Finder. |
| Try a workspace task, tools and approvals | Start `npm run fixture`. In a second terminal run `npm run dev`, open the printed URL, then choose **Connect to TARS**. Use `http://127.0.0.1:1431` and the synthetic token `demo`. |
| Connect to your cluster | Run `npm run tauri -- dev` or open the bundled app. Choose **Connect to TARS** and enter the server address and your bearer token. |
| Explore the interface offline | Choose **Explore offline** in the desktop app or run `npm run dev` for the browser preview. Sample messages stay in memory. |

The browser and desktop development commands share port 1430. Stop one before starting the other. Endurance uses the application identifier `app.endurance.desktop`. Existing Philium installations and data remain separate.

### Local model on macOS

The development launcher needs Xcode with Swift and Foundation Models, plus an available Apple Intelligence model. It builds the Mac bundle if absent, starts a loopback server on an ephemeral port and pairs the application once over a private pipe. Quit Endurance to stop that server. Relaunch with the same command for a new session. Run `npm run tauri -- build --bundles app` after source changes to rebuild the bundle.

This mode provides text chat only. It has no repository, shell tools, agent workers or live views. Conversations are held in memory and disappear when the server exits. The model helper stays outside the desktop bundle.

For a separate development server, run `npm run model`. Connect manually using the temporary token printed in that terminal. It shares port 1431 with the fixture, so run one at a time. Avoid saving temporary tokens.

### Exercise the workflow

1. Connect to the fixture and start a **New session**. Select **Sample app** and send a short task. Expand the tool entry and open **Details** to inspect the result.
2. Send `request approval`. Open a second independent browser window, connect to the same server and open the waiting session. Approve or decline, then submit. Both clients should reflect that decision.
3. Send `slow` and select **Stop**. Wait for the cancellation outcome. Send `fail` to see a synthetic run failure.
4. Disconnect, then reconnect while the server is still running. Inspect the conversation and artifacts. **Close session** permanently ends work and can cascade to child sessions on TARS.

Only use synthetic data with the fixture. The sample workspace and tool results are simulated. The fixture runs in memory, and anyone on the computer with the example token can access it.

### Working with a cluster

Use a trusted HTTPS base URL with or without the trailing `/v1`. HTTP is limited to loopback development. The client discovers profiles and capabilities, uses bearer-authenticated requests and follows the selected session and fleet over server-sent events. Keep streaming responses unbuffered. Allow requests from the deployed client origin, including CORS preflight for authorization, JSON and idempotency headers. The packaged Mac app uses `tauri://localhost`.

- The desktop app can save a token in macOS Keychain per server when you opt in. **Disconnect** drops the active credential and subscriptions. To delete a saved token, open **Connect to TARS**, select the server and choose **Forget token**.
- After a restart, reconnect with the same server and token to restore unsent drafts, your selected session and new-session choices. Endurance encrypts this data locally using the connection credential. **Disconnect** clears it. Offline examples, the paired on-device model and windows without secure storage keep drafts in memory.
- Scroll positions and retry payloads stay in the current window. If acknowledgement is lost, **Retry request** reuses the original message or decision and request ID. After a restart, check server history before submitting again. Endurance never automatically resends a draft or decision.
- Switching sessions or disconnecting does not send a cancellation. TARS controls retention, expiration and what work continues while you are away.
- TARS v1 views are read-only. The TARS worker must provide the target operating system, application automation and secure media transport. Keyboard and pointer control are outside v1.

See the [architecture and integration plan](docs/ENDURANCE.md) for backend requirements and the [contributing guide](CONTRIBUTING.md) for builds, tests and schema regeneration.

## License

[MIT](LICENSE)
