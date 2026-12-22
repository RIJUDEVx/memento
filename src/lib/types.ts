export type SourceId = "bookmarks" | "likes";

export const SOURCE_IDS: readonly SourceId[] = ["bookmarks", "likes"];

export interface Author {
  id: string;
  name: string;
  handle: string;
  avatarUrl: string | null;
  verified: boolean;
}

export interface MediaItem {
  id: string;
  kind: "photo" | "video" | "gif";
  url: string;
  alt: string | null;
  width: number | null;
  height: number | null;
  videoUrl: string | null;
  durationMs: number | null;
}

export interface LinkItem {
  url: string;
  display: string;
  short: string;
}

export interface QuotedPost {
  id: string;
  author: Author;
  text: string;
  createdAt: number;
  media: MediaItem[];
  links: LinkItem[];
}

export interface PostMetrics {
  likes: number;
  replies: number;
  reposts: number;
  bookmarks: number;
  views: number | null;
}

/** The tweet itself, with nothing about when or where Memento archived it. */
export interface PostContent {
  id: string;
  author: Author;
  text: string;
  createdAt: number;
  lang: string | null;
  media: MediaItem[];
  links: LinkItem[];
  quoted: QuotedPost | null;
  metrics: PostMetrics | null;
}

export interface SourceState {
  firstSeenAt: number;
  lastSeenAt: number;
  /** Set when a complete sync no longer finds the post in this source's list. */
  removedAt: number | null;
}

export interface Post extends PostContent {
  sources: Partial<Record<SourceId, SourceState>>;
  manualCategories: string[];
  hiddenCategories: string[];
  firstSeenAt: number;
  lastSeenAt: number;
  updatedAt: number;
}

export const CATEGORY_COLORS = [
  "rose",
  "orange",
  "amber",
  "lime",
  "emerald",
  "teal",
  "sky",
  "blue",
  "violet",
  "pink",
] as const;

export type CategoryColor = (typeof CATEGORY_COLORS)[number];

export interface Category {
  id: string;
  name: string;
  color: CategoryColor;
  keywords: string[];
  authors: string[];
  domains: string[];
  createdAt: number;
}

export type SourceFilter = "all" | SourceId;
export type CategoryFilter = "all" | "uncategorized" | string;
export type MediaFilter = "any" | "media" | "video" | "image" | "links" | "none";
export type SortOrder = "newest" | "oldest" | "saved" | "popular";

export interface ArchiveQuery {
  source: SourceFilter;
  category: CategoryFilter;
  search: string;
  author: string;
  media: MediaFilter;
  removedOnly: boolean;
  sort: SortOrder;
}

export const DEFAULT_QUERY: ArchiveQuery = {
  source: "all",
  category: "all",
  search: "",
  author: "",
  media: "any",
  removedOnly: false,
  sort: "newest",
};

export interface AuthorFacet {
  handle: string;
  name: string;
  count: number;
}

export interface FacetCounts {
  categories: Record<string, number>;
  uncategorized: number;
  sources: Record<SourceId, number>;
  authors: AuthorFacet[];
  total: number;
}

export interface QueryDescriptor {
  id: string;
  name: string;
  variables: Record<string, unknown>;
}

export interface BridgeContext {
  queries: Partial<Record<SourceId, QueryDescriptor>>;
}

export interface SyncSourceMeta {
  lastAttemptAt: number | null;
  lastSuccessAt: number | null;
  complete: boolean;
  lastError: string | null;
}

export interface SyncMeta {
  bookmarks: SyncSourceMeta;
  likes: SyncSourceMeta;
}

export const EMPTY_SYNC_META: SyncMeta = {
  bookmarks: { lastAttemptAt: null, lastSuccessAt: null, complete: false, lastError: null },
  likes: { lastAttemptAt: null, lastSuccessAt: null, complete: false, lastError: null },
};

export interface SyncProgress {
  running: boolean;
  source: SourceId | null;
  page: number;
  found: number;
  message: string | null;
}

export const IDLE_SYNC_PROGRESS: SyncProgress = {
  running: false,
  source: null,
  page: 0,
  found: 0,
  message: null,
};

/** What timeline responses return: posts to archive plus where the next page starts. */
export interface TimelinePage {
  tweets: PostContent[];
  cursor: string | null;
  /** False when the payload did not contain a recognizable timeline at all. */
  recognized: boolean;
  /** True when the page contained timeline entries (including tombstones), not just cursors. */
  hasEntries: boolean;
  /** Non-tombstone tweet entries that did not parse but exposed a rest id. */
  unparsedTweetIds: string[];
  /** Non-tombstone tweet entries that did not parse and exposed no usable id. */
  unparsedEntries: number;
}
