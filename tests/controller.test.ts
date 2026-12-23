import { describe, expect, test } from "bun:test";

import { createAppStore, initialState } from "@/lib/app-store";
import { derivePosts, selectDerived, setCategory } from "@/lib/categorize";
import {
  type ArchiveBackend,
  type ArchiveController,
  createController,
  type SyncBridge,
} from "@/lib/controller";
import {
  formatCompact,
  formatDuration,
  formatPostTime,
  formatSyncedAt,
  toIsoDate,
  xPostUrl,
  xProfileUrl,
} from "@/lib/format";
import {
  type Category,
  EMPTY_SYNC_META,
  type Post,
  type PostContent,
  type QueryDescriptor,
  type SyncMeta,
} from "@/lib/types";

function tweet(id: string, text = `Tweet ${id}`, extra: Partial<PostContent> = {}): PostContent {
  return {
    id,
    author: {
      id: `u-${id}`,
      name: `Author ${id}`,
      handle: `author${id}`,
      avatarUrl: null,
      verified: false,
    },
    text,
    createdAt: 1000 + Number(id),
    lang: "en",
    media: [],
    links: [],
    quoted: null,
    metrics: { likes: 1, replies: 0, reposts: 0, bookmarks: 0, views: 1 },
    ...extra,
  };
}

function archived(content: PostContent, source: "bookmarks" = "bookmarks"): Post {
  return {
    ...content,
    sources: { [source]: { firstSeenAt: 1, lastSeenAt: 1, removedAt: null } },
    manualCategories: [],
    hiddenCategories: [],
    firstSeenAt: 1,
    lastSeenAt: 1,
    updatedAt: 1,
  };
}

function rawTweet(id: string, text = `Tweet ${id}`) {
  return {
    __typename: "Tweet",
    rest_id: id,
    core: {
      user_results: {
        result: {
          rest_id: `u-${id}`,
          core: { name: `Author ${id}`, screen_name: `author${id}` },
        },
      },
    },
    details: { full_text: text, created_at_ms: 1000 + Number(id) },
  };
}

function timelinePayload(
  ids: string[],
  cursor: string | null,
  key = "bookmark_timeline_v2",
): unknown {
  const entries: unknown[] = ids.map((id) => ({
    entry_id: `tweet-${id}`,
    content: {
      __typename: "TimelineTimelineItem",
      itemContent: { tweet_results: { result: rawTweet(id) } },
    },
  }));
  if (cursor) {
    entries.push({
      entry_id: "cursor-bottom",
      content: { __typename: "TimelineTimelineCursor", cursor_type: "Bottom", value: cursor },
    });
  }
  return {
    data: {
      [key]: { timeline: { instructions: [{ __typename: "TimelineAddEntries", entries }] } },
    },
  };
}

function fakeBackend(seed: { posts?: Post[]; categories?: Category[]; meta?: SyncMeta }) {
  let posts = [...(seed.posts ?? [])];
  let categories = [...(seed.categories ?? [])];
  let meta: SyncMeta = seed.meta ?? structuredClone(EMPTY_SYNC_META);
  const calls: string[] = [];
  const backend: ArchiveBackend = {
    allPosts: async () => {
      calls.push("allPosts");
      return posts;
    },
    merge: async (source, incoming) => {
      calls.push(`merge:${source}`);
      const merged = incoming.map((content) => {
        const previous = posts.find((post) => post.id === content.id);
        if (previous) {
          const next: Post = {
            ...previous,
            ...content,
            sources: {
              ...previous.sources,
              [source]: { firstSeenAt: 1, lastSeenAt: 2, removedAt: null },
            },
          };
          posts = posts.map((post) => (post.id === content.id ? next : post));
          return next;
        }
        const created = archived(content, source);
        posts = [...posts, created];
        return created;
      });
      return merged;
    },
    markRemoved: async (source, seenIds, now, syncStartedAt) => {
      calls.push(`markRemoved:${source}`);
      const seen = new Set(seenIds);
      const changed: Post[] = [];
      posts = posts.map((post) => {
        const state = post.sources[source];
        if (!state || state.removedAt !== null || seen.has(post.id)) return post;
        if (syncStartedAt !== undefined && state.lastSeenAt >= syncStartedAt) return post;
        const next = {
          ...post,
          sources: { ...post.sources, [source]: { ...state, removedAt: now } },
        };
        changed.push(next);
        return next;
      });
      return changed;
    },
    toggleCategory: async (postId, categoryId, assigned) => {
      calls.push(`toggleCategory:${postId}:${categoryId}:${assigned}`);
      const existing = posts.find((post) => post.id === postId);
      if (!existing) throw new Error("missing post");
      const next = setCategory(existing, categoryId, assigned);
      posts = posts.map((post) => (post.id === postId ? next : post));
      return [next];
    },
    upsertCategory: async (category) => {
      calls.push(`upsertCategory:${category.id}`);
      categories = categories.some((item) => item.id === category.id)
        ? categories.map((item) => (item.id === category.id ? category : item))
        : [...categories, category];
      return [...categories];
    },
    deleteCategory: async (id) => {
      calls.push(`deleteCategory:${id}`);
      categories = categories.filter((item) => item.id !== id);
      return [...categories];
    },
    loadCategories: async () => categories,
    loadSyncMeta: async () => structuredClone(meta),
    updateSyncMeta: async (source, state) => {
      calls.push(`updateSyncMeta:${source}`);
      meta = { ...meta, [source]: { ...state } };
      return structuredClone(meta);
    },
  };
  return { backend, calls, readMeta: () => meta };
}

function fakeBridge(pages: Record<string, unknown[]>) {
  const routeCalls: string[] = [];
  const bridge: SyncBridge = {
    fetchPage: async (query: QueryDescriptor) => {
      const cursor = String(query.variables.cursor ?? "first");
      const page = pages[`${query.name}:${cursor}`];
      return page
        ? { ok: true, payload: page[0] }
        : { ok: false, status: 404, error: "missing page" };
    },
    fetchRoute: async (route) => {
      routeCalls.push(route);
      return { ok: true, queries: {}, payloads: [] };
    },
  };
  return { bridge, routeCalls };
}

const bookmarkQuery: QueryDescriptor = {
  id: "bmId",
  name: "BookmarkTimeline",
  variables: { count: 20, cursor: null },
};

describe("archive controller", () => {
  test("init hydrates the archive and sync paginates, merges and marks removals", async () => {
    const seed = {
      posts: [archived(tweet("1", "fresh design post")), archived(tweet("9", "gone post"))],
    };
    const { backend, calls } = fakeBackend(seed);
    const { bridge, routeCalls } = fakeBridge({
      "BookmarkTimeline:first": [timelinePayload(["1", "2"], "c2")],
      "BookmarkTimeline:c2": [timelinePayload(["3"], null)],
    });
    const store = createAppStore({
      ...initialState("/i/history"),
      queries: { bookmarks: bookmarkQuery },
    });
    const controller = createController({
      store,
      backend,
      bridge,
      now: () => 5000,
      sleep: async () => {},
      syncDelayMs: 0,
      autoSync: false,
    });

    await controller.init();
    expect(store.getSnapshot().ready).toBe(true);
    expect(store.getSnapshot().posts.map((post) => post.id)).toEqual(["1", "9"]);

    await controller.sync({ full: true });
    const state = store.getSnapshot();
    expect(state.posts.map((post) => post.id).sort()).toEqual(["1", "2", "3", "9"]);
    expect(state.posts.find((post) => post.id === "9")?.sources.bookmarks?.removedAt).toBe(5000);
    expect(state.posts.find((post) => post.id === "1")?.sources.bookmarks?.removedAt).toBeNull();
    expect(routeCalls).toEqual([]);
    expect(state.syncMeta?.bookmarks).toMatchObject({
      complete: true,
      lastSuccessAt: 5000,
      lastError: null,
    });
    expect(state.progress.running).toBe(false);
    expect(state.toast).toMatchObject({ kind: "success" });
    expect(calls).toContain("markRemoved:bookmarks");
    controller.dispose();
  });

  test("default sync stops at already-archived posts without marking removals and preserves complete", async () => {
    const seed = {
      posts: [archived(tweet("1", "existing")), archived(tweet("9", "older post"))],
      meta: {
        bookmarks: { lastAttemptAt: 1000, lastSuccessAt: 1000, complete: true, lastError: null },
      },
    };
    const { backend, calls } = fakeBackend(seed);
    const requested: (string | null)[] = [];
    const bridge: SyncBridge = {
      fetchPage: async (query: QueryDescriptor) => {
        requested.push(query.variables.cursor as string | null);
        if (query.variables.cursor === null) {
          return { ok: true, payload: timelinePayload(["2", "1"], "c2") };
        }
        return { ok: true, payload: timelinePayload(["3"], null) };
      },
      fetchRoute: async () => ({ ok: true, queries: {}, payloads: [] }),
    };
    const store = createAppStore({
      ...initialState("/i/history"),
      queries: { bookmarks: bookmarkQuery },
    });
    const controller = createController({
      store,
      backend,
      bridge,
      now: () => 5000,
      sleep: async () => {},
      syncDelayMs: 0,
      autoSync: false,
    });

    await controller.init();
    await controller.sync();
    const state = store.getSnapshot();
    expect(requested).toEqual([null]);
    expect(state.posts.map((post) => post.id).sort()).toEqual(["1", "2", "9"]);
    expect(calls.some((call) => call.startsWith("markRemoved"))).toBe(false);
    expect(state.posts.find((post) => post.id === "9")?.sources.bookmarks?.removedAt).toBeNull();
    expect(state.syncMeta?.bookmarks).toEqual({
      lastAttemptAt: 5000,
      lastSuccessAt: 5000,
      complete: true,
      lastError: null,
    });
    expect(state.toast?.message).toContain("Synced 1 new post");
    controller.dispose();
  });

  test("quick sync keeps fetching past an all-new embedded first page", async () => {
    const seed = { posts: [archived(tweet("1", "already saved"))] };
    const { backend, calls } = fakeBackend(seed);
    const requested: (string | null)[] = [];
    const bridge: SyncBridge = {
      fetchPage: async (query: QueryDescriptor) => {
        requested.push(query.variables.cursor as string | null);
        if (query.variables.cursor === "c2") {
          return { ok: true, payload: timelinePayload(["3", "1"], "c3") };
        }
        return { ok: true, payload: timelinePayload(["old"], null) };
      },
      fetchRoute: async () => ({ ok: true, queries: {}, payloads: [] }),
    };
    const store = createAppStore({
      ...initialState("/i/history"),
      queries: { bookmarks: bookmarkQuery },
    });
    const controller = createController({
      store,
      backend,
      bridge,
      now: () => 6000,
      sleep: async () => {},
      syncDelayMs: 0,
      autoSync: false,
    });

    await controller.init();
    await controller.ingestPayload(timelinePayload(["2"], "c2"));
    await controller.sync();
    expect(requested).toEqual(["c2"]);
    expect(
      store
        .getSnapshot()
        .posts.map((post) => post.id)
        .sort(),
    ).toEqual(["1", "2", "3"]);
    expect(calls.some((call) => call.startsWith("markRemoved"))).toBe(false);
    expect(store.getSnapshot().toast?.message).toContain("Synced 2 new posts");
    controller.dispose();
  });

  test("quick sync skips GraphQL completely when the embedded first page already hit an active post", async () => {
    const seed = {
      posts: [archived(tweet("1", "already saved"))],
      meta: {
        bookmarks: { lastAttemptAt: 100, lastSuccessAt: 100, complete: false, lastError: "old" },
      },
    };
    const { backend, calls } = fakeBackend(seed);
    let pageCalls = 0;
    const bridge: SyncBridge = {
      fetchPage: async () => {
        pageCalls += 1;
        return { ok: true, payload: timelinePayload(["old"], null) };
      },
      fetchRoute: async () => ({ ok: true, queries: {}, payloads: [] }),
    };
    const store = createAppStore({
      ...initialState("/i/history"),
      queries: { bookmarks: bookmarkQuery },
    });
    const controller = createController({
      store,
      backend,
      bridge,
      now: () => 7000,
      sleep: async () => {},
      syncDelayMs: 0,
      autoSync: false,
    });

    await controller.init();
    await controller.ingestPayload(timelinePayload(["1"], "c2"));
    await controller.sync();
    expect(pageCalls).toBe(0);
    expect(calls.some((call) => call.startsWith("markRemoved"))).toBe(false);
    expect(store.getSnapshot().syncMeta?.bookmarks).toEqual({
      lastAttemptAt: 7000,
      lastSuccessAt: 7000,
      complete: false,
      lastError: null,
    });
    expect(store.getSnapshot().toast?.message).toContain("up to date");
    controller.dispose();
  });

  test("posts from the embedded first page are not marked removed by the first complete sync", async () => {
    const seed = { posts: [archived(tweet("8")), archived(tweet("1"))] };
    const { backend } = fakeBackend(seed);
    const { bridge } = fakeBridge({
      "BookmarkTimeline:first": [timelinePayload(["1"], null)],
    });
    const store = createAppStore({
      ...initialState("/i/history"),
      queries: {
        bookmarks: bookmarkQuery,
      },
    });
    const controller = createController({
      store,
      backend,
      bridge,
      now: () => 9000,
      sleep: async () => {},
      syncDelayMs: 0,
    });
    await controller.init();
    await controller.ingestPayload(timelinePayload(["8", "1"], null));
    await controller.sync();
    const post8 = store.getSnapshot().posts.find((post) => post.id === "8");
    expect(post8?.sources.bookmarks?.removedAt).toBeNull();
    expect(store.getSnapshot().syncMeta?.bookmarks.complete).toBe(true);

    // A later complete sync re-reads X and can mark it removed.
    await controller.sync({ full: true });
    const post8Later = store.getSnapshot().posts.find((post) => post.id === "8");
    expect(post8Later?.sources.bookmarks?.removedAt).toBe(9000);
    controller.dispose();
  });

  test("failed fetch reports an error and never marks posts removed", async () => {
    const seed = { posts: [archived(tweet("1"))] };
    const { backend, calls } = fakeBackend(seed);
    const bridge: SyncBridge = {
      fetchPage: async () => ({ ok: false, status: 403, error: "Forbidden" }),
      fetchRoute: async () => ({ ok: true, queries: {}, payloads: [] }),
    };
    const store = createAppStore({
      ...initialState("/i/history"),
      queries: { bookmarks: bookmarkQuery },
    });
    const controller = createController({
      store,
      backend,
      bridge,
      now: () => 7000,
      sleep: async () => {},
      syncDelayMs: 0,
      autoSync: false,
    });
    await controller.init();
    await controller.sync();
    const state = store.getSnapshot();
    expect(calls.some((call) => call.startsWith("markRemoved"))).toBe(false);
    expect(state.syncMeta?.bookmarks.complete).toBe(false);
    expect(state.syncMeta?.bookmarks.lastError).toContain("signed in");
    expect(state.toast).toMatchObject({ kind: "error" });
    expect(state.posts[0].sources.bookmarks?.removedAt).toBeNull();
    controller.dispose();
  });

  test("an exception while merging records the failure instead of leaving a previous success", async () => {
    const seed = {
      posts: [archived(tweet("1"))],
      meta: {
        bookmarks: { lastAttemptAt: 10, lastSuccessAt: 10, complete: true, lastError: null },
      },
    };
    const { backend, readMeta } = fakeBackend(seed);
    const failing: ArchiveBackend = {
      ...backend,
      merge: async (source, incoming, now) => {
        if (source === "bookmarks") throw new Error("IndexedDB write failed");
        return backend.merge(source, incoming, now);
      },
    };
    const { bridge } = fakeBridge({
      "BookmarkTimeline:first": [timelinePayload(["1"], null)],
    });
    const store = createAppStore({
      ...initialState("/i/history"),
      queries: {
        bookmarks: bookmarkQuery,
      },
    });
    const controller = createController({
      store,
      backend: failing,
      bridge,
      now: () => 3000,
      sleep: async () => {},
      syncDelayMs: 0,
    });
    await controller.init();
    await controller.sync();
    const state = store.getSnapshot();
    expect(state.syncMeta?.bookmarks).toEqual({
      lastAttemptAt: 3000,
      lastSuccessAt: 10,
      complete: false,
      lastError: "IndexedDB write failed",
    });
    expect(readMeta().bookmarks.complete).toBe(false);
    expect(state.toast).toMatchObject({ kind: "error", message: "IndexedDB write failed" });
    controller.dispose();
  });

  test("cancelling during a run stops without marking removals", async () => {
    const seed = { posts: [archived(tweet("1")), archived(tweet("9"))] };
    const { backend, calls } = fakeBackend(seed);
    const store = createAppStore({
      ...initialState("/i/history"),
      queries: { bookmarks: bookmarkQuery },
    });
    let active: ArchiveController;
    const cancellingBridge: SyncBridge = {
      fetchPage: async () => {
        active.cancelSync();
        return { ok: true, payload: timelinePayload(["1"], "c2") };
      },
      fetchRoute: async () => ({ ok: true, queries: {}, payloads: [] }),
    };
    active = createController({
      store,
      backend,
      bridge: cancellingBridge,
      now: () => 4000,
      sleep: async () => {},
      syncDelayMs: 0,
    });
    await active.init();
    await active.sync();
    const state = store.getSnapshot();
    expect(state.syncMeta?.bookmarks.complete).toBe(false);
    expect(state.syncMeta?.bookmarks.lastError).toBeNull();
    expect(calls.some((call) => call.startsWith("markRemoved"))).toBe(false);
    expect(state.toast).toMatchObject({ kind: "info", message: "Sync stopped" });
    active.dispose();
  });

  test("auto-sync runs only when the archive is missing or stale", async () => {
    const seed = {
      posts: [archived(tweet("1"))],
      meta: {
        bookmarks: { lastAttemptAt: 1000, lastSuccessAt: 1000, complete: true, lastError: null },
      },
    };
    const { backend } = fakeBackend(seed);
    const { bridge, routeCalls } = fakeBridge({});
    const fresh = createAppStore({
      ...initialState("/i/history"),
      queries: {
        bookmarks: bookmarkQuery,
      },
    });
    const freshController = createController({
      store: fresh,
      backend,
      bridge,
      now: () => 2000,
      sleep: async () => {},
      syncDelayMs: 0,
      autoSync: true,
      autoSyncStaleMs: 10_000,
    });
    await freshController.init();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fresh.getSnapshot().progress.running).toBe(false);
    expect(routeCalls).toEqual([]);
    freshController.dispose();

    const stale = createAppStore({
      ...initialState("/i/history"),
      queries: {
        bookmarks: bookmarkQuery,
      },
    });
    const { backend: backend2 } = fakeBackend(seed);
    const { bridge: bridge2 } = fakeBridge({
      "BookmarkTimeline:first": [timelinePayload(["1"], null)],
    });
    const staleController = createController({
      store: stale,
      backend: backend2,
      bridge: bridge2,
      now: () => 50_000,
      sleep: async () => {},
      syncDelayMs: 0,
      autoSync: true,
      autoSyncStaleMs: 10_000,
    });
    await staleController.init();
    for (let i = 0; i < 20 && stale.getSnapshot().progress.running; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(stale.getSnapshot().syncMeta?.bookmarks.lastSuccessAt).toBe(50_000);
    staleController.dispose();
  });

  test("categories are created, edited, applied by rules and deleted", async () => {
    const { backend, calls } = fakeBackend({
      posts: [archived(tweet("1", "Design systems")), archived(tweet("2", "Other"))],
    });
    const store = createAppStore({ ...initialState("/i/history") });
    let idCounter = 0;
    const controller = createController({
      store,
      backend,
      now: () => 100,
      autoSync: false,
      newId: () => `id${(idCounter += 1)}`,
    });
    await controller.init();
    controller.openCategoryDialog();
    await controller.saveCategory({
      name: "Design",
      color: "violet",
      keywords: ["DESIGN"],
      authors: ["@Someone"],
      domains: ["https://www.GitHub.com/x"],
    });
    const created = store.getSnapshot().categories[0];
    expect(created).toMatchObject({
      id: "cat-id1",
      name: "Design",
      color: "violet",
      keywords: ["design"],
      authors: ["someone"],
      domains: ["github.com"],
    });
    expect(store.getSnapshot().dialog).toBeNull();
    expect(created.pinned).toBe(false);
    const derived = derivePosts(store.getSnapshot().posts, store.getSnapshot().categories);
    expect(derived[0].categories).toEqual([created.id]);
    expect(derived[1].categories).toEqual([]);

    controller.openCategoryDialog(created);
    await controller.saveCategory({
      name: "Design & UI",
      color: "sky",
      keywords: ["design", "ui"],
      authors: [],
      domains: [],
    });
    expect(store.getSnapshot().categories[0]).toMatchObject({
      id: "cat-id1",
      name: "Design & UI",
      color: "sky",
    });
    expect(calls.filter((call) => call.startsWith("upsertCategory")).length).toBe(2);

    controller.setQuery({ category: created.id });
    await controller.deleteCategory(created.id);
    expect(store.getSnapshot().categories).toEqual([]);
    expect(store.getSnapshot().query.category).toBe("all");
    expect(calls).toContain("deleteCategory:cat-id1");
    controller.dispose();
  });

  test("media viewer opens, wraps, blocks selection movement, and closes cleanly", async () => {
    const { backend } = fakeBackend({
      posts: [archived(tweet("1", "First")), archived(tweet("2", "Second"))],
    });
    const store = createAppStore({ ...initialState("/i/history") });
    const controller = createController({
      store,
      backend,
      now: () => 100,
      autoSync: false,
    });
    await controller.init();

    // Empty list is ignored.
    controller.openMediaViewer([], 0);
    expect(store.getSnapshot().mediaViewer).toBeNull();

    const items = [
      {
        id: "m1",
        kind: "video" as const,
        url: "https://pbs.twimg.com/media/1.jpg",
        alt: "Demo video",
        width: 1280,
        height: 720,
        videoUrl: "https://video.twimg.com/1.mp4",
        durationMs: 8000,
      },
      {
        id: "m2",
        kind: "photo" as const,
        url: "https://pbs.twimg.com/media/2.jpg",
        alt: "Demo photo",
        width: 1200,
        height: 800,
        videoUrl: null,
        durationMs: null,
      },
    ];

    controller.openMediaViewer(items, 99);
    expect(store.getSnapshot().mediaViewer?.index).toBe(1);
    expect(store.getSnapshot().mediaViewer?.items).toEqual(items);

    // Stepping wraps around in both directions.
    controller.setMediaViewerIndex(2);
    expect(store.getSnapshot().mediaViewer?.index).toBe(0);
    controller.setMediaViewerIndex(-1);
    expect(store.getSnapshot().mediaViewer?.index).toBe(1);

    // Feed selection does not move while the viewer is open.
    controller.selectPost("2");
    controller.moveSelection(1);
    expect(store.getSnapshot().selectedPostId).toBe("2");

    controller.closeMediaViewer();
    expect(store.getSnapshot().mediaViewer).toBeNull();

    // Selection resumes once closed (newest-first orders "2" before "1").
    controller.moveSelection(1);
    expect(store.getSnapshot().selectedPostId).toBe("1");
    controller.dispose();
  });

  test("a failed category save keeps the dialog open and reports the error", async () => {
    const { backend } = fakeBackend({ posts: [archived(tweet("1"))] });
    const failing: ArchiveBackend = {
      ...backend,
      upsertCategory: async () => {
        throw new Error("storage unavailable");
      },
    };
    const store = createAppStore({ ...initialState("/i/history") });
    const controller = createController({ store, backend: failing, autoSync: false });
    await controller.init();
    controller.openCategoryDialog();
    await controller.saveCategory({
      name: "Design",
      color: "rose",
      keywords: [],
      authors: [],
      domains: [],
    });
    expect(store.getSnapshot().dialog).not.toBeNull();
    expect(store.getSnapshot().categories).toEqual([]);
    expect(store.getSnapshot().toast).toMatchObject({
      kind: "error",
      message: "storage unavailable",
    });
    controller.dispose();
  });

  test("a new category can be attached to a post in the same step", async () => {
    const { backend } = fakeBackend({
      posts: [archived(tweet("1", "Design")), archived(tweet("2"))],
    });
    const store = createAppStore({ ...initialState("/i/history") });
    const controller = createController({
      store,
      backend,
      now: () => 1,
      autoSync: false,
      newId: () => "mine",
    });
    await controller.init();
    controller.openCategoryDialog(null, "2");
    await controller.saveCategory({
      name: "Favorites",
      color: "rose",
      keywords: ["design"],
      authors: [],
      domains: [],
    });
    const post2 = store.getSnapshot().posts.find((post) => post.id === "2");
    expect(post2?.manualCategories).toEqual(["cat-mine"]);
    const derived = derivePosts(store.getSnapshot().posts, store.getSnapshot().categories);
    expect(derived.find((item) => item.post.id === "2")?.categories).toEqual(["cat-mine"]);
    controller.dispose();
  });

  test("saving a category with pinned=true stores the flag", async () => {
    const { backend } = fakeBackend({ posts: [] });
    const store = createAppStore({ ...initialState("/i/history") });
    const controller = createController({ store, backend, autoSync: false });
    await controller.init();
    controller.openCategoryDialog();
    await controller.saveCategory({
      name: "CRM & Sales",
      color: "rose",
      keywords: ["crm"],
      authors: [],
      domains: [],
      pinned: true,
    });
    expect(store.getSnapshot().categories[0].pinned).toBe(true);
    controller.dispose();
  });

  test("manual toggles persist through the backend and report failures without corrupting state", async () => {
    const { backend } = fakeBackend({ posts: [archived(tweet("1"))] });
    const store = createAppStore({ ...initialState("/i/history") });
    const controller = createController({ store, backend, now: () => 1, autoSync: false });
    await controller.init();
    const category: Category = {
      id: "cat-a",
      name: "A",
      color: "rose",
      keywords: [],
      authors: [],
      domains: [],
      createdAt: 1,
    };
    await controller.saveCategory({
      name: "A",
      color: "rose",
      keywords: [],
      authors: [],
      domains: [],
    });
    const savedId = store.getSnapshot().categories[0].id;

    await controller.togglePostCategory("1", savedId, true);
    expect(store.getSnapshot().posts[0].manualCategories).toEqual([savedId]);
    await controller.togglePostCategory("1", savedId, false);
    expect(store.getSnapshot().posts[0].hiddenCategories).toEqual([savedId]);

    const failing: ArchiveBackend = {
      ...backend,
      toggleCategory: async () => {
        throw new Error("write failed");
      },
    };
    const failingStore = createAppStore({
      ...initialState("/i/history"),
      ready: true,
      posts: [archived(tweet("1"))],
      categories: [category],
    });
    const failingController = createController({
      store: failingStore,
      backend: failing,
      autoSync: false,
    });
    await failingController.togglePostCategory("1", "cat-a", true);
    expect(failingStore.getSnapshot().posts[0].manualCategories).toEqual([]);
    expect(failingStore.getSnapshot().toast).toMatchObject({
      kind: "error",
      message: "write failed",
    });
    failingController.dispose();
    controller.dispose();
  });

  test("ingestPayload archives timeline payloads from the live page", async () => {
    const { backend, calls } = fakeBackend({});
    const store = createAppStore({ ...initialState("/i/history") });
    const controller = createController({ store, backend, now: () => 1, autoSync: false });
    await controller.init();
    await controller.ingestPayload({ data: { other: true } });
    expect(calls).toEqual(["allPosts"]);
    await controller.ingestPayload(timelinePayload(["5", "6"], null));
    expect(store.getSnapshot().posts.map((post) => post.id)).toEqual(["5", "6"]);
    controller.dispose();
  });

  test("selection, query filters and opening a post", async () => {
    const posts = [
      archived(tweet("1", "alpha design")),
      archived(tweet("2", "beta")),
      archived(tweet("3", "gamma design")),
    ];
    const { backend } = fakeBackend({ posts });
    const store = createAppStore({ ...initialState("/i/history") });
    const opened: string[] = [];
    const controller = createController({
      store,
      backend,
      autoSync: false,
      openExternal: (url) => opened.push(url),
    });
    await controller.init();
    controller.moveSelection(1);
    expect(store.getSnapshot().selectedPostId).toBe("3");
    controller.moveSelection(1);
    expect(store.getSnapshot().selectedPostId).toBe("2");
    controller.openSelected();
    expect(opened).toEqual(["https://x.com/author2/status/2"]);
    controller.setQuery({ search: "design" });
    expect(store.getSnapshot().selectedPostId).toBeNull();
    const visible = selectDerived(
      derivePosts(store.getSnapshot().posts, []),
      store.getSnapshot().query,
    );
    expect(visible.map((item) => item.post.id)).toEqual(["3", "1"]);
    controller.clearFilters();
    expect(store.getSnapshot().query.search).toBe("");
    controller.setQuery({ search: "design", removedOnly: true });
    controller.clearFilters();
    expect(store.getSnapshot().query.removedOnly).toBe(false);
    controller.showAllPosts();
    controller.dispose();
  });

  test("notifies other tabs after persisted post changes", async () => {
    const { backend } = fakeBackend({ posts: [archived(tweet("1"))] });
    const store = createAppStore({ ...initialState("/i/history") });
    let signals = 0;
    const controller = createController({
      store,
      backend,
      autoSync: false,
      onPostsChanged: () => (signals += 1),
    });
    await controller.init();
    await controller.ingestPayload(timelinePayload(["2"], null));
    expect(signals).toBe(1);
    await controller.togglePostCategory("2", "cat-x", true);
    expect(signals).toBe(2);
    controller.dispose();
  });
});

describe("format helpers", () => {
  test("formats post timestamps compactly and guards invalid dates", () => {
    const now = 1_700_000_000_000;
    expect(formatPostTime(now - 30_000, now)).toBe("30s");
    expect(formatPostTime(now - 5 * 60_000, now)).toBe("5m");
    expect(formatPostTime(now - 3 * 3_600_000, now)).toBe("3h");
    expect(formatPostTime(now - 2 * 86_400_000, now)).toBe("2d");
    expect(formatPostTime(0, now)).toBe("Unknown");
    expect(formatPostTime(1e16, now)).toBe("Unknown");
    expect(
      formatPostTime(new Date(2024, 0, 5).getTime(), new Date(2026, 5, 1).getTime()),
    ).toContain("2024");
    expect(toIsoDate(1e16)).toBeUndefined();
    expect(toIsoDate(0)).toBe("1970-01-01T00:00:00.000Z");
  });

  test("formats sync time, durations and compact counts", () => {
    const now = 1_700_000_000_000;
    expect(formatSyncedAt(null, now)).toBe("Not synced yet");
    expect(formatSyncedAt(1e16, now)).toBe("Not synced yet");
    expect(formatSyncedAt(now - 10_000, now)).toBe("Synced just now");
    expect(formatSyncedAt(now - 5 * 60_000, now)).toBe("Synced 5m ago");
    expect(formatSyncedAt(now - 2 * 3_600_000, now)).toBe("Synced 2h ago");
    expect(formatDuration(68_000)).toBe("1:08");
    expect(formatDuration(null)).toBe("");
    expect(formatCompact(1200)).toBe("1.2K");
    expect(formatCompact(null)).toBe("0");
  });

  test("encodes handle and post id in X URLs", () => {
    expect(xProfileUrl("evil/../../x")).toBe("https://x.com/evil%2F..%2F..%2Fx");
    expect(xPostUrl("a b", "1?x=2")).toBe("https://x.com/a%20b/status/1%3Fx%3D2");
  });
});
