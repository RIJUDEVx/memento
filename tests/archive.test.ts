import { describe, expect, test } from "bun:test";

import { markSourceRemoved, mergePost, mergePosts, sameContent } from "@/lib/archive";
import type { Post, PostContent } from "@/lib/types";

function content(overrides: Partial<PostContent> = {}): PostContent {
  return {
    id: "100",
    author: {
      id: "u1",
      name: "Ada",
      handle: "ada",
      avatarUrl: null,
      verified: false,
    },
    text: "Hello",
    createdAt: 1_700_000_000_000,
    lang: "en",
    media: [],
    links: [],
    quoted: null,
    metrics: null,
    ...overrides,
  };
}

describe("archive merging", () => {
  test("archives a new tweet under its source with manual state empty", () => {
    const post = mergePost(undefined, content(), "bookmarks", 1000);
    expect(post.sources).toEqual({
      bookmarks: { firstSeenAt: 1000, lastSeenAt: 1000, removedAt: null },
    });
    expect(post.manualCategories).toEqual([]);
    expect(post.hiddenCategories).toEqual([]);
    expect(post.firstSeenAt).toBe(1000);
    expect(post.lastSeenAt).toBe(1000);
  });

  test("updates content and lastSeenAt without losing manual categories or firstSeenAt", () => {
    const existing = mergePost(undefined, content(), "bookmarks", 1000);
    existing.manualCategories = ["cat-design"];
    existing.hiddenCategories = ["cat-ai"];
    const updated = mergePost(
      existing,
      content({
        text: "Edited text",
        metrics: { likes: 10, replies: 1, reposts: 2, bookmarks: 3, views: 4 },
      }),
      "bookmarks",
      2000,
    );
    expect(updated.text).toBe("Edited text");
    expect(updated.manualCategories).toEqual(["cat-design"]);
    expect(updated.hiddenCategories).toEqual(["cat-ai"]);
    expect(updated.firstSeenAt).toBe(1000);
    expect(updated.lastSeenAt).toBe(2000);
    expect(updated.sources.bookmarks).toEqual({
      firstSeenAt: 1000,
      lastSeenAt: 2000,
      removedAt: null,
    });
  });

  test("adds a second source while keeping the first", () => {
    const bookmarked = mergePost(undefined, content(), "bookmarks", 1000);
    const both = mergePost(bookmarked, content(), "likes", 2000);
    expect(both.sources.bookmarks).toEqual({
      firstSeenAt: 1000,
      lastSeenAt: 1000,
      removedAt: null,
    });
    expect(both.sources.likes).toEqual({ firstSeenAt: 2000, lastSeenAt: 2000, removedAt: null });
  });

  test("a tweet that reappears after removal becomes active again", () => {
    const post = mergePost(undefined, content(), "likes", 1000);
    const removed = markSourceRemoved([post], "likes", new Set(), 2000)[0];
    expect(removed.sources.likes?.removedAt).toBe(2000);
    const back = mergePost(removed, content(), "likes", 3000);
    expect(back.sources.likes).toEqual({ firstSeenAt: 1000, lastSeenAt: 3000, removedAt: null });
  });

  test("markSourceRemoved only touches unseen posts from that source that were active", () => {
    const first = mergePost(undefined, content({ id: "1" }), "bookmarks", 1000);
    const second = mergePost(undefined, content({ id: "2" }), "likes", 1000);
    const changed = markSourceRemoved([first, second], "bookmarks", new Set(), 5000);
    expect(changed.map((post) => post.id)).toEqual(["1"]);
    expect(changed[0].sources.bookmarks?.removedAt).toBe(5000);
    const again = markSourceRemoved([...changed, second], "bookmarks", new Set(), 6000);
    expect(again).toEqual([]);
  });

  test("mergePosts returns every incoming post merged with existing ones", () => {
    const existing = mergePost(undefined, content({ id: "1" }), "bookmarks", 1000);
    const merged = mergePosts(
      new Map([[existing.id, existing]]),
      [content({ id: "1" }), content({ id: "2" })],
      "bookmarks",
      2000,
    );
    expect(merged.map((post) => post.id)).toEqual(["1", "2"]);
    expect(merged[0].firstSeenAt).toBe(1000);
    expect(merged[1].firstSeenAt).toBe(2000);
  });

  test("keeps an archived quoted post when a later sync no longer returns it", () => {
    const withQuote = content({
      quoted: {
        id: "q1",
        author: { id: "u2", name: "Grace", handle: "grace", avatarUrl: null, verified: false },
        text: "Hello 9",
        createdAt: 123,
        media: [],
        links: [],
      },
    });
    const first = mergePost(undefined, withQuote, "bookmarks", 1000);
    expect(first.quoted?.text).toBe("Hello 9");
    const syncedWithoutQuote = mergePost(
      first,
      content({ text: "Hello", quoted: null }),
      "bookmarks",
      2000,
    );
    expect(syncedWithoutQuote.quoted?.text).toBe("Hello 9");
    expect(syncedWithoutQuote.quoted?.id).toBe("q1");
    expect(syncedWithoutQuote.sources.bookmarks).toEqual({
      firstSeenAt: 1000,
      lastSeenAt: 2000,
      removedAt: null,
    });
  });

  test("sameContent distinguishes content changes", () => {
    const a: Post = mergePost(undefined, content(), "bookmarks", 1000);
    const b = { ...a, text: "Different" };
    expect(sameContent(a, a)).toBe(true);
    expect(sameContent(a, b)).toBe(false);
  });
});

describe("overlapping syncs", () => {
  test("markSourceRemoved skips posts another sync saw after this run started", () => {
    const old = mergePost(undefined, content({ id: "old" }), "bookmarks", 1000);
    const fresh = mergePost(undefined, content({ id: "fresh" }), "bookmarks", 2000);
    const changed = markSourceRemoved([old, fresh], "bookmarks", new Set(), 3000, 1500);
    expect(changed.map((post) => post.id)).toEqual(["old"]);
    expect(changed[0].sources.bookmarks?.removedAt).toBe(3000);
  });
});
