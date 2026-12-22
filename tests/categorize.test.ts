import { describe, expect, test } from "bun:test";

import {
  categoryMatches,
  derivePost,
  facetCounts,
  isRemoved,
  selectDerived,
  setCategory,
} from "@/lib/categorize";
import type { ArchiveQuery, Category, Post } from "@/lib/types";
import { DEFAULT_QUERY } from "@/lib/types";

function post(overrides: Partial<Post> = {}): Post {
  return {
    id: "100",
    author: { id: "u1", name: "Ada Lovelace", handle: "ada", avatarUrl: null, verified: false },
    text: "Analytical engine notes",
    createdAt: 1_700_000_000_000,
    lang: "en",
    media: [],
    links: [],
    quoted: null,
    metrics: { likes: 10, replies: 1, reposts: 2, bookmarks: 3, views: 100 },
    sources: { bookmarks: { firstSeenAt: 1000, lastSeenAt: 1000, removedAt: null } },
    manualCategories: [],
    hiddenCategories: [],
    firstSeenAt: 1000,
    lastSeenAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

function category(overrides: Partial<Category> = {}): Category {
  return {
    id: "cat-design",
    name: "Design",
    color: "violet",
    keywords: [],
    authors: [],
    domains: [],
    createdAt: 1,
    ...overrides,
  };
}

describe("category rules", () => {
  test("matches keywords case-insensitively in post and quoted text", () => {
    const design = category({ keywords: ["design", "typography"] });
    expect(categoryMatches(post({ text: "Great DESIGN systems" }), design)).toBe(true);
    const quoted = post({
      text: "Look at this",
      quoted: {
        id: "q1",
        author: { id: "u2", name: "Bob", handle: "bob", avatarUrl: null, verified: false },
        text: "Typography matters",
        createdAt: 1,
        media: [],
        links: [],
      },
    });
    expect(categoryMatches(quoted, design)).toBe(true);
    expect(categoryMatches(post({ text: "unrelated" }), design)).toBe(false);
  });

  test("matches authors with or without @ and via quoted author", () => {
    const cat = category({ authors: ["@Rauchg", "grace"] });
    expect(categoryMatches(post({ author: { ...post().author, handle: "rauchg" } }), cat)).toBe(
      true,
    );
    const quoted = post({
      quoted: {
        id: "q1",
        author: { id: "u2", name: "Grace", handle: "grace", avatarUrl: null, verified: false },
        text: "hi",
        createdAt: 1,
        media: [],
        links: [],
      },
    });
    expect(categoryMatches(quoted, cat)).toBe(true);
  });

  test("matches domains including subdomains and ignores www", () => {
    const dev = category({ domains: ["github.com", "https://www.figma.com/files"] });
    const withLink = post({
      links: [
        { url: "https://docs.github.com/en", display: "docs.github.com", short: "https://t.co/x" },
      ],
    });
    expect(categoryMatches(withLink, dev)).toBe(true);
    const figma = post({
      links: [{ url: "https://figma.com/file/1", display: "figma.com", short: "https://t.co/y" }],
    });
    expect(categoryMatches(figma, dev)).toBe(true);
    const evil = post({
      links: [
        { url: "https://notgithub.com/x", display: "notgithub.com", short: "https://t.co/z" },
      ],
    });
    expect(categoryMatches(evil, dev)).toBe(false);
    expect(categoryMatches(post({ links: [] }), dev)).toBe(false);
  });

  test("manual categories win and hidden categories suppress auto matches", () => {
    const design = category({ keywords: ["analytical"] });
    const ai = category({ id: "cat-ai", name: "AI", keywords: ["engine"] });
    const base = post({ manualCategories: ["cat-ai"] });
    const derived = derivePost(base, [design, ai]);
    expect(derived.autoCategories.sort()).toEqual(["cat-ai", "cat-design"]);
    expect(derived.categories.sort()).toEqual(["cat-ai", "cat-design"]);

    const hidden = derivePost(post({ hiddenCategories: ["cat-design"] }), [design, ai]);
    expect(hidden.autoCategories).toContain("cat-design");
    expect(hidden.categories).not.toContain("cat-design");

    const manualId = setCategory(base, "cat-design", true);
    expect(manualId.manualCategories).toContain("cat-design");
    const removed = setCategory(manualId, "cat-ai", false);
    expect(removed.manualCategories).not.toContain("cat-ai");
    expect(removed.hiddenCategories).toContain("cat-ai");
    expect(derivePost(removed, [design, ai]).categories).toEqual(["cat-design"]);
  });

  test("ignores manual category ids that no longer exist", () => {
    const derived = derivePost(post({ manualCategories: ["deleted-id"] }), [category()]);
    expect(derived.categories).toEqual([]);
  });
});

describe("filtering, sorting and facets", () => {
  const design = category({ id: "design", keywords: ["design"] });
  const ai = category({ id: "ai", keywords: ["ai"] });
  const posts: Post[] = [
    post({
      id: "1",
      text: "Design system notes",
      createdAt: 300,
      firstSeenAt: 3000,
      metrics: { likes: 5, replies: 0, reposts: 1, bookmarks: 0, views: 10 },
      sources: { bookmarks: { firstSeenAt: 1, lastSeenAt: 1, removedAt: null } },
    }),
    post({
      id: "2",
      author: { id: "u2", name: "Grace Hopper", handle: "grace", avatarUrl: null, verified: true },
      text: "AI compilers",
      createdAt: 100,
      firstSeenAt: 1000,
      metrics: { likes: 50, replies: 4, reposts: 10, bookmarks: 9, views: 500 },
      sources: {
        bookmarks: { firstSeenAt: 1, lastSeenAt: 1, removedAt: 1 },
        likes: { firstSeenAt: 2, lastSeenAt: 2, removedAt: null },
      },
      media: [
        {
          id: "m",
          kind: "video",
          url: "https://pbs.twimg.com/p.jpg",
          alt: null,
          width: 1,
          height: 1,
          videoUrl: "https://video/v.mp4",
          durationMs: 1000,
        },
      ],
    }),
    post({
      id: "3",
      author: { id: "u3", name: "Lin", handle: "lin", avatarUrl: null, verified: false },
      text: "Untagged post",
      createdAt: 200,
      firstSeenAt: 2000,
      metrics: { likes: 0, replies: 0, reposts: 0, bookmarks: 0, views: 0 },
      links: [{ url: "https://example.com/a", display: "example.com/a", short: "https://t.co/a" }],
      sources: { likes: { firstSeenAt: 2, lastSeenAt: 2, removedAt: 5 } },
    }),
  ];
  const derived = posts.map((p) => derivePost(p, [design, ai]));

  function query(overrides: Partial<ArchiveQuery> = {}): ArchiveQuery {
    return { ...DEFAULT_QUERY, ...overrides };
  }

  test("filters by source, category, uncategorized, author, media, removed and search", () => {
    const ids = (q: ArchiveQuery) => selectDerived(derived, q).map((item) => item.post.id);
    expect(ids(query({ source: "all" }))).toEqual(["1", "3", "2"]);
    expect(ids(query({ source: "likes" }))).toEqual(["3", "2"]);
    expect(ids(query({ category: "design" }))).toEqual(["1"]);
    expect(ids(query({ category: "uncategorized" }))).toEqual(["3"]);
    expect(ids(query({ author: "grace" }))).toEqual(["2"]);
    expect(ids(query({ media: "video" }))).toEqual(["2"]);
    expect(ids(query({ media: "links" }))).toEqual(["3"]);
    expect(ids(query({ media: "none" }))).toEqual(["1"]);
    expect(ids(query({ removedOnly: true }))).toEqual(["3"]);
    expect(ids(query({ search: "design notes" }))).toEqual(["1"]);
    expect(ids(query({ search: "grace ai" }))).toEqual(["2"]);
    expect(ids(query({ search: "nobody" }))).toEqual([]);
  });

  test("sorts newest, oldest, saved and popular", () => {
    const ids = (sort: ArchiveQuery["sort"]) =>
      selectDerived(derived, query({ sort })).map((item) => item.post.id);
    expect(ids("newest")).toEqual(["1", "3", "2"]);
    expect(ids("oldest")).toEqual(["2", "3", "1"]);
    expect(ids("saved")).toEqual(["1", "3", "2"]);
    expect(ids("popular")).toEqual(["2", "1", "3"]);
  });

  test("treats a post as removed only when every source is removed", () => {
    expect(isRemoved(posts[1])).toBe(false);
    expect(isRemoved(posts[2])).toBe(true);
  });

  test("facet counts respect other filters but not their own", () => {
    const facets = facetCounts(derived, query({ source: "likes" }));
    expect(facets.categories).toEqual({ ai: 1 });
    expect(facets.uncategorized).toBe(1);
    expect(facets.sources).toEqual({ bookmarks: 2, likes: 2 });
    expect(facets.authors.map((a) => [a.handle, a.count])).toEqual([
      ["grace", 1],
      ["lin", 1],
    ]);
    expect(facets.total).toBe(2);

    const searchFacets = facetCounts(derived, query({ search: "design" }));
    expect(searchFacets.categories).toEqual({ design: 1 });
    expect(searchFacets.sources).toEqual({ bookmarks: 1, likes: 0 });
  });
});
