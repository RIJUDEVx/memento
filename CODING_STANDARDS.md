# Coding standards

The conventions for code in Memento. They describe what the codebase does today.
When a rule here disagrees with the toolchain, the toolchain wins and the doc is stale.

## TypeScript

- `strict` is on with `noUnusedLocals`, `noUnusedParameters` and
  `noFallthroughCasesInSwitch`. `bun run typecheck` must pass with no errors.
- Target ES2022, `moduleResolution: "Bundler"`. Avoid CommonJS-only APIs.
- Domain shapes live in `src/lib/types.ts`. Do not repeat them per component; import
  through the `@/` alias (relative imports only inside one directory).
- No `any`, `@ts-ignore` or lint suppressions. Model unknown data with `unknown` and
  narrow it (`isDict` in `timeline.ts`/`tsr.ts`).
- Parsers for X data are pure functions in `src/lib/timeline.ts` and `src/lib/tsr.ts`.
  Keep network and browser APIs out of them so they stay unit-testable.

## React 19

- **No direct `useEffect`.** Subscribe to the store with `useSyncExternalStore`
  (`useAppState`), derive lists with `useMemo`, handle interactions in event handlers
  and controller actions. Listeners that must attach to an element use a callback ref
  returning a cleanup (see `Toolbar`'s search ref).
- Components are presentational. Data fetching, persistence, parsing and category
  logic live in `src/lib/`.
- Render dynamic post text as React text nodes. Only URLs are turned into anchors by
  `RichText`; never inject post HTML and never use `dangerouslySetInnerHTML`.
- Lists are keyed by stable ids (post id, category id, entry id, source id).
- Dialogs and popovers come from `@ui-sdk/react` through the wrappers in `src/ui/`.
  Do not hand-roll `role="dialog"`, menu or listbox behaviour. Native `<select>` and
  `<input type="checkbox">` are fine and used as-is.

## Entrypoints and WXT

- Entrypoints live in `src/entrypoints/` and are discovered by filename:
  `content.tsx`, `bridge.content.ts`, `background.ts`, `preview.html`.
- `bridge.content.ts` runs in `world: "MAIN"` at `document_start` on all of x.com and
  Twitter. It captures X's stream scripts, follows history navigation and answers the
  UI's fetch messages. It must only fetch the two allowed GraphQL operations
  (`BookmarkTimeline`, `likesQuery`) on `api.x.com` and the two History routes on the
  current origin. Never turn it into a general fetch proxy.
- `content.tsx` runs in the isolated world at `document_start`. It only touches page
  styles through `src/lib/host.ts`, mounts React with `createShadowRootUi` into a
  `<memento-ui>` host, and talks to the bridge and background only through the typed
  message modules.
- `background.ts` is the only place that opens IndexedDB. It validates every runtime
  message with `isArchiveRequest` before calling `handleArchiveRequest`.

## Data and state

- **IndexedDB** (`archive-db.ts`) holds posts on the extension origin. Never open it
  from a content script or page context. Every mutation (`merge`, `markRemoved`,
  `toggleCategory`) reads and writes inside one readwrite transaction; do not split a
  read and a later write across transactions.
- **`chrome.storage.local`** holds categories (`memento:categories`) and sync metadata
  (`memento:sync`), always coerced on read (`storage.ts`). Category helpers reject on
  read/write errors (the background turns those into `ok: false`; content's hydrate
  shows a retryable error) so a failed read never saves an empty list over real data.
  Category changes are sent to the background as single upserts/deletes on the
  serialized archive service; tabs do not write the whole category array from local
  memory. Per-post category changes are
  deltas (`assigned: boolean`), applied atomically against the latest stored post.
- **Cross-tab updates.** Content subscribes to storage changes and to the
  `BroadcastChannel("memento-tabs")` `posts-changed` signal, then refreshes from the
  background; the channel carries notifications, not trusted data.
- `controller.ts` is the single place that orchestrates sync, category edits, query
  state, selection, dialogs and toasts. Components call controller methods and read
  `appStore`. `createController` takes its backend and bridge as arguments so tests and
  the preview can substitute in-memory adapters. Every per-source sync attempt and
  exception records its own `complete: false` + `lastError`, even when an error is
  thrown mid-run.
- Sync logic in `sync.ts` is pure with respect to its injected `fetchPage`. A run is
  complete only after a recognized timeline for the requested source reaches a
  terminal cursor; unknown shapes, wrong-list payloads, cursor cycles and unrecognised
  responses return `complete: false`. A usable page that arrives with GraphQL `errors`
  is still archived, but the run ends incomplete. Non-tombstone entries that fail to
  parse contribute their `rest_id` to seen ids when readable; otherwise the run ends
  incomplete. Removal is only requested after `result.complete` is true, receives the
  run's start time so newly seen posts from concurrent syncs are skipped, and ids from
  the embedded first page count as seen for the first complete sync of a source.
- Category rules are evaluated live by `categorize.ts`. Do not cache effective
  categories in storage; only manual/hidden ids are persisted per post.

## Styling and Shadow DOM

- The React app mounts in a Shadow Root named `memento-ui`. All styles live in
  `src/styles/app.css` scoped under tokens on `.memento-root`; nothing leaks out.
- Design tokens use `light-dark()` with `color-scheme: light dark`. Add new colors as
  tokens at the top of `app.css`, not as inline styles or per-component hex values.
- The only host-page styles are in `src/lib/host.ts` (hide X's page on History, early
  canvas background, and detach/reattach the host on navigation). Keep them minimal.
- UI SDK parts are styled from their `data-slot`/state attributes and wrappers in
  `src/ui/`. The runtime rules UI SDK would write to the document are re-declared in
  the `@layer ui-sdk` block of `app.css` so they work inside the shadow tree.
- Fonts are bundled through Fontsource in `src/styles/fonts.css`; no remote fonts or
  assets.
- Respect `prefers-reduced-motion` (animations collapse to near zero).

## Network, privacy and security

- The extension only talks to X: the page itself, History HTML routes it already owns,
  and the two GraphQL History operations on `api.x.com`. No other remote requests, no
  telemetry, no remote code.
- Do not persist cookies, CSRF tokens, bearer tokens or user ids. The bridge reads
  `ct0` from `document.cookie` at request time; the rest of the request uses X's public
  web bearer in memory.
- Never send archived content anywhere. Archived data stays in IndexedDB and
  `chrome.storage.local`.
- Message payloads crossing window or runtime boundaries are validated: `bridge.ts`
  restricts query names/ids/routes; `archive-service.ts` checks every request shape.
- Untrusted strings from X (text, URLs, image URLs) are rendered safely: text via
  React, URLs only as anchor `href` opened with `rel="noreferrer noopener"`. Images use
  `referrerPolicy="no-referrer"`.

## Naming and layout

- Components: `PascalCase.tsx` in `src/components/`, default-exporting a function named
  after the file.
- Library helpers: `camelCase.ts` in `src/lib/`, named exports. Pure logic in its own
  file (`categorize.ts`, `archive.ts`, `timeline.ts`, `tsr.ts`, `sync.ts`, `format.ts`).
- Tests: `<subject>.test.ts` in `tests/` using `bun:test`, testing public functions.
- Keep files single-purpose; add a file instead of growing a catch-all component.

## Toolchain

- Install dependencies with `pnpm install` (pinned in `package.json`). Everything else
  uses Bun (pinned in `mise.toml`).
- `bun lint` — oxlint (`.oxlintrc.json`).
- `bun fmt` — format; `bun fmt --check` for CI. Rules in `bunfig.toml`.
- `bun test` — unit tests.
- `bun run typecheck` — `tsc --noEmit`.
- `bun run check` — lint + format check + typecheck.
- `bun run build` — production build to `.output/chrome-mv3`.
- `.agents/` and `.claude/` are excluded from formatting and linting. Do not reformat
  them.
