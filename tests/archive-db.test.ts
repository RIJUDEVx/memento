import "fake-indexeddb/auto";

import { describe, expect, test } from "bun:test";

import { createArchiveDb } from "@/lib/archive-db";
import { handleArchiveRequest, isArchiveRequest } from "@/lib/archive-service";
import type { PostContent } from "@/lib/types";

let counter = 0;
function freshDb() {
  counter += 1;
  return createArchiveDb({ name: `memento-test-${counter}` });
}

function tweet(id: string, text = "Hello"): PostContent {
  return {
    id,
    author: { id: "u1", name: "Ada", handle: "ada", avatarUrl: null, verified: false },
    text,
    createdAt: 1000 + Number(id),
    lang: "en",
    media: [],
    links: [],
    quoted: null,
    metrics: null,
  };
}

describe("IndexedDB archive", () => {
  test("merge stores tweets and all() reads them back", async () => {
    const db = freshDb();
    const merged = await db.merge("bookmarks", [tweet("1"), tweet("2")], 5000);
    expect(merged.map((post) => post.id)).toEqual(["1", "2"]);
    const posts = await db.all();
    expect(posts.map((post) => post.id).sort()).toEqual(["1", "2"]);
    expect(posts[0].sources.bookmarks?.firstSeenAt).toBe(5000);
  });

  test("a second merge preserves manual state and adds a second source", async () => {
    const db = freshDb();
    await db.merge("bookmarks", [tweet("1", "Original")], 1000);
    await db.merge("likes", [tweet("1", "Updated"), tweet("2")], 2000);
    const posts = await db.all();
    const first = posts.find((post) => post.id === "1");
    expect(first?.text).toBe("Updated");
    expect(first?.sources.bookmarks).toEqual({
      firstSeenAt: 1000,
      lastSeenAt: 1000,
      removedAt: null,
    });
    expect(first?.sources.likes).toEqual({ firstSeenAt: 2000, lastSeenAt: 2000, removedAt: null });
    expect(first?.firstSeenAt).toBe(1000);
    expect(first?.manualCategories).toEqual([]);
  });

  test("markRemoved persists removal only for unseen posts of the source", async () => {
    const db = freshDb();
    await db.merge("bookmarks", [tweet("1"), tweet("2")], 1000);
    await db.merge("likes", [tweet("3")], 1000);
    const changed = await db.markRemoved("bookmarks", ["1"], 9000);
    expect(changed.map((post) => post.id)).toEqual(["2"]);
    const posts = await db.all();
    expect(posts.find((post) => post.id === "1")?.sources.bookmarks?.removedAt).toBeNull();
    expect(posts.find((post) => post.id === "2")?.sources.bookmarks?.removedAt).toBe(9000);
    expect(posts.find((post) => post.id === "3")?.sources.bookmarks).toBeUndefined();
  });

  test("setCategories updates manual and hidden lists and rejects missing posts", async () => {
    const db = freshDb();
    await db.merge("bookmarks", [tweet("1")], 1000);
    const updated = await db.setCategories("1", ["cat-a", "cat-a"], ["cat-b"]);
    expect(updated.manualCategories).toEqual(["cat-a"]);
    expect(updated.hiddenCategories).toEqual(["cat-b"]);
    const [stored] = await db.all();
    expect(stored.manualCategories).toEqual(["cat-a"]);
    await expect(db.setCategories("missing", [], [])).rejects.toThrow("no longer in the archive");
  });

  test("reappearing posts clear removedAt and keep firstSeenAt", async () => {
    const db = freshDb();
    await db.merge("likes", [tweet("1")], 1000);
    await db.markRemoved("likes", [], 2000);
    await db.merge("likes", [tweet("1")], 3000);
    const [post] = await db.all();
    expect(post.sources.likes).toEqual({ firstSeenAt: 1000, lastSeenAt: 3000, removedAt: null });
  });
});

describe("archive service", () => {
  test("validates incoming messages", () => {
    expect(isArchiveRequest({ type: "archive:all" })).toBe(true);
    expect(
      isArchiveRequest({
        type: "archive:merge",
        source: "bookmarks",
        tweets: [{ id: "1" }],
        now: 1,
      }),
    ).toBe(true);
    expect(isArchiveRequest({ type: "archive:merge", source: "other", tweets: [], now: 1 })).toBe(
      false,
    );
    expect(
      isArchiveRequest({ type: "archive:mark-removed", source: "likes", seenIds: [1], now: 1 }),
    ).toBe(false);
    expect(
      isArchiveRequest({
        type: "archive:set-categories",
        postId: "1",
        manualCategories: ["a"],
        hiddenCategories: [],
      }),
    ).toBe(true);
    expect(
      isArchiveRequest({
        type: "archive:set-categories",
        postId: "1",
        manualCategories: "a",
        hiddenCategories: [],
      }),
    ).toBe(false);
    expect(isArchiveRequest({ type: "archive:clear" })).toBe(false);
    expect(isArchiveRequest(null)).toBe(false);
  });

  test("handles requests and converts thrown errors into failure responses", async () => {
    const db = freshDb();
    expect(
      await handleArchiveRequest(db, {
        type: "archive:merge",
        source: "bookmarks",
        tweets: [tweet("1")],
        now: 100,
      }),
    ).toMatchObject({ ok: true });
    const all = await handleArchiveRequest(db, { type: "archive:all" });
    expect(all.ok && all.posts.length).toBe(1);

    const broken = {
      all: async () => {
        throw new Error("disk full");
      },
      merge: async () => [],
      markRemoved: async () => [],
      setCategories: async () => {
        throw new Error("disk full");
      },
    };
    expect(await handleArchiveRequest(broken, { type: "archive:all" })).toEqual({
      ok: false,
      error: "disk full",
    });
  });
});
