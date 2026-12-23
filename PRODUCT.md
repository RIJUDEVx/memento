# Memento product

Memento is a Chrome extension that archives a person's X Bookmarks at
`x.com/i/history` on their own device, and gives them categories, search and filters
to find those posts again. It intentionally does not archive Likes.

## Who it's for

People who use Bookmarks as a reading list or memory aid. They keep saving
posts they want to revisit, and they have felt the small loss when a post they saved is
deleted by its author, unbookmarked, or simply impossible to find among hundreds of
saved items. They use X in a desktop browser and want a tool that works where they
already are, without another account or a cloud.

## The problem

X's History page is a paginated chronological list. Two things make it a weak archive:

1. **It is only a pointer.** A bookmark or like is a reference to a live post. If the
   post is removed, or the list entry disappears, the item is gone from History and
   there is no export to recover it.
2. **It does not organize.** Finding a saved post means scrolling and remembering a
   phrase. There are no labels, folders or filters in X's web History.

Rebuilding that experience in an extension raises the usual risks: reading someone's
credentials, calling X's API with a token, shipping data to a server, or letting a
page script interfere with the UI. Memento refuses all of them.

## Principles

1. **Local first.** The archive lives in extension-owned IndexedDB; categories and sync
   state live in `chrome.storage.local`. Nothing is sent anywhere except read-only X
   requests for the person's own History.
2. **Never require a token or new login.** Memento runs in the page the person is
   already signed in to. Sync uses that existing X session through the page world, with
   the same public web client bearer and CSRF cookie the page itself uses, read at call
   time and never stored.
3. **Archiving is append-friendly.** Content fields update (a post can be edited or its
   counts change), but manual categories, hidden auto-categories, first-seen time and
   removal history are preserved.
4. **Removal is information, not deletion.** A post missing from a complete sync is
   marked removed from Bookmarks and kept. Its text remains readable and searchable.
5. **Categories are cheap to try.** Rules are declarative and evaluated against the
   archive as you type and on every render, so changing a rule re-sorts every existing
   post. Manual choices always override rules for that post.
6. **A calm reading surface.** Memento looks like a quiet reading app, not a dashboard.
   Neutral surfaces, one accent, color only where the person chose it.

## Current scope

- Replaces `x.com/i/history` with a Shadow DOM React app.
- Archives Bookmarks only: author, text (including note tweets), quoted post,
  links, media metadata, timestamps and engagement counts.
- Syncs every Bookmarks page automatically when stale or on demand (reusing the
  page's embedded first page); marks posts no longer bookmarked after a complete sync;
  clears the mark if a post reappears.
- Categories with keywords, author and domain rules; manual assignment/removal; color
  and edit; live match preview.
- Source, category, search, author, media and removed filters; four sort orders;
  faceted counts; keyboard navigation.
- Clicking the toolbar icon opens a popup with an Enable Memento switch (stored in
  `chrome.storage.local`) and an Open Bookmarks shortcut. Turning it off restores X's
  own History page immediately; no reload is needed.

## Non-goals

- No server, account system, sync across devices, telemetry or analytics.
- No X password, API token, OAuth flow or credential storage.
- No reading of Likes, other timelines or X pages beyond Bookmarks.
- No downloading of image or video files in v1 (metadata and links are stored).
- No public sharing or publishing of archived posts.

## Roadmap

- Optional local media snapshots (photos and video posters) stored in IndexedDB.
- Import from an X data archive export for history older than the live lists.
- Export/import of the archive as a JSON file.
- Saved views combining category, search and filters.
