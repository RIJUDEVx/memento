# Memento design system

## Intent

Memento is a reading room for posts someone saved. The categories are the shelves; the
feed is the table. The interface should make it obvious where you are, what is in the
current view, and how many posts each click would show, without turning into a dense
analytics dashboard.

The canvas follows the OS color scheme through CSS `light-dark()`: warm paper in light
mode, near-black ink in dark mode. One indigo accent marks primary actions and focus.
Category colors come from a fixed ten-color palette and are used only on dots, chips
and swatches.

## Regions

- **Sidebar (256px).** Brand, **Bookmarks** view (All bookmarks), then **Categories**
  grouped as **Apps & projects** first (by proper name: CRM, Doc Gen, Selegic Web,
  Selegic Internal, Relic, Memento, Paperless, cf-ci, and the other own projects),
  then **Go-to** (pinned:
  CRM & Sales, Code Review, Docs & Writing, Performance, Optimization by default),
  **Basics** (the fixed eight plus Uncategorized), and **Topics** (alphabetical). Each row is the edit pencil at
  the left edge, then a color dot, name and count at the right. Floating scroll-to-top
  and scroll-to-bottom buttons sit at the lower right of the feed while scrolling. Footer carries the last sync time, whether the last sync needs attention,
  shortcut hints and "Stored on this device only".
- **Top area.** Heading with the active category (or "All posts" / "Uncategorized")
  and post count; an edit button when a category is the active view.
  One control row: search box, Author / Media / Sort selects, Removed toggle, Clear
  filters when any facet filter is active, and Sync / Stop.
- **Sync strip.** Appears under the toolbar only while a sync is running. Shows the
  current page number and found count with an indeterminate bar.
- **Feed.** Single-column cards capped at 860px wide, virtualized with TanStack
  Virtual: only the visible cards plus an overscan of dynamic-height rows are mounted,
  with measured heights kept per post. Each mounted card is the complete post; there is
  no separate detail pane, because the archived post is the unit of reading.

Below 900px the sidebar becomes a horizontal scroll strip at the top and the feed
scrolls underneath.

## Post card

One card answers: who wrote it, when, where it was saved from, what it says, what it
quotes or links to, and where it is filed.

- **Header:** avatar, display name, verified mark when known, `@handle` (click filters
  the archive by that author), relative time with full timestamp in the title, a
  "Bookmarked" pill (dashed with "removed" when the post is no longer in Bookmarks),
  and a "No longer in your Bookmarks" pill when removed. Copy-link icon button at the
  far right; the footer keeps the Open on X link.
- **Body:** post text with expanded URLs turned into links. Long text collapses behind
  an X-style **Show more / Show less** (6 lines for posts, 3 for quoted posts) with the
  post language and automatic text direction. A compact quoted-post card follows when
  present. Media uses X-style 1–4 layouts (single media keeps its stored aspect ratio,
  clamped; three items span the first cell tall; overflow collapses into a `+N` tile;
  videos/GIFs show a play badge, kind badge and duration) and opens an in-app gallery
  viewer on click. Up to three link chips show, with `+N more` expanding the rest.
  Images and posters are lazy-loaded without a referrer.
- **Footer:** category chips (colored dot, name, remove ×), a dashed **+ Category**
  button that opens the category popover, engagement counts from the last sync
  (replies, reposts, likes), and an **Open on X** link.
- Selecting a card (click or `j`/`k`) gives it an accent border and soft ring, and
  scrolls it into view. Double-click opens the post on X.

## Sidebar counts

Counts are faceted: each count respects every active filter _except_ the one it
represents. So while viewing Uncategorized, the Bookmarks count tells you how many
uncategorized posts are bookmarked; while viewing Design, the Bookmarks count tells
you how many Design posts are bookmarked. `All posts` shows the whole archive count.

## Category dialog and popover

- **Category dialog** (glass-style solid overlay, centered near the top): name, a row
  of ten color swatches, an optional auto-sort rules fieldset with Keywords, Authors
  and Domains inputs, and a live preview line ("Matches 5 of 10 archived posts right
  now."). Create mode has Cancel / Create; edit mode adds Delete with a second-step
  "Confirm delete".
- **Post category popover** (anchored to the + Category chip): a checklist of
  categories, an `auto` tag when the current match comes from rules, and a "New
  category" action that opens the dialog attached to that post so saving assigns it.
- Both are built on `@ui-sdk/react` Dialog and Popover for focus management, dismissal
  and top-layer placement; only their visuals are ours.

## Tokens and styling

`src/styles/app.css` defines every token on `.memento-root`: backgrounds, surfaces,
borders, text tiers, accent, danger, category colors, radii and font stacks. The
palette uses `light-dark()` and `color-scheme: light dark`. All rules are scoped under
`.memento-root` or the UI SDK data attributes; nothing is injected into the page except
the minimal host stylesheet in `src/lib/host.ts` that hides X's page on History.

Typography: Inter Variable for interface and post text (Geist Mono for counts, keyboard
keys and durations). Body text is 14–14.5px with generous line height; post text is
pre-wrapped and breaks long words.

## Motion

Motion is limited to 120–220ms easing on hover, focus rings and popovers, a 0.8s
spinner, a 1.4s indeterminate sync bar, and a short slide-in for toasts. No state or
meaning depends on an animation, and `prefers-reduced-motion: reduce` collapses every
animation and transition to near zero duration.
