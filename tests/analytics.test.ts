import { describe, expect, test } from "bun:test";

import { computeArchiveAnalytics, estimateArchiveBytes, jsonByteLength } from "@/lib/analytics";
import { formatBytes } from "@/lib/format";
import type { Category, Post, SyncMeta } from "@/lib/types";

function makePost(overrides: Partial<Post> & { id: string }): Post {
  const base = Date.UTC(2026, 11, 1, 12, 0, 0);
  return {
    author: {
      id: `u-${overrides.id}`,
      name: "Mira Chen",
      handle: "mirachen",
      avatarUrl: null,
      verified: true,
    },
    text: "Short post",
    createdAt: base,
    lang: "en",
    media: [],
    links: [],
    quoted: null,
    metrics: { likes: 10, replies: 1, reposts: 2, bookmarks: 3, views: 100 },
    sources: {
      bookmarks: { firstSeenAt: base, lastSeenAt: base, removedAt: null },
    },
    manualCategories: [],
    hiddenCategories: [],
    firstSeenAt: base,
    lastSeenAt: base,
    updatedAt: base,
    ...overrides,
  };
}

describe("formatBytes", () => {
  test("formats byte ranges cleanly", () => {
    expect(formatBytes(null)).toBe("—");
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(15 * 1024)).toBe("15 KB");
    expect(formatBytes(2.5 * 1024 * 1024)).toBe("2.50 MB");
    expect(formatBytes(12 * 1024 * 1024)).toBe("12.0 MB");
    expect(formatBytes(1.5 * 1024 * 1024 * 1024)).toBe("1.50 GB");
  });
});

describe("computeArchiveAnalytics", () => {
  test("handles empty archives", () => {
    const stats = computeArchiveAnalytics([], [], null);
    expect(stats.counts.total).toBe(0);
    expect(stats.storage.avgPostBytes).toBe(0);
    expect(stats.dateRange).toBeNull();
    expect(stats.monthly).toEqual([]);
  });

  test("computes storage breakdown, largest posts, monthly buckets, and facets", () => {
    const longText = "Long thread ".repeat(60);
    const posts: Post[] = [
      makePost({
        id: "p1",
        text: longText,
        createdAt: Date.UTC(2026, 10, 5),
        links: [
          {
            url: "https://github.com/acme/repo",
            display: "github.com/acme/repo",
            short: "https://t.co/a",
          },
        ],
        media: [
          {
            id: "m1",
            kind: "video",
            url: "https://pbs.twimg.com/media/1.jpg",
            alt: "Clip",
            width: 1280,
            height: 720,
            videoUrl: "https://video.twimg.com/1.mp4",
            durationMs: 5000,
          },
        ],
      }),
      makePost({
        id: "p2",
        author: { id: "u2", name: "Theo", handle: "theo", avatarUrl: null, verified: false },
        text: "Design notes",
        createdAt: Date.UTC(2026, 11, 2),
        quoted: {
          id: "q1",
          author: { id: "u3", name: "June", handle: "june", avatarUrl: null, verified: false },
          text: "Quoted context",
          createdAt: Date.UTC(2026, 11, 1),
          media: [],
          links: [],
        },
        sources: {
          bookmarks: {
            firstSeenAt: Date.UTC(2026, 11, 2),
            lastSeenAt: Date.UTC(2026, 11, 2),
            removedAt: Date.UTC(2026, 11, 3),
          },
        },
      }),
    ];
    const categories: Category[] = [
      {
        id: "cat-design",
        name: "Design",
        color: "violet",
        keywords: ["design"],
        authors: [],
        domains: [],
        createdAt: 1,
      },
    ];
    const meta: SyncMeta = {
      bookmarks: { lastAttemptAt: 1, lastSuccessAt: 2, complete: true, lastError: null },
    };

    const stats = computeArchiveAnalytics(posts, categories, meta);
    expect(stats.counts.total).toBe(2);
    expect(stats.counts.active).toBe(1);
    expect(stats.counts.removed).toBe(1);
    expect(stats.counts.removedPct).toBe(50);
    expect(stats.counts.withVideo).toBe(1);
    expect(stats.counts.withLinks).toBe(1);
    expect(stats.counts.quotedCount).toBe(1);
    expect(stats.counts.uncategorized).toBe(1);

    const expectedPostsBytes = jsonByteLength(posts[0]) + jsonByteLength(posts[1]);
    expect(stats.storage.postsBytes).toBe(expectedPostsBytes);
    expect(estimateArchiveBytes(posts, categories, meta)).toBe(
      expectedPostsBytes + jsonByteLength(categories) + jsonByteLength(meta),
    );
    expect(stats.storage.breakdown.mediaMetaBytes).toBeGreaterThan(0);
    expect(stats.storage.breakdown.quotedBytes).toBeGreaterThan(0);
    expect(stats.storage.breakdown.linksBytes).toBeGreaterThan(0);
    expect(
      stats.storage.breakdown.textAndMetaBytes +
        stats.storage.breakdown.quotedBytes +
        stats.storage.breakdown.mediaMetaBytes +
        stats.storage.breakdown.linksBytes,
    ).toBe(expectedPostsBytes);
    expect(stats.storage.largestPosts[0].id).toBe("p1");
    expect(stats.monthly.map((m) => m.month)).toEqual(["2026-11", "2026-12"]);
    expect(stats.topCategories[0]).toMatchObject({ id: "cat-design", count: 1 });
    expect(stats.topDomains[0]).toMatchObject({ domain: "github.com", count: 1 });
  });
});
