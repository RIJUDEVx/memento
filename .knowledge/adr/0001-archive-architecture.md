# ADR 0001: Local archive with a MAIN-world bridge

- Status: accepted
- Date: 2026-12-22

## Context

Memento needs to build its first version as a Chrome Manifest V3 extension for
`x.com/i/history`, using the repo setup patterned on Relic (WXT, React 19, Shadow DOM,
Bun tests/checks). It must archive posts from Bookmarks so they stay readable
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
     requests: fetch a page for the `BookmarkTimeline`/ descriptor, or fetch
     a History route's HTML and inspect its embedded scripts. All GraphQL calls go to
     the fixed `api.x.com` endpoint for `BookmarkTimeline` using the page's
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
   page stream; when the descriptor is missing, the bridge fetches the
   other History route HTML and parses its stream. Pagination pauses 350ms between
   pages, retries once on 429/5xx, and stops at an empty page, a missing cursor, a
   repeated cursor, cancellation or a 400-page cap.

4. **Removal is derived only from a complete sync.** A complete pagination pass calls
   `markRemoved(source, seenIds)`: archived posts not in `seenIds` get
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
  small and validated (one operation name, one route, no arbitrary URLs).
- X can change its GraphQL shape or operation names; the parser and stream reader are
  pure, tested modules, and failures surface as plain-language sync errors rather than
  data loss.
- Media binaries are not cached in v1; text, metadata and media links are archived, and
  media loads from X's CDN while available. Local media snapshots are a follow-up that
  fits behind the same archive/merge seam.
- No backend or account means no cross-device sync; the extension is intentionally
  local to one Chrome profile.

## Amendment after adversarial review (2026-12-23)

The first implementation passed its own tests but four independent reviews proved
failures that would lose data or falsely remove posts. The following changes were made
without altering the architecture above:

- **Completion is strict.** `parseTimelinePayload` reports whether it recognised a
  timeline and whether the page had any timeline entries (tombstones included). A sync
  never starts from a non-null cursor, never treats an unrecognised response or wrong
  source as complete, treats cursor cycles with entries as failures, and keeps paging
  through tombstone-only or empty pages while a fresh bottom cursor exists.
- **One transaction per mutation.** `merge`, `markRemoved` and `toggleCategory` read
  and write inside a single IndexedDB `readwrite` transaction using request-callback
  chaining. A failed `open()` is no longer cached.
- **Background owns category writes.** Categories are upserted/deleted individually and
  post category toggles are atomic deltas in the background service, which serializes
  all archive requests. Content subscribes to `chrome.storage` changes and a
  `BroadcastChannel` signal (not payloads) to refresh other tabs.
- **Identity and failure metadata.** An exception during a source sync records that
  source `complete: false` with `lastError`; cancellations do the same without an error.
  Embedded first-page ids count as seen for the source's first complete sync.
- **Storage failures and partial data (second review pass).** Category storage
  helpers reject instead of swallowing errors; the background queue turns them into
  `ok: false`. Non-tombstone entries that fail to parse report their readable
  `rest_id`s so they stay "seen", and anonymous unreadable entries make the run
  incomplete. GraphQL field errors alongside a usable timeline still archive the page
  but keep the run incomplete. `markRemoved` receives the sync start time and skips
  posts whose source was seen at or after it, protecting overlapping tab syncs. The
  seroval `Reader.string()` bounds-checks `\u{...}` escapes like `readJsString`.
- **Sync metadata ownership and split stream parts (third review pass).** Sync metadata
  updates are per-source requests (`sync:set-source`) on the serialized background
  service, which merges them into the latest stored `SyncMeta`; the sync-meta storage
  helpers reject on errors like the category helpers. `inspectTsrScripts` again passes
  every script that may define references (`$_TSR`, `$R[0]`, `$R=>`) to the shared
  reader, while the reader skips strings/comments and prefers the first router value.
- **Content preservation and parsing.** A tombstoned quoted post keeps its archived
  copy; entity indices are converted from code points to UTF-16 before slicing; HTML
  entities are decoded once; only `http`/`https` URLs are kept; createdAt is bounded to
  the JS Date range; the seroval reader skips strings/comments when finding the router
  and tolerates valid JS quote escapes and invalid unicode escapes.
- **Inputs and UI edges.** Runtime validation checks the full `PostContent` and
  `Category` shapes. `Enter` on a control is left alone; clicks inside a popover do not
  act on the card; Escape in search only clears; Cmd/Ctrl+K closes a dialog and focuses
  search; the sidebar shows a failed first sync; a rejected category upsert keeps the
  dialog open.

## Bookmarks-only amendment (2026-12-23)

The original combined Bookmarks and Likes syncs. The product owner then required a
clean bookmarks-only archive and asked for no unnecessary pressure on X. The design
was therefore narrowed rather than filtered in the UI:

- `SourceId` is only `"bookmarks"`. The bridge allows only `BookmarkTimeline` and
  `/i/history`; `timelineSource()` rejects every other timeline shape as a fetchable
  source. Likes are neither fetched nor stored.
- The background runs a one-time `archive:prune-legacy` cleanup on startup (guarded by
  `memento:pruned-likes-v1`): likes-only records are deleted, legacy likes state is
  stripped from bookmarked posts, and stored sync metadata is rewritten bookmarks-only.
- Sync is seeded from the History page already embedded in the page. Its post ids and
  bottom cursor replace the first GraphQL request; only later pages are fetched. Auto
  sync is hourly rather than five-minute, still with the 350ms page pause and one retry.
- Rendering is windowed: the feed mounts 60 cards at a time and loads more as the
  scroll sentinel approaches. Derived posts cache lowercased search text and link
  hosts, and facet counting parses search terms once per pass.

## Apps-first sidebar amendment (2026-12-23)

The sidebar groups categories as **Apps & projects first**, then Go-to, then Basics,
then Topics. App shelves use the owner's proper product names grounded in each
product's own docs: Selegic CRM (entities/fields/layouts, records, reporting, flows,
CPQ, extension SDK), Doc Gen (templates to DOCX/PDF via web, API, or Salesforce
embed), Selegic Web (static marketing site), Selegic Internal (internal time
tracking), plus public projects Relic, Memento, Paperless, and cf-ci. App
classification follows apps-before-pinned grouping, so CRM lives in Apps even though
it is also a daily driver. Category editing moved from a pencil button to a
right-click context menu (Edit, Pin/Unpin, Filter), and sidebar groups collapse with
persisted state in `memento:settings`.
