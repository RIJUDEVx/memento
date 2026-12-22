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

function firstNumber(...values: unknown[]): number | null {
  for (const value of values) {
    const parsed = asNumber(value);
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

const SNOWFLAKE_EPOCH_MS = 1_288_834_974_657n;

export function snowflakeToMs(id: string): number | null {
  if (!/^\d{1,25}$/.test(id)) return null;
  const value = BigInt(id) >> 22n;
  const ms = Number(value + SNOWFLAKE_EPOCH_MS);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

function parseAuthor(userResult: unknown): Author {
  const user = isDict(userResult) && isDict(userResult.result) ? userResult.result : userResult;
  const id = firstString(pick(user, "rest_id", "id_str"), read(user, "id")) ?? "";
  const name =
    firstString(read(user, "core", "name"), read(user, "legacy", "name"), pick(user, "name")) ??
    "Unknown";
  const handle =
    firstString(
      read(user, "core", "screen_name"),
      read(user, "legacy", "screen_name"),
      pick(user, "screen_name"),
    ) ?? "unknown";
  const avatarUrl = firstString(
    read(user, "avatar", "image_url"),
    read(user, "legacy", "profile_image_url_https"),
    read(user, "legacy", "profile_image_url"),
  );
  const verification = isDict(user) && isDict(user.verification) ? user.verification : null;
  const verified = Boolean(
    verification?.is_blue_verified ?? verification?.verified ?? read(user, "legacy", "verified"),
  );
  return { id, name, handle, avatarUrl, verified };
}

function pickBestVideoVariant(videoInfo: unknown): string | null {
  if (!isDict(videoInfo) || !Array.isArray(videoInfo.variants)) return null;
  let best: { url: string; bitrate: number } | null = null;
  for (const variant of videoInfo.variants) {
    if (!isDict(variant)) continue;
    const url = asString(variant.url);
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
    const url = asString(raw.media_url_https) ?? asString(raw.media_url);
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
    const expanded = firstString(raw.expanded_url, raw.url);
    const short = firstString(raw.url, raw.expanded_url);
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
    const [start, end] = link.indices;
    if (start < 0 || end > rawText.length || start >= end) continue;
    const slice = rawText.slice(start, end);
    if (slice !== link.short && !slice.startsWith("http")) continue;
    edits.push({ start, end, replacement: link.expanded });
  }

  for (const raw of mediaEntities) {
    if (!isDict(raw)) continue;
    const short = asString(raw.url);
    const indices = Array.isArray(raw.indices) ? raw.indices : null;
    if (
      indices &&
      indices.length === 2 &&
      typeof indices[0] === "number" &&
      typeof indices[1] === "number"
    ) {
      const [start, end] = indices;
      if (start >= 0 && end <= rawText.length && start < end) {
        const slice = rawText.slice(start, end);
        if (slice.startsWith("http") || (short && slice === short)) {
          edits.push({ start, end, replacement: "" });
        }
      }
      continue;
    }
    if (short) {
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

  text = text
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
  const author = parseAuthor(userResults);

  const legacyEntities = read(legacy, "extended_entities", "media");
  const rawMediaEntities = Array.isArray(tweet.media_entities2)
    ? tweet.media_entities2
    : Array.isArray(legacyEntities)
      ? legacyEntities
      : Array.isArray(tweet.media_entities)
        ? tweet.media_entities
        : [];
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
  if (!text && media.length === 0 && !isDict(tweet.quoted_tweet_results)) return null;

  const createdAt =
    firstNumber(details.created_at_ms, legacy.created_at_ms) ??
    parseLegacyDate(firstString(legacy.created_at)) ??
    snowflakeToMs(id) ??
    0;

  const quotedResult = pick(tweet, "quoted_tweet_results", "quoted_status_result");
  const quotedRaw = isDict(quotedResult)
    ? (quotedResult.result ?? quotedResult.tweet ?? quotedResult)
    : null;
  const quotedContent = quotedRaw ? parseTweetContent(quotedRaw) : null;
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
  return Number.isFinite(ms) ? ms : null;
}

/** Turn one raw GraphQL tweet result (or timeline entry content) into a post. */
export function parseTweetResult(result: unknown): PostContent | null {
  return parseTweetContent(result);
}

function parseTweetFromItemContent(itemContent: unknown): PostContent | null {
  if (!isDict(itemContent)) return null;
  const tweetResults = pick(itemContent, "tweet_results", "tweetResults");
  if (isDict(tweetResults)) {
    const nested = isDict(tweetResults.tweet_results)
      ? tweetResults.tweet_results.result
      : undefined;
    const raw = tweetResults.result ?? nested ?? tweetResults;
    return parseTweetContent(raw);
  }
  return null;
}

function parseEntry(
  entry: unknown,
  tweets: PostContent[],
  seen: Set<string>,
  cursors: { bottom: string | null },
): void {
  if (!isDict(entry)) return;
  const content = isDict(entry.content) ? entry.content : entry;
  const kind = firstString(content.__typename, content.entryType, content.type);
  if (kind === "TimelineTimelineCursor" || content.cursor_type || content.cursorType) {
    const cursorType = firstString(content.cursor_type, content.cursorType)?.toLowerCase();
    const value = asString(content.value);
    if (value && cursorType === "bottom") cursors.bottom = value;
    return;
  }
  if (kind === "TimelineTimelineModule" || Array.isArray(content.items)) {
    const items = Array.isArray(content.items) ? content.items : [];
    for (const item of items) {
      if (!isDict(item)) continue;
      const itemContent = isDict(item.item) ? item.item.itemContent : item.itemContent;
      const tweet = parseTweetFromItemContent(itemContent) ?? parseTweetContent(item);
      if (tweet && !seen.has(tweet.id)) {
        seen.add(tweet.id);
        tweets.push(tweet);
      }
    }
    return;
  }
  const itemContent = content.itemContent;
  const direct = parseTweetFromItemContent(itemContent);
  if (direct) {
    if (!seen.has(direct.id)) {
      seen.add(direct.id);
      tweets.push(direct);
    }
    return;
  }
  // Some timeline entries wrap a tweet result directly.
  if (isDict(content.tweet_results) || isDict(content.tweetResults)) {
    const tweet = parseTweetFromItemContent(content);
    if (tweet && !seen.has(tweet.id)) {
      seen.add(tweet.id);
      tweets.push(tweet);
    }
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
  if (findKey(payload, "bookmark_timeline_v2") !== undefined) return "bookmarks";
  if (findKey(payload, "favorites_by_time_timeline_v2") !== undefined) return "likes";
  return null;
}

export function parseTimelinePayload(payload: unknown): TimelinePage {
  const timeline = findTimeline(payload);
  if (!timeline) return { tweets: [], cursor: null };
  const tweets: PostContent[] = [];
  const seen = new Set<string>();
  const cursors: { bottom: string | null } = { bottom: null };
  const instructions = Array.isArray(timeline.instructions) ? timeline.instructions : [];
  for (const instruction of instructions) {
    if (!isDict(instruction)) continue;
    if (Array.isArray(instruction.entries)) {
      for (const entry of instruction.entries) parseEntry(entry, tweets, seen, cursors);
    }
    if (isDict(instruction.entry)) parseEntry(instruction.entry, tweets, seen, cursors);
    if (isDict(instruction.item)) parseEntry(instruction.item, tweets, seen, cursors);
  }
  return { tweets, cursor: cursors.bottom };
}
