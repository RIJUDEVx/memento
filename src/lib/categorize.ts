import type { ArchiveQuery, AuthorFacet, Category, FacetCounts, MediaFilter, Post } from "./types";

export interface DerivedPost {
  post: Post;
  /** Categories whose rules match this post, before manual hides. */
  autoCategories: string[];
  /** Categories the post belongs to: auto (minus hidden) plus manual. */
  categories: string[];
  /** Lowercased author/text/link text prepared once for search. */
  haystack: string;
  /** Normalized link hosts prepared once for category rules. */
  hosts: string[];
}

export function cleanList(terms: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of terms) {
    const term = raw.trim().toLowerCase();
    if (!term || seen.has(term)) continue;
    seen.add(term);
    result.push(term);
  }
  return result;
}

export function cleanAuthorTerm(term: string): string {
  return term.trim().toLowerCase().replace(/^@+/, "");
}

export function cleanDomainTerm(term: string): string {
  return term
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "");
}

export function hasRules(category: Category): boolean {
  return category.keywords.length > 0 || category.authors.length > 0 || category.domains.length > 0;
}

export function hostsOf(url: string): string[] {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    return host ? [host] : [];
  } catch {
    return [];
  }
}

const hostsCache = new WeakMap<Post, string[]>();

export function postHosts(post: Post): string[] {
  const cached = hostsCache.get(post);
  if (cached) return cached;
  const urls = [
    ...post.links.map((link) => link.url),
    ...(post.quoted?.links.map((link) => link.url) ?? []),
  ];
  const hosts = new Set<string>();
  for (const url of urls) {
    for (const host of hostsOf(url)) hosts.add(host);
  }
  const result = [...hosts];
  hostsCache.set(post, result);
  return result;
}

interface PreparedCategory {
  id: string;
  keywords: string[];
  authors: string[];
  domains: string[];
}

function prepareCategory(category: Category): PreparedCategory {
  return {
    id: category.id,
    keywords: category.keywords.map((keyword) => keyword.toLowerCase()),
    authors: category.authors.map(cleanAuthorTerm),
    domains: category.domains.map(cleanDomainTerm),
  };
}

function ruleMatch(
  category: PreparedCategory,
  text: string,
  authors: ReadonlySet<string>,
  hosts: readonly string[],
): boolean {
  if (
    category.keywords.length === 0 &&
    category.authors.length === 0 &&
    category.domains.length === 0
  ) {
    return false;
  }
  for (const keyword of category.keywords) {
    if (keyword && text.includes(keyword)) return true;
  }
  for (const handle of category.authors) {
    if (handle && authors.has(handle)) return true;
  }
  for (const wanted of category.domains) {
    if (!wanted) continue;
    if (hosts.some((host) => host === wanted || host.endsWith(`.${wanted}`))) return true;
  }
  return false;
}

export function categoryMatches(post: Post, category: Category): boolean {
  if (!hasRules(category)) return false;
  const { text, authors } = postRuleInput(post);
  return ruleMatch(prepareCategory(category), text, authors, postHosts(post));
}

const haystackCache = new WeakMap<Post, string>();
const ruleInputCache = new WeakMap<Post, { text: string; authors: ReadonlySet<string> }>();
const derivedCache = new WeakMap<readonly Category[], WeakMap<Post, DerivedPost>>();

function postRuleInput(post: Post): { text: string; authors: ReadonlySet<string> } {
  const cached = ruleInputCache.get(post);
  if (cached) return cached;
  const input = {
    text: `${post.text}\n${post.quoted?.text ?? ""}`.toLowerCase(),
    authors: new Set([
      post.author.handle.toLowerCase(),
      ...(post.quoted ? [post.quoted.author.handle.toLowerCase()] : []),
    ]),
  };
  ruleInputCache.set(post, input);
  return input;
}

function deriveWithPrepared(
  post: Post,
  prepared: readonly PreparedCategory[],
  known: ReadonlySet<string>,
): DerivedPost {
  const auto: string[] = [];
  const hidden = new Set(post.hiddenCategories);
  const effective = new Set<string>();
  const { text, authors } = postRuleInput(post);
  const hosts = postHosts(post);
  for (const category of prepared) {
    if (ruleMatch(category, text, authors, hosts)) {
      auto.push(category.id);
      if (!hidden.has(category.id)) effective.add(category.id);
    }
  }
  for (const id of post.manualCategories) {
    if (known.has(id)) effective.add(id);
  }
  let haystack = haystackCache.get(post);
  if (!haystack) {
    haystack = searchText(post).toLowerCase();
    haystackCache.set(post, haystack);
  }
  return {
    post,
    autoCategories: auto,
    categories: [...effective],
    haystack,
    hosts,
  };
}

export function derivePost(post: Post, categories: readonly Category[]): DerivedPost {
  const prepared = categories.map(prepareCategory);
  return deriveWithPrepared(post, prepared, new Set(prepared.map((category) => category.id)));
}

export function derivePosts(
  posts: readonly Post[],
  categories: readonly Category[],
): DerivedPost[] {
  let byPost = derivedCache.get(categories);
  if (!byPost) {
    byPost = new WeakMap();
    derivedCache.set(categories, byPost);
  }
  let prepared: PreparedCategory[] | null = null;
  let known: Set<string> | null = null;
  return posts.map((post) => {
    const cached = byPost.get(post);
    if (cached) return cached;
    if (!prepared) {
      prepared = categories.map(prepareCategory);
      known = new Set(prepared.map((category) => category.id));
    }
    const derived = deriveWithPrepared(post, prepared, known!);
    byPost.set(post, derived);
    return derived;
  });
}

export function isRemoved(post: Post): boolean {
  const bookmark = post.sources.bookmarks;
  if (bookmark) return bookmark.removedAt !== null;
  const states = Object.values(post.sources);
  return states.length > 0 && states.every((state) => state && state.removedAt !== null);
}

export function isRemovedFrom(post: Post, source: keyof Post["sources"]): boolean {
  return post.sources[source]?.removedAt != null;
}

export function searchText(post: Post): string {
  const parts = [
    post.author.name,
    post.author.handle,
    post.text,
    post.quoted?.author.name ?? "",
    post.quoted?.author.handle ?? "",
    post.quoted?.text ?? "",
    ...post.links.flatMap((link) => [link.url, link.display]),
    ...(post.quoted?.links.flatMap((link) => [link.url, link.display]) ?? []),
  ];
  return parts.join("\n");
}

type QueryTerms = readonly string[];

function searchTerms(search: string): QueryTerms {
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return terms;
}

function matchesTerms(item: DerivedPost, terms: QueryTerms): boolean {
  if (terms.length === 0) return true;
  return terms.every((term) => item.haystack.includes(term));
}

export function matchesMedia(post: Post, filter: MediaFilter): boolean {
  switch (filter) {
    case "any":
      return true;
    case "media":
      return post.media.length > 0;
    case "video":
      return post.media.some((item) => item.kind === "video" || item.kind === "gif");
    case "image":
      return post.media.some((item) => item.kind === "photo");
    case "links":
      return post.links.length > 0;
    case "none":
      return post.media.length === 0 && post.links.length === 0;
  }
}

export type SkipFacet = "category" | "author";

function matchesQuery(
  item: DerivedPost,
  query: ArchiveQuery,
  terms: QueryTerms,
  skip?: SkipFacet,
): boolean {
  const { post } = item;
  if (skip !== "category" && query.category !== "all") {
    if (query.category === "uncategorized") {
      if (item.categories.length > 0) return false;
    } else if (!item.categories.includes(query.category)) {
      return false;
    }
  }
  if (skip !== "author" && query.author && post.author.handle !== query.author) return false;
  if (!matchesTerms(item, terms)) return false;
  if (!matchesMedia(post, query.media)) return false;
  if (query.removedOnly && !isRemoved(post)) return false;
  return true;
}

function comparePosts(a: Post, b: Post, sort: ArchiveQuery["sort"]): number {
  switch (sort) {
    case "newest":
      return b.createdAt - a.createdAt || b.id.localeCompare(a.id);
    case "oldest":
      return a.createdAt - b.createdAt || a.id.localeCompare(b.id);
    case "saved":
      return b.firstSeenAt - a.firstSeenAt || b.createdAt - a.createdAt;
    case "popular": {
      const aScore = (a.metrics?.likes ?? 0) + (a.metrics?.reposts ?? 0);
      const bScore = (b.metrics?.likes ?? 0) + (b.metrics?.reposts ?? 0);
      return bScore - aScore || b.createdAt - a.createdAt;
    }
  }
}

export function selectDerived(derived: readonly DerivedPost[], query: ArchiveQuery): DerivedPost[] {
  const terms = searchTerms(query.search);
  return derived
    .filter((item) => matchesQuery(item, query, terms))
    .sort((a, b) => comparePosts(a.post, b.post, query.sort));
}

export function facetCounts(derived: readonly DerivedPost[], query: ArchiveQuery): FacetCounts {
  const categories: Record<string, number> = {};
  let uncategorized = 0;
  const authorMap = new Map<string, AuthorFacet>();
  let total = 0;
  const terms = searchTerms(query.search);

  for (const item of derived) {
    const { post } = item;
    if (query.removedOnly && !isRemoved(post)) continue;
    if (!matchesMedia(post, query.media)) continue;
    if (!matchesTerms(item, terms)) continue;

    const categoryMatch =
      query.category === "all" ||
      (query.category === "uncategorized"
        ? item.categories.length === 0
        : item.categories.includes(query.category));
    const authorMatch = !query.author || post.author.handle === query.author;

    if (categoryMatch && authorMatch) total += 1;
    if (authorMatch) {
      if (item.categories.length === 0) uncategorized += 1;
      for (const id of item.categories) categories[id] = (categories[id] ?? 0) + 1;
    }
    if (categoryMatch) {
      const handle = post.author.handle;
      const existing = authorMap.get(handle);
      if (existing) existing.count += 1;
      else authorMap.set(handle, { handle, name: post.author.name, count: 1 });
    }
  }

  const authors = [...authorMap.values()].sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name),
  );
  return { categories, uncategorized, authors, total };
}

export function setCategory(post: Post, categoryId: string, assigned: boolean): Post {
  const manual = new Set(post.manualCategories);
  const hidden = new Set(post.hiddenCategories);
  if (assigned) {
    manual.add(categoryId);
    hidden.delete(categoryId);
  } else {
    manual.delete(categoryId);
    hidden.add(categoryId);
  }
  return {
    ...post,
    manualCategories: [...manual],
    hiddenCategories: [...hidden],
  };
}

export interface CategoryGroups {
  pinned: Category[];
  basics: Category[];
  apps: Category[];
  topics: Category[];
}

const BASIC_KEYS = [
  "design",
  "engineering",
  "ai",
  "product",
  "business",
  "learning",
  "career",
  "culture",
] as const;

const BASIC_NAME_SLUGS = [
  "design-ui",
  "engineering-code",
  "ai-agents",
  "product-startups",
  "business-crm",
  "learning-resources",
  "career-hiring",
  "culture-community",
] as const;

const APP_KEYS = [
  "crm",
  "doc-gen",
  "selegic-web",
  "selegic-internal",
  "relic",
  "memento",
  "paperless",
  "cf-ci",
  "diffkit",
  "unwindkit",
  "cleanyourtv",
  "agent-skills",
  "social-automation",
  "status-page",
] as const;

const PINNED_DEFAULT_KEYS = [
  "crm",
  "code-review",
  "documentation",
  "performance",
  "optimization",
] as const;

const PINNED_DEFAULT_NAME_SLUGS = [
  "crm-sales",
  "code-review",
  "docs-writing",
  "performance",
  "optimization",
] as const;

export function slugifyCategoryName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function categoryKey(category: Category): string {
  return category.id.startsWith("cat-") ? category.id.slice(4) : slugifyCategoryName(category.name);
}

function basicOrder(category: Category): number {
  const key = categoryKey(category);
  const byKey = (BASIC_KEYS as readonly string[]).indexOf(key);
  if (byKey >= 0) return byKey;
  const byName = (BASIC_NAME_SLUGS as readonly string[]).indexOf(
    slugifyCategoryName(category.name),
  );
  return byName >= 0 ? byName : Number.MAX_SAFE_INTEGER;
}

function isBasicCategory(category: Category): boolean {
  return basicOrder(category) !== Number.MAX_SAFE_INTEGER;
}

function isAppCategory(category: Category): boolean {
  return (APP_KEYS as readonly string[]).includes(categoryKey(category));
}

export function isDefaultPinnedCategory(category: Category): boolean {
  return (
    (PINNED_DEFAULT_KEYS as readonly string[]).includes(categoryKey(category)) ||
    (PINNED_DEFAULT_NAME_SLUGS as readonly string[]).includes(slugifyCategoryName(category.name))
  );
}

export function isPinnedCategory(category: Category): boolean {
  if (category.pinned !== undefined) return category.pinned;
  return isDefaultPinnedCategory(category);
}

function pinnedOrder(category: Category): number {
  const key = categoryKey(category);
  const byKey = (PINNED_DEFAULT_KEYS as readonly string[]).indexOf(key);
  if (byKey >= 0) return byKey;
  const byName = (PINNED_DEFAULT_NAME_SLUGS as readonly string[]).indexOf(
    slugifyCategoryName(category.name),
  );
  return byName >= 0 ? byName : Number.MAX_SAFE_INTEGER;
}

const byName = (a: Category, b: Category): number => a.name.localeCompare(b.name);

/**
 * Sidebar groups, each category in exactly one group. Render order in the
 * sidebar is Apps & projects first, then Go-to (pinned or built-in defaults),
 * then the fixed Basics in canonical order, then everything else by name.
 */
export function groupCategories(categories: readonly Category[]): CategoryGroups {
  const pinned: Category[] = [];
  const basics: Category[] = [];
  const apps: Category[] = [];
  const topics: Category[] = [];
  for (const category of categories) {
    // Apps & projects render first in the sidebar, so they win over pinning:
    // a pinned app (e.g. CRM) still lives in Apps, everything else pinned
    // lands in Go-to.
    if (isAppCategory(category)) apps.push(category);
    else if (isPinnedCategory(category)) pinned.push(category);
    else if (isBasicCategory(category)) basics.push(category);
    else topics.push(category);
  }
  pinned.sort((a, b) => pinnedOrder(a) - pinnedOrder(b) || byName(a, b));
  basics.sort((a, b) => basicOrder(a) - basicOrder(b) || byName(a, b));
  apps.sort(byName);
  topics.sort(byName);
  return { pinned, basics, apps, topics };
}
