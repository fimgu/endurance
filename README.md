# Endurance

Endurance is a desktop client for working with agents on a [TARS](https://github.com/B0bby31/TARS) cluster. The goal is to delegate work, follow progress and answer requests for input from one conversation window.

**Milestone 1.1 is an offline preview.** The app uses sample conversations. You can switch sessions, inspect checks, draft a follow-up and add messages locally. Reloading clears your changes. The preview has no server connection, agent execution or persistent storage.

## Try it

Use a current Node.js LTS release with npm. From the repository root, run

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. For the desktop window, install stable Rust and the [Tauri platform prerequisites](https://v2.tauri.app/start/prerequisites/), stop the browser development server and run

```sh
npm run tauri -- dev
```

Both commands use the same local port. The native app uses the identifier `app.endurance.desktop`. Existing Philium installations and data remain separate.

## Milestone exit check

1. Open **Retry interrupted uploads** and expand the two checks.
2. Type a draft, switch to **Check the desktop build** and try to send a follow-up while the sample run is busy. The draft stays unsent.
3. Return to the upload conversation and verify the first draft is intact.
4. Start a new session, add a local message and reload to restore the initial examples.

See the [product and architecture plan](docs/ENDURANCE.md) for the TARS integration milestones and [contributing guide](CONTRIBUTING.md) for automated checks.

## License

[MIT](LICENSE)
