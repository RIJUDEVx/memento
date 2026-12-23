import { computeArchiveAnalytics } from "./analytics";
import {
  cleanAuthorTerm,
  cleanDomainTerm,
  type DerivedPost,
  derivePosts,
  facetCounts,
  groupCategories,
  isRemoved,
  postHosts,
} from "./categorize";
import { formatFullDate, xPostUrl } from "./format";
import {
  type ArchiveQuery,
  type Category,
  DEFAULT_QUERY,
  type MediaFilter,
  type Post,
  type SortOrder,
  type SyncMeta,
} from "./types";

export const AGENT_TOOL_NAMES = [
  "memento_stats",
  "memento_storage_analytics",
  "memento_search_posts",
  "memento_get_post",
  "memento_list_categories",
  "memento_list_domains",
  "memento_find_similar",
  "memento_export_digest",
] as const;

export type AgentToolName = (typeof AGENT_TOOL_NAMES)[number];

export interface AgentToolDefinition {
  name: AgentToolName;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {
    readOnlyHint: true;
    idempotentHint: true;
  };
}

export const AGENT_TOOLS: readonly AgentToolDefinition[] = [
  {
    name: "memento_stats",
    title: "Archive statistics",
    description:
      "Get an overview of the local X Bookmarks archive: totals, removed count, media breakdown, date range, sync status, top authors, and grouped category counts.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, idempotentHint: true },
  },
  {
    name: "memento_storage_analytics",
    title: "Storage & archive analytics",
    description:
      "Estimate local storage footprint by component (post text, quoted posts, media metadata, links, categories, sync metadata), list the largest posts, monthly volume, and top categories/authors/domains.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, idempotentHint: true },
  },
  {
    name: "memento_search_posts",
    title: "Search and browse bookmarks",
    description:
      "Filter, search, sort, and paginate archived bookmarks. Returns compact post digests by default to save tokens, or full objects / Markdown when requested.",
    inputSchema: {
      type: "object",
      properties: {
        category: {
          type: "string",
          description: 'Category id, "all", or "uncategorized".',
        },
        search: {
          type: "string",
          description: "Case-insensitive keywords (all space-separated terms must match).",
        },
        author: { type: "string", description: "Author handle (with or without @)." },
        domain: {
          type: "string",
          description: "Filter to posts linking to this domain (matches subdomains).",
        },
        media: {
          type: "string",
          enum: ["any", "media", "video", "image", "links", "none"],
        },
        after: {
          type: ["string", "number"],
          description: "Only posts created at or after this ISO date or Unix ms timestamp.",
        },
        before: {
          type: ["string", "number"],
          description: "Only posts created at or before this ISO date or Unix ms timestamp.",
        },
        removedOnly: {
          type: "boolean",
          description: "Only posts no longer present in X Bookmarks.",
        },
        sort: {
          type: "string",
          enum: ["newest", "oldest", "saved", "popular"],
        },
        limit: { type: "number", minimum: 1, maximum: 100, default: 20 },
        offset: { type: "number", minimum: 0, default: 0 },
        format: { type: "string", enum: ["compact", "full", "markdown"], default: "compact" },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true },
  },
  {
    name: "memento_get_post",
    title: "Get full bookmark",
    description:
      "Retrieve complete details for one archived post by id, including full text, quoted post, media items/URLs/alt text, expanded links, metrics, and category assignments.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Post id (tweet rest_id)." },
      },
      required: ["id"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true },
  },
  {
    name: "memento_list_categories",
    title: "List categories",
    description:
      "List all categories grouped like the Memento sidebar (apps, pinned, basics, topics) with their auto-sort rules, colors, pin flags, and live post counts.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, idempotentHint: true },
  },
  {
    name: "memento_list_domains",
    title: "List linked domains",
    description:
      "List the most frequently linked domains across archived bookmarks (optionally scoped to one category), with counts and sample author handles.",
    inputSchema: {
      type: "object",
      properties: {
        category: {
          type: "string",
          description: 'Optional category id, "all", or "uncategorized".',
        },
        limit: { type: "number", minimum: 1, maximum: 200, default: 30 },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true },
  },
  {
    name: "memento_find_similar",
    title: "Find related bookmarks",
    description:
      "Find related archived bookmarks using local lexical relevance, shared link domains, and shared authors (no network or embeddings required).",
    inputSchema: {
      type: "object",
      properties: {
        postId: { type: "string", description: "Find bookmarks similar to this archived post id." },
        text: { type: "string", description: "Free-text query to match related bookmarks." },
        limit: { type: "number", minimum: 1, maximum: 50, default: 10 },
        excludeSelf: { type: "boolean", default: true },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true },
  },
  {
    name: "memento_export_digest",
    title: "Export bookmark digest",
    description:
      "Export filtered bookmarks as structured Markdown (grouped by category, date, or flat) or JSON.",
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "string" },
        search: { type: "string" },
        author: { type: "string" },
        domain: { type: "string" },
        media: { type: "string", enum: ["any", "media", "video", "image", "links", "none"] },
        after: { type: ["string", "number"] },
        before: { type: ["string", "number"] },
        removedOnly: { type: "boolean" },
        sort: { type: "string", enum: ["newest", "oldest", "saved", "popular"] },
        limit: { type: "number", minimum: 1, maximum: 500, default: 50 },
        format: { type: "string", enum: ["markdown", "json"], default: "markdown" },
        groupBy: { type: "string", enum: ["none", "category", "date"], default: "none" },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true },
  },
];

export interface ArchiveSnapshot {
  version: 1;
  source: "memento";
  exportedAt: number;
  posts: Post[];
  categories: Category[];
  syncMeta: SyncMeta | null;
}

export interface AgentToolContext {
  getState(): Promise<{
    posts: Post[];
    categories: Category[];
    syncMeta: SyncMeta | null;
  }>;
}

export type AgentToolResult = { ok: true; result: unknown } | { ok: false; error: string };

const MEDIA_FILTERS: readonly MediaFilter[] = ["any", "media", "video", "image", "links", "none"];
const SORT_ORDERS: readonly SortOrder[] = ["newest", "oldest", "saved", "popular"];

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "but",
  "by",
  "for",
  "from",
  "has",
  "have",
  "how",
  "in",
  "is",
  "it",
  "its",
  "more",
  "not",
  "of",
  "on",
  "or",
  "our",
  "out",
  "so",
  "that",
  "the",
  "their",
  "there",
  "these",
  "this",
  "to",
  "up",
  "was",
  "we",
  "what",
  "when",
  "which",
  "who",
  "will",
  "with",
  "you",
  "your",
  "http",
  "https",
  "www",
  "com",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isAgentToolName(value: unknown): value is AgentToolName {
  return typeof value === "string" && (AGENT_TOOL_NAMES as readonly string[]).includes(value);
}

function asOptionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function asFiniteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const num = asFiniteNumber(value);
  if (num === undefined) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(num)));
}

function parseTimestamp(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function truncateText(text: string, max: number): { text: string; truncated: boolean } {
  if (text.length <= max) return { text, truncated: false };
  return { text: `${text.slice(0, max - 1).trimEnd()}…`, truncated: true };
}

function hostMatches(hosts: readonly string[], domain: string): boolean {
  const wanted = cleanDomainTerm(domain);
  if (!wanted) return true;
  return hosts.some((host) => host === wanted || host.endsWith(`.${wanted}`));
}

function buildFilterQuery(args: Record<string, unknown>): {
  query: ArchiveQuery;
  domain?: string;
  after?: number;
  before?: number;
} {
  const rawMedia = asOptionalString(args.media);
  const media: MediaFilter =
    rawMedia && (MEDIA_FILTERS as readonly string[]).includes(rawMedia)
      ? (rawMedia as MediaFilter)
      : DEFAULT_QUERY.media;
  const rawSort = asOptionalString(args.sort);
  const sort: SortOrder =
    rawSort && (SORT_ORDERS as readonly string[]).includes(rawSort)
      ? (rawSort as SortOrder)
      : DEFAULT_QUERY.sort;
  const author = asOptionalString(args.author);
  return {
    query: {
      category: asOptionalString(args.category) ?? DEFAULT_QUERY.category,
      search: typeof args.search === "string" ? args.search : DEFAULT_QUERY.search,
      author: author ? cleanAuthorTerm(author) : DEFAULT_QUERY.author,
      media,
      removedOnly: args.removedOnly === true,
      sort,
    },
    domain: asOptionalString(args.domain),
    after: parseTimestamp(args.after),
    before: parseTimestamp(args.before),
  };
}

function filterDerived(
  derived: readonly DerivedPost[],
  args: Record<string, unknown>,
): { items: DerivedPost[]; query: ArchiveQuery } {
  const { query, domain, after, before } = buildFilterQuery(args);
  const terms = query.search.trim().toLowerCase().split(/\s+/).filter(Boolean);

  const items = derived
    .filter((item) => {
      const { post } = item;
      if (query.category !== "all") {
        if (query.category === "uncategorized") {
          if (item.categories.length > 0) return false;
        } else if (!item.categories.includes(query.category)) {
          return false;
        }
      }
      if (query.author && post.author.handle.toLowerCase() !== query.author) return false;
      if (terms.length > 0 && !terms.every((term) => item.haystack.includes(term))) return false;
      if (query.removedOnly && !isRemoved(post)) return false;
      if (query.media === "media" && post.media.length === 0) return false;
      if (
        query.media === "video" &&
        !post.media.some((m) => m.kind === "video" || m.kind === "gif")
      )
        return false;
      if (query.media === "image" && !post.media.some((m) => m.kind === "photo")) return false;
      if (query.media === "links" && post.links.length === 0) return false;
      if (query.media === "none" && (post.media.length > 0 || post.links.length > 0)) return false;
      if (domain && !hostMatches(item.hosts, domain)) return false;
      if (after !== undefined && post.createdAt < after) return false;
      if (before !== undefined && post.createdAt > before) return false;
      return true;
    })
    .sort((a, b) => {
      switch (query.sort) {
        case "newest":
          return b.post.createdAt - a.post.createdAt || b.post.id.localeCompare(a.post.id);
        case "oldest":
          return a.post.createdAt - b.post.createdAt || a.post.id.localeCompare(b.post.id);
        case "saved":
          return b.post.firstSeenAt - a.post.firstSeenAt || b.post.createdAt - a.post.createdAt;
        case "popular": {
          const aScore = (a.post.metrics?.likes ?? 0) + (a.post.metrics?.reposts ?? 0);
          const bScore = (b.post.metrics?.likes ?? 0) + (b.post.metrics?.reposts ?? 0);
          return bScore - aScore || b.post.createdAt - a.post.createdAt;
        }
      }
    });

  return { items, query };
}

function compactPost(item: DerivedPost, categoriesById: ReadonlyMap<string, Category>) {
  const { post } = item;
  const text = truncateText(post.text, 500);
  const quoted = post.quoted
    ? {
        id: post.quoted.id,
        author: `@${post.quoted.author.handle}`,
        text: truncateText(post.quoted.text, 240).text,
      }
    : null;
  return {
    id: post.id,
    url: xPostUrl(post.author.handle, post.id),
    author: { handle: post.author.handle, name: post.author.name },
    createdAt: new Date(post.createdAt).toISOString(),
    text: text.text,
    ...(text.truncated ? { truncated: true } : {}),
    categories: item.categories.map((id) => ({
      id,
      name: categoriesById.get(id)?.name ?? id,
    })),
    removed: isRemoved(post),
    ...(post.media.length > 0
      ? {
          media: post.media.map((m) => ({
            kind: m.kind,
            ...(m.alt ? { alt: truncateText(m.alt, 140).text } : {}),
          })),
        }
      : {}),
    ...(post.links.length > 0 ? { links: post.links.map((link) => link.url) } : {}),
    ...(quoted ? { quoted } : {}),
    ...(post.metrics
      ? {
          likes: post.metrics.likes,
          reposts: post.metrics.reposts,
          bookmarks: post.metrics.bookmarks,
          ...(post.metrics.views !== null ? { views: post.metrics.views } : {}),
        }
      : {}),
  };
}

function fullPost(item: DerivedPost, categoriesById: ReadonlyMap<string, Category>) {
  const { post } = item;
  return {
    ...post,
    url: xPostUrl(post.author.handle, post.id),
    removed: isRemoved(post),
    categories: item.categories.map((id) => ({
      id,
      name: categoriesById.get(id)?.name ?? id,
    })),
    autoCategories: item.autoCategories,
    hosts: item.hosts,
  };
}

function formatSinglePostMarkdown(
  item: DerivedPost,
  categoriesById: ReadonlyMap<string, Category>,
): string {
  const { post } = item;
  const catNames = item.categories.map((id) => categoriesById.get(id)?.name ?? id).filter(Boolean);
  const metaParts = [
    `@${post.author.handle}`,
    formatFullDate(post.createdAt),
    ...(isRemoved(post) ? ["REMOVED"] : []),
    ...(catNames.length > 0 ? [`[${catNames.join(", ")}]`] : []),
  ];
  const lines: string[] = [
    `### ${post.author.name} (${metaParts.join(" · ")})`,
    `Link: ${xPostUrl(post.author.handle, post.id)}`,
  ];
  if (post.text.trim()) {
    lines.push("", post.text.trim());
  }
  if (post.quoted) {
    lines.push("", `> **${post.quoted.author.name} (@${post.quoted.author.handle})**`);
    for (const line of post.quoted.text.trim().split("\n")) {
      lines.push(`> ${line}`);
    }
  }
  if (post.links.length > 0) {
    lines.push("", `Links: ${post.links.map((link) => link.url).join(", ")}`);
  }
  if (post.media.length > 0) {
    const mediaDesc = post.media.map((m) => (m.alt ? `${m.kind}: ${m.alt}` : m.kind));
    lines.push("", `Media: ${mediaDesc.join(" · ")}`);
  }
  return lines.join("\n");
}

export function formatPostsMarkdown(
  items: readonly DerivedPost[],
  categories: readonly Category[],
  options: { title?: string; groupBy?: "none" | "category" | "date" } = {},
): string {
  const categoriesById = new Map(categories.map((cat) => [cat.id, cat]));
  const header = options.title ?? `Memento Bookmarks (${items.length})`;
  const groupBy = options.groupBy ?? "none";
  if (items.length === 0) return `# ${header}\n\nNo matching bookmarks.`;

  if (groupBy === "none") {
    return [
      `# ${header}`,
      "",
      ...items.map((item) => formatSinglePostMarkdown(item, categoriesById)),
    ].join("\n\n");
  }

  const buckets = new Map<string, DerivedPost[]>();
  for (const item of items) {
    if (groupBy === "date") {
      const day = new Date(item.post.createdAt).toISOString().slice(0, 10);
      const list = buckets.get(day) ?? [];
      list.push(item);
      buckets.set(day, list);
    } else {
      const key =
        item.categories.length > 0
          ? (categoriesById.get(item.categories[0])?.name ?? item.categories[0])
          : "Uncategorized";
      const list = buckets.get(key) ?? [];
      list.push(item);
      buckets.set(key, list);
    }
  }

  const sections: string[] = [`# ${header}`];
  for (const [label, bucket] of buckets) {
    sections.push(`## ${label} (${bucket.length})`);
    for (const item of bucket) sections.push(formatSinglePostMarkdown(item, categoriesById));
  }
  return sections.join("\n\n");
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replaceAll(/https?:\/\/\S+/g, " ")
    .split(/[^a-z0-9_+#.-]+/)
    .map((token) => token.replace(/^[._+-]+|[._+-]+$/g, ""))
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token) && !/^\d+$/.test(token));
}

export function findSimilarPosts(
  derived: readonly DerivedPost[],
  categories: readonly Category[],
  options: { postId?: string; text?: string; limit?: number; excludeSelf?: boolean },
): Array<{ score: number; reasons: string[]; post: ReturnType<typeof compactPost> }> {
  const categoriesById = new Map(categories.map((cat) => [cat.id, cat]));
  const limit = Math.min(50, Math.max(1, Math.trunc(options.limit ?? 10)));
  const seed = options.postId
    ? (derived.find((item) => item.post.id === options.postId) ?? null)
    : null;
  const seedText = [options.text ?? "", seed?.post.text ?? "", seed?.post.quoted?.text ?? ""].join(
    " ",
  );
  const queryTokens = new Set(tokenize(seedText));
  const seedHosts = new Set(seed ? seed.hosts : []);
  const seedAuthors = new Set(
    seed
      ? [
          seed.post.author.handle.toLowerCase(),
          ...(seed.post.quoted ? [seed.post.quoted.author.handle.toLowerCase()] : []),
        ]
      : [],
  );
  if (queryTokens.size === 0 && seedHosts.size === 0 && seedAuthors.size === 0) return [];

  // Compute IDF weights across the archive for query tokens only.
  const df = new Map<string, number>();
  const docTokens = new Map<string, Set<string>>();
  for (const item of derived) {
    const tokens = new Set(tokenize(item.haystack));
    docTokens.set(item.post.id, tokens);
    for (const token of queryTokens) {
      if (tokens.has(token)) df.set(token, (df.get(token) ?? 0) + 1);
    }
  }
  const totalDocs = Math.max(1, derived.length);
  const idf = (token: string) => Math.log(1 + totalDocs / ((df.get(token) ?? 0) + 1));

  const scored: Array<{ score: number; reasons: string[]; item: DerivedPost }> = [];
  for (const item of derived) {
    if (options.excludeSelf !== false && seed && item.post.id === seed.post.id) continue;
    const tokens = docTokens.get(item.post.id);
    if (!tokens) continue;

    let score = 0;
    const sharedTerms: Array<{ token: string; weight: number }> = [];
    for (const token of queryTokens) {
      if (tokens.has(token)) {
        const weight = idf(token);
        score += weight;
        sharedTerms.push({ token, weight });
      }
    }
    const reasons: string[] = [];
    const sharedHosts = item.hosts.filter((host) => seedHosts.has(host));
    if (sharedHosts.length > 0) {
      score += sharedHosts.length * 2.5;
      reasons.push(`shared domain: ${sharedHosts.slice(0, 3).join(", ")}`);
    }
    const author = item.post.author.handle.toLowerCase();
    if (seedAuthors.has(author)) {
      score += 1.5;
      reasons.push(`same author: @${item.post.author.handle}`);
    }
    if (sharedTerms.length > 0) {
      sharedTerms.sort((a, b) => b.weight - a.weight);
      reasons.push(
        `terms: ${sharedTerms
          .slice(0, 4)
          .map((entry) => entry.token)
          .join(", ")}`,
      );
    }
    if (score > 0) scored.push({ score, reasons, item });
  }

  scored.sort((a, b) => b.score - a.score || b.item.post.createdAt - a.item.post.createdAt);
  return scored.slice(0, limit).map((entry) => ({
    score: Math.round(entry.score * 100) / 100,
    reasons: entry.reasons,
    post: compactPost(entry.item, categoriesById),
  }));
}

export function listDomains(
  derived: readonly DerivedPost[],
  limit = 30,
): {
  totalDomains: number;
  domains: Array<{ domain: string; count: number; sampleAuthors: string[] }>;
} {
  const counts = new Map<string, { count: number; authors: Set<string> }>();
  for (const item of derived) {
    for (const host of postHosts(item.post)) {
      const entry = counts.get(host) ?? { count: 0, authors: new Set<string>() };
      entry.count += 1;
      if (entry.authors.size < 4) entry.authors.add(`@${item.post.author.handle}`);
      counts.set(host, entry);
    }
  }
  const domains = [...counts.entries()]
    .map(([domain, entry]) => ({
      domain,
      count: entry.count,
      sampleAuthors: [...entry.authors],
    }))
    .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain));
  return {
    totalDomains: domains.length,
    domains: domains.slice(0, limit),
  };
}

export function buildArchiveSnapshot(
  posts: readonly Post[],
  categories: readonly Category[],
  syncMeta: SyncMeta | null,
  now = Date.now(),
): ArchiveSnapshot {
  return {
    version: 1,
    source: "memento",
    exportedAt: now,
    posts: [...posts],
    categories: [...categories],
    syncMeta,
  };
}

export function isArchiveSnapshot(value: unknown): value is ArchiveSnapshot {
  return (
    isRecord(value) &&
    value.version === 1 &&
    value.source === "memento" &&
    Array.isArray(value.posts) &&
    Array.isArray(value.categories)
  );
}

export async function executeAgentTool(
  name: string,
  rawArgs: unknown,
  ctx: AgentToolContext,
): Promise<AgentToolResult> {
  if (!isAgentToolName(name)) {
    return { ok: false, error: `Unknown tool: ${name}` };
  }
  const args = isRecord(rawArgs) ? rawArgs : {};

  const { posts, categories, syncMeta } = await ctx.getState();
  const derived = derivePosts(posts, categories);
  const categoriesById = new Map(categories.map((cat) => [cat.id, cat]));

  switch (name) {
    case "memento_stats": {
      const facets = facetCounts(derived, DEFAULT_QUERY);
      const groups = groupCategories(categories);
      let removed = 0;
      let withMedia = 0;
      let withVideo = 0;
      let withImage = 0;
      let withLinks = 0;
      let textOnly = 0;
      let oldest = Infinity;
      let newest = 0;
      for (const item of derived) {
        const { post } = item;
        if (isRemoved(post)) removed += 1;
        if (post.media.length > 0) withMedia += 1;
        if (post.media.some((m) => m.kind === "video" || m.kind === "gif")) withVideo += 1;
        if (post.media.some((m) => m.kind === "photo")) withImage += 1;
        if (post.links.length > 0) withLinks += 1;
        if (post.media.length === 0 && post.links.length === 0) textOnly += 1;
        if (post.createdAt < oldest) oldest = post.createdAt;
        if (post.createdAt > newest) newest = post.createdAt;
      }
      const summarize = (list: readonly Category[]) =>
        list.map((cat) => ({
          id: cat.id,
          name: cat.name,
          count: facets.categories[cat.id] ?? 0,
        }));
      return {
        ok: true,
        result: {
          totalPosts: posts.length,
          activePosts: posts.length - removed,
          removedPosts: removed,
          uncategorizedPosts: facets.uncategorized,
          categoryCount: categories.length,
          media: { withMedia, withVideo, withImage, withLinks, textOnly },
          dateRange:
            posts.length > 0
              ? {
                  oldest: new Date(oldest).toISOString(),
                  newest: new Date(newest).toISOString(),
                }
              : null,
          syncMeta,
          topAuthors: facets.authors.slice(0, 15),
          groups: {
            apps: summarize(groups.apps),
            pinned: summarize(groups.pinned),
            basics: summarize(groups.basics),
            topics: summarize(groups.topics),
          },
        },
      };
    }

    case "memento_storage_analytics":
      return { ok: true, result: computeArchiveAnalytics(posts, categories, syncMeta) };

    case "memento_search_posts": {
      const { items } = filterDerived(derived, args);
      const limit = clampInt(args.limit, 20, 1, 100);
      const offset = clampInt(args.offset, 0, 0, Math.max(0, items.length));
      const slice = items.slice(offset, offset + limit);
      const nextOffset = offset + slice.length < items.length ? offset + slice.length : null;
      const format = asOptionalString(args.format) ?? "compact";
      if (format === "markdown") {
        return {
          ok: true,
          result: {
            total: items.length,
            offset,
            limit,
            nextOffset,
            markdown: formatPostsMarkdown(slice, categories),
          },
        };
      }
      return {
        ok: true,
        result: {
          total: items.length,
          offset,
          limit,
          nextOffset,
          posts: slice.map((item) =>
            format === "full" ? fullPost(item, categoriesById) : compactPost(item, categoriesById),
          ),
        },
      };
    }

    case "memento_get_post": {
      const id = asOptionalString(args.id);
      if (!id) return { ok: false, error: "id is required" };
      const match = derived.find((item) => item.post.id === id);
      if (!match) return { ok: false, error: `No archived post found with id "${id}"` };
      return { ok: true, result: fullPost(match, categoriesById) };
    }

    case "memento_list_categories": {
      const facets = facetCounts(derived, DEFAULT_QUERY);
      const groups = groupCategories(categories);
      const mapCat = (cat: Category) => ({
        id: cat.id,
        name: cat.name,
        color: cat.color,
        pinned: cat.pinned,
        keywords: cat.keywords,
        authors: cat.authors,
        domains: cat.domains,
        count: facets.categories[cat.id] ?? 0,
      });
      return {
        ok: true,
        result: {
          totalUncategorized: facets.uncategorized,
          groups: {
            apps: groups.apps.map(mapCat),
            pinned: groups.pinned.map(mapCat),
            basics: groups.basics.map(mapCat),
            topics: groups.topics.map(mapCat),
          },
        },
      };
    }

    case "memento_list_domains": {
      const category = asOptionalString(args.category);
      const scoped = category ? filterDerived(derived, { category }).items : derived;
      const limit = clampInt(args.limit, 30, 1, 200);
      return { ok: true, result: listDomains(scoped, limit) };
    }

    case "memento_find_similar": {
      const postId = asOptionalString(args.postId);
      const text = asOptionalString(args.text);
      if (!postId && !text) return { ok: false, error: "Provide postId or text" };
      if (postId && !derived.some((item) => item.post.id === postId)) {
        return { ok: false, error: `No archived post found with id "${postId}"` };
      }
      const limit = clampInt(args.limit, 10, 1, 50);
      const results = findSimilarPosts(derived, categories, {
        postId,
        text,
        limit,
        excludeSelf: args.excludeSelf !== false,
      });
      return { ok: true, result: { count: results.length, results } };
    }

    case "memento_export_digest": {
      const { items } = filterDerived(derived, args);
      const limit = clampInt(args.limit, 50, 1, 500);
      const slice = items.slice(0, limit);
      const format = asOptionalString(args.format) ?? "markdown";
      if (format === "json") {
        return {
          ok: true,
          result: {
            total: items.length,
            exported: slice.length,
            posts: slice.map((item) => compactPost(item, categoriesById)),
          },
        };
      }
      const rawGroup = asOptionalString(args.groupBy);
      const groupBy = rawGroup === "category" || rawGroup === "date" ? rawGroup : "none";
      return {
        ok: true,
        result: {
          total: items.length,
          exported: slice.length,
          markdown: formatPostsMarkdown(slice, categories, { groupBy }),
        },
      };
    }
  }
}
