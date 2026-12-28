import { describe, expect, test } from "bun:test";

import {
  categoryMatches,
  compileSearch,
  derivePost,
  derivePosts,
  facetCounts,
  groupCategories,
  isPinnedCategory,
  isRemoved,
  queryArchive,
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

  test("derivePosts reuses cached entries until the post or categories array changes", () => {
    const cats = [category({ keywords: ["analytical"] })];
    const p1 = post({ id: "1" });
    const p2 = post({ id: "2", text: "Other note" });
    const first = derivePosts([p1, p2], cats);
    const updatedP2 = { ...p2, manualCategories: [cats[0].id] };
    const second = derivePosts([p1, updatedP2], cats);
    expect(second[0]).toBe(first[0]);
    expect(second[1]).not.toBe(first[1]);
    expect(second[1].categories).toEqual([cats[0].id]);

    const nextCats = [...cats, category({ id: "cat-other", name: "Other", keywords: ["other"] })];
    const third = derivePosts([p1, updatedP2], nextCats);
    expect(third[0]).not.toBe(first[0]);
    expect(third[1].categories.sort()).toEqual([cats[0].id, "cat-other"].sort());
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
      sources: { bookmarks: { firstSeenAt: 1, lastSeenAt: 1, removedAt: null } },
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
      sources: { bookmarks: { firstSeenAt: 2, lastSeenAt: 2, removedAt: 5 } },
    }),
  ];
  const derived = posts.map((p) => derivePost(p, [design, ai]));

  function query(overrides: Partial<ArchiveQuery> = {}): ArchiveQuery {
    return { ...DEFAULT_QUERY, ...overrides };
  }

  test("filters by category, uncategorized, author, media, removed and search", () => {
    const ids = (q: ArchiveQuery) => selectDerived(derived, q).map((item) => item.post.id);
    expect(ids(query())).toEqual(["1", "3", "2"]);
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
    const facets = facetCounts(derived, query({ category: "design" }));
    expect(facets.categories).toEqual({ design: 1, ai: 1 });
    expect(facets.uncategorized).toBe(1);
    expect(facets.authors.map((a) => [a.handle, a.count])).toEqual([["ada", 1]]);
    expect(facets.total).toBe(1);

    const searchFacets = facetCounts(derived, query({ search: "design" }));
    expect(searchFacets.categories).toEqual({ design: 1 });
    expect(searchFacets.uncategorized).toBe(0);
  });

  describe("sidebar category groups", () => {
    const cat = (id: string, name: string, extra: Partial<Category> = {}): Category => ({
      id,
      name,
      color: "violet",
      keywords: [],
      authors: [],
      domains: [],
      createdAt: 1,
      ...extra,
    });

    test("defaults the go-to shelves and groups basics, apps, and topics", () => {
      const categories = [
        cat("cat-performance", "Performance"),
        cat("cat-design", "Design & UI"),
        cat("cat-cf-ci", "cf-ci"),
        cat("cat-crm", "CRM & Sales"),
        cat("cat-paperless", "Paperless"),
        cat("cat-engineering", "Engineering & Code"),
        cat("cat-seo", "SEO & Search Visibility"),
        cat("cat-documentation", "Docs & Writing"),
        cat("cat-ai", "AI & Agents"),
        cat("cat-t3-code", "T3 Code"),
        cat("cat-custom-1", "Zebra Topic"),
        cat("cat-agent-skills", "Agent Skills"),
      ];
      const groups = groupCategories(categories);
      expect(groups.pinned.map((c) => c.id)).toEqual(["cat-documentation", "cat-performance"]);
      expect(groups.basics.map((c) => c.id)).toEqual(["cat-design", "cat-engineering", "cat-ai"]);
      expect(groups.apps.map((c) => c.id)).toEqual([
        "cat-agent-skills",
        "cat-cf-ci",
        "cat-crm",
        "cat-paperless",
      ]);
      expect(groups.topics.map((c) => c.id)).toEqual(["cat-seo", "cat-t3-code", "cat-custom-1"]);
      const all = [...groups.pinned, ...groups.basics, ...groups.apps, ...groups.topics];
      expect(new Set(all.map((c) => c.id)).size).toBe(categories.length);
    });

    test("explicit pinned flags win over defaults in both directions", () => {
      const custom = cat("cat-x", "Weekly Review", { pinned: true });
      const unpinnedDefault = cat("cat-crm", "CRM & Sales", { pinned: false });
      expect(isPinnedCategory(custom)).toBe(true);
      expect(isPinnedCategory(unpinnedDefault)).toBe(false);
      expect(isPinnedCategory(cat("cat-crm", "CRM & Sales"))).toBe(true);
      const groups = groupCategories([custom, unpinnedDefault]);
      expect(groups.pinned.map((c) => c.id)).toEqual(["cat-x"]);
      expect(groups.apps.map((c) => c.id)).toEqual(["cat-crm"]);
    });

    test("user-created categories fall into Topics alphabetically", () => {
      const groups = groupCategories([
        cat("u2", "Beta"),
        cat("u1", "Alpha"),
        cat("u3", "Gamma", { pinned: true }),
      ]);
      expect(groups.topics.map((c) => c.name)).toEqual(["Alpha", "Beta"]);
      expect(groups.pinned.map((c) => c.name)).toEqual(["Gamma"]);
    });
  });

  describe("search matching", () => {
    const matchIds = (items: Post[], search: string) =>
      selectDerived(
        items.map((p) => derivePost(p, [])),
        query({ search }),
      ).map((item) => item.post.id);

    test("matches short terms on word and camelCase boundaries, not inside unrelated words", () => {
      const sample: Post[] = [
        post({ id: "noise-built", text: "I built a fast tool and rebuilt it quickly" }),
        post({ id: "noise-guide", text: "A quick guide that requires continuing the suite" }),
        post({ id: "noise-misc", text: "Genuine fluid circuit acquisition with uuid and gpui" }),
        post({ id: "exact-upper", text: "Clean UI components for web apps" }),
        post({ id: "hyphen", text: "Introducing blood-ui for native desktop" }),
        post({ id: "slash", text: "Great UI/UX patterns for dashboards" }),
        post({ id: "plural", text: "Designing calm UIs that stay fast" }),
        post({ id: "underscore", text: "Check out ui_kit templates" }),
        post({
          id: "camelcase",
          text: "Released v2 today",
          links: [
            {
              url: "https://github.com/Mail-0/BloodUI",
              display: "github.com/Mail-0/BloodUI",
              short: "https://t.co/u",
            },
          ],
        }),
        post({ id: "hashtag", text: "Daily inspiration #UI" }),
        post({ id: "uikit", text: "Exploring UIKit navigation patterns" }),
      ];

      expect(matchIds(sample, "UI").sort()).toEqual(
        [
          "camelcase",
          "exact-upper",
          "hashtag",
          "hyphen",
          "plural",
          "slash",
          "uikit",
          "underscore",
        ].sort(),
      );
      expect(matchIds(sample, "ui").sort()).toEqual(matchIds(sample, "UI").sort());
    });

    test("handles other short acronyms, punctuation terms, and exact quoted phrases", () => {
      const sample: Post[] = [
        post({ id: "pr-noise", text: "Pretty probable product project prompt problem" }),
        post({ id: "pr-hit", text: "Merged 3 PRs before noon" }),
        post({ id: "ai-noise", text: "Wait, explain this main email detail again" }),
        post({ id: "ai-hit", text: "OpenAI released a new model" }),
        post({ id: "cpp-noise", text: "Weird abc++ token" }),
        post({ id: "cpp-hit", text: "Modern C++ tips for speed" }),
        post({ id: "phrase-hit", text: "A thoughtful design system beats ad-hoc styles" }),
        post({ id: "phrase-plural", text: "A thoughtful design systems article" }),
        post({ id: "phrase-split", text: "Good design matters in every system" }),
        post({ id: "ui-plural", text: "Designing calm UIs" }),
        post({ id: "ui-exact", text: "Designing calm UI" }),
      ];

      expect(matchIds(sample, "PR")).toEqual(["pr-hit"]);
      expect(matchIds(sample, "AI")).toEqual(["ai-hit"]);
      expect(matchIds(sample, "C++")).toEqual(["cpp-hit"]);
      expect(matchIds(sample, '"UI"')).toEqual(["ui-exact"]);
      expect(matchIds(sample, '"UI')).toEqual(["ui-exact"]);
      expect(matchIds(sample, '"design system"')).toEqual(["phrase-hit"]);
      expect(matchIds(sample, "design system").sort()).toEqual(
        ["phrase-hit", "phrase-plural", "phrase-split"].sort(),
      );
    });

    test("supports #tags, @handle prefixes, media alt text, and longer substrings", () => {
      const sample: Post[] = [
        post({ id: "tag-hit", text: "Fresh shots #ui today" }),
        post({ id: "tag-noise", text: "Internal #uid token" }),
        post({
          id: "handle-ui",
          author: { ...post().author, handle: "uiakanksha_", name: "Akanksha" },
          text: "Morning sketch",
        }),
        post({
          id: "handle-built",
          author: { ...post().author, handle: "builder", name: "Builder" },
          text: "Shipping notes",
        }),
        post({
          id: "alt-hit",
          text: "Look at this",
          media: [
            {
              id: "m1",
              kind: "photo",
              url: "https://pbs.twimg.com/media/1.jpg",
              alt: "Screenshot of a minimal UI sidebar",
              width: 800,
              height: 600,
              videoUrl: null,
              durationMs: null,
            },
          ],
        }),
      ];

      expect(matchIds(sample, "#ui")).toEqual(["tag-hit"]);
      expect(matchIds(sample, "@ui")).toEqual(["handle-ui"]);
      expect(matchIds(sample, "@builder")).toEqual(["handle-built"]);
      expect(matchIds(sample, "UI").sort()).toEqual(["alt-hit", "tag-hit"].sort());
      expect(matchIds(sample, "build")).toEqual(["handle-built"]);
      expect(compileSearch('  ""  ').empty).toBe(true);
    });

    test("facet counts use the same word-boundary search semantics", () => {
      const uiCat = category({ id: "ui", keywords: ["ui"] });
      const items = [
        derivePost(post({ id: "1", text: "I built a CLI tool" }), [uiCat]),
        derivePost(post({ id: "2", text: "Clean UI polish" }), [uiCat]),
      ];
      const facets = facetCounts(items, query({ search: "UI" }));
      expect(facets.total).toBe(1);
      expect(facets.categories).toEqual({ ui: 1 });
    });

    test("supports negation, field operators, relevance sort, and single-pass queryArchive", () => {
      const sample: Post[] = [
        post({
          id: "video-ui",
          author: { ...post().author, handle: "designfan", name: "Design Fan" },
          text: "Quick clip of a clean UI",
          createdAt: 300,
          media: [
            {
              id: "mv",
              kind: "video",
              url: "https://pbs.twimg.com/v.jpg",
              alt: null,
              width: 1280,
              height: 720,
              videoUrl: "https://video/v.mp4",
              durationMs: 2000,
            },
          ],
          links: [
            {
              url: "https://docs.github.com/ui",
              display: "docs.github.com/ui",
              short: "https://t.co/1",
            },
          ],
        }),
        post({
          id: "quoted-ui",
          author: { ...post().author, handle: "other", name: "Other" },
          text: "Interesting thread",
          createdAt: 400,
          quoted: {
            id: "q1",
            author: { ...post().author, handle: "qauthor", name: "Q" },
            text: "We refined the UI",
            createdAt: 100,
            media: [],
            links: [],
          },
        }),
        post({
          id: "strong-ui",
          author: { ...post().author, handle: "ui_wizard", name: "UI Wizard" },
          text: "UI systems and UI polish make UI feel alive",
          createdAt: 100,
          links: [
            {
              url: "https://figma.com/file/1",
              display: "figma.com/file/1",
              short: "https://t.co/2",
            },
          ],
        }),
        post({
          id: "removed-ui",
          author: { ...post().author, handle: "gone", name: "Gone" },
          text: "Archived UI note",
          createdAt: 200,
          sources: { bookmarks: { firstSeenAt: 1, lastSeenAt: 1, removedAt: 500 } },
        }),
      ];
      const items = sample.map((p) => derivePost(p, []));
      const ids = (search: string, sort: ArchiveQuery["sort"] = "newest") =>
        selectDerived(items, query({ search, sort })).map((item) => item.post.id);

      expect(ids("UI -clip").sort()).toEqual(["quoted-ui", "removed-ui", "strong-ui"]);
      expect(ids("UI -has:video").sort()).toEqual(["quoted-ui", "removed-ui", "strong-ui"]);
      expect(ids("UI has:video")).toEqual(["video-ui"]);
      expect(ids("UI has:quote")).toEqual(["quoted-ui"]);
      expect(ids("domain:github.com")).toEqual(["video-ui"]);
      expect(ids("site:figma.com")).toEqual(["strong-ui"]);
      expect(ids("from:ui_")).toEqual(["strong-ui"]);
      expect(ids("UI is:removed")).toEqual(["removed-ui"]);
      expect(ids("UI is:active").sort()).toEqual(["quoted-ui", "strong-ui", "video-ui"]);
      expect(ids("UI -domain:github.com").sort()).toEqual(["quoted-ui", "removed-ui", "strong-ui"]);

      // Relevance ranks author + multiple main-text UI hits above quoted-only mention.
      const ranked = ids("UI", "relevance");
      expect(ranked[0]).toBe("strong-ui");
      expect(ranked[ranked.length - 1]).toBe("quoted-ui");

      // Single-pass queryArchive matches selectDerived + facetCounts identically.
      const qr = queryArchive(items, query({ search: "UI", sort: "relevance" }));
      expect(qr.visible.map((item) => item.post.id)).toEqual(ranked);
      expect(qr.facets.total).toBe(4);
      expect(qr.highlightRegex).not.toBeNull();
    });

    test("handles @mention prefixes in post text and URL-like colons as plain text", () => {
      const sample: Post[] = [
        post({ id: "mention", text: "Shoutout to @ui_craft for this layout" }),
        post({ id: "time", text: "Meeting at 12:30 sharp" }),
      ];
      const items = sample.map((p) => derivePost(p, []));
      expect(selectDerived(items, query({ search: "@ui" })).map((i) => i.post.id)).toEqual([
        "mention",
      ]);
      expect(selectDerived(items, query({ search: "12:30" })).map((i) => i.post.id)).toEqual([
        "time",
      ]);
    });
  });
});
