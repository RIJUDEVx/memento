import { describe, expect, test } from "bun:test";

import {
  feedImageUrl,
  formatCompact,
  formatFullDate,
  formatPostTime,
  formatSyncedAt,
} from "@/lib/format";

describe("feedImageUrl", () => {
  test("requests medium sizing for X media URLs", () => {
    expect(feedImageUrl("https://pbs.twimg.com/media/Abc123.jpg")).toBe(
      "https://pbs.twimg.com/media/Abc123.jpg?name=medium",
    );
    expect(feedImageUrl("https://pbs.twimg.com/media/Abc123?format=jpg&name=large")).toBe(
      "https://pbs.twimg.com/media/Abc123?format=jpg&name=medium",
    );
    expect(feedImageUrl("https://pbs.twimg.com/media/Abc123?format=jpg&name=orig")).toBe(
      "https://pbs.twimg.com/media/Abc123?format=jpg&name=medium",
    );
  });

  test("preserves already-small X variants and non-media URLs", () => {
    expect(feedImageUrl("https://pbs.twimg.com/media/Abc123?format=jpg&name=small")).toBe(
      "https://pbs.twimg.com/media/Abc123?format=jpg&name=small",
    );
    expect(feedImageUrl("https://pbs.twimg.com/media/Abc123?format=jpg&name=medium")).toBe(
      "https://pbs.twimg.com/media/Abc123?format=jpg&name=medium",
    );
    expect(feedImageUrl("https://pbs.twimg.com/profile_images/1/a.jpg")).toBe(
      "https://pbs.twimg.com/profile_images/1/a.jpg",
    );
    expect(feedImageUrl("https://example.com/media/photo.jpg")).toBe(
      "https://example.com/media/photo.jpg",
    );
    expect(feedImageUrl("not a url")).toBe("not a url");
  });
});

describe("cached formatters", () => {
  test("formats counts and dates consistently", () => {
    expect(formatCompact(0)).toBe("0");
    expect(formatCompact(null)).toBe("0");
    expect(formatCompact(42)).toBe("42");
    expect(formatCompact(1_500)).toMatch(/1\.5/);

    const now = Date.UTC(2026, 5, 15, 12, 0, 0);
    expect(formatPostTime(now - 30_000, now)).toBe("30s");
    expect(formatPostTime(now - 5 * 60_000, now)).toBe("5m");
    expect(formatPostTime(now - 3 * 3_600_000, now)).toBe("3h");
    expect(formatPostTime(now - 2 * 86_400_000, now)).toBe("2d");
    expect(formatPostTime(now - 30 * 86_400_000, now)).toContain("May");
    expect(formatPostTime(Date.UTC(2024, 5, 15), now)).toContain("2024");
    expect(formatFullDate(0)).toBe("Unknown date");
    expect(formatFullDate(now)).toContain("2026");
    expect(formatSyncedAt(null, now)).toBe("Not synced yet");
    expect(formatSyncedAt(now - 5_000, now)).toBe("Synced just now");
    expect(formatSyncedAt(now - 10 * 86_400_000, now)).toMatch(/^Synced /);
  });
});
