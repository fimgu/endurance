# Endurance for macOS

The **Prepare signed Mac release** workflow runs manually from `main`. It builds a universal app and DMG for Apple silicon and Intel, checks signing and notarization, and prepares a **draft** GitHub release. Publishing is a separate human step.

## Configure the release environment

Restrict the GitHub environment named `release` to protected release workflows on `main`. Require a reviewer before granting access to the signing secrets. Use a Developer ID Application certificate with its private key, following the [Tauri signing guide](https://v2.tauri.app/distribute/sign/macos/).

| Setting | Where | Value |
| --- | --- | --- |
| `APPLE_SIGNING_IDENTITY` | Variable | Full Developer ID Application identity including the team ID |
| `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD` | Secrets | Base64-encoded password-protected PKCS#12 export and its password |
| `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | Secrets | Notarization account, app-specific password and team |
| `UPDATER_PUBLIC_KEY` | Variable | Contents of the updater public key file |
| `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Secrets | Contents of the matching encrypted private key and its password |

Use the [Tauri updater key generation instructions](https://v2.tauri.app/plugin/updater/) once before first distribution. Keep an offline backup of the private key. Changing the signing key without a migration will leave existing clients unable to install new releases. Keep private material outside the checkout and never paste keys into an issue, PR or log.

## Prepare and publish

1. Confirm the checks on the intended `main` commit passed. Run **Prepare signed Mac release** with a new stable `major.minor.patch` version higher than the last release. The workflow sets the bundle version for this build only. Use a fresh tag for each build.
2. Review the draft, its target commit, generated notes, DMG, signed updater archive, detached signature and `latest.json`. Both Darwin targets should reference the same archive under the new version tag.
3. On a clean Mac, install the DMG into Applications, open Endurance and test connecting to a non-production TARS server. Validate Gatekeeper and the installed build number. Check both architectures before announcing support.
4. Publish as the latest stable release only after verification. From a previous **Endurance** distribution build, confirm that **Later** leaves the installation untouched, **Install** downloads and verifies the signed update, and reopening launches the new version. For the first Endurance release, install from the DMG. Old Philium installations have a separate app identity.

The release app checks the GitHub latest-release manifest on startup and asks before installing an update. It leaves the running session open. An unavailable feed does not prevent launch. Debug and ordinary local bundles omit the updater configuration and make no update requests.
