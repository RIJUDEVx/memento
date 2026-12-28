# Memento feature contract

Every control and what it does. Layout intent is in [DESIGN.md](DESIGN.md); data and
sync behaviour are summarised here and detailed in [README.md](README.md) and
[AGENTS.md](AGENTS.md).

## Page takeover

| Area                    | Behaviour                                                                                                                                                                  |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `x.com/i/history`       | Hides X's page before first paint and mounts Memento in a Shadow Root (also `twitter.com`).                                                                                |
| `x.com/i/history/likes` | Left untouched. Memento is Bookmarks-only and does not take over the Likes page.                                                                                           |
| Other X pages           | Untouched. WXT host styles are removed and the shadow host is detached when client-side navigation leaves History; it is reattached when navigation returns.               |
| Toolbar icon            | Opens the Memento popup (on/off switch + Open Bookmarks).                                                                                                                  |
| Popup                   | **Enable Memento** turns the takeover on/off everywhere. Off removes Memento and restores X's own page without reloading; the setting (`memento:settings`) defaults to on. |

| Scroll buttons | Floating buttons at the lower right appear while scrolling: jump to the top or bottom of the feed. Switching category, search, author, media or sort resets the feed to the top. Uncategorized is hidden when its count is zero. |

## Sync

| Control / event     | Behaviour                                                                                                                                                                                                                                                                                             |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auto sync           | Runs after hydration when the archive is empty or the last complete Bookmarks success is over an hour ago.                                                                                                                                                                                            |
| **Sync** button     | Runs a full Bookmarks sync (Likes are never fetched). Shows **Stop** while running.                                                                                                                                                                                                                   |
| Page fetch          | Reads the embedded `BookmarkTimeline` query from the page stream, reuses its first page as the sync seed, then paginates only the remaining pages from its cursor with the session cookie, public web bearer and `ct0` CSRF token. 350ms between fetched pages; one retry on 429/5xx.                 |     |
| Embedded first page | The payload already in the page stream is merged immediately, so the first page is in the archive even if a later request fails. Its post ids and next cursor seed the sync, so the first page is not fetched again.                                                                                  |
| Staged writes       | Each page is normalized and merged into IndexedDB through the background worker; the UI updates as pages arrive.                                                                                                                                                                                      |
| Complete pass       | After a complete recognized pagination (matching source, terminal cursor, no cycle), posts not seen get `removedAt`. Posts seen again clear it.                                                                                                                                                       |
| Partial pass        | On error, unknown shape, wrong list, cursor cycle, GraphQL field errors alongside usable data, unreadable entries, cancellation or page cap nothing is marked removed; usable data is still archived and the Bookmarks `lastError` is stored and shown as "last sync incomplete" / "needs attention". |
| Progress            | Toolbar button shows Stop; sync strip shows current source, page and found count; sidebar footer shows the latest sync time or running state.                                                                                                                                                         |
| Toast               | Success: "History synced — N posts archived". Failure: plain-language reason (signed out, rate limited, endpoint changed, network).                                                                                                                                                                   |

## Sidebar

| Control               | Behaviour                                                                                                                                                                                                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| All posts             | Clears the category filter; keeps search and facet filters.                                                                                                                                                                                                               |
| All bookmarks         | Shows every archived bookmark, including removed ones (filter with **Removed**).                                                                                                                                                                                          |
| Uncategorized         | Shows posts whose effective categories are empty.                                                                                                                                                                                                                         |
| Category rows         | Grouped as Go-to (pinned, via the dialog checkbox), Basics (fixed order, Uncategorized first), Apps & projects (alphabetical), then Topics (alphabetical). Each row shows color dot, name and faceted count; the edit pencil sits at the left of the row, before the dot. |
| + (heading)           | Opens the new-category dialog.                                                                                                                                                                                                                                            |
| Footer                | Last sync time, warning if the last sync had an error, shortcut hints, local-only note.                                                                                                                                                                                   |
| Empty categories hint | Explains rules when no categories exist.                                                                                                                                                                                                                                  |

## Toolbar

| Control       | Behaviour                                                                                                                                                                                                                                                                                                                                             |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Heading       | Active category name, or "All posts" / "Uncategorized"; edit button for an active category; post count and search phrase; "last sync incomplete" warning.                                                                                                                                                                                             |
| Search        | Case-insensitive; terms are AND-ed and served from a cached inverted + trigram index with match highlighting. Short terms (≤ 3 chars), `#tags`, and `"quoted phrases"` match whole words (camelCase aware, e.g. `BloodUI`); `@handles` match prefixes; longer terms match substrings. Supports `-negation` and `from:`, `domain:`/`site:`, `has:media | video | image | links | quote`, and `is:removed | active`. Searches author name/handle, post text, quoted author/text, media alt text, link URLs and display URLs. `/`or`⌘K`/`Ctrl+K` focuses it. Clear button or Esc clears. |
| Author        | Limits to one author handle; options show name, handle and count of posts matching other filters.                                                                                                                                                                                                                                                     |
| Media         | All media / Has media / Video or GIF / Photo / Has links / Text only.                                                                                                                                                                                                                                                                                 |
| Sort          | Newest first (default), Oldest first, Recently archived (first seen), Most liked (likes + reposts), Best match (relevance when searching).                                                                                                                                                                                                            |
| Removed       | Toggle: only posts no longer in your Bookmarks.                                                                                                                                                                                                                                                                                                       |
| Clear filters | Resets search, author, media and Removed. Source and category stay.                                                                                                                                                                                                                                                                                   |
| Sync / Stop   | Starts or cancels sync.                                                                                                                                                                                                                                                                                                                               |

## Post card

| Element                | Behaviour                                                                                                                                                                                                         |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Author / avatar / name | Link to the profile on X in a new tab.                                                                                                                                                                            |
| Relative time          | Compact `3h` style; full localized date and time on hover.                                                                                                                                                        |
| Bookmarked pill        | "Bookmarked"; dashed with "removed" when the post is no longer bookmarked.                                                                                                                                        |     |
| Removed pill           | "No longer on your History" when the post is no longer in Bookmarks.                                                                                                                                              |
| Text                   | Long posts collapse behind Show more / Show less. Expanded t.co links, linked URLs; URLs are shortened for display and open externally.                                                                           |
| Quoted card            | Quoted author, time, text and first four media items.                                                                                                                                                             |
| Media grid             | Up to four items; image or video poster links open an in-app gallery viewer (Prev/Next, arrow keys, Esc to close); play badge and duration for videos/GIFs; `+N` tile for overflow.                               |
| Link chips             | Up to three expanded link domains, opening externally.                                                                                                                                                            |
| Category chips         | Colored chip per effective category; × removes it for this post (adds to hidden overrides, removes manual assignment).                                                                                            |
| Category button        | Opens the post category popover.                                                                                                                                                                                  |
| Metrics                | Replies, reposts, likes, bookmarks and views at last capture, with full counts in tooltips.                                                                                                                       |
| Open on X              | Links to `https://x.com/<handle>/status/<id>`.                                                                                                                                                                    |
| Click / double click   | Click selects (or deselects) the card; double-click opens the post on X. The feed is virtualized: only visible cards (plus overscan) are mounted, and keyboard selection scrolls the window to the selected post. |

## Category dialog

| Element                      | Behaviour                                                                                                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Name                         | Required (60 chars). Create button disabled while empty.                                                                                                                       |
| Color                        | Ten swatches; selected state is visible and announced with `aria-pressed`. New categories start on the next palette color.                                                     |
| Keywords / Authors / Domains | Comma- or newline-separated; normalized to lowercase; authors drop `@`; domains drop scheme, `www.` and path.                                                                  |
| Live preview                 | While rules exist: number of archived posts matching them right now. With no rules, explains manual assignment (and shows manual count when editing).                          |
| Create / Save                | Persists categories to `chrome.storage.local`, re-evaluates rules for every post immediately. If opened from a post's popover, the new category is also assigned to that post. |
| Delete                       | Edit mode only; first click asks to confirm, second click deletes and leaves posts intact.                                                                                     |
| Dismissal                    | Esc, backdrop click or close button.                                                                                                                                           |

## Keyboard shortcuts

Ignored while typing in an input/select or while the category dialog is open, except
`⌘K`/`Ctrl+K` which always focuses search.

| Key                 | Action                                                                         |
| ------------------- | ------------------------------------------------------------------------------ |
| `/`, `⌘K`, `Ctrl+K` | Focus and select the search box.                                               |
| `j`, `↓`            | Select the next visible post (starts at the first).                            |
| `k`, `↑`            | Select the previous visible post.                                              |
| `o`, `Enter`        | Open the selected post on X (when a post is selected).                         |
| `c`                 | Open the new-category dialog; attaches to the selected post when there is one. |
| `Esc` (not typing)  | Deselect the selected post.                                                    |
