import {
  escapeRegExp,
  extractCandidateTokens,
  findHandlesWithPrefix,
  getPostFieldText,
  getSearchIndex,
  intersectSorted,
  isPluralEligible,
  lookupExactWordDocs,
  lookupSubstringDocs,
  type SearchIndex,
  SHORT_TERM_MAX_LENGTH,
  unionWithStamp,
} from "./search-index";
import type { ArchiveQuery, AuthorFacet, Category, FacetCounts, MediaFilter, Post } from "./types";

export interface DerivedPost {
  post: Post;
  /** Categories whose rules match this post, before manual hides. */
  autoCategories: string[];
  /** Categories the post belongs to: auto (minus hidden) plus manual. */
  categories: string[];
  /** Lowercased author/text/link/alt text prepared once for search. */
  haystack: string;
  /** Lowercased camelCase-split text prepared once for word-boundary search. */
  wordHaystack: string;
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

const FAST_HOST_PATTERN = /^[a-z][a-z0-9+.-]*:\/\/([^/?#:]+)/i;

export function hostsOf(url: string): string[] {
  const fast = FAST_HOST_PATTERN.exec(url);
  if (fast) {
    let host = fast[1].toLowerCase();
    if (host.startsWith("www.")) host = host.slice(4);
    if (host && host.includes(".") && !host.includes("@")) return [host];
  }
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
  authorHandle: string,
  quotedHandle: string,
  hosts: readonly string[],
): boolean {
  const kwLen = category.keywords.length;
  for (let i = 0; i < kwLen; i += 1) {
    const keyword = category.keywords[i];
    if (keyword && text.includes(keyword)) return true;
  }
  const authLen = category.authors.length;
  for (let i = 0; i < authLen; i += 1) {
    const handle = category.authors[i];
    if (handle && (authorHandle === handle || quotedHandle === handle)) return true;
  }
  const domLen = category.domains.length;
  if (domLen > 0 && hosts.length > 0) {
    for (let i = 0; i < domLen; i += 1) {
      const wanted = category.domains[i];
      if (!wanted) continue;
      for (let j = 0; j < hosts.length; j += 1) {
        const host = hosts[j];
        if (host === wanted || host.endsWith(`.${wanted}`)) return true;
      }
    }
  }
  return false;
}

export function categoryMatches(post: Post, category: Category): boolean {
  if (!hasRules(category)) return false;
  const { text, authorHandle, quotedHandle } = postRuleInput(post);
  return ruleMatch(prepareCategory(category), text, authorHandle, quotedHandle, postHosts(post));
}

const ruleInputCache = new WeakMap<
  Post,
  { text: string; authorHandle: string; quotedHandle: string }
>();
const derivedCache = new WeakMap<readonly Category[], WeakMap<Post, DerivedPost>>();

function postRuleInput(post: Post): { text: string; authorHandle: string; quotedHandle: string } {
  const cached = ruleInputCache.get(post);
  if (cached) return cached;
  const input = {
    text: (post.quoted ? `${post.text}\n${post.quoted.text}` : post.text).toLowerCase(),
    authorHandle: post.author.handle.toLowerCase(),
    quotedHandle: post.quoted ? post.quoted.author.handle.toLowerCase() : "",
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
  const hiddenList = post.hiddenCategories;
  const hiddenLen = hiddenList.length;
  const manualList = post.manualCategories;
  const effective: string[] = [];
  const { text, authorHandle, quotedHandle } = postRuleInput(post);
  const hosts = postHosts(post);
  for (let i = 0; i < prepared.length; i += 1) {
    const category = prepared[i];
    if (ruleMatch(category, text, authorHandle, quotedHandle, hosts)) {
      auto.push(category.id);
      if (hiddenLen === 0 || !hiddenList.includes(category.id)) effective.push(category.id);
    }
  }
  for (let i = 0; i < manualList.length; i += 1) {
    const id = manualList[i];
    if (known.has(id) && !effective.includes(id)) effective.push(id);
  }
  const fields = getPostFieldText(post);
  return {
    post,
    autoCategories: auto,
    categories: effective,
    haystack: fields.haystack,
    wordHaystack: fields.wordHaystack,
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
    `@${post.author.handle}`,
    post.text,
    post.quoted?.author.name ?? "",
    post.quoted ? `@${post.quoted.author.handle}` : "",
    post.quoted?.text ?? "",
    ...post.media.map((item) => item.alt ?? ""),
    ...(post.quoted?.media.map((item) => item.alt ?? "") ?? []),
    ...post.links.flatMap((link) => [link.url, link.display]),
    ...(post.quoted?.links.flatMap((link) => [link.url, link.display]) ?? []),
  ];
  return parts.join("\n");
}

export interface SearchMatcher {
  /** True when the search query has no non-empty terms. */
  empty: boolean;
  /** Test whether a derived post satisfies every parsed search term/operator. */
  matches(item: DerivedPost): boolean;
  /** Return matching sorted doc IDs using the inverted/trigram index when possible. */
  candidates(index: SearchIndex, derived: readonly DerivedPost[]): Int32Array | null;
  /** Score a matching derived post for relevance ranking (higher = better match). */
  score(item: DerivedPost): number;
  /** Regex matching positive text terms for safe React highlighting, or null. */
  highlightRegex: RegExp | null;
}

type SearchTermKind =
  "word" | "substring" | "phrase" | "tag" | "handle" | "from" | "domain" | "has" | "is";

interface SearchTerm {
  kind: SearchTermKind;
  value: string;
  negated: boolean;
  allowPlural: boolean;
  regex: RegExp | null;
}

const SEARCH_TOKEN_PATTERN = /(-?)"([^"]*)"|(-?)"([^"]*)|(\S+)/g;
const KNOWN_HAS_VALUES = new Set(["media", "video", "image", "photo", "links", "quote", "quoted"]);
const KNOWN_IS_VALUES = new Set(["removed", "active"]);

function makeBoundaryRegex(value: string, allowPlural: boolean): RegExp {
  const body = `${escapeRegExp(value)}${allowPlural ? "(?:s)?" : ""}`;
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, "u");
}

function compileTerm(rawValue: string, quoted: boolean, negated: boolean): SearchTerm | null {
  const value = rawValue.trim().toLowerCase();
  if (!value) return null;

  if (!quoted) {
    // Operators: only match recognized prefixes with non-empty values so URLs & times stay plain text.
    const colon = value.indexOf(":");
    if (colon > 0 && colon < value.length - 1) {
      const op = value.slice(0, colon);
      const arg = value.slice(colon + 1);
      if (op === "from") {
        const handle = cleanAuthorTerm(arg);
        if (!handle) return null;
        return { kind: "from", value: handle, negated, allowPlural: false, regex: null };
      }
      if (op === "domain" || op === "site") {
        const domain = cleanDomainTerm(arg);
        if (!domain) return null;
        return { kind: "domain", value: domain, negated, allowPlural: false, regex: null };
      }
      if (op === "has" && KNOWN_HAS_VALUES.has(arg)) {
        return { kind: "has", value: arg, negated, allowPlural: false, regex: null };
      }
      if (op === "is" && KNOWN_IS_VALUES.has(arg)) {
        return { kind: "is", value: arg, negated, allowPlural: false, regex: null };
      }
    }

    if (value.startsWith("@") && value.length > 1) {
      const handle = value.slice(1);
      const regex = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(value)}`, "u");
      return { kind: "handle", value: handle, negated, allowPlural: false, regex };
    }

    if (value.startsWith("#") && value.length > 1) {
      const isShortTag = value.length <= SHORT_TERM_MAX_LENGTH + 1;
      if (isShortTag) {
        return {
          kind: "tag",
          value,
          negated,
          allowPlural: false,
          regex: makeBoundaryRegex(value, false),
        };
      }
      return { kind: "substring", value, negated, allowPlural: false, regex: null };
    }
  }

  if (quoted) {
    return {
      kind: "phrase",
      value,
      negated,
      allowPlural: false,
      regex: makeBoundaryRegex(value, false),
    };
  }

  if (value.length <= SHORT_TERM_MAX_LENGTH) {
    const allowPlural = isPluralEligible(value);
    return {
      kind: "word",
      value,
      negated,
      allowPlural,
      regex: makeBoundaryRegex(value, allowPlural),
    };
  }

  return { kind: "substring", value, negated, allowPlural: false, regex: null };
}

function matchesHas(post: Post, value: string): boolean {
  switch (value) {
    case "media":
      return post.media.length > 0;
    case "video":
      return post.media.some((m) => m.kind === "video" || m.kind === "gif");
    case "image":
    case "photo":
      return post.media.some((m) => m.kind === "photo");
    case "links":
      return post.links.length > 0;
    case "quote":
    case "quoted":
      return post.quoted !== null;
    default:
      return true;
  }
}

function matchesTerm(item: DerivedPost, term: SearchTerm): boolean {
  const { post } = item;
  let hit = false;
  switch (term.kind) {
    case "from":
      hit = post.author.handle.toLowerCase().startsWith(term.value);
      break;
    case "domain":
      hit = item.hosts.some((host) => host === term.value || host.endsWith(`.${term.value}`));
      break;
    case "has":
      hit = matchesHas(post, term.value);
      break;
    case "is":
      hit = term.value === "removed" ? isRemoved(post) : !isRemoved(post);
      break;
    case "handle":
      hit = term.regex
        ? term.regex.test(item.haystack) || term.regex.test(item.wordHaystack)
        : false;
      break;
    case "tag":
    case "word":
    case "phrase":
      hit = term.regex
        ? term.regex.test(item.haystack) || term.regex.test(item.wordHaystack)
        : false;
      break;
    case "substring":
      hit = item.haystack.includes(term.value);
      break;
  }
  return term.negated ? !hit : hit;
}

function lookupTermDocs(index: SearchIndex, term: SearchTerm): Int32Array | null {
  switch (term.kind) {
    case "word":
      return lookupExactWordDocs(index, term.value, term.allowPlural);
    case "tag":
      return index.tags.get(term.value) ?? new Int32Array(0);
    case "handle": {
      const entries = findHandlesWithPrefix(index.mentions, term.value);
      if (entries.length === 0) return new Int32Array(0);
      return unionWithStamp(
        index,
        entries.map((entry) => entry.docs),
      );
    }
    case "domain":
      return index.hosts.get(term.value) ?? new Int32Array(0);
    case "substring":
      return lookupSubstringDocs(index, term.value);
    case "phrase": {
      const words = extractCandidateTokens(term.value);
      if (words.length === 0) return null;
      let acc: Int32Array | null = null;
      for (const word of words) {
        const docs =
          word.length <= SHORT_TERM_MAX_LENGTH
            ? lookupExactWordDocs(index, word, false)
            : lookupSubstringDocs(index, word);
        if (!docs) continue;
        acc = acc ? intersectSorted(acc, docs) : docs;
        if (acc.length === 0) return acc;
      }
      return acc;
    }
    case "from": {
      const entries = findHandlesWithPrefix(index.handles, term.value);
      if (entries.length === 0) return new Int32Array(0);
      return unionWithStamp(
        index,
        entries.map((entry) => entry.docs),
      );
    }
    case "has":
    case "is":
      return null;
  }
}

function countOccurrences(text: string, needle: string, cap = 4): number {
  if (!text || !needle) return 0;
  let count = 0;
  let pos = 0;
  while (count < cap) {
    const idx = text.indexOf(needle, pos);
    if (idx === -1) break;
    count += 1;
    pos = idx + needle.length;
  }
  return count;
}

function countRegexOccurrences(text: string, regex: RegExp, cap = 4): number {
  if (!text) return 0;
  const global = new RegExp(regex.source, `${regex.flags}g`);
  let count = 0;
  while (count < cap && global.exec(text) !== null) count += 1;
  return count;
}

function scorePositiveTerms(item: DerivedPost, terms: readonly SearchTerm[]): number {
  const fields = getPostFieldText(item.post);
  let score = 0;
  for (let i = 0; i < terms.length; i += 1) {
    const term = terms[i];
    if (term.negated) continue;
    if (term.kind === "from" || term.kind === "handle") {
      if (fields.author.includes(term.value)) score += 16;
      else if (fields.quoted.includes(term.value)) score += 6;
      continue;
    }
    if (term.kind === "domain") {
      score += 8;
      continue;
    }
    if (term.kind === "has" || term.kind === "is") continue;

    if (term.regex) {
      const inText =
        countRegexOccurrences(fields.text, term.regex) ||
        countRegexOccurrences(fields.textWord, term.regex);
      if (inText > 0) score += 10 + (inText - 1) * 4;
      if (term.regex.test(fields.author) || term.regex.test(fields.authorWord)) score += 12;
      if (term.regex.test(fields.links) || term.regex.test(fields.linksWord)) score += 6;
      if (term.regex.test(fields.alt) || term.regex.test(fields.altWord)) score += 5;
      if (term.regex.test(fields.quoted) || term.regex.test(fields.quotedWord)) score += 4;
    } else {
      const inText = countOccurrences(fields.text, term.value);
      if (inText > 0) score += 8 + (inText - 1) * 3;
      if (fields.author.includes(term.value)) score += 12;
      if (fields.links.includes(term.value)) score += 5;
      if (fields.alt.includes(term.value)) score += 4;
      if (fields.quoted.includes(term.value)) score += 3;
    }
  }
  // Multi-word phrase adjacency boost in main text.
  if (terms.length >= 2) {
    const phraseParts: string[] = [];
    for (const term of terms) {
      if (!term.negated && (term.kind === "word" || term.kind === "substring")) {
        phraseParts.push(term.value);
      }
    }
    if (phraseParts.length >= 2) {
      const joined = phraseParts.join(" ");
      if (fields.text.includes(joined)) score += 12;
      else if (fields.quoted.includes(joined)) score += 5;
    }
  }
  return score;
}

function buildHighlightRegex(terms: readonly SearchTerm[]): RegExp | null {
  const parts: string[] = [];
  for (const term of terms) {
    if (term.negated) continue;
    if (
      term.kind !== "word" &&
      term.kind !== "substring" &&
      term.kind !== "phrase" &&
      term.kind !== "tag"
    ) {
      continue;
    }
    if (term.regex) {
      parts.push(term.regex.source);
    } else {
      parts.push(escapeRegExp(term.value));
    }
  }
  if (parts.length === 0) return null;
  // Prefer longer alternatives first so multi-word phrases highlight before sub-words.
  parts.sort((a, b) => b.length - a.length);
  return new RegExp(parts.join("|"), "giu");
}

/**
 * Compile a search query into a reusable matcher shared by UI and MCP search.
 * Supports whole-word short terms (<= 3 chars, camelCase aware), #tags, @handle
 * prefixes, "quoted phrases", -negation, and from:/domain:/site:/has:/is: filters.
 */
export function compileSearch(search: string): SearchMatcher {
  const terms: SearchTerm[] = [];
  for (const match of search.matchAll(SEARCH_TOKEN_PATTERN)) {
    let negated = false;
    let quoted = false;
    let raw = "";
    if (match[1] !== undefined || match[2] !== undefined) {
      negated = match[1] === "-";
      quoted = true;
      raw = match[2] ?? "";
    } else if (match[3] !== undefined || match[4] !== undefined) {
      negated = match[3] === "-";
      quoted = true;
      raw = match[4] ?? "";
    } else {
      raw = match[5] ?? "";
      if (raw.startsWith("-") && raw.length > 1) {
        negated = true;
        raw = raw.slice(1);
      }
    }
    const term = compileTerm(raw, quoted, negated);
    if (term) terms.push(term);
  }
  if (terms.length === 0) {
    return {
      empty: true,
      matches: () => true,
      candidates: () => null,
      score: () => 0,
      highlightRegex: null,
    };
  }

  const positive = terms.filter((term) => !term.negated);
  const needsExactVerify = terms.some(
    (term) =>
      term.negated ||
      term.kind === "phrase" ||
      term.kind === "from" ||
      term.kind === "has" ||
      term.kind === "is" ||
      (term.kind === "substring" && term.value.includes(" ")),
  );
  const highlightRegex = buildHighlightRegex(terms);

  return {
    empty: false,
    highlightRegex,
    matches(item: DerivedPost): boolean {
      for (let i = 0; i < terms.length; i += 1) {
        if (!matchesTerm(item, terms[i])) return false;
      }
      return true;
    },
    candidates(index: SearchIndex, derived: readonly DerivedPost[]): Int32Array | null {
      // Intersect posting lists for positive terms, smallest first.
      const lists: Int32Array[] = [];
      let allPositiveIndexed = true;
      for (let i = 0; i < positive.length; i += 1) {
        const term = positive[i];
        const docs = lookupTermDocs(index, term);
        if (docs === null) {
          allPositiveIndexed = false;
          continue;
        }
        if (docs.length === 0) return docs;
        lists.push(docs);
      }
      if (lists.length === 0) return null;
      lists.sort((a, b) => a.length - b.length);
      let acc = lists[0];
      for (let i = 1; i < lists.length; i += 1) {
        acc = intersectSorted(acc, lists[i]);
        if (acc.length === 0) return acc;
      }
      if (allPositiveIndexed && !needsExactVerify) return acc;
      // Verify remaining operators / negated terms / exact phrase regexes ONLY on the narrow candidates.
      const filtered: number[] = [];
      for (let i = 0; i < acc.length; i += 1) {
        const docId = acc[i];
        const item = derived[docId];
        let ok = true;
        for (let t = 0; t < terms.length; t += 1) {
          if (!matchesTerm(item, terms[t])) {
            ok = false;
            break;
          }
        }
        if (ok) filtered.push(docId);
      }
      const out = new Int32Array(filtered.length);
      for (let i = 0; i < filtered.length; i += 1) out[i] = filtered[i];
      return out;
    },
    score(item: DerivedPost): number {
      return scorePositiveTerms(item, terms);
    },
  };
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

function comparePosts(a: Post, b: Post, sort: ArchiveQuery["sort"]): number {
  switch (sort) {
    case "newest":
    case "relevance":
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

export interface QueryResult {
  visible: DerivedPost[];
  facets: FacetCounts;
  highlightRegex: RegExp | null;
}

function preSortedOrder(index: SearchIndex, sort: ArchiveQuery["sort"]): Int32Array {
  switch (sort) {
    case "oldest":
      return index.byOldest;
    case "saved":
      return index.bySaved;
    case "popular":
      return index.byPopular;
    case "newest":
    case "relevance":
      return index.byNewest;
  }
}

function sortVisible(
  visible: DerivedPost[],
  query: ArchiveQuery,
  matcher: SearchMatcher,
): DerivedPost[] {
  if (query.sort === "relevance" && !matcher.empty) {
    const scored = visible.map((item) => ({ item, score: matcher.score(item) }));
    scored.sort(
      (a, b) =>
        b.score - a.score ||
        b.item.post.createdAt - a.item.post.createdAt ||
        b.item.post.id.localeCompare(a.item.post.id),
    );
    return scored.map((entry) => entry.item);
  }
  return visible.sort((a, b) => comparePosts(a.post, b.post, query.sort));
}

function categoryMatchesFilter(item: DerivedPost, category: ArchiveQuery["category"]): boolean {
  if (category === "all") return true;
  if (category === "uncategorized") return item.categories.length === 0;
  return item.categories.includes(category);
}

/**
 * Evaluate both visible posts and facet counts in a single indexed pass so the
 * UI never scans or regex-matches the archive twice per keystroke.
 */
export function queryArchive(derived: readonly DerivedPost[], query: ArchiveQuery): QueryResult {
  const index = getSearchIndex(derived);
  const matcher = compileSearch(query.search);
  const candidates = matcher.empty ? null : matcher.candidates(index, derived);

  const categories: Record<string, number> = {};
  let uncategorized = 0;
  const authorMap = new Map<string, AuthorFacet>();
  let total = 0;
  const visible: DerivedPost[] = [];

  const hasMediaFilter = query.media !== "any";
  const hasRemovedFilter = query.removedOnly;
  const hasCategoryFilter = query.category !== "all";
  const hasAuthorFilter = query.author !== "";
  const isUnfiltered =
    matcher.empty && !hasMediaFilter && !hasRemovedFilter && !hasCategoryFilter && !hasAuthorFilter;

  if (isUnfiltered) {
    const order = preSortedOrder(index, query.sort);
    const out: DerivedPost[] = [];
    for (let i = 0; i < order.length; i += 1) out.push(derived[order[i]]);
    return {
      visible: out,
      facets: index.unfilteredFacets,
      highlightRegex: null,
    };
  }

  const visit = (item: DerivedPost) => {
    const { post } = item;
    if (hasRemovedFilter && !isRemoved(post)) return;
    if (hasMediaFilter && !matchesMedia(post, query.media)) return;
    if (candidates === null && !matcher.empty && !matcher.matches(item)) return;

    const categoryMatch = !hasCategoryFilter || categoryMatchesFilter(item, query.category);
    const authorMatch = !hasAuthorFilter || post.author.handle === query.author;

    if (categoryMatch && authorMatch) {
      total += 1;
      visible.push(item);
    }
    if (authorMatch) {
      const cats = item.categories;
      if (cats.length === 0) uncategorized += 1;
      else {
        for (let c = 0; c < cats.length; c += 1) {
          const id = cats[c];
          categories[id] = (categories[id] ?? 0) + 1;
        }
      }
    }
    if (categoryMatch) {
      const handle = post.author.handle;
      const existing = authorMap.get(handle);
      if (existing) existing.count += 1;
      else authorMap.set(handle, { handle, name: post.author.name, count: 1 });
    }
  };

  if (candidates !== null) {
    for (let i = 0; i < candidates.length; i += 1) {
      visit(derived[candidates[i]]);
    }
  } else {
    for (let i = 0; i < derived.length; i += 1) {
      visit(derived[i]);
    }
  }

  const authors = [...authorMap.values()].sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name),
  );
  return {
    visible: sortVisible(visible, query, matcher),
    facets: { categories, uncategorized, authors, total },
    highlightRegex: matcher.highlightRegex,
  };
}

export function selectDerived(derived: readonly DerivedPost[], query: ArchiveQuery): DerivedPost[] {
  const index = getSearchIndex(derived);
  const matcher = compileSearch(query.search);
  const hasMediaFilter = query.media !== "any";
  const hasRemovedFilter = query.removedOnly;
  const hasCategoryFilter = query.category !== "all";
  const hasAuthorFilter = query.author !== "";

  if (
    matcher.empty &&
    !hasMediaFilter &&
    !hasRemovedFilter &&
    !hasCategoryFilter &&
    !hasAuthorFilter
  ) {
    const order = preSortedOrder(index, query.sort);
    const out: DerivedPost[] = [];
    for (let i = 0; i < order.length; i += 1) out.push(derived[order[i]]);
    return out;
  }

  let candidates: Int32Array | null = null;
  if (!matcher.empty) {
    candidates = matcher.candidates(index, derived);
    if (candidates !== null && candidates.length === 0) return [];
  } else if (hasCategoryFilter) {
    candidates =
      query.category === "uncategorized"
        ? index.uncategorized
        : (index.categories.get(query.category) ?? new Int32Array(0));
    if (candidates.length === 0) return [];
  } else if (hasAuthorFilter) {
    const entries = findHandlesWithPrefix(index.handles, query.author.toLowerCase());
    if (entries.length === 0) return [];
    const exact = entries.find((entry) => entry.handle === query.author.toLowerCase());
    candidates = exact ? exact.docs : null;
  }

  const out: DerivedPost[] = [];
  const check = (item: DerivedPost) => {
    const { post } = item;
    if (hasCategoryFilter && !categoryMatchesFilter(item, query.category)) return;
    if (hasAuthorFilter && post.author.handle !== query.author) return;
    if (hasRemovedFilter && !isRemoved(post)) return;
    if (hasMediaFilter && !matchesMedia(post, query.media)) return;
    if (candidates === null && !matcher.empty && !matcher.matches(item)) return;
    out.push(item);
  };

  if (candidates !== null) {
    for (let i = 0; i < candidates.length; i += 1) check(derived[candidates[i]]);
  } else {
    for (let i = 0; i < derived.length; i += 1) check(derived[i]);
  }
  return sortVisible(out, query, matcher);
}

export function facetCounts(derived: readonly DerivedPost[], query: ArchiveQuery): FacetCounts {
  return queryArchive(derived, query).facets;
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
