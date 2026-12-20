# Endurance product and architecture specification

**Product and architecture plan · 20 December 2026**

Endurance is the desktop application for delegating work to agents running on a TARS cluster. A developer can start several tasks, see which ones need attention, inspect the work, watch a running application and return later from a fresh client. Closing the window or quitting Endurance leaves work running under TARS lifecycle policy.

**Current state.** Endurance is the sole application at the repository root. The client implements the v1 conversation workflow, approvals, recovery and an optional inspector. The [README](../README.md) covers the deterministic server and local macOS text model. The first cluster workflow below still requires a deployed TARS v1 worker. TARS deliverables are proposals for agreement with its maintainer.

## First outcome

Start a task in a sample repository, watch it run, answer an approval, quit Endurance while the agent is working, then reopen it and inspect the completed result. The cluster should show one execution of the approved action. A second client with no local history should see the same conversation and outcome.

This is the first shared acceptance test. It exercises the most important promise of the product before we invest in remote desktops or platform-specific tooling.

## Product decisions

1. **One conversation surface.** A quick question, a code review and a multi-agent implementation use the same composer and transcript. A workspace is optional for general conversation.
2. **Attention comes first.** Show pending decisions before running work and recent sessions. A background task can request attention without stealing focus. A child agent's request must be reachable even when its parent is collapsed.
3. **Details appear in context.** Summarize tool activity inline, with keyboard-accessible details. Open a single optional inspector for a view, result, change or agent tree. Hide unsupported controls. Avoid empty permanent panels.
4. **The cluster owns execution.** A fresh installation needs a TARS connection and user authentication. It should work without local repositories, provider accounts, shells, containers or cluster credentials.
5. **Show what is known.** Distinguish connecting, queued, starting, running, waiting for input, stopping and finished. Show stale state after a disconnect. Only report success, cancellation, test results and resource usage that TARS confirms.

### The first release

| Surface | User experience |
| --- | --- |
| Connection | Configure one TARS endpoint, authenticate, retry a failed connection and sign out. Show which server is active. |
| Sidebar | New session, Needs attention, Working, Recent and Settings. Show top-level conversations once, with child activity grouped underneath. Use a first-message excerpt when available, otherwise profile, workspace and time. |
| New session | Focus the composer immediately. Discover runnable profiles and optional workspaces. Explain unavailable profiles. Use server defaults and show the selected context. Start the session on first send. |
| Conversation | Stream readable Markdown and code, copy source, expand tool activity, answer questions, inspect errors and stop the active run. Preserve drafts and scroll position across switches. |
| Settings | Connection, appearance and essential keyboard preferences. Keep administrative settings in TARS. |

Use restrained typography, high contrast, quiet colors and visible focus. Pair status colors with text or icons. Keep the composer available at narrow widths. When the reader scrolls up, preserve their position and offer a way back to live output. Keep motion optional.

The first release excludes a standalone review workflow, provider management, a local shell, a local browser controller, agent configuration editors and a cluster dashboard. Search, notifications, uploads, annotations and advanced history management can follow once the underlying workflows work reliably. A model picker requires a server contract for selecting models. A profile can represent several models.

**Feature test.** Which part of delegating, understanding, reviewing or redirecting work improves? What evidence does TARS supply? Can the feature fit the current session? If it requires infrastructure knowledge, put that responsibility in TARS. If the answer depends on a proposed capability, prototype with fixtures and keep the live control hidden.

## Ownership and architecture

| Concern | Endurance | TARS |
| --- | --- | --- |
| Identity | Collect the endpoint, protect the user's connection credential, handle expiry and sign-out | Authenticate callers, authorize each resource and action, manage workload credentials |
| Execution | Submit instructions, show progress and request cancellation | Select models, schedule and isolate work, enforce permissions and budgets, run tools and subagents |
| State | Keep drafts, preferences and a disposable cache of visible state | Own sessions, ordered events, message history, pending decisions, workspace state and results |
| Interaction | Render prompts, live views, changes and artifacts. Keep v1 views read-only | Provision environments, authorize streams and downloads, block viewer input and revoke access |
| Recovery | Reconcile snapshots and events, explain uncertainty and keep unsent drafts | Provide stable identities, replay, deduplication, lifecycle transitions and retention rules |

### Client structure

Keep SolidJS, Vite and a small Tauri shell. Use TypeScript for new client code. Keep the UI usable with fixtures outside the native shell.

```text
Sidebar       Conversation       Inspector
   |                |                |
Fleet state   Selected session   View state
   |                |                |
   +---------- TARS client ----------+
                    |
        HTTP, event streams, live media
                    |
        Fixture server or TARS cluster
```

- Generate REST types from TARS OpenAPI and resolve its AG-UI schema references. Validate event shapes at the boundary. Keep transport, event reduction and rendering separately testable.
- Use one fleet stream and one transcript stream for the selected session. Attach media only when opened. Switching sessions disposes old subscriptions and ignores late responses. Never cancel a run as a side effect of navigation.
- Use native integration for credential storage, platform links, notifications and updates as needed. Keep privileged operations narrow. Do not expose a general command runner to the webview.
- Scope local data by server, account and session. Clear credentials and active subscriptions on sign-out. Prevent one account from inheriting another's drafts or cached transcript. Exclude credentials from URLs, logs, fixtures, event payloads and forwarded properties.
- Treat messages, tool output and artifacts as untrusted content. Keep raw HTML disabled, handle external links explicitly and isolate remote previews from the application origin and native bridge. Do not automatically execute downloaded files.

## TARS integration baseline

[TARS PR 7](https://github.com/B0bby31/TARS/pull/7) merged the [v1 contract](https://github.com/B0bby31/TARS/blob/30f8e62719879b4ea0e33c7576530eb1ff4dcfd6/docs/api-spec.md), [OpenAPI](https://github.com/B0bby31/TARS/blob/30f8e62719879b4ea0e33c7576530eb1ff4dcfd6/docs/openapi.yaml), [AG-UI schema](https://github.com/B0bby31/TARS/blob/30f8e62719879b4ea0e33c7576530eb1ff4dcfd6/docs/ag-ui/1.0/schema.json) and [live view protocols](https://github.com/B0bby31/TARS/blob/30f8e62719879b4ea0e33c7576530eb1ff4dcfd6/docs/live-views.md). Verify what each deployment implements at connection time.

TARS owns contract changes. Review incompatible changes together, regenerate client types and run shared examples against both implementations. Keep example payloads synthetic. Discover profiles, features and any future model choices dynamically.

### One conversation from request to recovery

| Step | Client behavior under v1 |
| --- | --- |
| Connect | Authenticate using a bearer token. Read `GET /v1/capabilities` and `GET /v1/profiles`. Fetch workspaces and interrupts only when advertised. Use authenticated fetch streaming for server-sent events. |
| Load the sidebar | Page through `GET /v1/sessions` and the optional `GET /v1/interrupts`. Retain first-page fleet watermarks. Subscribe to `GET /v1/events?afterSeq=…` from the earliest applicable watermark and reconcile overlaps by identity. Fetch full details for unknown sessions. |
| Submit | Send AG-UI input to `POST /v1/sessions` with `Accept: application/json`. Generate a thread ID for a new conversation and a run ID for each new turn. Persist the request identity while delivery is uncertain. A 202 acknowledges admission. |
| Choose context | The session ID equals the thread ID. Send profile, workspace and lifecycle in `forwardedProps.session` at creation. They are fixed for the session. Offer a new session when changing context. |
| Attach | Read `GET /v1/sessions/{sessionId}/messages`, then attach to `GET /v1/sessions/{sessionId}/events` after the snapshot's `seq`. The snapshot stops before an active run. Merge input by message ID and track tool calls by ID. Load run details for results missing from the transcript. |
| Follow up | Submit canonical history in order, excluding activity messages. Refresh history on `HISTORY_MISMATCH`. Allow typing while busy, keep the draft and disable another send while a run is active. |
| Answer | An interrupt ends a run and leaves the session waiting. Show the requested action and collect all required answers. Resume on the same thread with a new run ID and one entry per pending interrupt. Expired prompts can only be abandoned. Refresh if another viewer already answered. |
| Stop | Send `POST /v1/sessions/{sessionId}/cancel` with the active run ID. Wait for the terminal outcome. Abandon pending interrupts through resume. Permanent `/close` can cascade to children and requires a distinct explicit action. |

### Failure and recovery rules

- **A response is lost after sending.** Reconcile with TARS. Retry only the identical payload with the same run ID and idempotency key. Do not automatically issue a fresh turn or repeat an approval with a new identity.
- **A stream drops.** Mark it disconnected. With intact state resume after the last applied event ID, independently for each stream. After restart rebuild from snapshots. On `CURSOR_EXPIRED` rebuild the affected state and reattach. A gap in sequence numbers alone does not establish a lost event.
- **A run finishes while the user is away.** Refresh the session and latest run. Distinguish success, cancellation, interruption, failure and timeout. Reconcile pending requests and retrieve artifacts if available.
- **A session expires.** Show retained history when available and explain that the session is closed. Offer a new session. Never promise restoration of files or continuation across expiry until TARS guarantees it.
- **A capability is unavailable.** Keep unrelated features usable. Ignore unknown optional events. If a required decision cannot be rendered safely, keep it pending and show the problem.

## Remote development

Follow the [maintainer's guidance](https://github.com/B0bby31/TARS/pull/7#issuecomment-7866932292) before requesting new resources.

- Model platform tests as child sessions running profiles supplied by TARS. A platform worker can build and drive the application independently of the viewer. Keep VM provisioning behind the profile.
- Use tool result content or artifact activity to surface diffs. A diff alone does not establish which source revision another worker tested.
- Use hibernation where advertised. A follow-up wakes a hibernated session with conversation state intact. The hard lifetime still applies.
- Discover views on attach and on updates via `GET /v1/sessions/{sessionId}/views`. Mint a short-lived connection at `POST /v1/sessions/{sessionId}/views/{viewId}/token` and use the specified WebSocket subprotocol handshake.
- **All v1 views are read-only.** Render graphical desktops and browsers as `vnc` (binary RFB), and terminal output as `terminal_pty` (binary output and JSON resize or exit events). Disable viewer input, clipboard, client resizing and takeover. TARS must enforce these restrictions independently.

### Decisions to make with TARS

These are proposed extensions. Agree on behavior before introducing endpoints. Prefer existing resources and events when they can express the behavior.

| Decide by | Open question | Proposed behavior |
| --- | --- | --- |
| First integration | What survives idle expiry, hibernation and permanent closure? | Give interactive profiles time for follow-ups. Document retention of messages, results and files separately. Define how a new session can continue from saved work after compute is reclaimed. |
| First integration | How does Endurance authenticate and reconnect from a webview? | Agree on the development endpoint, permitted client origins, token issuance and expiry. Exercise authenticated streaming through the actual proxy and packaged shell. |
| Workspace testing | How do environments share edits? | Link each child session to the tested revision. Snapshot uncommitted changes, isolate platform build outputs and link results to the tested revision. Define conflict handling for concurrent writers. |
| Web preview | Which services can be opened? | Watch hot reload via a browser profile and VNC. Opening a service in a local browser would require separate scoped access. |
| First interactive view | Who can send input in a future revision? | Negotiate control on REST and SSE, independently of media frames. |
| Daily use | Can a user redirect a running task? | Distinguish steering the current run from queuing a later turn. Acknowledge receipt and application separately. Define what happens when the run finishes first. |
| Daily use | How do users find, name and supply context to work? | Agree on session titles, search, archive, uploads and references to view selections. Use structured run results and artifacts for test reports and diffs. |

### Future proposal for taking control after v1

Start in watch mode. On **Take control**, TARS checks permission, pauses competing agent input and grants one viewer a time-limited lease. Only then enable keyboard and pointer input. Other viewers remain observers. On release, expiry or disconnection, TARS revokes the old input path and reports who controls the view. The agent observes the changed application state before acting again. Test this with two viewers and an interrupted connection.

For native development, TARS provides the target OS and an automation mechanism so the agent can launch and exercise the application independently of a connected viewer. Endurance shows the same application instance. Mobile simulators, GPU workloads and notebooks can use the same environment, view and result concepts as their capabilities become available.

## Delivery plan

Both teams can start immediately using the same sample conversations and expected outcomes. Each row describes a checkpoint, with suggested TARS deliverables for the backend maintainer.

| Milestone | Endurance work | TARS work | Evidence |
| --- | --- | --- | --- |
| M1 Foundation | Establish the shell, typography, controls and fixture mode | Confirm v1 examples, sample payloads, access and change process | Render a sample conversation without a cluster |
| M1.1 Cutover | Move the shell to the root, remove the old runtime and replace its tooling | No backend change required | Build and test a clean checkout with no sidecar or credentials |
| M2 Communication | Generate types, implement transport and build the session list, transcript and composer | Expose discovery, session submission, history, streaming and cancellation with a deterministic agent | Switch between fixture and development servers without changing UI code |
| M3 Real execution | Add workspace selection, tool details, error recovery and stop states | Run a real profile against a disposable sample workspace | Watch an edit, inspect the result and cancel a separate run |
| M4 First release | Add attention handling, approvals, draft recovery and reconnect | Persist events and messages, enforce policy, expose fleet and interrupt recovery | Pass the first five acceptance checks below |
| M5 Web development | Add the inspector, terminal, changes and browser preview | Provide a Linux workspace, authenticated preview, PTY and revision information | Watch an agent exercise a web app and see an edit reload in place |
| M6 Desktop observation | Render a read-only VNC session | Supply one graphical worker, automation and streaming | Reconnect to a running app and verify viewer input is blocked |
| M7 Multiple platforms | Group views and test results by environment and revision | Add Windows and macOS workers and distribute one source snapshot | Test the same uncommitted edit on both systems and distinguish a platform failure |
| M8 Daily use | Prioritize search, steering, uploads, accessibility, notifications and updates from real usage | Finalize retention, service reliability, quotas and recovery under load | Complete a working day across concurrent sessions, sleep and restart without losing decisions |

### Integration handoff

**Endurance.** Generated types, authenticated requests, fleet and session streams, Markdown rendering, read-only view clients and a local development server are available. The local tests cover two viewers, acknowledgement loss, replay, cursor expiry, cancellation and scoped drafts. Local credentials are optional on macOS. Drafts and pending retries survive session switches within a window. The offline checks remain independent of TARS. Earlier Philium behavior is available at the local tag `philium-final` (commit `f68c105`).

**TARS.** Supply a development endpoint and a deterministic profile that streams a reply, requests approval and produces a result. Publish sample requests, ordered event frames and expected snapshots alongside the contract. Include an unavailable capability and a failure before execution starts. The first client integration can proceed while real workers are being built.

**Together.** Run the same scenarios against fixtures and the development endpoint. Keep a record of the contract revision, server capabilities and observed results. Record differences as contract questions before adding client workarounds.

### Acceptance checks

| Scenario | Pass condition |
| --- | --- |
| Approve and reconnect | Complete the first outcome with a real cluster, including the second client. Confirm exactly one approved action using backend evidence. |
| Lost response and interrupted stream | Drop the submission response and disconnect halfway through a tool call. Recover without duplicate execution, repeated text or a false completion. Repeat with an expired cursor. |
| Parallel sessions | Switch away while typing, receive a child approval in another session, answer it and return. The draft, selection and scroll position survive. No input goes to the wrong session. |
| Concurrent decisions | Resolve all pending requests for one run from a second viewer while the first viewer is preparing answers. The first viewer refreshes and cannot submit a stale approval. Repeat with an expired request and verify it can only be abandoned. |
| Minimal server and account switch | Disable optional features, then sign out and reconnect as a different user. Core conversation still works. No private state crosses accounts. |
| Web preview | Launch a frontend with a private dependency. Watch the browser view, request a change, see it reload and verify that an unauthorized viewer cannot open it. |
| Native desktop | Test one snapshot on Windows and macOS. Watch the agent reproduce the issue on the failing instance. Retest the fix on a new revision. Old test results remain tied to the old revision. |

Fixture tests establish client behavior. Mark an integration checkpoint complete only after observing it against the corresponding TARS implementation.
