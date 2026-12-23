# Operations

A short runbook for building, verifying and packaging Memento. Setup and the codebase
map are in [README.md](README.md); coding rules are in
[CODING_STANDARDS.md](CODING_STANDARDS.md).

## Development build

```bash
bun run dev
```

WXT watches the source and writes an unpacked extension to `.output/chrome-mv3`. Load
that directory from `chrome://extensions` → **Developer mode** → **Load unpacked**;
reload the card after a rebuild.

## Production build

```bash
bun run build
```

Writes a production build to `.output/chrome-mv3`. `.output/` is ignored by git and can
be deleted and regenerated at will.

## Manifest check

After a build, inspect `.output/chrome-mv3/manifest.json`:

- `manifest_version` is `3`.
- `name`, `short_name`, `description` and `version` match `wxt.config.ts`.
- `permissions` is exactly `["storage"]`.
- `host_permissions` is exactly `["https://x.com/*", "https://twitter.com/*"]`.
- `content_scripts` has two entries at `document_start` on x.com and twitter.com:
  `content-scripts/bridge.js` with `"world": "MAIN"`, and `content-scripts/content.js`
  (isolated).
- `background.service_worker` is `background.js`.
- `action.default_popup` points at `popup.html` (the on/off switch); the background worker's click handler is only a fallback and does not fire while a popup is set.
- Icons point at `/icon/16.png`, `/icon/32.png`, `/icon/48.png`, `/icon/128.png`.

No `cookies`, `tabs`, `scripting`, `webRequest` or external host permissions should
appear.

## Permissions

| Entry              | Value                                      | Why                                                         |
| ------------------ | ------------------------------------------ | ----------------------------------------------------------- |
| `permissions`      | `storage`                                  | Categories and sync metadata in `chrome.storage.local`.     |
| `host_permissions` | `https://x.com/*`, `https://twitter.com/*` | Run the content scripts on X pages and read History routes. |

The archive itself uses IndexedDB on the extension origin (owned by the background
worker), which needs no permission.

## Packaging

```bash
bun run zip
```

This runs `wxt zip` and produces a Chrome Web Store archive under `.output/`. Upload
the zip, not the unpacked folder. Bump `version` in `package.json` and
`wxt.config.ts` together when cutting a release. Run `bun run check`, `bun test` and
`bun run build` before zipping.

## Preview harness

The build includes `preview.html`, an unlisted extension page rendering the app with
synthetic data (`src/preview/demo-data.ts`) and an in-memory backend:

```
chrome-extension://<id>/preview.html
chrome-extension://<id>/preview.html?empty=1
```

Use it for UI work and screenshots without touching X. It uses the same CSS, store,
controller and components as production, with `autoSync` off and the Sync button
hidden.

## Local data and reset

- **Archive:** IndexedDB `memento-archive` (object store `posts`) on the extension
  origin, written only by the background service worker.
- **Categories / sync metadata / on-off switch:** `chrome.storage.local` keys
  `memento:categories`, `memento:sync` and `memento:settings`. Categories are mutated only by the background service; open History
  tabs follow storage changes and refresh posts when another tab signals a change.
- **Reset:** remove the extension from `chrome://extensions` (or clear its extension
  data). There is no in-app delete-all button yet.

## Privacy posture

- No backend, analytics, telemetry or remote code.
- The only network calls are to X: the page being viewed, History HTML routes read by
  the bridge for embedded descriptors, and the two History GraphQL operations made
  from the page with the existing X session.
- No tokens, cookies or CSRF values are persisted. `ct0` is read in the page world at
  request time; the public web bearer is a constant in `bridge.content.ts`.
- Archived content never leaves the browser.

Treat any change that adds another endpoint, persists credentials or sends archived
data anywhere as a violation of the core contract, not a routine feature.

## Debugging

- **Nothing appears on History:** check the extension loaded without errors, confirm
  the URL is exactly `/i/history`, and inspect the console for
  `content.js`/`bridge.js`.
- **Sync fails:** the toast and the sidebar warning show the stored `lastError`.
  401/403 means X rejected the session — reload while signed in. 404 means X changed
  its operation names and the parser/descriptor extraction needs an update.
- **Posts missing after sync:** a complete sync marks posts absent from X's list as
  removed rather than deleting them; look under the **Removed** filter first.
- **Inspect storage:** open the service worker inspector from `chrome://extensions` to
  run IndexedDB queries against `memento-archive`; inspect `chrome.storage.local` from
  the same devtools console.

## CI

`.github/workflows/ci.yml` runs on every pull request and on pushes to `main`:

1. `pnpm install --frozen-lockfile`
2. `bun run check`
3. `bun test`
4. `bun run build`
5. upload `.output/chrome-mv3` as an artifact.

Run the same commands locally before pushing.
