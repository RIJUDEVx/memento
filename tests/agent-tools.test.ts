import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  AGENT_TOOLS,
  buildArchiveSnapshot,
  executeAgentTool,
  isArchiveSnapshot,
} from "@/lib/agent-tools";
import type { Category, Post, SyncMeta } from "@/lib/types";

import { createNativeDecoder, encodeNativeMessage } from "../mcp/protocol";

function makePost(overrides: Partial<Post> & { id: string }): Post {
  const baseTime = Date.UTC(2026, 10, 1, 12, 0, 0);
  return {
    author: {
      id: `u-${overrides.id}`,
      name: "Mira Chen",
      handle: "mirachen",
      avatarUrl: null,
      verified: true,
    },
    text: "Default bookmark text",
    createdAt: baseTime,
    lang: "en",
    media: [],
    links: [],
    quoted: null,
    metrics: { likes: 10, replies: 1, reposts: 2, bookmarks: 5, views: 100 },
    sources: {
      bookmarks: { firstSeenAt: baseTime, lastSeenAt: baseTime, removedAt: null },
    },
    manualCategories: [],
    hiddenCategories: [],
    firstSeenAt: baseTime,
    lastSeenAt: baseTime,
    updatedAt: baseTime,
    ...overrides,
  };
}

const seedPosts: Post[] = [
  makePost({
    id: "p1",
    text: "Building a fast SQLite search index in Rust for local-first apps.",
    createdAt: Date.UTC(2026, 11, 10),
    links: [
      {
        url: "https://github.com/acme/sqlite-search",
        display: "github.com/acme/sqlite-search",
        short: "https://t.co/1",
      },
    ],
    metrics: { likes: 500, replies: 10, reposts: 80, bookmarks: 200, views: 10000 },
  }),
  makePost({
    id: "p2",
    author: { id: "u2", name: "Theo Park", handle: "theopark", avatarUrl: null, verified: false },
    text: "Local-first SQLite sync tricks with Rust CRDTs and offline snapshots.",
    createdAt: Date.UTC(2026, 11, 15),
    links: [
      {
        url: "https://github.com/acme/crdt-sync",
        display: "github.com/acme/crdt-sync",
        short: "https://t.co/2",
      },
    ],
    media: [
      {
        id: "m1",
        kind: "video",
        url: "https://pbs.twimg.com/media/1.jpg",
        alt: "Demo clip",
        width: 1280,
        height: 720,
        videoUrl: "https://video.twimg.com/1.mp4",
        durationMs: 9000,
      },
    ],
  }),
  makePost({
    id: "p3",
    author: {
      id: "u3",
      name: "June Okafor",
      handle: "juneokafor",
      avatarUrl: null,
      verified: true,
    },
    text: "Typography tips for editorial dashboards.",
    createdAt: Date.UTC(2026, 9, 1),
    sources: {
      bookmarks: {
        firstSeenAt: Date.UTC(2026, 9, 1),
        lastSeenAt: Date.UTC(2026, 9, 1),
        removedAt: Date.UTC(2026, 10, 1),
      },
    },
  }),
];

const seedCategories: Category[] = [
  {
    id: "cat-engineering",
    name: "Engineering",
    color: "sky",
    keywords: ["rust", "sqlite"],
    authors: [],
    domains: [],
    createdAt: 1,
  },
  {
    id: "cat-design",
    name: "Design",
    color: "violet",
    keywords: ["typography"],
    authors: [],
    domains: [],
    createdAt: 2,
  },
];

const seedMeta: SyncMeta = {
  bookmarks: { lastAttemptAt: 100, lastSuccessAt: 100, complete: true, lastError: null },
};

function memoryContext() {
  const posts = structuredClone(seedPosts);
  const categories = structuredClone(seedCategories);
  return {
    ctx: {
      getState: async () => ({ posts, categories, syncMeta: seedMeta }),
    },
  };
}

describe("agent tools", () => {
  test("stats, search, domain filter, date filter, and markdown digest", async () => {
    const { ctx } = memoryContext();
    const stats = await executeAgentTool("memento_stats", {}, ctx);
    expect(stats.ok).toBe(true);
    if (stats.ok) {
      const data = stats.result as Record<string, unknown>;
      expect(data.totalPosts).toBe(3);
      expect(data.removedPosts).toBe(1);
    }

    const byDomain = await executeAgentTool(
      "memento_search_posts",
      { domain: "github.com", media: "video" },
      ctx,
    );
    expect(byDomain.ok).toBe(true);
    if (byDomain.ok) {
      const data = byDomain.result as { total: number; posts: Array<{ id: string }> };
      expect(data.total).toBe(1);
      expect(data.posts[0].id).toBe("p2");
    }

    const after = await executeAgentTool(
      "memento_search_posts",
      { after: "2026-12-12T00:00:00Z" },
      ctx,
    );
    expect(after.ok).toBe(true);
    if (after.ok) {
      const data = after.result as { posts: Array<{ id: string }> };
      expect(data.posts.map((p) => p.id)).toEqual(["p2"]);
    }

    const shortWord = await executeAgentTool("memento_search_posts", { search: "UI" }, ctx);
    expect(shortWord.ok).toBe(true);
    if (shortWord.ok) {
      const data = shortWord.result as { total: number };
      expect(data.total).toBe(0);
    }

    const domains = await executeAgentTool("memento_list_domains", {}, ctx);
    expect(domains.ok).toBe(true);
    if (domains.ok) {
      const data = domains.result as { domains: Array<{ domain: string; count: number }> };
      expect(data.domains[0]).toMatchObject({ domain: "github.com", count: 2 });
    }

    const digest = await executeAgentTool(
      "memento_export_digest",
      { format: "markdown", groupBy: "category" },
      ctx,
    );
    expect(digest.ok).toBe(true);
    if (digest.ok) {
      const md = (digest.result as { markdown: string }).markdown;
      expect(md).toContain("## Engineering (2)");
      expect(md).toContain("https://x.com/mirachen/status/p1");
    }
  });

  test("find_similar ranks related posts using lexical terms and shared hosts", async () => {
    const { ctx } = memoryContext();
    const res = await executeAgentTool("memento_find_similar", { postId: "p1", limit: 2 }, ctx);
    expect(res.ok).toBe(true);
    if (res.ok) {
      const data = res.result as { results: Array<{ post: { id: string }; reasons: string[] }> };
      expect(data.results[0].post.id).toBe("p2");
      expect(data.results[0].reasons.some((r) => r.includes("github.com"))).toBe(true);
    }
  });

  test("exposes only read-only tools and rejects write tool names", async () => {
    expect(AGENT_TOOLS.every((tool) => tool.annotations.readOnlyHint === true)).toBe(true);
    const { ctx } = memoryContext();
    for (const removed of [
      "memento_set_post_categories",
      "memento_bulk_categorize",
      "memento_upsert_category",
      "memento_delete_category",
    ]) {
      const res = await executeAgentTool(removed, {}, ctx);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error).toContain("Unknown tool");
    }
    const snapshot = buildArchiveSnapshot(seedPosts, seedCategories, seedMeta, 123);
    expect(isArchiveSnapshot(snapshot)).toBe(true);
  });
});

describe("native framing & MCP stdio server", () => {
  test("encodeNativeMessage and createNativeDecoder handle split UTF-8 frames", () => {
    const received: unknown[] = [];
    const decode = createNativeDecoder((msg) => received.push(msg));
    const frame = encodeNativeMessage({ hello: "world ✨", n: 42 });
    decode(frame.subarray(0, 3));
    decode(frame.subarray(3, 10));
    decode(frame.subarray(10));
    expect(received).toEqual([{ hello: "world ✨", n: 42 }]);
  });

  test("memento-mcp serves initialize, tools/list, tools/call, and resources/read from snapshot", async () => {
    const dir = mkdtempSync(join(tmpdir(), "memento-mcp-test-"));
    try {
      const snapPath = join(dir, "snapshot.json");
      writeFileSync(
        snapPath,
        JSON.stringify(buildArchiveSnapshot(seedPosts, seedCategories, seedMeta, 1000)),
      );
      const proc = Bun.spawn(["bun", "mcp/memento-mcp.ts", "--snapshot", snapPath], {
        stdin: "pipe",
        stdout: "pipe",
        stderr: "pipe",
      });
      const requests = [
        { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } },
        { jsonrpc: "2.0", method: "notifications/initialized" },
        { jsonrpc: "2.0", id: 2, method: "tools/list" },
        {
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "memento_stats", arguments: {} },
        },
        {
          jsonrpc: "2.0",
          id: 4,
          method: "resources/read",
          params: { uri: "memento://archive/stats" },
        },
      ];
      proc.stdin.write(`${requests.map((r) => JSON.stringify(r)).join("\n")}\n`);
      proc.stdin.end();
      const stdout = await new Response(proc.stdout).text();
      await proc.exited;
      const lines = stdout
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as Record<string, unknown>);
      expect(lines.length).toBe(4);
      expect((lines[0].result as { serverInfo: { name: string } }).serverInfo.name).toBe("memento");
      expect((lines[1].result as { tools: unknown[] }).tools.length).toBe(AGENT_TOOLS.length);
      const toolText = (lines[2].result as { content: Array<{ text: string }> }).content[0].text;
      expect(JSON.parse(toolText).totalPosts).toBe(3);
      const resText = (lines[3].result as { contents: Array<{ text: string }> }).contents[0].text;
      expect(JSON.parse(resText).activePosts).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
