# ADR 0001: Local archive with a MAIN-world bridge

- Status: accepted
- Date: 2026-12-22

## Context

Memento needs to build its first version as a Chrome Manifest V3 extension for
`x.com/i/history`, using the repo setup patterned on Relic (WXT, React 19, Shadow DOM,
Bun tests/checks). It must archive posts from Bookmarks and Likes so they stay readable
after removal, and support rules-based categories with fast filtering.

X's History pages are TanStack Start pages. They embed their first GraphQL page in
inline seroval stream scripts that delete themselves after running, and X fetches later
pages from `api.x.com/graphql` using the signed-in web session. The extension must
never store credentials, add a backend, or depend on page CSS.

## Decision

1. **Three extension contexts with narrow seams.**
   - `bridge.content.ts` runs in the MAIN world at `document_start`. It captures X's
     inline stream scripts, parses descriptors and payloads without executing code
     (`src/lib/tsr.ts`), follows client-side navigation, and answers two validated UI
     requests: fetch a page for the `BookmarkTimeline`/`likesQuery` descriptor, or fetch
     a History route's HTML and inspect its embedded scripts. All GraphQL calls go to
     the fixed `api.x.com` endpoint for those two operation names using the page's
     existing session cookie, the public web bearer constant, and the `ct0` cookie read
     at call time. No credentials are persisted.
   - `content.tsx` runs in the isolated world. It replaces X's page on exact History
     paths inside a Shadow Root, wires the bridge and background clients to a single
     `controller`, and hides/detaches cleanly when SPA navigation leaves History.
   - `background.ts` is the only code that opens IndexedDB on the extension origin. It
     validates runtime messages (`isArchiveRequest`) and performs `all`, `merge`,
     `mark-removed` and `set-categories`. Categories and sync metadata live in
     `chrome.storage.local`.

2. **Posts are archived in IndexedDB; categories in `chrome.storage.local`.**
   Posts are larger and numerous, and must persist after the post disappears from X;
   extension-origin IndexedDB keeps them out of x.com's storage origin. Categories and
   sync state are small and read synchronously on hydrate.

3. **Sync reads descriptors from the page, never hard-coded query ids.** X's GraphQL
   ids change with deploys. The bridge extracts `id`, `name` and `variables` from the
   page stream; when a second source's descriptor is missing, the bridge fetches the
   other History route HTML and parses its stream. Pagination pauses 350ms between
   pages, retries once on 429/5xx, and stops at an empty page, a missing cursor, a
   repeated cursor, cancellation or a 400-page cap.

4. **Removal is derived only from a complete sync.** A complete pagination pass calls
   `markRemoved(source, seenIds)`: archived posts of that source not in `seenIds` get
   `removedAt`. Reappearing posts clear it. Failed, cancelled or capped runs never mark
   removal.

5. **Category rules are evaluated live.** Only `manualCategories` and
   `hiddenCategories` are stored per post. Effective categories are computed from
   current rules minus hidden plus manual, so editing rules immediately re-sorts the
   existing archive and no migration pass is needed. Facet counts are computed from the
   same derived list and respect all active filters except the facet itself.

6. **Controller with injected backend and bridge.** `createController` takes an
   `ArchiveBackend` and `SyncBridge`, so unit tests and the unlisted `preview.html`
   harness run the exact production logic with in-memory adapters.

7. **Theme follows the OS.** Tokens on `.memento-root` use CSS `light-dark()`, avoiding
   persisted theme state. Dialog and popover behaviours come from `@ui-sdk/react`
   wrappers; everything else is native semantic controls.

## Consequences

- The bridge is MAIN-world code with page-level fetch capability; its surface is kept
  small and validated (two operation names, two routes, no arbitrary URLs).
- X can change its GraphQL shape or operation names; the parser and stream reader are
  pure, tested modules, and failures surface as plain-language sync errors rather than
  data loss.
- Media binaries are not cached in v1; text, metadata and media links are archived, and
  media loads from X's CDN while available. Local media snapshots are a follow-up that
  fits behind the same archive/merge seam.
- No backend or account means no cross-device sync; the extension is intentionally
  local to one Chrome profile.
