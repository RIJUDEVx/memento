# Memento

[![CI](https://github.com/RIJUDEVx/memento/actions/workflows/ci.yml/badge.svg)](https://github.com/RIJUDEVx/memento/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**Keep your X (Twitter) Bookmarks.** Memento is a local-first Chrome extension (Manifest V3)
that archives only your Bookmarks from [x.com/i/history](https://x.com/i/history) on your own
device, so they stay readable after they are deleted or unbookmarked from X. It adds
rules-based categories, manual shelves, instant filters, a cinema media viewer, storage
analytics, and a read-only MCP server so local AI agents can search your bookmarks. Likes are
never fetched, stored or shown.

| Light                                                 | Dark                                                |
| ----------------------------------------------------- | --------------------------------------------------- |
| ![Memento in light mode](docs/screenshots/light.webp) | ![Memento in dark mode](docs/screenshots/dark.webp) |

No account, no backend, no telemetry. Memento runs only on `x.com` (and `twitter.com`),
uses the X session already in your browser, and keeps everything in local browser storage.

## Why Memento

- **Posts outlive the list.** A bookmark is a pointer until the post is unbookmarked
  or deleted. Memento stores a copy of the post — author, text, quoted post, links,
  media metadata and engagement counts — the first time it sees it. A later sync that
  no longer finds a post marks it **removed** instead of dropping it.
- **Categories that sort themselves.** A category can have keywords, authors and link
  domains. Any match files a post automatically, including quoted text and authors.
  You can also add or remove any post by hand; manual choices win over rules.
- **Built for getting through a list.** A category rail with live counts, full-text
  search across text and links, author and media filters, a removed-only view, sort
  options and single-key keyboard navigation. The feed is virtualized (only the
  visible cards and a small overscan are in the DOM), so a 10k-post archive scrolls
  like a short one.
- **Local by construction.** The archive lives in IndexedDB on the extension's own
  origin, categories in `chrome.storage.local`, and nothing is sent anywhere except
  read-only requests to X for your own History. Click the toolbar icon for a popup
  with an **Enable Memento** switch and an Open Bookmarks shortcut; turning it off
  immediately restores X's own History page.

## What it does today

- **Takes over History.** Opening `x.com/i/history` hides
  X's page and renders Memento in a Shadow DOM. Other X pages are untouched; X's own
  client-side navigation is followed so Memento only appears on History.
- **Syncs your Bookmarks incrementally.** Memento reads the first page X already embedded in
  the page and, in normal **quick sync** mode, stops as soon as it reaches posts already in
  your archive. Use **Sync ▾ → Full sync (check all & removals)** to walk the full list and
  detect removed bookmarks. It never requests Likes or any other timeline.
- **Per-tab view switch.** An X-style corner button at the bottom right smoothly switches the
  current tab between Memento and X's native History page without changing the global toggle
  in the popup or losing your scroll position.
- **Cinema media viewer.** Videos, GIFs, and images open in a full-viewport stage at exact
  aspect ratio (landscape and portrait), with photo click/`Z` zoom, looping muted GIFs,
  multi-item arrows and thumbnail strip, `Space`/`M`/`F`/`←`/`→`/`Esc` controls, and a
  poster fallback when a video fails to load.
- **Storage & archive analytics.** Click **Storage & analytics** in the sidebar footer to
  inspect your real extension-origin quota (`navigator.storage.estimate` +
  `chrome.storage.local`), byte breakdown by text/quotes/media metadata/links/categories,
  monthly bookmark volume, top categories/authors/domains, and largest stored posts.
- **Read-only MCP server & WebMCP console.** Let local AI agents (Claude Code, Codex,
  OpenCode, Antigravity, T3 Code, etc.) browse, search, relate, export, and analyze your
  bookmarks with **8 strictly read-only tools** (no write paths):
  - `memento_stats`, `memento_storage_analytics`, `memento_search_posts`,
    `memento_get_post`, `memento_list_categories`, `memento_list_domains`,
    `memento_find_similar` (local lexical + domain/author similarity), and
    `memento_export_digest` (Markdown or JSON).
  - Connect live via Chrome Native Messaging + a same-user Unix socket
    (`~/.memento/agent.sock`, mode `0600`) with zero network ports, or read offline from an
    exported JSON snapshot (`~/.memento/snapshot.json` or `--snapshot <path>`).
  - Extension-origin `agent.html` also registers the same read-only tools on WebMCP
    (`document.modelContext`) when supported by the browser, and includes an interactive Agent
    Console with a grouped tool rail, visual form/JSON parameter builder, one-click presets,
    structured result views (with drill-downs, Markdown/JSON toggle, copy and save), inline
    MCP setup snippets, and session run history.
  - Export or copy the current filtered view as Markdown or JSON straight from the **Agent**
    menu in the toolbar.
- **Survives removal.** After a complete Bookmarks sync, any archived post that no
  longer appears in Bookmarks gets `removed`. It stays in the archive, keeps its text
  and categories, and is reachable through the **Removed** filter. If a post reappears
  later, the removal mark clears. Failed, cancelled, unrecognised, error-bearing or
  looping responses never count as complete; entries Memento cannot parse still protect
  their post when their id is readable, and an unreadable entry leaves the run
  incomplete. The embedded first page seeds the sync (ids and cursor), so it is not fetched again,
  and a post another tab saved while a sync was running is never marked removed by that
  older run. A deleted quoted post keeps the copy archived earlier.
- **Categorizes.** The sidebar groups shelves into **Go-to** (pinned favorites:
  CRM & Sales, Code Review, Docs & Writing, Performance, Optimization by default),
  **Basics**, **Apps & projects**, and **Topics**. Create named, colored categories
  with optional auto-sort rules:
  - **Keywords** — comma-separated, case-insensitive, matched against the post and any
    quoted text (`design` also matches `designer`).
  - **Authors** — handles with or without `@`, matched against the author and quoted
    author.
  - **Domains** — matched against links in the post and quoted post, including
    subdomains (`github.com` matches `docs.github.com`).
  - Rules are OR-ed: any match files the post. Removing an auto-assigned category from
    one post hides it for that post only. The category dialog previews how many archived
    posts match as you type.
- **Filters and sorts.** Category or Uncategorized, search, author, media type (has
  media, video/GIF, photo, links, text only), removed only, and sort by newest, oldest,
  recently archived or most liked. Sidebar counts respect the other active filters.
- **Keyboard-first.** `/` or `⌘K`/`Ctrl+K` focuses search, `j`/`k` or arrow keys move
  through posts, `c` opens the new-category dialog (attached to the selected post when
  there is one), `o` or `Enter` opens the selected post on X, `Esc` clears the current
  input/selection or closes a popup.
- **Reads well in both themes.** Surfaces follow your OS with CSS `light-dark()`;
  Inter and Geist Mono are bundled, so nothing is fetched from a font CDN.
- **Safe with several tabs open.** Category changes and per-post category toggles are
  applied as single deltas by the background worker, serialized there and written in one
  IndexedDB transaction. Other History tabs pick up category changes from
  `chrome.storage`, refresh posts from the archive when notified, and never overwrite
  each other's edits.

## Tech stack

| Concern             | Choice                                                                       |
| ------------------- | ---------------------------------------------------------------------------- |
| Extension framework | WXT 0.21 (Manifest V3)                                                       |
| UI                  | React 19, `@ui-sdk/react`/`@ui-sdk/core` (dialog, popover), TanStack Virtual |
| Icons               | Hugeicons (`@hugeicons/core-free-icons`)                                     |
| Styling isolation   | WXT `createShadowRootUi` (Shadow DOM)                                        |
| Archive storage     | IndexedDB on the extension origin, owned by the background worker            |
| Settings storage    | `chrome.storage.local` for categories and sync metadata                      |
| Data source         | X's TanStack Start stream, then `api.x.com` GraphQL History timelines        |
| Fonts               | Inter and Geist Mono, bundled via Fontsource                                 |
| Tooling             | Bun (`bun lint`, `bun fmt`, `bun test`), oxlint, TypeScript, Husky           |

## Getting started

```bash
pnpm install          # install dependencies (the one pnpm command)
bun run build         # production build -> .output/chrome-mv3
```

Load the unpacked extension:

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Choose **Load unpacked** and select `.output/chrome-mv3`.
3. Open [x.com/i/history](https://x.com/i/history) while signed in to X. Memento
   replaces the page, archives your first page immediately and syncs the rest.

Clicking the extension's toolbar icon opens `https://x.com/i/history` in a new tab.
For live reload during development use `bun run dev`; WXT rebuilds into
`.output/chrome-mv3`.

### Preview harness

The production build also contains an unlisted `preview.html` page with synthetic demo
data (no X session needed) for working on the UI or taking screenshots:

```
chrome-extension://<extension-id>/preview.html
chrome-extension://<extension-id>/preview.html?empty=1   # empty onboarding state
```

It is not linked from the manifest; find the extension id on `chrome://extensions`.

## Commands

```bash
bun lint              # oxlint
bun fmt               # format the repo (never touches .agents / .claude)
bun fmt --check       # CI-style formatting check
bun test              # unit tests (bun:test)
bun run typecheck     # TypeScript, strict
bun run check         # lint + format check + typecheck
bun run build         # production build -> .output/chrome-mv3
bun run zip           # package for the Chrome Web Store
bun run mcp           # run the read-only stdio MCP server (live socket or snapshot)
bun run mcp:install -- --ext-id <extension-id> [--hosts-dir <dir>]  # install native host
```

The pre-commit hook runs `bun fmt --staged` and `bun lint`. CI runs
`bun run check`, `bun test` and `bun run build` on every pull request.

## Project layout

```
mcp/
  memento-mcp.ts      # read-only stdio JSON-RPC 2.0 MCP server (live socket + snapshot mode)
  native-host.ts      # Chrome Native Messaging <-> ~/.memento/agent.sock bridge
  install.ts          # installs native host manifest for Chromium browsers
  protocol.ts         # Native Messaging length-prefixed framing and default paths
src/
  entrypoints/
    bridge.content.ts # MAIN world: captures X's stream scripts, relays History fetches
    content.tsx       # isolated world: owns the page takeover and mounts React in shadow DOM
    background.ts     # IndexedDB archive service, read-only agent bridge, storage stats
    agent.html        # unlisted extension-origin Agent console & WebMCP host
    preview.html      # unlisted demo harness page
  agent/              # Agent Console entrypoint (WebMCP + interactive tool runner)
  components/         # App, Sidebar, Toolbar, PostList, PostCard, PostCategoryMenu,
                      # CategoryDialog, AgentDialog, AnalyticsDialog, MediaGrid,
                      # MediaLightbox, RichText, Toast, Icon, BrandMark
  ui/                 # thin wrappers over @ui-sdk/react Dialog, Menu and Popover
  lib/
    types.ts          # domain shapes (Post, Category, ArchiveQuery, sync state)
    timeline.ts       # X GraphQL tweet/timeline parser
    tsr.ts            # safe reader for X's seroval stream (no eval)
    categorize.ts     # rule matching, filtering, facets, sorting
    archive.ts        # pure merge + removal logic
    archive-db.ts     # IndexedDB adapter (background only)
    archive-service.ts / archive-client.ts  # validated runtime messages
    agent-tools.ts    # 8 pure read-only agent tools, similarity, digest export
    agent-bridge.ts   # opt-in Native Messaging bridge (background only, read-only)
    analytics.ts      # storage byte breakdown and archive analytics
    bridge.ts / bridge-client.ts             # MAIN <-> isolated message protocol
    controller.ts     # sync orchestration, categories, filters, media viewer, dialogs
    app-store.ts      # tiny external store for useSyncExternalStore
    storage.ts        # chrome.storage.local categories, settings, sync metadata & quota
    host.ts           # early host CSS and page-detach helpers
    host-toggle.ts    # X-style floating bottom-right corner view switch
    shortcuts.ts      # keyboard shortcuts
    format.ts         # dates, durations, bytes, compact numbers, display image URLs
  styles/             # fonts and the full shadow-DOM stylesheet
  preview/            # synthetic demo data + preview bootstrap
public/icon/          # extension icons
tests/                # bun:test unit tests
docs/                 # screenshots used in this README
.agents/docs/         # agent-facing repo docs (domain, issue tracker, labels)
.knowledge/adr/       # architecture decision records
```

## How it works

X's History pages are TanStack Start pages. They carry a first page of GraphQL data in
inline seroval stream scripts and then fetch more through `api.x.com/graphql`. The
extension is split across two worlds:

1. **`bridge.content.ts` (MAIN world, `document_start`)** keeps a reference to X's
   inline stream scripts as they are inserted (X deletes them after running), reads the
   the `BookmarkTimeline` descriptor and first-page payloads without running
   any code, and watches client-side navigation. It answers two messages from the UI:
   fetch the next GraphQL page, or fetch `/i/history` HTML and read its embedded descriptor. GraphQL calls go to the
   fixed `api.x.com` endpoint for the one allowed operation using the page's existing session cookie and the same public
   web bearer and CSRF token the page uses. Nothing is stored from those requests.
2. **`content.tsx` (isolated world)** mounts the React app in a Shadow Root and
   registers the bridge protocol. On `/i/history` it hides X's page before first paint
   with a tiny host stylesheet, waits for the document, then hands control to the
   controller.
3. **`controller.ts`** hydrates from the background archive, ingests the embedded
   first page, seeds that page's ids and next cursor into the sync, and runs
   `syncSource()` for Bookmarks only. Parsed tweets go to the background worker in
   batches; the worker merges them with IndexedDB, preserving manual categories and
   removal state.
4. **`background.ts`** runs the only archive service that touches IndexedDB. It
   validates every message and serializes `all`, `merge`, `mark-removed`,
   `toggle-category`, per-source (Bookmarks) sync metadata updates and the category
   `upsert`/`delete` read-modify-write on `chrome.storage.local`. Each database mutation
   reads and writes inside one readwrite transaction, and storage failures are reported
   back instead of being swallowed, so concurrent merges, syncs and category clicks
   never overwrite each other with stale copies.

Removal is only marked after a **complete** pagination pass. A failed or cancelled sync
never marks anything removed; the post's `lastError` is shown in the sidebar and on the
next Sync.

### What is stored where

| Data                                             | Location                                                                  |
| ------------------------------------------------ | ------------------------------------------------------------------------- |
| Archived posts and their manual category state   | IndexedDB `memento-archive`, object store `posts` (extension origin)      |
| Categories and their rules                       | `chrome.storage.local` key `memento:categories`                           |
| Enable/disable switch                            | `chrome.storage.local` key `memento:settings` (`{ enabled }`, default on) |
| Last attempt / success / completeness per source | `chrome.storage.local` key `memento:sync`                                 |

## Privacy and limitations

- **Local only.** No analytics, no remote code, no accounts, no backend. The only
  network traffic is to X: the page itself and the History GraphQL queries made with
  the session you already have.
- **Media links, not media files (v1).** Memento archives post text, quoted posts,
  authors, links and media metadata (URLs, posters, alt text), but does not download
  image or video bytes. Text stays readable after removal; media loads from X's CDN
  while X still serves it. Local media snapshots are a natural next step.
- **Bookmarks are the scope.** Memento archives only posts from the Bookmarks list on
  `x.com/i/history`; it does not fetch or store Likes, other timelines or search
  results. Existing archives from the one-time combined build are pruned on upgrade:
  likes-only posts are deleted and leftover likes source state is stripped from posts
  that are also bookmarked.
- **X can change.** X's internal GraphQL shape is read from the page; if X changes its
  fields or operation names, parsing or sync can break until updated. The reader and
  parser are covered by unit tests and a live page capture path.
- **Clear local data** by removing the extension or clearing its site data in Chrome.

## Contributing

Start with [CONTRIBUTING.md](CONTRIBUTING.md), the coding rules in
[CODING_STANDARDS.md](CODING_STANDARDS.md) and the agent guide in [AGENTS.md](AGENTS.md).
For product and design intent see [PRODUCT.md](PRODUCT.md), [DESIGN.md](DESIGN.md) and
[FEATURES.md](FEATURES.md); terms are defined in [GLOSSARY.md](GLOSSARY.md). Report
security issues privately as described in [SECURITY.md](SECURITY.md).

## License

MIT — see [LICENSE](LICENSE).
