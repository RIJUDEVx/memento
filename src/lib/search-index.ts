import type { AuthorFacet, FacetCounts, Post } from "./types";

/**
 * Pure tokenization, inverted index, two-level vocabulary trigram index, and
 * relevance helpers shared by UI search, facet counting, and MCP tools.
 */

export const SHORT_TERM_MAX_LENGTH = 3;
const TOKEN_SCAN = /[\p{L}\p{N}]+(?:[+#._-][\p{L}\p{N}+#]*)*|[@#][\p{L}\p{N}_]+/gu;
const SIMPLE_TOKEN = /^[a-z0-9_+#.-]+$/;
const HAS_UPPERCASE = /[A-Z]/;
const PLURAL_ELIGIBLE = /^[a-z0-9]{2,3}$/;
const PLURAL_SUFFIX = /[a-rt-z]$/;

export interface PostFieldText {
  author: string;
  authorWord: string;
  text: string;
  textWord: string;
  quoted: string;
  quotedWord: string;
  links: string;
  linksWord: string;
  alt: string;
  altWord: string;
  /** Lowercased combined text for substring/phrase checks. */
  haystack: string;
  /** Lowercased camelCase-split combined text for word-boundary checks. */
  wordHaystack: string;
  /** Unique normalized tokens across all fields (for inverted index + similarity). */
  exactTokens: string[];
  /** Unique normalized #hashtags. */
  tagTokens: string[];
  /** Unique normalized @handles (author, quoted author, and in-text @mentions). */
  mentionTokens: string[];
  /** Unique lowercased handles (author + quoted author). */
  handles: string[];
}

export function splitIdentifiers(text: string): string {
  if (!HAS_UPPERCASE.test(text)) return text;
  return text.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
}

function normalizeToken(raw: string): string {
  return raw.replace(/^[._-]+|[._-]+$/g, "").toLowerCase();
}

function collectTokens(
  source: string,
  exact: Set<string>,
  tags: Set<string>,
  mentions: Set<string>,
): void {
  if (!source) return;
  TOKEN_SCAN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN_SCAN.exec(source)) !== null) {
    const raw = match[0];
    if (raw.startsWith("#")) {
      const tag = raw.toLowerCase();
      tags.add(tag);
      const bare = tag.slice(1);
      if (bare) exact.add(bare);
      continue;
    }
    if (raw.startsWith("@")) {
      const handle = raw.slice(1).toLowerCase();
      if (handle) {
        mentions.add(handle);
        exact.add(handle);
      }
      continue;
    }
    const token = normalizeToken(raw);
    if (!token) continue;
    exact.add(token);
    // Split compound tokens like `blood-ui`, `ui_kit`, `github.com/org` so
    // constituent short acronyms (e.g. `ui`) hit in O(1) too.
    if (/[-._]/.test(token)) {
      const parts = token.split(/[-._]+/);
      for (const part of parts) {
        if (part) exact.add(part);
      }
    }
    if (token.includes("+") || token.includes("#")) {
      // Keep `c++` / `c#` intact AND index bare prefix if longer.
      const stripped = token.replace(/[+#]+$/g, "");
      if (stripped && stripped.length >= 2 && stripped !== token) exact.add(stripped);
    }
  }
}

const fieldTextCache = new WeakMap<Post, PostFieldText>();

function joinAlt(media: Post["media"]): string {
  if (media.length === 0) return "";
  let out = "";
  for (let i = 0; i < media.length; i += 1) {
    const alt = media[i].alt;
    if (alt) out = out ? `${out}\n${alt}` : alt;
  }
  return out;
}

function joinLinks(links: Post["links"]): string {
  if (links.length === 0) return "";
  let out = "";
  for (let i = 0; i < links.length; i += 1) {
    const link = links[i];
    const part = link.display ? `${link.url}\n${link.display}` : link.url;
    out = out ? `${out}\n${part}` : part;
  }
  return out;
}

export function getPostFieldText(post: Post): PostFieldText {
  const cached = fieldTextCache.get(post);
  if (cached) return cached;

  const rawAuthor = `${post.author.name}\n@${post.author.handle}`;
  const rawText = post.text;
  const rawQuoted = post.quoted
    ? `${post.quoted.author.name}\n@${post.quoted.author.handle}\n${post.quoted.text}`
    : "";
  const rawLinks = joinLinks(post.links);
  const quotedLinks = post.quoted ? joinLinks(post.quoted.links) : "";
  const allRawLinks = quotedLinks
    ? rawLinks
      ? `${rawLinks}\n${quotedLinks}`
      : quotedLinks
    : rawLinks;
  const rawAlt = joinAlt(post.media);
  const quotedAlt = post.quoted ? joinAlt(post.quoted.media) : "";
  const allRawAlt = quotedAlt ? (rawAlt ? `${rawAlt}\n${quotedAlt}` : quotedAlt) : rawAlt;

  const authorWordRaw = splitIdentifiers(rawAuthor);
  const textWordRaw = splitIdentifiers(rawText);
  const quotedWordRaw = splitIdentifiers(rawQuoted);
  const linksWordRaw = splitIdentifiers(allRawLinks);
  const altWordRaw = splitIdentifiers(allRawAlt);

  const author = rawAuthor.toLowerCase();
  const text = rawText.toLowerCase();
  const quoted = rawQuoted.toLowerCase();
  const links = allRawLinks.toLowerCase();
  const alt = allRawAlt.toLowerCase();

  const authorWord = authorWordRaw === rawAuthor ? author : authorWordRaw.toLowerCase();
  const textWord = textWordRaw === rawText ? text : textWordRaw.toLowerCase();
  const quotedWord = quotedWordRaw === rawQuoted ? quoted : quotedWordRaw.toLowerCase();
  const linksWord = linksWordRaw === allRawLinks ? links : linksWordRaw.toLowerCase();
  const altWord = altWordRaw === allRawAlt ? alt : altWordRaw.toLowerCase();

  const haystack = `${author}\n${text}\n${quoted}\n${alt}\n${links}`;
  const wordHaystack =
    authorWord === author &&
    textWord === text &&
    quotedWord === quoted &&
    altWord === alt &&
    linksWord === links
      ? haystack
      : `${authorWord}\n${textWord}\n${quotedWord}\n${altWord}\n${linksWord}`;

  const exactSet = new Set<string>();
  const tagSet = new Set<string>();
  const mentionSet = new Set<string>();
  // Tokenize both raw and camelCase-split text so `BloodUI` indexes `bloodui`, `blood`, and `ui`.
  collectTokens(haystack, exactSet, tagSet, mentionSet);
  if (wordHaystack !== haystack) collectTokens(wordHaystack, exactSet, tagSet, mentionSet);

  const handles = post.quoted
    ? post.quoted.author.handle.toLowerCase() === post.author.handle.toLowerCase()
      ? [post.author.handle.toLowerCase()]
      : [post.author.handle.toLowerCase(), post.quoted.author.handle.toLowerCase()]
    : [post.author.handle.toLowerCase()];

  const entry: PostFieldText = {
    author,
    authorWord,
    text,
    textWord,
    quoted,
    quotedWord,
    links,
    linksWord,
    alt,
    altWord,
    haystack,
    wordHaystack,
    exactTokens: [...exactSet],
    tagTokens: [...tagSet],
    mentionTokens: [...mentionSet],
    handles,
  };
  fieldTextCache.set(post, entry);
  return entry;
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface HandleEntry {
  handle: string;
  docs: Int32Array;
}

export interface SearchIndex {
  readonly count: number;
  readonly exact: Map<string, Int32Array>;
  readonly tags: Map<string, Int32Array>;
  readonly handles: readonly HandleEntry[];
  readonly mentions: readonly HandleEntry[];
  readonly hosts: Map<string, Int32Array>;
  readonly categories: Map<string, Int32Array>;
  readonly uncategorized: Int32Array;
  readonly vocab: readonly string[];
  readonly vocabDocs: readonly Int32Array[];
  readonly trigrams: Map<string, Int32Array>;
  readonly byNewest: Int32Array;
  readonly byOldest: Int32Array;
  readonly bySaved: Int32Array;
  readonly byPopular: Int32Array;
  readonly unfilteredFacets: FacetCounts;
  /** Reusable O(1) stamp buffer for union / dedup operations. */
  nextStamp(): number;
  readonly stampBuf: Uint32Array;
}

function toInt32(list: readonly number[]): Int32Array {
  const arr = new Int32Array(list.length);
  for (let i = 0; i < list.length; i += 1) arr[i] = list[i];
  return arr;
}

function pushMap(map: Map<string, number[]>, key: string, value: number): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function addHostWithParents(hostsMap: Map<string, number[]>, host: string, docId: number): void {
  pushMap(hostsMap, host, docId);
  let dot = host.indexOf(".");
  while (dot !== -1) {
    const parent = host.slice(dot + 1);
    if (parent.indexOf(".") === -1) break;
    pushMap(hostsMap, parent, docId);
    dot = host.indexOf(".", dot + 1);
  }
}

function dedupeSortedInPlace(arr: number[]): number[] {
  if (arr.length <= 1) return arr;
  let write = 1;
  for (let read = 1; read < arr.length; read += 1) {
    if (arr[read] !== arr[read - 1]) {
      arr[write] = arr[read];
      write += 1;
    }
  }
  arr.length = write;
  return arr;
}

export interface IndexableItem {
  readonly post: Post;
  readonly categories: readonly string[];
  readonly hosts: readonly string[];
}

const indexCache = new WeakMap<readonly IndexableItem[], SearchIndex>();

function buildOrder(count: number, compare: (a: number, b: number) => number): Int32Array {
  const arr = Array.from({ length: count }, (_, i) => i);
  arr.sort(compare);
  return toInt32(arr);
}

/** Build or retrieve the cached inverted + vocabulary trigram index for a derived list. */
export function getSearchIndex(items: readonly IndexableItem[]): SearchIndex {
  const cached = indexCache.get(items);
  if (cached) return cached;

  const count = items.length;
  const exactRaw = new Map<string, number[]>();
  const tagsRaw = new Map<string, number[]>();
  const handlesRaw = new Map<string, number[]>();
  const mentionsRaw = new Map<string, number[]>();
  const hostsRaw = new Map<string, number[]>();
  const categoriesRaw = new Map<string, number[]>();
  const uncategorizedList: number[] = [];

  for (let docId = 0; docId < count; docId += 1) {
    const item = items[docId];
    const fields = getPostFieldText(item.post);

    const exactTokens = fields.exactTokens;
    for (let i = 0; i < exactTokens.length; i += 1) {
      pushMap(exactRaw, exactTokens[i], docId);
    }
    const tagTokens = fields.tagTokens;
    for (let i = 0; i < tagTokens.length; i += 1) {
      pushMap(tagsRaw, tagTokens[i], docId);
    }
    const handles = fields.handles;
    for (let i = 0; i < handles.length; i += 1) {
      pushMap(handlesRaw, handles[i], docId);
    }
    const mentionTokens = fields.mentionTokens;
    for (let i = 0; i < mentionTokens.length; i += 1) {
      pushMap(mentionsRaw, mentionTokens[i], docId);
    }
    const hosts = item.hosts;
    for (let i = 0; i < hosts.length; i += 1) {
      addHostWithParents(hostsRaw, hosts[i], docId);
    }
    const cats = item.categories;
    if (cats.length === 0) {
      uncategorizedList.push(docId);
    } else {
      for (let i = 0; i < cats.length; i += 1) {
        pushMap(categoriesRaw, cats[i], docId);
      }
    }
  }

  // Finalize exact posting lists + two-level vocabulary trigram index.
  const exact = new Map<string, Int32Array>();
  const vocab: string[] = [];
  const vocabDocs: Int32Array[] = [];
  const trigramsRaw = new Map<string, number[]>();

  for (const [token, docs] of exactRaw) {
    const packed = toInt32(docs); // docId inserted strictly ascending
    exact.set(token, packed);
    if (token.length >= 3) {
      const vocabId = vocab.length;
      vocab.push(token);
      vocabDocs.push(packed);
      for (let i = 0; i <= token.length - 3; i += 1) {
        const tri = token.slice(i, i + 3);
        const list = trigramsRaw.get(tri);
        if (!list) {
          trigramsRaw.set(tri, [vocabId]);
        } else if (list[list.length - 1] !== vocabId) {
          list.push(vocabId);
        }
      }
    }
  }

  const tags = new Map<string, Int32Array>();
  for (const [tag, docs] of tagsRaw) tags.set(tag, toInt32(docs));

  const hosts = new Map<string, Int32Array>();
  for (const [host, docs] of hostsRaw) hosts.set(host, toInt32(dedupeSortedInPlace(docs)));

  const categories = new Map<string, Int32Array>();
  for (const [catId, docs] of categoriesRaw) categories.set(catId, toInt32(docs));

  const handles: HandleEntry[] = [];
  for (const [handle, docs] of handlesRaw) {
    handles.push({ handle, docs: toInt32(docs) });
  }
  handles.sort((a, b) => (a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0));

  const mentions: HandleEntry[] = [];
  for (const [handle, docs] of mentionsRaw) {
    mentions.push({ handle, docs: toInt32(docs) });
  }
  mentions.sort((a, b) => (a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0));

  const trigrams = new Map<string, Int32Array>();
  for (const [tri, vocabIds] of trigramsRaw) trigrams.set(tri, toInt32(vocabIds));

  // Precompute the 4 deterministic sort orders once per archive snapshot.
  const created = new Float64Array(count);
  const saved = new Float64Array(count);
  const popular = new Float64Array(count);
  for (let i = 0; i < count; i += 1) {
    const post = items[i].post;
    created[i] = post.createdAt;
    saved[i] = post.firstSeenAt;
    popular[i] = (post.metrics?.likes ?? 0) + (post.metrics?.reposts ?? 0);
  }
  const byNewest = buildOrder(
    count,
    (a, b) => created[b] - created[a] || items[b].post.id.localeCompare(items[a].post.id),
  );
  const byOldest = buildOrder(
    count,
    (a, b) => created[a] - created[b] || items[a].post.id.localeCompare(items[b].post.id),
  );
  const bySaved = buildOrder(count, (a, b) => saved[b] - saved[a] || created[b] - created[a]);
  const byPopular = buildOrder(count, (a, b) => popular[b] - popular[a] || created[b] - created[a]);

  // Precompute unfiltered facet counts once per snapshot so empty/default views are O(1).
  const facetCategories: Record<string, number> = {};
  for (const [catId, docs] of categories) facetCategories[catId] = docs.length;
  const authorCounts = new Map<string, AuthorFacet>();
  for (let i = 0; i < count; i += 1) {
    const author = items[i].post.author;
    const existing = authorCounts.get(author.handle);
    if (existing) existing.count += 1;
    else authorCounts.set(author.handle, { handle: author.handle, name: author.name, count: 1 });
  }
  const unfilteredFacets: FacetCounts = {
    categories: facetCategories,
    uncategorized: uncategorizedList.length,
    authors: [...authorCounts.values()].sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name),
    ),
    total: count,
  };

  let stamp = 0;
  const stampBuf = new Uint32Array(count);

  const index: SearchIndex = {
    count,
    exact,
    tags,
    handles,
    mentions,
    hosts,
    categories,
    uncategorized: toInt32(uncategorizedList),
    vocab,
    vocabDocs,
    trigrams,
    byNewest,
    byOldest,
    bySaved,
    byPopular,
    unfilteredFacets,
    stampBuf,
    nextStamp() {
      stamp += 1;
      if (stamp === 0xffffffff) {
        stampBuf.fill(0);
        stamp = 1;
      }
      return stamp;
    },
  };
  indexCache.set(items, index);
  return index;
}

/** Intersect two sorted Int32Arrays in O(a + b) (fast two-pointer scan). */
export function intersectSorted(a: Int32Array, b: Int32Array): Int32Array {
  if (a.length === 0 || b.length === 0) return new Int32Array(0);
  const maxLen = a.length < b.length ? a.length : b.length;
  const out = new Int32Array(maxLen);
  let i = 0;
  let j = 0;
  let k = 0;
  while (i < a.length && j < b.length) {
    const va = a[i];
    const vb = b[j];
    if (va === vb) {
      out[k] = va;
      k += 1;
      i += 1;
      j += 1;
    } else if (va < vb) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return k === out.length ? out : out.subarray(0, k);
}

/** Union multiple sorted Int32Arrays using the index's reusable stamp buffer. */
export function unionWithStamp(index: SearchIndex, lists: readonly Int32Array[]): Int32Array {
  if (lists.length === 0) return new Int32Array(0);
  if (lists.length === 1) return lists[0];
  const stamp = index.nextStamp();
  const buf = index.stampBuf;
  const out: number[] = [];
  for (let l = 0; l < lists.length; l += 1) {
    const list = lists[l];
    for (let i = 0; i < list.length; i += 1) {
      const id = list[i];
      if (buf[id] !== stamp) {
        buf[id] = stamp;
        out.push(id);
      }
    }
  }
  out.sort((a, b) => a - b);
  return toInt32(out);
}

/** Binary search for the first handle >= prefix. */
export function findHandlesWithPrefix(
  handles: readonly HandleEntry[],
  prefix: string,
): HandleEntry[] {
  let lo = 0;
  let hi = handles.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (handles[mid].handle < prefix) lo = mid + 1;
    else hi = mid;
  }
  const result: HandleEntry[] = [];
  for (let i = lo; i < handles.length; i += 1) {
    if (handles[i].handle.startsWith(prefix)) result.push(handles[i]);
    else break;
  }
  return result;
}

/** Return sorted doc IDs matching a >= 4 char substring via the vocab trigram index. */
export function lookupSubstringDocs(index: SearchIndex, needle: string): Int32Array | null {
  if (needle.length < 3 || !SIMPLE_TOKEN.test(needle)) return null;
  let vocabCandidates: Int32Array | null = null;
  for (let i = 0; i <= needle.length - 3; i += 1) {
    const tri = needle.slice(i, i + 3);
    const list = index.trigrams.get(tri);
    if (!list) return new Int32Array(0);
    if (!vocabCandidates || list.length < vocabCandidates.length) {
      // Defer full intersection order: track smallest first via pairwise intersect.
      vocabCandidates = vocabCandidates ? intersectSorted(vocabCandidates, list) : list;
    } else {
      vocabCandidates = intersectSorted(vocabCandidates, list);
    }
    if (vocabCandidates.length === 0) return new Int32Array(0);
  }
  if (!vocabCandidates) return null;
  const docLists: Int32Array[] = [];
  for (let i = 0; i < vocabCandidates.length; i += 1) {
    const vid = vocabCandidates[i];
    if (index.vocab[vid].includes(needle)) docLists.push(index.vocabDocs[vid]);
  }
  return unionWithStamp(index, docLists);
}

/** Return sorted doc IDs for an exact word token (plus optional simple plural `s`). */
export function lookupExactWordDocs(
  index: SearchIndex,
  word: string,
  allowPlural: boolean,
): Int32Array {
  const base = index.exact.get(word);
  if (!allowPlural || !PLURAL_ELIGIBLE.test(word) || !PLURAL_SUFFIX.test(word)) {
    return base ?? new Int32Array(0);
  }
  const plural = index.exact.get(`${word}s`);
  if (!base) return plural ?? new Int32Array(0);
  if (!plural) return base;
  return unionWithStamp(index, [base, plural]);
}

/** Extract words inside a phrase for candidate narrowing before exact regex verify. */
export function extractCandidateTokens(phrase: string): string[] {
  const out: string[] = [];
  TOKEN_SCAN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN_SCAN.exec(phrase)) !== null) {
    const raw = match[0];
    const token = raw.startsWith("#") || raw.startsWith("@") ? raw.slice(1) : normalizeToken(raw);
    if (token) out.push(token.toLowerCase());
  }
  return out;
}

export function isPluralEligible(value: string): boolean {
  return PLURAL_ELIGIBLE.test(value) && PLURAL_SUFFIX.test(value);
}
