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

function page(ids: string[], cursor: string | null, key = "bookmark_timeline_v2"): unknown {
  const entries: unknown[] = ids.map((id) => ({
    entry_id: `tweet-${id}`,
    content: {
      __typename: "TimelineTimelineItem",
      itemContent: { tweet_results: { result: tweet(id) } },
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

  test("stops on an empty page, repeated cursor, or missing cursor", async () => {
    const repeated = await syncSource({
      source: "likes",
      query: { id: "q2", name: "likesQuery", variables: { cursor: null } },
      delayMs: 0,
      sleep: async () => {},
      fetchPage: async () => ({
        ok: true,
        payload: page(["1"], "same", "favorites_by_time_timeline_v2"),
      }),
      maxPages: 5,
    });
    expect(repeated.ok).toBe(true);
    expect(repeated.pages).toBe(2);
    expect(repeated.complete).toBe(true);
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

  test("retries once on 429 and then succeeds", async () => {
    let calls = 0;
    const result = await syncSource({
      source: "bookmarks",
      query: baseQuery,
      delayMs: 0,
      sleep: async () => {},
      fetchPage: async () => {
        calls += 1;
        if (calls === 1) return { ok: false, status: 429, error: "rate limited" };
        return { ok: true, payload: page(["1"], null) };
      },
    });
    expect(calls).toBe(2);
    expect(result.ok).toBe(true);
    expect(result.seenIds).toEqual(["1"]);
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

  test("describes auth and rate-limit failures in plain language", () => {
    expect(describeSyncError(403, "Forbidden")).toContain("signed in");
    expect(describeSyncError(404, "Not found")).toContain("changed");
    expect(describeSyncError(429, "Too many")).toContain("rate-limited");
    expect(describeSyncError(500, "Server broke")).toBe("Server broke");
  });
});
