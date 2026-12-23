import { describe, expect, test } from "bun:test";

import {
  describeSyncError,
  type PageFetchResult,
  type SyncPageRequest,
  syncSource,
} from "@/lib/sync";
import type { PostContent } from "@/lib/types";

function tweet(id: string): Record<string, unknown> {
  return {
    __typename: "Tweet",
    rest_id: id,
    core: {
      user_results: {
        result: {
          __typename: "User",
          rest_id: "u",
          core: { name: "Ada", screen_name: "ada" },
        },
      },
    },
    details: { full_text: `Tweet ${id}`, created_at_ms: 1_700_000_000_000 },
  };
}

function item(id: string, result: unknown = tweet(id)): unknown {
  return {
    entry_id: `tweet-${id}`,
    content: {
      __typename: "TimelineTimelineItem",
      itemContent: { tweet_results: { result } },
    },
  };
}

function tombstone(id: string): unknown {
  return item(id, { __typename: "TweetTombstone" });
}

function cursorEntry(value: string): unknown {
  return {
    entry_id: `cursor-bottom-${value}`,
    content: { __typename: "TimelineTimelineCursor", cursor_type: "Bottom", value },
  };
}

function page(ids: string[], cursor: string | null, key = "bookmark_timeline_v2"): unknown {
  const entries: unknown[] = ids.map((id) => item(id));
  if (cursor) entries.push(cursorEntry(cursor));
  return {
    data: {
      [key]: { timeline: { instructions: [{ __typename: "TimelineAddEntries", entries }] } },
    },
  };
}

function pageOf(entries: unknown[], cursor: string | null, key = "bookmark_timeline_v2"): unknown {
  const all = [...entries];
  if (cursor) all.push(cursorEntry(cursor));
  return {
    data: {
      [key]: { timeline: { instructions: [{ __typename: "TimelineAddEntries", entries: all }] } },
    },
  };
}

const baseQuery = {
  id: "q1",
  name: "BookmarkTimeline",
  variables: { count: 20, cursor: null, feature: true },
};

describe("syncSource", () => {
  test("follows cursors across pages, dedupes tweets and reports progress", async () => {
    const pages: Record<string, PageFetchResult> = {
      first: { ok: true, payload: page(["1", "2"], "c2") },
      c2: { ok: true, payload: page(["2", "3"], "c3") },
      c3: { ok: true, payload: page(["4"], null) },
    };
    const requested: SyncPageRequest[] = [];
    const streamed: PostContent[][] = [];
    const progress: number[] = [];
    const result = await syncSource({
      source: "bookmarks",
      query: baseQuery,
      delayMs: 0,
      sleep: async () => {},
      fetchPage: async (request) => {
        requested.push(request);
        return pages[request.cursor ?? "first"];
      },
      onPage: (tweets) => {
        streamed.push(tweets);
      },
      onProgress: (update) => progress.push(update.found),
    });
    expect(result).toMatchObject({ ok: true, complete: true, pages: 3, error: null });
    expect(result.seenIds).toEqual(["1", "2", "3", "4"]);
    expect(requested.map((r) => r.cursor)).toEqual([null, "c2", "c3"]);
    expect(requested.every((r) => r.variables.count === 20 && r.variables.feature === true)).toBe(
      true,
    );
    expect(streamed.map((tweets) => tweets.map((t) => t.id))).toEqual([["1", "2"], ["3"], ["4"]]);
    expect(progress).toEqual([2, 3, 4]);
  });

  test("an unrecognized payload fails instead of completing", async () => {
    const result = await syncSource({
      source: "bookmarks",
      query: baseQuery,
      delayMs: 0,
      sleep: async () => {},
      fetchPage: async () => ({ ok: true, payload: { data: {} } }),
    });
    expect(result).toMatchObject({ ok: false, complete: false, pages: 0, seenIds: [] });
    expect(result.error).toContain("unrecognized History response");
  });

  test("a payload for the other History list fails instead of completing", async () => {
    const result = await syncSource({
      source: "bookmarks",
      query: baseQuery,
      delayMs: 0,
      sleep: async () => {},
      fetchPage: async () => ({
        ok: true,
        payload: page(["1"], null, "favorites_by_time_timeline_v2"),
      }),
    });
    expect(result).toMatchObject({ ok: false, complete: false });
    expect(result.error).toContain("different History list");
  });

  test("a tombstone-only page with a cursor keeps paginating", async () => {
    const requests: (string | null)[] = [];
    const result = await syncSource({
      source: "bookmarks",
      query: baseQuery,
      delayMs: 0,
      sleep: async () => {},
      fetchPage: async (request) => {
        requests.push(request.cursor);
        if (request.cursor === null) {
          return { ok: true, payload: pageOf([tombstone("1")], "c2") };
        }
        return { ok: true, payload: page(["3"], null) };
      },
    });
    expect(result).toMatchObject({ ok: true, complete: true, pages: 2 });
    expect(result.seenIds).toEqual(["3"]);
    expect(requests).toEqual([null, "c2"]);
  });

  test("an empty page with a fresh cursor keeps paginating until end of list", async () => {
    const result = await syncSource({
      source: "bookmarks",
      query: baseQuery,
      delayMs: 0,
      sleep: async () => {},
      fetchPage: async (request) =>
        request.cursor === null
          ? { ok: true, payload: pageOf([], "c2") }
          : { ok: true, payload: page(["2"], null) },
    });
    expect(result).toMatchObject({ ok: true, complete: true, pages: 2 });
    expect(result.seenIds).toEqual(["2"]);
  });

  test("a page with no cursor completes the run", async () => {
    const result = await syncSource({
      source: "bookmarks",
      query: baseQuery,
      delayMs: 0,
      sleep: async () => {},
      fetchPage: async () => ({ ok: true, payload: page(["1"], null) }),
    });
    expect(result).toMatchObject({ ok: true, complete: true, pages: 1 });
  });

  test("a repeated cursor with entries is an incomplete run", async () => {
    const result = await syncSource({
      source: "bookmarks",
      query: baseQuery,
      delayMs: 0,
      sleep: async () => {},
      fetchPage: async () => ({
        ok: true,
        payload: page(["1"], "same"),
      }),
      maxPages: 5,
    });
    expect(result).toMatchObject({ ok: false, complete: false, pages: 2 });
    expect(result.error).toContain("repeated History cursor");
  });

  test("a repeated cursor on an entry-less terminal page completes", async () => {
    const result = await syncSource({
      source: "bookmarks",
      query: baseQuery,
      delayMs: 0,
      sleep: async () => {},
      fetchPage: async (request) =>
        request.cursor === null
          ? { ok: true, payload: page(["1"], "end") }
          : { ok: true, payload: pageOf([], "end") },
    });
    expect(result).toMatchObject({ ok: true, complete: true, pages: 2 });
    expect(result.seenIds).toEqual(["1"]);
  });

  test("a full sync ignores a cursor already present on the descriptor", async () => {
    const cursors: (string | null)[] = [];
    const result = await syncSource({
      source: "bookmarks",
      query: { ...baseQuery, variables: { ...baseQuery.variables, cursor: "mid-list" } },
      delayMs: 0,
      sleep: async () => {},
      fetchPage: async (request) => {
        cursors.push(request.cursor);
        return { ok: true, payload: page(["1"], null) };
      },
    });
    expect(cursors).toEqual([null]);
    expect(result).toMatchObject({ ok: true, complete: true, seenIds: ["1"] });
  });

  test("a failed page fetch ends incomplete and keeps what was already seen", async () => {
    let calls = 0;
    const result = await syncSource({
      source: "bookmarks",
      query: baseQuery,
      delayMs: 0,
      sleep: async () => {},
      fetchPage: async () => {
        calls += 1;
        if (calls === 1) return { ok: true, payload: page(["1"], "c2") };
        return { ok: false, status: 403, error: "Forbidden" };
      },
    });
    expect(result).toMatchObject({
      ok: false,
      status: 403,
      error: "Forbidden",
      complete: false,
      pages: 1,
    });
    expect(result.seenIds).toEqual(["1"]);
  });

  test("retries once on 429 and on 5xx errors, then succeeds", async () => {
    for (const status of [429, 505]) {
      let calls = 0;
      const result = await syncSource({
        source: "bookmarks",
        query: baseQuery,
        delayMs: 0,
        sleep: async () => {},
        fetchPage: async () => {
          calls += 1;
          if (calls === 1) return { ok: false, status, error: "transient" };
          return { ok: true, payload: page(["1"], null) };
        },
      });
      expect(calls).toBe(2);
      expect(result.ok).toBe(true);
      expect(result.seenIds).toEqual(["1"]);
    }
  });

  test("cancellation during the retry sleep stops before the retry", async () => {
    const signal = { aborted: false };
    let calls = 0;
    const result = await syncSource({
      source: "bookmarks",
      query: baseQuery,
      delayMs: 0,
      signal,
      sleep: async () => {
        signal.aborted = true;
      },
      fetchPage: async () => {
        calls += 1;
        return { ok: false, status: 429, error: "rate limited" };
      },
    });
    expect(calls).toBe(1);
    expect(result).toMatchObject({ ok: false, complete: false, error: "Sync cancelled" });
  });

  test("cancellation during a page delay stops before fetching the next page", async () => {
    const signal = { aborted: false };
    const cursors: (string | null)[] = [];
    const result = await syncSource({
      source: "bookmarks",
      query: baseQuery,
      delayMs: 50,
      signal,
      sleep: async () => {
        signal.aborted = true;
      },
      fetchPage: async (request) => {
        cursors.push(request.cursor);
        return { ok: true, payload: page(["1"], "c2") };
      },
    });
    expect(cursors).toEqual([null]);
    expect(result).toMatchObject({ ok: false, complete: false, error: "Sync cancelled" });
  });

  test("GraphQL errors fail the sync even with status 200", async () => {
    const result = await syncSource({
      source: "bookmarks",
      query: baseQuery,
      delayMs: 0,
      sleep: async () => {},
      fetchPage: async () => ({ ok: true, payload: { errors: [{ message: "Query not found" }] } }),
    });
    expect(result).toMatchObject({ ok: false, error: "Query not found" });
  });

  test("respects cancellation and maxPages", async () => {
    const signal = { aborted: true };
    const cancelled = await syncSource({
      source: "bookmarks",
      query: baseQuery,
      signal,
      sleep: async () => {},
      fetchPage: async () => ({ ok: true, payload: page(["1"], null) }),
    });
    expect(cancelled).toMatchObject({ ok: false, error: "Sync cancelled", complete: false });

    let pageCalls = 0;
    const capped = await syncSource({
      source: "bookmarks",
      query: baseQuery,
      delayMs: 0,
      maxPages: 2,
      sleep: async () => {},
      fetchPage: async () => {
        pageCalls += 1;
        return { ok: true, payload: page([String(pageCalls)], `c${pageCalls + 1}`) };
      },
    });
    expect(capped).toMatchObject({ ok: false, complete: false, pages: 2 });
    expect(capped.error).toContain("Stopped after 2 pages");
  });

  test("describes auth, rate-limit and unknown failures in plain language", () => {
    expect(describeSyncError(403, "Forbidden")).toContain("signed in");
    expect(describeSyncError(404, "Not found")).toContain("changed");
    expect(describeSyncError(429, "Too many")).toContain("rate-limited");
    expect(describeSyncError(500, "Server broke")).toBe("Server broke");
  });

  test("stops after the first page containing an already-archived post in quick sync mode", async () => {
    const requested: (string | null)[] = [];
    const streamed: string[][] = [];
    const result = await syncSource({
      source: "bookmarks",
      query: baseQuery,
      stopOnKnownIds: new Set(["old-1"]),
      delayMs: 0,
      sleep: async () => {},
      fetchPage: async (request) => {
        requested.push(request.cursor);
        if (request.cursor === null) return { ok: true, payload: page(["new-1", "new-2"], "c2") };
        if (request.cursor === "c2") return { ok: true, payload: page(["new-3", "old-1"], "c3") };
        return { ok: true, payload: page(["old-2"], null) };
      },
      onPage: (tweets) => {
        streamed.push(tweets.map((t) => t.id));
      },
    });
    expect(requested).toEqual([null, "c2"]);
    expect(streamed).toEqual([
      ["new-1", "new-2"],
      ["new-3", "old-1"],
    ]);
    expect(result).toMatchObject({
      ok: true,
      complete: false,
      stoppedEarly: true,
      pages: 2,
      error: null,
    });
  });

  test("quick sync stops immediately with zero fetches when the embedded seed already hit a known post", async () => {
    let calls = 0;
    const result = await syncSource({
      source: "bookmarks",
      query: baseQuery,
      seed: { ids: ["new-1", "old-1"], cursor: "c2", hadKnown: true },
      stopOnKnownIds: new Set(["old-1"]),
      delayMs: 0,
      sleep: async () => {},
      fetchPage: async () => {
        calls += 1;
        return { ok: true, payload: page(["old-2"], null) };
      },
    });
    expect(calls).toBe(0);
    expect(result).toMatchObject({
      ok: true,
      complete: false,
      stoppedEarly: true,
      pages: 0,
      error: null,
    });
  });

  test("quick sync still fails if the overlap page contains unreadable entries or GraphQL errors", async () => {
    const unreadable = {
      entry_id: "tweet-anon",
      content: { __typename: "TimelineTimelineItem", itemContent: { __typename: "TimelineTweet" } },
    };
    const result = await syncSource({
      source: "bookmarks",
      query: baseQuery,
      stopOnKnownIds: new Set(["1"]),
      delayMs: 0,
      sleep: async () => {},
      fetchPage: async () => ({
        ok: true,
        payload: pageOf([item("1"), unreadable], "c2"),
      }),
    });
    expect(result).toMatchObject({ ok: false, complete: false, stoppedEarly: false });
    expect(result.error).toContain("could not read");
  });
});

describe("partial page errors and unparseable entries", () => {
  test("keeps archiving usable pages when GraphQL returns field errors, but stays incomplete", async () => {
    const pages: Record<string, PageFetchResult> = {
      first: {
        ok: true,
        payload: {
          ...(page(["1"], "c2") as Record<string, unknown>),
          errors: [{ message: "Dependency: Unspecified" }],
        },
      },
      c2: { ok: true, payload: page(["2"], null) },
    };
    const streamed: string[][] = [];
    const result = await syncSource({
      source: "bookmarks",
      query: baseQuery,
      delayMs: 0,
      sleep: async () => {},
      fetchPage: async (request) => pages[request.cursor ?? "first"],
      onPage: (tweets) => {
        streamed.push(tweets.map((tweet) => tweet.id));
      },
    });
    expect(streamed).toEqual([["1"], ["2"]]);
    expect(result).toMatchObject({
      ok: false,
      complete: false,
      pages: 2,
      error: "Dependency: Unspecified",
    });
    expect(result.seenIds).toEqual(["1", "2"]);
  });

  test("counts unparseable tweets with a rest id as seen, but fails on unreadable entries", async () => {
    const malformedWithId = {
      entry_id: "tweet-777",
      content: {
        __typename: "TimelineTimelineItem",
        itemContent: {
          __typename: "TimelineTweet",
          tweet_results: { result: { __typename: "Tweet", rest_id: "777", futureSchema: true } },
        },
      },
    };
    const tracked = await syncSource({
      source: "bookmarks",
      query: baseQuery,
      delayMs: 0,
      sleep: async () => {},
      fetchPage: async () => ({ ok: true, payload: pageOf([item("1"), malformedWithId], null) }),
    });
    expect(tracked).toMatchObject({ ok: true, complete: true });
    expect([...tracked.seenIds].sort()).toEqual(["1", "777"]);

    const unreadable = {
      entry_id: "tweet-anon",
      content: { __typename: "TimelineTimelineItem", itemContent: { __typename: "TimelineTweet" } },
    };
    const failed = await syncSource({
      source: "bookmarks",
      query: baseQuery,
      delayMs: 0,
      sleep: async () => {},
      fetchPage: async () => ({ ok: true, payload: pageOf([item("1"), unreadable], null) }),
    });
    expect(failed).toMatchObject({ ok: false, complete: false });
    expect(failed.error).toContain("could not read");
    expect(failed.seenIds).toEqual(["1"]);
  });
});
