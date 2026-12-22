import {
  type ArchiveQuery,
  type AuthorFacet,
  type Category,
  type FacetCounts,
  type MediaFilter,
  type Post,
  SOURCE_IDS as SOURCES,
  type SourceId,
} from "./types";

export interface DerivedPost {
  post: Post;
  /** Categories whose rules match this post, before manual hides. */
  autoCategories: string[];
  /** Categories the post belongs to: auto (minus hidden) plus manual. */
  categories: string[];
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

export function postHosts(post: Post): string[] {
  const urls = [
    ...post.links.map((link) => link.url),
    ...(post.quoted?.links.map((link) => link.url) ?? []),
  ];
  const hosts = new Set<string>();
  for (const url of urls) {
    for (const host of hostsOf(url)) hosts.add(host);
  }
  return [...hosts];
}

export function categoryMatches(post: Post, category: Category): boolean {
  if (!hasRules(category)) return false;
  const text = `${post.text}\n${post.quoted?.text ?? ""}`.toLowerCase();
  for (const keyword of category.keywords) {
    if (keyword && text.includes(keyword)) return true;
  }
  const authors = new Set([
    post.author.handle.toLowerCase(),
    ...(post.quoted ? [post.quoted.author.handle.toLowerCase()] : []),
  ]);
  for (const author of category.authors) {
    const handle = cleanAuthorTerm(author);
    if (handle && authors.has(handle)) return true;
  }
  const hosts = postHosts(post);
  for (const domain of category.domains) {
    const wanted = cleanDomainTerm(domain);
    if (!wanted) continue;
    if (hosts.some((host) => host === wanted || host.endsWith(`.${wanted}`))) return true;
  }
  return false;
}

export function derivePost(post: Post, categories: readonly Category[]): DerivedPost {
  const auto: string[] = [];
  const hidden = new Set(post.hiddenCategories);
  const effective = new Set<string>();
  for (const category of categories) {
    if (categoryMatches(post, category)) {
      auto.push(category.id);
      if (!hidden.has(category.id)) effective.add(category.id);
    }
  }
  const known = new Set(categories.map((category) => category.id));
  for (const id of post.manualCategories) {
    if (known.has(id)) effective.add(id);
  }
  return { post, autoCategories: auto, categories: [...effective] };
}

export function derivePosts(
  posts: readonly Post[],
  categories: readonly Category[],
): DerivedPost[] {
  return posts.map((post) => derivePost(post, categories));
}

/** True when the post is no longer in any X History list it was archived from. */
export function isRemoved(post: Post): boolean {
  const states = Object.values(post.sources);
  return states.length > 0 && states.every((state) => state && state.removedAt !== null);
}

export function isRemovedFrom(post: Post, source: SourceId): boolean {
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
  return parts.join("\n").toLowerCase();
}

export function matchesSearch(post: Post, search: string): boolean {
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = searchText(post);
  return terms.every((term) => haystack.includes(term));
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

export type SkipFacet = "source" | "category" | "author";

function matchesQuery(derived: DerivedPost, query: ArchiveQuery, skip?: SkipFacet): boolean {
  const { post } = derived;
  if (skip !== "source" && query.source !== "all" && !post.sources[query.source]) return false;
  if (skip !== "category" && query.category !== "all") {
    if (query.category === "uncategorized") {
      if (derived.categories.length > 0) return false;
    } else if (!derived.categories.includes(query.category)) {
      return false;
    }
  }
  if (skip !== "author" && query.author && post.author.handle !== query.author) return false;
  if (!matchesSearch(post, query.search)) return false;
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
  return derived
    .filter((item) => matchesQuery(item, query))
    .sort((a, b) => comparePosts(a.post, b.post, query.sort));
}

export function facetCounts(derived: readonly DerivedPost[], query: ArchiveQuery): FacetCounts {
  const categories: Record<string, number> = {};
  let uncategorized = 0;
  const sources: Record<SourceId, number> = { bookmarks: 0, likes: 0 };
  const authorMap = new Map<string, AuthorFacet>();

  for (const item of derived) {
    if (matchesQuery(item, query, "category")) {
      if (item.categories.length === 0) uncategorized += 1;
      for (const id of item.categories) categories[id] = (categories[id] ?? 0) + 1;
    }
    if (matchesQuery(item, query, "source")) {
      for (const source of SOURCES) {
        if (item.post.sources[source]) sources[source] += 1;
      }
    }
    if (matchesQuery(item, query, "author")) {
      const handle = item.post.author.handle;
      const existing = authorMap.get(handle);
      if (existing) existing.count += 1;
      else authorMap.set(handle, { handle, name: item.post.author.name, count: 1 });
    }
  }

  const authors = [...authorMap.values()].sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name),
  );
  return {
    categories,
    uncategorized,
    sources,
    authors,
    total: derived.filter((item) => matchesQuery(item, query)).length,
  };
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
