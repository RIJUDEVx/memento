import { derivePosts, facetCounts, isRemoved, postHosts } from "./categorize";
import { xPostUrl } from "./format";
import {
  type Category,
  type CategoryColor,
  DEFAULT_QUERY,
  type Post,
  type SyncMeta,
} from "./types";

const encoder = new TextEncoder();

export function utf8ByteLength(text: string): number {
  return encoder.encode(text).byteLength;
}

export function jsonByteLength(value: unknown): number {
  try {
    return utf8ByteLength(JSON.stringify(value));
  } catch {
    return 0;
  }
}

const postByteCache = new WeakMap<
  Post,
  { total: number; quoted: number; media: number; links: number }
>();

function getPostByteSizes(post: Post): {
  total: number;
  quoted: number;
  media: number;
  links: number;
} {
  const cached = postByteCache.get(post);
  if (cached) return cached;
  const sizes = {
    total: jsonByteLength(post),
    quoted: post.quoted ? jsonByteLength(post.quoted) : 0,
    media: post.media.length > 0 ? jsonByteLength(post.media) : 0,
    links: post.links.length > 0 ? jsonByteLength(post.links) : 0,
  };
  postByteCache.set(post, sizes);
  return sizes;
}

/**
 * Fast incremental archive byte estimate using per-post cached sizes so sync
 * pages only serialize newly arrived posts instead of the entire archive.
 */
export function estimateArchiveBytes(
  posts: readonly Post[],
  categories: readonly Category[],
  syncMeta: SyncMeta | null,
): number {
  let bytes = jsonByteLength(categories) + (syncMeta ? jsonByteLength(syncMeta) : 0);
  for (let i = 0; i < posts.length; i += 1) {
    bytes += getPostByteSizes(posts[i]).total;
  }
  return bytes;
}

export interface StorageBreakdown {
  textAndMetaBytes: number;
  quotedBytes: number;
  mediaMetaBytes: number;
  linksBytes: number;
}

export interface LargestPostEntry {
  id: string;
  handle: string;
  name: string;
  bytes: number;
  url: string;
  createdAt: number;
  textPreview: string;
  removed: boolean;
}

export interface MonthlyBucket {
  month: string;
  label: string;
  count: number;
}

export interface CategoryStat {
  id: string;
  name: string;
  color: CategoryColor;
  count: number;
}

export interface DomainStat {
  domain: string;
  count: number;
}

export interface AuthorStat {
  handle: string;
  name: string;
  count: number;
}

export interface ArchiveAnalytics {
  storage: {
    postsBytes: number;
    avgPostBytes: number;
    categoriesBytes: number;
    syncMetaBytes: number;
    totalEstimatedBytes: number;
    breakdown: StorageBreakdown;
    largestPosts: LargestPostEntry[];
  };
  counts: {
    total: number;
    active: number;
    removed: number;
    removedPct: number;
    uncategorized: number;
    uncategorizedPct: number;
    withMedia: number;
    withVideo: number;
    withImage: number;
    withLinks: number;
    textOnly: number;
    mediaItems: number;
    linkItems: number;
    quotedCount: number;
    categories: number;
  };
  monthly: MonthlyBucket[];
  topCategories: CategoryStat[];
  topAuthors: AuthorStat[];
  topDomains: DomainStat[];
  dateRange: {
    oldestCreatedAt: number;
    newestCreatedAt: number;
    oldestSavedAt: number;
    newestSavedAt: number;
  } | null;
}

const monthLabelFormatter = new Intl.DateTimeFormat(undefined, {
  month: "short",
  timeZone: "UTC",
});

function formatMonthLabel(monthKey: string): string {
  const [year, month] = monthKey.split("-");
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, 1));
  return Number.isNaN(date.getTime()) ? monthKey : monthLabelFormatter.format(date);
}

function previewText(text: string, max = 96): string {
  const normalized = text.replaceAll(/\s+/g, " ").trim();
  if (!normalized) return "(no text)";
  return normalized.length <= max ? normalized : `${normalized.slice(0, max - 1).trimEnd()}…`;
}

/** Compute local storage size estimates and archive insights purely in memory. */
export function computeArchiveAnalytics(
  posts: readonly Post[],
  categories: readonly Category[],
  syncMeta: SyncMeta | null,
): ArchiveAnalytics {
  const derived = derivePosts(posts, categories);
  const facets = facetCounts(derived, DEFAULT_QUERY);

  let postsBytes = 0;
  let quotedBytes = 0;
  let mediaMetaBytes = 0;
  let linksBytes = 0;

  let removed = 0;
  let withMedia = 0;
  let withVideo = 0;
  let withImage = 0;
  let withLinks = 0;
  let textOnly = 0;
  let mediaItems = 0;
  let linkItems = 0;
  let quotedCount = 0;

  let oldestCreatedAt = Infinity;
  let newestCreatedAt = 0;
  let oldestSavedAt = Infinity;
  let newestSavedAt = 0;

  const monthlyMap = new Map<string, number>();
  const domainMap = new Map<string, number>();
  const topSizes: Array<{ post: Post; bytes: number; removed: boolean }> = [];
  const monthDate = new Date(0);

  for (const item of derived) {
    const { post } = item;
    const sizes = getPostByteSizes(post);
    const totalPostBytes = sizes.total;
    postsBytes += totalPostBytes;

    quotedBytes += sizes.quoted;
    mediaMetaBytes += sizes.media;
    linksBytes += sizes.links;

    const gone = isRemoved(post);
    if (gone) removed += 1;
    if (post.media.length > 0) withMedia += 1;
    if (post.media.some((m) => m.kind === "video" || m.kind === "gif")) withVideo += 1;
    if (post.media.some((m) => m.kind === "photo")) withImage += 1;
    if (post.links.length > 0) withLinks += 1;
    if (post.media.length === 0 && post.links.length === 0) textOnly += 1;
    mediaItems += post.media.length;
    linkItems += post.links.length;
    if (post.quoted) quotedCount += 1;

    if (post.createdAt < oldestCreatedAt) oldestCreatedAt = post.createdAt;
    if (post.createdAt > newestCreatedAt) newestCreatedAt = post.createdAt;
    if (post.firstSeenAt < oldestSavedAt) oldestSavedAt = post.firstSeenAt;
    if (post.firstSeenAt > newestSavedAt) newestSavedAt = post.firstSeenAt;

    if (Number.isFinite(post.createdAt) && post.createdAt > 0) {
      monthDate.setTime(post.createdAt);
      const y = monthDate.getUTCFullYear();
      const m = monthDate.getUTCMonth() + 1;
      const key = m < 10 ? `${y}-0${m}` : `${y}-${m}`;
      monthlyMap.set(key, (monthlyMap.get(key) ?? 0) + 1);
    }

    for (const host of postHosts(post)) {
      domainMap.set(host, (domainMap.get(host) ?? 0) + 1);
    }

    if (topSizes.length < 5) {
      topSizes.push({ post, bytes: totalPostBytes, removed: gone });
      topSizes.sort((a, b) => b.bytes - a.bytes);
    } else if (totalPostBytes > topSizes[4].bytes) {
      topSizes[4] = { post, bytes: totalPostBytes, removed: gone };
      for (let j = 4; j > 0 && topSizes[j].bytes > topSizes[j - 1].bytes; j -= 1) {
        const tmp = topSizes[j];
        topSizes[j] = topSizes[j - 1];
        topSizes[j - 1] = tmp;
      }
    }
  }

  const largestPosts: LargestPostEntry[] = topSizes.map(({ post, bytes, removed: gone }) => ({
    id: post.id,
    handle: post.author.handle,
    name: post.author.name,
    bytes,
    url: xPostUrl(post.author.handle, post.id),
    createdAt: post.createdAt,
    textPreview: previewText(post.text),
    removed: gone,
  }));
  const categoriesBytes = jsonByteLength(categories);
  const syncMetaBytes = syncMeta ? jsonByteLength(syncMeta) : 0;
  const textAndMetaBytes = Math.max(0, postsBytes - quotedBytes - mediaMetaBytes - linksBytes);
  const total = posts.length;

  const monthly = [...monthlyMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-12)
    .map(([month, count]) => ({ month, label: formatMonthLabel(month), count }));

  const topCategories = categories
    .map((category) => ({
      id: category.id,
      name: category.name,
      color: category.color,
      count: facets.categories[category.id] ?? 0,
    }))
    .filter((entry) => entry.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 8);

  const topDomains = [...domainMap.entries()]
    .map(([domain, count]) => ({ domain, count }))
    .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain))
    .slice(0, 8);

  return {
    storage: {
      postsBytes,
      avgPostBytes: total > 0 ? Math.round(postsBytes / total) : 0,
      categoriesBytes,
      syncMetaBytes,
      totalEstimatedBytes: postsBytes + categoriesBytes + syncMetaBytes,
      breakdown: {
        textAndMetaBytes,
        quotedBytes,
        mediaMetaBytes,
        linksBytes,
      },
      largestPosts,
    },
    counts: {
      total,
      active: total - removed,
      removed,
      removedPct: total > 0 ? Math.round((removed / total) * 100) : 0,
      uncategorized: facets.uncategorized,
      uncategorizedPct: total > 0 ? Math.round((facets.uncategorized / total) * 100) : 0,
      withMedia,
      withVideo,
      withImage,
      withLinks,
      textOnly,
      mediaItems,
      linkItems,
      quotedCount,
      categories: categories.length,
    },
    monthly,
    topCategories,
    topAuthors: facets.authors.slice(0, 8),
    topDomains,
    dateRange:
      total > 0 ? { oldestCreatedAt, newestCreatedAt, oldestSavedAt, newestSavedAt } : null,
  };
}
