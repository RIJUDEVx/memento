# Memento — agent rulebook

Memento is a Chrome extension (Manifest V3, built with WXT) that replaces X's History
page (`x.com/i/history`) with a local archive of the Bookmarks posts,
plus rules-based categories, filters and search. Likes are not archived. Read
[README.md](README.md) for setup and the codebase map and [GLOSSARY.md](GLOSSARY.md) for
the vocabulary.

This file holds repo-specific rules. `CODING_STANDARDS.md` is the detailed contract.

## Orientation

- `src/entrypoints/` — WXT entrypoints:
  - `bridge.content.ts` (MAIN world, `document_start`): captures X's inline stream
    scripts, relays fixed History GraphQL fetches and History HTML route reads, and
    announces client-side navigation to the isolated script.
  - `content.tsx` (isolated world): hides X on History paths via `host.ts`, mounts
    `<App>` in a Shadow Root, wires the controller, bridge and storage, and follows
    navigation.
  - `background.ts`: owns the serialized archive service (IndexedDB posts plus
    category upsert/delete on `chrome.storage.local`), validates runtime messages, and
    opens `https://x.com/i/history` when the toolbar icon is clicked.
  - `preview.html` + `src/preview/`: unlisted demo harness with synthetic data.
- `src/components/` — React UI: `App`, `Sidebar`, `Toolbar`, `PostList`, `PostCard`,
  `PostCategoryMenu`, `CategoryDialog`, `MediaGrid`, `PostList`, `RichText`, `Toast`,
  `Icon`, `BrandMark`, `AppContext`.
- `src/ui/` — thin wrappers over `@ui-sdk/react` Dialog and Popover.
- `src/lib/` — domain and logic:
  - `types.ts` — shared shapes and defaults.
  - `timeline.ts` — X GraphQL tweet/timeline normalization (handles new snake_case
    schema and older camelCase/legacy fallbacks).
  - `tsr.ts` — safe seroval reader for X's stream scripts (no eval/Function/script).
  - `categorize.ts` — rule matching, `derivePosts`, `selectDerived`, `facetCounts`,
    `setCategory`, `isRemoved`.
  - `archive.ts` — pure merge (`mergePost`, `markSourceRemoved`).
  - `archive-db.ts` — IndexedDB adapter, background only.
  - `archive-service.ts` / `archive-client.ts` — validated runtime message protocol.
  - `bridge.ts` / `bridge-client.ts` — MAIN ↔ isolated `postMessage` protocol.
  - `controller.ts` — sync orchestration, categories, queries, selection, dialogs,
    toasts; `ArchiveBackend` and `SyncBridge` injected for tests/preview.
  - `sync.ts` — pure paginator with retry and completion semantics.
  - `app-store.ts` — external store (`useSyncExternalStore`).
  - `storage.ts` — `chrome.storage.local` categories and sync metadata with coercion.
  - `host.ts` — minimal host-page CSS and page-detach helpers. Client-side navigation
    is announced by the MAIN-world bridge, not patched in the isolated world.
  - `shortcuts.ts` — single-key navigation.
  - `format.ts` — dates, durations, counts and X URLs.
- `src/styles/` — `fonts.css`, `app.css` (tokens, layout, components, UI SDK layer).
- `tests/` — `bun:test` unit tests for the pure modules and controller (with fakes).
- `docs/` — screenshots and notes; `.knowledge/adr/` — architecture decisions.

Path alias `@/*` maps to `./src/*`.

## Conventions

- **No direct `useEffect`.** Use `useSyncExternalStore` (`useAppState`), `useMemo`,
  event handlers and callback refs that return cleanup. Side effects belong in the
  controller, store actions, entrypoint `main()` or `src/lib/`.
- **Pure logic stays pure.** Parsing, categorization, sync and merge take inputs and
  return values. Keep browser/network/storage at the edges (`bridge.content.ts`,
  `content.tsx`, `background.ts`, `archive-db.ts`, `storage.ts`). Add tests for changes
  to these modules.
- **One controller.** UI components read `useAppState()` and call controller methods
  from `useController()`. Do not mutate store state from components directly.
- **UI controls.** Use `@ui-sdk/react` Dialog/Popover through `src/ui/` for modal and
  popup behaviours; style via `data-slot`/state attributes. Native selects and
  checkboxes are used directly where they fit. Do not add `role="dialog"`, menu or
  listbox markup by hand.
- **Theme and styling.** Tokens live on `.memento-root` in `src/styles/app.css` using
  `light-dark()`. Never rely on X's CSS or inject styles into the page beyond
  `host.ts`. Respect `prefers-reduced-motion`.
- **Untrusted post content.** Render text through React nodes (`RichText` only links
  URLs). Never use `dangerouslySetInnerHTML`, `innerHTML` with post data, or raw HTML
  from X. External links get `rel="noreferrer noopener"`; images use
  `referrerPolicy="no-referrer"`.
- **Storage boundaries.** Posts live in extension-origin IndexedDB and are only
  accessed through background messages (`archive-client.ts`). Categories and sync
  metadata and the on/off setting (`memento:settings`, default enabled) live in
  `chrome.storage.local` (`storage.ts`). Never open IndexedDB from
  content/page code. `loadCategories`/`saveCategories` must reject on storage errors so
  the background never treats a failed read as an empty list or reports a lost write as
  success. Category mutations go through the background as single deltas
  (`categories:upsert`, `categories:delete`, `archive:toggle-category`); tabs must not
  save a full category array or full manual-category arrays from tab memory, or two
  tabs will overwrite each other. The background service serializes requests and each
  IndexedDB mutation reads and writes in one readwrite transaction.
- **Cross-tab sync.** `content.tsx` listens to `onArchiveStorageChanged` for categories
  and sync metadata, and uses a `BroadcastChannel("memento-tabs")` signal
  (`posts-changed`) so other tabs refresh posts from the background archive. Only send
  the signal; never trust post payloads over the channel.
- **Background validation.** Every runtime message goes through `isArchiveRequest`;
  every window message goes through `isUiMessage`/`isQueryDescriptor`/`isXRoute`.
  Keep the allowed GraphQL operation limited to `BookmarkTimeline` and the route to
  `/i/history`. Never add a Likes fetch.
- **Removal semantics.** Only a complete sync (`result.ok && result.complete`) may call
  `markRemoved`, passing the sync's start time so posts another sync touched at or after
  that time are left alone. Failed, cancelled, capped, error-bearing or partially
  unreadable syncs must leave removal state alone. Unparseable non-tombstone entries
  with a readable `rest_id` count as seen; entries without one make the run incomplete.
- **Categories are evaluated live.** Persist only `manualCategories` and
  `hiddenCategories` per post; never cache auto matches. Sidebar grouping lives in
  `groupCategories` (Go-to pinned/defaults, fixed Basics order, Apps by name, Topics
  alphabetical); `Category.pinned` undefined means "use defaults", explicit false
  unpins a default.
- **Formatting/linting.** `bun fmt` (never formats `.agents`), `bun lint`, `bun test`,
  `bun run typecheck`, `bun run build`. Do not invoke tools with extra flags directly.

## Network and privacy contract

Memento is local-only. It has no backend, telemetry, analytics, remote config or remote
code. Permitted network traffic:

1. `bridge.content.ts` fetches the current origin's `/i/history` HTML with the
   browser session to read X's embedded stream scripts.
2. `bridge.content.ts` fetches `https://api.x.com/graphql/<id>/BookmarkTimeline`
   with the existing x.com session cookie, public web bearer and the
   `ct0` cookie read from `document.cookie` at request time. No credential is written
   to storage or sent anywhere else.

Do not add other endpoints, read or store credentials, or call X APIs from the
background/content script directly. Do not add media CDN fetches without an explicit
product decision (local media snapshots are a planned feature, not current scope).

## Verify before you finish

```bash
bun run check     # lint + format check + typecheck
bun test          # unit tests
bun run build     # production build -> .output/chrome-mv3
```

For UI changes, verify in a browser: the preview harness
(`chrome-extension://<id>/preview.html`) or real `x.com/i/history` with the unpacked
build. A route-mocked Playwright run against the unpacked extension is a good way to
exercise sync, removal, categories, persistence and keyboard shortcuts without using a
real account.

## Do not

- Add authentication, login, tokens, backend, analytics or telemetry.
- Add network requests outside the permitted two above (no Likes requests).
- Read or store cookies/credentials beyond reading `ct0` in the bridge at request time.
- Inject post HTML or bypass React text rendering.
- Open IndexedDB from the content script or shove posts into `chrome.storage.local`.
- Reformat or edit `.agents/` or `.claude/` unless deliberately updating agent docs.
- Use `useEffect`, `any`, `@ts-ignore` or lint suppressions to bypass a check.
