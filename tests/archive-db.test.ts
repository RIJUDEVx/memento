import "fake-indexeddb/auto";

import { describe, expect, test } from "bun:test";

import { createArchiveDb } from "@/lib/archive-db";
import {
  type CategoryStore,
  createArchiveService,
  isArchiveRequest,
  isPostContent,
} from "@/lib/archive-service";
import { type Category, EMPTY_SYNC_META, type PostContent, type SyncMeta } from "@/lib/types";

let counter = 0;
function freshDb(factory?: IDBFactory) {
  counter += 1;
  return createArchiveDb({ name: `memento-test-${counter}`, factory });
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

function category(id: string, name = id): Category {
  return {
    id,
    name,
    color: "violet",
    keywords: [],
    authors: [],
    domains: [],
    createdAt: 1,
  };
}

function fakeSyncMetaStore(seed: SyncMeta = EMPTY_SYNC_META) {
  const view = { meta: structuredClone(seed), saves: 0 };
  const store = {
    load: async () => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      return structuredClone(view.meta);
    },
    save: async (next: SyncMeta) => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      view.meta = structuredClone(next);
      view.saves += 1;
    },
  };
  return { store, view };
}

function fakeCategoryStore(seed: Category[] = []) {
  const view = { categories: [...seed], saves: 0 };
  const store: CategoryStore = {
    load: async () => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      return [...view.categories];
    },
    save: async (next) => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      view.categories = [...next];
      view.saves += 1;
    },
  };
  return { store, view };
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

  test("toggleCategory updates manual and hidden lists and rejects missing posts", async () => {
    const db = freshDb();
    await db.merge("bookmarks", [tweet("1")], 1000);
    const added = await db.toggleCategory("1", "cat-a", true, 2000);
    expect(added.manualCategories).toEqual(["cat-a"]);
    expect(added.hiddenCategories).toEqual([]);
    const removed = await db.toggleCategory("1", "cat-a", false, 3000);
    expect(removed.manualCategories).toEqual([]);
    expect(removed.hiddenCategories).toEqual(["cat-a"]);
    const [stored] = await db.all();
    expect(stored.manualCategories).toEqual([]);
    expect(stored.hiddenCategories).toEqual(["cat-a"]);
    await expect(db.toggleCategory("missing", "cat-a", true, 4000)).rejects.toThrow(
      "no longer in the archive",
    );
  });

  test("markRemoved leaves posts seen after the sync started alone", async () => {
    const db = freshDb();
    await db.merge("bookmarks", [tweet("1")], 1000);
    await db.merge("bookmarks", [tweet("2")], 2000);
    const changed = await db.markRemoved("bookmarks", [], 3000, 1500);
    expect(changed.map((post) => post.id)).toEqual(["1"]);
    const posts = await db.all();
    expect(posts.find((post) => post.id === "1")?.sources.bookmarks?.removedAt).toBe(3000);
    expect(posts.find((post) => post.id === "2")?.sources.bookmarks?.removedAt).toBeNull();
  });

  test("reappearing posts clear removedAt and keep firstSeenAt", async () => {
    const db = freshDb();
    await db.merge("likes", [tweet("1")], 1000);
    await db.markRemoved("likes", [], 2000);
    await db.merge("likes", [tweet("1")], 3000);
    const [post] = await db.all();
    expect(post.sources.likes).toEqual({ firstSeenAt: 1000, lastSeenAt: 3000, removedAt: null });
  });

  test("concurrent merges from both sources keep both sources", async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const db = freshDb();
      await Promise.all([
        db.merge("bookmarks", [tweet("1", "From bookmarks")], 1000),
        db.merge("likes", [tweet("1", "From likes")], 1000),
      ]);
      const [post] = await db.all();
      expect(post.sources.bookmarks).toBeDefined();
      expect(post.sources.likes).toBeDefined();
    }
  });

  test("a category toggle during a merge is not overwritten", async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const db = freshDb();
      await db.merge("bookmarks", [tweet("1")], 1000);
      await Promise.all([
        db.merge("likes", [tweet("1", "Updated")], 2000),
        db.toggleCategory("1", "cat-a", true, 2000),
      ]);
      const [post] = await db.all();
      expect(post.manualCategories).toEqual(["cat-a"]);
      expect(post.sources.likes).toBeDefined();
    }
  });

  test("a category toggle during markRemoved is not overwritten", async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const db = freshDb();
      await db.merge("bookmarks", [tweet("1"), tweet("2")], 1000);
      await Promise.all([
        db.markRemoved("bookmarks", ["1"], 3000),
        db.toggleCategory("2", "cat-b", true, 3000),
      ]);
      const posts = await db.all();
      expect(posts.find((post) => post.id === "2")?.manualCategories).toEqual(["cat-b"]);
      expect(posts.find((post) => post.id === "2")?.sources.bookmarks?.removedAt).toBe(3000);
    }
  });

  test("a failed open is retried instead of cached forever", async () => {
    const base = indexedDB;
    let calls = 0;
    const flaky = {
      open(name: string, version?: number) {
        calls += 1;
        if (calls === 1) {
          const request = { error: new Error("transient open failure") } as unknown as {
            onerror?: () => void;
            error?: Error;
          };
          queueMicrotask(() => request.onerror?.());
          return request;
        }
        return base.open(name, version);
      },
    } as unknown as IDBFactory;
    const db = freshDb(flaky);
    await expect(db.all()).rejects.toThrow("transient open failure");
    await expect(db.all()).resolves.toEqual([]);
    expect(calls).toBe(2);
  });
});

describe("archive service", () => {
  test("validates incoming messages and full post shapes", () => {
    expect(isArchiveRequest({ type: "archive:all" })).toBe(true);
    expect(
      isArchiveRequest({
        type: "archive:merge",
        source: "bookmarks",
        tweets: [tweet("1")],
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
        type: "archive:mark-removed",
        source: "likes",
        seenIds: ["1"],
        now: 1,
        syncStartedAt: 0,
      }),
    ).toBe(true);
    expect(
      isArchiveRequest({
        type: "archive:mark-removed",
        source: "likes",
        seenIds: ["1"],
        now: 1,
        syncStartedAt: Number.NaN,
      }),
    ).toBe(false);
    expect(
      isArchiveRequest({
        type: "archive:toggle-category",
        postId: "1",
        categoryId: "c",
        assigned: true,
      }),
    ).toBe(true);
    expect(
      isArchiveRequest({
        type: "archive:toggle-category",
        postId: "1",
        categoryId: "c",
        assigned: "yes",
      }),
    ).toBe(false);
    expect(isArchiveRequest({ type: "categories:upsert", category: category("cat-a") })).toBe(true);
    expect(
      isArchiveRequest({
        type: "categories:upsert",
        category: { ...category("cat-a"), color: "neon" },
      }),
    ).toBe(false);
    expect(isArchiveRequest({ type: "categories:delete", id: "cat-a" })).toBe(true);
    expect(isArchiveRequest({ type: "categories:delete", id: "" })).toBe(false);
    expect(isArchiveRequest({ type: "archive:clear" })).toBe(false);
    expect(isArchiveRequest(null)).toBe(false);

    expect(isPostContent({ id: "1", media: "not-an-array", author: 5, text: null })).toBe(false);
    expect(isPostContent({ ...tweet("1"), createdAt: Number.NaN })).toBe(false);
    expect(isPostContent({ ...tweet("1"), createdAt: 1e16 })).toBe(false);
    expect(
      isPostContent({ ...tweet("1"), author: { ...tweet("1").author, verified: "yes" } }),
    ).toBe(false);
    expect(
      isArchiveRequest({
        type: "archive:merge",
        source: "bookmarks",
        tweets: [{ id: "1", media: "not-an-array", author: 5, text: null }],
        now: 1,
      }),
    ).toBe(false);
    expect(
      isArchiveRequest({
        type: "archive:merge",
        source: "bookmarks",
        tweets: [tweet("1")],
        now: Number.NaN,
      }),
    ).toBe(false);
  });

  test("handles archive requests and converts thrown errors into failures", async () => {
    const db = freshDb();
    const service = createArchiveService(db, fakeCategoryStore().store, fakeSyncMetaStore().store);
    expect(
      await service.handle({
        type: "archive:merge",
        source: "bookmarks",
        tweets: [tweet("1")],
        now: 100,
      }),
    ).toMatchObject({ ok: true });
    const all = await service.handle({ type: "archive:all" });
    expect(all.ok && all.posts.length).toBe(1);
    const toggled = await service.handle({
      type: "archive:toggle-category",
      postId: "1",
      categoryId: "cat-a",
      assigned: true,
    });
    expect(toggled).toMatchObject({ ok: true });
    if (toggled.ok) expect(toggled.posts[0].manualCategories).toEqual(["cat-a"]);

    const broken = {
      all: async () => {
        throw new Error("disk full");
      },
      merge: async () => [],
      markRemoved: async () => [],
      toggleCategory: async () => {
        throw new Error("disk full");
      },
    };
    const brokenService = createArchiveService(
      broken,
      fakeCategoryStore().store,
      fakeSyncMetaStore().store,
    );
    expect(await brokenService.handle({ type: "archive:all" })).toEqual({
      ok: false,
      error: "disk full",
    });
  });

  test("category storage failures are reported instead of wiping or faking success", async () => {
    const db = freshDb();
    const base = fakeCategoryStore([category("existing")]);
    const failingLoad: CategoryStore = {
      load: async () => {
        throw new Error("storage read failed");
      },
      save: base.store.save,
    };
    const loadService = createArchiveService(db, failingLoad, fakeSyncMetaStore().store);
    const upsert = await loadService.handle({
      type: "categories:upsert",
      category: category("new-one"),
    });
    expect(upsert).toEqual({ ok: false, error: "storage read failed" });
    expect(base.view.categories.map((item) => item.id)).toEqual(["existing"]);

    let saveAttempts = 0;
    const failingSave: CategoryStore = {
      load: base.store.load,
      save: async () => {
        saveAttempts += 1;
        throw new Error("storage write failed");
      },
    };
    const saveService = createArchiveService(db, failingSave, fakeSyncMetaStore().store);
    const failedUpsert = await saveService.handle({
      type: "categories:upsert",
      category: category("new-two"),
    });
    expect(failedUpsert).toEqual({ ok: false, error: "storage write failed" });
    const failedDelete = await saveService.handle({ type: "categories:delete", id: "existing" });
    expect(failedDelete).toEqual({ ok: false, error: "storage write failed" });
    expect(saveAttempts).toBe(2);
    expect(base.view.categories.map((item) => item.id)).toEqual(["existing"]);
  });

  test("category upserts and deletes survive concurrent writes", async () => {
    const db = freshDb();
    const { store, view } = fakeCategoryStore([category("existing")]);
    const service = createArchiveService(db, store, fakeSyncMetaStore().store);
    await Promise.all([
      service.handle({ type: "categories:upsert", category: category("cat-a", "Alpha") }),
      service.handle({ type: "categories:upsert", category: category("cat-b", "Beta") }),
      service.handle({
        type: "categories:upsert",
        category: { ...category("existing", "Renamed"), color: "sky" },
      }),
    ]);
    expect(view.categories.map((item) => item.id)).toEqual(["existing", "cat-a", "cat-b"]);
    expect(view.categories[0]).toMatchObject({ name: "Renamed", color: "sky" });

    const deleted = await service.handle({ type: "categories:delete", id: "cat-a" });
    expect(deleted).toMatchObject({ ok: true });
    if (deleted.ok)
      expect(deleted.categories?.map((item) => item.id)).toEqual(["existing", "cat-b"]);
    expect(view.categories.map((item) => item.id)).toEqual(["existing", "cat-b"]);
  });

  test("per-source sync metadata updates preserve the other source and serialize", async () => {
    const db = freshDb();
    const { store: syncStore, view } = fakeSyncMetaStore();
    const service = createArchiveService(db, fakeCategoryStore().store, syncStore);
    const bookmarksState = {
      lastAttemptAt: 10,
      lastSuccessAt: 20,
      complete: true,
      lastError: null,
    };
    const likesState = { lastAttemptAt: 30, lastSuccessAt: 40, complete: true, lastError: null };
    await Promise.all([
      service.handle({ type: "sync:set-source", source: "bookmarks", state: bookmarksState }),
      service.handle({ type: "sync:set-source", source: "likes", state: likesState }),
    ]);
    expect(view.meta.bookmarks).toEqual(bookmarksState);
    expect(view.meta.likes).toEqual(likesState);

    const failed = await service.handle({
      type: "sync:set-source",
      source: "bookmarks",
      state: { lastAttemptAt: 50, lastSuccessAt: 20, complete: false, lastError: "x" },
    });
    expect(failed).toMatchObject({ ok: true });
    expect(view.meta.likes).toEqual(likesState);
    expect(view.meta.bookmarks).toMatchObject({ complete: false, lastError: "x" });

    expect(
      isArchiveRequest({
        type: "sync:set-source",
        source: "bookmarks",
        state: { lastAttemptAt: null, lastSuccessAt: null, complete: false, lastError: null },
      }),
    ).toBe(true);
    expect(
      isArchiveRequest({
        type: "sync:set-source",
        source: "bookmarks",
        state: { lastAttemptAt: "no", lastSuccessAt: null, complete: true, lastError: null },
      }),
    ).toBe(false);
  });
});
