import type {
  Author,
  LinkItem,
  MediaItem,
  PostContent,
  PostMetrics,
  QuotedPost,
  SourceId,
  TimelinePage,
} from "./types";

type Dict = Record<string, unknown>;

function isDict(value: unknown): value is Dict {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

const MAX_DATE_MS = 8_640_000_000_000_000;

/** JavaScript Dates cannot represent values outside ±8.64e15 ms. */
function validTime(value: unknown): number | null {
  const ms = asNumber(value);
  return ms !== null && Math.abs(ms) <= MAX_DATE_MS ? ms : null;
}

function firstNumber(...values: unknown[]): number | null {
  for (const value of values) {
    const parsed = asNumber(value);
    if (parsed !== null) return parsed;
  }
  return null;
}

function firstValidTime(...values: unknown[]): number | null {
  for (const value of values) {
    const parsed = validTime(value);
    if (parsed !== null) return parsed;
  }
  return null;
}

function firstString(...values: unknown[]): string | null {
  for (const value of values) {
    const parsed = asString(value);
    if (parsed !== null) return parsed;
  }
  return null;
}

function read(value: unknown, ...path: string[]): unknown {
  let current: unknown = value;
  for (const key of path) {
    if (!isDict(current)) return undefined;
    current = current[key];
  }
  return current;
}

/** X's newer GraphQL schema is snake_case; older payloads use camelCase. */
function pick(value: unknown, ...keys: string[]): unknown {
  if (!isDict(value)) return undefined;
  for (const key of keys) {
    if (value[key] !== undefined && value[key] !== null) return value[key];
  }
  return undefined;
}

/** Only public web URLs are allowed into rendered links and images. */
function safeHttpUrl(value: unknown): string | null {
  const raw = asString(value);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? raw : null;
  } catch {
    return null;
  }
}

const SNOWFLAKE_EPOCH_MS = 1_288_834_974_657n;

export function snowflakeToMs(id: string): number | null {
  if (!/^\d{1,25}$/.test(id)) return null;
  const value = BigInt(id) >> 22n;
  const ms = Number(value + SNOWFLAKE_EPOCH_MS);
  return Number.isFinite(ms) && Math.abs(ms) <= MAX_DATE_MS ? ms : null;
}

function parseAuthor(userResult: unknown): Author {
  const user = isDict(userResult) && isDict(userResult.result) ? userResult.result : userResult;
  const dict = isDict(user) ? user : {};
  const id = firstString(pick(dict, "rest_id", "id_str"), read(dict, "id")) ?? "";
  const name =
    firstString(read(dict, "core", "name"), read(dict, "legacy", "name"), pick(dict, "name")) ??
    "Unknown";
  const handle =
    firstString(
      read(dict, "core", "screen_name"),
      read(dict, "legacy", "screen_name"),
      pick(dict, "screen_name"),
    ) ?? "unknown";
  const avatarUrl = firstString(
    safeHttpUrl(read(dict, "avatar", "image_url")),
    safeHttpUrl(read(dict, "legacy", "profile_image_url_https")),
    safeHttpUrl(read(dict, "legacy", "profile_image_url")),
  );
  const verification = isDict(dict.verification) ? dict.verification : null;
  const verified = Boolean(
    verification?.is_blue_verified ??
    verification?.verified ??
    dict.is_blue_verified ??
    read(dict, "legacy", "verified"),
  );
  return { id, name, handle, avatarUrl, verified };
}

function pickBestVideoVariant(videoInfo: unknown): string | null {
  if (!isDict(videoInfo) || !Array.isArray(videoInfo.variants)) return null;
  let best: { url: string; bitrate: number } | null = null;
  for (const variant of videoInfo.variants) {
    if (!isDict(variant)) continue;
    const url = safeHttpUrl(variant.url);
    const type = asString(variant.content_type);
    if (!url || !type || !type.startsWith("video/mp4")) continue;
    const bitrate = asNumber(variant.bitrate) ?? 0;
    if (!best || bitrate > best.bitrate) best = { url, bitrate };
  }
  return best?.url ?? null;
}

function parseMedia(entities: readonly unknown[]): MediaItem[] {
  const media: MediaItem[] = [];
  const seen = new Set<string>();
  for (const raw of entities) {
    if (!isDict(raw)) continue;
    const type = asString(raw.type);
    const url = safeHttpUrl(raw.media_url_https) ?? safeHttpUrl(raw.media_url);
    if (!url) continue;
    const id = firstString(raw.id_str, raw.media_key) ?? url;
    if (seen.has(id)) continue;
    seen.add(id);
    const kind =
      type === "video" || type === "animated_gif"
        ? type === "animated_gif"
          ? "gif"
          : "video"
        : "photo";
    const original = isDict(raw.original_info) ? raw.original_info : null;
    const videoInfo = raw.video_info;
    media.push({
      id,
      kind,
      url,
      alt: firstString(raw.ext_alt_text),
      width: firstNumber(original?.width, read(raw, "sizes", "large", "w")),
      height: firstNumber(original?.height, read(raw, "sizes", "large", "h")),
      videoUrl: kind === "photo" ? null : pickBestVideoVariant(videoInfo),
      durationMs: kind === "photo" ? null : firstNumber(read(videoInfo, "duration_millis")),
    });
  }
  return media;
}

interface RawLink {
  short: string;
  expanded: string;
  display: string;
  indices: [number, number] | null;
}

function parseLinks(entities: unknown): RawLink[] {
  if (!Array.isArray(entities)) return [];
  const links: RawLink[] = [];
  for (const raw of entities) {
    if (!isDict(raw)) continue;
    const expandedRaw = raw.expanded_url;
    const expanded =
      expandedRaw !== undefined && expandedRaw !== null
        ? safeHttpUrl(expandedRaw)
        : safeHttpUrl(raw.url);
    const short = firstString(raw.url, expanded);
    if (!expanded || !short) continue;
    const indices =
      Array.isArray(raw.indices) &&
      raw.indices.length === 2 &&
      typeof raw.indices[0] === "number" &&
      typeof raw.indices[1] === "number"
        ? ([raw.indices[0], raw.indices[1]] as [number, number])
        : null;
    links.push({
      short,
      expanded,
      display: firstString(raw.display_url) ?? expanded,
      indices,
    });
  }
  return links;
}

/**
 * X's entity indices count Unicode code points; JavaScript strings index
 * UTF-16 code units. Convert a code-point offset to a string index.
 */
function codePointToUtf16(text: string, codePointIndex: number): number {
  if (codePointIndex <= 0) return 0;
  let units = 0;
  let codePoints = 0;
  while (units < text.length && codePoints < codePointIndex) {
    const code = text.codePointAt(units) ?? 0;
    units += code > 0xffff ? 2 : 1;
    codePoints += 1;
  }
  return units;
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/**
 * Expand t.co URLs in place, drop media placeholders, and return both the clean
 * text and the link list deduplicated by expanded URL.
 */
function cleanTweetText(
  rawText: string,
  rawLinks: RawLink[],
  mediaEntities: readonly unknown[],
): {
  text: string;
  links: LinkItem[];
} {
  type Edit = { start: number; end: number; replacement: string };
  const edits: Edit[] = [];

  for (const link of rawLinks) {
    if (!link.indices) continue;
    const [startCp, endCp] = link.indices;
    const start = codePointToUtf16(rawText, startCp);
    const end = codePointToUtf16(rawText, endCp);
    if (start < 0 || end > rawText.length || start >= end) continue;
    if (rawText.slice(start, end) !== link.short) continue;
    edits.push({ start, end, replacement: link.expanded });
  }

  for (const raw of mediaEntities) {
    if (!isDict(raw)) continue;
    const short = asString(raw.url);
    let applied = false;
    const indices = Array.isArray(raw.indices) ? raw.indices : null;
    if (
      indices &&
      indices.length === 2 &&
      typeof indices[0] === "number" &&
      typeof indices[1] === "number"
    ) {
      const start = codePointToUtf16(rawText, indices[0]);
      const end = codePointToUtf16(rawText, indices[1]);
      if (start >= 0 && end <= rawText.length && start < end) {
        const slice = rawText.slice(start, end);
        if (short ? slice === short : slice.startsWith("http")) {
          edits.push({ start, end, replacement: "" });
          applied = true;
        }
      }
    }
    if (!applied && short) {
      const at = rawText.indexOf(short);
      if (at >= 0) edits.push({ start: at, end: at + short.length, replacement: "" });
    }
  }

  edits.sort((a, b) => b.start - a.start);
  let text = rawText;
  let appliedUntil = Number.POSITIVE_INFINITY;
  for (const edit of edits) {
    if (edit.end > appliedUntil) continue;
    text = text.slice(0, edit.start) + edit.replacement + text.slice(edit.end);
    appliedUntil = edit.start;
  }

  // Entity indices can be absent or stale (for example on note tweets); fall
  // back to literal replacement for any leftover short links.
  for (const link of rawLinks) {
    if (link.short !== link.expanded && text.includes(link.short)) {
      text = text.split(link.short).join(link.expanded);
    }
  }
  for (const raw of mediaEntities) {
    if (!isDict(raw)) continue;
    const short = asString(raw.url);
    if (short && text.includes(short)) text = text.split(short).join("");
  }

  text = decodeHtmlEntities(text)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const byUrl = new Map<string, LinkItem>();
  for (const link of rawLinks) {
    if (byUrl.has(link.expanded)) continue;
    byUrl.set(link.expanded, {
      url: link.expanded,
      display: link.display,
      short: link.short,
    });
  }
  return { text, links: [...byUrl.values()] };
}

function unwrapTweetResult(result: unknown): Dict | null {
  if (!isDict(result)) return null;
  const typename = asString(result.__typename);
  if (typename === "TweetTombstone" || typename === "TweetUnavailable") return null;
  if (
    isDict(result.tweet) &&
    (typename === "TweetWithVisibilityResults" || !isDict(result.details))
  ) {
    return unwrapTweetResult(result.tweet);
  }
  if (isDict(result.result)) return unwrapTweetResult(result.result);
  return result;
}

function parseTweetContent(raw: unknown): PostContent | null {
  const tweet = unwrapTweetResult(raw);
  if (!tweet) return null;
  const id = firstString(tweet.rest_id, tweet.id_str, tweet.id);
  if (!id) return null;
  const details = isDict(tweet.details) ? tweet.details : {};
  const legacy = isDict(tweet.legacy) ? tweet.legacy : {};
  const note = read(tweet, "note_tweet", "note_tweet_results", "result");
  const noteText = isDict(note) ? asString(note.text) : null;
  const fullText = firstString(details.full_text, legacy.full_text, noteText) ?? "";

  const userResults =
    pick(tweet.core, "user_results", "userResults") ??
    read(tweet, "core", "user_results") ??
    read(tweet, "legacy", "user_results");
  if (!isDict(userResults)) return null;
  const author = parseAuthor(userResults);

  const legacyMedia = read(legacy, "extended_entities", "media");
  const rawMediaEntities = Array.isArray(tweet.media_entities2)
    ? tweet.media_entities2
    : Array.isArray(legacyMedia)
      ? legacyMedia
      : Array.isArray(tweet.media_entities)
        ? tweet.media_entities
        : [];
  const quotedResult = pick(tweet, "quoted_tweet_results", "quoted_status_result");
  const hasContentShape =
    details.full_text !== undefined ||
    legacy.full_text !== undefined ||
    noteText !== null ||
    rawMediaEntities.length > 0 ||
    isDict(tweet.quoted_tweet_results) ||
    isDict(tweet.quoted_status_result);
  if (!hasContentShape) return null;
  const media = parseMedia(rawMediaEntities);

  const noteEntitySet = isDict(note) && isDict(note.entity_set) ? note.entity_set : {};
  const legacyUrls = read(legacy, "entities", "urls");
  const tweetUrlEntities = Array.isArray(tweet.url_entities)
    ? tweet.url_entities
    : Array.isArray(legacyUrls)
      ? legacyUrls
      : [];
  const noteUrlEntities = Array.isArray(noteEntitySet.urls) ? noteEntitySet.urls : [];
  const rawLinks = [
    ...parseLinks(noteText ? noteUrlEntities : tweetUrlEntities),
    ...parseLinks(tweetUrlEntities),
    ...parseLinks(noteUrlEntities),
  ];
  const uniqueRawLinks = [
    ...new Map(rawLinks.map((l) => [`${l.short}|${l.expanded}`, l])).values(),
  ];
  const { text, links } = cleanTweetText(noteText ?? fullText, uniqueRawLinks, rawMediaEntities);

  const quotedRaw = isDict(quotedResult)
    ? (quotedResult.result ?? quotedResult.tweet ?? quotedResult)
    : null;
  const quotedContent = quotedRaw ? parseTweetContent(quotedRaw) : null;

  const createdAt =
    firstValidTime(details.created_at_ms, legacy.created_at_ms) ??
    parseLegacyDate(firstString(legacy.created_at)) ??
    snowflakeToMs(id) ??
    0;

  const quoted: QuotedPost | null = quotedContent
    ? {
        id: quotedContent.id,
        author: quotedContent.author,
        text: quotedContent.text,
        createdAt: quotedContent.createdAt,
        media: quotedContent.media,
        links: quotedContent.links,
      }
    : null;

  const counts = isDict(tweet.counts) ? tweet.counts : {};
  const views = isDict(tweet.views) ? asNumber(tweet.views.count) : null;
  const metrics: PostMetrics = {
    likes: firstNumber(counts.favorite_count, counts.like_count, legacy.favorite_count) ?? 0,
    replies: firstNumber(counts.reply_count, legacy.reply_count) ?? 0,
    reposts: firstNumber(counts.retweet_count, legacy.retweet_count) ?? 0,
    bookmarks: firstNumber(counts.bookmark_count, legacy.bookmark_count) ?? 0,
    views,
  };

  return {
    id,
    author,
    text,
    createdAt,
    lang: firstString(legacy.lang),
    media,
    links,
    quoted,
    metrics,
  };
}

function parseLegacyDate(value: string | null): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && Math.abs(ms) <= MAX_DATE_MS ? ms : null;
}

/** Turn one raw GraphQL tweet result (or timeline entry content) into a post. */
export function parseTweetResult(result: unknown): PostContent | null {
  return parseTweetContent(result);
}

function isTombstoneResult(value: unknown, depth = 0): boolean {
  if (depth > 6 || !isDict(value)) return false;
  const typename = asString(value.__typename);
  if (typename === "TweetTombstone" || typename === "TweetUnavailable") return true;
  if (isDict(value.tweet)) return isTombstoneResult(value.tweet, depth + 1);
  if (isDict(value.result)) return isTombstoneResult(value.result, depth + 1);
  return false;
}

function rawTweetId(value: unknown, depth = 0): string | null {
  if (depth > 6 || !isDict(value)) return null;
  const id = firstString(value.rest_id, value.id_str, value.id);
  if (id) return id;
  if (isDict(value.tweet)) return rawTweetId(value.tweet, depth + 1);
  if (isDict(value.result)) return rawTweetId(value.result, depth + 1);
  return null;
}

function rawResultFromTweetResults(tweetResults: unknown): unknown {
  if (!isDict(tweetResults)) return null;
  const nested = isDict(tweetResults.tweet_results) ? tweetResults.tweet_results.result : undefined;
  return tweetResults.result ?? nested ?? tweetResults;
}

interface EntryState {
  tweets: PostContent[];
  seen: Set<string>;
  cursor: string | null;
  hasEntries: boolean;
  unparsedTweetIds: Set<string>;
  unparsedEntries: number;
}

function addTweet(tweet: PostContent, state: EntryState): void {
  if (state.seen.has(tweet.id)) return;
  state.seen.add(tweet.id);
  state.tweets.push(tweet);
}

function recordTweetRaw(raw: unknown, state: EntryState): void {
  const tweet = parseTweetContent(raw);
  if (tweet) {
    addTweet(tweet, state);
    return;
  }
  if (isTombstoneResult(raw)) return;
  const id = rawTweetId(raw);
  if (id) state.unparsedTweetIds.add(id);
  else state.unparsedEntries += 1;
}

function recordItemContent(itemContent: unknown, state: EntryState): void {
  if (!isDict(itemContent)) return;
  const tweetResults = pick(itemContent, "tweet_results", "tweetResults");
  if (isDict(tweetResults)) {
    recordTweetRaw(rawResultFromTweetResults(tweetResults), state);
    return;
  }
  const typename = firstString(itemContent.__typename, itemContent.__isTimelineTimelineItemContent);
  if (typename === "TimelineTweet" || typename === "TimelineTweetWithVisibilityResults") {
    state.unparsedEntries += 1;
  }
}

function parseEntry(entry: unknown, state: EntryState): void {
  if (!isDict(entry)) return;
  const content = isDict(entry.content) ? entry.content : entry;
  const kind = firstString(content.__typename, content.entryType, content.type);
  if (kind === "TimelineTimelineCursor" || content.cursor_type || content.cursorType) {
    const cursorType = firstString(content.cursor_type, content.cursorType)?.toLowerCase();
    const value = asString(content.value);
    if (value && cursorType === "bottom") state.cursor = value;
    return;
  }
  if (kind === "TimelineTimelineModule" || Array.isArray(content.items)) {
    state.hasEntries = true;
    const items = Array.isArray(content.items) ? content.items : [];
    for (const item of items) {
      if (!isDict(item)) continue;
      if (isDict(item.item)) {
        const itemContent = item.item.itemContent;
        if (itemContent !== undefined) recordItemContent(itemContent, state);
        else if (isDict(item.item.tweet_results)) {
          recordTweetRaw(rawResultFromTweetResults(item.item.tweet_results), state);
        }
      } else if (item.itemContent !== undefined) {
        recordItemContent(item.itemContent, state);
      }
    }
    return;
  }
  if (
    kind === "TimelineTimelineItem" ||
    content.itemContent !== undefined ||
    isDict(content.tweet_results) ||
    isDict(content.tweetResults)
  ) {
    state.hasEntries = true;
  }
  if (content.itemContent !== undefined) {
    recordItemContent(content.itemContent, state);
  } else if (isDict(content.tweet_results) || isDict(content.tweetResults)) {
    recordTweetRaw(rawResultFromTweetResults(content.tweet_results ?? content.tweetResults), state);
  } else if (kind === "TimelineTimelineItem") {
    state.unparsedEntries += 1;
  }
}

function findTimeline(value: unknown, depth = 0): Dict | null {
  if (depth > 24 || !isDict(value)) return null;
  if (Array.isArray(value.instructions)) {
    const hasEntries = value.instructions.some(
      (instruction) =>
        isDict(instruction) && (Array.isArray(instruction.entries) || isDict(instruction.entry)),
    );
    if (hasEntries) return value;
  }
  for (const child of Object.values(value)) {
    const found = findTimeline(child, depth + 1);
    if (found) return found;
  }
  return null;
}

function findKey(value: unknown, key: string, depth = 0): unknown {
  if (depth > 24 || !isDict(value)) return undefined;
  if (value[key] !== undefined) return value[key];
  for (const child of Object.values(value)) {
    const found = findKey(child, key, depth + 1);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Which list a GraphQL timeline response belongs to, judged by its root key. */
export function timelineSource(payload: unknown): SourceId | null {
  if (!isDict(payload)) return null;
  if (isDict(findKey(payload, "bookmark_timeline_v2"))) return "bookmarks";
  if (isDict(findKey(payload, "favorites_by_time_timeline_v2"))) return "likes";
  return null;
}

export function parseTimelinePayload(payload: unknown): TimelinePage {
  const timeline = findTimeline(payload);
  if (!timeline) {
    return {
      tweets: [],
      cursor: null,
      recognized: false,
      hasEntries: false,
      unparsedTweetIds: [],
      unparsedEntries: 0,
    };
  }
  const state: EntryState = {
    tweets: [],
    seen: new Set(),
    cursor: null,
    hasEntries: false,
    unparsedTweetIds: new Set(),
    unparsedEntries: 0,
  };
  const instructions = Array.isArray(timeline.instructions) ? timeline.instructions : [];
  for (const instruction of instructions) {
    if (!isDict(instruction)) continue;
    if (Array.isArray(instruction.entries)) {
      for (const entry of instruction.entries) parseEntry(entry, state);
    }
    if (isDict(instruction.entry)) parseEntry(instruction.entry, state);
    if (isDict(instruction.item)) parseEntry(instruction.item, state);
  }
  return {
    tweets: state.tweets,
    cursor: state.cursor,
    recognized: true,
    hasEntries: state.hasEntries,
    unparsedTweetIds: [...state.unparsedTweetIds],
    unparsedEntries: state.unparsedEntries,
  };
}
